// CU-001: SQL reads of "Clientes" (directory and ficha) and the assembly of their answers.
// Every query is a builder returning { text, values } so the tests and the production simulation use the
// very same SQL. Nothing is written. The rules live in customerRules.js (pure functions).
//
// Sources: brand_customer_period_metrics (customer x brand x period: history, first period, last sale,
// 12 months, brand mix, "por recuperar") and sales_facts (the comparable windows, documents and products).
// brandKeys === null means every brand (a team-wide user in the "Todos" view).

import {
  declineEvaluation,
} from './brandRules.js'

import {
  driverCustomerOf,
  driverCustomersQuery,
} from './brandIntelligenceService.js'

import {
  driverWindows,
} from './brandIntelligenceRules.js'

import {
  buildCostVisibilityCondition,
} from '../middleware/requireBrandScope.js'

import {
  LOST_CUSTOMERS_SQL,
  loadBrandLabels,
} from './myDayService.js'

import {
  itemKeySql,
} from './myDayAvailabilityService.js'

import {
  CUSTOMER_RULES,
  CUSTOMER_STATUS_LABELS,
  assembleDirectory,
  buildCustomerSeries,
  buildCustomerSignals,
  brandActiveIn12Months,
  customerStatus,
  customerWindows,
  daysBetween,
  pmAssignment,
  shownVariation,
  variationOf,
} from './customerRules.js'

const toNumber = (value) => (value === null || value === undefined ? 0 : Number(value))
const toDate = (value) => (value === null || value === undefined ? null : String(value).slice(0, 10))

/** A customer id of the sales: not empty (sales without a customer code are not customers). */
const HAS_CUSTOMER = (column) => `NULLIF(BTRIM(${column}), '') IS NOT NULL`

/** The brands of the view in a query: null = every brand. */
const brandsParam = (brandKeys) => (brandKeys === null ? null : brandKeys)

// -- Directory ------------------------------------------------------------------------------

/**
 * One row per customer with sales in the brands of the view (up to the period): the facts every
 * rule of the directory reads. $1 brands (NULL = all), $2 period, $3-$4 current window, $5-$6
 * comparable window, $7-$8 base months and $9-$10 inactive months of "por recuperar", $11 first month of
 * the universe (CU-001B-HOTFIX1: only the customers with a sale in the last 12 months are listed).
 */
