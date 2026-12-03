// PR-001A-HOTFIX2: read-only reconciliation of the TOTAL of the period of Productos with the total of Marcas "Todas". It says the two
// numbers, and which lines make the difference between "what the products add up to" and "all the sales": the articles that are not
// in the directory (credit notes, discounts: no positive sale in 12 months and no stock), the lines without brand and the lines
// without name, code nor model. It changes nothing.
//
// The rule of Juan: the total of the period includes EVERYTHING, as Marcas "Todas" does; the total of the Productos directory must be
// the total of the period of Marcas "Todas". What the table does not list is shown as "Ajustes y notas de crédito fuera del directorio" (articles) and "Ventas sin artículo" (lines that are not an article, only when it is not $0), never lost.
//
// It does not copy the rules: the Productos total is the one of loadProductDirectory (the very read of the endpoint), the Marcas one is
// loadWindowRevenue (the function of the portfolio of Marcas, "Mes equivalente") and the sum of brand_period_metrics of the month (what
// the brand pages add up).
//
// Run it from server/, as the application user (it loads server/.env from its own location, forces every connection to be read only and
// checks it with SHOW before it reads):
//
//   node scripts/reconcileProductsTotal.js --period=2026-11                       # Todas las marcas
//   node scripts/reconcileProductsTotal.js --period=2026-11 --brands=UNV,ZKTECO   # las marcas de un PM
//   node scripts/reconcileProductsTotal.js --list=25                              # how many articles outside the directory are listed
//   node scripts/reconcileProductsTotal.js --check-config                         # only the configuration

import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'

import { normalizeBrandKey } from '../middleware/requireBrandScope.js'
import { loadWindowRevenue } from '../services/brandsService.js'
import { loadBusinessCalendar } from '../services/businessCalendar.js'
import { loadDataCutoff } from '../services/myDayService.js'
import { ADJUSTMENTS_LABEL, WITHOUT_PRODUCT_LABEL, productWindows } from '../services/productRules.js'
import {
  linesWithoutProductQuery,
  loadInventoryView,
  loadProductDirectory,
  mergeDirectoryFacts,
  productFactsQuery,
} from '../services/productsService.js'
import { openReadOnlyPool } from './lib/readOnlyPool.js'

