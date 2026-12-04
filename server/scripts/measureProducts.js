// PR-001A / PR-001A-HOTFIX3: read-only measure of "Productos" (GET /api/products and GET /api/products/:itemKey) on the REAL data: how long the
// directory takes for "Todas" and for the brands of a PM, how long the ficha of the product with the most sales takes, which statement is the
// slow one and, with --explain, the plan of every statement. It changes nothing.
//
// It does not copy the rules: it calls loadProductDirectory and loadProductFicha (server/services/productsService.js), the very reads of the
// endpoints, so the numbers and the times are the ones of the screen.
//
// Since the migration 047 (persisted identity and aggregates) every read can come from two sources: the LIVE cascade over the sales lines (the
// only one before the 047) and the PERSISTED tables. The output times BOTH on the same data, one after the other, and compares what they
// answer: "resultado IDÉNTICO" (the products and every field of the directory, and the whole ficha) or the differences, field by field. It also
// prints the state of the persisted tables (built from which imports, sizes) and checks the goals of Juan: directory of "Todas" under 1 s and
// ficha under 0.5 s.
//
// Run it from server/, as the application user (it loads server/.env from its own location, forces every connection to be read
// only and checks it with SHOW before it reads):
//
//   node scripts/measureProducts.js                                    # period of the cutoff, "Todas"
//   node scripts/measureProducts.js --period=2026-12 --brands=UNVUNIVIEW,ZKTECO
//   node scripts/measureProducts.js --explain                          # + EXPLAIN (ANALYZE, BUFFERS) of each statement
//   node scripts/measureProducts.js --runs=3                           # repeat each view (the first one warms the cache)
//   node scripts/measureProducts.js --item=IPC-A1                      # the ficha of an article (default: the best seller)
//   node scripts/measureProducts.js --check-config                     # only the configuration
//
// --brands is the list of brand keys of ONE PM (their "Mis marcas"); without it only "Todas" is measured.

import { isDeepStrictEqual } from 'node:util'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'

import { windowRevenueQuery } from '../services/brandsService.js'
import { loadBusinessCalendar } from '../services/businessCalendar.js'
import { loadDataCutoff } from '../services/myDayService.js'
import { inventoryItemRecordsQuery, loadLatestImports } from '../services/myDayAvailabilityService.js'
import { TABLE_SIZES_QUERY } from '../services/productIdentityRefresh.js'
import { PRODUCT_RULES, productWindows } from '../services/productRules.js'
import {
  identityOf,
  identityStatement,
  loadIdentityState,
  loadProductDirectory,
  loadProductFicha,
  lostCustomersOfItemQuery,
  normalizeItemKey,
  productCustomersQuery,
  productFactsAggregateQuery,
  productFactsQuery,
  productIdentityPersistedQuery,
  productIdentityQuery,
  productSeriesQuery,
  productWindowsQuery,
  productYearTotalQuery,
  windowsAreWholeMonths,
} from '../services/productsService.js'
import { openReadOnlyPool } from './lib/readOnlyPool.js'

