// PR-001A: "Productos" served by the server.
//
// GET /api/products                 directory: indicators, Top 10 and a page of the table
// GET /api/products/export          every row of the same list (up to the maximum of an Excel), with its columns
// GET /api/products/:itemKey        ficha: header, indicators, 24 months, stock by branch, customers, signals
//
// view = mine (default: the brands of the user) | all (team-wide scope only: 403 without it), the same rule as Mi día,
// Clientes and Proyectos (resolveMyDayBrandSource). Every figure is in the brands of the view. An article that has
// neither sales (24 months) nor stock in them is a 404 (its existence is not revealed).
//
// Cost (SEC-003D): the directory carries no profit. The ficha carries the profit of each month only when the user has
// cost access to every brand of that month (null + costHidden otherwise, never 0).
//
// This is NOT /api/data/products (the Product Master, with its own cost mask). The rules are in services/productRules.js;
// the reads in services/productsService.js; the file of the Excel in services/productExport.js.

import { Router } from 'express'

import {
  requireBrandScope,
  resolveCostScope,
} from '../middleware/requireBrandScope.js'

import {
  handleRouteError,
  httpError,
  pageInteger,
} from '../services/actionValidation.js'

import {
  periodOptions,
  resolveBrandPeriod,
} from '../services/brandRules.js'

import {
  loadBusinessCalendar,
} from '../services/businessCalendar.js'

import {
  PRODUCT_EXPORT_COLUMNS,
  productExportRow,
} from '../services/productExport.js'

import {
  PRODUCT_RULES,
} from '../services/productRules.js'

import {
  loadProductDirectory,
  loadProductFicha,
} from '../services/productsService.js'

import {
  loadDataCutoff,
} from '../services/myDayService.js'

import {
  resolveMyDayBrandSource,
  resolveMyDayView,
} from './myDay.js'

const SECTIONS = ['summary', 'top', 'table']
const MAX_QUERY = 100
const MAX_KEY = 200

function oneOf(value, allowed, name, fallback) {
  if (value === undefined) {
    return fallback
  }

  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw httpError(400, `${name} inválido`)
  }

  return value
}

/** The brands of the view: null = every brand (a team-wide user in "Todas"). */
function resolveView(req) {
  const requested = resolveMyDayView(req.query.view)
  const source = resolveMyDayBrandSource(req.authUser, req.query.view)

  if (source.mode === 'none') {
    throw httpError(403, 'El usuario no tiene marcas asignadas')
  }

  return {
    requested,
    mode: source.mode,
    brandKeys: source.mode === 'all-brands' ? null : source.brandKeys,
  }
}

function resolveSections(value) {
  if (value === undefined) {
    return SECTIONS
  }

  if (typeof value !== 'string') {
    throw httpError(400, 'sections inválido')
  }

  const sections = value.split(',').map((item) => item.trim()).filter(Boolean)

  if (sections.length === 0 || !sections.every((section) => SECTIONS.includes(section))) {
    throw httpError(400, 'sections inválido')
  }

  return sections
}

function resolveQuery(value) {
  if (value === undefined) {
    return ''
  }

  if (typeof value !== 'string' || value.length > MAX_QUERY) {
    throw httpError(400, 'q inválido')
  }

  return value.trim()
}

/** The A-E status filter ('' = every status). */
function resolveStatus(value) {
  if (value === undefined || value === '') {
    return ''
  }

  if (typeof value !== 'string' || !PRODUCT_RULES.commercialStatuses.includes(value)) {
    throw httpError(400, 'status inválido')
  }

  return value
}

/** The named constants of the rules, so the screen never repeats a number. */
const rulesOf = () => ({
  dormantMonths: PRODUCT_RULES.dormantMonths,
  concentrationShare: PRODUCT_RULES.concentrationShare,
  lowStockCoverageDays: PRODUCT_RULES.lowStockCoverageDays,
  demandWindowMonths: PRODUCT_RULES.demandWindowMonths,
  minimumListedAmount: PRODUCT_RULES.minimumListedAmount,
  declineThreshold: PRODUCT_RULES.declineThreshold,
  topProducts: PRODUCT_RULES.topProducts,
  topCustomers: PRODUCT_RULES.topCustomers,
  projectsWarehouse: PRODUCT_RULES.projectsWarehouse,
  catalogStatus: PRODUCT_RULES.catalogStatus,
})

