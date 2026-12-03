// PR-001A-HOTFIX1: read-only comparison of the availability of Mi día (agotados, agotados con demanda and por agotarse) with the
// rule it had (the existence of EVERY warehouse) and the rule it has now (the COMMERCIAL existence: the warehouse "002 CDMX :
// PROYECTOS" is shown apart and does not count). It says how many articles change of group and which ones. It changes nothing.
//
// It does not copy the rules: it reads the latest inventory with the very loaders of Mi día (they give both existences) and
// runs buildStockAlerts, the function of the stock alerts, twice over the same articles and the same 3 months of sales: once
// with the whole existence and once with the commercial one.
//
// Run it from server/, as the application user (it loads server/.env from its own location, forces every connection to be read
// only and checks it with SHOW before it reads):
//
//   node scripts/compareAvailabilityRule.js                                   # Todas las marcas
//   node scripts/compareAvailabilityRule.js --brands=UNVUNIVIEW,ZKTECO        # las marcas de un PM (Mis marcas)
//   node scripts/compareAvailabilityRule.js --list=50                         # how many changed articles are listed (default 30)
//   node scripts/compareAvailabilityRule.js --check-config                    # only the configuration

import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'

import { buildStockAlerts, resolveSalesWindow } from '../services/myDayAvailabilityRules.js'
import { loadItemSales } from '../services/myDayAvailabilityService.js'
import { loadDataCutoff } from '../services/myDayService.js'
import { MY_DAY_AVAILABILITY_RULES } from '../services/myDayAvailabilityRules.js'
import { loadInventoryView } from '../services/productsService.js'
import { openReadOnlyPool } from './lib/readOnlyPool.js'

