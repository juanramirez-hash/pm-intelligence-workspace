// PRJ-001: the rules of the project analysis module (Análisis > Proyectos), in ONE place. Pure functions, no
// database. The reads are in projectsService.js, the endpoint in routes/projectAnalysis.js.
//
// Reused, not copied: the stages 05-06 and their probabilities (forecastRules.js: pipelineContribution), the
// exchange rate of the billing month and the amount already billed after the load (forecastService.js), the page size
// and the maximum of an Excel (brandRules.js).
//
// Decided for the module (Juan, PRJ-001):
//   - Alive = the stages 01-06 of the LATEST projects load, not repeated. Closed (07, 08) projects are out.
//   - % facturado = invoiced_amount / (invoiced_amount + amount_to_close), both of the report (USD).
//     "Muy poco facturado" = less than LOW_BILLED_RATIO (10 %).
//   - Fecha recorrida = current billing date - the FIRST billing date of the history, MOVED_DATE_DAYS (60) or more.
//   - Concentration alert: a project with CONCENTRATION_SHARE (30 %) or more of the weighted amount of the month.
//   - Brand: the amount to close and the weighted by PRIMARY brand (as the month close does); the billed by the brand
//     of each ITEM. A project enters a brand selection if its primary brand OR any billed brand is in it, but only the
//     primary brand makes it count in the amounts to close and the weighted (the pipeline is never counted twice).
//   - The responsible people (PM, BD, executive) and the branch are the text of the file ("RH### NOMBRE").

import {
  BRAND_RULES,
} from './brandRules.js'

import {
  FORECAST_RULES,
} from './forecastRules.js'

import {
  normalizeSearchValue,
} from './globalSearchService.js'

export const LOW_BILLED_RATIO = 0.1
export const MOVED_DATE_DAYS = 60
export const CONCENTRATION_SHARE = 0.3

export const PROJECT_RULES = Object.freeze({
  version: 'proyectos-v1',
  aliveStatusCodes: Object.freeze(['01', '02', '03', '04', '05', '06']),
  matureStatusCodes: FORECAST_RULES.matureStatusCodes,
  lowBilledRatio: LOW_BILLED_RATIO,
  movedDateDays: MOVED_DATE_DAYS,
  concentrationShare: CONCENTRATION_SHARE,
  concentrationTop: 5,
  pageLimit: BRAND_RULES.pageLimit,
  exportMaxRows: BRAND_RULES.exportMaxRows,
  sorts: Object.freeze(['weighted', 'amount', 'billing-date', 'billed', 'moved', 'name']),
  // The filter value of "sin PM / BD / ejecutivo / sucursal asignado" (the file leaves them empty).
  noValue: '__none__',
  notes: Object.freeze({
    alive: 'Proyectos vivos: etapas 01 a 06 de la última carga del archivo de proyectos, sin repetidos. Un proyecto que ya no viene en el archivo salió del reporte y no se cuenta.',
    billedPercentage: '% facturado = monto facturado ÷ (monto facturado + monto por cerrar), ambos del reporte (USD).',
    brand: 'El monto por cerrar y el ponderado cuentan en la marca principal del proyecto; lo facturado, en la marca de cada artículo. Un proyecto entra a una selección de marcas por su marca principal o por alguna marca facturada, pero su pipeline nunca se cuenta dos veces.',
    movedDate: 'Fecha recorrida: la fecha por facturar actual está 60 días o más después de la primera fecha registrada en el historial (que empieza el día del despliegue).',
    concentration: 'Alerta de concentración: un proyecto con 30 % o más del ponderado del mes.',
  }),
})

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value)

/** Whole days from one YYYY-MM-DD date to another (positive when `to` is later). */
export const daysBetween = (from, to) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000)

// -- Per project -----------------------------------------------------------------------------

/**
 * invoiced / (invoiced + toClose), both of the report. null (shown "—") when either is missing or the
 * denominator is not positive: a missing figure is never inferred as 0.
 */
export function billedPercentage(invoiced, toClose) {
  if (!isNumber(invoiced) || !isNumber(toClose)) {
    return null
  }

  const total = invoiced + toClose

  return total > 0 ? invoiced / total : null
}

/** "Muy poco facturado": a known % below the threshold. */
export const isLowBilled = (ratio, threshold = LOW_BILLED_RATIO) => isNumber(ratio) && ratio < threshold

/** Days the billing date moved from the first one on record (positive = later); null without both dates. */
export function movedDays(currentDate, firstDate) {
  return currentDate && firstDate ? daysBetween(firstDate, currentDate) : null
}

/** "Fecha recorrida": it moved MOVED_DATE_DAYS or more. */
export const isMovedDate = (days, minimum = MOVED_DATE_DAYS) => isNumber(days) && days >= minimum

