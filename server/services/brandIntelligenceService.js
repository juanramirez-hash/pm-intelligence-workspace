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
  declineEvaluation,
} from './brandRules.js'

import {
  BRAND_INTELLIGENCE_RULES,
  buildDrivers,
  buildHealth,
  buildMonthStatus,
  buildPlan,
  buildSignals,
  buildSummary,
  classifyDriverCustomer,
  driverWindows,
  healthWindows,
  lastClosedPeriod,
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
                WHERE (x.brand_key = $1 OR x.brand_key IS NULL) AND x.customer_id = f.customer_id)`,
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
        SELECT x.customer_id FROM brand_manufacturer_customers x WHERE x.brand_key = $1 OR x.brand_key IS NULL)`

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

// -- MB-004: customers that drive the sales --------------------------------------------------------

// The document number as "Facturas por proyecto" is matched against the sales
// (projectBillingReconciliationReadService): upper case, trimmed, single spaces.
const documentKeySql = (column) => `REGEXP_REPLACE(UPPER(BTRIM(COALESCE(${column}, ''))), '[[:space:]]+', ' ', 'g')`

const NOT_MANUFACTURER_FACT = `NOT EXISTS (
               SELECT 1 FROM brand_manufacturer_customers x
                WHERE (x.brand_key = $1 OR x.brand_key IS NULL) AND x.customer_id = f.customer_id)`

/**
 * Every customer with sales of the brand in the month of analysis, with the facts
 * its profile is judged on: revenue of the month and of the comparable period,
 * invoices of the month, how many of them are project invoices (and which
 * projects), months with a purchase among the 6 previous ones, the last purchase
 * before the month and the first purchase of the brand. Customers without an id
 * and the manufacturer and generic accounts are left out (they cannot be judged).
 *
 * $1 brand, $2-$3 current window, $4-$5 comparable window, $6 start of the 6 months.
 */
export function driverCustomersQuery(brandKey, comparison, windows, customerId = null) {
  // CU-001: the same facts for ONE customer ($7), used by the ficha de cliente.
  const onlyCustomer = customerId === null ? '' : '\n               AND f.customer_id = $7'

  return {
    sql: `WITH facts AS (
            SELECT f.customer_id, f.customer_name, f.sale_date, f.revenue,
                   ${documentKeySql('f.document_number')} AS document_key
              FROM sales_facts f
             WHERE brand_key(f.brand) = $1
               AND f.sale_date <= $3::DATE
               AND NULLIF(f.customer_id, '') IS NOT NULL
               AND ${NOT_MANUFACTURER_FACT}${onlyCustomer}),
          project_documents AS (
            SELECT ${documentKeySql('pb.document_number')} AS document_key, MIN(pb.project_id) AS project_id
              FROM project_billings pb
             WHERE pb.document_type = 'invoice' AND NOT pb.is_voided
               AND pb.billing_date BETWEEN $2::DATE AND $3::DATE
             GROUP BY 1),
          per_customer AS (
            SELECT f.customer_id,
                   MIN(NULLIF(f.customer_name, '')) AS customer_name,
                   COALESCE(SUM(f.revenue) FILTER (WHERE f.sale_date BETWEEN $2::DATE AND $3::DATE), 0) AS revenue,
                   COALESCE(SUM(f.revenue) FILTER (WHERE f.sale_date BETWEEN $4::DATE AND $5::DATE), 0) AS previous_revenue,
                   COUNT(*) FILTER (WHERE f.sale_date BETWEEN $2::DATE AND $3::DATE) AS current_rows,
                   COUNT(DISTINCT NULLIF(f.document_key, '')) FILTER (WHERE f.sale_date BETWEEN $2::DATE AND $3::DATE) AS documents,
                   COUNT(DISTINCT TO_CHAR(f.sale_date, 'YYYY-MM')) FILTER (WHERE f.sale_date >= $6::DATE AND f.sale_date < $2::DATE) AS active_months,
                   (MAX(f.sale_date) FILTER (WHERE f.sale_date < $2::DATE))::TEXT AS last_previous_sale,
                   MIN(f.sale_date)::TEXT AS first_sale
              FROM facts f
             GROUP BY 1),
          per_customer_projects AS (
            SELECT f.customer_id,
                   COUNT(DISTINCT f.document_key) AS project_documents,
                   ARRAY_AGG(DISTINCT p.project_id ORDER BY p.project_id) AS projects
              FROM facts f
              JOIN project_documents p ON p.document_key = f.document_key
             WHERE f.sale_date BETWEEN $2::DATE AND $3::DATE
             GROUP BY 1)
          SELECT pc.*, COALESCE(pp.project_documents, 0) AS project_documents, pp.projects
            FROM per_customer pc
            LEFT JOIN per_customer_projects pp ON pp.customer_id = pc.customer_id
           WHERE pc.current_rows > 0`,
    params: [
      brandKey,
      comparison.currentFrom,
      comparison.currentTo,
      comparison.previousFrom,
      comparison.previousTo,
      windows.historyFrom,
      ...(customerId === null ? [] : [customerId]),
    ],
  }
}

