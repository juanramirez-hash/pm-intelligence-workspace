// MD-002 "Mi día": availability reads. Every brand list, status, date and
// import id travels as a query parameter. Items are joined by the NetSuite
// item code normalized the same way in every table (ITEM_KEY_SQL).

import {
  buildCostVisibilityCondition,
} from '../middleware/requireBrandScope.js'

import {
  MY_DAY_AVAILABILITY_RULES,
  projectsWarehouseKeys,
  resolveStockRule,
} from './myDayAvailabilityRules.js'

import {
  normalizedPurchaseOrderStatusSql,
} from './purchaseOrderStatusRules.js'

/** UPPER, BTRIM and collapsed spaces of a NetSuite item code column. */
export function itemKeySql(column) {
  return `UPPER(BTRIM(REGEXP_REPLACE(${column}, '\\s+', ' ', 'g')))`
}

/** A location of the inventory as the SQL compares it with the names of the warehouse of the projects. */
export const locationKeySql = (column) =>
  `UPPER(BTRIM(REGEXP_REPLACE(${column}, '[^[:alnum:]]+', ' ', 'g')))`

/**
 * The existence of the warehouse of the projects by article of one inventory load (PR-001A-HOTFIX1: the commercial
 * existence does not count it). The ONE place of the rule: Mi día, the brand pages, Inteligencia, Pronóstico and Productos
 * read the stock through the loaders of this file. $importParam the import, $namesParam the normalized names of the warehouse.
 * A NULL location is commercial.
 */
export const projectsStockSql = (importParam, namesParam, itemKeysParam = null) => `
  SELECT ${itemKeySql('product_name')} AS item_key,
         SUM(on_hand) FILTER (WHERE COALESCE(${locationKeySql('location')} = ANY(${namesParam}::TEXT[]), FALSE)) AS projects_on_hand,
         SUM(available) FILTER (WHERE COALESCE(${locationKeySql('location')} = ANY(${namesParam}::TEXT[]), FALSE)) AS projects_available
    FROM inventory_snapshots
   WHERE import_id = ${importParam}${itemKeysParam ? `
     AND ${itemKeySql('product_name')} = ANY(${itemKeysParam}::TEXT[])` : ''}
   GROUP BY 1`

export const AVAILABILITY_SOURCES = Object.freeze({
  inventory: 'inventory',
  purchases: 'purchases',
  sales: 'sales',
})

function toNumber(value) {
  if (value === null || value === undefined) {
    return null
  }

  const number = Number(value)

  return Number.isFinite(number) ? number : null
}

