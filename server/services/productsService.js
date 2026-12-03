// PR-001A: SQL reads of "Productos" (directory and ficha) and the assembly of their answers.
// Every query is a builder returning { text, values } so the tests, the measure and the production simulation use the
// very same SQL. Nothing is written. The rules live in productRules.js (pure functions).
//
// Sources: sales_facts (every figure of the sales, by the item key of Mi día: the NetSuite item code normalized by
// itemKeySql), inventory_items / inventory_snapshots of the latest inventory load (the stock; the snapshots carry the
// branch, so the warehouse of the projects can be told apart), purchase_orders (the pending receipts) and the
// Product Master (products: the A-E status, the description, the substitutes), joined by the normalized Name.
// brandKeys === null means every brand (a team-wide user in the "Todas" view).

import {
  declineEvaluation,
} from './brandRules.js'

import {
  buildCostVisibilityCondition,
} from '../middleware/requireBrandScope.js'

import {
  loadBrandLabels,
} from './myDayService.js'

import {
  MY_DAY_AVAILABILITY_RULES,
  sourceFreshness,
  resolveInventoryCoverage,
} from './myDayAvailabilityRules.js'

import {
  itemKeySql,
  loadInventoryCoverage,
  loadInventoryItemRecords,
  loadInventoryItems,
  loadLatestImports,
} from './myDayAvailabilityService.js'

import {
  brandPmsQuery,
} from './customersService.js'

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
  buildProductSeries,
  buildProductSignals,
  concentrationOf,
  isProjectsWarehouse,
  pmAssignment,
  productState,
  productWindows,
} from './productRules.js'

import {
  normalizeSearchValue,
} from './globalSearchService.js'

import {
  shownVariation,
  variationOf,
} from './customerRules.js'

const toNumber = (value) => (value === null || value === undefined ? 0 : Number(value))
const toNullableNumber = (value) => (value === null || value === undefined ? null : Number(value))
const toDate = (value) => (value === null || value === undefined ? null : String(value).slice(0, 10))

/** The brands of the view in a query: null = every brand. */
const brandsParam = (brandKeys) => (brandKeys === null ? null : brandKeys)

const HAS_NAME = (column) => `NULLIF(BTRIM(${column}), '') IS NOT NULL`
const HAS_CUSTOMER = (column) => `NULLIF(BTRIM(${column}), '') IS NOT NULL`

/** The same normalization as itemKeySql, in the application: capitals, no spaces at the ends, one space between words. */
export function normalizeItemKey(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().toUpperCase()
}

/** The normalized locations of the warehouse of the projects, as they are compared in SQL. */
export const PROJECTS_WAREHOUSE_PARAM = Object.freeze(
  PRODUCT_RULES.projectsWarehouse.map((name) => normalizeSearchValue(name).replace(/[^A-Z0-9]+/g, ' ').trim()),
)

const LOCATION_KEY_SQL = (column) => `UPPER(BTRIM(REGEXP_REPLACE(${column}, '[^[:alnum:]]+', ' ', 'g')))`

const run = async (pool, query) => (await pool.query(query.text, query.values)).rows

// -- Directory ------------------------------------------------------------------------------

/**
 * One row per article with sales in the brands of the view in the dates of the directory: the facts every rule reads.
 * $1 brands (NULL = all), $2-$3 current window, $4-$5 comparable window, $6 first day of the 12-month universe,
 * $7-$8 demand window (3 months to the cutoff), $9-$10 the dates the scan covers. The Product Master is joined by the
 * normalized Name (an article that sold but is not in the master has no status A-E: "—").
 */