export const driverCustomerOf = (row) => ({
  customerId: row.customer_id,
  customerName: row.customer_name ?? null,
  revenue: toCount(row.revenue),
  previousRevenue: toCount(row.previous_revenue),
  documents: toCount(row.documents),
  projectDocuments: toCount(row.project_documents),
  projects: Array.isArray(row.projects) ? row.projects : [],
  activeMonths: toCount(row.active_months),
  lastPreviousSale: row.last_previous_sale ?? null,
  firstSale: row.first_sale ?? null,
})

// Revenue per product and customer in both windows (the product key of the Productos tab).
const PER_PAIR = (extraWhere = '') => `
            SELECT ${itemKeySql('f.product_name')} AS item_key,
                   MIN(f.product_name) AS item_code,
                   MAX(NULLIF(BTRIM(f.model), '')) AS model,
                   f.customer_id,
                   COALESCE(SUM(f.revenue) FILTER (WHERE f.sale_date BETWEEN $2::DATE AND $3::DATE), 0) AS revenue,
                   COALESCE(SUM(f.revenue) FILTER (WHERE f.sale_date BETWEEN $4::DATE AND $5::DATE), 0) AS previous_revenue
              FROM sales_facts f
             WHERE brand_key(f.brand) = $1
               AND f.sale_date BETWEEN $4::DATE AND $3::DATE
               AND NULLIF(BTRIM(f.product_name), '') IS NOT NULL
               AND ${NOT_MANUFACTURER_FACT}${extraWhere}
             GROUP BY 1, f.customer_id`

/**
 * The products whose sales grew at least the minimum ($6), the largest growth
 * first ($7 rows), each with every customer that raised it (largest first) and the
 * count of all the products that grew.
 */
export function driverProductsQuery(brandKey, comparison, minimum, limit) {
  return {
    sql: `WITH per_pair AS (${PER_PAIR()}),
          per_item AS (
            SELECT item_key,
                   MIN(item_code) AS item_code,
                   MAX(model) AS model,
                   SUM(revenue) AS revenue,
                   SUM(previous_revenue) AS previous_revenue,
                   COALESCE(
                     JSON_AGG(JSON_BUILD_OBJECT('customerId', customer_id, 'growth', revenue - previous_revenue)
                              ORDER BY revenue - previous_revenue DESC, customer_id)
                       FILTER (WHERE revenue > previous_revenue AND NULLIF(customer_id, '') IS NOT NULL),
                     '[]'::JSON) AS rising_customers
              FROM per_pair
             GROUP BY item_key)
          SELECT per_item.*, COUNT(*) OVER () AS rising_items
            FROM per_item
           WHERE revenue - previous_revenue >= $6
           ORDER BY revenue - previous_revenue DESC, item_key
           LIMIT $7`,
    params: [brandKey, comparison.currentFrom, comparison.currentTo, comparison.previousFrom, comparison.previousTo, minimum, limit],
  }
}

/** The products that grew the most for each of the given customers ($6), $7 per customer. */
export function driverCustomerProductsQuery(brandKey, comparison, customerIds, perCustomer) {
  return {
    sql: `WITH per_pair AS (${PER_PAIR(`
               AND f.customer_id = ANY($6::TEXT[])`)}),
          ranked AS (
            SELECT per_pair.*,
                   ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY revenue - previous_revenue DESC, item_key) AS position
              FROM per_pair
             WHERE revenue > previous_revenue)
          SELECT customer_id, item_key, item_code, model, revenue, previous_revenue
            FROM ranked
           WHERE position <= $7
           ORDER BY customer_id, position`,
    params: [brandKey, comparison.currentFrom, comparison.currentTo, comparison.previousFrom, comparison.previousTo, customerIds, perCustomer],
  }
}

