// PRJ-001: the project analysis module (Análisis > Proyectos), served by the server.
//
// GET /api/projects          indicators, concentration, pipeline by month and stage, the filter options and a page of
//                            the table (view, month, filters, order, paging)
// GET /api/projects/export   every row of the same list (up to the maximum of an Excel), with its columns
// GET /api/projects/year-over-year   PRJ-001C: the project invoicing against the two previous years (Mes equivalente /
//                            Acumulado YTD / Cierre anual), the comparison of the portfolio of brands applied to the
//                            project invoices, with the same scope and filters (the stage and the search do not apply)
//
// Scope (the same rule as Mi día, Pronóstico and Clientes): view = mine (default: the brands of the user) | all
// (team-wide scope only: 403 without it). A project is in the view if its PRIMARY brand OR any brand billed on its
// items is in it; only the primary brand counts in the amounts to close and the weighted. A brand filter outside the
// view is a 403. The unbranded projects only appear in "Todas" without a brand filter.
//
// Costs: a project has no cost nor margin; every figure of the table is an amount to close or an invoice. The year over
// year adds the gross profit and the margin of the project invoices: null plus costHidden unless the user has cost
// access to every brand of the selection (SEC-003D, the rule of the portfolio of brands).
//
// This is NOT /api/data/projects (the whole file, for the Data Center only: PRJ-001A).
// The rules are in services/projectRules.js; the reads in services/projectsService.js.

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
  loadBusinessCalendar,
} from '../services/businessCalendar.js'

import {
  PROJECT_RULES,
} from '../services/projectRules.js'

import {
  PROJECT_EXPORT_COLUMNS,
  projectExportRow,
} from '../services/projectExport.js'

import {
  loadProjectYearOverYear,
  loadProjectsModule,
} from '../services/projectsService.js'

import {
  loadDataCutoff,
} from '../services/myDayService.js'

import {
  resolveMyDayBrandSource,
  resolveMyDayView,
} from './myDay.js'

const MAX_TEXT = 200
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

function oneOf(value, allowed, name, fallback) {
  if (value === undefined) {
    return fallback
  }

  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw httpError(400, `${name} inválido`)
  }

  return value
}

/** A text filter: the exact text of the file ("RH070 NOMBRE"), or the "sin asignar" token. */
function textFilter(value, name) {
  if (value === undefined || value === '') {
    return undefined
  }

  if (typeof value !== 'string' || value.length > MAX_TEXT) {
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

export function resolveProjectQuery(req, dataCutoff) {
  const view = resolveView(req)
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

  const month = req.query.month === undefined || req.query.month === ''
    ? (dataCutoff ?? new Date().toISOString().slice(0, 10)).slice(0, 7)
    : req.query.month

  if (month !== 'all' && !(typeof month === 'string' && MONTH.test(month))) {
    throw httpError(400, 'Mes inválido')
  }

  const stage = textFilter(req.query.stage, 'Etapa')

  if (stage !== undefined && !PROJECT_RULES.aliveStatusCodes.includes(stage)) {
    throw httpError(400, 'Etapa inválida')
  }

  return {
    view,
    brand,
    month,
    filters: {
      pm: textFilter(req.query.pm, 'PM'),
      bd: textFilter(req.query.bd, 'BD'),
      executive: textFilter(req.query.executive, 'Ejecutivo'),
      branch: textFilter(req.query.branch, 'Sucursal'),
      stage,
      q: textFilter(req.query.q, 'q')?.trim() ?? '',
    },
    sort: oneOf(req.query.sort, PROJECT_RULES.sorts, 'sort', 'weighted'),
    direction: oneOf(req.query.dir, ['asc', 'desc'], 'dir', 'desc'),
  }
}

export function createProjectAnalysisRouter(pool) {
  const router = Router()

  router.use(requireBrandScope)
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })

  const base = (view, dataCutoff) => ({
    ok: true,
    view: view.requested,
    brandScope: view.mode,
    dataCutoff,
    rulesVersion: PROJECT_RULES.version,
    rules: {
      lowBilledRatio: PROJECT_RULES.lowBilledRatio,
      movedDateDays: PROJECT_RULES.movedDateDays,
      concentrationShare: PROJECT_RULES.concentrationShare,
      noValue: PROJECT_RULES.noValue,
    },
    notes: PROJECT_RULES.notes,
  })

  async function load(req, paging) {
    const [dataCutoff, calendar] = await Promise.all([loadDataCutoff(pool), loadBusinessCalendar(pool)])
    const query = resolveProjectQuery(req, dataCutoff)
    // Without sales loaded the cutoff is today: the projects do not depend on the sales to exist.
    const cutoff = dataCutoff ?? new Date().toISOString().slice(0, 10)
    const result = await loadProjectsModule(pool, {
      brandKeys: query.view.brandKeys,
      brand: query.brand,
      month: query.month,
      filters: query.filters,
      sort: query.sort,
      direction: query.direction,
      dataCutoff: cutoff,
      calendar,
      ...paging,
    })

    return { query, cutoff, result }
  }

  router.get('/', async (req, res) => {
    try {
      const limit = pageInteger(req.query.limit, PROJECT_RULES.pageLimit.default, PROJECT_RULES.pageLimit.max, 1)
      const offset = pageInteger(req.query.offset, 0, 1000000)
      const { query, cutoff, result } = await load(req, { limit, offset, paged: true })

      return res.json({
        ...base(query.view, cutoff),
        brand: query.brand,
        filters: { ...query.filters, brand: query.brand, month: query.month },
        sort: query.sort,
        dir: query.direction,
        limit,
        offset,
        ...result,
      })
    } catch (error) {
      return handleRouteError(res, error, 'No se pudo consultar el análisis de proyectos')
    }
  })

  // "Descargar Excel": the whole list of the filters, up to the maximum of an Excel, as the tabs of the brand page do.
  router.get('/export', async (req, res) => {
    try {
      const { query, cutoff, result } = await load(req, { paged: false })
      const rows = result.rows.slice(0, PROJECT_RULES.exportMaxRows)

      return res.json({
        ...base(query.view, cutoff),
        month: query.month,
        maxRows: PROJECT_RULES.exportMaxRows,
        truncated: result.rows.length > PROJECT_RULES.exportMaxRows,
        total: rows.length,
        columns: PROJECT_EXPORT_COLUMNS,
        rows: rows.map((row) => projectExportRow(row, { month: query.month, cutoff })),
      })
    } catch (error) {
      return handleRouteError(res, error, 'No se pudo preparar la descarga de proyectos')
    }
  })

  // PRJ-001C: year over year of the project invoicing. Its own call (the screen collapses it in "Todas" if it is slow).
  router.get('/year-over-year', async (req, res) => {
    try {
      const [dataCutoff, calendar] = await Promise.all([loadDataCutoff(pool), loadBusinessCalendar(pool)])
      const query = resolveProjectQuery(req, dataCutoff)

      if (!dataCutoff) {
        return res.json({ ...base(query.view, null), reason: 'no-sales-data', yearOverYear: null })
      }

      const result = await loadProjectYearOverYear(pool, {
        brandKeys: query.view.brandKeys,
        brand: query.brand,
        month: query.month,
        filters: query.filters,
        dataCutoff,
        calendar,
        costScope: resolveCostScope(req.authUser),
      })

      return res.json({
        ...base(query.view, dataCutoff),
        brand: query.brand,
        filters: { ...query.filters, brand: query.brand, month: query.month },
        ...result,
      })
    } catch (error) {
      return handleRouteError(res, error, 'No se pudo consultar el comparativo año contra año de proyectos')
    }
  })

  return router
}
