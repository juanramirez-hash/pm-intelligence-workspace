// MB-003: SQL reads and assembly of the brand "Inteligencia"
// (brandIntelligenceRules.js holds the rules, this holds the reads).
//
// Every query is a builder returning { sql, params } (like brandsService.js) so
// the tests and the EXPLAIN script use the very same SQL. Nothing is written.
//
// Reused as they are (so no figure can contradict another screen): the month
// close of MB-002 (computeForecast), the "por recuperar" customers (Mi día and
// Clientes: LOST_CUSTOMERS_SQL), the "por recuperar" products (Productos), the
// "agotados con demanda" of Mi día, the monthly series and the comparison
// windows of the brand page. New: the active customers and products of the
// health, the customers that fall, the sales of the out-of-stock items and the
// recovery rates observed in the last 12 months.

import {
  CUSTOMER_PER_CUSTOMER,
  loadMonthlySeriesRows,
  lostProductsListQuery,
  lostProductsTotalsQuery,
} from './brandsService.js'

import {
  BRAND_INTELLIGENCE_RULES,
  buildHealth,
  buildMonthStatus,
  buildPlan,
  buildSignals,
  buildSummary,
  healthWindows,
  lastClosedPeriod,
  netRevenueWindows,
  recoveryRate,
  recoveryWindows,
} from './brandIntelligenceRules.js'

import {
  computeForecast,
} from './forecastService.js'

import {
  monthEnd,
  shiftMonth,
} from './metricPeriods.js'

import {
  LOST_CUSTOMERS_SQL,
  loadTargets,
  loadWindowMetrics,
  resolveLossWindow,
} from './myDayService.js'

import {
  MY_DAY_AVAILABILITY_RULES,
  buildStockAlerts,
  resolveInventoryCoverage,
  resolveSalesWindow,
} from './myDayAvailabilityRules.js'

import {
  itemKeySql,
  loadInventoryCoverage,
  loadInventoryItemRecords,
  loadInventoryItems,
  loadItemSales,
  loadLatestImports,
} from './myDayAvailabilityService.js'

import {
  MY_DAY_RULES,
} from './myDayRules.js'

const toNumber = (value) => {
  if (value === null || value === undefined) {
    return null
  }

  const parsed = Number(value)

  return Number.isFinite(parsed) ? parsed : null
}
const toCount = (value) => toNumber(value) ?? 0
const sum = (items, pick) => items.reduce((total, item) => total + pick(item), 0)

const OPEN_ACTION_STATUSES = ['open', 'in_progress', 'blocked']

// -- Health: active customers and products ---------------------------------------------------

/**
 * Distinct customers and products of the brand in two windows of months. The
 * same definition as the window metrics of the brand page (customers with an id,
 * products by code) without the manufacturer customers of the brand.
 */
export function activeDistinctQuery(brandKey, windows) {
  return {
    sql: `SELECT COUNT(DISTINCT NULLIF(f.customer_id, ''))
                   FILTER (WHERE f.sale_date BETWEEN $2::DATE AND $3::DATE) AS customers_current,
                 COUNT(DISTINCT NULLIF(f.customer_id, ''))
                   FILTER (WHERE f.sale_date BETWEEN $4::DATE AND $5::DATE) AS customers_previous,
                 COUNT(DISTINCT NULLIF(UPPER(BTRIM(f.product_name)), ''))
                   FILTER (WHERE f.sale_date BETWEEN $2::DATE AND $3::DATE) AS products_current,
                 COUNT(DISTINCT NULLIF(UPPER(BTRIM(f.product_name)), ''))
                   FILTER (WHERE f.sale_date BETWEEN $4::DATE AND $5::DATE) AS products_previous
            FROM sales_facts f
           WHERE brand_key(f.brand) = $1
             AND f.sale_date BETWEEN $4::DATE AND $3::DATE
             AND NOT EXISTS (
               SELECT 1 FROM brand_manufacturer_customers x
                WHERE x.brand_key = $1 AND x.customer_id = f.customer_id)`,
    params: [
      brandKey,
      `${windows.current.from}-01`,
      monthEnd(windows.current.to),
      `${windows.previous.from}-01`,
      monthEnd(windows.previous.to),
    ],
  }
}

