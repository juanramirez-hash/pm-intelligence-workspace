// PR-001A: SQL reads of "Productos" (directory and ficha) and the assembly of their answers.
// Every query is a builder returning { text, values } so the tests, the measure and the production simulation use the
// very same SQL. Nothing is written. The rules live in productRules.js (pure functions).
//
// IDENTITY (PR-001A-HOTFIX1, Juan): which sales lines are ONE product is NOT decided here. It is the cascade of the browser
// (Name -> code -> brand + model against the Product Master, the master brand for what matches, unlisted names grouped by
// Name + the brand of the line and never across brands: SALES::brand::name) that salesAnalyticsService.buildProductIdentityCtes
// already has in SQL (migration 035). Every read of the sales goes through it (identityStatement): there is no other copy.
// The cascade only depends on brand, name, code and model, so it runs on the DISTINCT tuples of the lines in scope (thousands)
// and the lines join back to their canonical product by those same values.
//
// Sources: sales_facts (through the identity), inventory_items / inventory_snapshots of the latest inventory load read by the
// loaders of myDayAvailabilityService (the ONE rule of the commercial stock: the warehouse of the projects apart),
// purchase_orders (the pending receipts) and the Product Master (products: A-E status, description, substitutes), joined by
// the canonical product (the normalized Name). The scope is the sales LINES of the brands of the view (the same rows that
// /api/data/sales gives a PM), the brand shown and the one of the PM of the actions is the MASTER brand.
// brandKeys === null means every brand (a team-wide user in the "Todas" view).

import {
  declineEvaluation,
} from './brandRules.js'

import {
  buildCostVisibilityCondition,
  normalizeBrandKey,
} from '../middleware/requireBrandScope.js'

import {
  loadBrandLabels,
} from './myDayService.js'

import {
  MY_DAY_AVAILABILITY_RULES,
  sourceFreshness,
  resolveInventoryCoverage,
  projectsWarehouseKeys,
} from './myDayAvailabilityRules.js'

import {
  normalizedPurchaseOrderStatusSql,
} from './purchaseOrderStatusRules.js'

import {
  itemKeySql,
  loadInventoryCoverage,
  loadInventoryItemRecords,
  loadInventoryItems,
  loadLatestImports,
  projectsStockSql,
} from './myDayAvailabilityService.js'

import {
  buildPersistedFallbackOwnersCte,
  buildProductIdentityCtes,
  normalizeSql,
} from './salesAnalyticsService.js'

import {
  LATEST_PRODUCTS_IMPORT_SQL,
  LATEST_SALES_IMPORT_SQL,
} from './productIdentityRefresh.js'

import {
  brandPmsQuery,
} from './customersService.js'

import {
  loadWindowRevenue,
} from './brandsService.js'

import {
  monthEnd,
} from './metricPeriods.js'

import {
  PRODUCT_RULES,
  PRODUCT_STATE_LABELS,
  COMMERCIAL_STATUS_LABELS,
  assembleProductDirectory,
  availabilityByItem,
  buildDirectoryRows,
  buildSalesTotals,
  buildProductSeries,
  buildProductSignals,
  concentrationOf,
  isProjectsWarehouse,
  pmAssignment,
  productState,
  productWindows,
} from './productRules.js'

import {
  shownVariation,
  variationOf,
} from './customerRules.js'

const toNumber = (value) => (value === null || value === undefined ? 0 : Number(value))
const toNullableNumber = (value) => (value === null || value === undefined ? null : Number(value))
const toDate = (value) => (value === null || value === undefined ? null : String(value).slice(0, 10))

const HAS_CUSTOMER = (column) => `NULLIF(BTRIM(${column}), '') IS NOT NULL`

/** The same normalization as itemKeySql, in the application: capitals, no spaces at the ends, one space between words. */
export function normalizeItemKey(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().toUpperCase()
}

const run = async (pool, query) => (await pool.query(query.text, query.values)).rows
const rowsOf = (result) => result.rows

/** Numbered parameters: push() returns the placeholder of a value. */
function builder() {
  const values = []

  return {
    values,
    push(value) {
      values.push(value)

      return `$${values.length}`
    },
  }
}

// -- Identity of the products ---------------------------------------------------------------

/** The columns that travel from the identity tuples to the canonical sales (the raw values the lines join back by). */
const TUPLE_COLUMNS = Object.freeze(['raw_brand', 'raw_product_name', 'raw_product_code', 'raw_model'])

/**
 * The keys the persisted owners of the unlisted names (migration 035) use as scope: the brand text without signs, WITHOUT
 * the alias of Streamax (the view brand_key() has it). A user of STREAMAX - MERIVA also owns the historical alias.
 */
export function ownerScopeKeys(brandKeys) {
  return [...new Set(brandKeys.flatMap((key) => (key === 'STREAMAXMERIVA' ? [key, 'MERIVATECHNOLOGYSTREAMAX'] : [key])))]
}

/** How a line of sales_facts finds the canonical product of its identity tuple. */
export const LINE_JOIN = `JOIN identity_map m
       ON m.raw_brand = COALESCE(f.brand, '')
      AND m.raw_product_name = COALESCE(f.product_name, '')
      AND m.raw_product_code = COALESCE(f.product_code, '')
      AND m.raw_model = COALESCE(f.model, '')`

/**
 * The statement of the identity of the products: the lines of the brands of the view between two dates, their DISTINCT
 * identity tuples and the shared cascade over them (identity_map: raw tuple -> canonical product id). `tail` returns the SQL
 * that follows (another CTE starting with a comma, or the final SELECT) and gets { push, lineFilter }: the numbered
 * parameters and the WHERE of the lines in scope (view brands, dates and a brand: the lines without brand are not sales of
 * any brand, as in the browser).
 *
 * @param {{ brandKeys: string[] | null, from: string, to: string, tail: (context: { push: Function, lineFilter: string }) => string }} input
 */
export function identityStatement({ brandKeys, from, to, tail }) {
  const { push, values } = builder()
  const scope = brandKeys === null ? 'TRUE' : `brand_key(f.brand) = ANY(${push(brandKeys)}::TEXT[])`
  const ownerScope = brandKeys === null ? null : push(ownerScopeKeys(brandKeys))
  const lineFilter = `${scope}
          AND f.sale_date BETWEEN ${push(from)}::DATE AND ${push(to)}::DATE
          AND NULLIF(BTRIM(f.brand), '') IS NOT NULL`
  const ctes = buildProductIdentityCtes('', {
    salesSourceSql: `SELECT MIN(f.id) AS id,
             MIN(f.sale_date) AS sale_date,
             COALESCE(f.brand, '') AS brand,
             NULL::NUMERIC AS revenue,
             NULL::NUMERIC AS gross_profit,
             NULL::TEXT AS customer_id,
             COALESCE(f.product_name, '') AS product_name,
             COALESCE(f.product_code, '') AS product_code,
             COALESCE(f.model, '') AS model,
             NULL::NUMERIC AS quantity,
             NULL::TEXT AS document_number,
             NULL::TEXT AS location,
             NULL::TEXT AS sales_rep,
             COALESCE(f.brand, '') AS raw_brand,
             COALESCE(f.product_name, '') AS raw_product_name,
             COALESCE(f.product_code, '') AS raw_product_code,
             COALESCE(f.model, '') AS raw_model
        FROM sales_facts f
       WHERE ${lineFilter}
       GROUP BY COALESCE(f.brand, ''), COALESCE(f.product_name, ''), COALESCE(f.product_code, ''), COALESCE(f.model, '')`,
    passthroughColumns: TUPLE_COLUMNS,
    fallbackOwnersCte: buildPersistedFallbackOwnersCte(
      { scope: ownerScope ? 'assigned' : 'all' },
      { scopeParameter: ownerScope },
    ),
  })

  return {
    text: `${ctes},
    identity_map AS (
      SELECT raw_brand, raw_product_name, raw_product_code, raw_model, product_id
        FROM canonical_sales
       WHERE product_id IS NOT NULL
    )
    ${tail({ push, lineFilter })}`,
    values,
  }
}

/** The lines of ONE canonical product: the identity tuples found by productIdentityQuery, as parallel arrays. */
const tuplesJoin = (push, identity) => `JOIN unnest(
         ${push(identity.brands)}::TEXT[], ${push(identity.names)}::TEXT[], ${push(identity.codes)}::TEXT[], ${push(identity.models)}::TEXT[]
       ) AS t(brand, product_name, product_code, model)
         ON t.brand = COALESCE(f.brand, '')
        AND t.product_name = COALESCE(f.product_name, '')
        AND t.product_code = COALESCE(f.product_code, '')
        AND t.model = COALESCE(f.model, '')`

const lineScope = (push, brandKeys) =>
  (brandKeys === null ? 'TRUE' : `brand_key(f.brand) = ANY(${push(brandKeys)}::TEXT[])`)

// -- Directory ------------------------------------------------------------------------------

const loss = (windows) => ({
  baseFrom: `${windows.loss.baseFrom}-01`,
  baseTo: monthEnd(windows.loss.baseTo),
  inactiveFrom: `${windows.loss.inactiveFrom}-01`,
  inactiveTo: monthEnd(windows.loss.inactiveTo),
})

