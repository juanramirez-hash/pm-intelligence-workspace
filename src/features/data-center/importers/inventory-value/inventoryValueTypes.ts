export type InventoryCommercialClass = 'A' | 'B' | 'C' | 'D' | 'E'

/** One row of the photo, as the server stores it. Total Value is MXN; empty cells are null, never 0. */
export interface NormalizedInventoryValueRow {
  sourceRowNumber: number
  itemKey: string
  internalId: string
  name: string
  brand: string | null
  model: string | null
  commercialClass: InventoryCommercialClass | null
  onHand: number | null
  totalValueMxn: number | null
  averageCostUsd: number | null
  purchaseCurrency: string | null
  lastPurchaseDate: string | null
  lastSaleDate: string | null
}

/** What the browser can say before loading. AGING is computed by the server (single rule), not here. */
export interface InventoryValueDatasetSummary {
  processedRows: number
  ignoredRows: number
  duplicateRows: number
  totalValueMxn: number
  stockWithoutValueRows: number
  valueWithoutStockRows: number
  negativeValueRows: number
  rowsWithoutClass: number
  warnings: string[]
}