export async function loadActiveDistinct(pool, brandKey, windows) {
  const { sql, params } = activeDistinctQuery(brandKey, windows)
  const [row] = (await pool.query(sql, params)).rows

  return {
    current: { customers: toCount(row?.customers_current), products: toCount(row?.products_current) },
    previous: { customers: toCount(row?.customers_previous), products: toCount(row?.products_previous) },
  }
}

// -- Customers to recover (the rule of Mi día and Clientes) ---------------------------------

/** All the customers to recover: count, base revenue and how many are below the minimum. */
export function lostCustomersTotalsQuery(brandKey, window, minimum) {
  return {
    sql: `SELECT COUNT(*) AS total,
                 COALESCE(SUM(base_revenue), 0) AS base_revenue,
                 COUNT(*) FILTER (WHERE base_revenue < $6) AS below_minimum
            FROM (${LOST_CUSTOMERS_SQL}) lost`,
    params: [[brandKey], window.baseFrom, window.baseTo, window.inactiveFrom, window.inactiveTo, minimum],
  }
}

/** The customers to recover listed: base revenue at least the minimum. */
export function lostCustomersListQuery(brandKey, window, minimum, limit) {
  return {
    sql: `SELECT customer_id, customer_name, base_revenue, active_months, last_sale_date
            FROM (${LOST_CUSTOMERS_SQL}) lost
           WHERE base_revenue >= $6
           ORDER BY base_revenue DESC, customer_id
           LIMIT $7`,
    params: [[brandKey], window.baseFrom, window.baseTo, window.inactiveFrom, window.inactiveTo, minimum, limit],
  }
}

export async function loadLostCustomerSignal(pool, brandKey, window, minimum, limit) {
  const totals = lostCustomersTotalsQuery(brandKey, window, minimum)
  const list = lostCustomersListQuery(brandKey, window, minimum, limit)
  const [totalsResult, listResult] = await Promise.all([
    pool.query(totals.sql, totals.params),
    pool.query(list.sql, list.params),
  ])
  const [row] = totalsResult.rows

  return {
    count: toCount(row?.total),
    revenue: toCount(row?.base_revenue),
    belowMinimum: toCount(row?.below_minimum),
    rows: listResult.rows.map((item) => ({
      customerId: item.customer_id,
      customerName: item.customer_name ?? null,
      baseRevenue: toCount(item.base_revenue),
      activeMonths: toCount(item.active_months),
      lastSaleDate: item.last_sale_date ?? null,
    })),
  }
}

export async function loadLostProductSignal(pool, brandKey, window, minimum, limit) {
  const totals = lostProductsTotalsQuery(brandKey, window, minimum)
  const list = lostProductsListQuery(brandKey, window, minimum, limit)
  const [totalsResult, listResult] = await Promise.all([
    pool.query(totals.sql, totals.params),
    pool.query(list.sql, list.params),
  ])
  const [row] = totalsResult.rows

  return {
    count: toCount(row?.total),
    revenue: toCount(row?.base_revenue),
    belowMinimum: toCount(row?.below_minimum),
    rows: listResult.rows.map((item) => ({
      itemKey: item.item_key,
      itemCode: item.item_code,
      model: item.model ?? null,
      baseRevenue: toCount(item.base_revenue),
    })),
  }
}

// -- Customers that fall --------------------------------------------------------------------------

const NOT_MANUFACTURER = `customer_id NOT IN (
        SELECT x.customer_id FROM brand_manufacturer_customers x WHERE x.brand_key = $1)`