const NOT_MANUFACTURER = (line) => `NOT EXISTS (
            SELECT 1 FROM brand_manufacturer_customers x
             WHERE x.customer_id = ${line}.customer_id AND (x.brand_key IS NULL OR x.brand_key = brand_key(${line}.brand)))`

/** The Product Master by normalized Name: the A-E status, the description, the model and the brand (shared by the live and the persisted read). */
const MASTER_INFO_CTE = `master_info AS (
        SELECT x.name_key,
               MAX(x.name) AS name,
               MAX(x.brand) AS brand,
               MAX(NULLIF(BTRIM(x.model), '')) AS model,
               MAX(NULLIF(BTRIM(x.description), '')) AS description,
               MAX(NULLIF(BTRIM(x.commercial_status), '')) AS commercial_status
          FROM (SELECT p.name, p.brand, p.model, p.description, p.commercial_status, ${normalizeSql('p.name')} AS name_key
                  FROM products p) x
         WHERE x.name_key IS NOT NULL
         GROUP BY x.name_key)`

/**
 * One row per CANONICAL product with sales in the brands of the view in the dates of the directory: the facts every rule
 * reads (the revenue and the rest of the period and of the comparable window, the last sale, the 3 months of demand, whether
 * it is in the 12-month universe) and the customers to recover. The Product Master gives the A-E status, the description, the
 * model and the BRAND; an article that sold but is not in the master has no status A-E ("—") and keeps the line's brand.
 *
 * PASO 0 (PR-001A, Juan): the lines are read ONCE. They are grouped by product x customer (`pair`: every sum of the window of the
 * product for that customer, and the base and inactive sales of "por recuperar" without the manufacturers), and the product row
 * (`agg`) is the sum of its pairs: the customers of the period are the pairs with a sale in it (a count of rows, not a
 * COUNT(DISTINCT) that sorts inside every group) and the customers to recover are the pairs that meet the rule. `line` is read by
 * one CTE only, so it is not materialized. The answer is the same as before the change (measureProducts compares them).
 */
export function productFactsQuery(brandKeys, windows) {
  const comparison = windows.comparison
  const demand = windows.demand
  const universeFrom = `${windows.universe.from}-01`
  const scanFrom = [comparison.previousFrom, universeFrom, demand?.from].filter(Boolean).sort()[0]
  const scanTo = [comparison.currentTo, demand?.to].filter(Boolean).sort().at(-1)

  return identityStatement({
    brandKeys,
    from: scanFrom,
    to: scanTo,
    tail: ({ push, lineFilter }) => {
      const currentFrom = push(comparison.currentFrom)
      const currentTo = push(comparison.currentTo)
      const previousFrom = push(comparison.previousFrom)
      const previousTo = push(comparison.previousTo)
      const universe = push(universeFrom)
      const demandFrom = push(demand?.from ?? comparison.currentFrom)
      const demandTo = push(demand?.to ?? comparison.currentTo)
      const current = `l.sale_date BETWEEN ${currentFrom}::DATE AND ${currentTo}::DATE`
      const previous = `l.sale_date BETWEEN ${previousFrom}::DATE AND ${previousTo}::DATE`
      const demandWindow = `l.sale_date BETWEEN ${demandFrom}::DATE AND ${demandTo}::DATE`
      const dates = windows.loss ? loss(windows) : null
      // "Por recuperar": the lines of a manufacturer or a generic account (044/045) do not count, and only the lines of the
      // base and inactive months are asked (the exclusion is a lookup in a tiny table: only where it matters).
      const lossPieces = dates
        ? (() => {
          const baseFrom = push(dates.baseFrom)
          const baseTo = push(dates.baseTo)
          const inactiveFrom = push(dates.inactiveFrom)
          const inactiveTo = push(dates.inactiveTo)
          const minimum = push(PRODUCT_RULES.minimumListedAmount)

          return {
            excluded: `CASE WHEN NULLIF(BTRIM(f.customer_id), '') IS NOT NULL AND f.sale_date BETWEEN ${baseFrom}::DATE AND ${inactiveTo}::DATE
                        THEN EXISTS (SELECT 1 FROM brand_manufacturer_customers x
                                      WHERE x.customer_id = f.customer_id AND (x.brand_key IS NULL OR x.brand_key = brand_key(f.brand)))
                        ELSE FALSE END`,
            base: `SUM(l.revenue) FILTER (WHERE NOT l.excluded AND l.sale_date BETWEEN ${baseFrom}::DATE AND ${baseTo}::DATE)`,
            inactive: `COUNT(*) FILTER (WHERE NOT l.excluded AND l.sale_date BETWEEN ${inactiveFrom}::DATE AND ${inactiveTo}::DATE)`,
            lost: `COUNT(*) FILTER (WHERE p.customer_id IS NOT NULL AND p.base_revenue >= ${minimum} AND p.inactive_rows = 0)`,
          }
        })()
        : {
          excluded: 'FALSE',
          base: 'NULL::NUMERIC',
          inactive: '0::BIGINT',
          lost: '0::BIGINT',
        }

      return `,
      line AS (
        SELECT m.product_id, f.sale_date, f.revenue, f.quantity, NULLIF(BTRIM(f.customer_id), '') AS customer_id, f.brand,
               f.product_name, f.product_code, f.model,
               ${lossPieces.excluded} AS excluded
          FROM sales_facts f
          ${LINE_JOIN}
         WHERE ${lineFilter}),
      pair AS (
        SELECT l.product_id,
               l.customer_id,
               MIN(NULLIF(BTRIM(l.product_name), '')) AS line_name,
               MIN(NULLIF(BTRIM(l.product_code), '')) AS line_code,
               MAX(NULLIF(BTRIM(l.model), '')) AS line_model,
               MAX(l.brand) AS line_brand,
               COALESCE(SUM(l.revenue) FILTER (WHERE ${current}), 0) AS revenue,
               COUNT(*) FILTER (WHERE ${current}) AS current_rows,
               COALESCE(SUM(l.quantity) FILTER (WHERE ${current}), 0) AS quantity,
               COALESCE(SUM(l.revenue) FILTER (WHERE ${previous}), 0) AS previous_revenue,
               COUNT(*) FILTER (WHERE ${previous}) AS previous_rows,
               MAX(l.sale_date) FILTER (WHERE l.revenue > 0 AND l.sale_date <= ${currentTo}::DATE) AS last_sale,
               COALESCE(SUM(l.quantity) FILTER (WHERE ${demandWindow}), 0) AS demand_units,
               COALESCE(SUM(l.revenue) FILTER (WHERE ${demandWindow}), 0) AS demand_revenue,
               COALESCE(BOOL_OR(l.revenue > 0 AND l.sale_date BETWEEN ${universe}::DATE AND ${currentTo}::DATE), FALSE) AS in_universe,
               ${lossPieces.base} AS base_revenue,
               ${lossPieces.inactive} AS inactive_rows
          FROM line l
         GROUP BY l.product_id, l.customer_id),
      agg AS (
        SELECT p.product_id AS item_key,
               MIN(p.line_name) AS line_name,
               MIN(p.line_code) AS line_code,
               MAX(p.line_model) AS line_model,
               MAX(p.line_brand) AS line_brand,
               SUM(p.revenue) AS revenue,
               SUM(p.current_rows) AS current_rows,
               SUM(p.quantity) AS quantity,
               COUNT(*) FILTER (WHERE p.customer_id IS NOT NULL AND p.current_rows > 0) AS customers,
               SUM(p.previous_revenue) AS previous_revenue,
               SUM(p.previous_rows) AS previous_rows,
               MAX(p.last_sale)::TEXT AS last_sale,
               SUM(p.demand_units) AS demand_units,
               SUM(p.demand_revenue) AS demand_revenue,
               BOOL_OR(p.in_universe) AS in_universe,
               ${lossPieces.lost} AS lost_customers
          FROM pair p
         GROUP BY p.product_id),
      ${MASTER_INFO_CTE}
      SELECT agg.item_key,
             COALESCE(master_info.name, agg.line_name, agg.line_code, agg.line_model) AS item_code,
             COALESCE(master_info.model, agg.line_model) AS model,
             COALESCE(master_info.brand, agg.line_brand) AS brand,
             brand_key(COALESCE(master_info.brand, agg.line_brand)) AS brand_key,
             agg.revenue, agg.current_rows, agg.quantity, agg.customers, agg.previous_revenue, agg.previous_rows,
             agg.last_sale, agg.demand_units, agg.demand_revenue, agg.in_universe,
             master_info.commercial_status, master_info.description,
             (master_info.name_key IS NOT NULL) AS in_master,
             agg.lost_customers
        FROM agg
        LEFT JOIN master_info ON master_info.name_key = agg.item_key`
    },
  })
}

// -- Persisted identity and aggregates (PR-001A-HOTFIX3, migration 047) ---------------------------

/** The two sources of the identity of the products: the tables of the 047 or the live cascade (the only one before the 047). */
export const IDENTITY_SOURCES = Object.freeze({ persisted: 'persisted', live: 'live' })

/**
 * The state of the persisted tables against the latest completed imports (one cheap read). The tables are trusted ONLY when the switch is
 * on and they were built from the latest import of sales and the latest one of products.
 */
