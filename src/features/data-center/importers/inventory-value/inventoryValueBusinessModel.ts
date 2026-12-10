import type { InventoryValueDatasetSummary, NormalizedInventoryValueRow } from './inventoryValueTypes'

export interface InventoryValueBusinessModel {
  rows: NormalizedInventoryValueRow[]
  summary: InventoryValueDatasetSummary
}

function countDuplicates(values: string[]): number {
  return values.length - new Set(values).size
}

export function buildInventoryValueBusinessModel(
  rows: readonly NormalizedInventoryValueRow[],
  ignoredRows = 0,
): InventoryValueBusinessModel {
  let totalValueMxn = 0
  let stockWithoutValueRows = 0
  let valueWithoutStockRows = 0
  let negativeValueRows = 0
  let rowsWithoutClass = 0

  for (const row of rows) {
    const hasStock = row.onHand !== null && row.onHand !== 0

    totalValueMxn += row.totalValueMxn ?? 0

    if (hasStock && row.totalValueMxn === null) {
      stockWithoutValueRows += 1
    }

    if (!hasStock && row.totalValueMxn !== null && row.totalValueMxn !== 0) {
      valueWithoutStockRows += 1
    }

    if (row.totalValueMxn !== null && row.totalValueMxn < 0) {
      negativeValueRows += 1
    }

    if (row.commercialClass === null) {
      rowsWithoutClass += 1
    }
  }

  const duplicateRows =
    countDuplicates(rows.map((row) => row.internalId)) + countDuplicates(rows.map((row) => row.itemKey))

  const warnings: string[] = []

  if (ignoredRows > 0) {
    warnings.push(`${ignoredRows} filas sin Marca, ID o Name (promociones y descuentos) se ignoran.`)
  }

  if (stockWithoutValueRows > 0) {
    warnings.push(`${stockWithoutValueRows} artículos con existencia y sin Total Value.`)
  }

  if (valueWithoutStockRows > 0) {
    warnings.push(`${valueWithoutStockRows} artículos con Total Value y sin existencia.`)
  }

  if (negativeValueRows > 0) {
    warnings.push(`${negativeValueRows} artículos con Total Value negativo.`)
  }

  return {
    rows: [...rows],
    summary: {
      processedRows: rows.length,
      ignoredRows,
      duplicateRows,
      totalValueMxn,
      stockWithoutValueRows,
      valueWithoutStockRows,
      negativeValueRows,
      rowsWithoutClass,
      warnings,
    },
  }
}