export function directoryFactsQuery(brandKeys, windows) {
  const comparison = windows.comparison
  const loss = windows.loss

  return {
    text: `
      WITH hist AS (
        SELECT m.customer_id,
               MIN(m.customer_name) AS sales_name,
               MIN(m.period_id) AS first_period,
               MAX(m.last_sale_date)::TEXT AS last_sale,
               MAX(m.last_sale_date) FILTER (WHERE m.period_id < $2)::TEXT AS previous_purchase
          FROM brand_customer_period_metrics m
         WHERE ($1::TEXT[] IS NULL OR m.brand_key = ANY($1::TEXT[]))
           AND m.period_id <= $2
           AND ${HAS_CUSTOMER('m.customer_id')}
         GROUP BY m.customer_id
        HAVING BOOL_OR(m.period_id >= $11 AND m.revenue > 0)),
      win AS (
        SELECT f.customer_id,
               COALESCE(SUM(f.revenue) FILTER (WHERE f.sale_date BETWEEN $3::DATE AND $4::DATE), 0) AS revenue,
               COUNT(*) FILTER (WHERE f.sale_date BETWEEN $3::DATE AND $4::DATE) AS current_rows,
               MIN(f.sale_date) FILTER (WHERE f.sale_date BETWEEN $3::DATE AND $4::DATE)::TEXT AS first_purchase,
               COALESCE(SUM(f.revenue) FILTER (WHERE f.sale_date BETWEEN $5::DATE AND $6::DATE), 0) AS previous_revenue,
               COUNT(*) FILTER (WHERE f.sale_date BETWEEN $5::DATE AND $6::DATE) AS previous_rows
          FROM sales_facts f
         WHERE ($1::TEXT[] IS NULL OR brand_key(f.brand) = ANY($1::TEXT[]))
           AND f.sale_date BETWEEN $5::DATE AND $4::DATE
           AND ${HAS_CUSTOMER('f.customer_id')}
         GROUP BY f.customer_id),
      lost AS (
        -- CU-001B-HOTFIX2: the base sale of what it stopped buying (the pairs customer x brand of "por recuperar"),
        -- to ask for the minimum amount.
        SELECT customer_id, SUM(base_revenue) AS base_revenue
          FROM (
            SELECT m.brand_key, m.customer_id, SUM(m.revenue) AS base_revenue
              FROM brand_customer_period_metrics m
             WHERE ($1::TEXT[] IS NULL OR m.brand_key = ANY($1::TEXT[]))
               AND m.period_id BETWEEN $7 AND $8
               AND NOT EXISTS (
                 SELECT 1 FROM brand_customer_period_metrics r
                  WHERE r.brand_key = m.brand_key AND r.customer_id = m.customer_id
                    AND r.period_id BETWEEN $9 AND $10)
             GROUP BY m.brand_key, m.customer_id
            HAVING SUM(m.revenue) > 0) q
         GROUP BY customer_id),
      flags AS (
        SELECT x.customer_id,
               BOOL_OR(x.brand_key IS NULL) AS generic,
               BOOL_OR(x.brand_key IS NOT NULL AND ($1::TEXT[] IS NULL OR x.brand_key = ANY($1::TEXT[]))) AS manufacturer
          FROM brand_manufacturer_customers x
         GROUP BY x.customer_id)
      SELECT h.customer_id, h.sales_name, NULLIF(BTRIM(c.name), '') AS master_name,
             h.first_period, h.last_sale, h.previous_purchase, w.first_purchase,
             COALESCE(w.revenue, 0) AS revenue, COALESCE(w.current_rows, 0) AS current_rows,
             COALESCE(w.previous_revenue, 0) AS previous_revenue, COALESCE(w.previous_rows, 0) AS previous_rows,
             COALESCE(fl.generic, FALSE) AS excluded,
             (l.customer_id IS NOT NULL) AS to_recover, l.base_revenue AS to_recover_revenue
        FROM hist h
        LEFT JOIN win w ON w.customer_id = h.customer_id
        LEFT JOIN customers c ON c.customer_id = h.customer_id
        LEFT JOIN flags fl ON fl.customer_id = h.customer_id
        LEFT JOIN lost l ON l.customer_id = h.customer_id
       WHERE NOT COALESCE(fl.manufacturer, FALSE)`,
    values: [
      brandsParam(brandKeys),
      windows.period,
      comparison.currentFrom,
      comparison.currentTo,
      comparison.previousFrom,
      comparison.previousTo,
      loss?.baseFrom ?? '',
      loss?.baseTo ?? '',
      loss?.inactiveFrom ?? '',
      loss?.inactiveTo ?? '',
      windows.universe.from,
    ],
  }
}

export async function loadDirectoryFacts(pool, brandKeys, windows) {
  const query = directoryFactsQuery(brandKeys, windows)
  const result = await pool.query(query.text, query.values)

  return result.rows.map((row) => ({
    customerId: row.customer_id,
    salesName: row.sales_name ?? null,
    masterName: row.master_name ?? null,
    firstPeriod: row.first_period ?? null,
    lastSale: row.last_sale ?? null,
    previousPurchase: toDate(row.previous_purchase),
    firstPurchase: toDate(row.first_purchase),
    revenue: toNumber(row.revenue),
    currentRows: toNumber(row.current_rows),
    previousRevenue: toNumber(row.previous_revenue),
    previousRows: toNumber(row.previous_rows),
    excluded: row.excluded === true,
    toRecover: row.to_recover === true,
    toRecoverRevenue: toNumber(row.to_recover_revenue),
  }))
}

/** The brands each customer bought in the last 12 closed months, the largest first. */
export function customerBrandsQuery(brandKeys, customerIds, windows) {
  return {
    text: `
      SELECT m.customer_id, m.brand_key, SUM(m.revenue) AS revenue
        FROM brand_customer_period_metrics m
       WHERE m.customer_id = ANY($1::TEXT[])
         AND ($2::TEXT[] IS NULL OR m.brand_key = ANY($2::TEXT[]))
         AND m.period_id BETWEEN $3 AND $4
       GROUP BY m.customer_id, m.brand_key
      HAVING BOOL_OR(m.revenue > 0)
       ORDER BY m.customer_id, revenue DESC, m.brand_key`,
    values: [customerIds, brandsParam(brandKeys), windows.year.current.from, windows.period],
  }
}