export const IDENTITY_STATE_QUERY = `
  SELECT s.enabled,
         s.built_at,
         s.sales_import_id,
         s.products_import_id,
         s.identity_rows,
         s.day_rows,
         s.customer_month_rows,
         s.build_ms,
         ${LATEST_SALES_IMPORT_SQL} AS latest_sales_import_id,
         ${LATEST_PRODUCTS_IMPORT_SQL} AS latest_products_import_id
    FROM sales_product_identity_state s
   WHERE s.id = 1`

const sameImport = (left, right) =>
  (left === null || left === undefined ? null : Number(left)) === (right === null || right === undefined ? null : Number(right))

/** Why the persisted tables are (not) used: { fresh, reason }. */
export function identityStateOf(row) {
  if (!row) {
    return { fresh: false, reason: 'no-state' }
  }

  if (row.enabled !== true) {
    return { fresh: false, reason: 'disabled' }
  }

  if (!row.built_at) {
    return { fresh: false, reason: 'never-built' }
  }

  if (!sameImport(row.sales_import_id, row.latest_sales_import_id)) {
    return { fresh: false, reason: 'sales-import-changed' }
  }

  if (!sameImport(row.products_import_id, row.latest_products_import_id)) {
    return { fresh: false, reason: 'products-import-changed' }
  }

  return { fresh: true, reason: 'fresh' }
}

export async function loadIdentityState(pool) {
  const result = await pool.query(IDENTITY_STATE_QUERY)
  const row = result.rows[0] ?? null

  return { row, ...identityStateOf(row) }
}

/**
 * Which source a read uses. 'auto' (the default of the endpoints) takes the persisted tables when they are fresh and the live cascade
 * otherwise (also when the tables cannot be read). 'live' never reads them. 'persisted' is for measuring: it throws if they are not usable.
 */
export async function resolveIdentitySource(pool, requested = 'auto') {
  if (requested === IDENTITY_SOURCES.live) {
    return IDENTITY_SOURCES.live
  }

  let state

  try {
    state = await loadIdentityState(pool)
  } catch (error) {
    if (requested === IDENTITY_SOURCES.persisted) {
      throw error
    }

    return IDENTITY_SOURCES.live
  }

  if (state.fresh) {
    return IDENTITY_SOURCES.persisted
  }

  if (requested === IDENTITY_SOURCES.persisted) {
    throw new Error(`Las tablas de identidad persistida no están al día (${state.reason}).`)
  }

  return IDENTITY_SOURCES.live
}

/**
 * The aggregates answer the directory only when its current window is made of WHOLE months of the data: it starts on the first day of a
 * month and ends on the last day of one or on the last day with data (nothing is after the cutoff). The customers of the period and
 * the customers to recover are counted by month.
 */
export function windowsAreWholeMonths(comparison, cutoff) {
  if (!comparison?.currentFrom || !comparison?.currentTo || !comparison.currentFrom.endsWith('-01')) {
    return false
  }

  return comparison.currentTo === monthEnd(comparison.currentTo.slice(0, 7)) || (Boolean(cutoff) && comparison.currentTo >= cutoff)
}

/**
 * identity_map from the persisted rows: the lines' tuple -> canonical product, in the brands of the view. The canonical product of a
 * tuple that is not in the master is decided by the owner of the SCOPE (the persisted candidates of the 035, the same CTE the live
 * read uses); everything else was decided when the row was written.
 */
function persistedIdentityCtes({ brandKeys, push }) {
  const ownerScope = brandKeys === null ? null : push(ownerScopeKeys(brandKeys))
  const owners = buildPersistedFallbackOwnersCte(
    { scope: ownerScope ? 'assigned' : 'all' },
    { scopeParameter: ownerScope },
  ).trim()
  const scope = brandKeys === null ? 'TRUE' : `i.brand_key = ANY(${push(brandKeys)}::TEXT[])`

  return `WITH ${owners},
    identity_map AS (
      SELECT i.identity_id, i.brand, i.brand_key, i.product_name, i.product_code, i.model,
             COALESCE(
               i.fixed_product_id,
               CASE WHEN o.brand_id = i.brand_id AND o.resolved_model_key = i.owner_model_key
                    THEN i.base_id
                    ELSE i.sales_product_id
               END) AS product_id
        FROM sales_product_identity i
        LEFT JOIN fallback_owners o ON o.base_id = i.base_id
       WHERE ${scope}
    )`
}

/**
 * The same facts as productFactsQuery (the same columns and rows), read from the persisted aggregates instead of the sales lines:
 * product_sales_day gives the period, the equivalent window, the 3 months of demand, the last sale and the 12-month universe;
 * product_customer_month gives the customers of the period and the customers to recover (the manufacturers and generic accounts of
 * 044/045 are taken out when reading, as the live statement does). Only valid when windowsAreWholeMonths(comparison, cutoff).
 */
export function productFactsAggregateQuery(brandKeys, windows) {
  const comparison = windows.comparison
  const demand = windows.demand
  const universeFrom = `${windows.universe.from}-01`
  const scanFrom = [comparison.previousFrom, universeFrom, demand?.from].filter(Boolean).sort()[0]
  const scanTo = [comparison.currentTo, demand?.to].filter(Boolean).sort().at(-1)
  const { push, values } = builder()
  const identity = persistedIdentityCtes({ brandKeys, push })
  const scanFromP = push(scanFrom)
  const scanToP = push(scanTo)
  const currentFrom = push(comparison.currentFrom)
  const currentTo = push(comparison.currentTo)
  const previousFrom = push(comparison.previousFrom)
  const previousTo = push(comparison.previousTo)
  const universe = push(universeFrom)
  const demandFrom = push(demand?.from ?? comparison.currentFrom)
  const demandTo = push(demand?.to ?? comparison.currentTo)
  const current = `d.sale_date BETWEEN ${currentFrom}::DATE AND ${currentTo}::DATE`
  const previous = `d.sale_date BETWEEN ${previousFrom}::DATE AND ${previousTo}::DATE`
  const demandWindow = `d.sale_date BETWEEN ${demandFrom}::DATE AND ${demandTo}::DATE`
  const dates = windows.loss ? loss(windows) : null
  const monthFrom = dates ? [comparison.currentFrom, dates.baseFrom].sort()[0] : comparison.currentFrom
  const monthTo = dates ? [comparison.currentTo, dates.inactiveTo].sort().at(-1) : comparison.currentTo
  const monthFromP = push(monthFrom)
  const monthToP = push(monthTo)
  const customerCurrent = `cm.month_start BETWEEN ${currentFrom}::DATE AND ${currentTo}::DATE`
  const lossPieces = dates
    ? (() => {
      const baseFrom = push(dates.baseFrom)
      const baseTo = push(dates.baseTo)
      const inactiveFrom = push(dates.inactiveFrom)
      const inactiveTo = push(dates.inactiveTo)
      const minimum = push(PRODUCT_RULES.minimumListedAmount)

      return {
        excluded: `CASE WHEN c.month_start BETWEEN ${baseFrom}::DATE AND ${inactiveTo}::DATE
                        THEN EXISTS (SELECT 1 FROM brand_manufacturer_customers x
                                      WHERE x.customer_id = c.customer_id AND (x.brand_key IS NULL OR x.brand_key = m.brand_key))
                        ELSE FALSE END`,
        base: `SUM(cm.revenue) FILTER (WHERE NOT cm.excluded AND cm.month_start BETWEEN ${baseFrom}::DATE AND ${baseTo}::DATE)`,
        inactive: `COALESCE(SUM(cm.line_count) FILTER (WHERE NOT cm.excluded AND cm.month_start BETWEEN ${inactiveFrom}::DATE AND ${inactiveTo}::DATE), 0)`,
        lost: `COUNT(*) FILTER (WHERE p.base_revenue >= ${minimum} AND p.inactive_rows = 0)`,
      }
    })()
    : {
      excluded: 'FALSE',
      base: 'NULL::NUMERIC',
      inactive: '0::BIGINT',
      lost: '0::BIGINT',
    }

  return {
    text: `${identity},
      day AS (
        SELECT m.product_id,
               MIN(NULLIF(BTRIM(m.product_name), '')) AS line_name,
               MIN(NULLIF(BTRIM(m.product_code), '')) AS line_code,
               MAX(NULLIF(BTRIM(m.model), '')) AS line_model,
               MAX(m.brand) AS line_brand,
               COALESCE(SUM(d.revenue) FILTER (WHERE ${current}), 0) AS revenue,
               COALESCE(SUM(d.line_count) FILTER (WHERE ${current}), 0) AS current_rows,
               COALESCE(SUM(d.quantity) FILTER (WHERE ${current}), 0) AS quantity,
               COALESCE(SUM(d.revenue) FILTER (WHERE ${previous}), 0) AS previous_revenue,
               COALESCE(SUM(d.line_count) FILTER (WHERE ${previous}), 0) AS previous_rows,
               MAX(d.sale_date) FILTER (WHERE d.positive_count > 0 AND d.sale_date <= ${currentTo}::DATE)::TEXT AS last_sale,
               COALESCE(SUM(d.quantity) FILTER (WHERE ${demandWindow}), 0) AS demand_units,
               COALESCE(SUM(d.revenue) FILTER (WHERE ${demandWindow}), 0) AS demand_revenue,
               COALESCE(BOOL_OR(d.positive_count > 0 AND d.sale_date BETWEEN ${universe}::DATE AND ${currentTo}::DATE), FALSE) AS in_universe
          FROM product_sales_day d
          JOIN identity_map m ON m.identity_id = d.identity_id
         WHERE d.sale_date BETWEEN ${scanFromP}::DATE AND ${scanToP}::DATE
         GROUP BY m.product_id),
      cm AS (
        SELECT m.product_id, c.customer_id, c.month_start, c.revenue, c.line_count,
               ${lossPieces.excluded} AS excluded
          FROM product_customer_month c
          JOIN identity_map m ON m.identity_id = c.identity_id
         WHERE c.month_start BETWEEN ${monthFromP}::DATE AND ${monthToP}::DATE),
      pair AS (
        SELECT cm.product_id,
               cm.customer_id,
               COALESCE(SUM(cm.line_count) FILTER (WHERE ${customerCurrent}), 0) AS current_rows,
               ${lossPieces.base} AS base_revenue,
               ${lossPieces.inactive} AS inactive_rows
          FROM cm
         GROUP BY cm.product_id, cm.customer_id),
      cust AS (
        SELECT p.product_id,
               COUNT(*) FILTER (WHERE p.current_rows > 0) AS customers,
               ${lossPieces.lost} AS lost_customers
          FROM pair p
         GROUP BY p.product_id),
      ${MASTER_INFO_CTE}
      SELECT day.product_id AS item_key,
             COALESCE(master_info.name, day.line_name, day.line_code, day.line_model) AS item_code,
             COALESCE(master_info.model, day.line_model) AS model,
             COALESCE(master_info.brand, day.line_brand) AS brand,
             brand_key(COALESCE(master_info.brand, day.line_brand)) AS brand_key,
             day.revenue, day.current_rows, day.quantity, COALESCE(cust.customers, 0) AS customers, day.previous_revenue, day.previous_rows,
             day.last_sale, day.demand_units, day.demand_revenue, day.in_universe,
             master_info.commercial_status, master_info.description,
             (master_info.name_key IS NOT NULL) AS in_master,
             COALESCE(cust.lost_customers, 0) AS lost_customers
        FROM day
        LEFT JOIN master_info ON master_info.name_key = day.product_id
        LEFT JOIN cust ON cust.product_id = day.product_id`,
    values,
  }
}

