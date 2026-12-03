// MB-001 brand page, served by the server.
//
// GET /api/brands                       directory of the user's brands
// GET /api/brands/:brand                header: team, status, 4 indicators, open actions
// GET /api/brands/:brand/sales          month vs month, year vs year, series, documents
// GET /api/brands/:brand/sales/export   lines of the period for "Exportar detalle"
// GET /api/brands/:brand/customers      filter = activos | por-recuperar | suben | bajan | impulsan (MB-004)
// GET /api/brands/:brand/products       filter = vendidos | por-recuperar | agotados
// GET /api/brands/:brand/forecast       the month close of the brand (MB-002)
// GET /api/brands/:brand/intelligence   state, summary, risks, plan (MB-003) and drivers (MB-004)
//
// The brand is identified by brand_key but the URL accepts the sales name,
// the normalized name or the key (UNV (UNIVIEW), unv (uniview), UNVUNIVIEW).
// Scope: effective brands of requireBrandScope (assistants included); a brand
// outside it is a 403. A known brand without sales in the period answers 200
// with zeros / missing values. Gross profit and margin reveal the cost: null
// plus costHidden when the user has no cost access to the brand.

import { Router } from 'express'

import {
  normalizeBrandKey,
  requireBrandScope,
  resolveCostScope,
  resolveRequestedBrandKey,
} from '../middleware/requireBrandScope.js'

import {
  handleRouteError,
  httpError,
  pageInteger,
} from '../services/actionValidation.js'

import {
  listActions,
} from '../services/actionService.js'

import {
  BRAND_RULES,
  assembleMonthComparison,
  assembleYearComparison,
  buildMonthlySeries,
  buildYearWindowPlan,
  costVisibleForBrand,
  declineEvaluation,
  periodOptions,
  resolveBrandPeriod,
} from '../services/brandRules.js'

import {
  customerListColumns,
  customerListRow,
  productListColumns,
  productListRow,
} from '../services/brandListExport.js'

import {
  annualTargetFrom,
  loadAllBrandKeys,
  loadBrandIdentity,
  loadBrandSalesDates,
  loadBrandTeam,
  loadBrandTopCustomers,
  loadCustomerRows,
  loadDocuments,
  loadExportLines,
  loadInventoryForItems,
  loadLostProducts,
  loadMonthlySeriesRows,
  loadProductRows,
  loadTargetsRange,
  loadYearWindows,
} from '../services/brandsService.js'

import {
  loadBusinessCalendar,
} from '../services/businessCalendar.js'

import {
  computeBrandIntelligence,
  loadDriverCustomerPage,
} from '../services/brandIntelligenceService.js'

import {
  maskCostFields,
} from '../services/costMasking.js'

import {
  BRAND_INTELLIGENCE_RULES,
} from '../services/brandIntelligenceRules.js'

import {
  computeForecast,
} from '../services/forecastService.js'

import {
  MY_DAY_RULES,
  buildMyDayBrands,
  resolvePeriodWindow,
  withTemplateWorkingDays,
} from '../services/myDayRules.js'

import {
  countLostCustomers,
  labelBrands,
  loadActiveBeforePrevious,
  loadBrandLabels,
  loadDataCutoff,
  loadLostCustomers,
  loadTargets,
  loadWindowMetrics,
  resolveLossWindow,
} from '../services/myDayService.js'

import {
  MY_DAY_AVAILABILITY_RULES,
  buildStockAlerts,
  pageRows,
  resolveInventoryCoverage,
  resolveSalesWindow,
  sourceFreshness,
} from '../services/myDayAvailabilityRules.js'

import {
  attachItemModels,
  groupLinesByItem,
  loadInventoryCoverage,
  loadInventoryItemRecords,
  loadInventoryItems,
  loadItemSales,
  loadLatestImports,
  loadPendingPurchaseOrderLines,
} from '../services/myDayAvailabilityService.js'

import {
  monthEnd,
  shiftMonth,
} from '../services/metricPeriods.js'

import {
  resolveMyDayBrandSource,
  resolveMyDayView,
} from './myDay.js'

const LIFECYCLE_STATUSES = new Set(['active', 'new', 'recovered', 'lost', 'inactive'])
const TREND_STATUSES = new Set(['growing', 'stable', 'declining', 'without_comparison'])
const SALES_SECTIONS = ['comparison', 'yoy', 'series', 'documents']
const OPEN_ACTION_STATUSES = ['open', 'in_progress', 'blocked']
const HEADER_ACTIONS = 5

// -- Request helpers ---------------------------------------------------------

/** Brand of the URL as brand_key; 400 when invalid, 403 outside the scope. */
export function resolveBrandParam(req) {
  if (normalizeBrandKey(req.params.brand) === null) {
    throw httpError(400, 'Marca inválida')
  }

  const brandKey = resolveRequestedBrandKey(req, req.params.brand)

  if (!brandKey) {
    throw httpError(403, 'Marca fuera del alcance del usuario')
  }

  return brandKey
}