/** Customers that buy less than in the comparison window: count and amount. */
export function fallingCustomersTotalsQuery(brandKey, comparison, minimum) {
  return {
    sql: `WITH per_customer AS (${CUSTOMER_PER_CUSTOMER})
          SELECT COUNT(*) FILTER (WHERE revenue < previous_revenue) AS falling,
                 COALESCE(SUM(previous_revenue - revenue) FILTER (WHERE revenue < previous_revenue), 0) AS amount,
                 COUNT(*) FILTER (WHERE revenue < previous_revenue AND previous_revenue - revenue < $6) AS below_minimum
            FROM per_customer
           WHERE ${NOT_MANUFACTURER}`,
    params: [brandKey, comparison.currentFrom, comparison.currentTo, comparison.previousFrom, comparison.previousTo, minimum],
  }
}

export function fallingCustomersListQuery(brandKey, comparison, minimum, limit) {
  return {
    sql: `WITH per_customer AS (${CUSTOMER_PER_CUSTOMER})
          SELECT customer_id, customer_name, revenue, previous_revenue,
                 previous_revenue - revenue AS decline
            FROM per_customer
           WHERE ${NOT_MANUFACTURER}
             AND revenue < previous_revenue AND previous_revenue - revenue >= $6
           ORDER BY decline DESC, customer_id
           LIMIT $7`,
    params: [brandKey, comparison.currentFrom, comparison.currentTo, comparison.previousFrom, comparison.previousTo, minimum, limit],
  }
}

export async function loadFallingCustomerSignal(pool, brandKey, comparison, minimum, limit) {
  const totals = fallingCustomersTotalsQuery(brandKey, comparison, minimum)
  const list = fallingCustomersListQuery(brandKey, comparison, minimum, limit)
  const [totalsResult, listResult] = await Promise.all([
    pool.query(totals.sql, totals.params),
    pool.query(list.sql, list.params),
  ])
  const [row] = totalsResult.rows

  return {
    count: toCount(row?.falling),
    amount: toCount(row?.amount),
    belowMinimum: toCount(row?.below_minimum),
    rows: listResult.rows.map((item) => ({
      customerId: item.customer_id === '' ? null : item.customer_id,
      customerName: item.customer_name ?? null,
      decline: toCount(item.decline),
      revenue: toCount(item.revenue),
      previousRevenue: toCount(item.previous_revenue),
    })),
  }
}

/**
 * Customers whose purchases of the last 3 closed months fall more than the
 * threshold (-15 %, the red band) against the 3 before: count, sum of their falls,
 * how many are below the minimum and how much of the fall is from customers that
 * bought nothing at all in the last 3 months. The manufacturer of the brand is
 * excluded.
 */
function decliningWindow(windows) {
  return [
    `${windows.current.from}-01`,
    monthEnd(windows.current.to),
    `${windows.previous.from}-01`,
    monthEnd(windows.previous.to),
  ]
}

const FALLEN_CUSTOMERS = `fallen AS (
            SELECT * FROM per_customer
             WHERE ${NOT_MANUFACTURER}
               AND previous_revenue > 0
               AND revenue < previous_revenue * (1 + $6::NUMERIC))`

export function decliningCustomersTotalsQuery(brandKey, windows, threshold, minimum) {
  return {
    sql: `WITH per_customer AS (${CUSTOMER_PER_CUSTOMER}),
               ${FALLEN_CUSTOMERS}
          SELECT COUNT(*) AS falling,
                 COALESCE(SUM(previous_revenue - revenue), 0) AS amount,
                 COUNT(*) FILTER (WHERE previous_revenue - revenue < $7) AS below_minimum,
                 COALESCE(SUM(previous_revenue - revenue) FILTER (WHERE revenue <= 0), 0) AS stopped_amount
            FROM fallen`,
    params: [brandKey, ...decliningWindow(windows), threshold, minimum],
  }
}

export function decliningCustomersListQuery(brandKey, windows, threshold, minimum, limit) {
  return {
    sql: `WITH per_customer AS (${CUSTOMER_PER_CUSTOMER}),
               ${FALLEN_CUSTOMERS}
          SELECT customer_id, customer_name, revenue, previous_revenue,
                 previous_revenue - revenue AS decline
            FROM fallen
           WHERE previous_revenue - revenue >= $7
           ORDER BY decline DESC, customer_id
           LIMIT $8`,
    params: [brandKey, ...decliningWindow(windows), threshold, minimum, limit],
  }
}

