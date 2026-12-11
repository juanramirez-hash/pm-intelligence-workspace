// MD-002 "Mi día": availability rules (out of stock, low stock, purchase
// order arrivals). Pure functions; the SQL lives in
// myDayAvailabilityService.js. Every threshold and status list is here and is
// returned in the response as `rules`.

import { STOCK_RULE_CLASSES, resolveItemClass } from './inventoryValueRules.js'

import {
  PURCHASE_ORDER_APPROVAL_STATUSES,
  PURCHASE_ORDER_RECEIVABLE_STATUSES,
} from './purchaseOrderStatusRules.js'

const freezeDeep = (value) => {
  for (const child of Object.values(value)) {
    if (child && typeof child === 'object') {
      freezeDeep(child)
    }
  }

  return Object.freeze(value)
}

export const MY_DAY_AVAILABILITY_RULES = freezeDeep({
  // Item status, brand, stock and pending receipt come from the latest
  // completed inventory import (not from the Product Master).
  catalogStatus: 'DE LINEA',
  // IC-001A (decision of Juan): ONE rule of "agotado" for the whole app. Out of stock = EN MANO commercial existence <= 0 (the
  // warehouse of the projects does not count), only DE LINEA articles of class A-D WITH a Product Master record (without one its
  // inactive and blocked flags cannot be confirmed: IC-001A-HOTFIX2), not inactive for purchases and not blocked
  // for purchase requests. "Sin disponible para vender" (on hand > 0 and available <= 0: everything committed) is counted apart
  // and is NOT out of stock. The class is the one of the latest value photo, the Product Master's only as backup.
  stockClasses: [...STOCK_RULE_CLASSES],
  // PR-001A-HOTFIX1 (Juan): the warehouse of the projects is shown apart; the available stock and the coverage of the
  // commercial rules (agotado, por agotarse) do not count it. The importer's alias is PROYECTOS; the NetSuite name is
  // "002 CDMX : PROYECTOS". Compared without capitals, accents, signs nor repeated spaces (projectsWarehouseKeys).
  projectsWarehouse: ['PROYECTOS', '002 CDMX : PROYECTOS'],
  salesWindowMonths: 3,
  lowStockCoverageDays: 30,
  arrivalWindowDays: 14,
  // IC-001A: the statuses come from the ONE rule of the app (purchaseOrderStatusRules.js). Pending Bill and Fully Billed do not count.
  purchaseOrders: {
    receivableStatuses: PURCHASE_ORDER_RECEIVABLE_STATUSES,
    approvalStatuses: PURCHASE_ORDER_APPROVAL_STATUSES,
    lineType: 'product',
  },
  freshness: {
    staleAfterDays: 7,
    timeZone: 'America/Mexico_City',
  },
  summaryLimit: 20,
  notes: {
    itemKey:
      'Código de artículo de NetSuite ("Item" del inventario, "ITEM" de las PO, "Name" de ventas) en mayúsculas, sin espacios al inicio o al final y con espacios colapsados.',
    onHand:
      'Existencia comercial: suma de "En mano" de todas las sucursales de la última carga MENOS el almacén de PROYECTOS (002 CDMX : PROYECTOS), que se muestra aparte. Es la cantidad con la que se juzga agotado y por agotarse.',
    pendingReceiptUnits:
      'Suma de "Cantidad Actual en Orden" (on_order) de todas las sucursales del último inventario; NetSuite ya descuenta lo recibido. No usa la cantidad de las PO ni "Cantidad Actual en Tránsito" (traspasos entre sucursales).',
    salesWindow:
      'Días calendario: de la fecha de corte de ventas hacia atrás 3 meses. Venta diaria = unidades netas / días de la ventana; venta mensual = unidades netas / 3. Venta neta <= 0 cuenta como sin venta.',
    lastSaleDate:
      '"Fecha de ultima venta" del último inventario; vacía si NetSuite no la trae.',
    arrivals:
      'PO por recibir (Pending Receipt, Partially Received o Pending Billing/Partially Received, con cualquier estatus de embarque), solo líneas de producto. Pending Bill y Fully Billed no cuentan. Las PO en Pending Supervisor Approval se cuentan aparte (por aprobar) y no son llegadas. Montos por moneda, sin conversión.',
    arrivalStatus:
      'scheduled: PO pendiente con fecha estimada >= corte; overdue: solo PO con fecha estimada < corte; no-date: PO pendiente sin fecha estimada; no-po-data: en orden > 0 sin PO pendiente cargada; no-po: en orden = 0 (aunque haya PO pendiente, que se cuenta en dataQuality.purchaseOrdersWithoutOnOrder).',
    inventoryCoverage:
      'complete: true cuando el último inventario tiene un registro por artículo (inventory_items), incluidos los artículos sin ninguna cantidad, que NetSuite exporta con celdas vacías. Una carga anterior a MD-002-HOTFIX1 solo tiene posiciones: complete: false, y faltan los artículos sin ninguna cantidad (agotados sin PO); hay que recargar el inventario.',
  },
})

