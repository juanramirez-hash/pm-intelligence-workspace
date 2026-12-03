// PRJ-001C: the year over year comparison of the project invoicing (Análisis > Proyectos), pure rules (no SQL).
//
// It is the comparison of the portfolio of brands (MB-001C) applied to the PROJECT INVOICES: the same windows
// (brandRules.buildYearWindowPlan: equivalent business days of the month, year to date, annual close, with the
// calendar of CAL-001), the same assembly (assembleYearComparison) and the same variations (variationSet). Nothing of
// that is written again here; this file only adds what is specific to the project invoices:
//
//   - the concepts: project invoicing (the sales of the project documents, the same rule as "Facturado del mes"), its
//     % of the total sales of the scope, gross profit and margin (SEC-003D), the projects invoiced and the customers
//     with a project invoice (distinct, in the window);
//   - the COVERAGE: a window that starts before the first project invoice on record is incomplete: its column and its
//     variations are "—" (never 0) with the note "Sin datos de facturas de proyecto antes de <fecha>";
//   - only what was REALIZED: the pipeline has no history before the first load of the snapshots, so the annual close
//     has no projection: the year in course is what was invoiced up to the cutoff;
//   - the wait of business day 10 of an open month: the variations of the equivalent month are "—" (same rule as Marcas).

import {
  assembleYearComparison,
  variationSet,
} from './brandRules.js'

import {
  weekdaysBetween,
} from './metricPeriods.js'

import {
  EMPTY_CALENDAR,
} from './businessCalendar.js'

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value)

const dayBefore = (date) => new Date(Date.parse(`${date}T00:00:00Z`) - 86400000).toISOString().slice(0, 10)

/**
 * A window is complete when the project invoices on record start at or before it, or when every day of the window that
 * comes before the first invoice is not a business day (a window that starts on 1 Jan, a holiday, is complete if the
 * first invoice is the 2nd). Without any invoice on record nothing is complete.
 */
export function coverageComplete(dateFrom, coverageFrom, calendar = EMPTY_CALENDAR) {
  if (!coverageFrom) {
    return false
  }

  if (dateFrom >= coverageFrom) {
    return true
  }

  return weekdaysBetween(dateFrom, dayBefore(coverageFrom), calendar) === 0
}

/** The windows (keys of the plan) that the project invoices on record do not cover. */
export function incompleteWindows(plan, coverageFrom, calendar = EMPTY_CALENDAR) {
  return new Set(
    (plan.windows ?? [])
      .filter((window) => !coverageComplete(window.dateFrom, coverageFrom, calendar))
      .map((window) => window.key),
  )
}

const noVariation = { amount: null, percentage: null }

/** Every variation "—": the equivalent month before business day 10 of an open month, and the annual close. */
export const hiddenVariationSet = () => ({
  revenue: noVariation,
  grossProfit: noVariation,
  grossMarginPoints: null,
  projects: noVariation,
  clients: noVariation,
  sharePoints: null,
})

/** A summed window as the project panel shows it: the concepts of the project invoices and its % of the total sales. */
function projectWindow(window, totals, key) {
  if (!window) {
    return null
  }

  const total = totals.get(key)
  const share = isNumber(total) && total > 0 ? window.revenue / total : null

  return {
    year: window.year,
    periodId: window.periodId,
    dateFrom: window.dateFrom,
    dateTo: window.dateTo,
    workingDays: window.workingDays,
    revenue: window.revenue,
    totalRevenue: isNumber(total) ? total : null,
    share,
    grossProfit: window.grossProfit,
    grossMargin: window.grossMargin,
    // The "products" of the windows count the project ids; the "customers", the customers with a project invoice.
    projects: window.products,
    clients: window.customers,
  }
}

/** The variations of the portfolio (revenue, gross profit, margin, customers, products) in the words of the panel. */
function projectVariations(set, current, other) {
  if (!set) {
    return null
  }

  return {
    revenue: set.revenue,
    grossProfit: set.grossProfit,
    grossMarginPoints: set.grossMarginPoints,
    projects: set.products,
    clients: set.customers,
    // Percentage points of the share of the total sales.
    sharePoints: current && other && isNumber(current.share) && isNumber(other.share)
      ? (current.share - other.share) * 100
      : null,
  }
}