export function createProductIntelligenceRouter(pool) {
  const router = Router()

  router.use(requireBrandScope)
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })

  async function loadContext(req, view) {
    const [dataCutoff, calendar] = await Promise.all([
      loadDataCutoff(pool),
      loadBusinessCalendar(pool),
    ])
    const period = resolveBrandPeriod(req.query.period, dataCutoff)

    return {
      dataCutoff,
      calendar,
      period,
      periods: periodOptions(dataCutoff),
      base: {
        ok: true,
        view: view.requested,
        brandScope: view.mode,
        period,
        periods: periodOptions(dataCutoff),
        dataCutoff,
        rulesVersion: PRODUCT_RULES.version,
        rules: rulesOf(),
        notes: PRODUCT_RULES.notes,
      },
    }
  }

  /** The filters of the directory and of its Excel (the same, so the file is the list on the screen). */
  function resolveDirectoryQuery(req) {
    return {
      view: resolveView(req),
      filter: oneOf(req.query.filter, PRODUCT_RULES.filters, 'filter', 'all'),
      sort: oneOf(req.query.sort, PRODUCT_RULES.sorts, 'sort', 'revenue'),
      direction: oneOf(req.query.dir, ['asc', 'desc'], 'dir', 'desc'),
      status: resolveStatus(req.query.status),
      q: resolveQuery(req.query.q),
    }
  }

  // Directory ------------------------------------------------------------------
  router.get('/', async (req, res) => {
    try {
      const query = resolveDirectoryQuery(req)
      const limit = pageInteger(req.query.limit, PRODUCT_RULES.pageLimit.default, PRODUCT_RULES.pageLimit.max, 1)
      const offset = pageInteger(req.query.offset, 0, 1000000)
      const sections = resolveSections(req.query.sections)
      const context = await loadContext(req, query.view)

      if (!context.period) {
        return res.json({ ...context.base, reason: 'no-sales-data', kpis: null, top10: [], page: { total: 0, hasMore: false, rows: [] } })
      }

      const directory = await loadProductDirectory(pool, {
        brandKeys: query.view.brandKeys,
        period: context.period,
        cutoff: context.dataCutoff,
        calendar: context.calendar,
        q: query.q,
        status: query.status,
        filter: query.filter,
        sort: query.sort,
        direction: query.direction,
        limit,
        offset,
        sections,
      })

      if (directory.empty) {
        return res.json({ ...context.base, reason: 'no-comparison-window', kpis: null, top10: [], page: { total: 0, hasMore: false, rows: [] } })
      }

      return res.json({
        ...context.base,
        comparison: directory.windows.comparison,
        demandWindow: directory.windows.demand,
        declineEvaluation: directory.evaluation,
        filter: query.filter,
        status: query.status,
        sort: query.sort,
        dir: query.direction,
        limit,
        offset,
        inventory: directory.inventory,
        kpis: directory.kpis,
        top10: directory.top10,
        page: directory.page,
      })
    } catch (error) {
      return handleRouteError(res, error, 'No se pudo consultar el directorio de productos')
    }
  })

  // "Descargar Excel": the whole list of the filters, up to the maximum of an Excel, as the tabs of the brand page do.
  router.get('/export', async (req, res) => {
    try {
      const query = resolveDirectoryQuery(req)
      const context = await loadContext(req, query.view)

      if (!context.period) {
        return res.json({ ...context.base, reason: 'no-sales-data', maxRows: PRODUCT_RULES.exportMaxRows, truncated: false, total: 0, columns: PRODUCT_EXPORT_COLUMNS, rows: [] })
      }

      const directory = await loadProductDirectory(pool, {
        brandKeys: query.view.brandKeys,
        period: context.period,
        cutoff: context.dataCutoff,
        calendar: context.calendar,
        q: query.q,
        status: query.status,
        filter: query.filter,
        sort: query.sort,
        direction: query.direction,
        // One more than the maximum, to know whether the list was cut.
        limit: PRODUCT_RULES.exportMaxRows + 1,
        offset: 0,
        sections: ['table'],
      })

      if (directory.empty) {
        return res.json({ ...context.base, reason: 'no-comparison-window', maxRows: PRODUCT_RULES.exportMaxRows, truncated: false, total: 0, columns: PRODUCT_EXPORT_COLUMNS, rows: [] })
      }

      const rows = directory.page.rows.slice(0, PRODUCT_RULES.exportMaxRows)

      return res.json({
        ...context.base,
        maxRows: PRODUCT_RULES.exportMaxRows,
        truncated: directory.page.rows.length > PRODUCT_RULES.exportMaxRows,
        total: rows.length,
        columns: PRODUCT_EXPORT_COLUMNS,
        rows: rows.map((row) => productExportRow(row, { period: context.period, cutoff: context.dataCutoff })),
      })
    } catch (error) {
      return handleRouteError(res, error, 'No se pudo preparar la descarga de productos')
    }
  })

  // Ficha ----------------------------------------------------------------------
  router.get('/:itemKey', async (req, res) => {
    try {
      const view = resolveView(req)
      const itemKey = String(req.params.itemKey ?? '').trim()

      if (itemKey === '' || itemKey.length > MAX_KEY) {
        throw httpError(400, 'Producto inválido')
      }

      const context = await loadContext(req, view)

      if (!context.period) {
        throw httpError(404, 'Producto no encontrado en las marcas de la vista')
      }

      const ficha = await loadProductFicha(pool, {
        itemKey,
        brandKeys: view.brandKeys,
        period: context.period,
        cutoff: context.dataCutoff,
        calendar: context.calendar,
        costScope: resolveCostScope(req.authUser),
      })

      if (!ficha) {
        throw httpError(404, 'Producto no encontrado en las marcas de la vista')
      }

      return res.json({
        ...context.base,
        comparison: ficha.windows.comparison,
        demandWindow: ficha.windows.demand,
        declineEvaluation: ficha.evaluation,
        costHidden: ficha.series.some((month) => month.costHidden),
        header: ficha.header,
        kpis: ficha.kpis,
        series: ficha.series,
        inventory: ficha.inventory,
        customers: ficha.customers,
        signals: ficha.signals,
      })
    } catch (error) {
      return handleRouteError(res, error, 'No se pudo consultar la ficha del producto')
    }
  })

  return router
}