/**
 * The identity tuples of ONE canonical product (the persisted version of productIdentityQuery): the same rows, read from the identity
 * table, keeping only the tuples that have sales in the dates of the read (the live read only sees the tuples of those lines).
 */
export function productIdentityPersistedQuery(itemKey, brandKeys, windows) {
  const { push, values } = builder()
  const identity = persistedIdentityCtes({ brandKeys, push })
  const from = push(`${windows.series.from}-01`)
  const to = push(windows.comparison.currentTo)
  const key = push(itemKey)

  return {
    text: `${identity}
    SELECT m.brand AS raw_brand, m.product_name AS raw_product_name, m.product_code AS raw_product_code, m.model AS raw_model
      FROM identity_map m
     WHERE m.product_id = ${key}
       AND EXISTS (SELECT 1 FROM product_sales_day d
                    WHERE d.identity_id = m.identity_id AND d.sale_date BETWEEN ${from}::DATE AND ${to}::DATE)`,
    values,
  }
}

/**
 * The facts rows of the directory from the source that applies. A failure of the persisted read falls back to the live statement (it is
 * logged), unless the source was demanded ('persisted', when measuring).
 */
async function readDirectoryFacts(pool, input, windows) {
  const requested = input.identitySource ?? 'auto'

  if (requested !== IDENTITY_SOURCES.live && windowsAreWholeMonths(windows.comparison, input.cutoff)) {
    const source = await resolveIdentitySource(pool, requested)

    if (source === IDENTITY_SOURCES.persisted) {
      try {
        const query = productFactsAggregateQuery(input.brandKeys, windows)

        return await pool.query(query.text, query.values).then(rowsOf)
      } catch (error) {
        if (requested === IDENTITY_SOURCES.persisted) {
          throw error
        }

        console.error('Productos: la lectura de los agregados falló; se usa la cascada en vivo:', error)
      }
    }
  } else if (requested === IDENTITY_SOURCES.persisted) {
    throw new Error('El periodo no son meses completos de los datos: los agregados no lo contestan.')
  }

  const query = productFactsQuery(input.brandKeys, windows)

  return pool.query(query.text, query.values).then(rowsOf)
}

/** The identity tuples of a product from the source that applies (same fallback as readDirectoryFacts). */
async function readIdentityTuples(pool, { itemKey, brandKeys, windows, identitySource = 'auto' }) {
  if (identitySource !== IDENTITY_SOURCES.live) {
    const source = await resolveIdentitySource(pool, identitySource)

    if (source === IDENTITY_SOURCES.persisted) {
      try {
        return await run(pool, productIdentityPersistedQuery(itemKey, brandKeys, windows))
      } catch (error) {
        if (identitySource === IDENTITY_SOURCES.persisted) {
          throw error
        }

        console.error('Productos: la lectura de la identidad persistida falló; se usa la cascada en vivo:', error)
      }
    }
  }

  return run(pool, productIdentityQuery(itemKey, brandKeys, windows))
}

/** The Product Master by normalized Name, for the articles that have no sales row in the dates of the read. */
export function masterByKeysQuery(itemKeys) {
  return {
    text: `
      SELECT ${itemKeySql('p.name')} AS item_key,
             MIN(p.name) AS name,
             MAX(p.brand) AS brand,
             MAX(NULLIF(BTRIM(p.commercial_status), '')) AS commercial_status,
             MAX(NULLIF(BTRIM(p.description), '')) AS description,
             MAX(NULLIF(BTRIM(p.model), '')) AS model,
             MAX(NULLIF(BTRIM(p.superseded_by), '')) AS superseded_by,
             MAX(NULLIF(BTRIM(p.direct_substitute), '')) AS direct_substitute
        FROM products p
       WHERE ${itemKeySql('p.name')} = ANY($1::TEXT[])
       GROUP BY 1`,
    values: [itemKeys],
  }
}

/**
 * The stock of some articles (the substitutes of a ficha) of an inventory load: the commercial existence and the one of the
 * projects warehouse apart, by the same rule as the loaders (projectsStockSql). $1 import, $2 articles, $3 warehouse names.
 */
export function referenceStockQuery(importId, itemKeys) {
  return {
    text: `
      SELECT s.item_key,
             s.total_on_hand - COALESCE(p.projects_on_hand, 0) AS commercial_on_hand,
             COALESCE(p.projects_on_hand, 0) AS projects_on_hand
        FROM (
          SELECT ${itemKeySql('product_name')} AS item_key, SUM(on_hand) AS total_on_hand
            FROM inventory_snapshots
           WHERE import_id = $1 AND ${itemKeySql('product_name')} = ANY($2::TEXT[])
           GROUP BY 1) s
        LEFT JOIN (${projectsStockSql('$1', '$3', '$2')}) p ON p.item_key = s.item_key`,
    values: [importId, itemKeys, projectsWarehouseKeys()],
  }
}

/**
 * The inventory of the view: the articles of the latest load with the commercial existence and the one of the projects apart
 * (the loaders of Mi día: ONE rule). null = no inventory loaded (missing, not 0).
 */
export async function loadInventoryView(pool, brandKeys) {
  const imports = await loadLatestImports(pool, ['inventory'])
  const inventoryImport = imports.get('inventory') ?? null

  if (!inventoryImport) {
    return null
  }

  const { coverage, hasCatalogStatus } = resolveInventoryCoverage(
    await loadInventoryCoverage(pool, inventoryImport.importId),
  )
  const loadItems = coverage.source === 'items' ? loadInventoryItemRecords : loadInventoryItems
  const items = await loadItems(pool, inventoryImport.importId, brandKeys)

  return {
    importId: inventoryImport.importId,
    coverage,
    hasCatalogStatus,
    freshness: sourceFreshness({ lastImportedAt: inventoryImport.uploadedAt }),
    items: new Map(items.map((item) => [item.itemKey, {
      itemKey: item.itemKey,
      itemCode: item.itemCode,
      brand: item.brand,
      brandKey: item.brandKey,
      catalogStatus: item.catalogStatus,
      lastSaleDate: item.lastSaleDate,
      // The commercial existence: every branch but the warehouse of the projects. An article that is in the load but has
      // no quantity in any branch has 0 (a real 0: NetSuite exports it with empty cells).
      onHand: item.onHand,
      projectsOnHand: item.projectsOnHand ?? 0,
      totalOnHand: item.totalOnHand ?? item.onHand,
      pendingReceiptUnits: item.pendingReceiptUnits,
      positions: item.positions ?? null,
      // IC-001A: what the one rule of agotado needs (the loaders of Mi día attach it).
      availableOnHand: item.availableOnHand ?? null,
      stockRule: item.stockRule,
    }])),
  }
}