export async function loadDecliningCustomerSignal(pool, brandKey, windows, threshold, minimum, limit) {
  const totals = decliningCustomersTotalsQuery(brandKey, windows, threshold, minimum)
  const list = decliningCustomersListQuery(brandKey, windows, threshold, minimum, limit)
  const [totalsResult, listResult] = await Promise.all([
    pool.query(totals.sql, totals.params),
    pool.query(list.sql, list.params),
  ])
  const [row] = totalsResult.rows

  return {
    count: toCount(row?.falling),
    amount: toCount(row?.amount),
    belowMinimum: toCount(row?.below_minimum),
    stoppedAmount: toCount(row?.stopped_amount),
    rows: listResult.rows.map((item) => ({
      customerId: item.customer_id === '' ? null : item.customer_id,
      customerName: item.customer_name ?? null,
      decline: toCount(item.decline),
      revenue: toCount(item.revenue),
      previousRevenue: toCount(item.previous_revenue),
    })),
  }
}

// -- Out of stock with demand -----------------------------------------------------------------------

/** Net revenue per item between two dates (the window of the sales of Mi día). */
export function itemRevenueQuery(itemKeys, window) {
  return {
    sql: `SELECT ${itemKeySql('product_name')} AS item_key,
                 SUM(revenue) AS revenue
            FROM sales_facts
           WHERE sale_date BETWEEN $1::DATE AND $2::DATE
             AND ${itemKeySql('product_name')} = ANY($3::TEXT[])
           GROUP BY 1`,
    params: [window.from, window.to, itemKeys],
  }
}

/**
 * The "agotados con demanda" of the brand (the definition of Mi día: de línea,
 * on hand 0, net units sold in the last 3 months > 0) with their average monthly
 * revenue. counts null = no inventory loaded (missing, not 0).
 */
export async function loadOutOfStockSignal(pool, brandKey, cutoff, minimum, limit) {
  const imports = await loadLatestImports(pool, ['inventory'])
  const inventoryImport = imports.get('inventory') ?? null

  if (!inventoryImport) {
    return { signal: null, reason: 'no-inventory-data' }
  }

  const { coverage, hasCatalogStatus } = resolveInventoryCoverage(
    await loadInventoryCoverage(pool, inventoryImport.importId),
  )

  if (!hasCatalogStatus) {
    return { signal: null, reason: 'catalog-status-missing' }
  }

  const items = await (coverage.source === 'items' ? loadInventoryItemRecords : loadInventoryItems)(
    pool,
    inventoryImport.importId,
    [brandKey],
  )
  const window = resolveSalesWindow(cutoff)
  const itemKeys = items
    .filter((item) => item.catalogStatus === MY_DAY_AVAILABILITY_RULES.catalogStatus)
    .map((item) => item.itemKey)
  const salesByItem = await loadItemSales(pool, itemKeys, window)
  const { outOfStock } = buildStockAlerts({
    items,
    salesByItem,
    linesByItem: new Map(),
    window,
    cutoff,
  })
  const withDemand = outOfStock.filter((row) => row.netUnits > 0)
  const revenueQuery = itemRevenueQuery(withDemand.map((row) => row.itemKey), window)
  const revenueByItem = withDemand.length > 0
    ? new Map(
      (await pool.query(revenueQuery.sql, revenueQuery.params)).rows
        .map((row) => [row.item_key, toCount(row.revenue)]),
    )
    : new Map()
  const rows = withDemand.map((row) => ({
    itemKey: row.itemKey,
    itemCode: row.itemCode,
    netUnits: row.netUnits,
    monthlyRevenue: Math.max(revenueByItem.get(row.itemKey) ?? 0, 0) / window.months,
  }))

  return {
    signal: {
      count: rows.length,
      monthlyRevenue: Math.round(sum(rows, (row) => row.monthlyRevenue)),
      belowMinimum: rows.filter((row) => row.monthlyRevenue < minimum).length,
      rows: rows
        .filter((row) => row.monthlyRevenue >= minimum)
        .sort((left, right) => right.monthlyRevenue - left.monthlyRevenue || left.itemKey.localeCompare(right.itemKey))
        .slice(0, limit)
        .map((row) => ({ ...row, monthlyRevenue: Math.round(row.monthlyRevenue) })),
    },
    reason: null,
  }
}

