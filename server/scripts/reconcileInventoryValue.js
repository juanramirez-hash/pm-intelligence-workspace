// IC-001A step 4: read-only parity of the inventory value by brand, to square it against NetSuite. For the latest photo it
// prints by brand: value of class A-E and without class, total, AGING, PROYECTOS value, MOI (and the month it used), the
// units out of stock and at risk. It calls the very function of the endpoint (loadInventoryValueOverview) with full cost
// access: it does not copy the rules. It also prints the sales of the MOI month by currency label, to check they are MXN.
//
// Run it from server/, as the application user (it loads server/.env from its own location, forces every connection to be read
// only and checks it with SHOW before it reads; it changes nothing):
//
//   node scripts/reconcileInventoryValue.js                          # every brand
//   node scripts/reconcileInventoryValue.js --brands=AJAX,SONOFF     # some brands
//   node scripts/reconcileInventoryValue.js --items=BELDEN,UNV       # the list of AGOTADOS of those brands, article by article
//   node scripts/reconcileInventoryValue.js --check-config           # only the configuration

import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'

import { normalizeBrandKey } from '../middleware/requireBrandScope.js'
import { loadInventoryValueOverview, loadOutOfStockDetail } from '../services/inventoryValueService.js'
import { openReadOnlyPool } from './lib/readOnlyPool.js'

