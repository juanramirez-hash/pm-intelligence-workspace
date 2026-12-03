// MB-002: the single rule of the month close ("cierre del mes"), pure, without
// SQL. Mi día, the brand page (header and Pronóstico tab) and /forecast use it.
//
//   close = real sales of the month (transactional + billed projects)
//         + transactional daily pace x remaining business days
//         + mature pipeline (projects 05-06 billing in the month, not billed yet)
//           weighted by the probability of its stage
//
// - Real sales are the sales_facts of the month to the data cutoff. A project
//   invoice is already inside them (it is matched to its sales document), so
//   the split only labels the lines: projects billed + transactional = real.
// - The pace is the TRANSACTIONAL sales (without projects) divided by the
//   business days elapsed (businessCalendar.js) times the days remaining.
// - A closed month, or an open one with no business days remaining, closes at
//   the real sales and nothing more. Before the first business day there is no
//   pace: the close is missing (null), never inferred.
// - Scenarios scale only what has not happened yet (pace x remaining days +
//   weighted pipeline); the real sales are never scaled.
// - "Venta diaria necesaria" (MB-002-HOTFIX1) is NOT part of the close: it is the TOTAL daily sales needed to
//   reach 100 % of the quota, (quota - real sales) / business days remaining (neededDailySales). The weighted
//   projects are NOT subtracted: the billing of projects adds to the daily number, it does not replace it.

export const FORECAST_RULES = Object.freeze({
  version: 'cierre-v1',

  // Fixed probability of each mature stage (decision MB-002): 06 = 80 %,
  // 05 = 60 %. The closing_probability of the file is informative only.
  stageProbabilities: Object.freeze({ '05': 0.6, '06': 0.8 }),

  // Stages inside the close, and the opportunity that stays outside of it.
  matureStatusCodes: Object.freeze(['05', '06']),
  opportunityStatusCodes: Object.freeze(['03', '04']),

  // A projects import older than this many days is reported in the quality line.
  projectsStaleAfterDays: 7,

  // Closed periods read for the volatility and the confidence of the spread.
  lookbackPeriods: 6,

  // Confidence score (same points as the previous Pronóstico baseline engine).
  confidence: Object.freeze({
    pointsPerHistoryPeriod: 5,
    historyMaximum: 30,
    consecutiveHistory: 10,
    paceAvailable: 20,
    progressMaximum: 15,
    seasonalReference: 10,
    stabilityMaximum: 15,
    highFrom: 75,
    mediumFrom: 50,
  }),

  // Scenario spread: 5 / 10 / 15 % by confidence plus the volatility, kept
  // between 5 and 20 %. Conservative = 1 - spread, accelerated = 1 + spread.
  spread: Object.freeze({
    high: 0.05,
    medium: 0.1,
    low: 0.15,
    volatilityWeight: 0.15,
    volatilityCap: 0.05,
    volatilityWhenUnknown: 0.1,
    minimum: 0.05,
    maximum: 0.2,
  }),

  notes: Object.freeze({
    close:
      'Cierre = venta real + ritmo transaccional × días hábiles restantes + proyectos 05–06 por facturar, ponderados por etapa (06 = 80 %, 05 = 60 %).',
    scenarios:
      'Los escenarios mueven solo lo que aún no ocurre (ritmo restante y proyectos ponderados); la venta real no se escala.',
    neededDaily:
      'Venta diaria necesaria = (cuota − venta real) ÷ días hábiles restantes del calendario: el total diario para llegar al 100 % de la cuota. No resta los proyectos por facturar: su facturación se suma a la diaria. Mes cerrado o sin cuota: sin dato (—); cuota alcanzada: $0.',
    projects:
      'La facturación de proyectos ya está dentro de la venta real: se separa del ritmo transaccional, no se suma otra vez.',
    projectAmount:
      'Por facturar de un proyecto = Monto por cerrar (ya es solo lo pendiente) convertido a MXN menos lo facturado del proyecto después de la última carga de proyectos, mínimo 0.',
    grossProfit:
      'La utilidad bruta proyectada usa venta real y ritmo transaccional; los proyectos por facturar no estiman utilidad bruta.',
  }),
})

const roundRatio = (value) => Math.round(value * 10_000) / 10_000
const clamp = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value))
const isNumber = (value) => typeof value === 'number' && Number.isFinite(value)

// -- Pipeline -----------------------------------------------------------------

/** Probability of a mature stage; null for any other status (never invented). */
export function stageProbability(statusCode, rules = FORECAST_RULES) {
  return rules.stageProbabilities[statusCode] ?? null
}

/**
 * Pipeline of one project in MXN.
 * - amountToClose: "Monto por cerrar", already only what is pending, in the
 *   currency of the project.
 * - rate: currency -> MXN of the billing month (1 for MXN); null = missing.
 * - billedAfterImport: MXN billed by the project (matched documents) dated
 *   after the last projects import; it is already part of the real sales.
 * Without a rate or with an invalid amount nothing is added (status says why).
 */