function pagingOf(query, fallback = BRAND_RULES.pageLimit.default) {
  return {
    limit: pageInteger(query.limit, fallback, BRAND_RULES.pageLimit.max, 1),
    offset: pageInteger(query.offset, 0, 1000000),
  }
}

function oneOf(value, allowed, name, fallback) {
  if (value === undefined) {
    return fallback
  }

  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw httpError(400, `${name} inválido`)
  }

  return value
}

/** Brand, data cutoff, selected period, cost visibility and MD-001 window. */
async function loadContext(pool, req) {
  const brandKey = resolveBrandParam(req)
  const [dataCutoff, identity, calendar] = await Promise.all([
    loadDataCutoff(pool),
    loadBrandIdentity(pool, brandKey),
    loadBusinessCalendar(pool),
  ])

  if (!identity.known) {
    throw httpError(404, 'Marca no encontrada')
  }

  const period = resolveBrandPeriod(req.query.period, dataCutoff)

  return {
    brandKey,
    brandLabel: identity.label,
    identity,
    dataCutoff,
    period,
    periods: periodOptions(dataCutoff),
    costVisible: costVisibleForBrand(resolveCostScope(req.authUser), brandKey),
    // CAL-001: business days = Monday to Friday minus the calendar.
    calendar,
    window: period ? resolvePeriodWindow(period, dataCutoff, calendar) : null,
  }
}

const baseOf = (context) => ({
  ok: true,
  brandKey: context.brandKey,
  brandLabel: context.brandLabel,
  period: context.period,
  periods: context.periods,
  dataCutoff: context.dataCutoff,
  costHidden: !context.costVisible,
})

/** Gross profit fields of a row, hidden as null without cost access. */
function withoutCost(row, fields, costVisible) {
  if (costVisible) {
    return row
  }

  const hidden = { ...row }

  for (const field of fields) {
    hidden[field] = null
  }

  return hidden
}

/**
 * One MD-001 brand row for each brand, without the portfolio-only share.
 * EX-001-HOTFIX2: the "en caída" attention waits for the business day
 * MIN_BUSINESS_DAYS_FOR_DECLINE of an open month (same function as Mi día and Inteligencia).
 */
function buildBrandRows({ window, brands, metrics, targets, activeBeforePrevious, lostCustomers, forecasts = null }) {
  return buildMyDayBrands({
    declineEvaluable: declineEvaluation(window).evaluable,
    window,
    brands,
    current: metrics.current,
    previous: metrics.previous,
    targets,
    activeBeforePrevious,
    lostCustomers,
    forecasts,
  }).map(({ participation: _participation, ...row }) => row)
}

const hasSalesIn = (metrics) => Boolean(metrics) && (metrics.documents > 0 || metrics.revenue !== 0)

// -- Router -------------------------------------------------------------------

// Directory sorts. variation = % against the comparable period, variationAmount = $.
const DIRECTORY_SORTS = ['revenue', 'name', 'variation', 'variationAmount']

/**
 * EX-001: sort by the variation of the directory, in % or in $, from the largest
 * growth down (desc, the default) or from the largest drop up (asc). A brand with
 * no comparison (null %) goes last in both directions, never first.
 */
export function variationComparator(sort, direction = 'desc') {
  const field = sort === 'variationAmount' ? 'revenueVariation' : 'revenueVariationPercentage'
  const sign = direction === 'asc' ? 1 : -1

  return (left, right) => {
    const a = left[field]
    const b = right[field]

    if (a === null || a === undefined || b === null || b === undefined) {
      return (a === null || a === undefined ? 1 : 0) - (b === null || b === undefined ? 1 : 0) ||
        left.brandLabel.localeCompare(right.brandLabel, 'es-MX')
    }

    return sign * (a - b) || left.brandLabel.localeCompare(right.brandLabel, 'es-MX')
  }
}