export async function loadDriverCustomerProducts(pool, brandKey, comparison, customerIds, perCustomer) {
  const byCustomer = new Map()

  if (customerIds.length === 0) {
    return byCustomer
  }

  const { sql, params } = driverCustomerProductsQuery(brandKey, comparison, customerIds, perCustomer)

  for (const row of (await pool.query(sql, params)).rows) {
    const list = byCustomer.get(row.customer_id) ?? []

    list.push({
      itemKey: row.item_key,
      itemCode: row.item_code,
      model: row.model ?? null,
      revenue: toCount(row.revenue),
      previousRevenue: toCount(row.previous_revenue),
      growth: toCount(row.revenue) - toCount(row.previous_revenue),
    })
    byCustomer.set(row.customer_id, list)
  }

  return byCustomer
}

/**
 * The block "Clientes que impulsan la venta" of the brand (rules: buildDrivers).
 * While an open month has not reached business day 10 nothing is read.
 */
export async function loadDrivers(pool, brandKey, comparison, period, evaluable, rules = BRAND_INTELLIGENCE_RULES) {
  const windows = driverWindows(period, rules)

  if (!comparison || !evaluable) {
    return buildDrivers({ evaluable: false, customers: [], products: [], customerProducts: new Map(), windows }, rules)
  }

  const minimum = rules.minimumListedAmount
  const customersQuery = driverCustomersQuery(brandKey, comparison, windows)
  const productsQuery = driverProductsQuery(brandKey, comparison, minimum, rules.drivers.productRows)
  const [customersResult, productsResult] = await Promise.all([
    pool.query(customersQuery.sql, customersQuery.params),
    pool.query(productsQuery.sql, productsQuery.params),
  ])
  const customers = customersResult.rows.map(driverCustomerOf)
  const listed = customers
    .map((customer) => ({ id: customer.customerId, growth: customer.revenue - customer.previousRevenue }))
    .filter((customer) => customer.growth >= minimum)
    .sort((a, b) => b.growth - a.growth || String(a.id).localeCompare(String(b.id)))
    .slice(0, rules.drivers.customerRows)
    .map((customer) => customer.id)
  const customerProducts = await loadDriverCustomerProducts(
    pool, brandKey, comparison, listed, rules.drivers.productsPerCustomer,
  )
  const products = productsResult.rows.map((row) => ({
    itemKey: row.item_key,
    itemCode: row.item_code,
    model: row.model ?? null,
    revenue: toCount(row.revenue),
    previousRevenue: toCount(row.previous_revenue),
    risingCustomers: (Array.isArray(row.rising_customers) ? row.rising_customers : [])
      .map((item) => ({ customerId: item.customerId, growth: toCount(item.growth) })),
  }))

  return buildDrivers({
    evaluable: true,
    customers,
    products,
    productCount: toCount(productsResult.rows[0]?.rising_items),
    customerProducts,
    windows,
  }, rules)
}

/**
 * The filter "Impulsan" of the Clientes tab: every customer that grew (largest
 * growth first, paged), each with its profile, kind of sale, action and its top
 * products. The same read and the same rules as the block of Inteligencia.
 */
export async function loadDriverCustomerPage(pool, brandKey, comparison, period, { limit, offset }, rules = BRAND_INTELLIGENCE_RULES) {
  const windows = driverWindows(period, rules)
  const { sql, params } = driverCustomersQuery(brandKey, comparison, windows)
  const rising = (await pool.query(sql, params)).rows
    .map(driverCustomerOf)
    .map((customer) => ({ ...customer, growth: customer.revenue - customer.previousRevenue }))
    .filter((customer) => customer.growth > 0)
    .sort((a, b) => b.growth - a.growth || String(a.customerId).localeCompare(String(b.customerId)))
  const page = rising.slice(offset, offset + limit)
  const customerProducts = await loadDriverCustomerProducts(
    pool, brandKey, comparison, page.map((customer) => customer.customerId), rules.drivers.productsPerCustomer,
  )

  return {
    total: rising.length,
    hasMore: rising.length > offset + limit,
    rows: page.map((customer) => ({
      ...customer,
      ...classifyDriverCustomer(customer, windows, rules),
      products: customerProducts.get(customer.customerId) ?? [],
    })),
  }
}

