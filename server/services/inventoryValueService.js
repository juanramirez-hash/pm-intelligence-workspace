// IC-001A step 4: reads of the inventory value photo (value by class and brand, MOI, AGING, PROYECTOS value, out of stock and
// risk). The rules are in inventoryValueRules.js; the stock alerts reuse the ONE reader of Mi día (stockAlerts.js), only
// narrowed to the articles this module judges (De Línea, class A-D, not inactive for purchases, not blocked for requests).

import { resolveCostScope } from '../middleware/requireBrandScope.js'
import { costVisibleForBrand, costVisibleForPortfolio } from './brandRules.js'
import {
  FRESHNESS_TIME_ZONE,
  INVENTORY_VALUE_DATASET_TYPE,
  INVENTORY_VALUE_RULES,
  STOCK_RULE_CLASSES,
  agingThresholdDate,
  hideCostFields,
  monthsOfInventory,
  MOI_ALERT_ABOVE_MONTHS,
  photoFreshness,
  resolveItemClass,
  resolveMoiMonth,
  summarizeValueByBrand,
} from './inventoryValueRules.js'
import { itemKeySql, AVAILABILITY_SOURCES, loadLatestImports } from './myDayAvailabilityService.js'
import { localDateKey } from './myDayAvailabilityRules.js'
import { classifyStockAlerts, loadStockAlertSources } from './stockAlerts.js'
import { loadDataCutoff } from './myDayService.js'

const toNumber = (value) => {
  if (value === null || value === undefined) {
    return null
  }

  const number = Number(value)

  return Number.isFinite(number) ? number : null
}

/** The last completed photo (the most recent cut date; the latest load of that date). */
export async function loadLatestPhoto(pool) {
  const result = await pool.query(
    `SELECT id, file_name, completed_at, period_end::TEXT AS snapshot_date
       FROM data_imports
      WHERE dataset_type = $1 AND status = 'completed' AND period_end IS NOT NULL
      ORDER BY period_end DESC, id DESC
      LIMIT 1`,
    [INVENTORY_VALUE_DATASET_TYPE],
  )
  const row = result.rows[0]

  return row
    ? { importId: Number(row.id), fileName: row.file_name, completedAt: row.completed_at, snapshotDate: row.snapshot_date }
    : null
}

export async function loadPhotoRows(pool, importId, brandKeys) {
  const result = await pool.query(
    `SELECT item_key, brand_key(brand) AS brand_key, brand, commercial_class, on_hand, total_value_mxn,
            last_purchase_date::TEXT AS last_purchase_date
       FROM inventory_value_snapshots
      WHERE import_id = $1
        AND ($2::TEXT[] IS NULL OR brand_key(brand) = ANY($2::TEXT[]))`,
    [importId, brandKeys],
  )

  return result.rows.map((row) => ({
    itemKey: row.item_key,
    brandKey: row.brand_key ?? null,
    brand: row.brand ?? null,
    commercialClass: row.commercial_class ?? null,
    onHand: toNumber(row.on_hand),
    totalValueMxn: toNumber(row.total_value_mxn),
    lastPurchaseDate: row.last_purchase_date ?? null,
  }))
}

/** Cost of what was invoiced in a month (revenue - gross profit) by brand, from the brand aggregates. */
export async function loadCostOfSalesByBrand(pool, month, brandKeys) {
  if (!month) {
    return new Map()
  }

  const result = await pool.query(
    `SELECT brand_key, SUM(revenue - gross_profit) AS cost_of_sales
       FROM brand_period_metrics
      WHERE period_id = $1
        AND ($2::TEXT[] IS NULL OR brand_key = ANY($2::TEXT[]))
      GROUP BY brand_key`,
    [month, brandKeys],
  )

  return new Map(result.rows.map((row) => [row.brand_key, toNumber(row.cost_of_sales)]))
}

