// MB-003: rules of the brand "Inteligencia", pure and versioned. No SQL here.
//
// Four blocks, in this order:
//   1. State of the brand: health (four traffic lights, no 0-100 number) apart
//      from the compliance of the month (the close of MB-002).
//   2. Summary in 3 lines, each with its figure (what happens, why it matters,
//      what to do today).
//   3. Risks and opportunities in ONE table: signal, type, figure, impact in $
//      and the tab where the detail is seen. A row without a number is not shown.
//   4. Plan of at most 5 actions, each with its impact, probability and the
//      payload that "Crear acción" sends to /api/actions.
//
// Every figure comes from a rule the server already approved (the month close
// of MB-002, the business calendar, the "por recuperar" customers and products
// of MB-001, the "agotados con demanda" of Mi día, the comparisons). Nothing
// here invents a weight or a threshold: each constant below says where it comes
// from. A figure that has no base is "—" (null), never 0.

import {
  MY_DAY_RULES,
} from './myDayRules.js'

import {
  monthEnd,
  shiftMonth,
} from './metricPeriods.js'

export const BRAND_INTELLIGENCE_RULES = Object.freeze({
  version: 'inteligencia-v1',

  // Decided by the manager (MB-003): lists only show amounts from $1,000. Totals
  // and impact stay complete, with the note "y N más menores a $1,000".
  minimumListedAmount: 1000,

  // Rows shown per list (display only; totals are complete).
  rowsPerList: 5,

  health: Object.freeze({
    // Last 3 closed months against the same 3 of the previous year (sales and
    // margin) or against the 3 before (active customers and products).
    windowMonths: 3,
    // The approved bands: >= -5 % green, -5 % to -15 % amber, below -15 % red.
    // They are the thresholds of Mi día (MY_DAY_RULES): -5 % is "stable" and
    // -15 % is "needs attention".
    greenFrom: -MY_DAY_RULES.stableVariationThreshold,
    amberFrom: MY_DAY_RULES.attentionDeclineThreshold,
    // Overall (decided by the manager): Riesgo = sales in red, or two components
    // in red; Atención = one red that is not sales, or two amber; otherwise
    // Estable.
    riskFromReds: 2,
    attentionFromAmbers: 2,
  }),

  // Customers that fall: those whose purchases of the last 3 closed months fall
  // more than 15 % against the 3 before (the approved red band). The impact is
  // the sum of their falls and the net variation of the brand in the same
  // period is shown next to it. When the brand sales fall against their
  // comparable period (the red band too) it is ONE signal, "Caída de venta",
  // explained by the customers that fell the most in that same window.
  decline: Object.freeze({
    customerFallBelow: MY_DAY_RULES.attentionDeclineThreshold,
    explainRows: 10,
  }),

  // Probability of an action = the rate observed in the last 12 months of the
  // brand; with fewer than 20 observations there is no rate ("—").
  recovery: Object.freeze({
    historyMonths: 12,
    minimumObservations: 20,
  }),

  // Month still open: where the quota falls among the scenarios of MB-002.
  // quota <= conservative -> high; <= accelerated -> possible; above -> unlikely.
  plan: Object.freeze({
    maxActions: 5,
  }),

  // Horizon proposed to "Crear acción" (the PM can change it): what has to be
  // solved this month is immediate; the rest is short term.
  horizons: Object.freeze({
    'brecha-del-mes': 'immediate',
    'agotados-con-demanda': 'immediate',
    'clientes-por-recuperar': 'short',
    'productos-por-recuperar': 'short',
    'caida-de-venta': 'short',
    'clientes-que-bajan': 'short',
    'margen-bajo-objetivo': 'short',
    'proyectos-03-04': 'short',
  }),

  notes: Object.freeze({
    health:
      'Salud = cuatro semáforos de fondo sobre meses cerrados: venta y margen contra los mismos 3 meses del año anterior; clientes y productos activos contra los 3 meses previos. ≥ −5 % verde, −5 % a −15 % ámbar, < −15 % rojo. Riesgo = venta en rojo o dos componentes en rojo; Atención = un rojo que no sea venta o dos ámbar; si no, Estable. No usa el cumplimiento del mes.',
    month:
      'El cumplimiento del mes es el cierre de Pronóstico (venta real, ritmo sin proyectos y proyectos 05–06 ponderados). Con el mes cerrado solo se dice a cuánto de la cuota cerró.',
    outlook:
      'Probabilidad del mes abierto por escenarios: la cuota cae en el escenario conservador (alta), entre el conservador y el acelerado (posible) o arriba del acelerado (improbable).',
    decline:
      'Clientes que bajan = clientes con caída de más de 15 % en los últimos 3 meses cerrados contra los 3 anteriores; el impacto es la suma de sus caídas y se muestra la variación neta de la marca en el mismo periodo. Si la venta de la marca cae contra su periodo comparable es una sola señal, "Caída de venta", con los 10 clientes que más la explican.',
    recovery:
      'Probabilidad de recuperar clientes y productos = tasa observada en la marca en los últimos 12 meses (clientes o productos que cayeron en "por recuperar" y volvieron a comprar el mes siguiente). Con menos de 20 observaciones no hay tasa.',
    manufacturer:
      'Los clientes-fabricante cargados por el administrador (brand_manufacturer_customers) no cuentan como clientes por recuperar ni como clientes que bajan.',
    minimum:
      'Las listas solo muestran montos desde $1,000; los totales y el impacto incluyen todo.',
  }),
})