function toInstant(value) {
  if (value === null || value === undefined) {
    return null
  }

  const date = value instanceof Date ? value : new Date(value)

  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function toDateKey(value) {
  if (value === null || value === undefined) {
    return null
  }

  return String(value).slice(0, 10)
}

/**
 * Last completed import per dataset (same order as the read services:
 * completed_at DESC NULLS LAST, id DESC). Datasets without imports are
 * missing from the map.
 */
export async function loadLatestImports(
  pool,
  datasetTypes = Object.values(AVAILABILITY_SOURCES),
) {
  const result = await pool.query(
    `SELECT DISTINCT ON (dataset_type)
            dataset_type, id, uploaded_at
       FROM data_imports
      WHERE dataset_type = ANY($1::TEXT[])
        AND status = 'completed'
      ORDER BY dataset_type, completed_at DESC NULLS LAST, id DESC`,
    [datasetTypes],
  )

  return new Map(
    result.rows.map((row) => [
      row.dataset_type,
      { importId: Number(row.id), uploadedAt: toInstant(row.uploaded_at) },
    ]),
  )
}

/**
 * What the inventory import has (MD-002-HOTFIX1): item records
 * (inventory_items, every article of the file) and positions
 * (inventory_snapshots, only articles with some quantity), and whether
 * either carries a catalog status (migration 038).
 */
export async function loadInventoryCoverage(pool, importId) {
  const result = await pool.query(
    `SELECT
       (SELECT COUNT(*) FROM inventory_items
         WHERE import_id = $1)::INTEGER AS item_records,
       (SELECT COUNT(*) FROM inventory_items
         WHERE import_id = $1 AND positions > 0)::INTEGER AS item_records_with_positions,
       (SELECT COUNT(*) FROM inventory_items
         WHERE import_id = $1 AND catalog_status IS NOT NULL)::INTEGER AS item_records_with_status,
       (SELECT COUNT(DISTINCT ${itemKeySql('product_name')}) FROM inventory_snapshots
         WHERE import_id = $1)::INTEGER AS position_articles,
       EXISTS (
         SELECT 1 FROM inventory_snapshots
          WHERE import_id = $1 AND catalog_status IS NOT NULL
       ) AS positions_have_status`,
    [importId],
  )
  const row = result.rows[0] ?? {}

  return {
    itemRecords: Number(row.item_records ?? 0),
    itemRecordsWithPositions: Number(row.item_records_with_positions ?? 0),
    itemRecordsWithStatus: Number(row.item_records_with_status ?? 0),
    positionArticles: Number(row.position_articles ?? 0),
    positionsHaveStatus: row.positions_have_status === true,
  }
}

/**
 * IC-001A: what the rule of "agotado" asks of an article besides its stock: its class (the latest value photo's; the Product
 * Master's only as backup, and it says so), "inactivo para compras" and "bloquear solicitudes de compra" (the master).
 * Classes and flags only, no cost. $1 = the item keys.
 */
export function stockRuleAttributesQuery(itemKeys) {
  return {
    text: `WITH photo AS (
        SELECT id FROM data_imports
         WHERE dataset_type = 'inventoryValue' AND status = 'completed' AND period_end IS NOT NULL
         ORDER BY period_end DESC, id DESC
         LIMIT 1
      )
      SELECT keys.item_key,
             (SELECT v.commercial_class FROM inventory_value_snapshots v
               WHERE v.import_id = (SELECT id FROM photo) AND v.item_key = keys.item_key) AS photo_class,
             master.commercial_status, master.inactive_for_purchases, master.block_purchase_requests,
             (master.item_key IS NOT NULL) AS in_master
        FROM UNNEST($1::TEXT[]) AS keys(item_key)
        LEFT JOIN (
          SELECT ${itemKeySql('name')} AS item_key,
                 MAX(UPPER(BTRIM(commercial_status))) AS commercial_status,
                 BOOL_OR(COALESCE(inactive_for_purchases, FALSE)) AS inactive_for_purchases,
                 BOOL_OR(COALESCE(block_purchase_requests, FALSE)) AS block_purchase_requests
            FROM products
           GROUP BY 1
        ) AS master ON master.item_key = keys.item_key`,
    params: [itemKeys],
  }
}

/** The items with their `stockRule` (only the DE LINEA ones are read; the others are never judged). */
export async function attachStockRule(pool, items) {
  const deLinea = items.filter((item) => item.catalogStatus === MY_DAY_AVAILABILITY_RULES.catalogStatus)

  if (deLinea.length === 0) {
    return items
  }

  const query = stockRuleAttributesQuery(deLinea.map((item) => item.itemKey))
  const attributes = new Map(
    (await pool.query(query.text, query.params)).rows.map((row) => [
      row.item_key,
      resolveStockRule({
        photoClass: row.photo_class,
        masterClass: row.commercial_status,
        inactiveForPurchases: row.inactive_for_purchases === true,
        blockPurchaseRequests: row.block_purchase_requests === true,
        inMaster: row.in_master === true,
      }),
    ]),
  )

  return items.map((item) => (
    item.catalogStatus === MY_DAY_AVAILABILITY_RULES.catalogStatus
      ? { ...item, stockRule: attributes.get(item.itemKey) ?? null }
      : item
  ))
}

/**
 * One row per article of the import from inventory_items (MD-002-HOTFIX1),
 * articles without any quantity included. Same shape and brand filter as
 * loadInventoryItems. No costs: the table has none.
 */
export function inventoryItemRecordsQuery(importId, brandKeys, rules = MY_DAY_AVAILABILITY_RULES) {
  const params = [importId, projectsWarehouseKeys(rules)]
  let brandFilter = ''

  if (brandKeys) {
    params.push(brandKeys)
    brandFilter = `WHERE brand_key(items.brand) = ANY($${params.length}::TEXT[])`
  }

  return {
    text: `SELECT items.item_key, items.item_code, items.brand, items.catalog_status, items.last_sale_date,
                  items.total_on_hand - COALESCE(projects.projects_on_hand, 0) AS on_hand,
                  COALESCE(projects.projects_on_hand, 0) AS projects_on_hand,
                  items.total_available - COALESCE(projects.projects_available, 0) AS available_on_hand,
                  items.total_on_hand, items.on_order, items.positions,
                  brand_key(items.brand) AS brand_key
       FROM (
         SELECT ${itemKeySql('item_code')} AS item_key,
                MIN(item_code) AS item_code,
                MAX(brand) AS brand,
                MAX(UPPER(BTRIM(catalog_status))) AS catalog_status,
                MAX(last_sale_date)::TEXT AS last_sale_date,
                SUM(on_hand) AS total_on_hand,
                SUM(available) AS total_available,
                SUM(on_order) AS on_order,
                SUM(positions) AS positions
           FROM inventory_items
          WHERE import_id = $1
          GROUP BY 1
       ) AS items
       LEFT JOIN (${projectsStockSql('$1', '$2')}) AS projects
         ON projects.item_key = items.item_key
     ${brandFilter}
     ORDER BY items.item_key`,
    params,
  }
}

export async function loadInventoryItemRecords(pool, importId, brandKeys) {
  const query = inventoryItemRecordsQuery(importId, brandKeys)
  const result = await pool.query(query.text, query.params)

  return attachStockRule(pool, result.rows.map((row) => ({
    itemKey: row.item_key,
    itemCode: row.item_code,
    brand: row.brand ?? null,
    brandKey: row.brand_key ?? null,
    catalogStatus: row.catalog_status ?? null,
    lastSaleDate: toDateKey(row.last_sale_date),
    // The COMMERCIAL existence (the warehouse of the projects apart), the one of the projects and the whole.
    onHand: toNumber(row.on_hand) ?? 0,
    // NetSuite "disponible" (on hand minus committed) of the commercial warehouses; null when the load has none.
    availableOnHand: toNumber(row.available_on_hand),
    projectsOnHand: toNumber(row.projects_on_hand) ?? 0,
    totalOnHand: toNumber(row.total_on_hand) ?? 0,
    pendingReceiptUnits: toNumber(row.on_order) ?? 0,
    positions: toNumber(row.positions) ?? 0,
  })))
}

/**
 * One row per item of one inventory import: stock and pending receipt summed
 * over every branch. brandKeys null = every brand ("- Unassigned -"
 * included); otherwise brand_key(brand) inside the list.
 */
export function inventoryItemsQuery(importId, brandKeys, rules = MY_DAY_AVAILABILITY_RULES) {
  const params = [importId, projectsWarehouseKeys(rules)]
  let brandFilter = ''

  if (brandKeys) {
    params.push(brandKeys)
    brandFilter = `WHERE brand_key(items.brand) = ANY($${params.length}::TEXT[])`
  }

  return {
    text: `SELECT items.*, brand_key(items.brand) AS brand_key
       FROM (
         SELECT ${itemKeySql('product_name')} AS item_key,
                MIN(product_name) AS item_code,
                MAX(brand) AS brand,
                MAX(UPPER(BTRIM(catalog_status))) AS catalog_status,
                MAX(last_sale_date)::TEXT AS last_sale_date,
                SUM(on_hand) FILTER (WHERE NOT COALESCE(${locationKeySql('location')} = ANY($2::TEXT[]), FALSE)) AS on_hand,
                SUM(on_hand) FILTER (WHERE COALESCE(${locationKeySql('location')} = ANY($2::TEXT[]), FALSE)) AS projects_on_hand,
                SUM(available) FILTER (WHERE NOT COALESCE(${locationKeySql('location')} = ANY($2::TEXT[]), FALSE)) AS available_on_hand,
                SUM(on_hand) AS total_on_hand,
                SUM(COALESCE(on_order, 0)) AS on_order
           FROM inventory_snapshots
          WHERE import_id = $1
          GROUP BY 1
       ) AS items
     ${brandFilter}
     ORDER BY items.item_key`,
    params,
  }
}

export async function loadInventoryItems(pool, importId, brandKeys) {
  const query = inventoryItemsQuery(importId, brandKeys)
  const result = await pool.query(query.text, query.params)

  return attachStockRule(pool, result.rows.map((row) => ({
    itemKey: row.item_key,
    itemCode: row.item_code,
    brand: row.brand ?? null,
    brandKey: row.brand_key ?? null,
    catalogStatus: row.catalog_status ?? null,
    lastSaleDate: toDateKey(row.last_sale_date),
    // The COMMERCIAL existence (the warehouse of the projects apart), the one of the projects and the whole.
    onHand: toNumber(row.on_hand) ?? 0,
    availableOnHand: toNumber(row.available_on_hand),
    projectsOnHand: toNumber(row.projects_on_hand) ?? 0,
    totalOnHand: toNumber(row.total_on_hand) ?? 0,
    pendingReceiptUnits: toNumber(row.on_order) ?? 0,
  })))
}

/**
 * The model of each item: sales_facts.model of the last 24 months (the column the
 * sales queries use: Vendidos and Por recuperar of the Productos tab) and, for an
 * item without sales, the model of the positions of the inventory import. null
 * when neither has it: the screens then show only the key.
 *
 * It is always read BY BRAND: the sales through idx_sales_facts_brand_key_sale_date
 * (brand_key(brand), sale_date) first and the key of the article after (the key is
 * normalized on the column exactly as itemKeySql does it), so the 24 months of ALL
 * the brands are never scanned. An article with no brand (brand_key NULL) has no
 * model: the screens show only its key (MB-003 3C: the query without the brand
 * filter took 269 ms and was removed).
 */
export function itemModelsQuery(itemKeys, cutoff, importId, brandKeys) {
  return {
    sql: `SELECT item_key, MAX(model) AS model
            FROM (
              SELECT ${itemKeySql('f.product_name')} AS item_key, NULLIF(BTRIM(f.model), '') AS model
                FROM sales_facts f
               WHERE brand_key(f.brand) = ANY($4::TEXT[])
                 AND f.sale_date >= ($2::DATE - INTERVAL '24 months')::DATE
                 AND NULLIF(BTRIM(f.model), '') IS NOT NULL
                 AND ${itemKeySql('f.product_name')} = ANY($1::TEXT[])
              UNION ALL
              SELECT ${itemKeySql('product_name')} AS item_key, NULLIF(BTRIM(model), '') AS model
                FROM inventory_snapshots
               WHERE brand_key(brand) = ANY($4::TEXT[])
                 AND import_id = $3::BIGINT
                 AND ${itemKeySql('product_name')} = ANY($1::TEXT[])
            ) models
           WHERE model IS NOT NULL
           GROUP BY 1`,
    params: [itemKeys, cutoff, importId ?? null, brandKeys],
  }
}

export async function loadItemModels(pool, itemKeys, cutoff, importId, brandKeys) {
  if (itemKeys.length === 0 || !cutoff || !Array.isArray(brandKeys) || brandKeys.length === 0) {
    return new Map()
  }

  const { sql, params } = itemModelsQuery(itemKeys, cutoff, importId, brandKeys)

  return new Map((await pool.query(sql, params)).rows.map((row) => [row.item_key, row.model]))
}

/**
 * The rows of a page with their model (null when the item has none). The models are
 * read for the brands of the rows, in ONE query. A row with no brand (brandKey null)
 * keeps model null: only its key is shown.
 */
export async function attachItemModels(pool, rows, cutoff, importId) {
  const branded = rows.filter((row) => row.brandKey)
  const brandKeys = [...new Set(branded.map((row) => row.brandKey))]
  const models = await loadItemModels(pool, branded.map((row) => row.itemKey), cutoff, importId, brandKeys)

  return rows.map((row) => ({
    ...row,
    model: row.brandKey ? models.get(row.itemKey) ?? null : null,
  }))
}

/** Net units sold per item between two dates (both included). */
export async function loadItemSales(pool, itemKeys, window) {
  if (itemKeys.length === 0 || !window) {
    return new Map()
  }

  const result = await pool.query(
    `SELECT ${itemKeySql('product_name')} AS item_key,
            SUM(quantity) AS units
       FROM sales_facts
      WHERE sale_date BETWEEN $1::DATE AND $2::DATE
        AND ${itemKeySql('product_name')} = ANY($3::TEXT[])
      GROUP BY 1`,
    [window.from, window.to, itemKeys],
  )

  return new Map(
    result.rows.map((row) => [row.item_key, toNumber(row.units) ?? 0]),
  )
}

/**
 * Pending purchase order lines (product lines, pending statuses, any date).
 * The amount follows the cost scope exactly like the purchases service: a
 * line without cost access has amount NULL and costVisible false.
 *
 * filter.itemKeys: only those items (stock alerts).
 * filter.brandKeys: null = every brand; otherwise brand_key(brand) inside.
 */
export async function loadPendingPurchaseOrderLines(
  pool,
  { itemKeys = null, brandKeys = null, approval = false },
  costScope,
  rules = MY_DAY_AVAILABILITY_RULES,
) {
  if (Array.isArray(itemKeys) && itemKeys.length === 0) {
    return []
  }

  // IC-001A: "por recibir" by default; approval: true reads the ones waiting for the supervisor ("por aprobar", apart).
  const params = [
    rules.purchaseOrders.lineType,
    approval ? rules.purchaseOrders.approvalStatuses : rules.purchaseOrders.receivableStatuses,
  ]
  const filters = []

  if (itemKeys) {
    params.push(itemKeys)
    filters.push(`${itemKeySql('item_code')} = ANY($${params.length}::TEXT[])`)
  }

  if (brandKeys) {
    params.push(brandKeys)
    filters.push(`brand_key(brand) = ANY($${params.length}::TEXT[])`)
  }

  const costVisible = buildCostVisibilityCondition(costScope, 'brand', params)

  const result = await pool.query(
    `SELECT ${itemKeySql('item_code')} AS item_key,
            purchase_order_number,
            supplier_name,
            status,
            NULLIF(BTRIM(shipment_status), '') AS shipment_status,
            expected_receipt_date::TEXT AS expected_receipt_date,
            NULLIF(BTRIM(currency), '') AS currency,
            brand,
            brand_key(brand) AS brand_key,
            (${costVisible}) AS cost_visible,
            CASE WHEN ${costVisible} THEN amount_foreign_currency END AS amount
       FROM purchase_orders
      WHERE line_type = $1
        AND ${normalizedPurchaseOrderStatusSql('status')} = ANY($2::TEXT[])
        AND item_code IS NOT NULL
        ${filters.map((filter) => `AND ${filter}`).join('\n        ')}
      ORDER BY expected_receipt_date NULLS LAST, purchase_order_number`,
    params,
  )

  return result.rows.map((row) => ({
    itemKey: row.item_key,
    purchaseOrderNumber: row.purchase_order_number,
    supplierName: row.supplier_name ?? null,
    status: row.status,
    shipmentStatus: row.shipment_status ?? null,
    expectedReceiptDate: toDateKey(row.expected_receipt_date),
    currency: row.currency ?? null,
    brand: row.brand ?? null,
    brandKey: row.brand_key ?? null,
    costVisible: row.cost_visible === true,
    amount: toNumber(row.amount),
  }))
}

export function groupLinesByItem(lines) {
  const byItem = new Map()

  for (const line of lines) {
    const list = byItem.get(line.itemKey) ?? []

    list.push(line)
    byItem.set(line.itemKey, list)
  }

  return byItem
}