/** A location compared without capitals, accents, signs nor repeated spaces: "002 CDMX : PROYECTOS" -> "002 CDMX PROYECTOS". */
export const normalizeLocation = (value) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()

/** The normalized names of the warehouse of the projects (what the SQL compares the locations with). */
export const projectsWarehouseKeys = (rules = MY_DAY_AVAILABILITY_RULES) =>
  rules.projectsWarehouse.map(normalizeLocation)

/** True when the location of the inventory is the warehouse of the projects (shown apart, not commercial). */
export const isProjectsWarehouse = (location, rules = MY_DAY_AVAILABILITY_RULES) =>
  projectsWarehouseKeys(rules).includes(normalizeLocation(location))

/**
 * IC-001A: the `stockRule` of an article from what the readers found (the photo's class, the master's class and flags).
 * commercialClass null = no class anywhere (the article is left out and counted).
 */
export function resolveStockRule({ photoClass, masterClass, inactiveForPurchases = false, blockPurchaseRequests = false, inMaster = true }) {
  return {
    ...resolveItemClass(photoClass, masterClass),
    // IC-001A-HOTFIX2: an article with no record in the Product Master cannot be confirmed as active and unblocked.
    inMaster: inMaster === true,
    inactiveForPurchases: inactiveForPurchases === true,
    blockPurchaseRequests: blockPurchaseRequests === true,
  }
}

/**
 * IC-001A: is the article judged by the rules of agotado / por agotarse / sin disponible? Only DE LINEA is asked by the caller.
 * item.stockRule = { commercialClass, classSource, inactiveForPurchases, blockPurchaseRequests } as the loader attaches it
 * (null: no class anywhere). undefined = the caller did not evaluate the rule (unit fixtures): eligible, unmarked.
 */
export function stockRuleVerdict(item, rules = MY_DAY_AVAILABILITY_RULES) {
  const rule = item.stockRule

  if (rule === undefined) {
    return { eligible: true, reason: null, commercialClass: null, classSource: null }
  }

  // First: without a master record nothing about its purchase status can be confirmed (NetSuite had them inactive and blocked).
  if (rule && rule.inMaster === false) {
    return { eligible: false, reason: 'outOfMaster' }
  }

  if (!rule || !rule.commercialClass) {
    return { eligible: false, reason: 'withoutClass' }
  }

  const { commercialClass, classSource } = rule

  if (!rules.stockClasses.includes(commercialClass)) {
    return { eligible: false, reason: 'outOfClassRange' }
  }

  if (rule.inactiveForPurchases) {
    return { eligible: false, reason: 'inactiveForPurchases' }
  }

  if (rule.blockPurchaseRequests) {
    return { eligible: false, reason: 'blockedForRequests' }
  }

  return { eligible: true, reason: null, commercialClass, classSource }
}