const argument = (name) => process.argv.find((item) => item.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null

const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/

/** Over this a statement or a read is slow. */
export const SLOW_THRESHOLD_MS = 1000

/** The goals of Juan for "Todas" after the migration 047. */
export const DIRECTORY_GOAL_MS = 1000
export const FICHA_GOAL_MS = 500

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
 * How big the identity is: the lines and the DISTINCT identity tuples (brand, name, code, model) of all the history, of the 13 months that the
 * directory scans and of the 24 months of a ficha. $1 first day of the 13 months, $2 first day of the 24 months.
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

// -- What the persisted tables are and whether they match the live read --------------------------------------------------------------------

const NUMERIC_FIELDS = ['revenue', 'current_rows', 'quantity', 'customers', 'previous_revenue', 'previous_rows', 'demand_units', 'demand_revenue', 'lost_customers']
const EXACT_FIELDS = ['item_code', 'model', 'brand', 'brand_key', 'last_sale', 'in_universe', 'commercial_status', 'description', 'in_master']

/**
 * The rows of the directory statement from two sources, product by product: the answer must be the SAME (the persisted tables only change how
 * it is computed). Amounts compare with a tolerance of half a cent; the rest, exactly. `before` = the live cascade, `after` = the persisted one.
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

/**
 * Two answers (JSON values) field by field, with the path of each difference. Numbers compare with a tolerance of half a cent.
 * `before` = live, `after` = persisted.
 */
export function compareResults(before, after) {
  const different = []
  let compared = 0

  const walk = (left, right, path) => {
    if (typeof left === 'number' && typeof right === 'number') {
      compared += 1

      if (Math.abs(left - right) > 0.005) {
        different.push({ path, before: left, after: right })
      }

      return
    }

    if (Array.isArray(left) && Array.isArray(right)) {
      if (left.length !== right.length) {
        different.push({ path: `${path}.length`, before: left.length, after: right.length })
      }

      for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
        walk(left[index], right[index], `${path}[${index}]`)
      }

      return
    }

    if (left && right && typeof left === 'object' && typeof right === 'object') {
      for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
        walk(left[key], right[key], path ? `${path}.${key}` : key)
      }

      return
    }

    compared += 1

    if (!isDeepStrictEqual(left ?? null, right ?? null)) {
      different.push({ path, before: left ?? null, after: right ?? null })
    }
  }

  walk(JSON.parse(JSON.stringify(before ?? null)), JSON.parse(JSON.stringify(after ?? null)), '')

  return { compared, different, identical: different.length === 0 }
}

/** The state of the persisted tables, for the output. */
export function formatPersistedState(state, sizes = []) {
  const row = state?.row
  const lines = ['Tablas persistidas de la migración 047:']

  if (!row) {
    lines.push('  sin estado: la migración no se ha aplicado o no hay fila de estado; Productos lee la cascada en vivo.')

    return lines.join('\n')
  }

  lines.push(
    `  interruptor            ${row.enabled ? 'encendido' : 'APAGADO (Productos lee la cascada en vivo)'}`,
    `  construidas            ${row.built_at ? `${new Date(row.built_at).toISOString()} en ${number(row.build_ms)} ms` : 'nunca (falta el primer llenado: node scripts/refreshProductIdentity.js)'}`,
    `  importación de ventas  construida con #${row.sales_import_id ?? '—'} · última #${row.latest_sales_import_id ?? '—'}`,
    `  importación de productos  construida con #${row.products_import_id ?? '—'} · última #${row.latest_products_import_id ?? '—'}`,
    `  filas                  ${number(row.identity_rows)} tuplas · ${number(row.day_rows)} por tupla y día · ${number(row.customer_month_rows)} por tupla, cliente y mes`,
    state.fresh
      ? '  → AL DÍA: Productos lee las tablas.'
      : `  → NO están al día (${state.reason}): Productos lee la cascada en vivo.`,
  )

  if (sizes.length > 0) {
    const unit = (bytes) => (Number(bytes) >= 1024 * 1024 ? `${(Number(bytes) / (1024 * 1024)).toFixed(1)} MB` : `${Math.round(Number(bytes) / 1024)} kB`)

    lines.push(`  tamaño en disco        ${sizes.map((item) => `${item.table_name} ${unit(item.bytes)}`).join(' · ')}`)
  }

  return lines.join('\n')
}

/**
 * The live and the persisted read of the same thing: both times, the change, whether the goal is met and whether the answer is the same.
 *
 * @param {{ label: string, live: { ms: number[] }, persisted: { ms: number[] }, comparison: object, goalMs?: number | null }} input
 */