export function productFactsQuery(brandKeys, windows) {
  const comparison = windows.comparison
  const demand = windows.demand
  const universeFrom = `${windows.universe.from}-01`
  const scanFrom = [comparison.previousFrom, universeFrom, demand?.from].filter(Boolean).sort()[0]
  const scanTo = [comparison.currentTo, demand?.to].filter(Boolean).sort().at(-1)

  return {
    text: `
      WITH s AS (
        SELECT ${itemKeySql('f.product_name')} AS item_key,
               MIN(f.product_name) AS item_code,
               MAX(NULLIF(BTRIM(f.model), '')) AS model,
               MAX(f.brand) AS brand,
               COALESCE(SUM(f.revenue) FILTER (WHERE f.sale_date BETWEEN $2::DATE AND $3::DATE), 0) AS revenue,
               COUNT(*) FILTER (WHERE f.sale_date BETWEEN $2::DATE AND $3::DATE) AS current_rows,
               COALESCE(SUM(f.quantity) FILTER (WHERE f.sale_date BETWEEN $2::DATE AND $3::DATE), 0) AS quantity,
               COUNT(DISTINCT NULLIF(BTRIM(f.customer_id), '')) FILTER (WHERE f.sale_date BETWEEN $2::DATE AND $3::DATE) AS customers,
               COALESCE(SUM(f.revenue) FILTER (WHERE f.sale_date BETWEEN $4::DATE AND $5::DATE), 0) AS previous_revenue,
               COUNT(*) FILTER (WHERE f.sale_date BETWEEN $4::DATE AND $5::DATE) AS previous_rows,
               MAX(f.sale_date) FILTER (WHERE f.revenue > 0 AND f.sale_date <= $3::DATE)::TEXT AS last_sale,
               COALESCE(SUM(f.quantity) FILTER (WHERE f.sale_date BETWEEN $7::DATE AND $8::DATE), 0) AS demand_units,
               COALESCE(SUM(f.revenue) FILTER (WHERE f.sale_date BETWEEN $7::DATE AND $8::DATE), 0) AS demand_revenue,
               COALESCE(BOOL_OR(f.revenue > 0 AND f.sale_date BETWEEN $6::DATE AND $3::DATE), FALSE) AS in_universe
          FROM sales_facts f
         WHERE ($1::TEXT[] IS NULL OR brand_key(f.brand) = ANY($1::TEXT[]))
           AND f.sale_date BETWEEN $9::DATE AND $10::DATE
           AND ${HAS_NAME('f.product_name')}
         GROUP BY 1),
      m AS (
        SELECT ${itemKeySql('p.name')} AS item_key,
               MAX(NULLIF(BTRIM(p.commercial_status), '')) AS commercial_status,
               MAX(NULLIF(BTRIM(p.description), '')) AS description,
               MAX(NULLIF(BTRIM(p.model), '')) AS master_model
          FROM products p
         GROUP BY 1)
      SELECT s.*, brand_key(s.brand) AS brand_key, m.commercial_status, m.description, m.master_model
        FROM s
        LEFT JOIN m ON m.item_key = s.item_key`,
    values: [
      brandsParam(brandKeys),
      comparison.currentFrom,
      comparison.currentTo,
      comparison.previousFrom,
      comparison.previousTo,
      universeFrom,
      demand?.from ?? comparison.currentFrom,
      demand?.to ?? comparison.currentTo,
      scanFrom,
      scanTo,
    ],
  }
}

const loss = (windows) => ({
  baseFrom: `${windows.loss.baseFrom}-01`,
  baseTo: monthEnd(windows.loss.baseTo),
  inactiveFrom: `${windows.loss.inactiveFrom}-01`,
  inactiveTo: monthEnd(windows.loss.inactiveTo),
})

const NOT_MANUFACTURER = `NOT EXISTS (
  SELECT 1 FROM brand_manufacturer_customers x
   WHERE x.customer_id = f.customer_id AND (x.brand_key IS NULL OR x.brand_key = brand_key(f.brand)))`

/**
 * Per article: the customers that bought it in the base month and did not in the 2 complete months after (the "por
 * recuperar" window of Mi día), with a base sale of at least the minimum amount each, without the manufacturers and
 * the generic accounts (044/045). $1 brands, $2-$3 base, $4-$5 inactive, $6 minimum.
 */