export function pipelineContribution({ amountToClose, rate, billedAfterImport = 0, statusCode }, rules = FORECAST_RULES) {
  const probability = stageProbability(statusCode, rules)

  if (!isNumber(amountToClose) || amountToClose <= 0) {
    return { status: 'invalid-amount', probability, amountMxn: null, billedMxn: billedAfterImport, netMxn: 0, weightedMxn: 0 }
  }

  if (!isNumber(rate) || rate <= 0) {
    return { status: 'missing-rate', probability, amountMxn: null, billedMxn: billedAfterImport, netMxn: 0, weightedMxn: 0 }
  }

  if (probability === null) {
    return { status: 'no-probability', probability, amountMxn: amountToClose * rate, billedMxn: billedAfterImport, netMxn: 0, weightedMxn: 0 }
  }

  const amountMxn = amountToClose * rate
  const netMxn = Math.max(0, amountMxn - (isNumber(billedAfterImport) ? billedAfterImport : 0))

  return {
    status: 'included',
    probability,
    amountMxn,
    billedMxn: isNumber(billedAfterImport) ? billedAfterImport : 0,
    netMxn,
    weightedMxn: netMxn * probability,
  }
}

// -- Confidence and spread -----------------------------------------------------

/** Coefficient of variation of the closed periods; null with fewer than 2. */
export function coefficientOfVariation(values) {
  if (values.length < 2) {
    return null
  }

  const average = values.reduce((total, value) => total + value, 0) / values.length

  if (average === 0) {
    return values.every((value) => value === 0) ? 0 : null
  }

  const variance = values.reduce((total, value) => total + (value - average) ** 2, 0) / values.length

  return roundRatio(Math.sqrt(variance) / Math.abs(average))
}

export function confidenceLevel(score, rules = FORECAST_RULES) {
  if (score >= rules.confidence.highFrom) {
    return 'high'
  }

  return score >= rules.confidence.mediumFrom ? 'medium' : 'low'
}

/**
 * Confidence score 0-100: history (closed periods), consecutive history, pace
 * available, month progress, same month of the previous year, stability.
 */
export function confidenceScore(
  { historyPeriods, consecutive, elapsed, total, hasSeasonalReference, variation },
  rules = FORECAST_RULES,
) {
  const points = rules.confidence
  let score = Math.min(points.historyMaximum, historyPeriods * points.pointsPerHistoryPeriod)

  if (consecutive) {
    score += points.consecutiveHistory
  }

  if (total > 0 && elapsed > 0) {
    score += points.paceAvailable
    score += Math.min(points.progressMaximum, roundRatio(elapsed / total) * points.progressMaximum)
  }

  if (hasSeasonalReference) {
    score += points.seasonalReference
  }

  if (variation !== null && variation !== undefined) {
    score += (1 - Math.min(1, variation)) * points.stabilityMaximum
  }

  return Math.round(clamp(score, 0, 100) * 100) / 100
}

/** Spread of the scenarios; 0 when the month is closed. */
export function scenarioSpread({ closed, level, variation }, rules = FORECAST_RULES) {
  if (closed) {
    return 0
  }

  const base = rules.spread[level] ?? rules.spread.low
  const volatility = Math.min(
    rules.spread.volatilityCap,
    (variation ?? rules.spread.volatilityWhenUnknown) * rules.spread.volatilityWeight,
  )

  return roundRatio(clamp(base + volatility, rules.spread.minimum, rules.spread.maximum))
}

// -- Sales breakdown (MB-002-HOTFIX2) ---------------------------------------------------

/**
 * THE breakdown of the sales shown in every screen: "día a día" + "proyectos facturados" = the displayed sales, to the
 * peso. The projects are the ones the close already reconciles (forecastRules `actual.project`, the invoices of
 * "Facturas por proyecto" inside sales_facts); the daily sales are what is left of the displayed sales, so the two
 * lines always add up to the number the screen shows. Without projects (0, null or missing) there is no breakdown
 * line: `hasProjects` false.
 *
 * @param {{ revenue: number | null | undefined, project: number | null | undefined }} input
 * @returns {{ revenue: number, daily: number, projects: number, hasProjects: boolean }}
 */
export function salesBreakdown({ revenue, project }) {
  const total = Math.round(isNumber(revenue) ? revenue : 0)
  const projects = Math.min(Math.max(Math.round(isNumber(project) ? project : 0), 0), Math.max(total, 0))

  return { revenue: total, daily: total - projects, projects, hasProjects: projects > 0 }
}

// -- Venta diaria necesaria --------------------------------------------------------

export const NEEDED_DAILY_STATUS_LABELS = Object.freeze({
  needed: null,
  reached: 'Cuota alcanzada',
  closed: 'Mes cerrado',
  'no-target': 'Sin cuota',
  'no-days': 'Sin días hábiles restantes',
})