// -- Recovery rates observed -------------------------------------------------------------------------

/**
 * Customers that fell into "por recuperar" in each of the last 12 windows
 * (bought in the base month, nothing in the next 2) and how many bought again in
 * the month after the window. Observations = customers that fell.
 */
export function customerRecoveryQuery(brandKey, windows) {
  return {
    sql: `WITH w AS (
            SELECT * FROM UNNEST($2::TEXT[], $3::TEXT[], $4::TEXT[], $5::TEXT[])
              AS t(base, inactive_first, inactive_last, next_month)
          ),
          lost AS (
            SELECT EXISTS (
                     SELECT 1 FROM brand_customer_period_metrics n
                      WHERE n.brand_key = m.brand_key AND n.customer_id = m.customer_id
                        AND n.period_id = w.next_month AND n.revenue > 0) AS recovered
              FROM w
              JOIN brand_customer_period_metrics m
                ON m.brand_key = $1 AND m.period_id = w.base
             WHERE m.revenue > 0
               AND NOT EXISTS (
                 SELECT 1 FROM brand_customer_period_metrics r
                  WHERE r.brand_key = m.brand_key AND r.customer_id = m.customer_id
                    AND r.period_id IN (w.inactive_first, w.inactive_last))
               AND NOT EXISTS (
                 SELECT 1 FROM brand_manufacturer_customers x
                  WHERE x.brand_key = m.brand_key AND x.customer_id = m.customer_id)
          )
          SELECT COUNT(*) AS observations,
                 COUNT(*) FILTER (WHERE recovered) AS recovered
            FROM lost`,
    params: [brandKey, windows.base, windows.inactiveFirst, windows.inactiveLast, windows.next],
  }
}

/**
 * The same for products: sold in the base month and in none of the next 2, and
 * sold again the month after. Sales to the manufacturer of the brand do not count.
 */
export function productRecoveryQuery(brandKey, windows, fromPeriod, toPeriod) {
  return {
    sql: `WITH monthly AS (
            SELECT ${itemKeySql('f.product_name')} AS item_key,
                   TO_CHAR(f.sale_date, 'YYYY-MM') AS period_id,
                   SUM(f.revenue) AS revenue
              FROM sales_facts f
             WHERE brand_key(f.brand) = $1
               AND f.sale_date BETWEEN $6::DATE AND $7::DATE
               AND NULLIF(BTRIM(f.product_name), '') IS NOT NULL
               AND NOT EXISTS (
                 SELECT 1 FROM brand_manufacturer_customers x
                  WHERE x.brand_key = $1 AND x.customer_id = f.customer_id)
             GROUP BY 1, 2
          ),
          w AS (
            SELECT * FROM UNNEST($2::TEXT[], $3::TEXT[], $4::TEXT[], $5::TEXT[])
              AS t(base, inactive_first, inactive_last, next_month)
          ),
          lost AS (
            SELECT EXISTS (
                     SELECT 1 FROM monthly n
                      WHERE n.item_key = m.item_key
                        AND n.period_id = w.next_month AND n.revenue > 0) AS recovered
              FROM w
              JOIN monthly m ON m.period_id = w.base
             WHERE m.revenue > 0
               AND NOT EXISTS (
                 SELECT 1 FROM monthly r
                  WHERE r.item_key = m.item_key
                    AND r.period_id IN (w.inactive_first, w.inactive_last))
          )
          SELECT COUNT(*) AS observations,
                 COUNT(*) FILTER (WHERE recovered) AS recovered
            FROM lost`,
    params: [
      brandKey,
      windows.base,
      windows.inactiveFirst,
      windows.inactiveLast,
      windows.next,
      `${fromPeriod}-01`,
      monthEnd(toPeriod),
    ],
  }
}