export function createBrandsRouter(pool) {
  const router = Router()

  router.use(requireBrandScope)
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })

  // Directory ------------------------------------------------------------------
  router.get('/', async (req, res) => {
    try {
      const view = resolveMyDayView(req.query.view)
      const source = resolveMyDayBrandSource(req.authUser, view)
      const status = oneOf(req.query.status, [...LIFECYCLE_STATUSES], 'status')
      const trend = oneOf(req.query.trend, [...TREND_STATUSES], 'trend')
      const attention = oneOf(req.query.attention, ['true', 'false'], 'attention')
      const sales = oneOf(req.query.sales, ['with', 'without'], 'sales')
      const sort = oneOf(req.query.sort, DIRECTORY_SORTS, 'sort', 'revenue')
      // EX-001: the variation sorts go both ways (largest growth / largest drop first).
      const direction = oneOf(req.query.dir, ['asc', 'desc'], 'dir', 'desc')
      const text = typeof req.query.q === 'string' ? req.query.q.trim() : ''
      const { limit, offset } = pagingOf(req.query)
      const [dataCutoff, calendar] = await Promise.all([
        loadDataCutoff(pool),
        loadBusinessCalendar(pool),
      ])
      const period = resolveBrandPeriod(req.query.period, dataCutoff)
      const base = {
        ok: true,
        view,
        brandSource: source.mode,
        period,
        periods: periodOptions(dataCutoff),
        dataCutoff,
        limit,
        offset,
        rules: { ...BRAND_RULES, status: MY_DAY_RULES },
      }
      const empty = (reason) => res.json({
        ...base,
        reason,
        summary: null,
        total: 0,
        hasMore: false,
        rows: [],
      })

      if (source.mode === 'none') {
        return empty('no-brand-assignments')
      }

      if (!period) {
        return empty('no-sales-data')
      }

      const window = resolvePeriodWindow(period, dataCutoff, calendar)
      const brandKeys = source.mode === 'all-brands'
        ? await loadAllBrandKeys(pool)
        : source.brandKeys
      const lossWindow = resolveLossWindow(
        period,
        dataCutoff,
        MY_DAY_RULES.lostCustomers.inactivePeriods,
        MY_DAY_RULES.lostCustomers.basePeriods,
      )
      const costScope = resolveCostScope(req.authUser)
      const [labels, metrics, targets, activeBeforePrevious, lostCustomers, salesDates, forecast] =
        await Promise.all([
          loadBrandLabels(pool, brandKeys),
          loadWindowMetrics(pool, brandKeys, window.comparison),
          loadTargets(pool, brandKeys, period),
          loadActiveBeforePrevious(pool, brandKeys, window.previousPeriod),
          lossWindow ? countLostCustomers(pool, brandKeys, lossWindow) : new Map(),
          loadBrandSalesDates(pool, brandKeys),
          // MB-002: the single close of the month.
          computeForecast({
            pool,
            period,
            dataCutoff,
            calendar,
            brandKeys,
            includeUnattributed: source.mode === 'all-brands',
            allBrands: source.mode === 'all-brands',
            costScope,
          }),
        ])
      const all = buildBrandRows({
        window,
        brands: labelBrands(brandKeys, labels, req.authUser.brandIds),
        metrics,
        targets,
        activeBeforePrevious,
        lostCustomers,
        forecasts: forecast.byBrand,
      }).map((row) => ({
        // SEC-003D: also the gross profit and margin of its target (nested), not only the top level.
        ...maskCostFields(row, costVisibleForBrand(costScope, row.brandKey)),
        hasSalesInPeriod: hasSalesIn(metrics.current.get(row.brandKey)),
        lastSaleDate: salesDates.get(row.brandKey)?.lastSaleDate ?? null,
        firstSaleDate: salesDates.get(row.brandKey)?.firstSaleDate ?? null,
      }))
      const normalized = (value) => value
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLocaleLowerCase('es-MX')
      const needle = normalized(text)
      const filtered = all.filter((row) =>
        (!needle || normalized(`${row.brandLabel} ${row.brandKey}`).includes(needle)) &&
        (!status || row.lifecycleStatus === status) &&
        (!trend || row.trendStatus === trend) &&
        (!attention || row.requiresAttention === (attention === 'true')) &&
        (!sales || row.hasSalesInPeriod === (sales === 'with')),
      )

      if (sort === 'name') {
        filtered.sort((left, right) => left.brandLabel.localeCompare(right.brandLabel, 'es-MX'))
      } else if (sort === 'variation' || sort === 'variationAmount') {
        filtered.sort(variationComparator(sort, direction))
      }

      const byLifecycle = {}

      for (const row of all) {
        byLifecycle[row.lifecycleStatus] = (byLifecycle[row.lifecycleStatus] ?? 0) + 1
      }

      return res.json({
        ...base,
        periodStatus: window.periodStatus,
        // CAL-001: the quota template is informative; the calendar rules.
        workingDays: withTemplateWorkingDays(
          window.workingDays,
          [...targets.values()].map((target) => target.workingDays),
        ),
        calendarMissingYears: window.calendarMissingYears,
        comparison: window.comparison,
        // EX-001-HOTFIX2: can the "en caída" attention be judged yet? (open month: from business day 10)
        declineEvaluation: declineEvaluation(window),
        summary: {
          brands: all.length,
          withSales: all.filter((row) => row.hasSalesInPeriod).length,
          withoutSales: all.filter((row) => !row.hasSalesInPeriod).length,
          requiringAttention: all.filter((row) => row.requiresAttention).length,
          byLifecycle,
        },
        ...pageRows(filtered, limit, offset),
      })
    } catch (error) {
      return handleRouteError(res, error, 'No se pudo consultar el directorio de marcas')
    }
  })

  // Header ---------------------------------------------------------------------
  router.get('/:brand', async (req, res) => {
    try {
      const context = await loadContext(pool, req)
      const base = baseOf(context)

      if (!context.period) {
        return res.json({ ...base, reason: 'no-sales-data', brand: null })
      }

      const { brandKey, window } = context
      const lossWindow = resolveLossWindow(
        context.period,
        context.dataCutoff,
        MY_DAY_RULES.lostCustomers.inactivePeriods,
        MY_DAY_RULES.lostCustomers.basePeriods,
      )
      const [metrics, targets, activeBeforePrevious, lostCustomers, team, actions, forecast] =
        await Promise.all([
          loadWindowMetrics(pool, [brandKey], window.comparison),
          loadTargets(pool, [brandKey], context.period),
          loadActiveBeforePrevious(pool, [brandKey], window.previousPeriod),
          lossWindow ? countLostCustomers(pool, [brandKey], lossWindow) : new Map(),
          loadBrandTeam(pool, brandKey),
          listActions(
            pool,
            req.brandScope,
            { brandKey, statuses: OPEN_ACTION_STATUSES },
            { limit: HEADER_ACTIONS },
          ),
          // MB-002: the single close of the month, the same as Mi día.
          computeForecast({
            pool,
            period: context.period,
            dataCutoff: context.dataCutoff,
            calendar: context.calendar,
            brandKeys: [brandKey],
            costScope: resolveCostScope(req.authUser),
          }),
        ])
      const [row] = buildBrandRows({
        window,
        brands: [{ brandKey, brandLabel: context.brandLabel }],
        metrics,
        targets,
        activeBeforePrevious,
        lostCustomers,
        forecasts: forecast.byBrand,
      })
      const current = metrics.current.get(brandKey)

      return res.json({
        ...base,
        periodStatus: window.periodStatus,
        workingDays: withTemplateWorkingDays(
          window.workingDays,
          [...targets.values()].map((target) => target.workingDays),
        ),
        calendarMissingYears: window.calendarMissingYears,
        comparison: window.comparison,
        // MB-002-HOTFIX2: the variation and the Crece/Cae label wait for business day 10 of an open month.
        declineEvaluation: declineEvaluation(window),
        hasSalesInPeriod: hasSalesIn(current),
        firstSaleDate: context.identity.firstSaleDate,
        lastSaleDate: context.identity.lastSaleDate,
        brand: maskCostFields(row, context.costVisible),
        team,
        actions: {
          total: Number(actions.summary?.total ?? 0),
          overdue: Number(actions.summary?.overdue ?? 0),
          immediateOpen: Number(actions.summary?.immediate_open ?? 0),
          rows: actions.rows.map((action) => ({
            id: action.id,
            title: action.title,
            priority: action.priority,
            status: action.status,
            horizon: action.horizon,
            dueDate: action.due_date,
            ownerName: action.owner_name ?? null,
            daysOverdue: Number(action.days_overdue ?? 0),
          })),
        },
        rules: { ...BRAND_RULES, status: MY_DAY_RULES },
      })
    } catch (error) {
      return handleRouteError(res, error, 'No se pudo consultar la marca')
    }
  })

  // Forecast (MB-002) -----------------------------------------------------------
  // The month close of one brand: composition, scenarios, attainment, gap, the
  // projects that enter it and the quality line (blocks a, c and d of /forecast).
  router.get('/:brand/forecast', async (req, res) => {
    try {
      const context = await loadContext(pool, req)
      const base = baseOf(context)

      if (!context.period) {
        return res.json({ ...base, reason: 'no-sales-data', forecast: null })
      }

      const result = await computeForecast({
        pool,
        period: context.period,
        dataCutoff: context.dataCutoff,
        calendar: context.calendar,
        brandKeys: [context.brandKey],
        costScope: resolveCostScope(req.authUser),
      })

      return res.json({
        ...base,
        periodStatus: result.periodStatus,
        workingDays: result.workingDays,
        calendarMissingYears: result.calendarMissingYears,
        methodology: result.methodology,
        forecast: result.byBrand.get(context.brandKey) ?? null,
        projects: result.projects,
        outOfStock: result.outOfStock,
        quality: result.quality,
        rules: result.rules,
      })
    } catch (error) {
      return handleRouteError(res, error, 'No se pudo consultar el pronóstico de la marca')
    }
  })

  // Intelligence (MB-003) ---------------------------------------------------------
  // The four blocks of the brand "Inteligencia": state (health + compliance of
  // the month), summary, risks and opportunities, and the plan of action. Scope
  // and costs as the rest of the brand page; "canCreateActions" tells whether
  // the user can send the plan to /api/actions (write access).
  router.get('/:brand/intelligence', async (req, res) => {
    try {
      const context = await loadContext(pool, req)
      const base = {
        ...baseOf(context),
        canCreateActions: req.authUser?.writeAccess === true,
      }

      if (!context.period) {
        return res.json({ ...base, reason: 'no-sales-data', intelligence: null })
      }

      const intelligence = await computeBrandIntelligence({
        pool,
        brandKey: context.brandKey,
        brandLabel: context.brandLabel,
        period: context.period,
        dataCutoff: context.dataCutoff,
        calendar: context.calendar,
        costScope: resolveCostScope(req.authUser),
        costVisible: context.costVisible,
        window: context.window,
      })

      return res.json({ ...base, ...intelligence })
    } catch (error) {
      return handleRouteError(res, error, 'No se pudo consultar la inteligencia de la marca')
    }
  })

  // Sales ----------------------------------------------------------------------
  router.get('/:brand/sales', async (req, res) => {
    try {
      const context = await loadContext(pool, req)
      const requested = typeof req.query.sections === 'string'
        ? req.query.sections.split(',').map((item) => item.trim()).filter(Boolean)
        : SALES_SECTIONS

      if (requested.length === 0 || requested.some((item) => !SALES_SECTIONS.includes(item))) {
        throw httpError(400, 'Secciones inválidas')
      }

      const { limit, offset } = pagingOf(req.query)
      const base = { ...baseOf(context), sections: requested, limit, offset }

      if (!context.period) {
        return res.json({ ...base, reason: 'no-sales-data' })
      }

      const { brandKey, period, dataCutoff, costVisible, window, calendar } = context
      const wants = (section) => requested.includes(section)
      const plan = wants('yoy') ? buildYearWindowPlan(period, dataCutoff, calendar) : null
      const seriesFrom = shiftMonth(period, -(BRAND_RULES.seriesMonths - 1))
      const targetYear = Number(period.slice(0, 4))
      const targetsFrom = [seriesFrom, `${targetYear}-01`].sort()[0]
      const targetsTo = [period, `${targetYear}-12`].sort().at(-1)
      const [month, windows, seriesRows, targetRows, documents] = await Promise.all([
        wants('comparison') && window.comparison
          ? loadWindowMetrics(pool, [brandKey], window.comparison)
          : null,
        plan?.available ? loadYearWindows(pool, brandKey, plan.windows) : new Map(),
        wants('series') ? loadMonthlySeriesRows(pool, brandKey, seriesFrom, period) : [],
        wants('series') || wants('yoy')
          ? loadTargetsRange(pool, brandKey, targetsFrom, targetsTo)
          : [],
        wants('documents')
          ? loadDocuments(pool, brandKey, `${period}-01`, monthEnd(period), { limit, offset })
          : null,
      ])
      const body = { ...base }

      if (wants('comparison')) {
        const evaluation = declineEvaluation(window)
        const comparison = assembleMonthComparison(
          window,
          month?.current.get(brandKey),
          month?.previous.get(brandKey),
          costVisible,
          calendar,
        )

        // MB-002-HOTFIX2: before business day 10 of an open month every variation of the table is "—".
        body.monthOverMonth = comparison.available && !evaluation.evaluable
          ? { ...comparison, declineEvaluation: evaluation, variations: hiddenMonthVariations() }
          : { ...comparison, declineEvaluation: evaluation }
      }

      if (wants('yoy')) {
        body.yearOverYear = assembleYearComparison(plan, windows, {
          costVisible,
          annualTarget: annualTargetFrom(targetRows, targetYear),
        })
      }

      if (wants('series')) {
        body.series = buildMonthlySeries({
          endPeriod: period,
          metricRows: seriesRows,
          targetRows,
          cutoff: dataCutoff,
          costVisible,
        })
      }

      if (documents) {
        body.documents = {
          total: documents.total,
          lines: documents.lines,
          revenue: documents.revenue,
          grossProfit: costVisible ? documents.grossProfit : null,
          hasMore: documents.hasMore,
          rows: documents.rows.map((row) => withoutCost(row, ['grossProfit'], costVisible)),
        }
      }

      return res.json({ ...body, rules: BRAND_RULES })
    } catch (error) {
      return handleRouteError(res, error, 'No se pudieron consultar las ventas de la marca')
    }
  })

  router.get('/:brand/sales/export', async (req, res) => {
    try {
      const context = await loadContext(pool, req)
      const base = baseOf(context)

      if (!context.period) {
        return res.json({ ...base, reason: 'no-sales-data', columns: [], rows: [] })
      }

      const { brandKey, period, costVisible } = context
      const from = `${period}-01`
      const to = monthEnd(period)
      const result = await loadExportLines(pool, brandKey, from, to, BRAND_RULES.exportMaxRows)
      const columns = exportColumns(costVisible)

      return res.json({
        ...base,
        dateFrom: from,
        dateTo: to,
        maxRows: BRAND_RULES.exportMaxRows,
        truncated: result.truncated,
        total: result.rows.length,
        columns,
        rows: result.rows.map((row) => exportRow(row, costVisible)),
      })
    } catch (error) {
      return handleRouteError(res, error, 'No se pudo preparar la exportación')
    }
  })

  // Customers --------------------------------------------------------------------
  router.get('/:brand/customers', async (req, res) => {
    try {
      const context = await loadContext(pool, req)
      const filter = oneOf(req.query.filter, BRAND_RULES.customerFilters, 'filter', 'activos')
      const { limit, offset } = pagingOf(req.query)
      const base = { ...baseOf(context), filter, limit, offset }

      if (!context.period) {
        return res.json({ ...base, reason: 'no-sales-data', counts: null, hasMore: false, rows: [] })
      }

      // CU-001: the Top 10 of the period and its concentration come with every filter of the tab
      // (revenue only: nothing to hide).
      Object.assign(
        base,
        context.window.comparison
          ? await loadBrandTopCustomers(pool, context.brandKey, context.window.comparison)
          : { top10: [], concentration: null },
      )

      return res.json({ ...base, ...(await loadCustomerTabPage(pool, context, filter, { limit, offset })) })
    } catch (error) {
      return handleRouteError(res, error, 'No se pudieron consultar los clientes de la marca')
    }
  })

  // CU-001B-HOTFIX1: "Descargar Excel" of the tab Clientes: EVERY row of the active filter (not only the visible page),
  // up to the same maximum as "Exportar detalle", generated here: the columns of the screen plus the key of the
  // customer, the brand, the period and the cutoff date. The rows are the very ones of the page (loadCustomerTabPage),
  // with the brand scope of the route and the cost rule (SEC-003D: no profit column without cost access).
  router.get('/:brand/customers/export', async (req, res) => {
    try {
      const context = await loadContext(pool, req)
      const filter = oneOf(req.query.filter, BRAND_RULES.customerFilters, 'filter', 'activos')
      const base = { ...baseOf(context), filter, maxRows: BRAND_RULES.exportMaxRows }

      if (!context.period) {
        return res.json({ ...base, reason: 'no-sales-data', truncated: false, total: 0, columns: [], rows: [] })
      }

      const body = await loadCustomerTabPage(pool, context, filter, { limit: BRAND_RULES.exportMaxRows, offset: 0 })

      return res.json({
        ...base,
        reason: body.reason,
        truncated: body.hasMore === true,
        total: body.rows.length,
        columns: customerListColumns(filter, context.costVisible),
        rows: body.rows.map((row) => customerListRow(filter, row, listExportContext(context))),
      })
    } catch (error) {
      return handleRouteError(res, error, 'No se pudo preparar la descarga de clientes')
    }
  })

  // Products ---------------------------------------------------------------------
  router.get('/:brand/products', async (req, res) => {
    try {
      const context = await loadContext(pool, req)
      const filter = oneOf(req.query.filter, BRAND_RULES.productFilters, 'filter', 'vendidos')
      const { limit, offset } = pagingOf(req.query)
      const base = { ...baseOf(context), filter, limit, offset }

      if (!context.period) {
        return res.json({ ...base, reason: 'no-sales-data', total: 0, hasMore: false, rows: [] })
      }

      return res.json({ ...base, ...(await loadProductTabPage(pool, context, filter, { limit, offset })) })
    } catch (error) {
      return handleRouteError(res, error, 'No se pudieron consultar los productos de la marca')
    }
  })

  // CU-001B-HOTFIX1: "Descargar Excel" of the tab Productos (every filter: vendidos, por recuperar, agotados), the same
  // way as the customers one.
  router.get('/:brand/products/export', async (req, res) => {
    try {
      const context = await loadContext(pool, req)
      const filter = oneOf(req.query.filter, BRAND_RULES.productFilters, 'filter', 'vendidos')
      const base = { ...baseOf(context), filter, maxRows: BRAND_RULES.exportMaxRows }

      if (!context.period) {
        return res.json({ ...base, reason: 'no-sales-data', truncated: false, total: 0, columns: [], rows: [] })
      }

      const body = await loadProductTabPage(pool, context, filter, { limit: BRAND_RULES.exportMaxRows, offset: 0 })

      return res.json({
        ...base,
        reason: body.reason,
        truncated: body.hasMore === true,
        total: body.rows.length,
        columns: productListColumns(filter, context.costVisible),
        rows: body.rows.map((row) => productListRow(filter, row, listExportContext(context))),
      })
    } catch (error) {
      return handleRouteError(res, error, 'No se pudo preparar la descarga de productos')
    }
  })

  return router
}

