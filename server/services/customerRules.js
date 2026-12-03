// CU-001: the rules of "Clientes" in ONE place (the server). Pure functions, no database.
//
// Reused as they are, so no figure contradicts another screen: the decline of the brand pages (-15 %,
// from business day 10 of an open month), "por recuperar" (bought the base month and nothing in the 2
// complete months after it), the equivalent comparison window with the calendar (CAL-001), the minimum
// listed amount and the profiles of "Clientes que impulsan la venta" (MB-004), the page size.
// Decided for Clientes (CU-001, Juan, dec 2026): the lifecycle (Nuevo, Recuperado, Activo, Inactivo 90-179
// days, Perdido 180+; it used to live in core/analytics/customers), the Top 10, 24 months of series
// (6 visible), 12 closed months against the 12 before, 10 products per list.
//
// Everything here is revenue: no gross profit. The cost rule (SEC-003D) is applied where the profit is read.

import {
  BRAND_RULES,
  costVisibleForBrand,
} from './brandRules.js'

import {
  BRAND_INTELLIGENCE_RULES,
  classifyDriverCustomer,
  driverWindows,
  lastClosedPeriod,
  monthLabel,
} from './brandIntelligenceRules.js'

import {
  MY_DAY_RULES,
  resolvePeriodWindow,
  variationPercentage,
} from './myDayRules.js'

import {
  shiftMonth,
} from './metricPeriods.js'

import {
  resolveLossWindow,
} from './myDayService.js'

import {
  normalizeSearchValue,
} from './globalSearchService.js'

export const CUSTOMER_RULES = Object.freeze({
  version: 'clientes-v1',
  // Lifecycle: days without a purchase up to the end of the window (CLAUDE.md, "Reglas de negocio").
  inactiveDays: 90,
  lostDays: 180,
  topCustomers: 10,
  seriesMonths: 24,
  visibleMonths: 6,
  yearMonths: 12,
  // CU-001B-HOTFIX1: the directory (and its indicators) lists the customers with a sale in the last 12 months.
  universeMonths: 12,
  listedProducts: 10,
  // Reused.
  declineThreshold: MY_DAY_RULES.attentionDeclineThreshold,
  minimumListedAmount: BRAND_INTELLIGENCE_RULES.minimumListedAmount,
  lostCustomers: MY_DAY_RULES.lostCustomers,
  minBusinessDaysForDecline: BRAND_RULES.minBusinessDaysForDecline,
  pageLimit: BRAND_RULES.pageLimit,
  // CU-001B-HOTFIX2 (Juan): "requieren atención" = ONLY "por recuperar" and "caída", each with a minimum amount
  // (minimumListedAmount, the one of "impulsan" and "dejó de comprar"). Inactivo and Perdido stay as the STATUS of the
  // customer (chip and column), with their own filter ("idle"), and do not count as attention. The first that applies
  // is the reason of the row.
  attentionPrecedence: Object.freeze(['to_recover', 'decline']),
  sorts: Object.freeze(['revenue', 'growth', 'decline', 'last-purchase']),
  filters: Object.freeze(['all', 'attention', 'idle']),
  ruleCodes: Object.freeze({
    leftBrand: 'customer.left-brand',
    decline: 'customer.decline',
    leftProducts: 'customer.left-products',
    growsInBrand: 'customer.grows-in-brand',
  }),
  // The horizon of the action that "Crear acción" sends to the PM of the brand.
  horizons: Object.freeze({
    leftBrand: 'short',
    decline: 'immediate',
    leftProducts: 'short',
    growsInBrand: 'medium',
  }),
  notes: Object.freeze({
    status:
      'Estado: Nuevo = primera compra histórica en el periodo; Recuperado = compra en el periodo y su compra anterior fue 90 días o más antes (el umbral de Inactivo); Perdido = 180 días o más sin compra al cierre de la ventana; Inactivo = 90 a 179; Activo = el resto. Las compras se cuentan en las marcas de la vista.',
    universe:
      'Clientes con venta (un mes con venta positiva) en los últimos 12 meses, el periodo incluido, en las marcas de la vista. Perdidos e inactivos de ese año sí se listan; los de más de 12 meses no se listan ni cuentan (la ficha abre por buscador o enlace).',
    attention:
      'Requieren atención (el primer motivo que aplique): Por recuperar (compraba y 2 meses completos sin comprar, como Mi día, con una venta base de al menos $1,000) o Caída (−15 % o peor contra la ventana comparable y una caída de al menos $1,000, desde el día hábil 10 de un mes abierto). Inactivo y Perdido son el estado del cliente, con su propio filtro, y no cuentan aquí.',
    excluded:
      'Cuentas genéricas (044/045): visibles con la etiqueta "Excluida", fuera de Top 10, concentración y señales. Un fabricante de una marca de la vista no aparece en el directorio.',
    concentration:
      'Concentración = venta de los 10 clientes con más venta del periodo entre la venta de todos los clientes sin cuentas excluidas.',
    year:
      '12 meses contra los 12 previos, con meses cerrados; la serie de 24 meses sí incluye el mes abierto.',
  }),
})