/**
 * Source of the items of the availability blocks (MD-002-HOTFIX1): the item
 * records when the import has them; otherwise the positions, flagged as
 * incomplete.
 */
export function resolveInventoryCoverage(summary) {
  if (summary.itemRecords > 0) {
    return {
      coverage: {
        complete: true,
        source: 'items',
        articles: summary.itemRecords,
        articlesWithPositions: summary.itemRecordsWithPositions,
        reason: null,
      },
      hasCatalogStatus: summary.itemRecordsWithStatus > 0,
    }
  }

  return {
    coverage: {
      complete: false,
      source: 'positions',
      articles: null,
      articlesWithPositions: summary.positionArticles,
      reason: 'inventory-loaded-before-item-records',
    },
    hasCatalogStatus: summary.positionsHaveStatus,
  }
}

const NO_CURRENCY = 'SIN_MONEDA'
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/

function dayNumber(dateKey) {
  const match = DATE_ONLY.exec(dateKey ?? '')

  return match
    ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / 86_400_000
    : null
}

function dateKeyFromDayNumber(value) {
  return new Date(value * 86_400_000).toISOString().slice(0, 10)
}

export function addDays(dateKey, days) {
  const day = dayNumber(dateKey)

  return day === null ? null : dateKeyFromDayNumber(day + days)
}

/** Calendar days between two YYYY-MM-DD dates (same as DC-001). */
export function calendarDaysBetween(fromDateKey, toDateKey) {
  const from = dayNumber(fromDateKey)
  const to = dayNumber(toDateKey)

  return from === null || to === null ? null : Math.round(to - from)
}

/** YYYY-MM-DD of an instant in a time zone. */
export function localDateKey(value, timeZone) {
  const date = value instanceof Date ? value : new Date(value)

  if (Number.isNaN(date.getTime())) {
    return null
  }

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const part = (type) => parts.find((item) => item.type === type)?.value

  return `${part('year')}-${part('month')}-${part('day')}`
}

/**
 * Sales window: from the cutoff back N calendar months (end of month
 * clamped), both ends included. 2026-11-24 → 2026-08-25..2026-11-24, 92 days.
 */
export function resolveSalesWindow(
  cutoff,
  months = MY_DAY_AVAILABILITY_RULES.salesWindowMonths,
) {
  const match = DATE_ONLY.exec(cutoff ?? '')

  if (!match) {
    return null
  }

  const year = Number(match[1])
  const month = Number(match[2]) - 1 - months
  const day = Number(match[3])
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  const start = new Date(Date.UTC(year, month, Math.min(day, lastDay)))
  const from = addDays(start.toISOString().slice(0, 10), 1)

  return {
    from,
    to: cutoff,
    days: calendarDaysBetween(from, cutoff) + 1,
    months,
  }
}

/**
 * Freshness of one source, like the DC-001 panel: the data cutoff when there
 * is one, otherwise the local date of the last completed import; stale after
 * staleAfterDays calendar days.
 */
export function sourceFreshness(
  { lastImportedAt, dataCutoff = null },
  now = new Date(),
  rules = MY_DAY_AVAILABILITY_RULES,
) {
  const { staleAfterDays, timeZone } = rules.freshness
  const imported = lastImportedAt ? new Date(lastImportedAt) : null
  const importedAt =
    imported && !Number.isNaN(imported.getTime()) ? imported.toISOString() : null
  const cutoff = dataCutoff && DATE_ONLY.test(dataCutoff) ? dataCutoff : null
  const referenceDate =
    cutoff ?? (importedAt ? localDateKey(importedAt, timeZone) : null)
  const today = localDateKey(now, timeZone)
  const daysSince = referenceDate && today
    ? calendarDaysBetween(referenceDate, today)
    : null

  return {
    lastImportedAt: importedAt,
    dataCutoff: cutoff,
    referenceDate,
    daysSince,
    status: daysSince === null
      ? 'no-data'
      : daysSince <= staleAfterDays ? 'up-to-date' : 'stale',
    stale: daysSince === null ? null : daysSince > staleAfterDays,
  }
}