// -- Tabs Clientes and Productos: ONE read for the page and for the Excel ----------------------

/** The months that the "por recuperar" rule reads, from the window of the period (periods YYYY-MM). */
function lostWindowOf(context) {
  return resolveLossWindow(
    context.period,
    context.dataCutoff,
    MY_DAY_RULES.lostCustomers.inactivePeriods,
    MY_DAY_RULES.lostCustomers.basePeriods,
  )
}

/** A row of "por recuperar" of the customers tab, with the cost rule. */
function lostCustomerRowOf(row, costVisible) {
  return withoutCost(
    {
      customerId: row.customerId,
      customerName: row.customerName ?? null,
      baseRevenue: row.baseRevenue,
      baseGrossProfit: row.baseGrossProfit,
      activeMonths: row.activeMonths,
      lastSaleDate: row.lastSaleDate,
      avgMonthlyRevenue: row.avgMonthlyRevenue,
    },
    ['baseGrossProfit'],
    costVisible,
  )
}

/**
 * The tab Clientes of a brand for ONE filter: everything of the answer after the common fields (counts, window,
 * rows). The page endpoint and the Excel call this same function, so the file has the very rows of the screen.
 */
async function loadCustomerTabPage(pool, context, filter, { limit, offset }) {
  const { brandKey, window, costVisible } = context
  const lossWindow = lostWindowOf(context)
  const lostCount = lossWindow
    ? (await countLostCustomers(pool, [brandKey], lossWindow)).get(brandKey) ?? 0
    : 0

  if (filter === 'por-recuperar') {
    const lost = lossWindow
      ? await loadLostCustomers(pool, [brandKey], lossWindow, { limit, offset })
      : { hasMore: false, rows: [] }
    const counts = window.comparison
      ? (await loadCustomerRows(pool, brandKey, window.comparison, 'activos', { limit: 1, offset: 0 })).counts
      : null

    return {
      counts: counts ? { ...counts, 'por-recuperar': lostCount } : { 'por-recuperar': lostCount },
      lossWindow,
      hasMore: lost.hasMore,
      rows: lost.rows.map((row) => lostCustomerRowOf(row, costVisible)),
    }
  }

  if (!window.comparison) {
    return { counts: null, hasMore: false, rows: [], reason: 'no-comparison-window' }
  }

  // MB-004: the customers that drive the sales, with the same wait for business day 10 as Inteligencia.
  if (filter === 'impulsan') {
    const evaluation = declineEvaluation(window)
    const counts = (await loadCustomerRows(pool, brandKey, window.comparison, 'activos', { limit: 1, offset: 0 })).counts

    if (!evaluation.evaluable) {
      return {
        comparison: window.comparison,
        declineEvaluation: evaluation,
        counts: { ...counts, 'por-recuperar': lostCount, impulsan: null },
        hasMore: false,
        rows: [],
        reason: 'before-business-day-10',
      }
    }

    const drivers = await loadDriverCustomerPage(pool, brandKey, window.comparison, context.period, { limit, offset })

    return {
      comparison: window.comparison,
      declineEvaluation: evaluation,
      rulesVersion: BRAND_INTELLIGENCE_RULES.drivers.version,
      counts: { ...counts, 'por-recuperar': lostCount, impulsan: drivers.total },
      hasMore: drivers.hasMore,
      rows: drivers.rows.map((row) => ({
        ...row,
        variationPercentage: variationOf(row.revenue, row.previousRevenue),
      })),
    }
  }

  const result = await loadCustomerRows(pool, brandKey, window.comparison, filter, { limit, offset })
  const evaluation = declineEvaluation(window)

  return {
    comparison: window.comparison,
    declineEvaluation: evaluation,
    counts: { ...result.counts, 'por-recuperar': lostCount },
    hasMore: result.hasMore,
    rows: result.rows.map((row) => withoutCost(
      {
        ...row,
        ...variationFields(evaluation, row.revenue, row.previousRevenue),
      },
      ['grossProfit', 'previousGrossProfit'],
      costVisible,
    )),
  }
}