export const CUSTOMER_STATUS_LABELS = Object.freeze({
  new: 'Nuevo',
  recovered: 'Recuperado',
  active: 'Activo',
  inactive: 'Inactivo',
  lost: 'Perdido',
})

export const ATTENTION_LABELS = Object.freeze({
  to_recover: 'Por recuperar',
  decline: 'Caída',
})

// -- Windows --------------------------------------------------------------------------------

/**
 * Every window of a period for the directory and the ficha. `period` is a selectable month; `cutoff`
 * the latest sale date. A window without data is null.
 */
export function customerWindows(period, cutoff, calendar) {
  const window = resolvePeriodWindow(period, cutoff, calendar)
  const lastClosed = lastClosedPeriod(period, cutoff)

  return {
    period,
    previousPeriod: shiftMonth(period, -1),
    window,
    comparison: window.comparison,
    referenceDate: window.comparison?.currentTo ?? null,
    // "Por recuperar" and "dejó de comprar": the window of Mi día (base month and 2 complete months).
    loss: resolveLossWindow(
      period,
      cutoff,
      CUSTOMER_RULES.lostCustomers.inactivePeriods,
      CUSTOMER_RULES.lostCustomers.basePeriods,
    ),
    // The customers of the directory: with a sale in the last 12 months, the period included.
    universe: {
      from: shiftMonth(period, -(CUSTOMER_RULES.universeMonths - 1)),
      to: period,
    },
    // 12 closed months against the 12 before.
    year: {
      last: lastClosed,
      current: { from: shiftMonth(lastClosed, -(CUSTOMER_RULES.yearMonths - 1)), to: lastClosed },
      previous: {
        from: shiftMonth(lastClosed, -(2 * CUSTOMER_RULES.yearMonths - 1)),
        to: shiftMonth(lastClosed, -CUSTOMER_RULES.yearMonths),
      },
    },
    // 24 months ending at the selected month (the open month included).
    series: {
      from: shiftMonth(period, -(CUSTOMER_RULES.seriesMonths - 1)),
      to: period,
    },
  }
}

/** The 24 months of the series, oldest first. */
export function seriesPeriods(period) {
  return Array.from(
    { length: CUSTOMER_RULES.seriesMonths },
    (_, index) => shiftMonth(period, index - (CUSTOMER_RULES.seriesMonths - 1)),
  )
}

// -- Lifecycle and attention ------------------------------------------------------------------

export function daysBetween(from, to) {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000,
  )
}