// -- Small helpers ---------------------------------------------------------------

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value)
const round4 = (value) => Math.round(value * 10_000) / 10_000
const sum = (items, pick) => items.reduce((total, item) => total + pick(item), 0)

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

/** "2026-09" -> "sep 2026". */
export function monthLabel(period) {
  const [year, month] = String(period ?? '').split('-')
  const name = MONTHS[Number(month) - 1]

  return name && year ? `${name} ${year}` : '—'
}

/** $1,234 (MXN, without cents), "—" when missing. */
export function moneyText(value) {
  if (!isNumber(value)) {
    return '—'
  }

  const rounded = Math.round(Math.abs(value))

  return `${value < 0 && rounded !== 0 ? '-' : ''}$${rounded.toLocaleString('en-US')}`
}

/** 0.89 -> "89.0 %". */
export function percentText(value) {
  return isNumber(value) ? `${(value * 100).toFixed(1)} %` : '—'
}

/** 0.013 -> "+1.3 %", -0.05 -> "-5.0 %". */
export function signedPercentText(value) {
  return isNumber(value) ? `${value > 0 ? '+' : ''}${(value * 100).toFixed(1)} %` : '—'
}

// -- Periods -----------------------------------------------------------------------

/**
 * Last CLOSED month the brand page looks at: the selected period, or the last
 * completed month of the data when the selected one is still open (the same
 * anchoring as the loss window of Mi día and Clientes).
 */
export function lastClosedPeriod(period, cutoff) {
  const dataMonth = cutoff.slice(0, 7)
  const completed = cutoff >= monthEnd(dataMonth) ? dataMonth : shiftMonth(dataMonth, -1)

  return period < completed ? period : completed
}

/**
 * Revenue of the brand in the last 3 closed months and in the 3 before (the net
 * variation shown next to the customers that fall). null without a previous base.
 */
export function netRevenueWindows(series, last, months = BRAND_INTELLIGENCE_RULES.health.windowMonths) {
  const windows = healthWindows(last, months)
  const inRange = (range) => {
    const rows = series.filter((row) => row.periodId >= range.from && row.periodId <= range.to)

    return rows.length === 0 ? null : rows.reduce((total, row) => total + (row.revenue ?? 0), 0)
  }
  const current = inRange(windows.current)
  const previous = inRange(windows.previous)

  return current === null || previous === null ? null : { current, previous }
}

/** The three windows of the health, as month ranges (inclusive). */
export function healthWindows(last, months = BRAND_INTELLIGENCE_RULES.health.windowMonths) {
  return {
    current: { from: shiftMonth(last, -(months - 1)), to: last },
    previous: { from: shiftMonth(last, -(2 * months - 1)), to: shiftMonth(last, -months) },
    yearAgo: { from: shiftMonth(last, -(months - 1) - 12), to: shiftMonth(last, -12) },
  }
}

// -- Block 1: health ----------------------------------------------------------------