/** The tab Productos of a brand for ONE filter (everything after the common fields), for the page and the Excel. */
async function loadProductTabPage(pool, context, filter, { limit, offset }) {
  const { brandKey, window, costVisible, dataCutoff } = context
  const imports = await loadLatestImports(pool)
  const inventoryImport = imports.get('inventory') ?? null
  const sources = {
    inventory: sourceFreshness({ lastImportedAt: inventoryImport?.uploadedAt ?? null }),
  }

  if (filter === 'agotados') {
    return {
      sources,
      ...(await loadOutOfStock(pool, brandKey, inventoryImport, dataCutoff, { limit, offset })),
    }
  }

  let page
  let total
  // CU-001B-HOTFIX1: "por recuperar" of the products says which months it reads, as the customers tab does.
  let productLossWindow = null

  if (filter === 'vendidos') {
    if (!window.comparison) {
      return { sources, reason: 'no-comparison-window', total: 0, hasMore: false, rows: [] }
    }

    page = await loadProductRows(pool, brandKey, window.comparison, { limit, offset })
    total = page.soldTotal
  } else {
    const lossWindow = lostWindowOf(context)

    productLossWindow = lossWindow
    page = lossWindow
      ? await loadLostProducts(pool, brandKey, lossWindow, { limit, offset })
      : { total: 0, hasMore: false, rows: [] }
    total = page.total
  }

  // Stock and catalog status come from the latest inventory import.
  const coverage = inventoryImport
    ? resolveInventoryCoverage(await loadInventoryCoverage(pool, inventoryImport.importId))
    : null
  const stock = inventoryImport && coverage?.coverage.source === 'items'
    ? await loadInventoryForItems(pool, inventoryImport.importId, page.rows.map((row) => row.itemKey))
    : null

  const evaluation = declineEvaluation(window)

  return {
    sources,
    comparison: filter === 'vendidos' ? window.comparison : undefined,
    declineEvaluation: filter === 'vendidos' ? evaluation : undefined,
    lossWindow: filter === 'por-recuperar' ? productLossWindow : undefined,
    inventoryCoverage: coverage?.coverage ?? null,
    reason: inventoryImport ? undefined : 'no-inventory-data',
    total,
    hasMore: page.hasMore,
    rows: page.rows.map((row) => {
      const item = stock?.get(row.itemKey) ?? null

      return withoutCost(
        {
          ...row,
          ...(filter === 'vendidos'
            ? variationFields(evaluation, row.revenue, row.previousRevenue)
            : { variation: undefined, variationPercentage: undefined }),
          // Missing inventory data stays missing (null), never 0.
          onHand: item?.onHand ?? null,
          pendingReceiptUnits: item?.pendingReceiptUnits ?? null,
          catalogStatus: item?.catalogStatus ?? null,
          lastSaleDate: item?.lastSaleDate ?? null,
        },
        ['grossProfit', 'previousGrossProfit', 'baseGrossProfit'],
        costVisible,
      )
    }),
  }
}