/**
 * Nuevo, Recuperado, Perdido, Inactivo or Activo, in that order of precedence (the one of the lifecycle
 * that CLAUDE.md documents). Every fact is in the brands of the view.
 *
 * CU-001B-HOTFIX1 (Juan): Recuperado = a purchase in the selected period AND the purchase before it was
 * 90 days or more earlier (the same threshold as Inactivo: CUSTOMER_RULES.inactiveDays). It does not depend on the
 * comparable window of the business day (on day 3 of a month almost nobody had bought yet in it). The gap is
 * counted from the previous purchase to the FIRST purchase of the period. ONE rule: the indicator, the status of
 * the table, the Top 10 and the ficha all call this function. Nuevo does not change.
 *
 * @param {{ currentRows: number, firstPeriod: string | null, previousPurchaseDate?: string | null,
 *           firstPurchaseDate?: string | null, lastSaleDate: string | null, period: string,
 *           referenceDate: string }} facts
 *   previousPurchaseDate: the last purchase BEFORE the period; firstPurchaseDate: the first one inside it.
 */
export function customerStatus(facts) {
  const bought = facts.currentRows > 0

  if (bought && facts.firstPeriod !== null && facts.firstPeriod >= facts.period) {
    return 'new'
  }

  if (
    bought &&
    facts.previousPurchaseDate &&
    facts.firstPurchaseDate &&
    daysBetween(facts.previousPurchaseDate, facts.firstPurchaseDate) >= CUSTOMER_RULES.inactiveDays
  ) {
    return 'recovered'
  }

  if (facts.lastSaleDate) {
    const days = daysBetween(facts.lastSaleDate, facts.referenceDate)

    if (days >= CUSTOMER_RULES.lostDays) {
      return 'lost'
    }

    if (days >= CUSTOMER_RULES.inactiveDays) {
      return 'inactive'
    }
  }

  return 'active'
}

/**
 * The reason of attention, or null (CU-001B-HOTFIX2). Only two reasons, each with the minimum amount of the other
 * lists (CUSTOMER_RULES.minimumListedAmount, no new number):
 *   - Por recuperar: it bought before and did not buy in the 2 complete months after, with a base sale of at least the
 *     minimum (toRecoverRevenue), and it did not buy in the period (the loss window only reads complete months).
 *   - Caída: -15 % or worse against the comparable window AND a drop of at least the minimum in $, once the drop can be
 *     judged (business day 10 of an open month).
 * Inactivo and Perdido are NOT attention: they are the status. An excluded account has no reason.
 */
export function attentionOf({
  excluded = false,
  toRecover = false,
  toRecoverRevenue = 0,
  currentRows,
  revenue,
  previousRevenue,
  declineEvaluable,
}) {
  if (excluded) {
    return null
  }

  if (toRecover && currentRows === 0 && toRecoverRevenue >= CUSTOMER_RULES.minimumListedAmount) {
    return 'to_recover'
  }

  if (
    declineEvaluable &&
    previousRevenue > 0 &&
    revenue - previousRevenue <= CUSTOMER_RULES.declineThreshold * previousRevenue &&
    previousRevenue - revenue >= CUSTOMER_RULES.minimumListedAmount
  ) {
    return 'decline'
  }

  return null
}

/**
 * CU-001B-HOTFIX2: the reason that WOULD apply without the minimum amount ("por recuperar" with a base sale under
 * $1,000, or a drop of -15 % or worse of less than $1,000). It is not attention: it only lets the measure say how many
 * customers the minimum leaves out.
 */
export function belowMinimumOf({ excluded = false, toRecover = false, toRecoverRevenue = 0, currentRows, revenue, previousRevenue, declineEvaluable }) {
  if (excluded) {
    return null
  }

  if (toRecover && currentRows === 0) {
    return toRecoverRevenue < CUSTOMER_RULES.minimumListedAmount ? 'to_recover' : null
  }

  if (
    declineEvaluable &&
    previousRevenue > 0 &&
    revenue - previousRevenue <= CUSTOMER_RULES.declineThreshold * previousRevenue &&
    previousRevenue - revenue < CUSTOMER_RULES.minimumListedAmount
  ) {
    return 'decline'
  }

  return null
}

