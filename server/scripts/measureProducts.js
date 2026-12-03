// PR-001A: read-only measure of "Productos" (GET /api/products and GET /api/products/:itemKey) on the REAL data: how
// long the directory takes for "Todas" and for the brands of a PM, how long the ficha of the product with the most sales
// takes, which statement is the slow one and, with --explain, the plan of every statement. It changes nothing.
//
// It does not copy the rules: it calls loadProductDirectory and loadProductFicha (server/services/productsService.js),
// the very reads of the endpoints, so the numbers and the times are the ones of the screen. It also lists the warehouses
// of the latest inventory load (to confirm which one is the warehouse of the projects) and how much stock each holds.
//
// The question it answers: is there something over 1 second? The sales are read through the identity of the products (PR-001A-
// HOTFIX1: the cascade of salesAnalyticsService on the DISTINCT identity tuples of the lines, then the lines join back to their
// canonical product): the output times the identity apart, the whole directory statement and each read of the ficha. If a
// statement passes 1 s the proposal is migration 047 (an index or a persisted map of the identity, with its rollback), and it is
// made from THIS output, never before.
//
// Run it from server/, as the application user (it loads server/.env from its own location, forces every connection to
// be read only and checks it with SHOW before it reads):
//
//   node scripts/measureProducts.js                                    # period of the cutoff, "Todas"
//   node scripts/measureProducts.js --period=2026-12 --brands=UNVUNIVIEW,ZKTECO
//   node scripts/measureProducts.js --explain                          # + EXPLAIN (ANALYZE, BUFFERS) of each statement
//   node scripts/measureProducts.js --runs=3                           # repeat each view (the first one warms the cache)
//   node scripts/measureProducts.js --item=IPC-A1                      # the ficha of an article (default: the best seller)
//   node scripts/measureProducts.js --check-config                     # only the configuration
//
// --brands is the list of brand keys of ONE PM (their "Mis marcas"); without it only "Todas" is measured.

import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'

import { windowRevenueQuery } from '../services/brandsService.js'
import { loadBusinessCalendar } from '../services/businessCalendar.js'
import { loadDataCutoff } from '../services/myDayService.js'
import { inventoryItemRecordsQuery, loadLatestImports } from '../services/myDayAvailabilityService.js'
import { PRODUCT_RULES, productWindows } from '../services/productRules.js'
import {
  identityOf,
  identityStatement,
  loadProductDirectory,
  loadProductFicha,
  lostCustomersOfItemQuery,
  normalizeItemKey,
  productCustomersQuery,
  productFactsQuery,
  productIdentityQuery,
  productSeriesQuery,
  productWindowsQuery,
  productYearTotalQuery,
} from '../services/productsService.js'
import { openReadOnlyPool } from './lib/readOnlyPool.js'

