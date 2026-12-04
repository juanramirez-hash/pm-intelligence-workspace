// PR-001C: the reads of "Calidad de producto". The reconciliation is NOT copied: it is the cascade of identity that Sales Analytics, Marcas and
// Productos use (salesAnalyticsService.buildProductIdentityCtes: Name -> code -> brand + model against the Product Master). The cascade only
// depends on the normalized Name, code, brand and model, so it runs on the DISTINCT groups of those four (thousands), each with the figures of its
// lines (rows, |revenue|, net revenue, profit, pieces and distinct documents), and the groups come back to be added up in JavaScript.
//
// It does not use the persisted tables of the 047: they are by RAW tuple and day, and this needs the absolute value of each LINE and the distinct
// documents of each group. It is an administration read (a few seconds on the whole history), so the result is kept in memory per (latest sales
// import, latest product import, data_cache_version, cost scope): it changes when an import closes or the manual version is raised.
//
// The cost (SEC-003D): the profit of a group is NULL (never 0) when the user has no cost access to every brand of its lines.

import {
  buildCostVisibilityCondition,
} from '../middleware/requireBrandScope.js'

import {
  buildProductIdentityCtes,
  normalizeSql,
} from './salesAnalyticsService.js'

import {
  buildQualityReport,
  qualityGroupOf,
} from './productQualityRules.js'

import {
  loadLatestImports,
} from './myDayAvailabilityService.js'

const toNumber = (value) => (value === null || value === undefined ? 0 : Number(value))
const toNullableNumber = (value) => (value === null || value === undefined ? null : Number(value))

/** The columns of the figures that travel from the groups of lines to the cascade (as passthrough columns of canonical_sales). */
const FIGURE_COLUMNS = Object.freeze(['q_rows', 'q_value', 'q_net', 'q_gross_profit', 'q_quantity', 'q_documents'])

/**
 * One row per group of the sales with the same normalized Name, code, brand and model: what the cascade decided for it, the candidates of the
 * master it looked at and the figures of its lines. Every line counts (with or without brand): the sales are not scoped, the gate is about the
 * whole dataset (the route is for the roles of the Data Center).
 *
 * @param {{ mode: string, brandKeys?: string[] }} costScope
 */
export function productQualityGroupsQuery(costScope) {
  const values = []
  const costVisible = buildCostVisibilityCondition(costScope, 'f.brand', values)
  const ctes = buildProductIdentityCtes('', {
    salesSourceSql: `SELECT MIN(l.id) AS id,
             MIN(l.sale_date) AS sale_date,
             MIN(l.brand) AS brand,
             NULL::NUMERIC AS revenue,
             NULL::NUMERIC AS gross_profit,
             NULL::TEXT AS customer_id,
             MIN(l.product_name) AS product_name,
             MIN(l.product_code) AS product_code,
             MIN(l.model) AS model,
             NULL::NUMERIC AS quantity,
             NULL::TEXT AS document_number,
             NULL::TEXT AS location,
             NULL::TEXT AS sales_rep,
             COUNT(*) AS q_rows,
             SUM(ABS(COALESCE(l.revenue, 0))) AS q_value,
             SUM(COALESCE(l.revenue, 0)) AS q_net,
             CASE WHEN BOOL_AND(l.cost_visible) THEN SUM(COALESCE(l.gross_profit, 0)) END AS q_gross_profit,
             SUM(COALESCE(l.quantity, 0)) AS q_quantity,
             COUNT(DISTINCT l.document_key) AS q_documents
        FROM (
          SELECT f.id, f.sale_date, f.brand, f.product_name, f.product_code, f.model, f.revenue, f.gross_profit, f.quantity,
                 ${normalizeSql('f.product_name')} AS name_key,
                 ${normalizeSql('f.product_code')} AS code_key,
                 ${normalizeSql('f.brand')} AS brand_key,
                 ${normalizeSql('f.model')} AS model_key,
                 NULLIF(BTRIM(f.document_number), '') AS document_key,
                 ${costVisible} AS cost_visible
            FROM sales_facts f) l
       GROUP BY l.name_key, l.code_key, l.brand_key, l.model_key`,
    passthroughColumns: FIGURE_COLUMNS,
    // The same persisted owners as every read of the identity, for all the brands. The owner of an unlisted name does not matter here: the
    // cause only depends on the master.
    fallbackOwnersCte: `fallback_owners AS (
      SELECT NULL::TEXT AS base_id, NULL::TEXT AS brand_id, NULL::TEXT AS resolved_model_key WHERE FALSE
    )`,
    canonicalColumns: [
      'reconciled.status AS q_status',
      'reconciled.reason AS q_reason',
      'reconciled.product_name_key AS q_name_key',
      'reconciled.product_code_key AS q_code_key',
      'reconciled.reconciliation_brand_key AS q_brand_key',
      'reconciled.model_key AS q_model_key',
    ],
  })

  return {
    text: `${ctes}
    SELECT c.q_status AS status,
           c.q_reason AS reason,
           c.q_name_key AS name_key,
           c.q_code_key AS code_key,
           c.q_brand_key AS brand_key,
           c.q_model_key AS model_key,
           c.q_rows AS rows,
           c.q_value AS value,
           c.q_net AS net_revenue,
           c.q_gross_profit AS gross_profit,
           c.q_quantity AS quantity,
           c.q_documents AS documents,
           cand.names AS candidate_names,
           cand.codes AS candidate_codes,
           cand.master_brand_key,
           cand.master_model_key
      FROM canonical_sales c
      LEFT JOIN LATERAL (
        SELECT ARRAY_AGG(COALESCE(np.name, np.code)) AS names,
               ARRAY_AGG(np.code) AS codes,
               MAX(np.brand_key) AS master_brand_key,
               MAX(np.model_key) AS master_model_key
          FROM normalized_products np
         WHERE (c.q_reason IN ('matched_by_name', 'ambiguous_name') AND np.name_key = c.q_name_key)
            OR (c.q_reason IN ('matched_by_erp_code', 'ambiguous_erp_code') AND np.code_key = c.q_code_key)
            OR (c.q_reason IN ('matched_by_brand_model', 'ambiguous_brand_model') AND np.brand_key = c.q_brand_key AND np.model_key = c.q_model_key)
      ) cand ON TRUE`,
    values,
  }
}

