// PR-001A-HOTFIX3 (migration 047): the persisted identity of the products and its aggregates, and how they are refreshed.
//
// WHAT IS PERSISTED (all of it derived from sales_facts and products; nothing here is business data):
//   - sales_product_identity: one row per DISTINCT (brand, name, code, model) tuple of the sales with what the cascade decided. The cascade
//     is NOT copied: the rows come from salesAnalyticsService.buildProductIdentityCtes, the one implementation (Sales Analytics, Marcas and
//     Productos use it). The owner of an unlisted name depends on the scope, so only its inputs are stored (base_id, brand_id, owner_model_key)
//     and the read resolves it with the persisted candidates of the 035, as the live read does.
//   - product_sales_day: per tuple and day, revenue, pieces, lines and positive lines (no customer).
//   - product_customer_month: per tuple, customer and month, revenue and lines.
//   - sales_product_identity_state: one row, with which imports the tables were built from. The reads trust the tables only when it matches
//     the latest completed imports of sales and of products (resolveIdentitySource in productsService.js); otherwise they run the live cascade.
//
// WHEN IT RUNS (inside the transaction that closes the import, so a reader sees the old tables until the COMMIT and never a half-built one):
//   - sales import  -> refreshProductIdentity: the tuples, the identity and both aggregates are rebuilt (DELETE + INSERT: no lock that blocks
//     readers, unlike TRUNCATE).
//   - product import -> refreshProductIdentityMap: the Product Master changes what the cascade decides, not the tuples nor the aggregates, so
//     only the identity columns are recomputed in place (the identity_id of every tuple stays).
// A failure never fails the import: it runs in a SAVEPOINT, is rolled back and logged, and the state keeps the old import ids, which no longer
// match, so the reads fall back to the live cascade by themselves.

import { buildProductIdentityCtes } from './salesAnalyticsService.js'

/** The tuple of a sales line, with the same COALESCE the reads join the lines back by (LINE_JOIN in productsService.js). */
const TUPLE_COLUMNS = Object.freeze(['raw_brand', 'raw_product_name', 'raw_product_code', 'raw_model'])

/** A line with no brand is not a sale of any brand: it has no identity (the reads filter it out the same way). */
const HAS_BRAND = "NULLIF(BTRIM(f.brand), '') IS NOT NULL"