const round = (value, decimals) => {
  const factor = 10 ** decimals

  return Math.round(value * factor) / factor
}

/** Sales metrics of one item over the window; net units <= 0 is no sale. */
export function itemSales(netUnits, window) {
  const units = Number.isFinite(netUnits) ? netUnits : 0
  const hasSales = units > 0 && Boolean(window?.days)

  return {
    netUnits: units,
    hasSales,
    avgMonthlyUnits: hasSales ? round(units / window.months, 2) : 0,
    avgDailyUnits: hasSales ? units / window.days : 0,
  }
}

/**
 * Next arrival of one item from its pending purchase order lines (any date).
 * on_order (NetSuite) decides whether something is still to be received.
 */
export function resolveArrival(pendingReceiptUnits, lines, cutoff) {
  const pending = Array.isArray(lines) ? lines : []

  if (!(pendingReceiptUnits > 0)) {
    return {
      arrivalStatus: 'no-po',
      nextArrival: null,
      purchaseOrderWithoutOnOrder: pending.length > 0,
    }
  }

  if (pending.length === 0) {
    return {
      arrivalStatus: 'no-po-data',
      nextArrival: null,
      purchaseOrderWithoutOnOrder: false,
    }
  }

  const byDate = (left, right) =>
    left.expectedReceiptDate.localeCompare(right.expectedReceiptDate) ||
    String(left.purchaseOrderNumber).localeCompare(String(right.purchaseOrderNumber))
  const dated = pending.filter((line) => line.expectedReceiptDate)
  const upcoming = dated.filter((line) => line.expectedReceiptDate >= cutoff).sort(byDate)
  const overdue = dated.filter((line) => line.expectedReceiptDate < cutoff).sort(byDate)

  let arrivalStatus
  let line

  if (upcoming.length > 0) {
    arrivalStatus = 'scheduled'
    line = upcoming[0]
  } else if (overdue.length > 0) {
    // The most delayed one.
    arrivalStatus = 'overdue'
    line = overdue[0]
  } else {
    arrivalStatus = 'no-date'
    line = [...pending].sort((left, right) =>
      String(left.purchaseOrderNumber).localeCompare(String(right.purchaseOrderNumber)),
    )[0]
  }

  return {
    arrivalStatus,
    nextArrival: {
      date: line.expectedReceiptDate ?? null,
      purchaseOrderNumber: line.purchaseOrderNumber,
      supplierName: line.supplierName ?? null,
      status: line.status ?? null,
      shipmentStatus: line.shipmentStatus ?? null,
      overdue: Boolean(line.expectedReceiptDate && line.expectedReceiptDate < cutoff),
      hasOverduePurchaseOrders: overdue.length > 0,
    },
    purchaseOrderWithoutOnOrder: false,
  }
}

function compareText(left, right) {
  return String(left ?? '').localeCompare(String(right ?? ''))
}

/**
 * Out of stock: average monthly sales desc; without sales, last sale date
 * desc; never sold (no date) last; then the item code.
 */
export function compareOutOfStock(left, right) {
  if (left.avgMonthlyUnits !== right.avgMonthlyUnits) {
    return right.avgMonthlyUnits - left.avgMonthlyUnits
  }

  if (left.lastSaleDate !== right.lastSaleDate) {
    if (!left.lastSaleDate) return 1
    if (!right.lastSaleDate) return -1

    return right.lastSaleDate.localeCompare(left.lastSaleDate)
  }

  return compareText(left.itemCode, right.itemCode)
}

/** Low stock: coverage asc, then daily sales desc, then the item code. */
export function compareLowStock(left, right) {
  return left.coverageDays - right.coverageDays ||
    right.avgDailyUnits - left.avgDailyUnits ||
    compareText(left.itemCode, right.itemCode)
}

