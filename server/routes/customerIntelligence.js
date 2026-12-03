// CU-001: "Clientes" served by the server.
//
// GET /api/customers                 directory: indicators, Top 10 and a page of the table
// GET /api/customers/:customerId     ficha: header, indicators, 24 months, brand mix, products, signals
//
// view = mine (default: the brands of the user) | all (team-wide scope only: 403 without it), the same
// rule as Mi día (resolveMyDayBrandSource). "Mis clientes" are the customers with sales in the brands of
// the view; every figure is in those brands. A customer without sales in them is a 404 (its existence is
// not revealed). A brand outside the view is a 403.
//
// Cost (SEC-003D): the directory carries no profit. The ficha carries the profit of each month only
// when the user has cost access to every brand of that month (null + costHidden otherwise, never 0).
// The rules are in services/customerRules.js; the reads in services/customersService.js.

import { Router } from 'express'

import {
  normalizeBrandKey,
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
  CUSTOMER_RULES,
} from '../services/customerRules.js'

import {
  loadCustomerDirectory,
  loadCustomerFicha,
} from '../services/customersService.js'

import {
  loadDataCutoff,
} from '../services/myDayService.js'

import {
  resolveMyDayBrandSource,
  resolveMyDayView,
} from './myDay.js'

const SECTIONS = ['summary', 'top', 'table']
const MAX_QUERY = 100

function oneOf(value, allowed, name, fallback) {
  if (value === undefined) {
    return fallback
  }

  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw httpError(400, `${name} inválido`)
  }

  return value
}

/** The brands of the view: null = every brand (a team-wide user in "Todos"). */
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

export function createCustomerIntelligenceRouter(pool) {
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
        rulesVersion: CUSTOMER_RULES.version,
      },
    }
  }

  // Directory ------------------------------------------------------------------
  router.get('/', async (req, res) => {
    try {
      const view = resolveView(req)
      const filter = oneOf(req.query.filter, CUSTOMER_RULES.filters, 'filter', 'all')
      const sort = oneOf(req.query.sort, CUSTOMER_RULES.sorts, 'sort', 'revenue')
      const direction = oneOf(req.query.dir, ['asc', 'desc'], 'dir', 'desc')
      const limit = pageInteger(req.query.limit, CUSTOMER_RULES.pageLimit.default, CUSTOMER_RULES.pageLimit.max, 1)
      const offset = pageInteger(req.query.offset, 0, 1000000)
      const sections = resolveSections(req.query.sections)
      const q = resolveQuery(req.query.q)
      const context = await loadContext(req, view)

      if (!context.period) {
        return res.json({ ...context.base, reason: 'no-sales-data', kpis: null, top10: [], page: { total: 0, hasMore: false, rows: [] } })
      }

      const directory = await loadCustomerDirectory(pool, {
        brandKeys: view.brandKeys,
        period: context.period,
        cutoff: context.dataCutoff,
        calendar: context.calendar,
        q,
        filter,
        sort,
        direction,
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
        declineEvaluation: directory.evaluation,
        filter,
        sort,
        dir: direction,
        limit,
        offset,
        kpis: directory.kpis,
        top10: directory.top10,
        page: directory.page,
      })
    } catch (error) {
      return handleRouteError(res, error, 'No se pudo consultar el directorio de clientes')
    }
  })

  // Ficha ----------------------------------------------------------------------
  router.get('/:customerId', async (req, res) => {
    try {
      const view = resolveView(req)
      const customerId = String(req.params.customerId ?? '').trim()

      if (customerId === '' || customerId.length > 200) {
        throw httpError(400, 'Cliente inválido')
      }

      let brand = null

      if (req.query.brand !== undefined && req.query.brand !== '') {
        brand = typeof req.query.brand === 'string' ? normalizeBrandKey(req.query.brand) : null

        if (brand === null) {
          throw httpError(400, 'Marca inválida')
        }

        if (view.brandKeys !== null && !view.brandKeys.includes(brand)) {
          throw httpError(403, 'Marca fuera del alcance del usuario')
        }
      }

      const context = await loadContext(req, view)

      if (!context.period) {
        throw httpError(404, 'Cliente no encontrado en las marcas de la vista')
      }

      const ficha = await loadCustomerFicha(pool, {
        customerId,
        brandKeys: view.brandKeys,
        brand,
        period: context.period,
        cutoff: context.dataCutoff,
        calendar: context.calendar,
        costScope: resolveCostScope(req.authUser),
      })

      if (!ficha) {
        throw httpError(404, 'Cliente no encontrado en las marcas de la vista')
      }

      return res.json({
        ...context.base,
        comparison: ficha.windows.comparison,
        declineEvaluation: ficha.evaluation,
        brand: ficha.brand,
        costHidden: ficha.series.some((month) => month.costHidden),
        visibleMonths: CUSTOMER_RULES.visibleMonths,
        header: ficha.header,
        kpis: ficha.kpis,
        series: ficha.series,
        brandMix: ficha.brandMix,
        products: ficha.products,
        signals: ficha.signals,
      })
    } catch (error) {
      return handleRouteError(res, error, 'No se pudo consultar la ficha del cliente')
    }
  })

  return router
}