const factOf = (row) => ({
  itemKey: row.item_key,
  itemCode: row.item_code,
  model: row.model ?? null,
  description: row.description ?? null,
  brandLabel: row.brand ?? null,
  brandKey: row.brand_key ?? null,
  commercialStatus: PRODUCT_RULES.commercialStatuses.includes(row.commercial_status) ? row.commercial_status : null,
  inMaster: row.in_master === true,
  revenue: toNumber(row.revenue),
  previousRevenue: toNumber(row.previous_revenue),
  currentRows: toNumber(row.current_rows),
  previousRows: toNumber(row.previous_rows),
  quantity: toNumber(row.quantity),
  customers: toNumber(row.customers),
  lastSaleDate: toDate(row.last_sale),
  demandUnits: toNumber(row.demand_units),
  demandRevenue: toNumber(row.demand_revenue),
  lostCustomers: toNumber(row.lost_customers),
})

/**
 * The facts of the universe of the directory: the canonical products with a sale in the last 12 months plus every article with
 * existence in the latest inventory (merged by the canonical product, which for an article of the master is its Name).
 */
export function mergeDirectoryFacts({ salesRows, masterRows = [], inventory, referenceDate }) {
  const inventoryItems = inventory?.items ?? new Map()
  const masters = new Map(masterRows.map((row) => [row.item_key, row]))
  const facts = new Map()

  for (const row of salesRows) {
    const stocked = (inventoryItems.get(row.item_key)?.totalOnHand ?? 0) > 0

    if (row.in_universe === true || stocked) {
      facts.set(row.item_key, factOf(row))
    }
  }

  for (const [itemKey, item] of inventoryItems) {
    if (!facts.has(itemKey) && item.totalOnHand > 0) {
      const master = masters.get(itemKey)

      facts.set(itemKey, factOf({
        item_key: itemKey,
        item_code: item.itemCode,
        // The brand of the master; the one of the inventory when the article is not in the master.
        brand: master?.brand ?? item.brand,
        brand_key: master?.brand ? null : item.brandKey,
        model: master?.model ?? null,
        description: master?.description ?? null,
        commercial_status: master?.commercial_status ?? null,
        in_master: Boolean(master),
      }))
    }
  }

  return [...facts.values()].map((fact) => {
    const item = inventoryItems.get(fact.itemKey) ?? null
    // The date of the last sale of NetSuite is only the fallback of an article with no sale line in the read (and
    // never after the end of the period).
    const inventoryLastSale = item?.lastSaleDate && item.lastSaleDate <= referenceDate ? item.lastSaleDate : null

    return {
      ...fact,
      lastSaleDate: fact.lastSaleDate ?? inventoryLastSale,
      inventory: item
        ? {
          catalogStatus: item.catalogStatus,
          onHand: item.onHand,
          projectsOnHand: item.projectsOnHand,
          pendingReceiptUnits: item.pendingReceiptUnits,
          positions: item.positions,
        }
        : null,
    }
  })
}

/**
 * The total of the period with ALL the sales of the view (PR-001A-HOTFIX2): the revenue of every line of the window, with or
 * without product, as the portfolio of Marcas has it (loadWindowRevenue is the very function), split into the products of the
 * directory, the articles outside it and the lines without an article (buildSalesTotals).
 *
 * @param {{ salesRows: object[], facts: object[], windowTotals: Map<string, number> }} input
 */
export function salesTotalsOf({ salesRows, facts, windowTotals }) {
  const listedKeys = new Set(facts.map((fact) => fact.itemKey))
  const unlistedRows = salesRows.filter((row) => !listedKeys.has(row.item_key))
  const sum = (rows, pick) => rows.reduce((total, row) => total + pick(row), 0)
  const listed = sum(facts, (fact) => fact.revenue)
  const previousListed = sum(facts, (fact) => fact.previousRevenue)
  const unlisted = sum(unlistedRows, (row) => toNumber(row.revenue))
  const previousUnlisted = sum(unlistedRows, (row) => toNumber(row.previous_revenue))

  return buildSalesTotals({
    // Without the window totals (they always come) the total is what the products add up to.
    total: windowTotals.get('current') ?? listed + unlisted,
    previousTotal: windowTotals.get('previous') ?? previousListed + previousUnlisted,
    listed,
    previousListed,
    unlisted,
    previousUnlisted,
    unlistedProducts: unlistedRows.filter((row) => toNumber(row.revenue) !== 0 || toNumber(row.previous_revenue) !== 0).length,
  })
}

/**
 * The lines of the window that cannot be a product, by cause (for the reconciliation of the total): no brand (they only belong
 * to "Todas"), no name, code nor model, and the ones that do have an identity. $1 brands (NULL = all), $2-$3 the dates.
 */
export function linesWithoutProductQuery(brandKeys, windows) {
  const { push, values } = builder()
  const scope = lineScope(push, brandKeys)
  const from = push(windows.comparison.currentFrom)
  const to = push(windows.comparison.currentTo)

  return {
    text: `
      SELECT CASE
               WHEN NULLIF(BTRIM(f.brand), '') IS NULL THEN 'no_brand'
               WHEN NULLIF(BTRIM(f.product_name), '') IS NULL
                AND NULLIF(BTRIM(f.product_code), '') IS NULL
                AND NULLIF(BTRIM(f.model), '') IS NULL THEN 'no_identity'
               ELSE 'identified'
             END AS category,
             COUNT(*) AS lines,
             COALESCE(SUM(f.revenue), 0) AS revenue,
             COALESCE(SUM(f.revenue) FILTER (WHERE f.revenue > 0), 0) AS positive,
             COALESCE(SUM(f.revenue) FILTER (WHERE f.revenue < 0), 0) AS negative
        FROM sales_facts f
       WHERE ${scope}
         AND f.sale_date BETWEEN ${from}::DATE AND ${to}::DATE
       GROUP BY 1
       ORDER BY 1`,
    values,
  }
}

/**
 * The directory: indicators, Top 10 and a page of the table. view = the brands the user sees.
 *
 * @param {{ query: Function }} pool
 * @param {{ brandKeys: string[] | null, period: string, cutoff: string, calendar: object, q?: string,
 *   status?: string, filter?: string, sort?: string, direction?: string, limit?: number, offset?: number,
 *   sections?: string[] }} input
 */
export async function loadProductDirectory(pool, input) {
  const windows = productWindows(input.period, input.cutoff, input.calendar)
  const evaluation = declineEvaluation(windows.window)

  if (!windows.comparison) {
    return { windows, evaluation, empty: true }
  }

  const totalWindows = [
    { key: 'current', dateFrom: windows.comparison.currentFrom, dateTo: windows.comparison.currentTo },
    { key: 'previous', dateFrom: windows.comparison.previousFrom, dateTo: windows.comparison.previousTo },
  ]
  const [inventory, salesRows, windowTotals] = await Promise.all([
    loadInventoryView(pool, input.brandKeys),
    // The persisted aggregates when they are fresh and the window is made of whole months; the live statement otherwise.
    readDirectoryFacts(pool, input, windows),
    // ALL the sales of the window, the rule of Marcas (it includes the lines that are not a product).
    loadWindowRevenue(pool, input.brandKeys, totalWindows),
  ])
  const soldKeys = new Set(salesRows.map((row) => row.item_key))
  const missing = [...(inventory?.items.values() ?? [])]
    .filter((item) => item.totalOnHand > 0 && !soldKeys.has(item.itemKey))
    .map((item) => item.itemKey)
  const masterRows = missing.length > 0 ? await run(pool, masterByKeysQuery(missing)) : []
  const facts = mergeDirectoryFacts({ salesRows, masterRows, inventory, referenceDate: windows.referenceDate })
  const rows = buildDirectoryRows(facts, { windows, declineEvaluable: evaluation.evaluable })
  const directory = assembleProductDirectory(rows, {
    declineEvaluable: evaluation.evaluable,
    totals: salesTotalsOf({ salesRows, facts, windowTotals }),
    q: input.q,
    status: input.status,
    filter: input.filter,
    sort: input.sort,
    direction: input.direction,
    limit: input.limit,
    offset: input.offset,
  })
  const sections = input.sections ?? ['summary', 'top', 'table']
  const wantsTop = sections.includes('top')
  const wantsTable = sections.includes('table')
  const shown = [...(wantsTop ? directory.top10 : []), ...(wantsTable ? directory.page.rows : [])]
  const labels = shown.length > 0
    ? await loadBrandLabels(pool, [...new Set(shown.map((row) => row.brandKey).filter(Boolean))])
    : new Map()
  const labelled = (row) => ({ ...row, brandLabel: labels.get(row.brandKey) ?? row.brandLabel })

  return {
    windows,
    evaluation,
    empty: false,
    inventory: inventory
      ? { coverage: inventory.coverage, hasCatalogStatus: inventory.hasCatalogStatus, freshness: inventory.freshness }
      : null,
    kpis: sections.includes('summary') ? directory.kpis : null,
    top10: wantsTop ? directory.top10.map(labelled) : null,
    page: wantsTable ? { ...directory.page, rows: directory.page.rows.map(labelled) } : null,
  }
}

