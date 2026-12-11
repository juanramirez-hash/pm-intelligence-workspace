// IC-001A step 4: reads of the inventory value photo (value by class and brand, MOI, AGING, PROYECTOS value, out of stock and
// risk). The rules are in inventoryValueRules.js; the stock alerts are the ONE rule of the app (buildStockAlerts, read through
// stockAlerts.js): De Línea, class A-D, not inactive for purchases, not blocked, en mano comercial.

import { resolveCostScope } from '../middleware/requireBrandScope.js'
import { costVisibleForBrand, costVisibleForPortfolio } from './brandRules.js'
import {
  FRESHNESS_TIME_ZONE,
  INVENTORY_VALUE_DATASET_TYPE,
  INVENTORY_VALUE_RULES,
  agingThresholdDate,
  hideCostFields,
  monthsOfInventory,
  MOI_ALERT_ABOVE_MONTHS,
  photoFreshness,
  resolveMoiMonth,
  summarizeValueByBrand,
} from './inventoryValueRules.js'
import { AVAILABILITY_SOURCES, itemKeySql, loadLatestImports } from './myDayAvailabilityService.js'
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

const LIST_LIMIT = 200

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
    // The rule (De Línea A-D, not inactive, not blocked, en mano comercial) is the one of buildStockAlerts, for the whole app.
    const alerts = classifyStockAlerts(sources, salesCutoff)
    const countByBrand = (list) => list.reduce((map, row) => map.set(row.brandKey, (map.get(row.brandKey) ?? 0) + 1), new Map())
    const outByBrand = countByBrand(alerts.outOfStock)
    const riskByBrand = countByBrand(alerts.lowStock)
    const noAvailableByBrand = countByBrand(alerts.noAvailable)
    // IC-001A-HOTFIX2: De Línea articles with no Product Master record are in no list; they are counted apart, by brand.
    const outOfMasterByBrand = alerts.dataQuality.outOfMasterByBrand

    for (const entry of brands) {
      entry.outOfStockItems = outByBrand.get(entry.brandKey) ?? 0
      entry.atRiskItems = riskByBrand.get(entry.brandKey) ?? 0
      entry.noAvailableItems = noAvailableByBrand.get(entry.brandKey) ?? 0
      entry.outOfMasterItems = outOfMasterByBrand[entry.brandKey ?? '']?.items ?? 0
      entry.outOfMasterWithoutStock = outOfMasterByBrand[entry.brandKey ?? '']?.withoutStock ?? 0
    }

    total.outOfStockItems = alerts.outOfStock.length
    total.atRiskItems = alerts.lowStock.length
    total.noAvailableItems = alerts.noAvailable.length
    total.outOfMasterItems = Object.values(outOfMasterByBrand).reduce((sum, entry) => sum + entry.items, 0)
    total.outOfMasterWithoutStock = Object.values(outOfMasterByBrand).reduce((sum, entry) => sum + entry.withoutStock, 0)

    stock = {
      salesWindow: sources.window,
      outOfStock: { total: alerts.outOfStock.length, truncated: alerts.outOfStock.length > LIST_LIMIT, rows: alerts.outOfStock.slice(0, LIST_LIMIT) },
      atRisk: { total: alerts.lowStock.length, truncated: alerts.lowStock.length > LIST_LIMIT, rows: alerts.lowStock.slice(0, LIST_LIMIT) },
      noAvailable: { total: alerts.noAvailable.length, truncated: alerts.noAvailable.length > LIST_LIMIT, rows: alerts.noAvailable.slice(0, LIST_LIMIT) },
      dataQuality: alerts.dataQuality,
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

/**
 * Read-only diagnosis (parity script, --items): the articles the one rule of agotado counts as out of stock, with what is
 * needed to compare them with NetSuite: class and where it came from, status, flags, en mano of the sale locations and of
 * PROYECTOS, whether the article has a row in the latest by-branch inventory, whether it is in the Product Master and in the
 * photo, and the master names that look like its key (a code with a suffix, e.g. CB09BBEL03-20, that does not match).
 * It uses the very reads of the endpoint (loadStockAlertSources + classifyStockAlerts); nothing is copied.
 */
export function outOfStockDetailQuery(itemKeys, photoImportId) {
  return {
    text: `SELECT keys.item_key,
                  EXISTS (SELECT 1 FROM products p WHERE ${itemKeySql('p.name')} = keys.item_key) AS in_master,
                  EXISTS (SELECT 1 FROM inventory_value_snapshots v
                           WHERE v.import_id = $2::BIGINT AND v.item_key = keys.item_key) AS in_photo,
                  ARRAY(SELECT p.name FROM products p
                         WHERE ${itemKeySql('p.name')} <> keys.item_key
                           AND (${itemKeySql('p.name')} LIKE keys.item_key || '%' OR keys.item_key LIKE ${itemKeySql('p.name')} || '%')
                         ORDER BY p.name LIMIT 3) AS similar_master
             FROM UNNEST($1::TEXT[]) AS keys(item_key)`,
    params: [itemKeys, photoImportId],
  }
}

export async function loadOutOfStockDetail(pool, { brandKeys }) {
  const [photo, salesCutoff, imports] = await Promise.all([loadLatestPhoto(pool), loadDataCutoff(pool), loadLatestImports(pool)])
  const inventoryImport = imports.get(AVAILABILITY_SOURCES.inventory)

  if (!inventoryImport || !salesCutoff) {
    return { reason: !inventoryImport ? 'no-inventory-data' : 'no-sales-data', rows: [], dataQuality: null }
  }

  const sources = await loadStockAlertSources(pool, { brandKeys, dataCutoff: salesCutoff, inventoryImport })

  if (!sources.items) {
    return { reason: 'catalog-status-missing', rows: [], dataQuality: null }
  }

  const alerts = classifyStockAlerts(sources, salesCutoff)
  const projectsByItem = new Map(sources.items.map((item) => [item.itemKey, item.projectsOnHand ?? 0]))
  const statusByItem = new Map(sources.items.map((item) => [item.itemKey, item.stockRule]))
  // De Línea articles with no record in the master: in no list of the rule; listed apart to be checked against NetSuite.
  const outOfMasterItems = sources.items.filter(
    (item) => item.catalogStatus === INVENTORY_VALUE_RULES.stock.catalogStatus && item.stockRule && item.stockRule.inMaster === false,
  )
  const query = outOfStockDetailQuery([...alerts.outOfStock.map((row) => row.itemKey), ...outOfMasterItems.map((item) => item.itemKey)], photo?.importId ?? null)
  const extra = new Map((await pool.query(query.text, query.params)).rows.map((row) => [row.item_key, row]))

  return {
    reason: null,
    coverage: sources.coverage,
    dataQuality: alerts.dataQuality,
    outOfMasterRows: outOfMasterItems.map((item) => ({
      itemKey: item.itemKey,
      brandKey: item.brandKey,
      brandLabel: item.brand ?? item.brandKey,
      catalogStatus: item.catalogStatus,
      commercialClass: item.stockRule.commercialClass,
      classSource: item.stockRule.classSource,
      onHand: item.onHand,
      availableOnHand: item.availableOnHand ?? null,
      projectsOnHand: item.projectsOnHand ?? 0,
      positions: item.positions ?? null,
      inBranchInventory: item.positions === undefined || item.positions === null ? true : item.positions > 0,
      inPhoto: extra.get(item.itemKey)?.in_photo === true,
      similarMaster: extra.get(item.itemKey)?.similar_master ?? [],
    })),
    rows: alerts.outOfStock.map((row) => {
      const found = extra.get(row.itemKey)
      const rule = statusByItem.get(row.itemKey)

      return {
        itemKey: row.itemKey,
        brandKey: row.brandKey,
        brandLabel: row.brandLabel,
        commercialClass: row.commercialClass,
        classSource: row.classSource,
        catalogStatus: row.catalogStatus,
        inactiveForPurchases: rule?.inactiveForPurchases ?? null,
        blockPurchaseRequests: rule?.blockPurchaseRequests ?? null,
        onHand: row.onHand,
        projectsOnHand: projectsByItem.get(row.itemKey) ?? 0,
        positions: row.positions,
        // positions 0 = the article is in the file but has no row in any branch (NetSuite exports it with empty cells).
        inBranchInventory: row.positions === null ? true : row.positions > 0,
        inMaster: found?.in_master === true,
        inPhoto: found?.in_photo === true,
        similarMaster: found?.similar_master ?? [],
      }
    }),
  }
}