/** A billing date before today (a project without date is not overdue: it is "sin fecha"). */
export const isOverdue = (billingDate, today) => Boolean(billingDate && today && billingDate < today)

// -- Brand scope -----------------------------------------------------------------------------------

/**
 * How a project enters a brand selection (null = every brand, "Todas" without a brand filter):
 *   'primary' - its primary brand is in the selection (or it has none and the view includes the unbranded);
 *   'billed'  - only a brand billed on its items is in the selection;
 *   null      - it does not enter.
 * Only 'primary' counts in the amounts to close and the weighted.
 */
export function projectEntry({ brandKey, billedKeys = [] }, selection, includeUnattributed) {
  if (selection === null) {
    return 'primary'
  }

  if (brandKey === null || brandKey === undefined ? includeUnattributed : selection.has(brandKey)) {
    return 'primary'
  }

  return billedKeys.some((key) => selection.has(key)) ? 'billed' : null
}

// -- Filters -----------------------------------------------------------------------------------

const ALIVE = new Set(PROJECT_RULES.aliveStatusCodes)

/** Matches a text filter: the exact text of the file, or "sin asignar" (empty). */
function matchesText(value, wanted) {
  if (wanted === undefined || wanted === null || wanted === '') {
    return true
  }

  return wanted === PROJECT_RULES.noValue ? !value : value === wanted
}

/**
 * The rows that pass the filters. `filters`: { brandKey, pm, bd, executive, branch, stage, month, q }. The brand
 * filter is already part of the entry (the selection); it is not applied here.
 */
export function applyProjectFilters(rows, filters = {}) {
  const query = normalizeSearchValue(filters.q ?? '')

  return rows.filter((row) =>
    ALIVE.has(row.statusCode) &&
    matchesText(row.pm, filters.pm) &&
    matchesText(row.bd, filters.bd) &&
    matchesText(row.executive, filters.executive) &&
    matchesText(row.branch, filters.branch) &&
    (!filters.stage || row.statusCode === filters.stage) &&
    (!filters.month || filters.month === 'all' || (row.estimatedBillingDate ?? '').slice(0, 7) === filters.month) &&
    (query === '' ||
      normalizeSearchValue(row.projectId).includes(query) ||
      normalizeSearchValue(row.name ?? '').includes(query) ||
      normalizeSearchValue(row.customerName ?? '').includes(query)))
}

// -- Order -------------------------------------------------------------------------------------

// The value each order looks at (null = unknown: it always goes last, whatever the direction).
const sortKeys = {
  weighted: (row) => row.weightedMxn,
  amount: (row) => row.amountToCloseMxn,
  'billing-date': (row) => row.estimatedBillingDate,
  billed: (row) => row.billedPercentage,
  moved: (row) => row.history?.movedDays,
  name: (row) => String(row.name ?? row.projectId).toLowerCase(),
}

const compareValues = (a, b) => (typeof a === 'string' || typeof b === 'string' ? String(a).localeCompare(String(b), 'es') : a - b)

/**
 * A stable order: the chosen one, then the project id. desc = the largest / latest first, asc = the smallest /
 * earliest first (the least billed first, the earliest date first); a project without the value goes last.
 */
export function sortProjects(rows, sort = 'weighted', direction = 'desc') {
  const keyOf = sortKeys[sort] ?? sortKeys.weighted
  const sign = direction === 'asc' ? 1 : -1

  return [...rows].sort((a, b) => {
    const left = keyOf(a) ?? null
    const right = keyOf(b) ?? null

    if (left === null || right === null) {
      return (left === null ? 1 : 0) - (right === null ? 1 : 0) || String(a.projectId).localeCompare(String(b.projectId))
    }

    return sign * compareValues(left, right) || String(a.projectId).localeCompare(String(b.projectId))
  })
}

// -- Concentration ----------------------------------------------------------------------------

/**
 * The projects that weigh the most in the weighted amount of the month. share = weighted / total weighted (the total
 * of the projects that count: primary brand in the selection). alert = share >= the threshold.
 */
export function concentrationOf(rows, { top = PROJECT_RULES.concentrationTop, threshold = CONCENTRATION_SHARE } = {}) {
  const counting = rows.filter((row) => row.contributes && isNumber(row.weightedMxn) && row.weightedMxn > 0)
  const total = counting.reduce((sum, row) => sum + row.weightedMxn, 0)
  const ranked = [...counting]
    .sort((a, b) => b.weightedMxn - a.weightedMxn || String(a.projectId).localeCompare(String(b.projectId)))
    .slice(0, top)
    .map((row) => {
      const share = total > 0 ? row.weightedMxn / total : null

      return {
        projectId: row.projectId,
        name: row.name,
        brandKey: row.primaryBrand?.key ?? null,
        brandLabel: row.primaryBrand?.label ?? null,
        statusCode: row.statusCode,
        weightedMxn: row.weightedMxn,
        share,
        alert: share !== null && share >= threshold,
      }
    })
  const topShare = ranked.reduce((sum, row) => sum + row.weightedMxn, 0)

  return {
    threshold,
    totalWeightedMxn: total,
    projects: counting.length,
    top: ranked,
    topShare: total > 0 ? topShare / total : null,
    alert: ranked.some((row) => row.alert),
  }
}