/**
 * Classifies the items of the latest inventory.
 *
 * items: [{ itemKey, itemCode, brand, brandKey, catalogStatus, onHand,
 *   pendingReceiptUnits, lastSaleDate }]
 * salesByItem: Map(itemKey → net units in the window)
 * linesByItem: Map(itemKey → pending purchase order lines)
 */
export function buildStockAlerts({
  items,
  salesByItem,
  linesByItem,
  window,
  cutoff,
  rules = MY_DAY_AVAILABILITY_RULES,
}) {
  const outOfStock = []
  const lowStock = []
  const noAvailable = []
  const dataQuality = {
    items: items.length,
    itemsWithoutCatalogStatus: 0,
    itemsWithoutBrand: 0,
    onOrderWithoutPurchaseOrder: 0,
    purchaseOrdersWithoutOnOrder: 0,
    // De Línea articles with no existence that the rule leaves out of "agotado", by cause (what changed against the old rule).
    stockRuleExcludedOutOfStock: { outOfMaster: 0, withoutClass: 0, outOfClassRange: 0, inactiveForPurchases: 0, blockedForRequests: 0 },
    // De Línea articles with no record in the Product Master, by brand: all of them, and the ones that have no existence (they
    // would be "agotados"). They enter no list: their inactive and blocked flags cannot be confirmed.
    outOfMasterByBrand: {},
    // Eligible alerts whose class comes from the Product Master (the photo has none for the article).
    classFromMaster: 0,
  }

  for (const item of items) {
    if (!item.catalogStatus) {
      dataQuality.itemsWithoutCatalogStatus += 1
    }

    if (!item.brandKey) {
      dataQuality.itemsWithoutBrand += 1
    }

    if (item.catalogStatus !== rules.catalogStatus) {
      continue
    }

    const verdict = stockRuleVerdict(item, rules)

    if (!verdict.eligible) {
      if (item.onHand <= 0) {
        dataQuality.stockRuleExcludedOutOfStock[verdict.reason] += 1
      }

      if (verdict.reason === 'outOfMaster') {
        const brandEntry = dataQuality.outOfMasterByBrand[item.brandKey ?? ''] ??= { brandKey: item.brandKey ?? null, items: 0, withoutStock: 0 }

        brandEntry.items += 1
        brandEntry.withoutStock += item.onHand <= 0 ? 1 : 0
      }

      continue
    }

    const sales = itemSales(salesByItem.get(item.itemKey) ?? 0, window)
    let kind = null
    let coverageDays = null
    // On hand > 0 and available <= 0: all committed. Apart from "agotado"; the risk of coverage below is unchanged.
    const isNoAvailable = item.onHand > 0
      && item.availableOnHand !== null
      && item.availableOnHand !== undefined
      && item.availableOnHand <= 0

    if (item.onHand <= 0) {
      kind = 'out-of-stock'
    } else if (sales.hasSales) {
      coverageDays = item.onHand / sales.avgDailyUnits

      if (coverageDays <= rules.lowStockCoverageDays) {
        kind = 'low-stock'
      }
    }

    if (!kind && !isNoAvailable) {
      continue
    }

    if (verdict.classSource === 'maestro') {
      dataQuality.classFromMaster += 1
    }

    const arrival = resolveArrival(
      item.pendingReceiptUnits,
      linesByItem.get(item.itemKey),
      cutoff,
    )

    // The arrival counters keep counting only the out-of-stock and low-stock rows (the "sin disponible" rows do not add to them).
    if (kind && arrival.arrivalStatus === 'no-po-data') {
      dataQuality.onOrderWithoutPurchaseOrder += 1
    }

    if (kind && arrival.purchaseOrderWithoutOnOrder) {
      dataQuality.purchaseOrdersWithoutOnOrder += 1
    }

    const row = {
      itemKey: item.itemKey,
      itemCode: item.itemCode,
      brandKey: item.brandKey,
      brandLabel: item.brand ?? item.brandKey,
      catalogStatus: item.catalogStatus,
      onHand: item.onHand,
      pendingReceiptUnits: item.pendingReceiptUnits,
      // Branch positions of the article; 0 = no quantity in any branch.
      // null when read from positions (MD-002 loads).
      positions: item.positions ?? null,
      netUnits: sales.netUnits,
      avgMonthlyUnits: sales.avgMonthlyUnits,
      lastSaleDate: item.lastSaleDate ?? null,
      arrivalStatus: arrival.arrivalStatus,
      nextArrival: arrival.nextArrival,
      // Existence available to sell (on hand minus committed, without the projects warehouse); null when not read.
      availableOnHand: item.availableOnHand ?? null,
      // The class that made the article eligible (null for an item that did not go through the rule: tests only).
      commercialClass: verdict.commercialClass,
      classSource: verdict.classSource,
    }

    if (isNoAvailable) {
      noAvailable.push(row)
    }

    if (kind === 'out-of-stock') {
      outOfStock.push(row)
    } else if (kind === 'low-stock') {
      lowStock.push({
        ...row,
        avgDailyUnits: round(sales.avgDailyUnits, 4),
        coverageDays: round(coverageDays, 1),
        // Unrounded, for the order.
        exactCoverageDays: coverageDays,
      })
    }
  }

  outOfStock.sort(compareOutOfStock)
  noAvailable.sort((left, right) => left.itemKey.localeCompare(right.itemKey))
  lowStock.sort((left, right) =>
    compareLowStock(
      { ...left, coverageDays: left.exactCoverageDays },
      { ...right, coverageDays: right.exactCoverageDays },
    ),
  )

  return {
    outOfStock,
    lowStock: lowStock.map(({ exactCoverageDays: _exact, ...row }) => row),
    noAvailable,
    dataQuality,
  }
}

