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
//   node scripts/reconcileInventoryValue.js --check-config           # only the configuration

import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'

import { normalizeBrandKey } from '../middleware/requireBrandScope.js'
import { loadInventoryValueOverview } from '../services/inventoryValueService.js'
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
    overview.stock
      ? `Agotados que la regla DEJA FUERA (eran agotados con la regla anterior): ${JSON.stringify(overview.stock.dataQuality.stockRuleExcludedOutOfStock)}; clase tomada del maestro: ${overview.stock.dataQuality.classFromMaster}`
      : `Agotados/riesgo: sin cálculo (${overview.stockReason})`,
    '',
    `Ventas del mes ${moiMonth.month ?? '—'} por etiqueta de moneda (deben ser pesos):`,
    ...(salesByCurrency.length === 0
      ? ['  sin ventas']
      : salesByCurrency.map((row) => `  ${String(row.currency).padEnd(14)} ${String(row.lines).padStart(7)} líneas  venta ${money(Number(row.revenue))}  utilidad ${money(Number(row.gross_profit))}`)),
  ].join('\n')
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
