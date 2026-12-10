import type { ImportPlugin } from '../../engine/importPlugin'
import type { SpreadsheetRow } from '../../parsers/spreadsheetParser'
import type { ReportDetectionResult } from '../../types/reportDetectionTypes'
import {
  OPTIONAL_INVENTORY_VALUE_FIELDS,
  RECOMMENDED_INVENTORY_VALUE_FIELDS,
  REQUIRED_INVENTORY_VALUE_FIELDS,
} from './inventoryValueColumnAliases'
import { validateInventoryValueHeaders, type InventoryValueValidationResult } from './inventoryValueValidator'
import { normalizeInventoryValueRows } from './inventoryValueNormalizer'
import { buildInventoryValueBusinessModel, type InventoryValueBusinessModel } from './inventoryValueBusinessModel'
import type { InventoryValueDatasetSummary, NormalizedInventoryValueRow } from './inventoryValueTypes'

export const INVENTORY_VALUE_REPORT_TYPE = 'inventory-value' as const

function extractHeaders(rows: SpreadsheetRow[]): string[] {
  const headers = new Set<string>()

  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (key.trim()) {
        headers.add(key)
      }
    }
  }

  return [...headers]
}

function createEmptySummary(ignoredRows: number): InventoryValueDatasetSummary {
  return {
    processedRows: 0,
    ignoredRows,
    duplicateRows: 0,
    totalValueMxn: 0,
    stockWithoutValueRows: 0,
    valueWithoutStockRows: 0,
    negativeValueRows: 0,
    rowsWithoutClass: 0,
    warnings: [],
  }
}

export const inventoryValueImportPlugin: ImportPlugin<
  SpreadsheetRow,
  NormalizedInventoryValueRow,
  InventoryValueBusinessModel,
  InventoryValueDatasetSummary,
  InventoryValueValidationResult
> = {
  reportType: INVENTORY_VALUE_REPORT_TYPE,

  detect(headers): ReportDetectionResult {
    const validation = validateInventoryValueHeaders(headers)
    const matched = (fields: readonly (keyof typeof validation.columnMap)[]) =>
      fields.filter((field) => Boolean(validation.columnMap[field]))
    const required = matched(REQUIRED_INVENTORY_VALUE_FIELDS)
    const recommended = matched(RECOMMENDED_INVENTORY_VALUE_FIELDS)
    const optional = matched(OPTIONAL_INVENTORY_VALUE_FIELDS)

    return {
      reportType: INVENTORY_VALUE_REPORT_TYPE,
      valid: validation.valid,
      confidence: Math.round(
        (required.length / REQUIRED_INVENTORY_VALUE_FIELDS.length) * 65 +
          (recommended.length / RECOMMENDED_INVENTORY_VALUE_FIELDS.length) * 30 +
          (optional.length / OPTIONAL_INVENTORY_VALUE_FIELDS.length) * 5,
      ),
      matchedRequiredFields: required,
      missingRequiredFields: validation.missingRequiredFields,
      matchedRecommendedFields: recommended,
      matchedOptionalFields: optional,
    }
  },

  extractHeaders,
  validate: validateInventoryValueHeaders,
  normalize: normalizeInventoryValueRows,
  buildBusinessModel: buildInventoryValueBusinessModel,
  process: (businessModel) => businessModel.summary,
  createEmptySummary,
}
