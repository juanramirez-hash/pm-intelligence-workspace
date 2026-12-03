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
import { monthEnd } from '../services/metricPeriods.js'
import { PRODUCT_RULES, productWindows } from '../services/productRules.js'
import { normalizeSql } from '../services/salesAnalyticsService.js'
import {
  identityOf,
  LINE_JOIN,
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

// -- The directory statement BEFORE the Paso 0 (the one of PR-001A-HOTFIX1), kept ONLY to time and compare it with the current one ----------
// It reads the lines twice (the `line` CTE is read by `agg` and by `lost`, so it is materialized) and counts the customers with
// COUNT(DISTINCT). It is not used by any endpoint: delete it once the Paso 0 is accepted.

const legacyLoss = (windows) => ({
  baseFrom: `${windows.loss.baseFrom}-01`,
  baseTo: monthEnd(windows.loss.baseTo),
  inactiveFrom: `${windows.loss.inactiveFrom}-01`,
  inactiveTo: monthEnd(windows.loss.inactiveTo),
})

const HAS_CUSTOMER = (column) => `NULLIF(BTRIM(${column}), '') IS NOT NULL`

const NOT_MANUFACTURER = (line) => `NOT EXISTS (
            SELECT 1 FROM brand_manufacturer_customers x
             WHERE x.customer_id = ${line}.customer_id AND (x.brand_key IS NULL OR x.brand_key = brand_key(${line}.brand)))`

export function legacyProductFactsQuery(brandKeys, windows) {
  const comparison = windows.comparison
  const demand = windows.demand
  const universeFrom = `${windows.universe.from}-01`
  const scanFrom = [comparison.previousFrom, universeFrom, demand?.from].filter(Boolean).sort()[0]
  const scanTo = [comparison.currentTo, demand?.to].filter(Boolean).sort().at(-1)

  return identityStatement({
    brandKeys,
    from: scanFrom,
    to: scanTo,
    tail: ({ push, lineFilter }) => {
      const currentFrom = push(comparison.currentFrom)
      const currentTo = push(comparison.currentTo)
      const previousFrom = push(comparison.previousFrom)
      const previousTo = push(comparison.previousTo)
      const universe = push(universeFrom)
      const demandFrom = push(demand?.from ?? comparison.currentFrom)
      const demandTo = push(demand?.to ?? comparison.currentTo)
      const current = `l.sale_date BETWEEN ${currentFrom}::DATE AND ${currentTo}::DATE`
      const dates = windows.loss ? legacyLoss(windows) : null
      const lostCte = dates
        ? (() => {
          const baseFrom = push(dates.baseFrom)
          const baseTo = push(dates.baseTo)
          const inactiveFrom = push(dates.inactiveFrom)
          const inactiveTo = push(dates.inactiveTo)
          const minimum = push(PRODUCT_RULES.minimumListedAmount)

          return `lost AS (
        SELECT q.item_key, COUNT(*) AS customers
          FROM (
            SELECT l.product_id AS item_key, l.customer_id
              FROM line l
             WHERE l.sale_date BETWEEN ${baseFrom}::DATE AND ${inactiveTo}::DATE
               AND ${HAS_CUSTOMER('l.customer_id')}
               AND ${NOT_MANUFACTURER('l')}
             GROUP BY l.product_id, l.customer_id
            HAVING SUM(l.revenue) FILTER (WHERE l.sale_date BETWEEN ${baseFrom}::DATE AND ${baseTo}::DATE) >= ${minimum}
               AND COUNT(*) FILTER (WHERE l.sale_date BETWEEN ${inactiveFrom}::DATE AND ${inactiveTo}::DATE) = 0) q
         GROUP BY q.item_key)`
        })()
        : 'lost AS (SELECT NULL::TEXT AS item_key, 0::BIGINT AS customers WHERE FALSE)'

      return `,
      line AS (
        SELECT m.product_id, f.sale_date, f.revenue, f.quantity, f.customer_id, f.brand,
               f.product_name, f.product_code, f.model
          FROM sales_facts f
          ${LINE_JOIN}
         WHERE ${lineFilter}),
      agg AS (
        SELECT l.product_id AS item_key,
               MIN(NULLIF(BTRIM(l.product_name), '')) AS line_name,
               MIN(NULLIF(BTRIM(l.product_code), '')) AS line_code,
               MAX(NULLIF(BTRIM(l.model), '')) AS line_model,
               MAX(l.brand) AS line_brand,
               COALESCE(SUM(l.revenue) FILTER (WHERE ${current}), 0) AS revenue,
               COUNT(*) FILTER (WHERE ${current}) AS current_rows,
               COALESCE(SUM(l.quantity) FILTER (WHERE ${current}), 0) AS quantity,
               COUNT(DISTINCT NULLIF(BTRIM(l.customer_id), '')) FILTER (WHERE ${current}) AS customers,
               COALESCE(SUM(l.revenue) FILTER (WHERE l.sale_date BETWEEN ${previousFrom}::DATE AND ${previousTo}::DATE), 0) AS previous_revenue,
               COUNT(*) FILTER (WHERE l.sale_date BETWEEN ${previousFrom}::DATE AND ${previousTo}::DATE) AS previous_rows,
               MAX(l.sale_date) FILTER (WHERE l.revenue > 0 AND l.sale_date <= ${currentTo}::DATE)::TEXT AS last_sale,
               COALESCE(SUM(l.quantity) FILTER (WHERE l.sale_date BETWEEN ${demandFrom}::DATE AND ${demandTo}::DATE), 0) AS demand_units,
               COALESCE(SUM(l.revenue) FILTER (WHERE l.sale_date BETWEEN ${demandFrom}::DATE AND ${demandTo}::DATE), 0) AS demand_revenue,
               COALESCE(BOOL_OR(l.revenue > 0 AND l.sale_date BETWEEN ${universe}::DATE AND ${currentTo}::DATE), FALSE) AS in_universe
          FROM line l
         GROUP BY l.product_id),
      master_info AS (
        SELECT x.name_key,
               MAX(x.name) AS name,
               MAX(x.brand) AS brand,
               MAX(NULLIF(BTRIM(x.model), '')) AS model,
               MAX(NULLIF(BTRIM(x.description), '')) AS description,
               MAX(NULLIF(BTRIM(x.commercial_status), '')) AS commercial_status
          FROM (SELECT p.name, p.brand, p.model, p.description, p.commercial_status, ${normalizeSql('p.name')} AS name_key
                  FROM products p) x
         WHERE x.name_key IS NOT NULL
         GROUP BY x.name_key),
      ${lostCte}
      SELECT agg.item_key,
             COALESCE(master_info.name, agg.line_name, agg.line_code, agg.line_model) AS item_code,
             COALESCE(master_info.model, agg.line_model) AS model,
             COALESCE(master_info.brand, agg.line_brand) AS brand,
             brand_key(COALESCE(master_info.brand, agg.line_brand)) AS brand_key,
             agg.revenue, agg.current_rows, agg.quantity, agg.customers, agg.previous_revenue, agg.previous_rows,
             agg.last_sale, agg.demand_units, agg.demand_revenue, agg.in_universe,
             master_info.commercial_status, master_info.description,
             (master_info.name_key IS NOT NULL) AS in_master,
             COALESCE(lost.customers, 0) AS lost_customers
        FROM agg
        LEFT JOIN master_info ON master_info.name_key = agg.item_key
        LEFT JOIN lost ON lost.item_key = agg.item_key`
    },
  })
}

/** The two statements of the Paso 0, by the name they have in the output. */
export const STEP_ZERO_BEFORE = 'Directorio · ventas por producto canónico (ANTES del Paso 0, referencia)'
export const STEP_ZERO_AFTER = 'Directorio · ventas por producto canónico, maestro y clientes por recuperar'

const NUMERIC_FIELDS = ['revenue', 'current_rows', 'quantity', 'customers', 'previous_revenue', 'previous_rows', 'demand_units', 'demand_revenue', 'lost_customers']
const EXACT_FIELDS = ['item_code', 'model', 'brand', 'brand_key', 'last_sale', 'in_universe', 'commercial_status', 'description', 'in_master']

/**
 * The rows of the directory statement before and after the Paso 0, product by product: the answer must be the SAME (the Paso 0 only
 * changes how it is computed). Amounts compare with a tolerance of half a cent; the rest, exactly.
 */
export function compareFactsRows(before, after) {
  const byKey = (rows) => new Map(rows.map((row) => [row.item_key, row]))
  const left = byKey(before)
  const right = byKey(after)
  const different = []

  for (const [key, row] of left) {
    const other = right.get(key)

    if (!other) {
      continue
    }

    for (const field of NUMERIC_FIELDS) {
      if (Math.abs(Number(row[field] ?? 0) - Number(other[field] ?? 0)) > 0.005) {
        different.push({ key, field, before: Number(row[field] ?? 0), after: Number(other[field] ?? 0) })
      }
    }

    for (const field of EXACT_FIELDS) {
      if ((row[field] ?? null) !== (other[field] ?? null)) {
        different.push({ key, field, before: row[field] ?? null, after: other[field] ?? null })
      }
    }
  }

  const onlyBefore = [...left.keys()].filter((key) => !right.has(key))
  const onlyAfter = [...right.keys()].filter((key) => !left.has(key))

  return {
    products: new Set([...left.keys(), ...right.keys()]).size,
    onlyBefore,
    onlyAfter,
    different,
    identical: onlyBefore.length === 0 && onlyAfter.length === 0 && different.length === 0,
  }
}

/** The before and after of the Paso 0 for one view: the times of the last run, the change and whether the answer is the same. */
export function formatStepZero(view, before, after, comparison) {
  const last = (ms) => ms.at(-1)
  const change = last(before.ms) > 0 ? Math.round(((last(after.ms) - last(before.ms)) / last(before.ms)) * 100) : 0
  const lines = [
    `  Paso 0 · ${view}`,
    `    antes   ${before.ms.map((ms) => `${ms} ms`).join(' / ')}`,
    `    después ${after.ms.map((ms) => `${ms} ms`).join(' / ')}   (${change > 0 ? '+' : ''}${change} % en la última corrida${last(after.ms) > SLOW_THRESHOLD_MS ? ' · todavía MÁS DE 1 s' : ''})`,
    comparison.identical
      ? `    resultado IDÉNTICO: ${number(comparison.products)} productos, 0 diferencias`
      : `    resultado DISTINTO ✗: ${number(comparison.different.length)} campos distintos, ${number(comparison.onlyBefore.length)} productos solo antes, ${number(comparison.onlyAfter.length)} solo después`,
  ]

  for (const item of comparison.different.slice(0, 5)) {
    lines.push(`      ${item.key} · ${item.field}: antes ${item.before} · después ${item.after}`)
  }

  return lines.join('\n')
}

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
    [STEP_ZERO_AFTER, productFactsQuery(brandKeys, windows)],
    [STEP_ZERO_BEFORE, legacyProductFactsQuery(brandKeys, windows)],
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

      const timings = new Map()

      for (const { name, query } of statementsToMeasure({ brandKeys: view.brandKeys, windows, itemKey: bestSeller, identity, brandKey: bestBrand, importId, costScope })) {
        const { ms, rows: count } = await timed(pool, query, runs)

        timings.set(name, { ms, rows: count })
        statementLines.push(`  ${name.padEnd(52)} ${ms.map((value) => `${value} ms`).join(' / ')} · ${number(count)} filas${ms.at(-1) > SLOW_THRESHOLD_MS ? '  → MÁS DE 1 s' : ''}`)
      }

      // The Paso 0: the same statement before and after, on the same data, and the proof that the answer did not change.
      if (timings.has(STEP_ZERO_BEFORE) && timings.has(STEP_ZERO_AFTER)) {
        const before = legacyProductFactsQuery(view.brandKeys, windows)
        const after = productFactsQuery(view.brandKeys, windows)
        const beforeRows = (await pool.query(before.text, before.values)).rows
        const afterRows = (await pool.query(after.text, after.values)).rows

        statementLines.push('', formatStepZero(view.label, timings.get(STEP_ZERO_BEFORE), timings.get(STEP_ZERO_AFTER), compareFactsRows(beforeRows, afterRows)))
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