export function lostCustomersByItemQuery(brandKeys, windows) {
  const dates = loss(windows)

  return {
    text: `
      SELECT item_key, COUNT(*) AS customers, SUM(base_revenue) AS base_revenue
        FROM (
          SELECT ${itemKeySql('f.product_name')} AS item_key, f.customer_id,
                 SUM(f.revenue) FILTER (WHERE f.sale_date BETWEEN $2::DATE AND $3::DATE) AS base_revenue
            FROM sales_facts f
           WHERE ($1::TEXT[] IS NULL OR brand_key(f.brand) = ANY($1::TEXT[]))
             AND f.sale_date BETWEEN $2::DATE AND $5::DATE
             AND ${HAS_NAME('f.product_name')}
             AND ${HAS_CUSTOMER('f.customer_id')}
             AND ${NOT_MANUFACTURER}
           GROUP BY 1, 2
          HAVING SUM(f.revenue) FILTER (WHERE f.sale_date BETWEEN $2::DATE AND $3::DATE) >= $6
             AND COUNT(*) FILTER (WHERE f.sale_date BETWEEN $4::DATE AND $5::DATE) = 0) lost
       GROUP BY item_key`,
    values: [
      brandsParam(brandKeys),
      dates.baseFrom,
      dates.baseTo,
      dates.inactiveFrom,
      dates.inactiveTo,
      PRODUCT_RULES.minimumListedAmount,
    ],
  }
}

/**
 * The stock of the latest inventory load by article, BY WAREHOUSE KIND: the commercial existence (every branch but the
 * warehouse of the projects) and the existence of the projects apart. $1 import, $2 brands (NULL = all), $3 the
 * normalized names of the warehouse of the projects, $4 the articles (NULL = all).
 */
export function inventoryStockQuery(importId, brandKeys, itemKeys = null) {
  return {
    text: `
      SELECT ${itemKeySql('product_name')} AS item_key,
             MIN(product_name) AS item_code,
             MAX(brand) AS brand,
             SUM(on_hand) FILTER (WHERE NOT COALESCE(${LOCATION_KEY_SQL('location')} = ANY($3::TEXT[]), FALSE)) AS commercial_on_hand,
             SUM(on_hand) FILTER (WHERE COALESCE(${LOCATION_KEY_SQL('location')} = ANY($3::TEXT[]), FALSE)) AS projects_on_hand,
             SUM(on_hand) AS total_on_hand
        FROM inventory_snapshots
       WHERE import_id = $1
         AND ($2::TEXT[] IS NULL OR brand_key(brand) = ANY($2::TEXT[]))
         AND ($4::TEXT[] IS NULL OR ${itemKeySql('product_name')} = ANY($4::TEXT[]))
       GROUP BY 1`,
    values: [importId, brandsParam(brandKeys), PROJECTS_WAREHOUSE_PARAM, itemKeys],
  }
}