/** The Product Master rows (the products the sales can be reconciled with). */
export const CATALOG_PRODUCTS_QUERY = 'SELECT COUNT(*) AS products FROM products'

const groupOfRow = (row) => qualityGroupOf({
  status: row.status,
  reason: row.reason,
  nameKey: row.name_key,
  codeKey: row.code_key,
  brandKey: row.brand_key,
  modelKey: row.model_key,
  rows: toNumber(row.rows),
  value: toNumber(row.value),
  netRevenue: toNumber(row.net_revenue),
  grossProfit: toNullableNumber(row.gross_profit),
  quantity: toNumber(row.quantity),
  documents: toNumber(row.documents),
  candidateNames: row.candidate_names ?? [],
  candidateCodes: row.candidate_codes ?? [],
  masterBrandKey: row.master_brand_key ?? null,
  masterModelKey: row.master_model_key ?? null,
})

/** The report (everything, not paged) from a pool. */
export async function loadProductQualityReport(pool, costScope) {
  const query = productQualityGroupsQuery(costScope)
  const [groups, catalog] = await Promise.all([
    pool.query(query.text, query.values),
    pool.query(CATALOG_PRODUCTS_QUERY),
  ])

  return buildQualityReport(groups.rows.map(groupOfRow), { catalogProducts: toNumber(catalog.rows[0]?.products) })
}

// -- Cache per import -----------------------------------------------------------------------

const CACHE_SIZE = 4
const cache = new Map()

/** Forget what was kept (for the tests). */
export const clearProductQualityCache = () => cache.clear()

/** The manual version of the data (the one of the ETag of /api/data/*, migration 036): a correction with psql that raises it invalidates the report. */
export const DATA_VERSION_QUERY = 'SELECT version FROM public.data_cache_version WHERE id = 1'

/** The version as text, or null when it cannot be read (then nothing is cached). */
async function readDataVersion(pool) {
  try {
    const result = await pool.query(DATA_VERSION_QUERY)
    const version = result.rows?.[0]?.version

    return version === null || version === undefined ? null : String(version)
  } catch {
    return null
  }
}

/**
 * The report, kept in memory per (latest sales import, latest product import, manual data version, cost scope). A new import or a raise of
 * public.data_cache_version changes the key, so a stale report is never served. If the version cannot be read the report is computed and NOT
 * kept (and none that was kept is served).
 *
 * @returns {Promise<{ report: object, sources: { salesImportId: number | null, productsImportId: number | null }, cached: boolean }>}
 */
export async function loadProductQuality(pool, costScope) {
  const [imports, dataVersion] = await Promise.all([
    loadLatestImports(pool, ['sales', 'products']),
    readDataVersion(pool),
  ])
  const sources = {
    salesImportId: imports.get('sales')?.importId ?? null,
    productsImportId: imports.get('products')?.importId ?? null,
  }

  if (dataVersion === null) {
    return { report: await loadProductQualityReport(pool, costScope), sources, cached: false }
  }

  const key = `${sources.salesImportId}|${sources.productsImportId}|${dataVersion}|${costScope?.mode ?? 'none'}`

  if (cache.has(key)) {
    return { report: cache.get(key), sources, cached: true }
  }

  const report = await loadProductQualityReport(pool, costScope)

  cache.set(key, report)

  while (cache.size > CACHE_SIZE) {
    cache.delete(cache.keys().next().value)
  }

  return { report, sources, cached: false }
}