export function formatSourceComparison({ label, live, persisted, comparison, goalMs = null }) {
  const last = (ms) => ms.at(-1)
  const change = last(live.ms) > 0 ? Math.round(((last(persisted.ms) - last(live.ms)) / last(live.ms)) * 100) : 0
  const goal = goalMs === null
    ? ''
    : last(persisted.ms) < goalMs
      ? ` · meta < ${number(goalMs)} ms: CUMPLE ✓`
      : ` · meta < ${number(goalMs)} ms: NO cumple ✗`
  const lines = [
    `  ${label}`,
    `    en vivo     ${live.ms.map((ms) => `${ms} ms`).join(' / ')}`,
    `    persistido  ${persisted.ms.map((ms) => `${ms} ms`).join(' / ')}   (${change > 0 ? '+' : ''}${change} % en la última corrida${goal})`,
  ]

  if (comparison.identical) {
    lines.push(`    resultado IDÉNTICO: ${number(comparison.products ?? comparison.compared)} ${comparison.products === undefined ? 'valores comparados' : 'productos'}, 0 diferencias`)
  } else {
    const items = comparison.different ?? []

    lines.push(`    resultado DISTINTO ✗: ${number(items.length)} diferencias${comparison.onlyBefore ? `, ${number(comparison.onlyBefore.length)} productos solo en vivo, ${number(comparison.onlyAfter.length)} productos solo persistidos` : ''}`)

    for (const item of items.slice(0, 5)) {
      lines.push(`      ${item.key ?? item.path} ${item.field ? `· ${item.field}` : ''}: en vivo ${item.before} · persistido ${item.after}`)
    }
  }

  return lines.join('\n')
}

/** The statements of the directory and of the ficha, by the name they have in the output. */
export const LIVE_FACTS = 'Directorio · ventas por producto canónico, maestro y clientes por recuperar'
export const PERSISTED_FACTS = 'Directorio · los mismos hechos desde los agregados persistidos'
export const LIVE_IDENTITY = 'Ficha · identidad del producto'
export const PERSISTED_IDENTITY = 'Ficha · identidad del producto (persistida)'

/**
 * The statements of the directory and of the ficha, by name: the same builders the reads use. `identity` = the identity tuples of the product
 * of the ficha (productIdentityQuery); without them only the directory and the identity of the product are timed. `persisted` adds the
 * statements that read the persisted tables (only when they are fresh).
 */