// -- Ficha ----------------------------------------------------------------------------------

/**
 * The identity tuples (brand, name, code, model of the sales lines) of ONE canonical product in the brands of the view, 24
 * months of series. Every other read of the ficha filters the lines by them. Empty when the product has no sales there.
 */
export function productIdentityQuery(itemKey, brandKeys, windows) {
  return identityStatement({
    brandKeys,
    from: `${windows.series.from}-01`,
    to: windows.comparison.currentTo,
    tail: ({ push }) => `
    SELECT raw_brand, raw_product_name, raw_product_code, raw_model
      FROM identity_map
     WHERE product_id = ${push(itemKey)}`,
  })
}

/** The tuples as the parallel arrays the other reads join by. */
export function identityOf(rows) {
  return {
    brands: rows.map((row) => row.raw_brand ?? ''),
    names: rows.map((row) => row.raw_product_name ?? ''),
    codes: rows.map((row) => row.raw_product_code ?? ''),
    models: rows.map((row) => row.raw_model ?? ''),
  }
}

/** The article in the latest inventory load (every branch), within the brands of the view. */
export function inventoryItemQuery(importId, itemKey, brandKeys) {
  return {
    text: `
      SELECT MIN(item_code) AS item_code,
             MAX(brand) AS brand,
             brand_key(MAX(brand)) AS brand_key,
             MAX(UPPER(BTRIM(catalog_status))) AS catalog_status,
             MAX(last_sale_date)::TEXT AS last_sale_date,
             SUM(on_hand) AS on_hand,
             SUM(on_order) AS on_order
        FROM inventory_items
       WHERE import_id = $1
         AND ${itemKeySql('item_code')} = $2
         AND ($3::TEXT[] IS NULL OR brand_key(brand) = ANY($3::TEXT[]))`,
    values: [importId, itemKey, brandKeys],
  }
}

/** The article by branch of the latest inventory load. */
export function inventoryBranchesQuery(importId, itemKey) {
  return {
    text: `
      SELECT location,
             MAX(UPPER(BTRIM(catalog_status))) AS catalog_status,
             MAX(last_sale_date)::TEXT AS last_sale_date,
             SUM(on_hand) AS on_hand,
             SUM(available) AS available,
             SUM(committed) AS committed,
             SUM(in_transit) AS in_transit,
             SUM(on_order) AS on_order
        FROM inventory_snapshots
       WHERE import_id = $1
         AND ${itemKeySql('product_name')} = $2
       GROUP BY location
       ORDER BY location`,
    values: [importId, itemKey],
  }
}

/** The pending purchase order lines of the article (product lines, pending statuses, no amounts). */
export function purchaseOrderLinesQuery(itemKey, rules = MY_DAY_AVAILABILITY_RULES) {
  return {
    text: `
      SELECT purchase_order_number,
             supplier_name,
             status,
             NULLIF(BTRIM(shipment_status), '') AS shipment_status,
             expected_receipt_date::TEXT AS expected_receipt_date,
             quantity
        FROM purchase_orders
       WHERE line_type = $1
         AND ${normalizedPurchaseOrderStatusSql('status')} = ANY($2::TEXT[])
         AND ${itemKeySql('item_code')} = $3
       ORDER BY expected_receipt_date NULLS LAST, purchase_order_number`,
    values: [rules.purchaseOrders.lineType, rules.purchaseOrders.receivableStatuses, itemKey],
  }
}

/**
 * The 24 months of the product: revenue, profit, pieces and customers. The profit is read with the cost rule of
 * SEC-003D: NULL (never a partial sum, never 0) when the user has no cost access to every brand of the month.
 */
export function productSeriesQuery(identity, brandKeys, windows, costScope) {
  const { push, values } = builder()
  const join = tuplesJoin(push, identity)
  const scope = lineScope(push, brandKeys)
  const from = push(`${windows.series.from}-01`)
  const to = push(windows.comparison.currentTo)
  const visible = buildCostVisibilityCondition(costScope, 'f.brand', values)

  return {
    text: `
      SELECT f.period_id,
             SUM(f.revenue) AS revenue,
             CASE WHEN BOOL_AND(${visible}) THEN SUM(f.gross_profit) END AS gross_profit,
             NOT BOOL_AND(${visible}) AS cost_hidden,
             SUM(f.quantity) AS quantity,
             COUNT(DISTINCT NULLIF(BTRIM(f.customer_id), '')) AS customers
        FROM sales_facts f
        ${join}
       WHERE ${scope}
         AND f.sale_date BETWEEN ${from}::DATE AND ${to}::DATE
       GROUP BY f.period_id
       ORDER BY f.period_id`,
    values,
  }
}

/**
 * The figures of the product in the windows: the period and the comparable one, the 12 closed months and the 12 before,
 * the 3 months of demand and the last sale.
 */
export function productWindowsQuery(identity, brandKeys, windows) {
  const comparison = windows.comparison
  const year = windows.year
  const demand = windows.demand
  const yearFrom = `${year.current.from}-01`
  const yearTo = monthEnd(year.current.to)
  const previousYearFrom = `${year.previous.from}-01`
  const previousYearTo = monthEnd(year.previous.to)
  const scanFrom = [comparison.previousFrom, previousYearFrom, demand?.from].filter(Boolean).sort()[0]
  const scanTo = [comparison.currentTo, yearTo, demand?.to].filter(Boolean).sort().at(-1)
  const { push, values } = builder()
  const join = tuplesJoin(push, identity)
  const scope = lineScope(push, brandKeys)
  const currentFrom = push(comparison.currentFrom)
  const currentTo = push(comparison.currentTo)
  const previousFrom = push(comparison.previousFrom)
  const previousTo = push(comparison.previousTo)
  const yFrom = push(yearFrom)
  const yTo = push(yearTo)
  const pyFrom = push(previousYearFrom)
  const pyTo = push(previousYearTo)
  const dFrom = push(demand?.from ?? comparison.currentFrom)
  const dTo = push(demand?.to ?? comparison.currentTo)
  const from = push(scanFrom)
  const to = push(scanTo)

  return {
    text: `
      SELECT COALESCE(SUM(f.revenue) FILTER (WHERE f.sale_date BETWEEN ${currentFrom}::DATE AND ${currentTo}::DATE), 0) AS revenue,
             COUNT(*) FILTER (WHERE f.sale_date BETWEEN ${currentFrom}::DATE AND ${currentTo}::DATE) AS current_rows,
             COALESCE(SUM(f.quantity) FILTER (WHERE f.sale_date BETWEEN ${currentFrom}::DATE AND ${currentTo}::DATE), 0) AS quantity,
             COUNT(DISTINCT NULLIF(BTRIM(f.customer_id), '')) FILTER (WHERE f.sale_date BETWEEN ${currentFrom}::DATE AND ${currentTo}::DATE) AS customers,
             COALESCE(SUM(f.revenue) FILTER (WHERE f.sale_date BETWEEN ${previousFrom}::DATE AND ${previousTo}::DATE), 0) AS previous_revenue,
             COUNT(*) FILTER (WHERE f.sale_date BETWEEN ${previousFrom}::DATE AND ${previousTo}::DATE) AS previous_rows,
             COALESCE(SUM(f.revenue) FILTER (WHERE f.sale_date BETWEEN ${yFrom}::DATE AND ${yTo}::DATE), 0) AS year_revenue,
             COUNT(DISTINCT NULLIF(BTRIM(f.customer_id), '')) FILTER (WHERE f.sale_date BETWEEN ${yFrom}::DATE AND ${yTo}::DATE) AS year_customers,
             COALESCE(SUM(f.revenue) FILTER (WHERE f.sale_date BETWEEN ${pyFrom}::DATE AND ${pyTo}::DATE), 0) AS previous_year_revenue,
             COALESCE(SUM(f.quantity) FILTER (WHERE f.sale_date BETWEEN ${dFrom}::DATE AND ${dTo}::DATE), 0) AS demand_units,
             COALESCE(SUM(f.revenue) FILTER (WHERE f.sale_date BETWEEN ${dFrom}::DATE AND ${dTo}::DATE), 0) AS demand_revenue,
             MAX(f.sale_date) FILTER (WHERE f.revenue > 0 AND f.sale_date <= ${currentTo}::DATE)::TEXT AS last_sale
        FROM sales_facts f
        ${join}
       WHERE ${scope}
         AND f.sale_date BETWEEN ${from}::DATE AND ${to}::DATE`,
    values,
  }
}

/**
 * The customers of the 12 closed months with their REAL sale of the product, the largest first (the whole 12-month sale,
 * with the sales that have no customer code, is productYearTotalQuery). `brandKey` = the brand of the product (a manufacturer
 * of that brand or a generic account is an excluded account).
 */
