// PR-001A-HOTFIX1: read-only comparison of the availability of Mi día (agotados, agotados con demanda and por agotarse) with the
// rule it had (the existence of EVERY warehouse) and the rule it has now (the COMMERCIAL existence: the warehouse "002 CDMX :
// PROYECTOS" is shown apart and does not count). It says how many articles change of group and which ones. It changes nothing.
//
// It does not copy the rules: it reads the inputs with loadStockAlertSources, the SAME function that the screen of Mi día calls
// (services/stockAlerts.js: latest inventory, 3 months of sales and pending purchase order lines), and runs buildStockAlerts, the
// function of the stock alerts, over them. It prints the counts as the screen shows them ("Mi día hoy") and the two rules side by
// side (the one with the whole existence and the one with the commercial existence); the "ahora" column must equal the screen.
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

import { buildStockAlerts, MY_DAY_AVAILABILITY_RULES } from '../services/myDayAvailabilityRules.js'
import { loadLatestImports } from '../services/myDayAvailabilityService.js'
import { loadDataCutoff } from '../services/myDayService.js'
import { classifyStockAlerts, loadStockAlertSources } from '../services/stockAlerts.js'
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

function kindsOf(items, salesByItem, window, cutoff, linesByItem = new Map()) {
  const { outOfStock, lowStock } = buildStockAlerts({ items, salesByItem, linesByItem, window, cutoff })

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
export function compareAvailability({ items, salesByItem, window, cutoff, linesByItem = new Map() }) {
  // The rule Mi día had: the existence of every warehouse.
  const before = kindsOf(items.map((item) => ({ ...item, onHand: item.totalOnHand })), salesByItem, window, cutoff, linesByItem)
  // The rule it has now: the commercial existence.
  const after = kindsOf(items, salesByItem, window, cutoff, linesByItem)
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

/**
 * The counts as the screen of Mi día shows them: the very function (classifyStockAlerts) over the very sources, with the
 * purchase order lines. out-of-stock is told with and without demand like the screen does.
 */
export function screenCounts(sources, cutoff) {
  const alerts = classifyStockAlerts(sources, cutoff)

  return {
    'out-of-stock-with-demand': alerts.outOfStock.filter((row) => row.netUnits > 0).length,
    'out-of-stock': alerts.outOfStock.filter((row) => !(row.netUnits > 0)).length,
    'low-stock': alerts.lowStock.length,
  }
}

const number = (value) => Math.round(Number(value)).toLocaleString('es-MX')

export function formatComparison(result, { scope, cutoff, limit = 30, screen = null, inventoryImportId = null } = {}) {
  const line = (label, key) => `  ${label.padEnd(24)} antes ${String(number(result.before[key])).padStart(6)} · ahora ${String(number(result.after[key])).padStart(6)} · cambio ${result.after[key] - result.before[key] >= 0 ? '+' : ''}${number(result.after[key] - result.before[key])}`
  const lines = [
    `Disponibilidad de Mi día · regla anterior (existencia de todos los almacenes) contra regla nueva (existencia comercial, sin PROYECTOS)${scope ? ` · ${scope}` : ''}`,
    cutoff ? `Corte de datos: ${cutoff} · venta de los últimos ${MY_DAY_AVAILABILITY_RULES.salesWindowMonths} meses · solo artículos DE LINEA se clasifican` : '',
    '',
    `${number(result.articles)} artículos en la última carga de inventario, ${number(result.withProjectsStock)} con existencia en el almacén de proyectos`,
    inventoryImportId ? `Carga de inventario: #${inventoryImportId}` : '',
    '',
    line('Agotados con demanda', 'out-of-stock-with-demand'),
    line('Agotados sin demanda', 'out-of-stock'),
    line('Por agotarse', 'low-stock'),
    '',
    ...(screen ? [
      'Mi día hoy (pantalla: la misma función con las mismas entradas)',
      `  Agotados ${number(screen['out-of-stock-with-demand'] + screen['out-of-stock'])} (${number(screen['out-of-stock-with-demand'])} con demanda + ${number(screen['out-of-stock'])} sin demanda) · Por agotarse ${number(screen['low-stock'])}`,
      Object.keys(screen).every((key) => screen[key] === result.after[key])
        ? '  ✓ Coincide con la columna "ahora".'
        : '  ✗ NO coincide con la columna "ahora": revisar.',
      '',
    ] : []),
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
    const inventoryImport = (await loadLatestImports(pool, ['inventory'])).get('inventory') ?? null

    if (!inventoryImport) {
      console.error('No hay una carga de inventario.')

      return 2
    }

    // The inputs come from the function of the screen of Mi día.
    const sources = await loadStockAlertSources(pool, { brandKeys: brands, dataCutoff: cutoff, inventoryImport })

    if (!sources.hasCatalogStatus) {
      console.error('La carga de inventario no trae el estatus de catálogo: Mi día no clasifica.')

      return 2
    }

    const { items, salesByItem, window, linesByItem } = sources
    const result = compareAvailability({ items, salesByItem, window, cutoff, linesByItem })

    console.log(formatComparison(result, {
      scope: brands ? `alcance asignado: ${brands.join(', ')}` : 'todas las marcas',
      cutoff,
      limit: Number(argument('list') ?? 30),
      screen: screenCounts(sources, cutoff),
      inventoryImportId: inventoryImport.importId,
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