export function variationOf(revenue, previousRevenue) {
  return {
    variation: revenue - previousRevenue,
    variationPercentage: variationPercentage(revenue, previousRevenue),
  }
}

/**
 * MB-002-HOTFIX2: the same, but both null ("—") before business day 10 of an open month (declineEvaluable false,
 * brandRules.declineEvaluation). The year indicators are not a month: they keep using variationOf.
 */
export function shownVariation(revenue, previousRevenue, declineEvaluable = true) {
  return declineEvaluable
    ? variationOf(revenue, previousRevenue)
    : { variation: null, variationPercentage: null }
}

// -- Directory ------------------------------------------------------------------------------

const comparators = {
  revenue: (a, b) => b.revenue - a.revenue,
  // The order uses the real difference (rawVariation) even when the variation shown is "—".
  growth: (a, b) => b.rawVariation - a.rawVariation,
  decline: (a, b) => a.rawVariation - b.rawVariation,
  'last-purchase': (a, b) => (b.lastPurchaseDate ?? '').localeCompare(a.lastPurchaseDate ?? ''),
}

const IDLE_STATUSES = Object.freeze(['inactive', 'lost'])

const matches = (row, normalizedQuery) =>
  normalizedQuery === '' ||
  normalizeSearchValue(row.customerId).includes(normalizedQuery) ||
  normalizeSearchValue(row.customerName).includes(normalizedQuery)

/**
 * The directory from the facts of every customer of the view (one row each).
 *
 * @param {Array<{ customerId: string, salesName: string | null, masterName: string | null,
 *   revenue: number, previousRevenue: number, currentRows: number, previousRows: number,
 *   firstPeriod: string | null, lastSale: string | null, previousPurchase?: string | null,
 *   firstPurchase?: string | null, toRecover: boolean, toRecoverRevenue?: number, excluded: boolean }>} facts
 * @param {{ windows: ReturnType<typeof customerWindows>, declineEvaluable: boolean, q?: string,
 *   filter?: string, sort?: string, direction?: string, limit?: number, offset?: number }} options
 */
