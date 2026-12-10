import type { NormalizationResult } from '../../engine/importPlugin'
import type { SpreadsheetRow } from '../../parsers/spreadsheetParser'
import { parseExcelDate, parseNumber, parseString } from '../../utils/valueParsers'
import type { InventoryCommercialClass, NormalizedInventoryValueRow } from './inventoryValueTypes'
import type { InventoryValueValidationResult } from './inventoryValueValidator'

const COMMERCIAL_CLASSES: readonly string[] = ['A', 'B', 'C', 'D', 'E']

function cell(row: SpreadsheetRow, column: string | undefined): unknown {
  return column ? row[column] : undefined
}

// Empty stays null: a missing number is "—", never 0.
function optionalNumber(value: unknown): number | null {
  return parseString(value) === null ? null : parseNumber(value)
}

// NetSuite dates arrive as Mexico midnight (06:00Z): the UTC day is the calendar day.
function optionalDate(value: unknown): string | null {
  return parseExcelDate(value)?.slice(0, 10) ?? null
}

export function inventoryValueItemKey(name: string): string {
  return name.toLocaleUpperCase('es-MX').replace(/\s+/g, ' ')
}

function optionalClass(value: unknown): InventoryCommercialClass | null {
  const text = parseString(value)?.toUpperCase() ?? null

  return text !== null && COMMERCIAL_CLASSES.includes(text) ? (text as InventoryCommercialClass) : null
}

/**
 * Rows without Marca are the NetSuite "Promoción / DESCUENTO / CONDICIONES COMERCIALES" lines (no stock, no value, no class):
 * they are ignored and counted. sourceRowNumber is the 1-based position of the row in the data area.
 */
export function normalizeInventoryValueRows(
  rows: SpreadsheetRow[],
  validation: InventoryValueValidationResult,
): NormalizationResult<NormalizedInventoryValueRow> {
  const { columnMap } = validation
  const normalized: NormalizedInventoryValueRow[] = []
  let ignoredRows = 0

  rows.forEach((row, index) => {
    const internalId = parseString(cell(row, columnMap.internalId))
    const name = parseString(cell(row, columnMap.name))
    const brand = parseString(cell(row, columnMap.brand))

    if (!internalId || !name || !brand) {
      ignoredRows += 1

      return
    }

    normalized.push({
      sourceRowNumber: index + 1,
      itemKey: inventoryValueItemKey(name),
      internalId,
      name,
      brand,
      model: parseString(cell(row, columnMap.model)),
      commercialClass: optionalClass(cell(row, columnMap.commercialClass)),
      onHand: optionalNumber(cell(row, columnMap.onHand)),
      totalValueMxn: optionalNumber(cell(row, columnMap.totalValueMxn)),
      averageCostUsd: optionalNumber(cell(row, columnMap.averageCostUsd)),
      purchaseCurrency: parseString(cell(row, columnMap.purchaseCurrency)),
      lastPurchaseDate: optionalDate(cell(row, columnMap.lastPurchaseDate)),
      lastSaleDate: optionalDate(cell(row, columnMap.lastSaleDate)),
    })
  })

  return { rows: normalized, ignoredRows }
}
