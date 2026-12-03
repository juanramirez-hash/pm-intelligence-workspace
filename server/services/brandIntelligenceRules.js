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
  salesBreakdown,
} from './forecastRules.js'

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

  // Sales fall: the sales of the period fall more than 15 % (the approved red
  // band) against their comparable period (the windows of the Ventas tab). It is
  // ONE signal, "Caída de venta", explained by the 10 customers that fell the
  // most in that same window. "Clientes que bajan" is only a filter of the
  // Clientes tab: against 3 months in B2B it gives gross figures with no meaning
  // (customers with no purchases are already "por recuperar").
  decline: Object.freeze({
    salesFallBelow: MY_DAY_RULES.attentionDeclineThreshold,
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
    'margen-bajo-objetivo': 'short',
    'proyectos-03-04': 'short',
  }),

  // MB-004 "Clientes que impulsan la venta" (decided by the manager, dec 2026).
  // The mirror of "Caída de venta": the same comparison window of the Ventas tab
  // and the same wait for business day 10 of an open month. It is a block of its
  // own (not a signal of the table): who grew, what kind of customer it is and
  // whether to follow it up or treat it as a one-off sale.
  drivers: Object.freeze({
    version: 'impulsores-v1',
    // The 10 customers that grew the most (the same number as "Caída de venta").
    customerRows: 10,
    // The products that grew the most (rowsPerList) and, per row, its top 3.
    productRows: 5,
    productsPerCustomer: 3,
    customersPerProduct: 3,
    // Recurrent = bought the brand in at least 3 of the 6 months before the month.
    recurrent: Object.freeze({ lookbackMonths: 6, minimumMonths: 3 }),
    // Recovered = had history and no purchase in the 2 months before the month
    // (the "por recuperar" rule of Mi día and Clientes).
    recoveredAfterInactiveMonths: MY_DAY_RULES.lostCustomers.inactivePeriods,
    // Reading of a product: a peak of one customer when one customer explains
    // 70 % or more of its growth; a trend when 3 or more customers raise it.
    singleCustomerShare: 0.7,
    trendMinimumCustomers: 3,
  }),

  notes: Object.freeze({
    drivers:
      'Clientes que impulsan la venta = clientes que compran más que en el periodo comparable de la pestaña Ventas (sin clientes-fabricante ni cuentas genéricas). Perfil con la marca: Nuevo (primera compra en el historial de ventas cargado en la app), Recuperado (tenía historial y 2+ meses sin compra), Recurrente (compró en 3 de los 6 meses previos), Ocasional (el resto). Acción: Nuevo o Recuperado → Dar seguimiento; Recurrente → Cuidar; Ocasional con factura de proyecto o con una sola factura → Venta puntual; Ocasional con varias facturas → Dar seguimiento. Producto: pico de un cliente si uno explica el 70 % o más de su crecimiento; tendencia si 3 o más clientes lo suben.',
    health:
      'Salud = cuatro semáforos de fondo sobre meses cerrados: venta y margen contra los mismos 3 meses del año anterior; clientes y productos activos contra los 3 meses previos. ≥ −5 % verde, −5 % a −15 % ámbar, < −15 % rojo. Riesgo = venta en rojo o dos componentes en rojo; Atención = un rojo que no sea venta o dos ámbar; si no, Estable. No usa el cumplimiento del mes.',
    month:
      'El cumplimiento del mes es el cierre de Pronóstico (venta real, ritmo sin proyectos y proyectos 05–06 ponderados). Con el mes cerrado solo se dice a cuánto de la cuota cerró.',
    outlook:
      'Probabilidad del mes abierto por escenarios: la cuota cae en el escenario conservador (alta), entre el conservador y el acelerado (posible) o arriba del acelerado (improbable).',
    decline:
      'Caída de venta = la venta del periodo cae más de 15 % contra su periodo comparable; es una sola señal, con los 10 clientes que más la explican en esa ventana. Los clientes que bajan solo son un filtro de la pestaña Clientes.',
    recovery:
      'Probabilidad de recuperar clientes y productos = tasa observada en la marca en los últimos 12 meses (clientes o productos que cayeron en "por recuperar" y volvieron a comprar el mes siguiente). Con menos de 20 observaciones no hay tasa.',
    manufacturer:
      'Los clientes-fabricante de la marca y las cuentas genéricas de todas las marcas (ej. venta de público en general) cargados por el administrador (brand_manufacturer_customers) no cuentan como clientes por recuperar.',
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
  // MB-002-HOTFIX2: the same breakdown as every screen ("de la venta real, $B son facturas de proyecto"); the
  // line only exists when there are project invoices.
  const breakdown = isNumber(revenue) ? salesBreakdown({ revenue, project: forecast?.project }) : null

  if (periodStatus === 'closed') {
    return {
      state: 'closed',
      revenue,
      salesBreakdown: breakdown,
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
    salesBreakdown: breakdown,
    target,
    attainment,
    close: forecast?.close ?? null,
    closeAttainment: forecast?.attainment ?? null,
    gap: forecast?.gap ?? null,
    neededDaily: forecast?.neededDaily ?? null,
    neededDailyStatus: forecast?.neededDailyStatus ?? null,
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

/**
 * "KEY · MODEL" of a product ("CB02BBEL03 · 5302UE 008U1000"); only the key when it
 * has no model (or the model is the key itself); only the model when there is no
 * key; null when it has neither. The model is the one of the sales (sales_facts.model,
 * the same the Productos tab and the sales queries use).
 */
export function productLabel(code, model) {
  const key = typeof code === 'string' ? code.trim() : ''
  const name = typeof model === 'string' ? model.trim() : ''

  if (key && name && name.toUpperCase() !== key.toUpperCase()) {
    return `${key} · ${name}`
  }

  return key || name || null
}

/** The name a listed row shows: the customer, the product (key and model), the project or the id. */
export function rowName(row) {
  return row.customerName
    ?? productLabel(row.itemCode, row.model)
    ?? row.name
    ?? row.projectId
    ?? row.customerId
    ?? row.itemKey
    ?? '—'
}

/** The amount of a listed row, whatever the signal calls it. */
export function rowAmount(row) {
  const value = row.baseRevenue ?? row.decline ?? row.monthlyRevenue ?? row.amount

  return isNumber(value) ? value : null
}

function signal(code, type, title, data, amount, extra = {}) {
  const rows = extra.rows ?? []

  return {
    code,
    type,
    title,
    data,
    amount: Math.round(amount),
    link: SIGNAL_TABS[code],
    horizon: BRAND_INTELLIGENCE_RULES.horizons[code],
    moreNote: null,
    ...extra,
    // Every row says its name and its amount, ready to show.
    rows: rows.map((row) => ({ ...row, label: rowName(row), value: rowAmount(row) })),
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
 *   revenueChange   { current, previous } (comparison windows of MB-001)
 *   fallingCustomers{ count, amount, belowMinimum, rows } the customers that fell
 *                   the most in the SAME comparison window (explain the sales fall)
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
  // the customers that fell the most in that same window.
  const change = input.revenueChange
  const variation = change && isNumber(change.previous) && change.previous > 0
    ? (change.current - change.previous) / change.previous
    : null
  const falling = input.fallingCustomers
  // EX-001-HOTFIX2: in an open month the signal waits for business day 10 (brandRules
  // declineEvaluation); closed months and an unknown value (undefined) are judged as always.
  const declineEvaluable = input.declineEvaluable !== false

  if (declineEvaluable && variation !== null && variation < rules.decline.salesFallBelow) {
    signals.push(signal(
      'caida-de-venta',
      'risk',
      'Caída de venta',
      `La venta del periodo (${moneyText(change.current)}) cae ${percentText(-variation)} contra su periodo comparable (${moneyText(change.previous)}).${falling && falling.count > 0 ? ` ${falling.count} ${plural(falling.count, 'cliente compra', 'clientes compran')} menos (ver los que más la explican).` : ''}`,
      change.previous - change.current,
      {
        count: falling?.count ?? null,
        rows: falling?.rows ?? [],
        moreNote: falling ? moreNote(falling.belowMinimum, minimum) : null,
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
  'margen-bajo-objetivo': 'Proteger el margen',
  'brecha-del-mes': 'Cerrar la brecha del mes',
  'proyectos-03-04': 'Dar seguimiento a los proyectos 03–04',
})

/** "Nombre ($1,234), Nombre ($900)" for the listed rows (the text of the action sent to Acciones). */
export function namesText(rows, limit = 3) {
  return rows
    .slice(0, limit)
    .map((row) => `${row.label ?? rowName(row)} (${moneyText(row.value ?? rowAmount(row))})`)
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
    // The detail is ONE short line: the main sentence. The main rows go apart
    // (featured) so the screen shows them in a list under the action.
    const featuredLimit = item.code === 'caida-de-venta' ? rules.decline.explainRows : rules.rowsPerList
    const featured = item.rows.slice(0, featuredLimit).map((row) => ({
      name: row.label ?? rowName(row),
      amount: row.value ?? rowAmount(row),
    }))
    const detail = item.data
    const names = featured.length > 0 ? namesText(item.rows, featuredLimit) : ''
    // The action that goes to Acciones keeps the whole story.
    const description = [
      detail,
      names ? `${item.code === 'caida-de-venta' ? 'Los que más la explican' : 'Principales'}: ${names}.` : null,
      item.moreNote ? `${item.moreNote[0].toUpperCase()}${item.moreNote.slice(1)}.` : null,
    ].filter(Boolean).join(' ')

    return {
      rank: index + 1,
      code: item.code,
      title: ACTION_TITLES[item.code],
      detail,
      featured,
      featuredLabel: item.code === 'caida-de-venta' ? 'Ver los clientes que más la explican' : 'Ver principales',
      featuredNote: item.moreNote,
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
        description,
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

// -- MB-004: customers that drive the sales ------------------------------------------------------

export const DRIVER_PROFILE_LABELS = Object.freeze({
  new: 'Nuevo',
  recovered: 'Recuperado',
  recurrent: 'Recurrente',
  occasional: 'Ocasional',
})

export const DRIVER_SALE_TYPE_LABELS = Object.freeze({
  project: 'Proyecto',
  single: 'Una sola factura',
  multiple: 'Varias facturas',
})

export const DRIVER_ACTION_LABELS = Object.freeze({
  follow_up: 'Dar seguimiento',
  care: 'Cuidar',
  one_off: 'Venta puntual',
})

export const DRIVER_READING_LABELS = Object.freeze({
  single_customer: 'Pico de un cliente',
  trend: 'Tendencia',
  few_customers: 'Pocos clientes',
})

/**
 * The dates the profile of a customer is judged against, for the month of analysis:
 * the start of the month, the start of the 6 months before it (recurrent) and the
 * date before which the last purchase makes the customer "recovered".
 */
export function driverWindows(period, rules = BRAND_INTELLIGENCE_RULES) {
  const drivers = rules.drivers

  return {
    monthStart: `${period}-01`,
    historyFrom: `${shiftMonth(period, -drivers.recurrent.lookbackMonths)}-01`,
    recoveredBefore: `${shiftMonth(period, -drivers.recoveredAfterInactiveMonths)}-01`,
  }
}

/**
 * Profile, kind of sale and action of one customer that grew. Every input is a
 * fact of the sales: the first purchase of the brand, the last one before the
 * month, the months with a purchase among the 6 previous ones, the invoices of the
 * month and how many of them are project invoices ("Facturas por proyecto").
 */
export function classifyDriverCustomer(customer, windows, rules = BRAND_INTELLIGENCE_RULES) {
  const firstSale = customer.firstSale ?? null
  const lastPreviousSale = customer.lastPreviousSale ?? null
  const activeMonths = customer.activeMonths ?? 0
  const documents = customer.documents ?? 0
  const projectDocuments = customer.projectDocuments ?? 0

  let profile

  if (firstSale && firstSale >= windows.monthStart) {
    profile = 'new'
  } else if (!lastPreviousSale || lastPreviousSale < windows.recoveredBefore) {
    profile = 'recovered'
  } else if (activeMonths >= rules.drivers.recurrent.minimumMonths) {
    profile = 'recurrent'
  } else {
    profile = 'occasional'
  }

  const saleType = projectDocuments > 0 ? 'project' : documents <= 1 ? 'single' : 'multiple'

  let action

  if (profile === 'new' || profile === 'recovered') {
    action = 'follow_up'
  } else if (profile === 'recurrent') {
    action = 'care'
  } else {
    action = saleType === 'multiple' ? 'follow_up' : 'one_off'
  }

  const reason = {
    new: 'Primera compra de la marca en el historial cargado.',
    recovered: lastPreviousSale
      ? `Sin compra de la marca desde ${lastPreviousSale}.`
      : 'Sin compra previa registrada de la marca.',
    recurrent: `Compró en ${activeMonths} de los ${rules.drivers.recurrent.lookbackMonths} meses previos.`,
    occasional: `Compró en ${activeMonths} de los ${rules.drivers.recurrent.lookbackMonths} meses previos.`,
  }[profile]

  return {
    profile,
    profileLabel: DRIVER_PROFILE_LABELS[profile],
    saleType,
    saleTypeLabel: DRIVER_SALE_TYPE_LABELS[saleType],
    action,
    actionLabel: DRIVER_ACTION_LABELS[action],
    reason,
  }
}

/**
 * Reading of a product that grew: a peak of one customer (one customer explains
 * 70 % or more of the growth), a trend (3 or more customers raise it) or few
 * customers. Without customers that grew there is no reading (null).
 */
export function productReading(customersUp, topCustomerShare, rules = BRAND_INTELLIGENCE_RULES) {
  if (!customersUp || !isNumber(topCustomerShare)) {
    return null
  }

  if (topCustomerShare >= rules.drivers.singleCustomerShare) {
    return 'single_customer'
  }

  return customersUp >= rules.drivers.trendMinimumCustomers ? 'trend' : 'few_customers'
}

const emptyByAction = () => ({
  follow_up: { count: 0, amount: 0 },
  care: { count: 0, amount: 0 },
  one_off: { count: 0, amount: 0 },
})

/**
 * The block "Clientes que impulsan la venta": the customers that grew (count and
 * amount complete; the list from the minimum), the split by action and the
 * products that grew with the customers that raised them.
 *
 * @param {object} input
 * @param {boolean} input.evaluable false while an open month has not reached business day 10
 * @param {Array} input.customers every customer with sales in the month (facts of the read)
 * @param {Array} input.products the products that grew the most, each with its rising customers
 * @param {number} input.productCount every product that grew (the list is only the top)
 * @param {Map<string, Array>} input.customerProducts top products of the listed customers
 * @param {object} input.windows driverWindows(period)
 */
export function buildDrivers({ evaluable, customers, products, productCount, customerProducts, windows }, rules = BRAND_INTELLIGENCE_RULES) {
  const drivers = rules.drivers
  const base = { version: drivers.version, evaluable }

  if (!evaluable) {
    return { ...base, customers: null, products: null }
  }

  const minimum = rules.minimumListedAmount
  const classified = new Map()

  for (const customer of customers) {
    classified.set(customer.customerId, {
      ...customer,
      growth: customer.revenue - customer.previousRevenue,
      ...classifyDriverCustomer(customer, windows, rules),
    })
  }

  const rising = [...classified.values()]
    .filter((customer) => customer.growth > 0)
    .sort((a, b) => b.growth - a.growth || String(a.customerId).localeCompare(String(b.customerId)))
  const byAction = emptyByAction()

  for (const customer of rising) {
    byAction[customer.action].count += 1
    byAction[customer.action].amount += customer.growth
  }

  const customerRows = rising
    .filter((customer) => customer.growth >= minimum)
    .slice(0, drivers.customerRows)
    .map((customer) => ({
      customerId: customer.customerId,
      customerName: customer.customerName,
      growth: customer.growth,
      revenue: customer.revenue,
      previousRevenue: customer.previousRevenue,
      documents: customer.documents,
      projects: customer.projects,
      activeMonths: customer.activeMonths,
      lastPreviousSale: customer.lastPreviousSale,
      firstSale: customer.firstSale,
      profile: customer.profile,
      profileLabel: customer.profileLabel,
      saleType: customer.saleType,
      saleTypeLabel: customer.saleTypeLabel,
      action: customer.action,
      actionLabel: customer.actionLabel,
      reason: customer.reason,
      products: (customerProducts.get(customer.customerId) ?? []).slice(0, drivers.productsPerCustomer),
    }))

  const productRows = products.slice(0, drivers.productRows).map((product) => {
    const up = product.risingCustomers
      .map((item) => ({ ...item, customer: classified.get(item.customerId) ?? null }))
    const risingAmount = sum(up, (item) => item.growth)
    const profiles = { new: 0, recovered: 0, recurrent: 0, occasional: 0, unknown: 0 }
    let projectCustomers = 0

    for (const item of up) {
      profiles[item.customer?.profile ?? 'unknown'] += 1
      projectCustomers += item.customer?.saleType === 'project' ? 1 : 0
    }

    const topCustomerShare = up.length > 0 && risingAmount > 0 ? round4(up[0].growth / risingAmount) : null
    const reading = productReading(up.length, topCustomerShare, rules)

    return {
      itemKey: product.itemKey,
      itemCode: product.itemCode,
      model: product.model,
      revenue: product.revenue,
      previousRevenue: product.previousRevenue,
      growth: product.revenue - product.previousRevenue,
      growthPercentage: product.previousRevenue > 0
        ? round4((product.revenue - product.previousRevenue) / product.previousRevenue)
        : null,
      customersUp: up.length,
      profiles,
      projectCustomers,
      topCustomerShare,
      reading,
      readingLabel: reading ? DRIVER_READING_LABELS[reading] : null,
      topCustomers: up.slice(0, drivers.customersPerProduct).map((item) => ({
        customerId: item.customerId,
        customerName: item.customer?.customerName ?? null,
        growth: item.growth,
        share: risingAmount > 0 ? round4(item.growth / risingAmount) : null,
        profile: item.customer?.profile ?? null,
        action: item.customer?.action ?? null,
      })),
    }
  })

  return {
    ...base,
    customers: {
      count: rising.length,
      amount: sum(rising, (customer) => customer.growth),
      belowMinimum: rising.filter((customer) => customer.growth < minimum).length,
      byAction,
      rows: customerRows,
    },
    products: {
      count: productCount ?? products.length,
      rows: productRows,
    },
  }
}