export function assembleDirectory(facts, options) {
  const {
    windows,
    declineEvaluable,
    q = '',
    filter = 'all',
    sort = 'revenue',
    direction = 'desc',
    limit = CUSTOMER_RULES.pageLimit.default,
    offset = 0,
  } = options

  const customers = facts.map((fact) => {
    const status = customerStatus({
      currentRows: fact.currentRows,
      firstPeriod: fact.firstPeriod,
      previousPurchaseDate: fact.previousPurchase ?? null,
      firstPurchaseDate: fact.firstPurchase ?? null,
      lastSaleDate: fact.lastSale,
      period: windows.period,
      referenceDate: windows.referenceDate,
    })
    const attention = attentionOf({
      excluded: fact.excluded,
      toRecover: fact.toRecover,
      toRecoverRevenue: fact.toRecoverRevenue ?? 0,
      currentRows: fact.currentRows,
      revenue: fact.revenue,
      previousRevenue: fact.previousRevenue,
      declineEvaluable,
    })
    const { variation, variationPercentage: percentage } = shownVariation(fact.revenue, fact.previousRevenue, declineEvaluable)

    return {
      customerId: fact.customerId,
      customerName: fact.masterName ?? fact.salesName ?? fact.customerId,
      excluded: fact.excluded,
      status: { code: status, label: CUSTOMER_STATUS_LABELS[status] },
      attention: attention ? { code: attention, label: ATTENTION_LABELS[attention] } : null,
      revenue: fact.revenue,
      previousRevenue: fact.previousRevenue,
      variation,
      variationPercentage: percentage,
      rawVariation: fact.revenue - fact.previousRevenue,
      belowMinimum: belowMinimumOf({
        excluded: fact.excluded,
        toRecover: fact.toRecover,
        toRecoverRevenue: fact.toRecoverRevenue ?? 0,
        currentRows: fact.currentRows,
        revenue: fact.revenue,
        previousRevenue: fact.previousRevenue,
        declineEvaluable,
      }),
      lastPurchaseDate: fact.lastSale,
      daysSinceLastPurchase: fact.lastSale ? daysBetween(fact.lastSale, windows.referenceDate) : null,
      currentRows: fact.currentRows,
    }
  })

  // The rankings and the indicators: no excluded account (same population everywhere).
  const ranked = customers.filter((customer) => !customer.excluded)
  const active = ranked.filter((customer) => customer.currentRows > 0)
  const revenue = ranked.reduce((total, customer) => total + customer.revenue, 0)
  const previousRevenue = ranked.reduce((total, customer) => total + customer.previousRevenue, 0)
  const top10 = [...active]
    .filter((customer) => customer.revenue > 0)
    .sort((a, b) => b.revenue - a.revenue || a.customerId.localeCompare(b.customerId))
    .slice(0, CUSTOMER_RULES.topCustomers)
  const top10Revenue = top10.reduce((total, customer) => total + customer.revenue, 0)
  const excluded = customers.filter((customer) => customer.excluded)
  const countBy = (list, pick, keys) =>
    Object.fromEntries(keys.map((key) => [key, list.filter((customer) => pick(customer) === key).length]))

  const normalizedQuery = normalizeSearchValue(q)
  const filtered = customers
    .filter((customer) => matches(customer, normalizedQuery))
    .filter((customer) => filter !== 'attention' || customer.attention !== null)
    // "Inactivos y perdidos": the status, not the attention (CU-001B-HOTFIX2).
    .filter((customer) => filter !== 'idle' || IDLE_STATUSES.includes(customer.status.code))
  const sorter = comparators[sort] ?? comparators.revenue
  const sign = direction === 'asc' ? -1 : 1
  const sorted = [...filtered].sort(
    (a, b) => sign * sorter(a, b) || a.customerId.localeCompare(b.customerId),
  )
  const page = sorted.slice(offset, offset + limit)
  const strip = ({ currentRows: _rows, rawVariation: _raw, belowMinimum: _below, ...row }) => row

  return {
    kpis: {
      // CU-001B-HOTFIX1: the universe (customers with a sale in the last 12 months, the excluded ones included).
      customers: customers.length,
      activeCustomers: active.length,
      revenue,
      previousRevenue,
      ...shownVariation(revenue, previousRevenue, declineEvaluable),
      top10: {
        revenue: top10Revenue,
        sharePercent: revenue > 0 ? top10Revenue / revenue : null,
      },
      newCustomers: ranked.filter((customer) => customer.status.code === 'new').length,
      recoveredCustomers: ranked.filter((customer) => customer.status.code === 'recovered').length,
      attentionCustomers: ranked.filter((customer) => customer.attention !== null).length,
      // CU-001B-HOTFIX2: Inactivo + Perdido, counted apart from the attention (the filter "Inactivos y perdidos").
      idleCustomers: ranked.filter((customer) => IDLE_STATUSES.includes(customer.status.code)).length,
      // The same populations as the counts above, by status and by reason (to read the rules on real data).
      statusCounts: countBy(ranked, (customer) => customer.status.code, Object.keys(CUSTOMER_STATUS_LABELS)),
      // The ones the minimum amount leaves out of "requieren atención" (to read the rule on real data).
      belowMinimum: countBy(ranked, (customer) => customer.belowMinimum, CUSTOMER_RULES.attentionPrecedence),
      attentionByReason: countBy(ranked, (customer) => customer.attention?.code ?? null, CUSTOMER_RULES.attentionPrecedence),
      excluded: {
        customers: excluded.length,
        revenue: excluded.reduce((total, customer) => total + customer.revenue, 0),
      },
    },
    top10: top10.map((customer) => ({
      ...strip(customer),
      sharePercent: revenue > 0 ? customer.revenue / revenue : null,
    })),
    page: {
      total: sorted.length,
      hasMore: offset + limit < sorted.length,
      rows: page.map(strip),
    },
  }
}