// -- Indicators ---------------------------------------------------------------------------------

const sumBy = (rows, pick) => rows.reduce((sum, row) => sum + (pick(row) ?? 0), 0)
const usdOf = (row) => (row.currency === 'USD' ? row.amountToClose : null)

/** Amount to close of a group: how many, USD of the report, MXN with the rate of the month and the ones without rate. */
function toCloseGroup(rows) {
  return {
    count: rows.length,
    usd: sumBy(rows, usdOf),
    mxn: sumBy(rows, (row) => row.amountToCloseMxn),
    withoutRate: rows.filter((row) => row.amountToClose > 0 && row.amountToCloseMxn === null).length,
    otherCurrency: rows.filter((row) => row.currency !== 'USD').length,
  }
}

/**
 * The indicators of the month from the rows already built (alive, in the selection, with the filters).
 *   toClose.all    every stage 01-06 (the projects that COUNT: primary brand in the selection)
 *   toClose.mature the stages 05-06, with the net and the weighted amount (the pipeline of the close)
 *   overdue        a billing date before today
 *   lowBilled      a known % below 10 %
 *   movedDates     60 days or more after the first date on record
 * `billedMonth` (the invoicing of the month in MXN) is added by the service: it comes from the sales, not from the rows.
 */
export function buildIndicators(rows, { hasHistory = false } = {}) {
  const counting = rows.filter((row) => row.contributes)
  const mature = counting.filter((row) => PROJECT_RULES.matureStatusCodes.includes(row.statusCode))

  return {
    toClose: {
      all: toCloseGroup(counting),
      mature: {
        ...toCloseGroup(mature),
        netMxn: sumBy(mature, (row) => row.netMxn),
        weightedMxn: sumBy(mature, (row) => row.weightedMxn),
      },
    },
    overdue: {
      count: rows.filter((row) => row.overdue).length,
      usd: sumBy(rows.filter((row) => row.overdue), usdOf),
    },
    lowBilled: {
      threshold: LOW_BILLED_RATIO,
      count: rows.filter((row) => row.lowBilled).length,
      usd: sumBy(rows.filter((row) => row.lowBilled), usdOf),
      // Without the report figures the % is unknown ("—"): counted apart, never as 0 %.
      withoutData: rows.filter((row) => row.billedPercentage === null).length,
    },
    movedDates: {
      minimumDays: MOVED_DATE_DAYS,
      count: rows.filter((row) => row.history?.movedDate).length,
      // Without history (before the first load after the deploy) nothing can be "recorrida".
      hasHistory,
    },
  }
}

// -- Pipeline by month and stage ----------------------------------------------------------------

/** The amount to close by billing month and stage (the projects that count), the months in order, without date apart. */
export function pipelineByMonth(rows) {
  const months = new Map()

  for (const row of rows.filter((item) => item.contributes)) {
    const key = row.estimatedBillingDate ? row.estimatedBillingDate.slice(0, 7) : null
    const month = months.get(key) ?? { month: key, ...emptyMonth() }
    const stage = month.stages[row.statusCode] ?? { count: 0, usd: 0, mxn: 0 }

    stage.count += 1
    stage.usd += usdOf(row) ?? 0
    stage.mxn += row.amountToCloseMxn ?? 0
    month.stages[row.statusCode] = stage
    month.count += 1
    month.usd += usdOf(row) ?? 0
    month.mxn += row.amountToCloseMxn ?? 0
    month.weightedMxn += row.weightedMxn ?? 0
    months.set(key, month)
  }

  return [...months.values()].sort((a, b) => (a.month ?? '9999').localeCompare(b.month ?? '9999'))
}

const emptyMonth = () => ({ stages: {}, count: 0, usd: 0, mxn: 0, weightedMxn: 0 })

// -- Options of the filters -------------------------------------------------------------------------

/** The distinct values of a text field among the rows, with their counts; the empty ones as "sin asignar". */
export function textOptions(rows, pick, noLabel) {
  const counts = new Map()

  for (const row of rows) {
    const value = pick(row) || PROJECT_RULES.noValue

    counts.set(value, (counts.get(value) ?? 0) + 1)
  }

  return [...counts.entries()]
    .map(([value, count]) => ({ value, label: value === PROJECT_RULES.noValue ? noLabel : value, count }))
    .sort((a, b) =>
      (a.value === PROJECT_RULES.noValue ? 1 : 0) - (b.value === PROJECT_RULES.noValue ? 1 : 0) ||
      a.label.localeCompare(b.label, 'es'))
}
