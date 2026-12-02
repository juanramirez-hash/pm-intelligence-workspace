// C-001B: the sales demand per item that Compras needs for its inventory forecast, aggregated by
// the server, so the browser no longer downloads GET /api/data/sales (~207 MB) to compute it.
//
// What the forecast engine of the browser (forecastBaselineEngine, buildForecastSeries 'product')
// reads of the sales: the quantity (and the revenue, for the confidence of the projection) of each
// product by month, the current period (the last one with sales), the 6 closed periods before it,
// the same month of the previous year (seasonal reference) and the data cutoff (the latest sale
// date). The WINDOW below is exactly that: the current period + the 6 before it (the periods that
// HAVE sales, in the scope of the user) + the same month of the previous year when it has sales.
//
// The product of each sale is NOT resolved here: it depends on the product master (name, code,
// brand + model), which the browser already has and reconciles with its own rules. So the rows are
// grouped by the fields that rule reads (period, brand, product code, product name, model) and the
// browser reconciles them as it did with the raw sales: same products, same series.
//
// Cost rule (SEC-003D): only the quantity and the revenue go out, never the gross profit nor any
// cost: there is nothing to mask. The brand scope is the one of GET /api/data/sales.

import {
  normalizeAssignedBrandIds,
} from './salesReadService.js'

/** Closed periods before the current one that the baseline engine reads (HISTORICAL_LOOKBACK_PERIODS). */
export const DEMAND_LOOKBACK_PERIODS = 6

/** The only keys a demand row carries (the test of the cost rule checks them). */
export const DEMAND_ROW_KEYS = Object.freeze([
  'period',
  'brand',
  'productCode',
  'productName',
  'model',
  'quantity',
  'revenue',
  'lastDate',
])

const PERIOD_ID = /^(\d{4})-(\d{2})$/

/**
 * The window of periods the engine reads, from the periods that have sales.
 *
 * @param {string[]} periodIds periods with sales (any order)
 */
export function selectDemandWindow(periodIds) {
  const sorted = [...new Set(periodIds)]
    .filter((periodId) => PERIOD_ID.test(periodId))
    .sort()

  const currentPeriodId = sorted.at(-1) ?? null

  if (currentPeriodId === null) {
    return {
      periodIds: sorted,
      currentPeriodId,
      seasonalPeriodId: null,
      windowPeriodIds: [],
    }
  }

  const [, year, month] = PERIOD_ID.exec(currentPeriodId)
  const seasonalPeriodId = `${Number(year) - 1}-${month}`

  const windowPeriodIds = [
    ...new Set([
      ...sorted.slice(-(DEMAND_LOOKBACK_PERIODS + 1)),
      ...(sorted.includes(seasonalPeriodId) ? [seasonalPeriodId] : []),
    ]),
  ].sort()

  return {
    periodIds: sorted,
    currentPeriodId,
    seasonalPeriodId: sorted.includes(seasonalPeriodId) ? seasonalPeriodId : null,
    windowPeriodIds,
  }
}

/**
 * Same brand filter as GET /api/data/sales (salesReadService.buildBrandScopeFilter): the brands
 * assigned to the user, compared without symbols and in upper case.
 *
 * @param {{ scope: string, brandIds?: string[] } | undefined} access
 * @param {number} paramIndex position of the brand parameter
 */
export function brandScopeCondition(access, paramIndex) {
  if (access?.scope !== 'assigned') {
    return { sql: '', params: [] }
  }

  return {
    sql: `REGEXP_REPLACE(UPPER(brand), '[^A-Z0-9]', '', 'g') = ANY($${paramIndex}::TEXT[])`,
    params: [normalizeAssignedBrandIds(access.brandIds ?? [])],
  }
}

/** The periods that have sales in the scope of the user. */
export function demandPeriodsQuery(access) {
  const scope = brandScopeCondition(access, 1)

  return {
    text: `
      SELECT period_id
      FROM sales_facts
      ${scope.sql ? `WHERE ${scope.sql}` : ''}
      GROUP BY period_id
      ORDER BY period_id
    `,
    values: scope.params,
  }
}

/** The demand rows of the window: quantity and revenue per period, brand, code, name and model. */
export function demandRowsQuery(access, windowPeriodIds) {
  const scope = brandScopeCondition(access, 2)

  return {
    text: `
      SELECT
        period_id,
        brand,
        product_code,
        product_name,
        model,
        SUM(quantity) AS quantity,
        SUM(revenue) AS revenue,
        TO_CHAR(MAX(sale_date), 'YYYY-MM-DD') AS last_date
      FROM sales_facts
      WHERE period_id = ANY($1::TEXT[])
        ${scope.sql ? `AND ${scope.sql}` : ''}
      GROUP BY period_id, brand, product_code, product_name, model
      ORDER BY
        period_id,
        brand,
        product_name NULLS FIRST,
        product_code NULLS FIRST,
        model NULLS FIRST
    `,
    values: [windowPeriodIds, ...scope.params],
  }
}

/**
 * @param {{ query: Function }} pool
 * @param {{ scope: string, brandIds?: string[] }} access
 */
export async function loadPurchasingDemand(pool, access) {
  const periodsQuery = demandPeriodsQuery(access)
  const periods = await pool.query(periodsQuery.text, periodsQuery.values)

  const window = selectDemandWindow(
    periods.rows.map((row) => row.period_id),
  )

  if (window.currentPeriodId === null) {
    return {
      currentPeriodId: null,
      dataCutoff: null,
      periodIds: [],
      windowPeriodIds: [],
      rows: [],
    }
  }

  const rowsQuery = demandRowsQuery(access, window.windowPeriodIds)
  const result = await pool.query(rowsQuery.text, rowsQuery.values)

  const rows = result.rows.map((row) => ({
    period: row.period_id,
    brand: row.brand,
    productCode: row.product_code,
    productName: row.product_name,
    model: row.model,
    quantity: Number(row.quantity),
    revenue: Number(row.revenue),
    lastDate: row.last_date,
  }))

  return {
    currentPeriodId: window.currentPeriodId,
    // The latest sale date of the scope: the cutoff of the month in progress.
    dataCutoff: rows.reduce(
      (latest, row) => (row.lastDate > latest ? row.lastDate : latest),
      '',
    ) || null,
    // Every period with sales (the engine reads whether the history is consecutive), the window
    // is the part of them that carries rows.
    periodIds: window.periodIds,
    windowPeriodIds: window.windowPeriodIds,
    rows,
  }
}