async function attachBrands(pool, brandKeys, rows, windows) {
  if (rows.length === 0) {
    return rows
  }

  const query = customerBrandsQuery(brandKeys, [...new Set(rows.map((row) => row.customerId))], windows)
  const result = await pool.query(query.text, query.values)
  const byCustomer = new Map()

  for (const row of result.rows) {
    byCustomer.set(row.customer_id, [...(byCustomer.get(row.customer_id) ?? []), row.brand_key])
  }

  const labels = await loadBrandLabels(pool, [...new Set(result.rows.map((row) => row.brand_key))])

  return rows.map((row) => {
    const keys = byCustomer.get(row.customerId) ?? []

    return {
      ...row,
      brands: {
        count: keys.length,
        labels: keys.slice(0, 3).map((key) => labels.get(key) ?? key),
      },
    }
  })
}

/**
 * The directory: indicators, Top 10 and a page of the table. view = the brands the user sees.
 *
 * @param {{ query: Function }} pool
 * @param {{ brandKeys: string[] | null, period: string, cutoff: string, calendar: object,
 *   q?: string, filter?: string, sort?: string, direction?: string, limit?: number, offset?: number,
 *   sections?: string[] }} input
 */
export async function loadCustomerDirectory(pool, input) {
  const windows = customerWindows(input.period, input.cutoff, input.calendar)
  const evaluation = declineEvaluation(windows.window)

  if (!windows.comparison) {
    return { windows, evaluation, empty: true }
  }

  const facts = await loadDirectoryFacts(pool, input.brandKeys, windows)
  const directory = assembleDirectory(facts, {
    windows,
    declineEvaluable: evaluation.evaluable,
    q: input.q,
    filter: input.filter,
    sort: input.sort,
    direction: input.direction,
    limit: input.limit,
    offset: input.offset,
  })

  const sections = input.sections ?? ['summary', 'top', 'table']
  const wantsTop = sections.includes('top')
  const wantsTable = sections.includes('table')

  const [top10, rows] = await Promise.all([
    wantsTop ? attachBrands(pool, input.brandKeys, directory.top10, windows) : [],
    wantsTable ? attachBrands(pool, input.brandKeys, directory.page.rows, windows) : [],
  ])

  return {
    windows,
    evaluation,
    empty: false,
    kpis: sections.includes('summary') ? directory.kpis : null,
    top10: wantsTop ? top10 : null,
    page: wantsTable ? { ...directory.page, rows } : null,
  }
}

// -- Ficha ----------------------------------------------------------------------------------

/** The customer id as it is in the sales, within the brands of the view (exact, then normalized). */
export function resolveCustomerQueries(customerId, brandKeys) {
  const scope = '($2::TEXT[] IS NULL OR brand_key = ANY($2::TEXT[]))'

  return [
    {
      text: `SELECT customer_id FROM brand_customer_period_metrics WHERE customer_id = $1 AND ${scope} LIMIT 1`,
      values: [customerId, brandsParam(brandKeys)],
    },
    {
      text: `SELECT customer_id FROM brand_customer_period_metrics
              WHERE UPPER(BTRIM(customer_id)) = UPPER(BTRIM($1)) AND ${scope} LIMIT 1`,
      values: [customerId, brandsParam(brandKeys)],
    },
  ]
}

export async function resolveCustomerId(pool, customerId, brandKeys) {
  for (const query of resolveCustomerQueries(customerId, brandKeys)) {
    const row = (await pool.query(query.text, query.values)).rows[0]

    if (row) {
      return row.customer_id
    }
  }

  return null
}

/** Per brand: first period, last sale and revenue of the 12 closed months and of the 12 before. */
export function customerBrandMixQuery(customerId, brandKeys, windows) {
  return {
    text: `
      SELECT m.brand_key,
             MIN(m.customer_name) AS sales_name,
             MIN(m.period_id) AS first_period,
             MAX(m.last_sale_date)::TEXT AS last_sale,
             MAX(m.last_sale_date) FILTER (WHERE m.period_id < $7)::TEXT AS previous_purchase,
             COALESCE(SUM(m.revenue) FILTER (WHERE m.period_id BETWEEN $3 AND $4), 0) AS revenue_12m,
             COUNT(*) FILTER (WHERE m.period_id BETWEEN $3 AND $4 AND m.revenue > 0) AS positive_months_12m,
             COALESCE(SUM(m.revenue) FILTER (WHERE m.period_id BETWEEN $5 AND $6), 0) AS previous_revenue_12m
        FROM brand_customer_period_metrics m
       WHERE m.customer_id = $1
         AND ($2::TEXT[] IS NULL OR m.brand_key = ANY($2::TEXT[]))
         AND m.period_id <= $7
       GROUP BY m.brand_key
       ORDER BY revenue_12m DESC, m.brand_key`,
    values: [
      customerId,
      brandsParam(brandKeys),
      windows.year.current.from,
      windows.year.current.to,
      windows.year.previous.from,
      windows.year.previous.to,
      windows.period,
    ],
  }
}