const argument = (name) => process.argv.find((item) => item.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null

const GROUP_LABELS = Object.freeze({
  'out-of-stock-with-demand': 'Agotado con demanda',
  'out-of-stock': 'Agotado sin demanda',
  'low-stock': 'Por agotarse',
  none: 'Sin alerta',
})

/** The group of an article in the alerts of Mi día (out of stock is told with and without demand). */
function groupOf(item, kinds, salesByItem) {
  const kind = kinds.get(item.itemKey) ?? null

  if (kind === 'out-of-stock') {
    return (salesByItem.get(item.itemKey) ?? 0) > 0 ? 'out-of-stock-with-demand' : 'out-of-stock'
  }

  return kind ?? 'none'
}

function kindsOf(items, salesByItem, window, cutoff) {
  const { outOfStock, lowStock } = buildStockAlerts({ items, salesByItem, linesByItem: new Map(), window, cutoff })

  return new Map([
    ...outOfStock.map((row) => [row.itemKey, 'out-of-stock']),
    ...lowStock.map((row) => [row.itemKey, 'low-stock']),
  ])
}

/**
 * The same articles under the two rules.
 *
 * @param {{ items: Array<{ itemKey: string, itemCode: string, brandKey: string | null, catalogStatus: string | null,
 *   onHand: number, projectsOnHand: number, totalOnHand: number, pendingReceiptUnits: number }>,
 *   salesByItem: Map<string, number>, window: object, cutoff: string }} input
 */
export function compareAvailability({ items, salesByItem, window, cutoff }) {
  // The rule Mi día had: the existence of every warehouse.
  const before = kindsOf(items.map((item) => ({ ...item, onHand: item.totalOnHand })), salesByItem, window, cutoff)
  // The rule it has now: the commercial existence.
  const after = kindsOf(items, salesByItem, window, cutoff)
  const counts = (kinds) => {
    const result = { 'out-of-stock-with-demand': 0, 'out-of-stock': 0, 'low-stock': 0 }

    for (const item of items) {
      const group = groupOf(item, kinds, salesByItem)

      if (group !== 'none') {
        result[group] += 1
      }
    }

    return result
  }
  const changes = []
  const transitions = new Map()

  for (const item of items) {
    const from = groupOf(item, before, salesByItem)
    const to = groupOf(item, after, salesByItem)

    if (from !== to) {
      changes.push({
        itemKey: item.itemKey,
        itemCode: item.itemCode,
        brandKey: item.brandKey,
        from,
        to,
        totalOnHand: item.totalOnHand,
        projectsOnHand: item.projectsOnHand,
        onHand: item.onHand,
        units: salesByItem.get(item.itemKey) ?? 0,
      })
      transitions.set(`${from}|${to}`, (transitions.get(`${from}|${to}`) ?? 0) + 1)
    }
  }

  return {
    articles: items.length,
    withProjectsStock: items.filter((item) => item.projectsOnHand > 0).length,
    before: counts(before),
    after: counts(after),
    changes: changes.sort((a, b) => b.projectsOnHand - a.projectsOnHand || a.itemKey.localeCompare(b.itemKey)),
    transitions: [...transitions.entries()]
      .map(([key, count]) => ({ from: key.split('|')[0], to: key.split('|')[1], count }))
      .sort((a, b) => b.count - a.count),
  }
}

const number = (value) => Math.round(Number(value)).toLocaleString('es-MX')

export function formatComparison(result, { scope, cutoff, limit = 30 } = {}) {
  const line = (label, key) => `  ${label.padEnd(24)} antes ${String(number(result.before[key])).padStart(6)} · ahora ${String(number(result.after[key])).padStart(6)} · cambio ${result.after[key] - result.before[key] >= 0 ? '+' : ''}${number(result.after[key] - result.before[key])}`
  const lines = [
    `Disponibilidad de Mi día · regla anterior (existencia de todos los almacenes) contra regla nueva (existencia comercial, sin PROYECTOS)${scope ? ` · ${scope}` : ''}`,
    cutoff ? `Corte de datos: ${cutoff} · venta de los últimos ${MY_DAY_AVAILABILITY_RULES.salesWindowMonths} meses · solo artículos DE LINEA se clasifican` : '',
    '',
    `${number(result.articles)} artículos en la última carga de inventario, ${number(result.withProjectsStock)} con existencia en el almacén de proyectos`,
    '',
    line('Agotados con demanda', 'out-of-stock-with-demand'),
    line('Agotados sin demanda', 'out-of-stock'),
    line('Por agotarse', 'low-stock'),
    '',
    `Artículos que cambian de grupo: ${number(result.changes.length)}`,
    ...result.transitions.map((transition) => `  ${GROUP_LABELS[transition.from]} → ${GROUP_LABELS[transition.to]}: ${number(transition.count)}`),
  ]

  if (result.changes.length > 0) {
    lines.push('', `Los ${Math.min(limit, result.changes.length)} con más existencia en proyectos (clave · de → a · total / comercial / proyectos · piezas vendidas en la ventana):`)

    for (const change of result.changes.slice(0, limit)) {
      lines.push(`  ${change.itemCode} · ${GROUP_LABELS[change.from]} → ${GROUP_LABELS[change.to]} · ${number(change.totalOnHand)} / ${number(change.onHand)} / ${number(change.projectsOnHand)} · ${number(change.units)}`)
    }
  }

  return lines.filter((item, index) => item !== '' || index > 0).join('\n')
}

async function main() {
  const opened = await openReadOnlyPool({ scriptDir: dirname(fileURLToPath(import.meta.url)) })

  if ('code' in opened) {
    return opened.code
  }

  const { pool } = opened

  try {
    const cutoff = await loadDataCutoff(pool)

    if (!cutoff) {
      console.error('No hay ventas cargadas.')

      return 2
    }

    const brands = argument('brands')?.split(',').map((item) => item.trim()).filter(Boolean) ?? null
    const inventory = await loadInventoryView(pool, brands)

    if (!inventory) {
      console.error('No hay una carga de inventario.')

      return 2
    }

    const items = [...inventory.items.values()]
    const window = resolveSalesWindow(cutoff)
    const stocked = items
      .filter((item) => item.catalogStatus === MY_DAY_AVAILABILITY_RULES.catalogStatus)
      .map((item) => item.itemKey)
    const salesByItem = await loadItemSales(pool, stocked, window)

    console.log(formatComparison(compareAvailability({ items, salesByItem, window, cutoff }), {
      scope: brands ? `alcance asignado: ${brands.join(', ')}` : 'todas las marcas',
      cutoff,
      limit: Number(argument('list') ?? 30),
    }))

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