/** Traffic light of a variation; null without one. */
export function healthBand(variation, rules = BRAND_INTELLIGENCE_RULES) {
  if (!isNumber(variation)) {
    return null
  }

  if (variation >= rules.health.greenFrom) {
    return 'green'
  }

  return variation >= rules.health.amberFrom ? 'amber' : 'red'
}

export const HEALTH_BAND_LABELS = Object.freeze({
  green: 'Verde',
  amber: 'Ámbar',
  red: 'Rojo',
})

export const HEALTH_STATE_LABELS = Object.freeze({
  stable: 'Estable',
  attention: 'Atención',
  risk: 'Riesgo',
})

function variationOf(current, comparison) {
  if (!isNumber(current) || !isNumber(comparison) || comparison === 0) {
    return null
  }

  return round4(current / comparison - 1)
}

function component(key, label, basis, current, comparison, extra = {}) {
  const variation = variationOf(current, comparison)

  return {
    key,
    label,
    basis,
    current: isNumber(current) ? current : null,
    comparison: isNumber(comparison) ? comparison : null,
    variation,
    band: healthBand(variation),
    ...extra,
  }
}

const sumPeriods = (series, range, field) => {
  const rows = series.filter((row) => row.periodId >= range.from && row.periodId <= range.to)

  return rows.length === 0 ? null : sum(rows, (row) => row[field] ?? 0)
}

/**
 * The four health components and the overall state.
 *
 * series: monthly rows { periodId, revenue, grossProfit } of the brand.
 * distinct: { current: { customers, products }, previous: { customers, products } }
 *   distinct customers and products sold in each 3-month window.
 * Revenue: positive in both windows; otherwise there is no comparison ("—").
 * Margin: only with cost access; its variation is relative (margin / margin of
 * the year before - 1) so the same bands apply.
 */
export function buildHealth({ series, distinct, costVisible, last }, rules = BRAND_INTELLIGENCE_RULES) {
  const windows = healthWindows(last, rules.health.windowMonths)
  const revenueNow = sumPeriods(series, windows.current, 'revenue')
  const revenueYear = sumPeriods(series, windows.yearAgo, 'revenue')
  const grossNow = sumPeriods(series, windows.current, 'grossProfit')
  const grossYear = sumPeriods(series, windows.yearAgo, 'grossProfit')
  const positive = (value) => (isNumber(value) && value > 0 ? value : null)
  const marginNow = positive(revenueNow) && isNumber(grossNow) ? grossNow / revenueNow : null
  const marginYear = positive(revenueYear) && isNumber(grossYear) ? grossYear / revenueYear : null
  const components = [
    component('revenue', 'Venta', 'Últimos 3 meses cerrados contra los mismos 3 del año anterior', positive(revenueNow), positive(revenueYear), {
      windows: { current: windows.current, comparison: windows.yearAgo },
    }),
    component('customers', 'Clientes activos', 'Últimos 3 meses cerrados contra los 3 previos', distinct?.current?.customers ?? null, distinct?.previous?.customers ?? null, {
      windows: { current: windows.current, comparison: windows.previous },
    }),
    component('products', 'Productos activos', 'Últimos 3 meses cerrados contra los 3 previos', distinct?.current?.products ?? null, distinct?.previous?.products ?? null, {
      windows: { current: windows.current, comparison: windows.previous },
    }),
    costVisible
      ? component('margin', 'Margen', 'Últimos 3 meses cerrados contra los mismos 3 del año anterior', marginNow, marginYear, {
        windows: { current: windows.current, comparison: windows.yearAgo },
        points: isNumber(marginNow) && isNumber(marginYear) ? round4((marginNow - marginYear) * 100) : null,
      })
      : {
        key: 'margin',
        label: 'Margen',
        basis: 'Últimos 3 meses cerrados contra los mismos 3 del año anterior',
        current: null,
        comparison: null,
        variation: null,
        band: null,
        costHidden: true,
      },
  ]
  const evaluated = components.filter((item) => item.band !== null)
  const reds = evaluated.filter((item) => item.band === 'red').length
  const ambers = evaluated.filter((item) => item.band === 'amber').length
  let state = null

  if (evaluated.length > 0) {
    const revenueRed = evaluated.some((item) => item.key === 'revenue' && item.band === 'red')

    if (revenueRed || reds >= rules.health.riskFromReds) {
      state = 'risk'
    } else if (reds >= 1 || ambers >= rules.health.attentionFromAmbers) {
      state = 'attention'
    } else {
      state = 'stable'
    }
  }

  return {
    last,
    windows,
    components,
    state,
    stateLabel: state ? HEALTH_STATE_LABELS[state] : null,
    evaluated: evaluated.length,
  }
}

