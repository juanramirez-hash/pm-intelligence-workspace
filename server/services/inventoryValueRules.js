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

// -- IC-001A step 4: reading rules (pure functions; the SQL lives in inventoryValueService.js) ------------------------------

export const MOI_ALERT_ABOVE_MONTHS = 6
export const FRESHNESS_STALE_AFTER_DAYS = 7
export const FRESHNESS_TIME_ZONE = 'America/Mexico_City'
// The out-of-stock and risk rules only look at the "De Línea" articles of class A-D (E and no class are left out).
export const STOCK_RULE_CATALOG_STATUS = 'DE LINEA'
export const STOCK_RULE_CLASSES = ['A', 'B', 'C', 'D']
export const NO_CLASS = 'none'
// Share of the brand by group of classes. "none" (no class) is always apart.
export const CLASS_GROUPS = { AB: ['A', 'B'], CD: ['C', 'D'], E: ['E'] }

export const INVENTORY_VALUE_RULES = Object.freeze({
  totalValueCurrency: 'MXN',
  aging: Object.freeze({
    daysBeforeQuarterStart: AGING_DAYS_BEFORE_QUARTER_START,
    note: 'Última compra al inicio del trimestre del corte menos 150 días, o sin compra; On Hand distinto de 0; todas las ubicaciones.',
  }),
  moi: Object.freeze({
    alertAboveMonths: MOI_ALERT_ABOVE_MONTHS,
    note: 'MOI = valor del inventario ÷ costo de lo facturado del mes (venta − utilidad). Mes del corte si ya cerró; si sigue abierto, el mes anterior.',
  }),
  classGroups: CLASS_GROUPS,
  freshness: Object.freeze({ staleAfterDays: FRESHNESS_STALE_AFTER_DAYS, timeZone: FRESHNESS_TIME_ZONE }),
  stock: Object.freeze({
    catalogStatus: STOCK_RULE_CATALOG_STATUS,
    classes: STOCK_RULE_CLASSES,
    note: 'Agotados y por agotarse: De Línea clase A-D, con registro en el Product Master y sin inactivos para compras ni bloqueados para solicitudes de compra, con existencia comercial (sin el almacén de PROYECTOS). Un artículo sin registro en el maestro no se juzga (no se puede confirmar inactivo ni bloqueado) y se cuenta aparte como "fuera del maestro". Clase de la foto; si falta, la del maestro (marcada).',
  }),
  projectsValue: 'Piezas en el almacén de PROYECTOS × (Total Value ÷ On Hand del reporte de valor). Sin On Hand no hay valor.',
  costScope: 'El valor y el MOI son costos: sin acceso a los costos de la marca salen null con costHidden.',
})

export function classGroupOf(commercialClass) {
  for (const [group, classes] of Object.entries(CLASS_GROUPS)) {
    if (classes.includes(commercialClass)) {
      return group
    }
  }

  return NO_CLASS
}

/** A-E from a text (master "CLASIFICACION VALOR"), else null. */
export function parseCommercialClass(value) {
  const text = typeof value === 'string' ? value.trim().toUpperCase() : ''

  return INVENTORY_VALUE_COMMERCIAL_CLASSES.includes(text) ? text : null
}

/** The class of an item: the photo's; the master's only when the photo has none, and then it says so. */
export function resolveItemClass(photoClass, masterClass) {
  const photo = parseCommercialClass(photoClass)

  if (photo) {
    return { commercialClass: photo, classSource: 'foto' }
  }

  const master = parseCommercialClass(masterClass)

  return master ? { commercialClass: master, classSource: 'maestro' } : { commercialClass: null, classSource: null }
}

const lastDayOfMonth = (month) => {
  const [year, monthNumber] = month.split('-').map(Number)

  return new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10)
}

const previousMonth = (month) => {
  const [year, monthNumber] = month.split('-').map(Number)

  return new Date(Date.UTC(year, monthNumber - 2, 1)).toISOString().slice(0, 7)
}

/**
 * The month whose invoiced cost divides the inventory value: the month of the cut when its sales are complete (the data
 * cutoff reaches its last day), otherwise the previous one. The response says which one it used and why.
 */
export function resolveMoiMonth(snapshotDate, salesCutoff) {
  const requested = snapshotDate.slice(0, 7)

  if (!isIsoDate(salesCutoff)) {
    return { requested, month: null, reason: 'no-sales-data' }
  }

  if (salesCutoff >= lastDayOfMonth(requested)) {
    return { requested, month: requested, reason: 'closed-month' }
  }

  return { requested, month: previousMonth(requested), reason: 'open-month-uses-previous' }
}