export function productCustomersQuery(identity, brandKeys, windows, brandKey) {
  const { push, values } = builder()
  const join = tuplesJoin(push, identity)
  const scope = lineScope(push, brandKeys)
  const from = push(`${windows.year.current.from}-01`)
  const to = push(monthEnd(windows.year.current.to))
  const brand = push(brandKey ?? '')
  const limit = push(PRODUCT_RULES.topCustomers * 3)

  return {
    text: `
      WITH per AS (
        SELECT NULLIF(BTRIM(f.customer_id), '') AS customer_id,
               MIN(f.customer_name) AS sales_name,
               SUM(f.revenue) AS revenue,
               MAX(f.sale_date) FILTER (WHERE f.revenue > 0)::TEXT AS last_sale
          FROM sales_facts f
          ${join}
         WHERE ${scope}
           AND f.sale_date BETWEEN ${from}::DATE AND ${to}::DATE
         GROUP BY 1)
      SELECT per.customer_id, per.sales_name, NULLIF(BTRIM(c.name), '') AS master_name, per.revenue, per.last_sale,
             EXISTS (SELECT 1 FROM brand_manufacturer_customers x
                      WHERE x.customer_id = per.customer_id AND (x.brand_key IS NULL OR x.brand_key = ${brand}::TEXT)) AS excluded
        FROM per
        LEFT JOIN customers c ON c.customer_id = per.customer_id
       WHERE per.customer_id IS NOT NULL
       ORDER BY per.revenue DESC, per.customer_id
       LIMIT ${limit}`,
    values,
  }
}

/** The 12-month sale of the product to EVERY customer (the denominator of the concentration). */
export function productYearTotalQuery(identity, brandKeys, windows) {
  const { push, values } = builder()
  const join = tuplesJoin(push, identity)
  const scope = lineScope(push, brandKeys)
  const from = push(`${windows.year.current.from}-01`)
  const to = push(monthEnd(windows.year.current.to))

  return {
    text: `
      SELECT COALESCE(SUM(f.revenue), 0) AS total_revenue
        FROM sales_facts f
        ${join}
       WHERE ${scope}
         AND f.sale_date BETWEEN ${from}::DATE AND ${to}::DATE`,
    values,
  }
}

/**
 * The customers that bought the product in the base month and did not in the 2 complete months after it, each with a base
 * sale of at least the minimum, without the manufacturers and the generic accounts. `lost_total` = how many.
 */
export function lostCustomersOfItemQuery(identity, brandKeys, windows) {
  const dates = loss(windows)
  const { push, values } = builder()
  const join = tuplesJoin(push, identity)
  const scope = lineScope(push, brandKeys)
  const baseFrom = push(dates.baseFrom)
  const baseTo = push(dates.baseTo)
  const inactiveFrom = push(dates.inactiveFrom)
  const inactiveTo = push(dates.inactiveTo)
  const minimum = push(PRODUCT_RULES.minimumListedAmount)
  const limit = push(PRODUCT_RULES.lostCustomersListed)

  return {
    text: `
      SELECT f.customer_id,
             MIN(f.customer_name) AS sales_name,
             NULLIF(BTRIM(MAX(c.name)), '') AS master_name,
             SUM(f.revenue) FILTER (WHERE f.sale_date BETWEEN ${baseFrom}::DATE AND ${baseTo}::DATE) AS base_revenue,
             MAX(f.sale_date) FILTER (WHERE f.revenue > 0)::TEXT AS last_sale,
             COUNT(*) OVER () AS lost_total,
             SUM(SUM(f.revenue) FILTER (WHERE f.sale_date BETWEEN ${baseFrom}::DATE AND ${baseTo}::DATE)) OVER () AS lost_base_revenue
        FROM sales_facts f
        ${join}
        LEFT JOIN customers c ON c.customer_id = f.customer_id
       WHERE ${scope}
         AND f.sale_date BETWEEN ${baseFrom}::DATE AND ${inactiveTo}::DATE
         AND ${HAS_CUSTOMER('f.customer_id')}
         AND ${NOT_MANUFACTURER('f')}
       GROUP BY f.customer_id
      HAVING SUM(f.revenue) FILTER (WHERE f.sale_date BETWEEN ${baseFrom}::DATE AND ${baseTo}::DATE) >= ${minimum}
         AND COUNT(*) FILTER (WHERE f.sale_date BETWEEN ${inactiveFrom}::DATE AND ${inactiveTo}::DATE) = 0
       ORDER BY base_revenue DESC, f.customer_id
       LIMIT ${limit}`,
    values,
  }
}

/** The open actions of the article (the rule and the brand identify them). */
export const productOpenActionsQuery = (itemKey) => ({
  text: `SELECT id, brand_key, origin_rule_code, status
           FROM pm_actions
          WHERE origin_entity_type = 'product' AND origin_entity_id = $1
            AND status IN ('open', 'in_progress', 'blocked')`,
  values: [itemKey],
})

/**
 * What the ficha says about a catalog reference ("Superseded By", "Sustituto directo"): the article of the master with
 * its commercial existence (the warehouse of the projects apart). `resolved` false = the reference is not in the master.
 */
function referenceOf(reference, master, stock) {
  const text = reference ? String(reference).trim() : ''

  if (text === '') {
    return null
  }

  return {
    reference: text,
    itemKey: normalizeItemKey(text),
    resolved: Boolean(master),
    model: master?.model ?? null,
    available: stock ? toNumber(stock.commercial_on_hand) : null,
    projectsOnHand: stock ? toNumber(stock.projects_on_hand) : null,
  }
}

/**
 * The ficha of ONE canonical product (its key is the normalized Name of the master, or SALES::brand::name / AMBIGUOUS::... for
 * what is not in the master). null when it has no sales (24 months) nor stock in the brands of the view.
 *
 * @param {{ query: Function }} pool
 * @param {{ itemKey: string, brandKeys: string[] | null, period: string, cutoff: string, calendar: object,
 *   costScope: object }} input
 */