const argument = (name) => process.argv.find((item) => item.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null

const money = (value) => (value === null || value === undefined ? '—' : `$${Math.round(value).toLocaleString('es-MX')}`)
const months = (value) => (value === null || value === undefined ? '—' : value.toFixed(1))

const FULL_COST_USER = Object.freeze({ scope: 'all', costAccess: true, brandIds: [] })

export const SALES_CURRENCY_QUERY = `
  SELECT COALESCE(NULLIF(BTRIM(currency), ''), '(sin moneda)') AS currency, COUNT(*)::INTEGER AS lines,
         SUM(revenue) AS revenue, SUM(gross_profit) AS gross_profit
    FROM sales_facts
   WHERE period_id = $1
   GROUP BY 1
   ORDER BY 3 DESC NULLS LAST`

export function formatInventoryValueParity(overview, salesByCurrency = []) {
  if (!overview.snapshot) {
    return 'No hay fotos de valor de inventario cargadas.'
  }

  const header = ['Marca', 'A', 'B', 'C', 'D', 'E', 'Sin clase', 'Total', 'AGING', 'PROYECTOS', 'Costo mes', 'MOI', 'Agotados', 'Sin disp.', 'En riesgo']
  const line = (entry, label) => [
    label,
    ...['A', 'B', 'C', 'D', 'E', 'none'].map((name) => money(entry.valueByClass?.[name])),
    money(entry.valueMxn),
    money(entry.agingValueMxn),
    money(entry.projectsValueMxn),
    money(entry.costOfSalesMxn),
    entry.moi === null || entry.moi === undefined ? '—' : `${months(entry.moi)}${entry.moiAlert ? ' ⚠' : ''}`,
    entry.outOfStockItems ?? '—',
    entry.noAvailableItems ?? '—',
    entry.atRiskItems ?? '—',
  ]
  const rows = [header, ...overview.brands.map((entry) => line(entry, entry.brandLabel ?? '(sin marca)')), line(overview.total, 'TOTAL')]
  const widths = header.map((_, column) => Math.max(...rows.map((row) => String(row[column]).length)))
  const table = rows.map((row) => row.map((cell, column) => (column === 0 ? String(cell).padEnd(widths[column]) : String(cell).padStart(widths[column]))).join('  '))
  const { snapshot, freshness, moiMonth } = overview

  return [
    `Valor de inventario · corte ${snapshot.snapshotDate} · ${snapshot.fileName} (importación ${snapshot.importId})`,
    `Frescura: ${freshness.daysSince} días desde el corte → ${freshness.stale ? 'DESACTUALIZADO (más de 7 días)' : 'al día'}`,
    `AGING: última compra al ${snapshot.agingThreshold} o antes, o sin compra; On Hand ≠ 0`,
    `MOI: mes ${moiMonth.month ?? '—'} (${moiMonth.reason}; corte de ventas ${moiMonth.salesCutoff ?? '—'})`,
    '',
    ...table,
    '',
    `Marcas sin ventas en el mes del MOI: ${overview.dataQuality.brandsWithoutSales.join(', ') || 'ninguna'}`,
    'Agotado = en mano comercial ≤ 0 (sin PROYECTOS), De Línea A-D, sin inactivos para compras ni bloqueados SC. Sin disp. = en mano > 0 y disponible ≤ 0 (aparte).',
    ...(overview.stock ? outOfMasterLines(overview) : []),
    overview.stock
      ? `Agotados que la regla DEJA FUERA (eran agotados con la regla anterior): fuera del maestro ${overview.stock.dataQuality.stockRuleExcludedOutOfStock.outOfMaster}, sin clase ${overview.stock.dataQuality.stockRuleExcludedOutOfStock.withoutClass}, clase E ${overview.stock.dataQuality.stockRuleExcludedOutOfStock.outOfClassRange}, inactivos ${overview.stock.dataQuality.stockRuleExcludedOutOfStock.inactiveForPurchases}, bloqueados SC ${overview.stock.dataQuality.stockRuleExcludedOutOfStock.blockedForRequests}; clase tomada del maestro: ${overview.stock.dataQuality.classFromMaster}`
      : `Agotados/riesgo: sin cálculo (${overview.stockReason})`,
    '',
    `Ventas del mes ${moiMonth.month ?? '—'} por etiqueta de moneda (deben ser pesos):`,
    ...(salesByCurrency.length === 0
      ? ['  sin ventas']
      : salesByCurrency.map((row) => `  ${String(row.currency).padEnd(14)} ${String(row.lines).padStart(7)} líneas  venta ${money(Number(row.revenue))}  utilidad ${money(Number(row.gross_profit))}`)),
  ].join('\n')
}

/** "Fuera del maestro" by brand: De Línea articles with no record in the Product Master (in no list; counted apart). */
export function outOfMasterLines(overview) {
  const rows = overview.brands.filter((entry) => (entry.outOfMasterItems ?? 0) > 0)

  return [
    `Fuera del maestro (De Línea sin registro en el maestro; no entran a agotados, sin disponible ni en riesgo): ${overview.total.outOfMasterItems ?? 0} artículos, ${overview.total.outOfMasterWithoutStock ?? 0} sin existencia`,
    ...rows.map((entry) => `  ${String(entry.brandLabel ?? '(sin marca)').padEnd(24)} ${String(entry.outOfMasterItems).padStart(5)} artículos · ${String(entry.outOfMasterWithoutStock).padStart(5)} sin existencia`),
  ]
}

const yesNo = (value) => (value === true ? 'sí' : value === false ? 'no' : '—')

/**
 * The AGOTADOS of some brands, article by article (--items), to square them with NetSuite. Per brand: the counts that test the
 * two hypotheses (articles with no row in any branch; articles that are not in the master, with the master names that look like
 * their key) and the list.
 */
export function formatOutOfStockDetail(detail) {
  if (detail.reason) {
    return `Agotados por artículo: sin cálculo (${detail.reason}).`
  }

  const byBrand = new Map()

  for (const row of detail.rows) {
    byBrand.set(row.brandLabel ?? '(sin marca)', [...(byBrand.get(row.brandLabel ?? '(sin marca)') ?? []), row])
  }

  const header = ['item_key', 'clase (origen)', 'estatus', 'inactivo', 'bloqueado', 'en mano venta', 'en mano PROY', 'en inv. sucursal', 'posiciones', 'en maestro', 'en foto', 'parecidos en maestro']
  const blocks = [...byBrand.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([brand, rows]) => {
    const table = [
      header,
      ...rows.map((row) => [
        row.itemKey,
        `${row.commercialClass ?? '—'} (${row.classSource ?? '—'})`,
        row.catalogStatus ?? '—',
        yesNo(row.inactiveForPurchases),
        yesNo(row.blockPurchaseRequests),
        row.onHand,
        row.projectsOnHand,
        yesNo(row.inBranchInventory),
        row.positions ?? '—',
        yesNo(row.inMaster),
        yesNo(row.inPhoto),
        row.similarMaster.join(' | ') || '—',
      ]),
    ]
    const widths = header.map((_, column) => Math.max(...table.map((line) => String(line[column]).length)))
    const noBranchRow = rows.filter((row) => !row.inBranchInventory).length
    const notInMaster = rows.filter((row) => !row.inMaster).length
    const withSimilar = rows.filter((row) => !row.inMaster && row.similarMaster.length > 0).length

    return [
      `${brand}: ${rows.length} agotados · sin renglón en ninguna sucursal: ${noBranchRow} · fuera del maestro: ${notInMaster} (con nombre parecido: ${withSimilar}) · sin foto: ${rows.filter((row) => !row.inPhoto).length}`,
      ...table.map((line) => '  ' + line.map((cell, column) => String(cell).padEnd(widths[column])).join('  ')),
    ].join('\n')
  })

  // IC-001A-HOTFIX2: the De Línea articles with no record in the Product Master are in no list; here they are, to check them.
  const outside = detail.outOfMasterRows ?? []
  const outsideByBrand = new Map()

  for (const row of outside) {
    outsideByBrand.set(row.brandLabel ?? '(sin marca)', [...(outsideByBrand.get(row.brandLabel ?? '(sin marca)') ?? []), row])
  }

  const outsideHeader = ['item_key', 'clase (origen)', 'en mano venta', 'disponible', 'en mano PROY', 'en inv. sucursal', 'posiciones', 'en foto', 'parecidos en maestro']
  const outsideBlocks = [...outsideByBrand.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([brand, rows]) => {
    const table = [
      outsideHeader,
      ...rows.map((row) => [
        row.itemKey,
        `${row.commercialClass ?? '—'} (${row.classSource ?? '—'})`,
        row.onHand,
        row.availableOnHand ?? '—',
        row.projectsOnHand,
        yesNo(row.inBranchInventory),
        row.positions ?? '—',
        yesNo(row.inPhoto),
        row.similarMaster.join(' | ') || '—',
      ]),
    ]
    const widths = outsideHeader.map((_, column) => Math.max(...table.map((line) => String(line[column]).length)))

    return [
      `${brand}: ${rows.length} artículos De Línea fuera del maestro (${rows.filter((row) => row.onHand <= 0).length} sin existencia en venta)`,
      ...table.map((line) => '  ' + line.map((cell, column) => String(cell).padEnd(widths[column])).join('  ')),
    ].join('\n')
  })

  return [
    'Agotados por artículo (regla única: en mano de venta ≤ 0, sin PROYECTOS, De Línea A-D, en el maestro, sin inactivos ni bloqueados)',
    ...blocks,
    ...(outsideBlocks.length > 0
      ? ['Fuera del maestro (no cuentan en agotados, sin disponible ni en riesgo: no se puede confirmar inactivo ni bloqueado)', ...outsideBlocks]
      : []),
  ].join('\n\n')
}

async function main() {
  const opened = await openReadOnlyPool({ scriptDir: dirname(fileURLToPath(import.meta.url)) })

  if ('code' in opened) {
    return opened.code
  }

  const { pool } = opened

  try {
    const brands = argument('brands')?.split(',').map((item) => item.trim()).filter(Boolean) ?? null
    const brandKeys = brands
      ? [...new Set(brands.map((brand) => normalizeBrandKey(brand)).filter((key) => key !== null))]
      : null
    const overview = await loadInventoryValueOverview(pool, { brandKeys, authUser: FULL_COST_USER })
    const salesByCurrency = overview.moiMonth?.month
      ? (await pool.query(SALES_CURRENCY_QUERY, [overview.moiMonth.month])).rows
      : []

    console.log(formatInventoryValueParity(overview, salesByCurrency))

    const itemBrands = argument('items')?.split(',').map((item) => item.trim()).filter(Boolean) ?? null

    if (itemBrands) {
      const itemKeys = [...new Set(itemBrands.map((brand) => normalizeBrandKey(brand)).filter((key) => key !== null))]

      console.log('')
      console.log(formatOutOfStockDetail(await loadOutOfStockDetail(pool, { brandKeys: itemKeys })))
    }

    return 0
  } finally {
    await pool.end().catch(() => {})
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main()
    .then((code) => process.exit(code))
    .catch((error) => {
      console.error(error instanceof Error ? error.message : error)
      process.exit(2)
    })
}