const argument = (name) => process.argv.find((item) => item.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null

const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/

/** Over this the statement is a candidate for the index of the migration 047. */
export const SLOW_THRESHOLD_MS = 1000

export function periodToMeasure(value, dataCutoff) {
  const period = value ?? dataCutoff.slice(0, 7)

  if (!PERIOD.test(period)) {
    throw new Error(`--period debe ser YYYY-MM (recibí "${period}")`)
  }

  return period
}

export function viewsToMeasure(brandsValue) {
  const brands = brandsValue ? brandsValue.split(',').map((item) => item.trim()).filter(Boolean) : []

  return [
    { label: 'Todas', brandKeys: null },
    ...(brands.length > 0 ? [{ label: `Un PM (${brands.join(', ')})`, brandKeys: brands }] : []),
  ]
}

/** The warehouses of one inventory load and what each holds: where the projects warehouse is. */
export const LOCATIONS_QUERY = `
  SELECT location,
         COUNT(DISTINCT UPPER(BTRIM(REGEXP_REPLACE(product_name, '\\s+', ' ', 'g')))) AS articles,
         SUM(on_hand) AS on_hand
    FROM inventory_snapshots
   WHERE import_id = $1
   GROUP BY location
   ORDER BY location`

/**
 * How big the identity is (to size a persisted map of it, migration 047): the lines and the DISTINCT identity tuples (brand, name,
 * code, model) of all the history, of the 13 months that the directory scans and of the 24 months of a ficha. $1 first day of the
 * 13 months, $2 first day of the 24 months.
 */
export const IDENTITY_SIZE_QUERY = `
  SELECT COUNT(*) AS lines_all,
         COUNT(*) FILTER (WHERE sale_date >= $1::DATE) AS lines_13m,
         COUNT(*) FILTER (WHERE sale_date >= $2::DATE) AS lines_24m,
         (SELECT COUNT(*) FROM (SELECT DISTINCT COALESCE(brand, ''), COALESCE(product_name, ''), COALESCE(product_code, ''), COALESCE(model, '') FROM sales_facts) t) AS tuples_all,
         (SELECT COUNT(*) FROM (SELECT DISTINCT COALESCE(brand, ''), COALESCE(product_name, ''), COALESCE(product_code, ''), COALESCE(model, '') FROM sales_facts WHERE sale_date >= $1::DATE) t) AS tuples_13m,
         (SELECT COUNT(*) FROM (SELECT DISTINCT COALESCE(brand, ''), COALESCE(product_name, ''), COALESCE(product_code, ''), COALESCE(model, '') FROM sales_facts WHERE sale_date >= $2::DATE) t) AS tuples_24m,
         (SELECT COUNT(*) FROM products) AS master_products
    FROM sales_facts`

const number = (value) => (value === null || value === undefined ? '—' : Math.round(Number(value)).toLocaleString('es-MX'))

/**
 * The statements of the directory and of the ficha, by name: the same builders the reads use. `identity` = the identity tuples
 * of the product of the ficha (productIdentityQuery); without them only the directory and the identity of the product are timed.
 */
export function statementsToMeasure({ brandKeys, windows, itemKey = null, identity = null, brandKey, importId, costScope }) {
  const directory = [
    ['Directorio · identidad (la cascada sobre las tuplas)', identityStatement({
      brandKeys,
      from: `${windows.universe.from}-01`,
      to: windows.comparison.currentTo,
      tail: () => 'SELECT COUNT(*) FROM identity_map',
    })],
    ['Directorio · ventas por producto canónico, maestro y clientes por recuperar', productFactsQuery(brandKeys, windows)],
    importId ? ['Directorio · existencia comercial y de proyectos (cargador de Mi día)', inventoryItemRecordsQuery(importId, brandKeys)] : null,
    // PR-001A-HOTFIX2: the total of the period is ALL the sales, the very function of the portfolio of Marcas.
    ['Directorio · venta total del periodo (la de Marcas)', windowRevenueQuery(brandKeys, [
      { key: 'current', dateFrom: windows.comparison.currentFrom, dateTo: windows.comparison.currentTo },
      { key: 'previous', dateFrom: windows.comparison.previousFrom, dateTo: windows.comparison.previousTo },
    ])],
  ].filter(Boolean)
  const ficha = [
    itemKey ? ['Ficha · identidad del producto', productIdentityQuery(itemKey, brandKeys, windows)] : null,
    ...(identity
      ? [
        ['Ficha · 24 meses', productSeriesQuery(identity, brandKeys, windows, costScope)],
        ['Ficha · cifras de las ventanas', productWindowsQuery(identity, brandKeys, windows)],
        ['Ficha · clientes de 12 meses', productCustomersQuery(identity, brandKeys, windows, brandKey)],
        ['Ficha · venta de 12 meses (denominador de la concentración)', productYearTotalQuery(identity, brandKeys, windows)],
        windows.loss ? ['Ficha · clientes que dejaron de comprarlo', lostCustomersOfItemQuery(identity, brandKeys, windows)] : null,
      ]
      : []),
  ].filter(Boolean)

  return [...directory, ...ficha].map(([name, query]) => ({ name, query }))
}

export function formatMeasurement(rows) {
  const lines = []

  for (const row of rows) {
    const last = row.ms.at(-1)

    lines.push(
      `${row.view} · ${row.what} · ${row.ms.map((ms) => `${ms} ms`).join(' / ')}${last > SLOW_THRESHOLD_MS ? '  → MÁS DE 1 s' : ''}`,
    )

    if (row.summary) {
      lines.push(`  ${row.summary}`)
    }
  }

  return lines.join('\n')
}

async function timed(pool, query, runs) {
  const ms = []
  let rows = 0

  for (let run = 0; run < runs; run += 1) {
    const start = performance.now()
    const result = await pool.query(query.text ?? query.sql, query.values ?? query.params)

    ms.push(Math.round(performance.now() - start))
    rows = result.rowCount ?? result.rows.length
  }

  return { ms, rows }
}

async function explain(pool, title, query) {
  const result = await pool.query(`EXPLAIN (ANALYZE, BUFFERS) ${query.text ?? query.sql}`, query.values ?? query.params)

  return [title, ...result.rows.map((row) => `  ${row['QUERY PLAN']}`), '']
}

async function main() {
  const opened = await openReadOnlyPool({ scriptDir: dirname(fileURLToPath(import.meta.url)) })

  if ('code' in opened) {
    return opened.code
  }

  const { pool } = opened

  try {
    const dataCutoff = await loadDataCutoff(pool)

    if (!dataCutoff) {
      console.error('No hay ventas cargadas.')

      return 2
    }

    const period = periodToMeasure(argument('period'), dataCutoff)
    const runs = Math.max(1, Number(argument('runs') ?? 2))
    const views = viewsToMeasure(argument('brands'))
    const calendar = await loadBusinessCalendar(pool)
    const windows = productWindows(period, dataCutoff, calendar)
    const costScope = { mode: 'all' }
    const importId = (await loadLatestImports(pool, ['inventory'])).get('inventory')?.importId ?? null
    const rows = []
    const lines = [`Corte de datos: ${dataCutoff} · periodo ${period}`, '']

    if (!windows.comparison) {
      console.error('El periodo no tiene ventana de comparación.')

      return 2
    }

    // 1. The warehouses of the latest load (which one is the projects warehouse).
    if (importId) {
      const locations = (await pool.query(LOCATIONS_QUERY, [importId])).rows

      lines.push(
        `Almacenes de la última carga de inventario (#${importId}); el de proyectos se reconoce por: ${PRODUCT_RULES.projectsWarehouse.join(' | ')}`,
        ...locations.map((row) => `  ${String(row.location ?? '—').padEnd(32)} ${String(number(row.articles)).padStart(7)} artículos · ${String(number(row.on_hand)).padStart(10)} en mano`),
        '',
      )
    } else {
      lines.push('No hay carga de inventario: la existencia sale "—".', '')
    }

    // 1b. How big the identity is: what a persisted map of it would hold.
    {
      const size = (await pool.query(IDENTITY_SIZE_QUERY, [`${windows.universe.from}-01`, `${windows.series.from}-01`])).rows[0] ?? {}

      lines.push(
        'Tamaño de la identidad (líneas y tuplas distintas marca/Name/código/modelo):',
        `  toda la historia   ${String(number(size.lines_all)).padStart(10)} líneas · ${String(number(size.tuples_all)).padStart(8)} tuplas`,
        `  13 meses           ${String(number(size.lines_13m)).padStart(10)} líneas · ${String(number(size.tuples_13m)).padStart(8)} tuplas   (lo que escanea el directorio)`,
        `  24 meses           ${String(number(size.lines_24m)).padStart(10)} líneas · ${String(number(size.tuples_24m)).padStart(8)} tuplas   (lo que escanea la ficha)`,
        `  productos del maestro: ${number(size.master_products)}`,
        '',
      )
    }

    // 2. The directory (Todas and a PM) and the ficha of the best seller, through the very reads of the endpoints.
    let bestSeller = argument('item') ? normalizeItemKey(argument('item')) : null
    let bestBrand = null

    for (const view of views) {
      const ms = []
      let result = null

      for (let run = 0; run < runs; run += 1) {
        const start = performance.now()

        result = await loadProductDirectory(pool, {
          brandKeys: view.brandKeys, period, cutoff: dataCutoff, calendar, limit: PRODUCT_RULES.pageLimit.default, offset: 0,
        })
        ms.push(Math.round(performance.now() - start))
      }

      const kpis = result?.kpis
      const summary = kpis
        ? `${number(kpis.products)} productos en el universo · ${number(kpis.withSales)} con venta · ${number(kpis.attentionProducts)} requieren atención (agotados con demanda ${number(kpis.outOfStockWithDemand)}, por agotarse ${number(kpis.lowStock)})`
        : null

      rows.push({ view: view.label, what: 'directorio', ms, summary })

      if (view.brandKeys === null && !bestSeller) {
        bestSeller = result?.top10?.[0]?.itemKey ?? null
        bestBrand = result?.top10?.[0]?.brandKey ?? null
      }
    }

    if (bestSeller) {
      for (const view of views) {
        const ms = []
        let ficha = null

        for (let run = 0; run < runs; run += 1) {
          const start = performance.now()

          ficha = await loadProductFicha(pool, {
            itemKey: bestSeller, brandKeys: view.brandKeys, period, cutoff: dataCutoff, calendar, costScope,
          })
          ms.push(Math.round(performance.now() - start))
        }

        rows.push({
          view: view.label,
          what: `ficha de ${bestSeller}`,
          ms,
          summary: ficha ? `${ficha.signals.length} señales · ${ficha.customers.top.length} clientes principales` : 'fuera del alcance de esta vista (404)',
        })
      }
    }

    lines.push(formatMeasurement(rows), '')

    // 3. Each statement apart: which one is the slow one.
    const statementLines = []

    for (const view of views) {
      statementLines.push(`Sentencias · ${view.label}`)

      const identityQuery = bestSeller ? productIdentityQuery(bestSeller, view.brandKeys, windows) : null
      const identity = identityQuery
        ? identityOf((await pool.query(identityQuery.text, identityQuery.values)).rows)
        : null

      for (const { name, query } of statementsToMeasure({ brandKeys: view.brandKeys, windows, itemKey: bestSeller, identity, brandKey: bestBrand, importId, costScope })) {
        const { ms, rows: count } = await timed(pool, query, runs)

        statementLines.push(`  ${name.padEnd(52)} ${ms.map((value) => `${value} ms`).join(' / ')} · ${number(count)} filas${ms.at(-1) > SLOW_THRESHOLD_MS ? '  → MÁS DE 1 s' : ''}`)
      }

      statementLines.push('')
    }

    lines.push(...statementLines)

    if (process.argv.includes('--explain')) {
      for (const view of views) {
        const identityQuery = bestSeller ? productIdentityQuery(bestSeller, view.brandKeys, windows) : null
        const identity = identityQuery
          ? identityOf((await pool.query(identityQuery.text, identityQuery.values)).rows)
          : null

        for (const { name, query } of statementsToMeasure({ brandKeys: view.brandKeys, windows, itemKey: bestSeller, identity, brandKey: bestBrand, importId, costScope })) {
          lines.push(...(await explain(pool, `EXPLAIN · ${view.label} · ${name}`, query)))
        }
      }
    }

    const slow = rows.some((row) => row.ms.at(-1) > SLOW_THRESHOLD_MS)

    lines.push(slow
      ? 'Hay lecturas de más de 1 s: con esta salida (sentencia lenta y su EXPLAIN) se propone la migración 047.'
      : 'Todo queda en 1 s o menos: no hace falta la migración 047.')
    console.log(lines.join('\n'))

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
