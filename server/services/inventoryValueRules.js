// IC-001A: rules of the inventory value photo (NetSuite report "TS - Valor del inventario PM Detalle").
// Pure functions and named constants; the browser has no copy: AGING is computed here, in the server.

// A purchase older than this many days before the start of the quarter of the cut date is AGING.
export const AGING_DAYS_BEFORE_QUARTER_START = 150

export const INVENTORY_VALUE_DATASET_TYPE = 'inventoryValue'
export const INVENTORY_VALUE_IMPORT_MODE = 'replace-snapshot'
export const INVENTORY_VALUE_COMMERCIAL_CLASSES = ['A', 'B', 'C', 'D', 'E']
export const MAX_ROWS_PER_CHUNK = 1000

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

export function isIsoDate(value) {
  if (typeof value !== 'string') {
    return false
  }

  const match = ISO_DATE.exec(value)

  if (!match) {
    return false
  }

  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))

  return date.toISOString().slice(0, 10) === value
}

/**
 * AGING threshold for a cut date: start of its quarter minus 150 days.
 * 2026-12-04 -> Q4 starts 2026-10-01 -> 2026-05-04. A last purchase on or before it (or none) is AGING.
 */
export function agingThresholdDate(snapshotDate) {
  if (!isIsoDate(snapshotDate)) {
    throw new TypeError('snapshotDate must be an ISO date (YYYY-MM-DD)')
  }

  const year = Number(snapshotDate.slice(0, 4))
  const month = Number(snapshotDate.slice(5, 7))
  const quarterStartMonth = Math.floor((month - 1) / 3) * 3
  const threshold = new Date(Date.UTC(year, quarterStartMonth, 1))

  threshold.setUTCDate(threshold.getUTCDate() - AGING_DAYS_BEFORE_QUARTER_START)

  return threshold.toISOString().slice(0, 10)
}

/**
 * AGING membership of one photo row: on hand different from 0 (null and 0 excluded) and a last purchase on or before the
 * threshold of the cut date, or no purchase at all. The SQL of summarizeInventoryValueImport applies the same rule.
 */
export function isAgingRow(row, snapshotDate) {
  if (row.onHand === null || row.onHand === undefined || row.onHand === 0) {
    return false
  }

  return row.lastPurchaseDate === null
    || row.lastPurchaseDate === undefined
    || row.lastPurchaseDate <= agingThresholdDate(snapshotDate)
}

/** Pure version of the load summary (rows as the importer normalizes them). Used by the acceptance test. */
export function summarizeInventoryValueRows(rows, snapshotDate) {
  let totalValueMxn = 0
  let agingValueMxn = 0
  let agingRowCount = 0

  for (const row of rows) {
    totalValueMxn += row.totalValueMxn ?? 0

    if (isAgingRow(row, snapshotDate)) {
      agingRowCount += 1
      agingValueMxn += row.totalValueMxn ?? 0
    }
  }

  return {
    snapshotDate,
    agingThreshold: agingThresholdDate(snapshotDate),
    rowCount: rows.length,
    totalValueMxn,
    agingRowCount,
    agingValueMxn,
  }
}