const argument = (name) => process.argv.find((item) => item.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null

const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/

/** What the brand pages add up for the month: with a brand and without it (the lines without brand are a row with no brand key). */
export const PERIOD_METRICS_QUERY = `
  SELECT COALESCE(SUM(revenue) FILTER (WHERE brand_key IS NOT NULL AND ($2::TEXT[] IS NULL OR brand_key = ANY($2::TEXT[]))), 0) AS with_brand,
         COALESCE(SUM(revenue) FILTER (WHERE brand_key IS NULL AND $2::TEXT[] IS NULL), 0) AS without_brand
    FROM brand_period_metrics
   WHERE period_id = $1`

const toNumber = (value) => (value === null || value === undefined ? 0 : Number(value))

export function periodToReconcile(value, dataCutoff) {
  const period = value ?? dataCutoff.slice(0, 7)

  if (!PERIOD.test(period)) {
    throw new Error(`--period debe ser YYYY-MM (recibí "${period}")`)
  }

  return period
}

/**
 * The reconciliation from what the reads gave.
 *
 * @param {{ kpis: object, windowRevenue: number, periodMetrics: { withBrand: number, withoutBrand: number },
 *   lines: Array<{ category: string, lines: number, revenue: number, positive: number, negative: number }>,
 *   unlistedProducts: Array<{ itemKey: string, itemCode: string, brand: string | null, revenue: number, lastSale: string | null }> }} input
 */
export function reconcileTotals({ kpis, windowRevenue, periodMetrics, lines, unlistedProducts }) {
  const category = (name) => lines.find((line) => line.category === name) ?? { lines: 0, revenue: 0, positive: 0, negative: 0 }
  const noBrand = category('no_brand')
  const noIdentity = category('no_identity')
  const listed = kpis.listed.revenue
  const unlisted = kpis.otherSales.unlisted.revenue
  const round = (value) => Math.round(value * 100) / 100
  // What the lines of the window say about the part that is not a product of the table.
  const withoutProduct = kpis.otherSales.withoutProduct.revenue
  const explained = noBrand.revenue + noIdentity.revenue

  return {
    productsTotal: kpis.revenue,
    marcas: {
      windowRevenue,
      periodWithBrand: periodMetrics.withBrand,
      periodWithoutBrand: periodMetrics.withoutBrand,
      periodTotal: round(periodMetrics.withBrand + periodMetrics.withoutBrand),
    },
    difference: round(kpis.revenue - windowRevenue),
    listed,
    unlisted: {
      revenue: unlisted,
      products: kpis.otherSales.unlisted.products,
      positive: round(unlistedProducts.filter((item) => item.revenue > 0).reduce((total, item) => total + item.revenue, 0)),
      negative: round(unlistedProducts.filter((item) => item.revenue < 0).reduce((total, item) => total + item.revenue, 0)),
    },
    otherSales: {
      revenue: kpis.otherSales.revenue,
      withoutProduct,
      noBrand: { lines: toNumber(noBrand.lines), revenue: round(noBrand.revenue) },
      noIdentity: { lines: toNumber(noIdentity.lines), revenue: round(noIdentity.revenue) },
      // What the lines do not explain: it must be 0.
      unexplained: round(withoutProduct - explained),
    },
    topUnlisted: [...unlistedProducts].sort((a, b) => Math.abs(b.revenue) - Math.abs(a.revenue) || a.itemKey.localeCompare(b.itemKey)),
  }
}

const money = (value) => `$${Number(value).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** One line of the table: the label, the amount and an optional note. */
const row = (label, value, note = '') => `  ${label.padEnd(58)}${money(value).padStart(20)}${note}`

export function formatReconciliation(result, { scope, period, from, to, limit = 15 } = {}) {
  const lines = [
    `Total del periodo · Productos contra Marcas${scope ? ` · ${scope}` : ''}${period ? ` · ${period}` : ''}${from ? ` (${from} a ${to})` : ''}`,
    '',
    row('Productos · total del directorio', result.productsTotal),
    row('Marcas · cartera, "Mes equivalente", venta', result.marcas.windowRevenue),
    row('Marcas · suma de las marcas del mes (con marca)', result.marcas.periodWithBrand),
    row('Marcas · líneas del mes sin marca', result.marcas.periodWithoutBrand),
    row('Diferencia Productos − Marcas (ventana)', result.difference, result.difference === 0 ? '  ✓ el total de Productos es el de Marcas' : '  ✗ REVISAR'),
    '',
    'Cómo se reparte el total de Productos:',
    row('Productos de la tabla', result.listed),
    row(`${ADJUSTMENTS_LABEL} (${result.unlisted.products})`, result.unlisted.revenue, `   (positivas ${money(result.unlisted.positive)} · negativas ${money(result.unlisted.negative)})`),
    // "Ventas sin artículo" only when it is not $0: otherwise nothing to tell (its parts are only listed when it exists).
    ...(result.otherSales.withoutProduct !== 0
      ? [
        row(`${WITHOUT_PRODUCT_LABEL}: líneas que no son un producto`, result.otherSales.withoutProduct),
        row(`    sin marca (${result.otherSales.noBrand.lines} líneas)`, result.otherSales.noBrand.revenue),
        row(`    sin nombre, código ni modelo (${result.otherSales.noIdentity.lines} líneas)`, result.otherSales.noIdentity.revenue),
      ]
      : [row(`${WITHOUT_PRODUCT_LABEL}`, 0, '   (no se muestra: es $0)')]),
    row('    sin explicar (debe ser 0)', result.otherSales.unexplained, result.otherSales.unexplained === 0 ? '' : '  ✗ REVISAR'),
  ]

  if (result.topUnlisted.length > 0) {
    lines.push('', `${ADJUSTMENTS_LABEL}: los ${Math.min(limit, result.topUnlisted.length)} de mayor venta absoluta (clave · marca · venta · última venta):`)

    for (const item of result.topUnlisted.slice(0, limit)) {
      lines.push(`  ${String(item.itemCode ?? item.itemKey).slice(0, 44).padEnd(44)} ${String(item.brand ?? '—').slice(0, 22).padEnd(22)} ${money(item.revenue).padStart(18)}  ${item.lastSale ?? '—'}`)
    }
  }

  return lines.join('\n')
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

    const period = periodToReconcile(argument('period'), cutoff)
    const brands = argument('brands')?.split(',').map((item) => item.trim()).filter(Boolean) ?? null
    const brandKeys = brands
      ? [...new Set(brands.map((brand) => normalizeBrandKey(brand)).filter((key) => key !== null))]
      : null
    const calendar = await loadBusinessCalendar(pool)
    const windows = productWindows(period, cutoff, calendar)

    if (!windows.comparison) {
      console.error('El periodo no tiene ventana de comparación.')

      return 2
    }

    const comparison = windows.comparison
    const directory = await loadProductDirectory(pool, { brandKeys, period, cutoff, calendar, limit: 1, offset: 0, sections: ['summary'] })
    const windowRevenue = (await loadWindowRevenue(pool, brandKeys, [{ key: 'current', dateFrom: comparison.currentFrom, dateTo: comparison.currentTo }])).get('current') ?? 0
    const metrics = (await pool.query(PERIOD_METRICS_QUERY, [period, brandKeys])).rows[0] ?? {}
    const linesQuery = linesWithoutProductQuery(brandKeys, windows)
    const lines = (await pool.query(linesQuery.text, linesQuery.values)).rows.map((row) => ({
      category: row.category,
      lines: toNumber(row.lines),
      revenue: toNumber(row.revenue),
      positive: toNumber(row.positive),
      negative: toNumber(row.negative),
    }))

    // The articles outside the directory: the very statement of the directory and the very rule of its universe.
    const factsQuery = productFactsQuery(brandKeys, windows)
    const salesRows = (await pool.query(factsQuery.text, factsQuery.values)).rows
    const inventory = await loadInventoryView(pool, brandKeys)
    const listedKeys = new Set(mergeDirectoryFacts({ salesRows, masterRows: [], inventory, referenceDate: windows.referenceDate }).map((fact) => fact.itemKey))
    const unlistedProducts = salesRows
      .filter((row) => !listedKeys.has(row.item_key) && toNumber(row.revenue) !== 0)
      .map((row) => ({ itemKey: row.item_key, itemCode: row.item_code, brand: row.brand ?? null, revenue: toNumber(row.revenue), lastSale: row.last_sale ?? null }))

    console.log(formatReconciliation(
      reconcileTotals({
        kpis: directory.kpis,
        windowRevenue,
        periodMetrics: { withBrand: toNumber(metrics.with_brand), withoutBrand: toNumber(metrics.without_brand) },
        lines,
        unlistedProducts,
      }),
      {
        scope: brands ? `alcance asignado: ${brands.join(', ')}` : 'todas las marcas',
        period,
        from: comparison.currentFrom,
        to: comparison.currentTo,
        limit: Number(argument('list') ?? 15),
      },
    ))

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