// -- Block 1: compliance of the month ------------------------------------------------

/**
 * Where the quota falls among the scenarios of the close (open month only).
 * alta: the quota is within the conservative scenario; posible: within the
 * accelerated one; improbable: above it. No quota or no close: null.
 */
export function outlookOf(target, scenarios) {
  const conservative = scenarios?.conservative?.revenue
  const accelerated = scenarios?.accelerated?.revenue

  if (!isNumber(target) || target <= 0 || !isNumber(conservative) || !isNumber(accelerated)) {
    return null
  }

  if (target <= conservative) {
    return 'alta'
  }

  return target <= accelerated ? 'posible' : 'improbable'
}

export const OUTLOOK_LABELS = Object.freeze({
  alta: 'Alta',
  posible: 'Posible',
  improbable: 'Improbable',
})

/**
 * The compliance of the month from the close of MB-002.
 * forecast: the brand row of computeForecast (revenue, target, close,
 * attainment, gap, neededDaily, scenarios).
 */
export function buildMonthStatus({ periodStatus, forecast }) {
  if (periodStatus === 'after-cutoff') {
    return { state: 'after-cutoff', text: 'Mes posterior al corte de datos: aún no hay venta para evaluar.' }
  }

  const revenue = forecast?.revenue ?? null
  const target = isNumber(forecast?.target) && forecast.target > 0 ? forecast.target : null
  const attainment = target !== null && isNumber(revenue) ? round4(revenue / target) : null

  if (periodStatus === 'closed') {
    return {
      state: 'closed',
      revenue,
      target,
      attainment,
      gap: target !== null && isNumber(revenue) ? Math.max(target - revenue, 0) : null,
      text: attainment === null
        ? 'Mes cerrado. Sin cuota registrada.'
        : `Mes cerrado al ${percentText(attainment)} de la cuota.`,
    }
  }

  return {
    state: 'open',
    revenue,
    target,
    attainment,
    close: forecast?.close ?? null,
    closeAttainment: forecast?.attainment ?? null,
    gap: forecast?.gap ?? null,
    neededDaily: forecast?.neededDaily ?? null,
    outlook: outlookOf(target, forecast?.scenarios),
    outlookLabel: OUTLOOK_LABELS[outlookOf(target, forecast?.scenarios)] ?? null,
    scenarios: forecast?.scenarios ?? null,
    text: target === null
      ? 'Mes abierto. Sin cuota registrada.'
      : forecast?.close === null || forecast?.close === undefined
        ? 'Mes abierto. Aún no hay días hábiles transcurridos para proyectar el cierre.'
        : `Cierre del mes ${moneyText(forecast.close)} (${percentText(forecast.attainment)} de la cuota de ${moneyText(target)}).`,
  }
}

// -- Recovery rates ----------------------------------------------------------------

/**
 * The 12 windows whose outcome is already known: each ends (last month of
 * inactivity) between last-12 and last-1, and the month after it is observed.
 * Arrays for unnest: base month, the 2 inactive months and the next month.
 */
export function recoveryWindows(last, months = BRAND_INTELLIGENCE_RULES.recovery.historyMonths) {
  const windows = Array.from({ length: months }, (_, index) => shiftMonth(last, -months + index))

  return {
    base: windows.map((end) => shiftMonth(end, -2)),
    inactiveFirst: windows.map((end) => shiftMonth(end, -1)),
    inactiveLast: windows,
    next: windows.map((end) => shiftMonth(end, 1)),
  }
}

/** { rate, observations, recovered } or null without enough observations. */
export function recoveryRate({ observations, recovered }, rules = BRAND_INTELLIGENCE_RULES) {
  const total = Number(observations)

  if (!Number.isFinite(total) || total < rules.recovery.minimumObservations) {
    return null
  }

  return {
    rate: round4(Number(recovered) / total),
    observations: total,
    recovered: Number(recovered),
  }
}

// -- Block 3: risks and opportunities --------------------------------------------------

