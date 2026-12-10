import type { ValidationResult } from '../../types/commonTypes'
import {
  ALL_INVENTORY_VALUE_FIELDS,
  INVENTORY_VALUE_COLUMN_ALIASES,
  RECOMMENDED_INVENTORY_VALUE_FIELDS,
  REQUIRED_INVENTORY_VALUE_FIELDS,
  type InventoryValueField,
} from './inventoryValueColumnAliases'

export type InventoryValueColumnMap = Partial<Record<InventoryValueField, string>>

export interface InventoryValueValidationResult extends ValidationResult {
  columnMap: InventoryValueColumnMap
  missingRequiredFields: InventoryValueField[]
  missingRecommendedFields: InventoryValueField[]
}

export function normalizeInventoryValueHeader(value: string): string {
  return value
    .replace(/ /g, ' ')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
}

export function validateInventoryValueHeaders(headers: string[]): InventoryValueValidationResult {
  const normalizedHeaders = new Map<string, string>()

  for (const header of headers.map(String)) {
    const normalized = normalizeInventoryValueHeader(header)

    if (normalized && !normalizedHeaders.has(normalized)) {
      normalizedHeaders.set(normalized, header)
    }
  }

  const columnMap: InventoryValueColumnMap = {}

  for (const field of ALL_INVENTORY_VALUE_FIELDS) {
    for (const alias of INVENTORY_VALUE_COLUMN_ALIASES[field]) {
      const match = normalizedHeaders.get(normalizeInventoryValueHeader(alias))

      if (match) {
        columnMap[field] = match
        break
      }
    }
  }

  const missingRequiredFields = REQUIRED_INVENTORY_VALUE_FIELDS.filter((field) => !columnMap[field])
  const missingRecommendedFields = RECOMMENDED_INVENTORY_VALUE_FIELDS.filter((field) => !columnMap[field])

  const errors: ValidationResult['errors'] = missingRequiredFields.map((field) => ({
    message: `Falta la columna obligatoria del valor de inventario: ${field}.`,
  }))

  if (columnMap.catalogStatus) {
    errors.push({
      message:
        'El archivo trae la columna "Estatus": es el Maestro de productos o el inventario por sucursal, no el reporte "TS - Valor del inventario PM Detalle".',
    })
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings: missingRecommendedFields.map(
      (field) => `No se encontró la columna recomendada del valor de inventario: ${field}.`,
    ),
    columnMap,
    missingRequiredFields,
    missingRecommendedFields,
  }
}