/**
 * The 24 months of the customer: revenue, profit, invoices, products and brands. The profit is read
 * with the cost rule of SEC-003D: NULL (never a partial sum, never 0) when the user has no cost access
 * to every brand of the month.
 */
export function customerSeriesQuery(customerId, brandKeys, windows, costScope) {
  const values = [customerId, brandsParam(brandKeys), `${windows.series.from}-01`, windows.comparison.currentTo]
  const visible = buildCostVisibilityCondition(costScope, 'f.brand', values)

  return {
    text: `
      SELECT f.period_id,
             SUM(f.revenue) AS revenue,
             CASE WHEN BOOL_AND(${visible}) THEN SUM(f.gross_profit) END AS gross_profit,
             NOT BOOL_AND(${visible}) AS cost_hidden,
             COUNT(DISTINCT NULLIF(f.document_number, '')) AS documents,
             COUNT(DISTINCT ${itemKeySql('f.product_name')}) FILTER (WHERE ${HAS_CUSTOMER('f.product_name')}) AS products,
             COUNT(DISTINCT brand_key(f.brand)) AS brands
        FROM sales_facts f
       WHERE f.customer_id = $1
         AND ($2::TEXT[] IS NULL OR brand_key(f.brand) = ANY($2::TEXT[]))
         AND f.sale_date BETWEEN $3::DATE AND $4::DATE
       GROUP BY f.period_id
       ORDER BY f.period_id`,
    values,
  }
}

/** Per brand: revenue and rows of the current and the comparable window. */
export function customerPairWindowsQuery(customerId, brandKeys, windows) {
  const comparison = windows.comparison

  return {
    text: `
      SELECT brand_key(f.brand) AS brand_key,
             COALESCE(SUM(f.revenue) FILTER (WHERE f.sale_date BETWEEN $3::DATE AND $4::DATE), 0) AS revenue,
             COUNT(*) FILTER (WHERE f.sale_date BETWEEN $3::DATE AND $4::DATE) AS current_rows,
             MIN(f.sale_date) FILTER (WHERE f.sale_date BETWEEN $3::DATE AND $4::DATE)::TEXT AS first_purchase,
             COALESCE(SUM(f.revenue) FILTER (WHERE f.sale_date BETWEEN $5::DATE AND $6::DATE), 0) AS previous_revenue,
             COUNT(*) FILTER (WHERE f.sale_date BETWEEN $5::DATE AND $6::DATE) AS previous_rows
        FROM sales_facts f
       WHERE f.customer_id = $1
         AND ($2::TEXT[] IS NULL OR brand_key(f.brand) = ANY($2::TEXT[]))
         AND f.sale_date BETWEEN $5::DATE AND $4::DATE
       GROUP BY 1`,
    values: [
      customerId,
      brandsParam(brandKeys),
      comparison.currentFrom,
      comparison.currentTo,
      comparison.previousFrom,
      comparison.previousTo,
    ],
  }
}

/** The 10 products with the most revenue in the last 12 closed months (and how many were bought). */
export function customerTopProductsQuery(customerId, brandKeys, windows) {
  return {
    text: `
      SELECT ${itemKeySql('f.product_name')} AS item_key,
             MIN(f.product_name) AS item_code,
             MAX(NULLIF(BTRIM(f.model), '')) AS model,
             SUM(f.revenue) AS revenue,
             SUM(f.quantity) AS quantity,
             MAX(f.sale_date)::TEXT AS last_sale,
             COUNT(*) OVER () AS total_items
        FROM sales_facts f
       WHERE f.customer_id = $1
         AND ($2::TEXT[] IS NULL OR brand_key(f.brand) = ANY($2::TEXT[]))
         AND f.period_id BETWEEN $3 AND $4
         AND ${HAS_CUSTOMER('f.product_name')}
       GROUP BY 1
       ORDER BY revenue DESC, item_key
       LIMIT $5`,
    values: [
      customerId,
      brandsParam(brandKeys),
      windows.year.current.from,
      windows.year.current.to,
      CUSTOMER_RULES.listedProducts,
    ],
  }
}

