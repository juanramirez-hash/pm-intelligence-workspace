// The ONE place that reads what the stock alerts of Mi día classify (agotados, agotados con demanda, por agotarse): the articles of the latest
// inventory load (with the COMMERCIAL existence), the net units of the last 3 months and the pending purchase order lines.
//
// Mi día (GET /api/my-day/stock-alerts), the Productos reads and the comparison script (compareAvailabilityRule.js) all call
// loadStockAlertSources and then buildStockAlerts: they cannot read the articles, the sales window or the existence in different ways
// (PR-001A-HOTFIX3: the screen showed 224 por agotarse while the script said 221; both now take their inputs from here).

import {
  buildStockAlerts,
  resolveInventoryCoverage,
  resolveSalesWindow,
  MY_DAY_AVAILABILITY_RULES,
} from './myDayAvailabilityRules.js'

import {
  groupLinesByItem,
  loadInventoryCoverage,
  loadInventoryItemRecords,
  loadInventoryItems,
  loadItemSales,
  loadPendingPurchaseOrderLines,
} from './myDayAvailabilityService.js'

/**
 * The inputs of the stock alerts for the brands of a view.
 *
 * @param {{ query: Function }} pool
 * @param {{ brandKeys: string[] | null, dataCutoff: string, inventoryImport: { importId: number } }} input
 *   brandKeys null = every brand ("- Unassigned -" included)
 * @returns {Promise<{ coverage: object, hasCatalogStatus: boolean, items?: object[], salesByItem?: Map<string, number>,
 *   linesByItem?: Map<string, object[]>, window?: object }>}
 */
export async function loadStockAlertSources(pool, { brandKeys, dataCutoff, inventoryImport }) {
  // MD-002-HOTFIX1: item records when the import has them (every article, with or without quantities); otherwise the positions,
  // flagged.
  const { coverage, hasCatalogStatus } = resolveInventoryCoverage(
    await loadInventoryCoverage(pool, inventoryImport.importId),
  )

  if (!hasCatalogStatus) {
    return { coverage, hasCatalogStatus }
  }

  const items = await (
    coverage.source === 'items'
      ? loadInventoryItemRecords
      : loadInventoryItems
  )(
    pool,
    inventoryImport.importId,
    brandKeys,
  )
  const window = resolveSalesWindow(dataCutoff)
  const itemKeys = items
    .filter((item) => item.catalogStatus === MY_DAY_AVAILABILITY_RULES.catalogStatus)
    .map((item) => item.itemKey)
  const [salesByItem, lines] = await Promise.all([
    loadItemSales(pool, itemKeys, window),
    // Stock alerts show no amounts: no cost is read.
    loadPendingPurchaseOrderLines(pool, { itemKeys }, { mode: 'none' }),
  ])

  return { coverage, hasCatalogStatus, items, salesByItem, linesByItem: groupLinesByItem(lines), window }
}

/** The alerts as the screen shows them: the sources, classified. */
export function classifyStockAlerts(sources, dataCutoff) {
  return buildStockAlerts({
    items: sources.items,
    salesByItem: sources.salesByItem,
    linesByItem: sources.linesByItem,
    window: sources.window,
    cutoff: dataCutoff,
  })
}
