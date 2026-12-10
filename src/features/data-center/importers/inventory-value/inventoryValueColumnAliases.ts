// IC-001A: columns of the NetSuite report "TS - Valor del inventario PM Detalle".
// "Class" is the NetSuite category, NOT the A-E class (that is "CLASIFICACION VALOR"): it is not an alias of anything.
// "Moneda" is the purchase currency, Total Value is always MXN.
export const INVENTORY_VALUE_COLUMN_ALIASES = {
  internalId: ['Internal ID', 'ID interno', 'InternalID'],
  name: ['Name', 'Nombre'],
  brand: ['Marca', 'Brand'],
  model: ['Modelo', 'Model'],
  commercialClass: ['CLASIFICACION VALOR', 'Clasificación valor'],
  onHand: ['On Hand', 'En existencia'],
  totalValueMxn: ['Total Value', 'Valor total'],
  averageCostUsd: ['costo promedio (USD)', 'Costo promedio USD'],
  purchaseCurrency: ['Moneda', 'Currency'],
  lastPurchaseDate: ['Fecha de ultima compra', 'Fecha de última compra'],
  lastSaleDate: ['Fecha de ultima venta', 'Fecha de última venta'],
  // Only present in the Product Master and the by-branch inventory report: marks a file this importer must not take.
  catalogStatus: ['Estatus'],
} as const

export type InventoryValueField = keyof typeof INVENTORY_VALUE_COLUMN_ALIASES

export const REQUIRED_INVENTORY_VALUE_FIELDS: InventoryValueField[] = [
  'internalId',
  'name',
  'onHand',
  'totalValueMxn',
]

export const RECOMMENDED_INVENTORY_VALUE_FIELDS: InventoryValueField[] = [
  'brand',
  'model',
  'commercialClass',
  'lastPurchaseDate',
  'averageCostUsd',
]

export const OPTIONAL_INVENTORY_VALUE_FIELDS: InventoryValueField[] = [
  'purchaseCurrency',
  'lastSaleDate',
]

export const ALL_INVENTORY_VALUE_FIELDS: InventoryValueField[] = [
  ...REQUIRED_INVENTORY_VALUE_FIELDS,
  ...RECOMMENDED_INVENTORY_VALUE_FIELDS,
  ...OPTIONAL_INVENTORY_VALUE_FIELDS,
  'catalogStatus',
]