/**
 * The comparison from the sums of each window.
 *
 * @param {object} input
 * @param {object} input.plan buildYearWindowPlan(...)
 * @param {Map<string, object>} input.metrics key -> { revenue, grossProfit, quantity, documents, customers, products, rowCount }
 *   of the project invoices (products = distinct projects)
 * @param {Map<string, number>} input.totals key -> revenue of ALL the sales of the scope
 * @param {{ from: string | null, to: string | null }} input.coverage the first and the last project invoice on record
 * @param {boolean} input.costVisible
 * @param {{ evaluable: boolean, minWorkingDays: number } | null} input.evaluation brandRules.declineEvaluation of the month
 * @param {object} input.calendar
 */
export function assembleProjectYear({
  plan,
  metrics,
  totals,
  coverage,
  costVisible = true,
  evaluation = null,
  calendar = EMPTY_CALENDAR,
}) {
  if (!plan.available) {
    return { ...assembleYearComparison(plan, new Map(), { costVisible }), coverage, declineEvaluation: evaluation }
  }

  const incomplete = incompleteWindows(plan, coverage?.from ?? null, calendar)
  // An incomplete window has no data at all (not zeros): it comes out empty and its variations are "—".
  const cleaned = new Map([...metrics].filter(([key]) => !incomplete.has(key)))
  const base = assembleYearComparison(plan, cleaned, { costVisible, annualTarget: null })
  const year = plan.currentYear
  const missing = (kind, offset) => incomplete.has(`${kind}:${year - offset}`)

  // A window that IS covered and has no project invoice is a real zero (nothing was invoiced), not a missing figure: the
  // portfolio assembly drops a historical year without rows, so it is filled here from the plan. Not covered stays null.
  const zeroWindow = (kind, offset) => {
    const definition = plan.windows.find((item) => item.key === `${kind}:${year - offset}`)

    return definition && !missing(kind, offset)
      ? {
        year: definition.year,
        periodId: definition.periodId,
        dateFrom: definition.dateFrom,
        dateTo: definition.dateTo,
        workingDays: definition.workingDays,
        revenue: 0,
        grossProfit: costVisible ? 0 : null,
        grossMargin: null,
        customers: 0,
        products: 0,
      }
      : null
  }

  const slots = (kind, set, withheld, currentKey = kind) => {
    // The current window of a year that the invoices on record do not cover has no data either (never a zero).
    const rawCurrent = incomplete.has(`${currentKey}:${year}`) ? null : set.current
    const rawPrevious = set.previousYear ?? zeroWindow(kind, 1)
    const rawTwoBack = set.twoYearsBack ?? zeroWindow(kind, 2)
    const current = projectWindow(rawCurrent, totals, `${currentKey}:${year}`)
    const previousYear = projectWindow(rawPrevious, totals, `${kind}:${year - 1}`)
    const twoYearsBack = projectWindow(rawTwoBack, totals, `${kind}:${year - 2}`)
    const variationOf = (given, other) => given ?? variationSet(rawCurrent, other, costVisible)

    return {
      current,
      previousYear,
      twoYearsBack,
      incomplete: { previousYear: missing(kind, 1), twoYearsBack: missing(kind, 2) },
      variations: withheld
        ? { vsPreviousYear: hiddenVariationSet(), vsTwoYearsBack: hiddenVariationSet() }
        : {
          vsPreviousYear: projectVariations(variationOf(set.variations.vsPreviousYear, rawPrevious), current, previousYear),
          vsTwoYearsBack: projectVariations(variationOf(set.variations.vsTwoYearsBack, rawTwoBack), current, twoYearsBack),
        },
    }
  }

  // Business day 10 (the same rule and constant as Marcas): the equivalent month does not compare before it.
  const withheld = evaluation !== null && !evaluation.evaluable

  return {
    available: true,
    currentYear: year,
    closed: plan.closed,
    description: plan.description,
    calendarMissingYears: plan.calendarMissingYears ?? [],
    holidaysExcluded: plan.holidaysExcluded ?? false,
    costHidden: !costVisible,
    // Only what was realized: no projection (the pipeline has no history before the first snapshot).
    realizedOnly: true,
    declineEvaluation: evaluation,
    coverage: { from: coverage?.from ?? null, to: coverage?.to ?? null, incomplete: [...incomplete] },
    monthly: slots('monthly', base.monthly, withheld),
    ytd: slots('ytd', base.ytd, false),
    // The year in course is what was invoiced up to the cutoff (not a projection); the closed years are whole. The year to
    // date is not comparable with a whole year: no variation.
    annual: slots('fy', { current: base.ytd.current, previousYear: base.annual.previousYear, twoYearsBack: base.annual.twoYearsBack, variations: {} }, true, 'ytd'),
  }
}