export async function loadProductFicha(pool, input) {
  const itemKey = normalizeItemKey(input.itemKey)
  const windows = productWindows(input.period, input.cutoff, input.calendar)

  if (itemKey === '' || !windows.comparison) {
    return null
  }

  const evaluation = declineEvaluation(windows.window)
  const imports = await loadLatestImports(pool, ['inventory'])
  const inventoryImport = imports.get('inventory') ?? null
  const [tupleRows, inventoryItemRows, masterRows] = await Promise.all([
    readIdentityTuples(pool, { itemKey, brandKeys: input.brandKeys, windows, identitySource: input.identitySource }),
    inventoryImport ? run(pool, inventoryItemQuery(inventoryImport.importId, itemKey, input.brandKeys)) : [],
    run(pool, masterByKeysQuery([itemKey])),
  ])
  const inventoryItem = inventoryItemRows[0]?.item_code ? inventoryItemRows[0] : null

  if (tupleRows.length === 0 && !inventoryItem) {
    return null
  }

  const identity = identityOf(tupleRows)
  const master = masterRows[0] ?? null
  // The brand of the product is the MASTER brand; an article that is not in the master keeps the brand of its sales lines
  // (or of the inventory).
  const lineBrand = tupleRows.map((row) => row.raw_brand).filter(Boolean).sort()[0] ?? null
  const brandLabelRaw = master?.brand ?? lineBrand ?? inventoryItem?.brand ?? null
  // The same key as brand_key() of the database (capitals and no signs, with the alias of Streamax).
  const brandKey = normalizeBrandKey(brandLabelRaw)

  const references = [master?.superseded_by, master?.direct_substitute].filter(Boolean).map(normalizeItemKey)
  const [
    seriesRows, windowRows, customerRows, yearTotalRows, lostRows, branchRows, orderRows, referenceMasters, referenceStock,
    pmRows, actionRows, labels,
  ] = await Promise.all([
    run(pool, productSeriesQuery(identity, input.brandKeys, windows, input.costScope)),
    run(pool, productWindowsQuery(identity, input.brandKeys, windows)),
    run(pool, productCustomersQuery(identity, input.brandKeys, windows, brandKey)),
    run(pool, productYearTotalQuery(identity, input.brandKeys, windows)),
    windows.loss ? run(pool, lostCustomersOfItemQuery(identity, input.brandKeys, windows)) : [],
    inventoryImport ? run(pool, inventoryBranchesQuery(inventoryImport.importId, itemKey)) : [],
    run(pool, purchaseOrderLinesQuery(itemKey)),
    references.length > 0 ? run(pool, masterByKeysQuery(references)) : [],
    inventoryImport && references.length > 0
      ? run(pool, referenceStockQuery(inventoryImport.importId, references))
      : [],
    brandKey ? run(pool, brandPmsQuery([brandKey])) : [],
    run(pool, productOpenActionsQuery(itemKey)),
    brandKey ? loadBrandLabels(pool, [brandKey]) : new Map(),
  ])

  const window = windowRows[0] ?? {}
  const brandLabel = labels.get(brandKey) ?? brandLabelRaw ?? brandKey
  const itemCode = master?.name
    ?? tupleRows.map((row) => row.raw_product_name).filter(Boolean).sort()[0]
    ?? tupleRows.map((row) => row.raw_product_code).filter(Boolean).sort()[0]
    ?? tupleRows.map((row) => row.raw_model).filter(Boolean).sort()[0]
    ?? inventoryItem?.item_code
    ?? itemKey
  const model = master?.model ?? tupleRows.map((row) => row.raw_model).filter(Boolean).sort()[0] ?? null

  // Stock: the commercial existence and the one of the projects apart (by branch, from the snapshots).
  const branches = branchRows.map((row) => ({
    location: row.location,
    projects: isProjectsWarehouse(row.location),
    onHand: toNumber(row.on_hand),
    available: toNumber(row.available),
    committed: toNumber(row.committed),
    inTransit: toNumber(row.in_transit),
    onOrder: toNumber(row.on_order),
  }))
  const sumOf = (rows, key) => rows.reduce((total, row) => total + row[key], 0)
  const commercialBranches = branches.filter((branch) => !branch.projects)
  const projectsBranches = branches.filter((branch) => branch.projects)
  // The article record of the load (inventory_items) when it has it; a load from before the item records only has branches.
  const inventorySource = inventoryItem ?? (branchRows.length > 0
    ? {
      catalog_status: branchRows.map((row) => row.catalog_status).find(Boolean) ?? null,
      last_sale_date: branchRows.map((row) => row.last_sale_date).filter(Boolean).sort().at(-1) ?? null,
      on_order: branchRows.reduce((total, row) => total + toNumber(row.on_order), 0),
    }
    : null)
  const inventory = inventorySource
    ? {
      catalogStatus: inventorySource.catalog_status ?? null,
      onHand: sumOf(commercialBranches, 'onHand'),
      projectsOnHand: sumOf(projectsBranches, 'onHand'),
      pendingReceiptUnits: toNumber(inventorySource.on_order),
      positions: branches.length,
    }
    : null
  const lastSaleDate = toDate(window.last_sale)
    ?? (inventorySource?.last_sale_date && toDate(inventorySource.last_sale_date) <= windows.referenceDate ? toDate(inventorySource.last_sale_date) : null)
  const fact = {
    itemKey,
    itemCode,
    brandLabel,
    brandKey,
    inventory,
    demandUnits: toNumber(window.demand_units),
    lastSaleDate,
  }
  const stock = availabilityByItem([fact], windows.demand, windows.demand?.to ?? windows.referenceDate).get(itemKey) ?? null
  const commercialStatus = PRODUCT_RULES.commercialStatuses.includes(master?.commercial_status) ? master.commercial_status : null
  const state = productState({ commercialStatus, lastSaleDate, period: windows.period })

  const series = buildProductSeries(
    windows.period,
    seriesRows.map((row) => ({
      period: row.period_id,
      revenue: toNumber(row.revenue),
      grossProfit: toNullableNumber(row.gross_profit),
      costHidden: row.cost_hidden === true,
      quantity: toNumber(row.quantity),
      customers: toNumber(row.customers),
    })),
  )

  const customers = customerRows.map((row) => ({
    customerId: row.customer_id,
    customerName: row.master_name ?? row.sales_name ?? row.customer_id,
    revenue: toNumber(row.revenue),
    lastPurchaseDate: toDate(row.last_sale),
    excluded: row.excluded === true,
  }))
  const yearTotal = toNumber(yearTotalRows[0]?.total_revenue)
  const concentration = concentrationOf(customers, yearTotal)
  const lostList = lostRows.map((row) => ({
    customerId: row.customer_id,
    customerName: row.master_name ?? row.sales_name ?? row.customer_id,
    baseRevenue: toNumber(row.base_revenue),
    lastPurchaseDate: toDate(row.last_sale),
  }))
  const lost = {
    count: toNumber(lostRows[0]?.lost_total),
    baseRevenue: toNumber(lostRows[0]?.lost_base_revenue),
    top: lostList,
  }

  const current = {
    revenue: toNumber(window.revenue),
    previousRevenue: toNumber(window.previous_revenue),
  }
  const monthlyDemandRevenue = Math.max(toNumber(window.demand_revenue), 0) / (windows.demand?.months ?? PRODUCT_RULES.demandWindowMonths)
  const signals = buildProductSignals({
    product: { itemKey, itemCode, model },
    period: windows.period,
    brandLabel,
    declineEvaluable: evaluation.evaluable,
    stock,
    inventory,
    monthlyDemandRevenue,
    current,
    concentration,
    lost,
  })

  // "Crear acción" needs ONE PM in the brand (POST /api/actions answers 409 otherwise): the reason is told here.
  const pms = pmRows.map((row) => ({ id: Number(row.id), name: row.name }))
  const assignment = pmAssignment(pms)
  const openActions = new Map(
    actionRows.map((row) => [`${row.origin_rule_code}|${row.brand_key}`, { id: String(row.id), status: row.status }]),
  )
  const masters = new Map(referenceMasters.map((row) => [row.item_key, row]))
  const stocks = new Map(referenceStock.map((row) => [row.item_key, row]))
  const reference = (text) => referenceOf(text, masters.get(normalizeItemKey(text ?? '')), stocks.get(normalizeItemKey(text ?? '')))
  const nextArrival = orderRows
    .filter((row) => row.expected_receipt_date)
    .map((row) => toDate(row.expected_receipt_date))
    .sort()
    .find((date) => date >= (windows.demand?.to ?? windows.referenceDate)) ?? null

  return {
    itemKey,
    windows,
    evaluation,
    header: {
      itemKey,
      itemCode,
      model,
      description: master?.description ?? null,
      brandKey,
      brandLabel,
      commercialStatus,
      commercialStatusLabel: commercialStatus ? COMMERCIAL_STATUS_LABELS[commercialStatus] : null,
      inMaster: Boolean(master),
      state: { code: state, label: PRODUCT_STATE_LABELS[state] },
      catalogStatus: inventory?.catalogStatus ?? null,
      lastSaleDate,
      pm: { label: assignment.label, pms, canCreate: assignment.canCreate, reason: assignment.reason },
      supersededBy: reference(master?.superseded_by),
      directSubstitute: reference(master?.direct_substitute),
    },
    kpis: {
      period: {
        revenue: current.revenue,
        previousRevenue: current.previousRevenue,
        ...shownVariation(current.revenue, current.previousRevenue, evaluation.evaluable),
        quantity: toNumber(window.quantity),
        customers: toNumber(window.customers),
      },
      year: {
        revenue: toNumber(window.year_revenue),
        previousRevenue: toNumber(window.previous_year_revenue),
        ...variationOf(toNumber(window.year_revenue), toNumber(window.previous_year_revenue)),
        customers: toNumber(window.year_customers),
        from: windows.year.current.from,
        to: windows.year.current.to,
      },
      availability: {
        // Missing is "—" (null), never 0: the article may not be in the latest inventory.
        available: inventory ? inventory.onHand : null,
        projectsOnHand: inventory ? inventory.projectsOnHand : null,
        pendingReceiptUnits: inventory ? inventory.pendingReceiptUnits : null,
        coverageDays: stock?.coverageDays ?? null,
        avgMonthlyUnits: stock?.avgMonthlyUnits ?? null,
        kind: stock?.kind ?? null,
        // IC-001A: with stock but nothing available to sell (all committed); it is not out of stock.
        noAvailable: stock?.noAvailable ?? false,
        nextArrival,
      },
      customers: {
        period: toNumber(window.customers),
        year: toNumber(window.year_customers),
        concentration,
      },
    },
    series,
    inventory: inventoryImport
      ? {
        importId: inventoryImport.importId,
        freshness: sourceFreshness({ lastImportedAt: inventoryImport.uploadedAt }),
        branches,
        commercial: {
          onHand: sumOf(commercialBranches, 'onHand'),
          available: sumOf(commercialBranches, 'available'),
          committed: sumOf(commercialBranches, 'committed'),
          inTransit: sumOf(commercialBranches, 'inTransit'),
          onOrder: sumOf(commercialBranches, 'onOrder'),
        },
        projects: {
          onHand: sumOf(projectsBranches, 'onHand'),
          available: sumOf(projectsBranches, 'available'),
          committed: sumOf(projectsBranches, 'committed'),
          inTransit: sumOf(projectsBranches, 'inTransit'),
          onOrder: sumOf(projectsBranches, 'onOrder'),
        },
        purchaseOrders: orderRows.map((row) => ({
          purchaseOrderNumber: row.purchase_order_number,
          supplierName: row.supplier_name ?? null,
          status: row.status,
          shipmentStatus: row.shipment_status ?? null,
          expectedReceiptDate: toDate(row.expected_receipt_date),
          quantity: toNullableNumber(row.quantity),
          overdue: Boolean(row.expected_receipt_date && toDate(row.expected_receipt_date) < (windows.demand?.to ?? windows.referenceDate)),
        })),
      }
      : null,
    customers: {
      top: customers.slice(0, PRODUCT_RULES.topCustomers).map((customer) => ({
        ...customer,
        sharePercent: yearTotal > 0 ? customer.revenue / yearTotal : null,
      })),
      yearRevenue: yearTotal,
      from: windows.year.current.from,
      to: windows.year.current.to,
      concentration,
      lost: {
        count: lost.count,
        baseRevenue: lost.baseRevenue,
        minimum: PRODUCT_RULES.minimumListedAmount,
        rows: lostList,
      },
    },
    signals: signals.map((signal) => ({
      ...signal,
      brandKey,
      existingAction: openActions.get(`${signal.ruleCode}|${brandKey}`) ?? null,
      canCreate: assignment.canCreate,
      createDisabledReason: assignment.reason,
    })),
  }
}