/**
 * Products the customer bought in the base month and did not buy in the 2 complete months after it
 * (the "por recuperar" window of Mi día), per brand.
 */
export function customerLeftProductsQuery(customerId, brandKeys, windows) {
  const loss = windows.loss

  return {
    text: `
      SELECT brand_key(f.brand) AS brand_key,
             ${itemKeySql('f.product_name')} AS item_key,
             MIN(f.product_name) AS item_code,
             MAX(NULLIF(BTRIM(f.model), '')) AS model,
             SUM(f.revenue) FILTER (WHERE f.period_id BETWEEN $3 AND $4) AS base_revenue
        FROM sales_facts f
       WHERE f.customer_id = $1
         AND ($2::TEXT[] IS NULL OR brand_key(f.brand) = ANY($2::TEXT[]))
         AND f.period_id BETWEEN $3 AND $6
         AND ${HAS_CUSTOMER('f.product_name')}
       GROUP BY 1, 2
      HAVING SUM(f.revenue) FILTER (WHERE f.period_id BETWEEN $3 AND $4) > 0
         AND COUNT(*) FILTER (WHERE f.period_id BETWEEN $5 AND $6) = 0
       ORDER BY base_revenue DESC, item_key`,
    values: [customerId, brandsParam(brandKeys), loss.baseFrom, loss.baseTo, loss.inactiveFrom, loss.inactiveTo],
  }
}

/** The "por recuperar" rows of Mi día for ONE customer (brands that the customer left). */
export function customerLeftBrandsQuery(customerId, brandKeys, windows) {
  const loss = windows.loss

  return {
    text: `SELECT * FROM (${LOST_CUSTOMERS_SQL}) lost WHERE lost.customer_id = $6`,
    values: [brandKeys, loss.baseFrom, loss.baseTo, loss.inactiveFrom, loss.inactiveTo, customerId],
  }
}

export const customerMasterQuery = (customerId) => ({
  text: `SELECT NULLIF(BTRIM(name), '') AS name, NULLIF(BTRIM(assigned_kam), '') AS kam, NULLIF(BTRIM(sales_rep), '') AS sales_rep
           FROM customers WHERE customer_id = $1`,
  values: [customerId],
})

export const customerExclusionsQuery = (customerId) => ({
  text: 'SELECT brand_key FROM brand_manufacturer_customers WHERE customer_id = $1',
  values: [customerId],
})

/**
 * The PMs of each brand that can receive its actions: the same conditions as resolveRuleOwner
 * (actionService.js): active PM, with an active role with write access and commercial scope.
 */
export const brandPmsQuery = (brandKeys) => ({
  text: `SELECT brand_key(a.brand_id) AS brand_key, u.id, COALESCE(NULLIF(BTRIM(u.name), ''), u.email) AS name
           FROM app_user_brand_assignments a
           JOIN app_users u ON u.id = a.user_id AND u.active = TRUE AND u.role = 'pm'
           JOIN app_roles r ON r.role_key = u.role AND r.active = TRUE AND r.write_access = TRUE AND r.scope IN ('all', 'assigned')
          WHERE brand_key(a.brand_id) = ANY($1::TEXT[])
          GROUP BY 1, 2, 3
          ORDER BY 1, 3`,
  values: [brandKeys],
})

/** The open actions of the customer (the rule and the brand identify them). */
export const customerOpenActionsQuery = (customerId) => ({
  text: `SELECT id, brand_key, origin_rule_code, status
           FROM pm_actions
          WHERE origin_entity_type = 'customer' AND origin_entity_id = $1
            AND status IN ('open', 'in_progress', 'blocked')`,
  values: [customerId],
})

const run = async (pool, query) => (await pool.query(query.text, query.values)).rows

/**
 * The ficha of ONE customer. null when the customer has no sales in the brands of the view.
 *
 * @param {{ query: Function }} pool
 * @param {{ customerId: string, brandKeys: string[] | null, brand?: string | null, period: string,
 *   cutoff: string, calendar: object, costScope: object }} input
 */