export function pageRows(rows, limit, offset = 0) {
  return {
    total: rows.length,
    hasMore: offset + limit < rows.length,
    rows: rows.slice(offset, offset + limit),
  }
}

/** Arrival window: from the cutoff to cutoff + arrivalWindowDays. */
export function resolveArrivalWindow(
  cutoff,
  rules = MY_DAY_AVAILABILITY_RULES,
) {
  const to = addDays(cutoff, rules.arrivalWindowDays)

  return to ? { from: cutoff, to, days: rules.arrivalWindowDays } : null
}

function addAmount(target, line) {
  const currency = line.currency || NO_CURRENCY
  const entry = target[currency] ?? {
    amount: null,
    lines: 0,
    linesWithoutAmount: 0,
    linesHidden: 0,
  }

  entry.lines += 1

  if (!line.costVisible) {
    entry.linesHidden += 1
  } else if (line.amount === null || line.amount === undefined) {
    entry.linesWithoutAmount += 1
  } else {
    entry.amount = (entry.amount ?? 0) + line.amount
  }

  target[currency] = entry
}

/**
 * One row per purchase order with pending product lines expected inside the
 * window or overdue. Lines without an expected date are only counted.
 * Amounts stay by currency and are never converted (PUR-001); a hidden cost
 * is null, never 0 (SEC-003A).
 */