/** What the cascade decided for each DISTINCT tuple of the sales. Empty owners: the owner of the scope is resolved when reading. */
export function identityCascadeCtes() {
  return buildProductIdentityCtes('', {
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
       WHERE ${HAS_BRAND}
       GROUP BY COALESCE(f.brand, ''), COALESCE(f.product_name, ''), COALESCE(f.product_code, ''), COALESCE(f.model, '')`,
    passthroughColumns: TUPLE_COLUMNS,
    // No owners here: an unlisted name that an owner would take is stored with fixed_product_id NULL and read with the owner of the scope.
    fallbackOwnersCte: `fallback_owners AS (
      SELECT NULL::TEXT AS base_id, NULL::TEXT AS brand_id, NULL::TEXT AS resolved_model_key WHERE FALSE
    )`,
    canonicalColumns: [
      'reconciled.matched_product_id AS matched_product_id',
      'reconciled.status AS reconciliation_status',
      'COALESCE(reconciled.product_name_key, reconciled.product_code_key, reconciled.model_key) AS base_id',
      'COALESCE(reconciled.model_key, reconciled.product_name_key, reconciled.product_code_key) AS owner_model_key',
      '(master.product_id IS NOT NULL) AS base_in_master',
    ],
  })
}

/**
 * The persisted columns of a tuple, from the canonical sales of the cascade. fixed_product_id is NULL ONLY for a name that is not in the
 * Product Master, not matched and not ambiguous (the one an owner of the scope can take); for the rest the canonical product does not
 * depend on the scope.
 */
const IDENTITY_COLUMNS_SQL = `
      SELECT raw_brand AS brand,
             raw_product_name AS product_name,
             raw_product_code AS product_code,
             raw_model AS model,
             brand_key(raw_brand) AS brand_key,
             CASE
               WHEN matched_product_id IS NULL
                AND reconciliation_status <> 'ambiguous'
                AND base_id IS NOT NULL
                AND NOT base_in_master
                 THEN NULL
               ELSE product_id
             END AS fixed_product_id,
             'SALES::' || brand_id || '::' || base_id AS sales_product_id,
             base_id,
             brand_id,
             owner_model_key
        FROM canonical_sales
       WHERE product_id IS NOT NULL`

/** Rebuild the identity rows (new identity_id for every tuple) from the cascade. */
export function identityInsertSql() {
  return `INSERT INTO sales_product_identity
       (identity_id, brand, product_name, product_code, model, brand_key, fixed_product_id, sales_product_id, base_id, brand_id, owner_model_key)
    ${identityCascadeCtes()},
    decided AS (${IDENTITY_COLUMNS_SQL}
    )
    SELECT ROW_NUMBER() OVER (ORDER BY d.brand, d.product_name, d.product_code, d.model)::INTEGER,
           d.brand, d.product_name, d.product_code, d.model, d.brand_key, d.fixed_product_id, d.sales_product_id, d.base_id, d.brand_id,
           d.owner_model_key
      FROM decided d`
}

/** Recompute what the cascade decides for the tuples that already exist (the Product Master changed; the sales did not). */
export function identityUpdateSql() {
  return `${identityCascadeCtes()},
    decided AS (${IDENTITY_COLUMNS_SQL}
    )
    UPDATE sales_product_identity i
       SET brand_key = d.brand_key,
           fixed_product_id = d.fixed_product_id,
           sales_product_id = d.sales_product_id,
           base_id = d.base_id,
           brand_id = d.brand_id,
           owner_model_key = d.owner_model_key
      FROM decided d
     WHERE i.brand = d.brand
       AND i.product_name = d.product_name
       AND i.product_code = d.product_code
       AND i.model = d.model`
}

const LINE_TO_IDENTITY = `JOIN sales_product_identity i
         ON i.brand = COALESCE(f.brand, '')
        AND i.product_name = COALESCE(f.product_name, '')
        AND i.product_code = COALESCE(f.product_code, '')
        AND i.model = COALESCE(f.model, '')`

/** The sales by tuple and day (no customer). */
export const DAY_INSERT_SQL = `INSERT INTO product_sales_day (identity_id, sale_date, revenue, quantity, line_count, positive_count)
    SELECT i.identity_id,
           f.sale_date,
           SUM(f.revenue),
           SUM(f.quantity),
           COUNT(*)::INTEGER,
           (COUNT(*) FILTER (WHERE f.revenue > 0))::INTEGER
      FROM sales_facts f
      ${LINE_TO_IDENTITY}
     WHERE ${HAS_BRAND}
     GROUP BY i.identity_id, f.sale_date`

/** The sales by tuple, customer and month (only lines with a customer: the sales without one are never a customer). */
export const CUSTOMER_MONTH_INSERT_SQL = `INSERT INTO product_customer_month (identity_id, month_start, customer_id, revenue, line_count)
    SELECT i.identity_id,
           DATE_TRUNC('month', f.sale_date)::DATE,
           BTRIM(f.customer_id),
           SUM(f.revenue),
           COUNT(*)::INTEGER
      FROM sales_facts f
      ${LINE_TO_IDENTITY}
     WHERE ${HAS_BRAND}
       AND NULLIF(BTRIM(f.customer_id), '') IS NOT NULL
     GROUP BY i.identity_id, DATE_TRUNC('month', f.sale_date)::DATE, BTRIM(f.customer_id)`

/** The latest completed import of a dataset (the same order as loadLatestImports). */
const LATEST_IMPORT_SQL = (datasetType) => `(SELECT id
          FROM data_imports
         WHERE dataset_type = '${datasetType}' AND status = 'completed'
         ORDER BY completed_at DESC NULLS LAST, id DESC
         LIMIT 1)`

/** Dataset types of the importers (salesChunkImportService, productChunkImportService). */
export const LATEST_SALES_IMPORT_SQL = LATEST_IMPORT_SQL('sales')
export const LATEST_PRODUCTS_IMPORT_SQL = LATEST_IMPORT_SQL('products')

/** The sizes of the four tables (estimated rows and bytes on disk with their indexes): the first fill and measureProducts print them. */
export const TABLE_SIZES_QUERY = `
  SELECT c.relname AS table_name,
         c.reltuples::BIGINT AS estimated_rows,
         pg_total_relation_size(c.oid) AS bytes
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public'
     AND c.relname IN ('sales_product_identity', 'product_sales_day', 'product_customer_month', 'sales_product_identity_state')
   ORDER BY c.relname`

const SAVEPOINT = 'product_identity_refresh'

const elapsed = (start) => Math.round(performance.now() - start)

/**
 * Rebuild everything (the tuples, the identity and the two aggregates) and mark the state with the latest imports. Runs on the client of
 * the transaction of the import (or of the first-fill script). Returns the sizes and the time.
 *
 * @param {{ query: Function }} client
 */
export async function refreshProductIdentity(client) {
  const start = performance.now()
  const steps = {}
  const timed = async (name, sql) => {
    const stepStart = performance.now()
    const result = await client.query(sql)

    steps[name] = { ms: elapsed(stepStart), rows: result?.rowCount ?? 0 }
  }

  // DELETE, not TRUNCATE: TRUNCATE takes an exclusive lock that would stop every reader until the COMMIT.
  await client.query('DELETE FROM product_customer_month')
  await client.query('DELETE FROM product_sales_day')
  await client.query('DELETE FROM sales_product_identity')
  await timed('identity', identityInsertSql())
  await timed('day', DAY_INSERT_SQL)
  await timed('customerMonth', CUSTOMER_MONTH_INSERT_SQL)

  // The tables are new: the planner needs their statistics before the first read (autovacuum would take minutes).
  await client.query('ANALYZE sales_product_identity')
  await client.query('ANALYZE product_sales_day')
  await client.query('ANALYZE product_customer_month')

  const ms = elapsed(start)

  await client.query(
    `UPDATE sales_product_identity_state
        SET sales_import_id = ${LATEST_SALES_IMPORT_SQL},
            products_import_id = ${LATEST_PRODUCTS_IMPORT_SQL},
            identity_rows = $1,
            day_rows = $2,
            customer_month_rows = $3,
            built_at = NOW(),
            build_ms = $4
      WHERE id = 1`,
    [steps.identity.rows, steps.day.rows, steps.customerMonth.rows, ms],
  )

  return { ms, steps, identityRows: steps.identity.rows, dayRows: steps.day.rows, customerMonthRows: steps.customerMonth.rows }
}

/**
 * The Product Master changed: recompute what the cascade decides for the tuples that already exist. It only moves the state to the new
 * products import when the tables were up to date with the sales (a state that was already stale stays stale).
 *
 * @param {{ query: Function }} client
 */
export async function refreshProductIdentityMap(client) {
  const start = performance.now()
  const built = await client.query(
    `SELECT built_at IS NOT NULL AS built,
            sales_import_id IS NOT DISTINCT FROM ${LATEST_SALES_IMPORT_SQL} AS sales_current
       FROM sales_product_identity_state
      WHERE id = 1`,
  )
  const state = built.rows?.[0]

  if (!state?.built || state.sales_current !== true) {
    return { skipped: true, ms: elapsed(start) }
  }

  const updated = await client.query(identityUpdateSql())

  await client.query('ANALYZE sales_product_identity')
  await client.query(
    `UPDATE sales_product_identity_state
        SET products_import_id = ${LATEST_PRODUCTS_IMPORT_SQL},
            identity_rows = (SELECT COUNT(*) FROM sales_product_identity),
            built_at = NOW(),
            build_ms = $1
      WHERE id = 1`,
    [elapsed(start)],
  )

  return { skipped: false, ms: elapsed(start), updatedRows: updated?.rowCount ?? 0 }
}

/**
 * Runs a refresh inside a SAVEPOINT. It never throws: a failure is rolled back to the savepoint (the import keeps its own work), logged,
 * and the state keeps the old import ids, so the reads use the live cascade until the next successful refresh.
 *
 * @param {{ query: Function }} client the client of the open transaction of the import
 * @param {'sales' | 'products'} trigger
 */
export async function refreshProductIdentitySafely(client, trigger, { log = console } = {}) {
  try {
    await client.query(`SAVEPOINT ${SAVEPOINT}`)
  } catch (error) {
    log.error?.('Product identity refresh could not open its savepoint:', error)

    return { ok: false, error }
  }

  try {
    const result = trigger === 'products'
      ? await refreshProductIdentityMap(client)
      : await refreshProductIdentity(client)

    await client.query(`RELEASE SAVEPOINT ${SAVEPOINT}`)

    return { ok: true, ...result }
  } catch (error) {
    try {
      await client.query(`ROLLBACK TO SAVEPOINT ${SAVEPOINT}`)
    } catch (rollbackError) {
      log.error?.('Product identity refresh rollback failed:', rollbackError)

      // The transaction is aborted: let the import fail the way it would for any other statement.
      throw error
    }

    log.error?.(`Product identity refresh (${trigger}) failed; the reads use the live cascade until the next refresh:`, error)

    return { ok: false, error }
  }
}