export async function loadRecoveryRates(pool, brandKey, last) {
  const windows = recoveryWindows(last)
  const customers = customerRecoveryQuery(brandKey, windows)
  const products = productRecoveryQuery(brandKey, windows, windows.base[0], last)
  const [customerResult, productResult] = await Promise.all([
    pool.query(customers.sql, customers.params),
    pool.query(products.sql, products.params),
  ])
  const read = (result) => ({
    observations: toCount(result.rows[0]?.observations),
    recovered: toCount(result.rows[0]?.recovered),
  })

  return {
    customers: recoveryRate(read(customerResult)),
    products: recoveryRate(read(productResult)),
    observed: { customers: read(customerResult), products: read(productResult) },
  }
}

// -- Actions already open ----------------------------------------------------------------------------------

/** Open actions of the brand created from these rules (to avoid a duplicate). */
export function openRuleActionsQuery(brandKey, ruleCodes) {
  return {
    sql: `SELECT id, origin_rule_code, status
            FROM pm_actions
           WHERE brand_key = $1
             AND origin_rule_code = ANY($2::TEXT[])
             AND COALESCE(origin_entity_type, '') = 'brand'
             AND COALESCE(origin_entity_id, '') = $1
             AND status = ANY($3::TEXT[])`,
    params: [brandKey, ruleCodes, OPEN_ACTION_STATUSES],
  }
}

export async function loadOpenRuleActions(pool, brandKey, ruleCodes) {
  if (ruleCodes.length === 0) {
    return new Map()
  }

  const { sql, params } = openRuleActionsQuery(brandKey, ruleCodes)

  return new Map(
    (await pool.query(sql, params)).rows.map((row) => [row.origin_rule_code, { id: String(row.id), status: row.status }]),
  )
}

/** The manufacturer customers configured for the brand (how many are excluded). */
export async function loadManufacturerCount(pool, brandKey) {
  const result = await pool.query(
    'SELECT COUNT(*) AS total FROM brand_manufacturer_customers WHERE brand_key = $1',
    [brandKey],
  )

  return toCount(result.rows[0]?.total)
}

// -- Assembly ----------------------------------------------------------------------------------------------------

/** The projects 03-04 of the month as a signal (amount in MXN, the larger first). */
export function opportunitySignal(projects, minimum, limit) {
  const rows = (projects?.opportunity ?? []).filter((row) => typeof row.amountMxn === 'number' && row.amountMxn > 0)

  if (rows.length === 0) {
    return null
  }

  return {
    count: rows.length,
    amount: Math.round(sum(rows, (row) => row.amountMxn)),
    belowMinimum: rows.filter((row) => row.amountMxn < minimum).length,
    rows: rows
      .filter((row) => row.amountMxn >= minimum)
      .slice(0, limit)
      .map((row) => ({
        projectId: row.projectId,
        name: row.name,
        customerName: row.customerName,
        amount: Math.round(row.amountMxn),
        closingProbability: row.closingProbability,
      })),
  }
}

/**
 * Everything the "Inteligencia" tab needs, for one brand and period.
 *
 * costVisible false: no gross profit, no margin (component and signal are left
 * out, never 0). A period after the data cutoff answers only the message.
 */