/** The Product Master by normalized Name, for the articles that have no sales row in the dates of the read. */
export function masterByKeysQuery(itemKeys) {
  return {
    text: `
      SELECT ${itemKeySql('p.name')} AS item_key,
             MIN(p.name) AS name,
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

const rowsOf = (result) => result.rows

/**
 * The inventory of the view: the articles of the latest load with the commercial existence and the one of the
 * projects apart. null = no inventory loaded (missing, not 0).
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
  const stockQuery = inventoryStockQuery(inventoryImport.importId, brandKeys)
  const [items, stockRows] = await Promise.all([
    loadItems(pool, inventoryImport.importId, brandKeys),
    pool.query(stockQuery.text, stockQuery.values).then(rowsOf),
  ])
  const stock = new Map(stockRows.map((row) => [row.item_key, row]))

  return {
    importId: inventoryImport.importId,
    coverage,
    hasCatalogStatus,
    freshness: sourceFreshness({ lastImportedAt: inventoryImport.uploadedAt }),
    items: new Map(items.map((item) => {
      const row = stock.get(item.itemKey)

      return [item.itemKey, {
        itemKey: item.itemKey,
        itemCode: item.itemCode,
        brand: item.brand,
        brandKey: item.brandKey,
        catalogStatus: item.catalogStatus,
        lastSaleDate: item.lastSaleDate,
        // The commercial existence: every branch but the warehouse of the projects. An article that is in the
        // load but has no quantity in any branch has 0 (a real 0: NetSuite exports it with empty cells).
        onHand: toNumber(row?.commercial_on_hand),
        projectsOnHand: toNumber(row?.projects_on_hand),
        totalOnHand: toNumber(row?.total_on_hand),
        pendingReceiptUnits: item.pendingReceiptUnits,
        positions: item.positions ?? null,
      }]
    })),
  }
}

const factOf = (row) => ({
  itemKey: row.item_key,
  itemCode: row.item_code,
  model: row.model ?? row.master_model ?? null,
  description: row.description ?? null,
  brandLabel: row.brand ?? null,
  brandKey: row.brand_key ?? null,
  commercialStatus: PRODUCT_RULES.commercialStatuses.includes(row.commercial_status) ? row.commercial_status : null,
  revenue: toNumber(row.revenue),
  previousRevenue: toNumber(row.previous_revenue),
  currentRows: toNumber(row.current_rows),
  previousRows: toNumber(row.previous_rows),
  quantity: toNumber(row.quantity),
  customers: toNumber(row.customers),
  lastSaleDate: toDate(row.last_sale),
  demandUnits: toNumber(row.demand_units),
  demandRevenue: toNumber(row.demand_revenue),
})

/**
 * The facts of the universe of the directory: the articles with a sale in the last 12 months plus every article with
 * existence in the latest inventory (merged by the item key).
 */
export function mergeDirectoryFacts({ salesRows, masterRows = [], inventory, lostRows = [], referenceDate }) {
  const inventoryItems = inventory?.items ?? new Map()
  const lost = new Map(lostRows.map((row) => [row.item_key, toNumber(row.customers)]))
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
        brand: item.brand,
        brand_key: item.brandKey,
        model: master?.model ?? null,
        description: master?.description ?? null,
        commercial_status: master?.commercial_status ?? null,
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
      lostCustomers: lost.get(fact.itemKey) ?? 0,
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

  const factsQuery = productFactsQuery(input.brandKeys, windows)
  const lostQuery = windows.loss ? lostCustomersByItemQuery(input.brandKeys, windows) : null
  const [inventory, salesRows, lostRows] = await Promise.all([
    loadInventoryView(pool, input.brandKeys),
    pool.query(factsQuery.text, factsQuery.values).then(rowsOf),
    lostQuery ? pool.query(lostQuery.text, lostQuery.values).then(rowsOf) : [],
  ])
  const soldKeys = new Set(salesRows.map((row) => row.item_key))
  const missing = [...(inventory?.items.values() ?? [])]
    .filter((item) => item.totalOnHand > 0 && !soldKeys.has(item.itemKey))
    .map((item) => item.itemKey)
  const masterRows = missing.length > 0 ? await run(pool, masterByKeysQuery(missing)) : []
  const facts = mergeDirectoryFacts({ salesRows, masterRows, inventory, lostRows, referenceDate: windows.referenceDate })
  const rows = buildDirectoryRows(facts, { windows, declineEvaluable: evaluation.evaluable })
  const directory = assembleProductDirectory(rows, {
    declineEvaluable: evaluation.evaluable,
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

const ITEM_SCOPE = '($2::TEXT[] IS NULL OR brand_key(f.brand) = ANY($2::TEXT[]))'

/** The article of the ficha as the sales have it, within the brands of the view (24 months of series). */
export function productIdentityQuery(itemKey, brandKeys, windows) {
  return {
    text: `
      SELECT MIN(f.product_name) AS item_code,
             MAX(NULLIF(BTRIM(f.model), '')) AS model,
             MAX(f.brand) AS brand,
             brand_key(MAX(f.brand)) AS brand_key
        FROM sales_facts f
       WHERE ${itemKeySql('f.product_name')} = $1
         AND ${ITEM_SCOPE}
         AND f.sale_date BETWEEN $3::DATE AND $4::DATE`,
    values: [itemKey, brandsParam(brandKeys), `${windows.series.from}-01`, windows.comparison.currentTo],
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
    values: [importId, itemKey, brandsParam(brandKeys)],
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
         AND status = ANY($2::TEXT[])
         AND ${itemKeySql('item_code')} = $3
       ORDER BY expected_receipt_date NULLS LAST, purchase_order_number`,
    values: [rules.purchaseOrders.lineType, rules.purchaseOrders.pendingStatuses, itemKey],
  }
}