export function statementsToMeasure({ brandKeys, windows, itemKey = null, identity = null, brandKey, importId, costScope, persisted = false }) {
  const directory = [
    ['Directorio · identidad (la cascada sobre las tuplas)', identityStatement({
      brandKeys,
      from: `${windows.universe.from}-01`,
      to: windows.comparison.currentTo,
      tail: () => 'SELECT COUNT(*) FROM identity_map',
    })],
    [LIVE_FACTS, productFactsQuery(brandKeys, windows)],
    persisted ? [PERSISTED_FACTS, productFactsAggregateQuery(brandKeys, windows)] : null,
    importId ? ['Directorio · existencia comercial y de proyectos (cargador de Mi día)', inventoryItemRecordsQuery(importId, brandKeys)] : null,
    // PR-001A-HOTFIX2: the total of the period is ALL the sales, the very function of the portfolio of Marcas.
    ['Directorio · venta total del periodo (la de Marcas)', windowRevenueQuery(brandKeys, [
      { key: 'current', dateFrom: windows.comparison.currentFrom, dateTo: windows.comparison.currentTo },
      { key: 'previous', dateFrom: windows.comparison.previousFrom, dateTo: windows.comparison.previousTo },
    ])],
  ].filter(Boolean)
  const ficha = [
    itemKey ? [LIVE_IDENTITY, productIdentityQuery(itemKey, brandKeys, windows)] : null,
    itemKey && persisted ? [PERSISTED_IDENTITY, productIdentityPersistedQuery(itemKey, brandKeys, windows)] : null,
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

/** The verdict against the goals of Juan, from the times of the persisted reads of "Todas" (null = not measured). */
export function formatGoals({ directoryMs, fichaMs }) {
  const verdict = (ms, goal) => (ms === null ? 'no medido (las tablas no están al día)' : `${ms} ms · ${ms < goal ? 'CUMPLE ✓' : 'NO cumple ✗'}`)

  return [
    'Metas de la 047 ("Todas", lectura persistida, última corrida):',
    `  directorio < ${number(DIRECTORY_GOAL_MS)} ms   ${verdict(directoryMs, DIRECTORY_GOAL_MS)}`,
    `  ficha      < ${number(FICHA_GOAL_MS)} ms   ${verdict(fichaMs, FICHA_GOAL_MS)}`,
  ].join('\n')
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

    // 0. The persisted tables: built from which imports, how big, and whether Productos is reading them.
    let state = { row: null, fresh: false, reason: 'no-state' }

    try {
      state = await loadIdentityState(pool)
    } catch {
      // The migration is not applied: the live cascade is the only source.
    }

    let sizes = []

    try {
      sizes = (await pool.query(TABLE_SIZES_QUERY)).rows
    } catch {
      sizes = []
    }

    lines.push(formatPersistedState(state, sizes), '')

    const usePersisted = state.fresh
    const aligned = windowsAreWholeMonths(windows.comparison, dataCutoff)

    if (usePersisted && !aligned) {
      lines.push('El periodo no son meses completos de los datos: el directorio usa la cascada en vivo (la ficha sí lee la identidad persistida).', '')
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

    // 1b. How big the identity is.
    {
      const size = (await pool.query(IDENTITY_SIZE_QUERY, [`${windows.universe.from}-01`, `${windows.series.from}-01`])).rows[0] ?? {}

      lines.push(
        'Tamaño de la identidad (líneas y tuplas distintas marca/Name/código/modelo):',
        `  toda la historia   ${String(number(size.lines_all)).padStart(10)} líneas · ${String(number(size.tuples_all)).padStart(8)} tuplas`,
        `  13 meses           ${String(number(size.lines_13m)).padStart(10)} líneas · ${String(number(size.tuples_13m)).padStart(8)} tuplas   (lo que escanea el directorio en vivo)`,
        `  24 meses           ${String(number(size.lines_24m)).padStart(10)} líneas · ${String(number(size.tuples_24m)).padStart(8)} tuplas   (lo que escanea la ficha en vivo)`,
        `  productos del maestro: ${number(size.master_products)}`,
        '',
      )
    }

    // 2. The directory (Todas and a PM) and the ficha of the best seller, through the very reads of the endpoints, from each source.
    let bestSeller = argument('item') ? normalizeItemKey(argument('item')) : null
    let bestBrand = null
    const sourceLines = []
    const goals = { directoryMs: null, fichaMs: null }
    const sources = usePersisted ? ['live', 'persisted'] : ['live']
    const directoryInput = (view, identitySource) => ({
      brandKeys: view.brandKeys, period, cutoff: dataCutoff, calendar, limit: PRODUCT_RULES.pageLimit.default, offset: 0, identitySource,
    })

    for (const view of views) {
      const measured = {}

      for (const source of sources) {
        // The directory of the persisted source needs whole months; otherwise it IS the live read, and is not timed twice.
        if (source === 'persisted' && !aligned) {
          continue
        }

        const ms = []
        let result = null

        for (let run = 0; run < runs; run += 1) {
          const start = performance.now()

          result = await loadProductDirectory(pool, directoryInput(view, source))
          ms.push(Math.round(performance.now() - start))
        }

        measured[source] = { ms, result }
      }

      const live = measured.live
      const kpis = live.result?.kpis
      const summary = kpis
        ? `${number(kpis.products)} productos en el universo · ${number(kpis.withSales)} con venta · ${number(kpis.attentionProducts)} requieren atención (agotados con demanda ${number(kpis.outOfStockWithDemand)}, por agotarse ${number(kpis.lowStock)})`
        : null

      rows.push({ view: view.label, what: 'directorio (en vivo)', ms: live.ms, summary })

      if (measured.persisted) {
        rows.push({ view: view.label, what: 'directorio (persistido)', ms: measured.persisted.ms })
        sourceLines.push(formatSourceComparison({
          label: `Directorio · ${view.label}`,
          live,
          persisted: measured.persisted,
          // kpis, Top 10 and the page: the whole answer of the endpoint (the freshness of the inventory is a clock, not a figure).
          comparison: compareResults(
            { kpis: live.result?.kpis, top10: live.result?.top10, page: live.result?.page },
            { kpis: measured.persisted.result?.kpis, top10: measured.persisted.result?.top10, page: measured.persisted.result?.page },
          ),
          goalMs: view.brandKeys === null ? DIRECTORY_GOAL_MS : null,
        }))

        if (view.brandKeys === null) {
          goals.directoryMs = measured.persisted.ms.at(-1)
        }
      }

      if (view.brandKeys === null && !bestSeller) {
        bestSeller = live.result?.top10?.[0]?.itemKey ?? null
        bestBrand = live.result?.top10?.[0]?.brandKey ?? null
      }
    }

    if (bestSeller) {
      for (const view of views) {
        const measured = {}

        for (const source of sources) {
          const ms = []
          let ficha = null

          for (let run = 0; run < runs; run += 1) {
            const start = performance.now()

            ficha = await loadProductFicha(pool, {
              itemKey: bestSeller, brandKeys: view.brandKeys, period, cutoff: dataCutoff, calendar, costScope, identitySource: source,
            })
            ms.push(Math.round(performance.now() - start))
          }

          measured[source] = { ms, ficha }
        }

        const live = measured.live

        rows.push({
          view: view.label,
          what: `ficha de ${bestSeller} (en vivo)`,
          ms: live.ms,
          summary: live.ficha ? `${live.ficha.signals.length} señales · ${live.ficha.customers.top.length} clientes principales` : 'fuera del alcance de esta vista (404)',
        })

        if (measured.persisted) {
          rows.push({ view: view.label, what: `ficha de ${bestSeller} (persistida)`, ms: measured.persisted.ms })
          sourceLines.push(formatSourceComparison({
            label: `Ficha de ${bestSeller} · ${view.label}`,
            live,
            persisted: measured.persisted,
            comparison: compareResults(live.ficha, measured.persisted.ficha),
            goalMs: view.brandKeys === null ? FICHA_GOAL_MS : null,
          }))

          if (view.brandKeys === null) {
            goals.fichaMs = measured.persisted.ms.at(-1)
          }
        }
      }
    }

    lines.push(formatMeasurement(rows), '')

    if (sourceLines.length > 0) {
      lines.push('Cascada en vivo contra tablas persistidas (la misma lectura, los mismos datos):', ...sourceLines, '')
    }

    // 3. Each statement apart: which one is the slow one; and the facts of the directory from both sources, product by product.
    const statementLines = []

    for (const view of views) {
      statementLines.push(`Sentencias · ${view.label}`)

      const identityQuery = bestSeller ? productIdentityQuery(bestSeller, view.brandKeys, windows) : null
      const identity = identityQuery
        ? identityOf((await pool.query(identityQuery.text, identityQuery.values)).rows)
        : null

      const timings = new Map()

      for (const { name, query } of statementsToMeasure({ brandKeys: view.brandKeys, windows, itemKey: bestSeller, identity, brandKey: bestBrand, importId, costScope, persisted: usePersisted && aligned })) {
        const { ms, rows: count } = await timed(pool, query, runs)

        timings.set(name, { ms, rows: count })
        statementLines.push(`  ${name.padEnd(64)} ${ms.map((value) => `${value} ms`).join(' / ')} · ${number(count)} filas${ms.at(-1) > SLOW_THRESHOLD_MS ? '  → MÁS DE 1 s' : ''}`)
      }

      if (timings.has(PERSISTED_FACTS)) {
        const before = productFactsQuery(view.brandKeys, windows)
        const after = productFactsAggregateQuery(view.brandKeys, windows)
        const beforeRows = (await pool.query(before.text, before.values)).rows
        const afterRows = (await pool.query(after.text, after.values)).rows

        statementLines.push('', formatSourceComparison({
          label: `Hechos del directorio · ${view.label}`,
          live: timings.get(LIVE_FACTS),
          persisted: timings.get(PERSISTED_FACTS),
          comparison: compareFactsRows(beforeRows, afterRows),
        }))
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

        for (const { name, query } of statementsToMeasure({ brandKeys: view.brandKeys, windows, itemKey: bestSeller, identity, brandKey: bestBrand, importId, costScope, persisted: usePersisted && aligned })) {
          lines.push(...(await explain(pool, `EXPLAIN · ${view.label} · ${name}`, query)))
        }
      }
    }

    if (usePersisted) {
      lines.push(formatGoals(goals))
    } else {
      lines.push(`Las tablas persistidas no están al día (${state.reason}): solo se midió la cascada en vivo. Hace falta el primer llenado: node scripts/refreshProductIdentity.js.`)
    }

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