/**
 * THE rule of the daily sales needed (decision of the manager, MB-002-HOTFIX1), used by Mi día, Pronóstico (portfolio and
 * brand), the brand page, Inteligencia and the exports:
 *
 *   needed daily = (quota - real sales) / business days remaining   (calendar CAL-001), rounded to the peso
 *
 * It is the TOTAL needed to reach 100 %: the weighted projects are not subtracted. The distinction with or
 * without projects is only internal to the CLOSE of the month, which does not change.
 *
 * - closed month (or an open one with no business day left): amount null ("—"), status 'closed'.
 * - no quota: null, 'no-target'.
 * - quota already reached: 0, 'reached' ("Cuota alcanzada").
 * - a month after the cutoff has no sales to judge: null, 'no-days'.
 *
 * @param {{ target: number | null | undefined, revenue: number,
 *   workingDays: { remaining: number } | null | undefined, periodStatus: string }} input
 * @returns {{ amount: number | null, status: keyof typeof NEEDED_DAILY_STATUS_LABELS }}
 */
export function neededDailySales({ target, revenue, workingDays, periodStatus }) {
  const remaining = workingDays?.remaining ?? 0

  if (!isNumber(target) || target <= 0) {
    return { amount: null, status: 'no-target' }
  }

  if (periodStatus === 'closed' || (periodStatus === 'open' && remaining <= 0)) {
    return { amount: null, status: 'closed' }
  }

  if (periodStatus !== 'open') {
    return { amount: null, status: 'no-days' }
  }

  if (revenue >= target) {
    return { amount: 0, status: 'reached' }
  }

  return { amount: Math.round((target - revenue) / remaining), status: 'needed' }
}

// -- The close -------------------------------------------------------------------

/**
 * Close of one brand (or of a portfolio when the sums are given).
 *
 * actual: { transactional, project, transactionalGrossProfit, projectGrossProfit }
 * workingDays: { elapsed, total, remaining }
 * periodStatus: 'open' | 'closed' | 'after-cutoff'
 * pipeline: { raw, weighted }  (MXN)
 */
export function computeClose({ actual, workingDays, periodStatus, pipeline, target = null, spread = 0 }) {
  const transactional = actual.transactional ?? 0
  const project = actual.project ?? 0
  const revenue = transactional + project
  const grossProfitActual = (actual.transactionalGrossProfit ?? 0) + (actual.projectGrossProfit ?? 0)
  const weighted = pipeline?.weighted ?? 0
  const raw = pipeline?.raw ?? 0
  const remaining = workingDays?.remaining ?? 0
  const elapsed = workingDays?.elapsed ?? 0
  const closedMonth = periodStatus === 'closed' || (periodStatus === 'open' && remaining <= 0)
  const hasPace = periodStatus === 'open' && elapsed > 0 && remaining > 0

  let dailyPace = null
  let paceRemaining = 0
  let pipelineIncluded = 0
  let grossProfitPaceRemaining = 0
  let close = null

  if (closedMonth) {
    close = revenue
  } else if (hasPace) {
    dailyPace = transactional / elapsed
    paceRemaining = dailyPace * remaining
    pipelineIncluded = weighted
    grossProfitPaceRemaining = ((actual.transactionalGrossProfit ?? 0) / elapsed) * remaining
    close = revenue + paceRemaining + pipelineIncluded
  }

  const hasTarget = isNumber(target) && target > 0
  const needed = neededDailySales({ target, revenue, workingDays, periodStatus })
  const unrealized = close === null ? null : close - revenue
  const scenario = (factor) => (close === null ? null : revenue + unrealized * factor)
  const scenarios = {
    conservative: scenario(1 - spread),
    expected: close,
    accelerated: scenario(1 + spread),
  }
  const attainmentOf = (value) => (hasTarget && value !== null ? value / target : null)

  return {
    revenue,
    transactional,
    project,
    dailyPace,
    paceRemaining,
    pipelineRaw: closedMonth ? 0 : raw,
    pipelineWeighted: pipelineIncluded,
    close,
    attainment: attainmentOf(close),
    // Gap to the quota at the close (never negative; a surplus is gap 0).
    gap: hasTarget && close !== null ? Math.max(target - close, 0) : null,
    // Daily sales needed to reach 100 % of the quota (the total: the projects are not subtracted).
    neededDaily: needed.amount,
    neededDailyStatus: needed.status,
    spread,
    scenarios: {
      conservative: { revenue: scenarios.conservative, attainment: attainmentOf(scenarios.conservative) },
      expected: { revenue: scenarios.expected, attainment: attainmentOf(scenarios.expected) },
      accelerated: { revenue: scenarios.accelerated, attainment: attainmentOf(scenarios.accelerated) },
    },
    grossProfit: {
      actual: grossProfitActual,
      projected: close === null ? null : grossProfitActual + grossProfitPaceRemaining,
    },
  }
}

/** Sum of the components of several brands (the close of a portfolio is the sum). */
export function sumComponents(items) {
  const sum = (pick) => items.reduce((total, item) => total + pick(item), 0)

  return {
    actual: {
      transactional: sum((item) => item.transactional),
      project: sum((item) => item.project),
      transactionalGrossProfit: sum((item) => item.transactionalGrossProfit ?? 0),
      projectGrossProfit: sum((item) => item.projectGrossProfit ?? 0),
    },
    pipeline: {
      raw: sum((item) => item.pipelineRaw ?? 0),
      weighted: sum((item) => item.pipelineWeighted ?? 0),
    },
  }
}