/** Class, "inactivo para compras" and "bloquear solicitudes de compra" of the Product Master by item. */
export async function loadMasterFlags(pool, itemKeys) {
  if (itemKeys.length === 0) {
    return new Map()
  }

  const result = await pool.query(
    `SELECT ${itemKeySql('name')} AS item_key, commercial_status, inactive_for_purchases, block_purchase_requests
       FROM products
      WHERE ${itemKeySql('name')} = ANY($1::TEXT[])`,
    [itemKeys],
  )

  return new Map(result.rows.map((row) => [
    row.item_key,
    {
      commercialStatus: row.commercial_status ?? null,
      inactiveForPurchases: row.inactive_for_purchases === true,
      blockPurchaseRequests: row.block_purchase_requests === true,
    },
  ]))
}

/**
 * Narrow the items of the stock alerts to the ones this module judges, and say what was left out. Pure.
 * photoClassByItem: Map(itemKey -> class of the photo). masterByItem: Map(itemKey -> flags of the master).
 */
export function selectStockRuleItems(items, photoClassByItem, masterByItem, catalogStatus) {
  const selected = []
  const classByItem = new Map()
  const dataQuality = { deLineaItems: 0, withoutClass: 0, classFromMaster: 0, outOfClassRange: 0, inactiveForPurchases: 0, blockedForRequests: 0 }

  for (const item of items) {
    if (item.catalogStatus !== catalogStatus) {
      continue
    }

    dataQuality.deLineaItems += 1

    const master = masterByItem.get(item.itemKey)
    const resolved = resolveItemClass(photoClassByItem.get(item.itemKey), master?.commercialStatus)

    if (!resolved.commercialClass) {
      dataQuality.withoutClass += 1
      continue
    }

    if (resolved.classSource === 'maestro') {
      dataQuality.classFromMaster += 1
    }

    if (!STOCK_RULE_CLASSES.includes(resolved.commercialClass)) {
      dataQuality.outOfClassRange += 1
      continue
    }

    if (master?.inactiveForPurchases) {
      dataQuality.inactiveForPurchases += 1
      continue
    }

    if (master?.blockPurchaseRequests) {
      dataQuality.blockedForRequests += 1
      continue
    }

    classByItem.set(item.itemKey, resolved)
    selected.push(item)
  }

  return { selected, classByItem, dataQuality }
}

const LIST_LIMIT = 200

function stockRow(row, classByItem) {
  return { ...row, ...classByItem.get(row.itemKey) }
}

/**
 * The overview of the latest photo for the brands of a view.
 *
 * @param {{ brandKeys: string[] | null, authUser: object, now?: Date }} input  brandKeys null = every brand
 */