/** MOI in months. No cost of sales (null, 0 or negative) is no MOI: null, never 0. */
export function monthsOfInventory(valueMxn, costOfSalesMxn) {
  if (valueMxn === null || costOfSalesMxn === null || costOfSalesMxn === undefined || !(costOfSalesMxn > 0)) {
    return null
  }

  return valueMxn / costOfSalesMxn
}

const emptyEntry = (brandKey, brandLabel) => ({
  brandKey,
  brandLabel,
  items: 0,
  itemsWithoutValue: 0,
  valueMxn: 0,
  valueByClass: { A: 0, B: 0, C: 0, D: 0, E: 0, [NO_CLASS]: 0 },
  agingItems: 0,
  agingValueMxn: 0,
  projectsValueMxn: 0,
  projectsItemsWithoutValue: 0,
})

/**
 * Value by class, AGING and PROYECTOS value by brand and in total, from the rows of one photo.
 *
 * rows: [{ itemKey, brandKey, brand, commercialClass, onHand, totalValueMxn, lastPurchaseDate }]
 * projectsOnHandByItem: Map(itemKey -> pieces in the PROYECTOS warehouse) or null (no inventory data: PROYECTOS value is null)
 */
export function summarizeValueByBrand(rows, snapshotDate, projectsOnHandByItem = null) {
  const byBrand = new Map()
  const total = emptyEntry(null, null)

  for (const row of rows) {
    const key = row.brandKey ?? ''
    const entry = byBrand.get(key) ?? emptyEntry(row.brandKey ?? null, row.brand ?? row.brandKey ?? null)

    byBrand.set(key, entry)

    for (const target of [entry, total]) {
      const value = row.totalValueMxn ?? 0
      const classKey = INVENTORY_VALUE_COMMERCIAL_CLASSES.includes(row.commercialClass) ? row.commercialClass : NO_CLASS

      target.items += 1
      target.valueMxn += value
      target.valueByClass[classKey] += value

      if (row.totalValueMxn === null || row.totalValueMxn === undefined) {
        target.itemsWithoutValue += 1
      }

      if (isAgingRow(row, snapshotDate)) {
        target.agingItems += 1
        target.agingValueMxn += value
      }

      if (projectsOnHandByItem) {
        const pieces = projectsOnHandByItem.get(row.itemKey) ?? 0

        if (pieces !== 0) {
          if (row.onHand === null || row.onHand === undefined || row.onHand === 0 || row.totalValueMxn === null || row.totalValueMxn === undefined) {
            target.projectsItemsWithoutValue += 1
          } else {
            target.projectsValueMxn += pieces * (row.totalValueMxn / row.onHand)
          }
        }
      }
    }
  }

  const withShares = (entry) => {
    const groups = {}

    for (const [group, classes] of Object.entries(CLASS_GROUPS)) {
      const valueMxn = classes.reduce((sum, name) => sum + entry.valueByClass[name], 0)

      groups[group] = { valueMxn, share: entry.valueMxn > 0 ? valueMxn / entry.valueMxn : null }
    }

    groups[NO_CLASS] = {
      valueMxn: entry.valueByClass[NO_CLASS],
      share: entry.valueMxn > 0 ? entry.valueByClass[NO_CLASS] / entry.valueMxn : null,
    }

    return { ...entry, groups, projectsValueMxn: projectsOnHandByItem ? entry.projectsValueMxn : null }
  }

  return {
    brands: [...byBrand.values()].map(withShares).sort((a, b) => b.valueMxn - a.valueMxn || String(a.brandKey).localeCompare(String(b.brandKey))),
    total: withShares(total),
  }
}

const COST_FIELDS = ['valueMxn', 'valueByClass', 'groups', 'agingValueMxn', 'projectsValueMxn', 'costOfSalesMxn', 'moi', 'moiAlert']

/** The entry as a user without cost access sees it: every cost figure null (never 0) and costHidden true. */
export function hideCostFields(entry) {
  const hidden = { ...entry, costHidden: true }

  for (const field of COST_FIELDS) {
    if (field in hidden) {
      hidden[field] = null
    }
  }

  return hidden
}

/** Freshness of the photo: stale when the cut date is more than 7 calendar days old (in Mexico time). */
export function photoFreshness(snapshotDate, today) {
  const toDay = (value) => Date.UTC(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1, Number(value.slice(8, 10))) / 86_400_000
  const daysSince = Math.round(toDay(today) - toDay(snapshotDate))

  return {
    snapshotDate,
    today,
    daysSince,
    staleAfterDays: FRESHNESS_STALE_AFTER_DAYS,
    stale: daysSince > FRESHNESS_STALE_AFTER_DAYS,
    status: daysSince > FRESHNESS_STALE_AFTER_DAYS ? 'stale' : 'up-to-date',
  }
}