// -- Series of the ficha -------------------------------------------------------------------

/**
 * 24 months, oldest first. A month without sales is missing data: hasSales false and null values, never 0.
 * The profit is null (and costHidden true) when the user has no cost access to ANY brand of that month.
 */
export function buildCustomerSeries(period, rows) {
  const byPeriod = new Map(rows.map((row) => [row.period, row]))

  return seriesPeriods(period).map((id) => {
    const row = byPeriod.get(id)

    if (!row) {
      return {
        period: id,
        hasSales: false,
        revenue: null,
        grossProfit: null,
        margin: null,
        costHidden: false,
        documents: null,
        products: null,
        brands: null,
      }
    }

    const grossProfit = row.costHidden ? null : row.grossProfit

    return {
      period: id,
      hasSales: true,
      revenue: row.revenue,
      grossProfit,
      margin: grossProfit !== null && row.revenue > 0 ? grossProfit / row.revenue : null,
      costHidden: row.costHidden,
      documents: row.documents,
      products: row.products,
      brands: row.brands,
    }
  })
}

// -- Signals of the ficha ------------------------------------------------------------------

const moneyRounded = (value) => Math.round(value)

function createBody({ customerId, period, brandLabel, title, detail, ruleCode, horizon, evidence }) {
  return {
    brandId: brandLabel,
    periodId: period,
    title,
    description: detail,
    horizon,
    origin: 'rule',
    originRuleCode: ruleCode,
    originEntityType: 'customer',
    originEntityId: customerId,
    metricKind: 'revenue',
    evidence,
  }
}

/**
 * The signals of ONE customer, per customer x brand pair (the action goes to the PM of that brand).
 * Impact in $ of revenue. Excluded pairs give no signal.
 *
 * @param {object} input
 * @param {string} input.customerId
 * @param {string} input.period
 * @param {boolean} input.declineEvaluable
 * @param {Map<string, string>} input.labels brandKey -> label
 * @param {Array<{ brandKey: string, revenue: number, previousRevenue: number, excluded: boolean }>} input.pairs
 * @param {Array<{ brandKey: string, baseRevenue: number, avgMonthlyRevenue: number | null, lastSaleDate: string | null }>} input.leftBrands
 * @param {Array<{ brandKey: string, itemKey: string, itemCode: string | null, model: string | null, baseRevenue: number }>} input.leftProducts
 * @param {Array<{ brandKey: string, customer: object }>} input.growth driver facts of the pairs that grew
 * @param {string} input.period
 * @param {{ baseFrom: string } | null} input.loss
 */