const SIGNAL_TABS = Object.freeze({
  'clientes-por-recuperar': { tab: 'clientes', filter: 'por-recuperar' },
  'clientes-que-bajan': { tab: 'clientes', filter: 'bajan' },
  'productos-por-recuperar': { tab: 'productos', filter: 'por-recuperar' },
  'agotados-con-demanda': { tab: 'productos', filter: 'agotados' },
  'caida-de-venta': { tab: 'ventas', filter: null },
  'margen-bajo-objetivo': { tab: 'ventas', filter: null },
  'brecha-del-mes': { tab: 'pronostico', filter: null },
  'proyectos-03-04': { tab: 'pronostico', filter: null },
})

const plural = (count, one, many) => (count === 1 ? one : many)

function moreNote(belowMinimum, minimum) {
  return belowMinimum > 0 ? `y ${belowMinimum} más menores a ${moneyText(minimum)}` : null
}

const hasAmount = (value) => isNumber(value) && value > 0

function signal(code, type, title, data, amount, extra = {}) {
  return {
    code,
    type,
    title,
    data,
    amount: Math.round(amount),
    link: SIGNAL_TABS[code],
    horizon: BRAND_INTELLIGENCE_RULES.horizons[code],
    rows: [],
    moreNote: null,
    ...extra,
  }
}

/**
 * The signals that have a number. Order: the largest impact first.
 *
 * input:
 *   periodStatus, costVisible
 *   month           buildMonthStatus
 *   lossWindow      { baseFrom, baseTo, inactiveFrom, inactiveTo } (months)
 *   lostCustomers   { count, revenue, belowMinimum, rows }
 *   lostProducts    { count, revenue, belowMinimum, rows }
 *   outOfStock      { count, monthlyRevenue, belowMinimum, rows } | null
 *   windows         healthWindows(last)
 *   revenueChange   { current, previous } (comparison windows of MB-001)
 *   fallingCustomers{ count, amount, belowMinimum, rows } the customers that fell
 *                   the most in the SAME comparison window (explain the sales fall)
 *   decliningCustomers { count, amount, belowMinimum, rows, stoppedAmount }
 *                   customers with a fall of more than 15 % in the last 3 closed
 *                   months against the 3 before
 *   netVariation    { current, previous } revenue of the brand in those two windows
 *   opportunity     { count, amount, belowMinimum, rows } (projects 03-04)
 *   margin          { actual, target, revenue } | null (only with costs)
 */