// -- Out of stock with demand -----------------------------------------------------------------------

/**
 * Net revenue per item between two dates (the window of the sales of Mi día) and
 * its model: sales_facts.model, the same column the sales queries of the Productos
 * tab use (the inventory items table has no model).
 */
export function itemRevenueQuery(itemKeys, window) {
  return {
    sql: `SELECT ${itemKeySql('product_name')} AS item_key,
                 MAX(NULLIF(BTRIM(model), '')) AS model,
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
  const salesByKey = withDemand.length > 0
    ? new Map(
      (await pool.query(revenueQuery.sql, revenueQuery.params)).rows
        .map((row) => [row.item_key, { revenue: toCount(row.revenue), model: row.model ?? null }]),
    )
    : new Map()
  const rows = withDemand.map((row) => ({
    itemKey: row.itemKey,
    itemCode: row.itemCode,
    // Without a model in the sales the row is only the key.
    model: salesByKey.get(row.itemKey)?.model ?? null,
    netUnits: row.netUnits,
    monthlyRevenue: Math.max(salesByKey.get(row.itemKey)?.revenue ?? 0, 0) / window.months,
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
                  WHERE (x.brand_key = m.brand_key OR x.brand_key IS NULL) AND x.customer_id = m.customer_id)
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
                  WHERE (x.brand_key = $1 OR x.brand_key IS NULL) AND x.customer_id = f.customer_id)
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

/**
 * The excluded customers that apply to the brand: its manufacturer accounts and
 * the generic accounts of every brand (brand_key NULL, e.g. "VENTA PUBLICO GENERAL").
 */
export async function loadExcludedCustomerCounts(pool, brandKey) {
  const result = await pool.query(
    `SELECT COUNT(*) FILTER (WHERE brand_key = $1) AS manufacturers,
            COUNT(*) FILTER (WHERE brand_key IS NULL) AS generic
       FROM brand_manufacturer_customers
      WHERE brand_key = $1 OR brand_key IS NULL`,
    [brandKey],
  )
  const [row] = result.rows

  return { manufacturers: toCount(row?.manufacturers), generic: toCount(row?.generic) }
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
  // EX-001-HOTFIX2: the "Caída de venta" signal of an open month waits for business day 10.
  const decline = declineEvaluation(window)
  const base = {
    version: rules.version,
    periodStatus: window.periodStatus,
    workingDays: window.workingDays,
    declineEvaluation: decline,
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
      drivers: null,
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

  const [forecast, series, distinct, lostCustomers, lostProducts, falling, outOfStock, rates, metrics, targets, excluded, drivers] =
    await Promise.all([
      computeForecast({ pool, period, dataCutoff, calendar, brandKeys: [brandKey], costScope, now }),
      loadMonthlySeriesRows(pool, brandKey, shiftMonth(last, -14), last),
      loadActiveDistinct(pool, brandKey, windows),
      lossWindow ? loadLostCustomerSignal(pool, brandKey, lossWindow, minimum, limit) : null,
      lossWindow ? loadLostProductSignal(pool, brandKey, lossWindow, minimum, limit) : null,
      // The customers that explain a sales fall are the ones that fell the most in the SAME comparison window.
      // (Only the signal uses them: while the drop cannot be judged yet they are not read.)
      window.comparison && decline.evaluable ? loadFallingCustomerSignal(pool, brandKey, window.comparison, minimum, rules.decline.explainRows) : null,
      loadOutOfStockSignal(pool, brandKey, dataCutoff, minimum, limit),
      loadRecoveryRates(pool, brandKey, last),
      window.comparison ? loadWindowMetrics(pool, [brandKey], window.comparison) : null,
      loadTargets(pool, [brandKey], period),
      loadExcludedCustomerCounts(pool, brandKey),
      // MB-004: the customers that drive the sales, with the same wait for business day 10 as the fall.
      loadDrivers(pool, brandKey, window.comparison, period, decline.evaluable, rules),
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
    declineEvaluable: decline.evaluable,
    fallingCustomers: falling,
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
    drivers,
    manufacturersExcluded: excluded.manufacturers,
    genericExcluded: excluded.generic,
    outOfStockReason: outOfStock.reason,
    quality: forecast.quality,
  }
}