/** What every row of a list export repeats: the brand, the period and the cutoff date. */
function listExportContext(context) {
  return { brand: context.brandLabel, period: context.period, cutoff: context.dataCutoff, costVisible: context.costVisible }
}

// -- Pieces ---------------------------------------------------------------------

function variationOf(current, previous) {
  if (previous === 0) {
    return current === 0 ? 0 : null
  }

  return (current - previous) / previous
}

/**
 * MB-002-HOTFIX2: amount and % of a row against the comparable period; both null ("—") before business day 10 of an
 * open month (brandRules.declineEvaluation, the same function as every other screen).
 */
function variationFields(evaluation, current, previous) {
  return evaluation.evaluable
    ? { variation: current - previous, variationPercentage: variationOf(current, previous) }
    : { variation: null, variationPercentage: null }
}

/** The table of the month against the month with every variation hidden. */
function hiddenMonthVariations() {
  const none = { amount: null, percentage: null }

  return {
    revenue: none,
    grossProfit: none,
    grossMarginPoints: null,
    customers: none,
    products: none,
    documents: none,
  }
}

export function exportColumns(costVisible) {
  const columns = [
    { key: 'saleDate', label: 'Fecha' },
    { key: 'documentNumber', label: 'Documento' },
    { key: 'customerId', label: 'ID cliente' },
    { key: 'customerName', label: 'Cliente' },
    { key: 'salesRep', label: 'Vendedor' },
    { key: 'location', label: 'Ubicación' },
    { key: 'productCode', label: 'Código de producto' },
    { key: 'model', label: 'Modelo' },
    { key: 'quantity', label: 'Unidades' },
    { key: 'revenue', label: 'Venta' },
  ]

  return costVisible
    ? [
      ...columns,
      { key: 'grossProfit', label: 'Utilidad bruta' },
      { key: 'grossMargin', label: 'Margen' },
    ]
    : columns
}