export function buildSignals(input, rules = BRAND_INTELLIGENCE_RULES) {
  const minimum = rules.minimumListedAmount
  const signals = []
  const closed = input.periodStatus === 'closed'
  const open = input.periodStatus === 'open'
  const lossWindow = input.lossWindow

  const lostCustomers = input.lostCustomers

  if (lostCustomers && hasAmount(lostCustomers.revenue)) {
    signals.push(signal(
      'clientes-por-recuperar',
      'risk',
      'Clientes por recuperar',
      `${lostCustomers.count} ${plural(lostCustomers.count, 'cliente compró', 'clientes compraron')} en ${monthLabel(lossWindow?.baseFrom)} y ${plural(lostCustomers.count, 'no ha vuelto', 'no han vuelto')} en los 2 meses siguientes.`,
      lostCustomers.revenue,
      { count: lostCustomers.count, rows: lostCustomers.rows, moreNote: moreNote(lostCustomers.belowMinimum, minimum) },
    ))
  }

  const lostProducts = input.lostProducts

  if (lostProducts && hasAmount(lostProducts.revenue)) {
    signals.push(signal(
      'productos-por-recuperar',
      'risk',
      'Productos por recuperar',
      `${lostProducts.count} ${plural(lostProducts.count, 'producto vendió', 'productos vendieron')} en ${monthLabel(lossWindow?.baseFrom)} y ${plural(lostProducts.count, 'no se ha vuelto', 'no se han vuelto')} a vender en los 2 meses siguientes.`,
      lostProducts.revenue,
      { count: lostProducts.count, rows: lostProducts.rows, moreNote: moreNote(lostProducts.belowMinimum, minimum) },
    ))
  }

  const outOfStock = input.outOfStock

  if (outOfStock && hasAmount(outOfStock.monthlyRevenue)) {
    signals.push(signal(
      'agotados-con-demanda',
      'risk',
      'Agotados con demanda',
      `${outOfStock.count} ${plural(outOfStock.count, 'producto de línea agotado con venta', 'productos de línea agotados con venta')} en los últimos 3 meses.`,
      outOfStock.monthlyRevenue,
      { count: outOfStock.count, rows: outOfStock.rows, moreNote: moreNote(outOfStock.belowMinimum, minimum) },
    ))
  }

  // Sales fall against the comparable period (red band): ONE signal, explained by
  // the customers that fell the most. Otherwise the customers that fall alone.
  const change = input.revenueChange
  const variation = change && isNumber(change.previous) && change.previous > 0
    ? (change.current - change.previous) / change.previous
    : null
  const falling = input.fallingCustomers
  const declining = input.decliningCustomers
  const net = input.netVariation && isNumber(input.netVariation.previous) && input.netVariation.previous > 0
    ? (input.netVariation.current - input.netVariation.previous) / input.netVariation.previous
    : null
  const netText = net === null ? '' : ` La venta neta de la marca en el mismo periodo es ${signedPercentText(net)}.`

  if (variation !== null && variation < rules.decline.customerFallBelow) {
    signals.push(signal(
      'caida-de-venta',
      'risk',
      'Caída de venta',
      `La venta del periodo (${moneyText(change.current)}) cae ${percentText(-variation)} contra su periodo comparable (${moneyText(change.previous)}).${falling && falling.count > 0 ? ` ${falling.count} ${plural(falling.count, 'cliente compra', 'clientes compran')} menos; los que más la explican están en la lista.` : ''}`,
      change.previous - change.current,
      {
        count: falling?.count ?? null,
        rows: falling?.rows ?? [],
        moreNote: falling ? moreNote(falling.belowMinimum, minimum) : null,
      },
    ))
  } else if (declining && hasAmount(declining.amount)) {
    const windows = input.windows
    const period = windows
      ? ` (${monthLabel(windows.current.from)} a ${monthLabel(windows.current.to)}) contra los 3 anteriores`
      : ' contra los 3 anteriores'

    signals.push(signal(
      'clientes-que-bajan',
      'risk',
      'Clientes que bajan',
      `${declining.count} ${plural(declining.count, 'cliente cae', 'clientes caen')} más de 15 % en los últimos 3 meses cerrados${period}.${netText}`,
      declining.amount,
      {
        count: declining.count,
        rows: declining.rows,
        moreNote: moreNote(declining.belowMinimum, minimum),
        netVariation: net,
        stoppedAmount: declining.stoppedAmount ?? null,
      },
    ))
  }

  if (open && input.month && hasAmount(input.month.gap)) {
    signals.push(signal(
      'brecha-del-mes',
      'risk',
      'Brecha del mes',
      `El cierre del mes queda ${moneyText(input.month.gap)} debajo de la cuota${isNumber(input.month.neededDaily) ? `; se necesitan ${moneyText(input.month.neededDaily)} de venta diaria` : ''}.`,
      input.month.gap,
    ))
  }

  const margin = input.margin

  if (input.costVisible && margin && isNumber(margin.actual) && isNumber(margin.target) && isNumber(margin.revenue) && margin.actual < margin.target) {
    const impact = (margin.target - margin.actual) * margin.revenue

    if (impact > 0) {
      signals.push(signal(
        'margen-bajo-objetivo',
        'risk',
        'Margen bajo el objetivo',
        `El margen del periodo es ${percentText(margin.actual)} y el objetivo de la plantilla de cuotas es ${percentText(margin.target)}.`,
        impact,
      ))
    }
  }

  const opportunity = input.opportunity

  if (!closed && opportunity && hasAmount(opportunity.amount)) {
    signals.push(signal(
      'proyectos-03-04',
      'opportunity',
      'Proyectos 03–04 fuera del cierre',
      `${opportunity.count} ${plural(opportunity.count, 'proyecto', 'proyectos')} en etapa 03–04 con facturación estimada en el mes; no suman al cierre.`,
      opportunity.amount,
      { count: opportunity.count, rows: opportunity.rows, moreNote: moreNote(opportunity.belowMinimum, minimum) },
    ))
  }

  return signals.sort((left, right) => right.amount - left.amount || left.code.localeCompare(right.code))
}

// -- Block 4: plan of action ----------------------------------------------------------------