export function buildCustomerSignals({
  customerId,
  period,
  declineEvaluable,
  labels,
  pairs,
  leftBrands,
  leftProducts,
  growth,
  loss,
}) {
  const label = (brandKey) => labels.get(brandKey) ?? brandKey
  const excluded = new Set(pairs.filter((pair) => pair.excluded).map((pair) => pair.brandKey))
  const signals = []
  const left = new Set()

  for (const row of leftBrands) {
    // CU-001B-HOTFIX2: the same minimum as the attention and the other lists.
    if (excluded.has(row.brandKey) || row.baseRevenue < CUSTOMER_RULES.minimumListedAmount) {
      continue
    }

    left.add(row.brandKey)

    const brandLabel = label(row.brandKey)
    const title = `Dejó de comprar ${brandLabel}`
    const detail = `Compró ${brandLabel} en ${monthLabel(loss?.baseFrom ?? period)} y no compró en los 2 meses completos siguientes.`
    const evidence = {
      baseRevenue: moneyRounded(row.baseRevenue),
      lastSaleDate: row.lastSaleDate,
      rule: 'por-recuperar',
    }

    signals.push({
      id: `left-brand:${row.brandKey}`,
      kind: 'left_brand',
      category: 'risk',
      brandKey: row.brandKey,
      brandLabel,
      impact: row.baseRevenue,
      title,
      detail,
      evidence,
      ruleCode: CUSTOMER_RULES.ruleCodes.leftBrand,
      create: createBody({
        customerId, period, brandLabel, title, detail,
        ruleCode: CUSTOMER_RULES.ruleCodes.leftBrand,
        horizon: CUSTOMER_RULES.horizons.leftBrand,
        evidence,
      }),
    })
  }

  for (const pair of pairs) {
    if (
      pair.excluded ||
      !declineEvaluable ||
      pair.previousRevenue <= 0 ||
      (pair.revenue === 0 && left.has(pair.brandKey)) ||
      pair.revenue - pair.previousRevenue > CUSTOMER_RULES.declineThreshold * pair.previousRevenue ||
      // CU-001B-HOTFIX2: a drop of less than the minimum in $ is not a signal.
      pair.previousRevenue - pair.revenue < CUSTOMER_RULES.minimumListedAmount
    ) {
      continue
    }

    const brandLabel = label(pair.brandKey)
    const percentage = variationPercentage(pair.revenue, pair.previousRevenue)
    const title = `Caída de venta en ${brandLabel}`
    const detail = `La venta de ${brandLabel} bajó ${Math.abs(Math.round((percentage ?? 0) * 100))} % contra el periodo comparable.`
    const evidence = {
      revenue: moneyRounded(pair.revenue),
      previousRevenue: moneyRounded(pair.previousRevenue),
      variationPercentage: percentage,
      threshold: CUSTOMER_RULES.declineThreshold,
    }

    signals.push({
      id: `decline:${pair.brandKey}`,
      kind: 'decline',
      category: 'risk',
      brandKey: pair.brandKey,
      brandLabel,
      impact: pair.previousRevenue - pair.revenue,
      title,
      detail,
      evidence,
      ruleCode: CUSTOMER_RULES.ruleCodes.decline,
      create: createBody({
        customerId, period, brandLabel, title, detail,
        ruleCode: CUSTOMER_RULES.ruleCodes.decline,
        horizon: CUSTOMER_RULES.horizons.decline,
        evidence,
      }),
    })
  }

  const productsByBrand = new Map()

  for (const product of leftProducts) {
    if (excluded.has(product.brandKey) || product.baseRevenue < CUSTOMER_RULES.minimumListedAmount) {
      continue
    }

    productsByBrand.set(product.brandKey, [...(productsByBrand.get(product.brandKey) ?? []), product])
  }

  for (const [brandKey, products] of productsByBrand) {
    const brandLabel = label(brandKey)
    const impact = products.reduce((total, product) => total + product.baseRevenue, 0)
    const sorted = [...products].sort((a, b) => b.baseRevenue - a.baseRevenue || a.itemKey.localeCompare(b.itemKey))
    const title = `Dejó de comprar ${products.length} ${products.length === 1 ? 'producto' : 'productos'} de ${brandLabel}`
    const detail = `Compró ${sorted.slice(0, 3).map((product) => product.itemCode).join(', ')}${products.length > 3 ? ' y otros' : ''} y no volvió a comprarlos en los 2 meses completos siguientes.`
    const evidence = {
      products: sorted.slice(0, 3).map((product) => ({
        itemCode: product.itemCode,
        model: product.model,
        baseRevenue: moneyRounded(product.baseRevenue),
      })),
      count: products.length,
    }

    signals.push({
      id: `left-products:${brandKey}`,
      kind: 'left_products',
      category: 'risk',
      brandKey,
      brandLabel,
      impact,
      title,
      detail,
      evidence,
      ruleCode: CUSTOMER_RULES.ruleCodes.leftProducts,
      create: createBody({
        customerId, period, brandLabel, title, detail,
        ruleCode: CUSTOMER_RULES.ruleCodes.leftProducts,
        horizon: CUSTOMER_RULES.horizons.leftProducts,
        evidence,
      }),
    })
  }

  const windows = driverWindows(period)

  for (const item of growth) {
    if (excluded.has(item.brandKey)) {
      continue
    }

    const increment = item.customer.revenue - item.customer.previousRevenue

    if (!declineEvaluable || increment < CUSTOMER_RULES.minimumListedAmount) {
      continue
    }

    const profile = classifyDriverCustomer(item.customer, windows)
    const brandLabel = label(item.brandKey)
    const title = `Crece en ${brandLabel}`
    const detail = `La venta de ${brandLabel} subió ${moneyRounded(increment).toLocaleString('es-MX')} contra el periodo comparable. ${profile.profileLabel}: ${profile.reason}`
    const evidence = {
      revenue: moneyRounded(item.customer.revenue),
      previousRevenue: moneyRounded(item.customer.previousRevenue),
      increment: moneyRounded(increment),
      profile: profile.profile,
      saleType: profile.saleType,
      action: profile.action,
      minimum: CUSTOMER_RULES.minimumListedAmount,
    }

    signals.push({
      id: `grows-in-brand:${item.brandKey}`,
      kind: 'grows_in_brand',
      category: 'opportunity',
      brandKey: item.brandKey,
      brandLabel,
      impact: increment,
      title,
      detail,
      evidence,
      profile: {
        code: profile.profile,
        label: profile.profileLabel,
        actionLabel: profile.actionLabel,
        saleTypeLabel: profile.saleTypeLabel,
      },
      ruleCode: CUSTOMER_RULES.ruleCodes.growsInBrand,
      create: createBody({
        customerId, period, brandLabel, title, detail,
        ruleCode: CUSTOMER_RULES.ruleCodes.growsInBrand,
        horizon: CUSTOMER_RULES.horizons.growsInBrand,
        evidence,
      }),
    })
  }

  // Risks first (largest impact), then the opportunities.
  return signals.sort(
    (a, b) =>
      Number(a.category === 'opportunity') - Number(b.category === 'opportunity') ||
      b.impact - a.impact ||
      a.id.localeCompare(b.id),
  )
}