export async function computeBrandIntelligence({
  pool,
  brandKey,
  brandLabel,
  period,
  dataCutoff,
  calendar,
  costScope,
  costVisible,
  window,
  now = new Date(),
  rules = BRAND_INTELLIGENCE_RULES,
}) {
  const base = {
    version: rules.version,
    periodStatus: window.periodStatus,
    workingDays: window.workingDays,
    calendarMissingYears: window.calendarMissingYears ?? [],
    costHidden: !costVisible,
  }

  if (window.periodStatus === 'after-cutoff') {
    return {
      ...base,
      month: buildMonthStatus({ periodStatus: 'after-cutoff', forecast: null }),
      health: null,
      summary: { happens: null, matters: null, today: null },
      signals: [],
      plan: [],
      notes: [],
    }
  }

  const minimum = rules.minimumListedAmount
  const limit = rules.rowsPerList
  const last = lastClosedPeriod(period, dataCutoff)
  const windows = healthWindows(last, rules.health.windowMonths)
  const lossWindow = resolveLossWindow(
    period,
    dataCutoff,
    MY_DAY_RULES.lostCustomers.inactivePeriods,
    MY_DAY_RULES.lostCustomers.basePeriods,
  )

  const [forecast, series, distinct, lostCustomers, lostProducts, falling, declining, outOfStock, rates, metrics, targets, manufacturers] =
    await Promise.all([
      computeForecast({ pool, period, dataCutoff, calendar, brandKeys: [brandKey], costScope, now }),
      loadMonthlySeriesRows(pool, brandKey, shiftMonth(last, -14), last),
      loadActiveDistinct(pool, brandKey, windows),
      lossWindow ? loadLostCustomerSignal(pool, brandKey, lossWindow, minimum, limit) : null,
      lossWindow ? loadLostProductSignal(pool, brandKey, lossWindow, minimum, limit) : null,
      // The customers that explain a sales fall are the ones that fell the most in the SAME comparison window.
      window.comparison ? loadFallingCustomerSignal(pool, brandKey, window.comparison, minimum, rules.decline.explainRows) : null,
      loadDecliningCustomerSignal(pool, brandKey, windows, rules.decline.customerFallBelow, minimum, limit),
      loadOutOfStockSignal(pool, brandKey, dataCutoff, minimum, limit),
      loadRecoveryRates(pool, brandKey, last),
      window.comparison ? loadWindowMetrics(pool, [brandKey], window.comparison) : null,
      loadTargets(pool, [brandKey], period),
      loadManufacturerCount(pool, brandKey),
    ])
  const brandForecast = forecast.byBrand.get(brandKey) ?? null
  const month = buildMonthStatus({ periodStatus: window.periodStatus, forecast: brandForecast })
  const health = buildHealth({ series, distinct, costVisible, last }, rules)
  const current = metrics?.current.get(brandKey) ?? null
  const previous = metrics?.previous.get(brandKey) ?? null
  const targetMargin = targets.get(brandKey)?.grossMargin ?? null
  const signals = buildSignals({
    periodStatus: window.periodStatus,
    costVisible,
    month,
    lossWindow,
    lostCustomers,
    lostProducts,
    outOfStock: outOfStock.signal,
    revenueChange: current && previous ? { current: current.revenue, previous: previous.revenue } : null,
    windows,
    fallingCustomers: falling,
    decliningCustomers: declining,
    netVariation: netRevenueWindows(series, last, rules.health.windowMonths),
    opportunity: opportunitySignal(forecast.projects, minimum, limit),
    margin: costVisible && current && current.revenue > 0 && typeof targetMargin === 'number'
      ? { actual: current.grossProfit / current.revenue, target: targetMargin, revenue: current.revenue }
      : null,
  }, rules)
  const plan = buildPlan({
    signals,
    rates,
    month,
    brandKey,
    brandLabel,
    period,
  }, rules)
  const openActions = await loadOpenRuleActions(pool, brandKey, plan.map((item) => item.create.originRuleCode))

  return {
    ...base,
    last,
    lossWindow,
    month,
    health,
    summary: buildSummary({ health, month, signals, plan }),
    signals,
    plan: plan.map((item) => ({ ...item, existingAction: openActions.get(item.create.originRuleCode) ?? null })),
    recovery: {
      customers: rates.customers,
      products: rates.products,
      observed: rates.observed,
    },
    notes: [],
    manufacturersExcluded: manufacturers,
    outOfStockReason: outOfStock.reason,
    quality: forecast.quality,
  }
}