const ACTION_TITLES = Object.freeze({
  'clientes-por-recuperar': 'Recuperar clientes sin compra',
  'productos-por-recuperar': 'Reactivar productos sin venta',
  'agotados-con-demanda': 'Surtir productos agotados con demanda',
  'caida-de-venta': 'Revisar la caída de venta',
  'clientes-que-bajan': 'Atender a los clientes que bajan',
  'margen-bajo-objetivo': 'Proteger el margen',
  'brecha-del-mes': 'Cerrar la brecha del mes',
  'proyectos-03-04': 'Dar seguimiento a los proyectos 03–04',
})

const rowName = (row) => row.customerName ?? row.model ?? row.itemCode ?? row.name ?? row.projectId ?? row.customerId ?? row.itemKey ?? '—'

/** "Nombre ($1,234), Nombre ($900)" for the listed rows. */
export function namesText(rows, limit = 3) {
  return rows
    .slice(0, limit)
    .map((row) => `${rowName(row)} (${moneyText(row.baseRevenue ?? row.decline ?? row.monthlyRevenue ?? row.amount)})`)
    .join(', ')
}

/**
 * The plan: at most 5 actions, one per signal, the largest impact first. The
 * probability is the observed rate of the brand (customers and products), the
 * outlook of the close (gap of the month) or "—" when there is no base.
 *
 * rates: { customers, products } from recoveryRate (or null).
 */
export function buildPlan({ signals, rates, month, brandKey, brandLabel, period }, rules = BRAND_INTELLIGENCE_RULES) {
  return signals.slice(0, rules.plan.maxActions).map((item, index) => {
    const rate = item.code === 'clientes-por-recuperar'
      ? rates?.customers ?? null
      : item.code === 'productos-por-recuperar' ? rates?.products ?? null : null
    const outlook = item.code === 'brecha-del-mes' ? month?.outlook ?? null : null
    const names = item.rows.length > 0
      ? namesText(item.rows, item.code === 'caida-de-venta' ? rules.decline.explainRows : 3)
      : ''
    const detail = [item.data, names ? `${item.code === 'caida-de-venta' ? 'Los que más la explican' : 'Principales'}: ${names}.` : null, item.moreNote ? `${item.moreNote[0].toUpperCase()}${item.moreNote.slice(1)}.` : null]
      .filter(Boolean)
      .join(' ')

    return {
      rank: index + 1,
      code: item.code,
      title: ACTION_TITLES[item.code],
      detail,
      amount: item.amount,
      // What the observed rate says could come back (customers and products).
      expectedAmount: rate ? Math.round(item.amount * rate.rate) : null,
      probability: rate
        ? { kind: 'historical', rate: rate.rate, observations: rate.observations }
        : outlook
          ? { kind: 'outlook', state: outlook }
          : null,
      link: item.link,
      horizon: item.horizon,
      create: {
        brandId: brandKey,
        periodId: period,
        title: `${ACTION_TITLES[item.code]} · ${brandLabel}`,
        description: detail,
        horizon: item.horizon,
        origin: 'rule',
        originRuleCode: `inteligencia.${item.code}`,
        originEntityType: 'brand',
        originEntityId: brandKey,
        metricKind: 'revenue',
        evidence: {
          rule: rules.version,
          signal: item.code,
          amount: item.amount,
          count: item.count ?? null,
          period,
        },
      },
    }
  })
}

// -- Block 2: summary in 3 lines -----------------------------------------------------------------

/**
 * What happens / why it matters / what to do today, each with its figure. A line
 * without data is null (no generic phrase).
 */
export function buildSummary({ health, month, signals, plan }) {
  const happens = month?.state === 'after-cutoff'
    ? null
    : [month?.text, health?.state ? `Salud de la marca: ${health.stateLabel}.` : null].filter(Boolean).join(' ') || null
  const top = signals[0] ?? null
  const matters = top
    ? `${top.title}: ${top.data} Impacto ${moneyText(top.amount)}.`
    : null
  const first = plan[0] ?? null
  const today = first ? `${first.title}. ${first.detail}`.trim() : null

  return {
    happens: happens ? { text: happens } : null,
    matters: matters ? { text: matters, signal: top.code, amount: top.amount } : null,
    today: today ? { text: today, action: first.code, amount: first.amount } : null,
  }
}