export async function loadCustomerFicha(pool, input) {
  const customerId = await resolveCustomerId(pool, input.customerId, input.brandKeys)

  if (customerId === null) {
    return null
  }

  const windows = customerWindows(input.period, input.cutoff, input.calendar)

  if (!windows.comparison) {
    return null
  }

  const evaluation = declineEvaluation(windows.window)
  // Indicators, series, products and signals respect the brand filter; the mix shows every brand of the view.
  const scopeBrands = input.brand ? [input.brand] : input.brandKeys

  const [master, exclusions, mixRows, seriesRows, pairRows, topProducts] = await Promise.all([
    run(pool, customerMasterQuery(customerId)),
    run(pool, customerExclusionsQuery(customerId)),
    run(pool, customerBrandMixQuery(customerId, input.brandKeys, windows)),
    run(pool, customerSeriesQuery(customerId, scopeBrands, windows, input.costScope)),
    run(pool, customerPairWindowsQuery(customerId, scopeBrands, windows)),
    run(pool, customerTopProductsQuery(customerId, scopeBrands, windows)),
  ])

  if (mixRows.length === 0) {
    return null
  }

  const mixBrands = mixRows.map((row) => row.brand_key)
  const signalBrands = input.brand ? [input.brand] : mixBrands

  const [leftProductRows, leftBrandRows, pmRows, actionRows, labels] = await Promise.all([
    windows.loss ? run(pool, customerLeftProductsQuery(customerId, scopeBrands, windows)) : [],
    windows.loss ? run(pool, customerLeftBrandsQuery(customerId, signalBrands, windows)) : [],
    run(pool, brandPmsQuery(mixBrands)),
    run(pool, customerOpenActionsQuery(customerId)),
    loadBrandLabels(pool, mixBrands),
  ])

  const generic = exclusions.some((row) => row.brand_key === null)
  const manufacturerBrands = new Set(exclusions.filter((row) => row.brand_key !== null).map((row) => row.brand_key))
  const label = (key) => labels.get(key) ?? key

  // Pairs: this customer x each brand of the filter, in the comparable windows.
  const pairs = pairRows.map((row) => ({
    brandKey: row.brand_key,
    revenue: toNumber(row.revenue),
    previousRevenue: toNumber(row.previous_revenue),
    currentRows: toNumber(row.current_rows),
    previousRows: toNumber(row.previous_rows),
    firstPurchase: toDate(row.first_purchase),
    excluded: generic || manufacturerBrands.has(row.brand_key),
  }))

  // The pairs that grew: the facts of their profile (the same query of "Clientes que impulsan").
  const growthCandidates = pairs.filter(
    (pair) =>
      !pair.excluded &&
      evaluation.evaluable &&
      pair.revenue - pair.previousRevenue >= CUSTOMER_RULES.minimumListedAmount,
  )
  const driverFacts = windows.comparison
    ? await Promise.all(
      growthCandidates.map(async (pair) => {
        const query = driverCustomersQuery(pair.brandKey, windows.comparison, driverWindows(windows.period), customerId)
        const row = (await pool.query(query.sql, query.params)).rows[0]

        return row ? { brandKey: pair.brandKey, customer: driverCustomerOf(row) } : null
      }),
    )
    : []

  const signals = generic
    ? []
    : buildCustomerSignals({
      customerId,
      period: windows.period,
      declineEvaluable: evaluation.evaluable,
      labels,
      pairs,
      leftBrands: leftBrandRows.map((row) => ({
        brandKey: row.brand_key,
        baseRevenue: toNumber(row.base_revenue),
        avgMonthlyRevenue: row.avg_monthly_revenue === null ? null : toNumber(row.avg_monthly_revenue),
        lastSaleDate: toDate(row.last_sale_date),
      })),
      leftProducts: leftProductRows.map((row) => ({
        brandKey: row.brand_key,
        itemKey: row.item_key,
        itemCode: row.item_code,
        model: row.model ?? null,
        baseRevenue: toNumber(row.base_revenue),
      })),
      growth: driverFacts.filter(Boolean),
      loss: windows.loss,
    })

  const openActions = new Map(
    actionRows.map((row) => [`${row.origin_rule_code}|${row.brand_key}`, { id: String(row.id), status: row.status }]),
  )

  const pmsByBrand = new Map()

  for (const row of pmRows) {
    pmsByBrand.set(row.brand_key, [...(pmsByBrand.get(row.brand_key) ?? []), { id: Number(row.id), name: row.name }])
  }

  // Indicators.
  const periodRevenue = pairs.reduce((total, pair) => total + pair.revenue, 0)
  const periodPrevious = pairs.reduce((total, pair) => total + pair.previousRevenue, 0)
  const scopedMix = input.brand ? mixRows.filter((row) => row.brand_key === input.brand) : mixRows
  const yearRevenue = scopedMix.reduce((total, row) => total + toNumber(row.revenue_12m), 0)
  const yearPrevious = scopedMix.reduce((total, row) => total + toNumber(row.previous_revenue_12m), 0)
  const firstPeriod = scopedMix.map((row) => row.first_period).sort()[0] ?? null
  const lastSale = scopedMix.map((row) => toDate(row.last_sale)).sort().at(-1) ?? null
  const status = customerStatus({
    currentRows: pairs.reduce((total, pair) => total + pair.currentRows, 0),
    firstPeriod,
    // CU-001B-HOTFIX1: the purchase before the period and the first one inside it, in the brands of the ficha.
    previousPurchaseDate: scopedMix.map((row) => toDate(row.previous_purchase)).filter(Boolean).sort().at(-1) ?? null,
    firstPurchaseDate: pairs.map((pair) => pair.firstPurchase).filter(Boolean).sort()[0] ?? null,
    lastSaleDate: lastSale,
    period: windows.period,
    referenceDate: windows.referenceDate,
  })

  const series = buildCustomerSeries(
    windows.period,
    seriesRows.map((row) => ({
      period: row.period_id,
      revenue: toNumber(row.revenue),
      grossProfit: row.gross_profit === null ? null : toNumber(row.gross_profit),
      costHidden: row.cost_hidden === true,
      documents: toNumber(row.documents),
      products: toNumber(row.products),
      brands: toNumber(row.brands),
    })),
  )

  // "Crear acción" needs ONE PM in the brand (POST /api/actions answers 409 otherwise): the reason is told here.
  const withAction = (signal) => {
    const assignment = pmAssignment(pmsByBrand.get(signal.brandKey) ?? [])

    return {
      ...signal,
      existingAction: openActions.get(`${signal.ruleCode}|${signal.brandKey}`) ?? null,
      canCreate: assignment.canCreate,
      createDisabledReason: assignment.reason,
    }
  }

  return {
    customerId,
    windows,
    evaluation,
    brand: input.brand ?? null,
    header: {
      customerId,
      customerName: master[0]?.name ?? mixRows.find((row) => row.sales_name)?.sales_name ?? customerId,
      excluded: generic,
      status: { code: status, label: CUSTOMER_STATUS_LABELS[status] },
      kam: master[0]?.kam ?? null,
      salesRep: master[0]?.sales_rep ?? null,
      brandOptions: [
        { id: '', label: 'Todas las marcas' },
        ...mixRows.map((row) => ({ id: row.brand_key, label: label(row.brand_key) })),
      ],
    },
    kpis: {
      period: {
        revenue: periodRevenue,
        previousRevenue: periodPrevious,
        ...shownVariation(periodRevenue, periodPrevious, evaluation.evaluable),
      },
      year: {
        revenue: yearRevenue,
        previousRevenue: yearPrevious,
        ...variationOf(yearRevenue, yearPrevious),
        from: windows.year.current.from,
        to: windows.year.current.to,
      },
      lastPurchase: {
        date: lastSale,
        days: lastSale ? daysBetween(lastSale, windows.referenceDate) : null,
      },
      active: {
        brands: scopedMix.filter((row) => brandActiveIn12Months(toNumber(row.positive_months_12m))).length,
        products: toNumber(topProducts[0]?.total_items),
      },
    },
    series,
    brandMix: mixRows.map((row) => ({
      brandKey: row.brand_key,
      brandLabel: label(row.brand_key),
      revenue12: toNumber(row.revenue_12m),
      positiveMonths12: toNumber(row.positive_months_12m),
      active12: brandActiveIn12Months(toNumber(row.positive_months_12m)),
      previousRevenue12: toNumber(row.previous_revenue_12m),
      ...variationOf(toNumber(row.revenue_12m), toNumber(row.previous_revenue_12m)),
      lastPurchaseDate: toDate(row.last_sale),
      pms: pmsByBrand.get(row.brand_key) ?? [],
      pmLabel: pmAssignment(pmsByBrand.get(row.brand_key) ?? []).label,
      canCreateAction: pmAssignment(pmsByBrand.get(row.brand_key) ?? []).canCreate,
      createActionDisabledReason: pmAssignment(pmsByBrand.get(row.brand_key) ?? []).reason,
      excluded: generic || manufacturerBrands.has(row.brand_key),
    })),
    products: {
      top: topProducts.map((row) => ({
        itemKey: row.item_key,
        itemCode: row.item_code,
        model: row.model ?? null,
        revenue: toNumber(row.revenue),
        quantity: toNumber(row.quantity),
        lastPurchaseDate: toDate(row.last_sale),
      })),
      left: leftProductRows
        .slice(0, CUSTOMER_RULES.listedProducts)
        .map((row) => ({
          itemKey: row.item_key,
          itemCode: row.item_code,
          model: row.model ?? null,
          brandKey: row.brand_key,
          brandLabel: label(row.brand_key),
          baseRevenue: toNumber(row.base_revenue),
        })),
    },
    signals: signals.map(withAction),
  }
}