/** The PM column of the brand mix when the brand has no PM. */
export const NO_PM_LABEL = '—'

/**
 * Who receives the action of a rule for a brand, as POST /api/actions resolves it (resolveRuleOwner: ONE
 * active PM with write access). Without a PM, or with several, the action cannot be created (the server
 * answers 409): the mix shows "—" (or the names) and "Crear acción" is disabled with this reason.
 *
 * @param {Array<{ id: number, name: string }>} pms the eligible PMs of the brand
 */
export function pmAssignment(pms) {
  if (pms.length === 0) {
    return { label: NO_PM_LABEL, canCreate: false, reason: 'La marca no tiene un PM activo asignado.' }
  }

  if (pms.length > 1) {
    return {
      label: pms.map((pm) => pm.name).join(', '),
      canCreate: false,
      reason: 'La marca tiene varios PM activos asignados: la acción no tiene un responsable único.',
    }
  }

  return { label: pms[0].name, canCreate: true, reason: null }
}

/**
 * A brand is active for the customer when it had a purchase (a month with positive revenue) in the 12
 * closed months. The net revenue of the 12 months is not the criterion: credit notes or discounts of a
 * brand can leave the net at 0 or below while the customer did buy it.
 */
export const brandActiveIn12Months = (positiveMonths) => positiveMonths > 0

/** Profit visible only when the user has cost access to EVERY brand of the row (never a partial sum). */
export function costVisibleForBrands(costScope, brandKeys) {
  return brandKeys.length > 0 && brandKeys.every((brandKey) => costVisibleForBrand(costScope, brandKey))
}