/** Without cost access the gross profit and margin columns are not even sent. */
export function exportRow(row, costVisible) {
  const { grossProfit, ...visible } = row

  return costVisible
    ? {
      ...visible,
      grossProfit,
      grossMargin: row.revenue !== 0 ? grossProfit / row.revenue : null,
    }
    : visible
}

/** DE LINEA items of the brand with zero stock (MD-002 rules), paged. */
async function loadOutOfStock(pool, brandKey, inventoryImport, dataCutoff, { limit, offset }) {
  if (!inventoryImport) {
    return { reason: 'no-inventory-data', inventoryCoverage: null, total: 0, hasMore: false, rows: [] }
  }

  const { coverage, hasCatalogStatus } = resolveInventoryCoverage(
    await loadInventoryCoverage(pool, inventoryImport.importId),
  )

  if (!hasCatalogStatus) {
    return { reason: 'catalog-status-missing', inventoryCoverage: coverage, total: 0, hasMore: false, rows: [] }
  }

  const items = await (coverage.source === 'items' ? loadInventoryItemRecords : loadInventoryItems)(
    pool,
    inventoryImport.importId,
    [brandKey],
  )
  const salesWindow = resolveSalesWindow(dataCutoff)
  const itemKeys = items
    .filter((item) => item.catalogStatus === MY_DAY_AVAILABILITY_RULES.catalogStatus)
    .map((item) => item.itemKey)
  const [salesByItem, lines] = await Promise.all([
    loadItemSales(pool, itemKeys, salesWindow),
    loadPendingPurchaseOrderLines(pool, { itemKeys }, { mode: 'none' }),
  ])
  const alerts = buildStockAlerts({
    items,
    salesByItem,
    linesByItem: groupLinesByItem(lines),
    window: salesWindow,
    cutoff: dataCutoff,
  })

  const page = pageRows(alerts.outOfStock, limit, offset)

  return {
    inventoryCoverage: coverage,
    salesWindow,
    ...page,
    // The model of each item (sales_facts.model; the key alone when it has none).
    rows: await attachItemModels(pool, page.rows, dataCutoff, inventoryImport.importId),
  }
}