/**
 * The 24 months of the article: revenue, profit, pieces and customers. The profit is read with the cost rule of
 * SEC-003D: NULL (never a partial sum, never 0) when the user has no cost access to every brand of the month.
 */
export function productSeriesQuery(itemKey, brandKeys, windows, costScope) {
  const values = [itemKey, brandsParam(brandKeys), `${windows.series.from}-01`, windows.comparison.currentTo]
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
       WHERE ${itemKeySql('f.product_name')} = $1
         AND ${ITEM_SCOPE}
         AND f.sale_date BETWEEN $3::DATE AND $4::DATE
       GROUP BY f.period_id
       ORDER BY f.period_id`,
    values,
  }
}

/**
 * The figures of the article in the windows: the period and the comparable one, the 12 closed months and the 12 before,
 * the 3 months of demand and the last sale. $1 article, $2 brands, $3-$4 current, $5-$6 comparable, $7-$8 year, $9-$10
 * previous year, $11-$12 demand.
 */
export function productWindowsQuery(itemKey, brandKeys, windows) {
  const comparison = windows.comparison
  const year = windows.year
  const demand = windows.demand
  const yearFrom = `${year.current.from}-01`
  const yearTo = monthEnd(year.current.to)
  const previousYearFrom = `${year.previous.from}-01`
  const previousYearTo = monthEnd(year.previous.to)
  const scanFrom = [comparison.previousFrom, previousYearFrom, demand?.from].filter(Boolean).sort()[0]
  const scanTo = [comparison.currentTo, yearTo, demand?.to].filter(Boolean).sort().at(-1)

  return {
    text: `
      SELECT COALESCE(SUM(f.revenue) FILTER (WHERE f.sale_date BETWEEN $3::DATE AND $4::DATE), 0) AS revenue,
             COUNT(*) FILTER (WHERE f.sale_date BETWEEN $3::DATE AND $4::DATE) AS current_rows,
             COALESCE(SUM(f.quantity) FILTER (WHERE f.sale_date BETWEEN $3::DATE AND $4::DATE), 0) AS quantity,
             COUNT(DISTINCT NULLIF(BTRIM(f.customer_id), '')) FILTER (WHERE f.sale_date BETWEEN $3::DATE AND $4::DATE) AS customers,
             COALESCE(SUM(f.revenue) FILTER (WHERE f.sale_date BETWEEN $5::DATE AND $6::DATE), 0) AS previous_revenue,
             COUNT(*) FILTER (WHERE f.sale_date BETWEEN $5::DATE AND $6::DATE) AS previous_rows,
             COALESCE(SUM(f.revenue) FILTER (WHERE f.sale_date BETWEEN $7::DATE AND $8::DATE), 0) AS year_revenue,
             COUNT(DISTINCT NULLIF(BTRIM(f.customer_id), '')) FILTER (WHERE f.sale_date BETWEEN $7::DATE AND $8::DATE) AS year_customers,
             COALESCE(SUM(f.revenue) FILTER (WHERE f.sale_date BETWEEN $9::DATE AND $10::DATE), 0) AS previous_year_revenue,
             COALESCE(SUM(f.quantity) FILTER (WHERE f.sale_date BETWEEN $11::DATE AND $12::DATE), 0) AS demand_units,
             COALESCE(SUM(f.revenue) FILTER (WHERE f.sale_date BETWEEN $11::DATE AND $12::DATE), 0) AS demand_revenue,
             MAX(f.sale_date) FILTER (WHERE f.revenue > 0 AND f.sale_date <= $4::DATE)::TEXT AS last_sale
        FROM sales_facts f
       WHERE ${itemKeySql('f.product_name')} = $1
         AND ${ITEM_SCOPE}
         AND f.sale_date BETWEEN $13::DATE AND $14::DATE`,
    values: [
      itemKey,
      brandsParam(brandKeys),
      comparison.currentFrom,
      comparison.currentTo,
      comparison.previousFrom,
      comparison.previousTo,
      yearFrom,
      yearTo,
      previousYearFrom,
      previousYearTo,
      demand?.from ?? comparison.currentFrom,
      demand?.to ?? comparison.currentTo,
      scanFrom,
      scanTo,
    ],
  }
}

/**
 * The customers of the 12 closed months with their REAL sale of the article, the largest first (the whole 12-month sale,
 * with the sales that have no customer code, is productYearTotalQuery). $1 article, $2 brands, $3-$4 the 12
 * months, $5 the brand of the article (a manufacturer of that brand or a generic account is an excluded account).
 */
export function productCustomersQuery(itemKey, brandKeys, windows, brandKey) {
  return {
    text: `
      WITH per AS (
        SELECT NULLIF(BTRIM(f.customer_id), '') AS customer_id,
               MIN(f.customer_name) AS sales_name,
               SUM(f.revenue) AS revenue,
               MAX(f.sale_date) FILTER (WHERE f.revenue > 0)::TEXT AS last_sale
          FROM sales_facts f
         WHERE ${itemKeySql('f.product_name')} = $1
           AND ${ITEM_SCOPE}
           AND f.sale_date BETWEEN $3::DATE AND $4::DATE
         GROUP BY 1)
      SELECT per.customer_id, per.sales_name, NULLIF(BTRIM(c.name), '') AS master_name, per.revenue, per.last_sale,
             EXISTS (SELECT 1 FROM brand_manufacturer_customers x
                      WHERE x.customer_id = per.customer_id AND (x.brand_key IS NULL OR x.brand_key = $5::TEXT)) AS excluded
        FROM per
        LEFT JOIN customers c ON c.customer_id = per.customer_id
       WHERE per.customer_id IS NOT NULL
       ORDER BY per.revenue DESC, per.customer_id
       LIMIT $6`,
    values: [
      itemKey,
      brandsParam(brandKeys),
      `${windows.year.current.from}-01`,
      monthEnd(windows.year.current.to),
      brandKey ?? '',
      // The Top 10 plus the room to find the first customer that is not an excluded account.
      PRODUCT_RULES.topCustomers * 3,
    ],
  }
}

/** The 12-month sale of the article to EVERY customer (the denominator of the concentration). */
export function productYearTotalQuery(itemKey, brandKeys, windows) {
  return {
    text: `
      SELECT COALESCE(SUM(f.revenue), 0) AS total_revenue
        FROM sales_facts f
       WHERE ${itemKeySql('f.product_name')} = $1
         AND ${ITEM_SCOPE}
         AND f.sale_date BETWEEN $3::DATE AND $4::DATE`,
    values: [itemKey, brandsParam(brandKeys), `${windows.year.current.from}-01`, monthEnd(windows.year.current.to)],
  }
}

/**
 * The customers that bought the article in the base month and did not in the 2 complete months after it, each with a
 * base sale of at least the minimum, without the manufacturers and the generic accounts. `lost_total` = how many.
 */
export function lostCustomersOfItemQuery(itemKey, brandKeys, windows) {
  const dates = loss(windows)

  return {
    text: `
      SELECT f.customer_id,
             MIN(f.customer_name) AS sales_name,
             NULLIF(BTRIM(MAX(c.name)), '') AS master_name,
             SUM(f.revenue) FILTER (WHERE f.sale_date BETWEEN $3::DATE AND $4::DATE) AS base_revenue,
             MAX(f.sale_date) FILTER (WHERE f.revenue > 0)::TEXT AS last_sale,
             COUNT(*) OVER () AS lost_total,
             SUM(SUM(f.revenue) FILTER (WHERE f.sale_date BETWEEN $3::DATE AND $4::DATE)) OVER () AS lost_base_revenue
        FROM sales_facts f
        LEFT JOIN customers c ON c.customer_id = f.customer_id
       WHERE ${itemKeySql('f.product_name')} = $1
         AND ${ITEM_SCOPE}
         AND f.sale_date BETWEEN $3::DATE AND $6::DATE
         AND ${HAS_CUSTOMER('f.customer_id')}
         AND ${NOT_MANUFACTURER}
       GROUP BY f.customer_id
      HAVING SUM(f.revenue) FILTER (WHERE f.sale_date BETWEEN $3::DATE AND $4::DATE) >= $7
         AND COUNT(*) FILTER (WHERE f.sale_date BETWEEN $5::DATE AND $6::DATE) = 0
       ORDER BY base_revenue DESC, f.customer_id
       LIMIT $8`,
    values: [
      itemKey,
      brandsParam(brandKeys),
      dates.baseFrom,
      dates.baseTo,
      dates.inactiveFrom,
      dates.inactiveTo,
      PRODUCT_RULES.minimumListedAmount,
      PRODUCT_RULES.lostCustomersListed,
    ],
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
 * The ficha of ONE article. null when it has no sales (24 months) nor stock in the brands of the view.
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
  const [identityRows, inventoryItemRows, masterRows] = await Promise.all([
    run(pool, productIdentityQuery(itemKey, input.brandKeys, windows)),
    inventoryImport ? run(pool, inventoryItemQuery(inventoryImport.importId, itemKey, input.brandKeys)) : [],
    run(pool, masterByKeysQuery([itemKey])),
  ])
  const identity = identityRows[0]?.item_code ? identityRows[0] : null
  const inventoryItem = inventoryItemRows[0]?.item_code ? inventoryItemRows[0] : null

  if (!identity && !inventoryItem) {
    return null
  }

  const master = masterRows[0] ?? null
  const brandLabelRaw = identity?.brand ?? inventoryItem?.brand ?? null
  const brandKey = identity?.brand_key ?? inventoryItem?.brand_key ?? null

  // An article with no brand only belongs to the team-wide view; one of another brand is outside the scope.
  if (input.brandKeys !== null && (brandKey === null || !input.brandKeys.includes(brandKey))) {
    return null
  }

  const references = [master?.superseded_by, master?.direct_substitute].filter(Boolean).map(normalizeItemKey)
  const [
    seriesRows, windowRows, customerRows, yearTotalRows, lostRows, branchRows, orderRows, referenceMasters, referenceStock,
    pmRows, actionRows, labels,
  ] = await Promise.all([
    run(pool, productSeriesQuery(itemKey, input.brandKeys, windows, input.costScope)),
    run(pool, productWindowsQuery(itemKey, input.brandKeys, windows)),
    run(pool, productCustomersQuery(itemKey, input.brandKeys, windows, brandKey)),
    run(pool, productYearTotalQuery(itemKey, input.brandKeys, windows)),
    windows.loss ? run(pool, lostCustomersOfItemQuery(itemKey, input.brandKeys, windows)) : [],
    inventoryImport ? run(pool, inventoryBranchesQuery(inventoryImport.importId, itemKey)) : [],
    run(pool, purchaseOrderLinesQuery(itemKey)),
    references.length > 0 ? run(pool, masterByKeysQuery(references)) : [],
    inventoryImport && references.length > 0
      ? run(pool, inventoryStockQuery(inventoryImport.importId, null, references))
      : [],
    brandKey ? run(pool, brandPmsQuery([brandKey])) : [],
    run(pool, productOpenActionsQuery(itemKey)),
    brandKey ? loadBrandLabels(pool, [brandKey]) : new Map(),
  ])

  const window = windowRows[0] ?? {}
  const brandLabel = labels.get(brandKey) ?? brandLabelRaw ?? brandKey
  const itemCode = identity?.item_code ?? inventoryItem?.item_code ?? itemKey
  const model = identity?.model ?? master?.model ?? null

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