export function buildArrivals({ lines, cutoff, rules = MY_DAY_AVAILABILITY_RULES }) {
  const window = resolveArrivalWindow(cutoff, rules)
  const orders = new Map()
  const amountsByCurrency = {}
  let linesWithoutDate = 0
  let costHidden = false

  for (const line of lines) {
    if (!line.expectedReceiptDate) {
      linesWithoutDate += 1
      continue
    }

    if (line.expectedReceiptDate > window.to) {
      continue
    }

    const key = String(line.purchaseOrderNumber)
    const order = orders.get(key) ?? {
      purchaseOrderNumber: line.purchaseOrderNumber,
      supplierName: line.supplierName ?? null,
      statuses: new Set(),
      shipmentStatuses: new Set(),
      expectedReceiptDate: line.expectedReceiptDate,
      latestExpectedReceiptDate: line.expectedReceiptDate,
      brands: new Map(),
      items: new Set(),
      lines: 0,
      amountsByCurrency: {},
      costHidden: false,
    }

    order.statuses.add(line.status)
    if (line.shipmentStatus) order.shipmentStatuses.add(line.shipmentStatus)
    if (line.expectedReceiptDate < order.expectedReceiptDate) {
      order.expectedReceiptDate = line.expectedReceiptDate
    }
    if (line.expectedReceiptDate > order.latestExpectedReceiptDate) {
      order.latestExpectedReceiptDate = line.expectedReceiptDate
    }
    if (!order.brands.has(line.brandKey)) {
      order.brands.set(line.brandKey, line.brand ?? line.brandKey)
    }
    order.items.add(line.itemKey)
    order.lines += 1
    addAmount(order.amountsByCurrency, line)
    addAmount(amountsByCurrency, line)

    if (!line.costVisible) {
      order.costHidden = true
      costHidden = true
    }

    orders.set(key, order)
  }

  const rows = [...orders.values()]
    .map((order) => ({
      purchaseOrderNumber: order.purchaseOrderNumber,
      supplierName: order.supplierName,
      statuses: [...order.statuses].sort(),
      shipmentStatuses: [...order.shipmentStatuses].sort(),
      expectedReceiptDate: order.expectedReceiptDate,
      latestExpectedReceiptDate: order.latestExpectedReceiptDate,
      overdue: order.expectedReceiptDate < cutoff,
      brands: [...order.brands].map(([brandKey, brandLabel]) => ({ brandKey, brandLabel })),
      items: order.items.size,
      lines: order.lines,
      amountsByCurrency: order.amountsByCurrency,
      costHidden: order.costHidden,
    }))
    .sort((left, right) =>
      left.expectedReceiptDate.localeCompare(right.expectedReceiptDate) ||
      compareText(left.purchaseOrderNumber, right.purchaseOrderNumber),
    )

  return {
    window,
    rows,
    summary: {
      purchaseOrders: rows.length,
      upcoming: rows.filter((row) => !row.overdue).length,
      overdue: rows.filter((row) => row.overdue).length,
      linesWithoutDate,
      amountsByCurrency,
      costHidden,
    },
  }
}

/**
 * IC-001A: the purchase orders waiting for the supervisor ("por aprobar"), counted APART from the arrivals: they are not
 * "por llegar" and never overdue. Counts only (distinct PO and product lines); no dates, no amounts.
 */
export function summarizePendingApproval(lines) {
  const orders = new Set()

  for (const line of lines) {
    orders.add(String(line.purchaseOrderNumber))
  }

  return { purchaseOrders: orders.size, lines: lines.length }
}

// MD-003-HOTFIX1: optional status filter of /api/my-day/arrivals.
export const ARRIVAL_ROW_STATUSES = Object.freeze(['upcoming', 'overdue'])

/**
 * Rows of one status, so each one pages on its own:
 * - upcoming: expected between the cutoff and cutoff + 14 days, soonest first;
 * - overdue: expected before the cutoff, most recent first.
 * Without status, every row in the original order (unchanged response).
 */
export function selectArrivalRows(rows, status = null) {
  if (status === 'upcoming') {
    return rows.filter((row) => !row.overdue)
  }

  if (status === 'overdue') {
    return rows
      .filter((row) => row.overdue)
      .sort((left, right) =>
        right.expectedReceiptDate.localeCompare(left.expectedReceiptDate) ||
        compareText(left.purchaseOrderNumber, right.purchaseOrderNumber),
      )
  }

  return rows
}