export async function loadInventoryValueOverview(pool, { brandKeys, authUser, now = new Date() }) {
  const costScope = resolveCostScope(authUser)
  const photo = await loadLatestPhoto(pool)

  if (!photo) {
    return { ok: true, reason: 'no-inventory-value-data', rules: INVENTORY_VALUE_RULES, snapshot: null }
  }

  const today = localDateKey(now, FRESHNESS_TIME_ZONE)
  const [rows, salesCutoff, imports] = await Promise.all([
    loadPhotoRows(pool, photo.importId, brandKeys),
    loadDataCutoff(pool),
    loadLatestImports(pool),
  ])
  const moiMonth = resolveMoiMonth(photo.snapshotDate, salesCutoff)
  const inventoryImport = imports.get(AVAILABILITY_SOURCES.inventory)
  const sources = inventoryImport && salesCutoff
    ? await loadStockAlertSources(pool, { brandKeys, dataCutoff: salesCutoff, inventoryImport })
    : null
  const projectsOnHand = sources?.items
    ? new Map(sources.items.map((item) => [item.itemKey, item.projectsOnHand ?? 0]))
    : null
  const [costOfSales] = await Promise.all([loadCostOfSalesByBrand(pool, moiMonth.month, brandKeys)])
  const summary = summarizeValueByBrand(rows, photo.snapshotDate, projectsOnHand)

  const brands = summary.brands.map((entry) => {
    const costOfSalesMxn = moiMonth.month ? costOfSales.get(entry.brandKey) ?? null : null
    const moi = monthsOfInventory(entry.valueMxn, costOfSalesMxn)
    const visible = costVisibleForBrand(costScope, entry.brandKey)
    const complete = {
      ...entry,
      costOfSalesMxn,
      moi,
      moiAlert: moi === null ? null : moi > MOI_ALERT_ABOVE_MONTHS,
      costHidden: !visible,
    }

    return visible ? complete : hideCostFields(complete)
  })

  const brandKeysInView = summary.brands.map((entry) => entry.brandKey).filter(Boolean)
  const portfolioVisible = costVisibleForPortfolio(costScope, brandKeysInView)
  const totalCost = [...costOfSales.entries()]
    .filter(([key]) => brandKeysInView.includes(key))
    .reduce((sum, [, value]) => sum + (value ?? 0), 0)
  const totalMoi = monthsOfInventory(summary.total.valueMxn, moiMonth.month ? totalCost : null)
  const total = {
    ...summary.total,
    costOfSalesMxn: moiMonth.month ? totalCost : null,
    moi: totalMoi,
    moiAlert: totalMoi === null ? null : totalMoi > MOI_ALERT_ABOVE_MONTHS,
    costHidden: !portfolioVisible,
  }

  let stock = null

  if (sources?.items && sources.hasCatalogStatus) {
    const photoClassByItem = new Map(rows.map((row) => [row.itemKey, row.commercialClass]))
    const deLinea = sources.items.filter((item) => item.catalogStatus === INVENTORY_VALUE_RULES.stock.catalogStatus)
    const masterByItem = await loadMasterFlags(pool, deLinea.map((item) => item.itemKey))
    const { selected, classByItem, dataQuality } = selectStockRuleItems(
      sources.items,
      photoClassByItem,
      masterByItem,
      INVENTORY_VALUE_RULES.stock.catalogStatus,
    )
    const alerts = classifyStockAlerts({ ...sources, items: selected }, salesCutoff)
    const countByBrand = (list) => list.reduce((map, row) => map.set(row.brandKey, (map.get(row.brandKey) ?? 0) + 1), new Map())
    const outByBrand = countByBrand(alerts.outOfStock)
    const riskByBrand = countByBrand(alerts.lowStock)

    for (const entry of brands) {
      entry.outOfStockItems = outByBrand.get(entry.brandKey) ?? 0
      entry.atRiskItems = riskByBrand.get(entry.brandKey) ?? 0
    }

    total.outOfStockItems = alerts.outOfStock.length
    total.atRiskItems = alerts.lowStock.length

    stock = {
      salesWindow: sources.window,
      outOfStock: { total: alerts.outOfStock.length, truncated: alerts.outOfStock.length > LIST_LIMIT, rows: alerts.outOfStock.slice(0, LIST_LIMIT).map((row) => stockRow(row, classByItem)) },
      atRisk: { total: alerts.lowStock.length, truncated: alerts.lowStock.length > LIST_LIMIT, rows: alerts.lowStock.slice(0, LIST_LIMIT).map((row) => stockRow(row, classByItem)) },
      dataQuality,
    }
  }

  const brandsWithoutSales = moiMonth.month
    ? brands.filter((entry) => entry.brandKey && !costOfSales.has(entry.brandKey)).map((entry) => entry.brandKey)
    : []

  return {
    ok: true,
    reason: null,
    rules: INVENTORY_VALUE_RULES,
    snapshot: { ...photo, agingThreshold: agingThresholdDate(photo.snapshotDate) },
    freshness: photoFreshness(photo.snapshotDate, today),
    moiMonth: { ...moiMonth, salesCutoff },
    total: portfolioVisible ? total : hideCostFields(total),
    brands,
    stock,
    stockReason: stock ? null : (!inventoryImport ? 'no-inventory-data' : !salesCutoff ? 'no-sales-data' : 'catalog-status-missing'),
    dataQuality: { brandsWithoutSales, projectsValue: projectsOnHand ? 'ok' : 'no-inventory-data' },
  }
}