// -- View consistency -------------------------------------------------------------------------

const VIEW_SCOPE = (column) => `($1::TEXT[] IS NULL OR ${column} = ANY($1::TEXT[]))`

/**
 * CU-001: the view brand_customer_period_metrics against sales_facts, by brand, customer and period: rows
 * only in one of them and rows whose revenue, profit, invoices or last sale differ. A stale view (not
 * refreshed after an import) shows up here. $1 brands (NULL = all), $2 rows listed.
 */
export function viewConsistencyQueries(brandKeys, limit = 20) {
  return {
    counts: {
      text: `
        SELECT (SELECT COUNT(*) FROM (
                  SELECT 1 FROM sales_facts f
                   WHERE f.customer_id IS NOT NULL AND ${VIEW_SCOPE('brand_key(f.brand)')}
                   GROUP BY brand_key(f.brand), f.customer_id, f.period_id) s) AS fact_rows,
               (SELECT COUNT(*) FROM brand_customer_period_metrics m WHERE ${VIEW_SCOPE('m.brand_key')}) AS view_rows`,
      values: [brandsParam(brandKeys)],
    },
    differences: {
      text: `
        WITH s AS (
          SELECT brand_key(f.brand) AS brand_key, f.customer_id, f.period_id,
                 SUM(f.revenue) AS revenue, SUM(f.gross_profit) AS gross_profit,
                 COUNT(DISTINCT f.document_number) FILTER (WHERE f.document_number IS NOT NULL) AS documents,
                 MAX(f.sale_date)::TEXT AS last_sale
            FROM sales_facts f
           WHERE f.customer_id IS NOT NULL AND ${VIEW_SCOPE('brand_key(f.brand)')}
           GROUP BY 1, 2, 3),
        m AS (
          SELECT * FROM brand_customer_period_metrics WHERE ${VIEW_SCOPE('brand_key')})
        SELECT COALESCE(s.brand_key, m.brand_key) AS brand_key,
               COALESCE(s.customer_id, m.customer_id) AS customer_id,
               COALESCE(s.period_id, m.period_id) AS period_id,
               s.revenue AS fact_revenue, m.revenue AS view_revenue,
               s.gross_profit AS fact_gross_profit, m.gross_profit AS view_gross_profit,
               s.documents AS fact_documents, m.documents AS view_documents,
               COUNT(*) OVER () AS different_rows
          FROM s
          FULL JOIN m ON m.brand_key = s.brand_key AND m.customer_id = s.customer_id AND m.period_id = s.period_id
         WHERE s.customer_id IS NULL OR m.customer_id IS NULL
            OR ABS(s.revenue - m.revenue) > 0.005
            OR ABS(s.gross_profit - m.gross_profit) > 0.005
            OR s.documents IS DISTINCT FROM m.documents
            OR s.last_sale IS DISTINCT FROM m.last_sale_date::TEXT
         ORDER BY ABS(COALESCE(s.revenue, 0) - COALESCE(m.revenue, 0)) DESC, 1, 2, 3
         LIMIT $2`,
      values: [brandsParam(brandKeys), limit],
    },
  }
}

export async function loadViewConsistency(pool, brandKeys, limit = 20) {
  const queries = viewConsistencyQueries(brandKeys, limit)
  const [counts, differences] = await Promise.all([
    run(pool, queries.counts),
    run(pool, queries.differences),
  ])

  return {
    factRows: toNumber(counts[0]?.fact_rows),
    viewRows: toNumber(counts[0]?.view_rows),
    differentRows: toNumber(differences[0]?.different_rows),
    samples: differences.map((row) => ({
      brandKey: row.brand_key,
      customerId: row.customer_id,
      period: row.period_id,
      factRevenue: row.fact_revenue === null ? null : toNumber(row.fact_revenue),
      viewRevenue: row.view_revenue === null ? null : toNumber(row.view_revenue),
      factDocuments: row.fact_documents === null ? null : toNumber(row.fact_documents),
      viewDocuments: row.view_documents === null ? null : toNumber(row.view_documents),
    })),
  }
}
