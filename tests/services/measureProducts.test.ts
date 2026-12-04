// PR-001A / PR-001A-HOTFIX3: the read-only measure of Productos (server/scripts/measureProducts.js): the periods and views it measures,
// the statements it times (the same builders as the reads), the live cascade against the persisted tables of the migration 047 (times, the
// proof that the answer is the same, the goals of Juan) and that it writes nothing.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { EMPTY_CALENDAR } from '../../server/services/businessCalendar.js'
import { productWindows } from '../../server/services/productRules.js'
import { identityOf } from '../../server/services/productsService.js'
import {
  DIRECTORY_GOAL_MS,
  FICHA_GOAL_MS,
  IDENTITY_SIZE_QUERY,
  LIVE_FACTS,
  LOCATIONS_QUERY,
  PERSISTED_FACTS,
  PERSISTED_IDENTITY,
  SLOW_THRESHOLD_MS,
  compareFactsRows,
  compareResults,
  formatGoals,
  formatMeasurement,
  formatPersistedState,
  formatSourceComparison,
  periodToMeasure,
  statementsToMeasure,
  viewsToMeasure,
} from '../../server/scripts/measureProducts.js'

const SOURCE = readFileSync(join(process.cwd(), 'server', 'scripts', 'measureProducts.js'), 'utf8')
const windows = productWindows('2026-12', '2026-12-16', EMPTY_CALENDAR)

describe('PR-001A the measure: period and views', () => {
  it('the period of the cutoff by default; YYYY-MM; anything else fails', () => {
    expect(periodToMeasure(null, '2026-12-03')).toBe('2026-12')
    expect(periodToMeasure('2026-11', '2026-12-03')).toBe('2026-11')
    expect(() => periodToMeasure('all', '2026-12-03')).toThrow('--period debe ser YYYY-MM')
  })

  it('"Todas" always and the brands of a PM when they are given (Mis marcas)', () => {
    expect(viewsToMeasure(null)).toEqual([{ label: 'Todas', brandKeys: null }])
    expect(viewsToMeasure('UNVUNIVIEW, ZKTECO')[1]).toEqual({ label: 'Un PM (UNVUNIVIEW, ZKTECO)', brandKeys: ['UNVUNIVIEW', 'ZKTECO'] })
  })
})

describe('PR-001A the measure times each statement of the directory and of the ficha', () => {
  const identity = identityOf([{ raw_brand: 'UNV (UNIVIEW)', raw_product_name: 'IPC-A1', raw_product_code: 'IPC-A1', raw_model: '' }])
  const names = (itemKey: string | null, persisted = false) => statementsToMeasure({ brandKeys: ['UNVUNIVIEW'], windows, itemKey, identity: itemKey ? identity : null, brandKey: 'UNVUNIVIEW', importId: 7, costScope: { mode: 'all' }, persisted }).map((statement) => statement.name)

  it('the directory: the identity apart, the sales by canonical product and the stock; the ficha adds its identity and its reads', () => {
    expect(names(null)).toEqual([
      'Directorio · identidad (la cascada sobre las tuplas)',
      LIVE_FACTS,
      'Directorio · existencia comercial y de proyectos (cargador de Mi día)',
      'Directorio · venta total del periodo (la de Marcas)',
    ])
    expect(names('IPC-A1')).toEqual(expect.arrayContaining(['Ficha · identidad del producto', 'Ficha · 24 meses', 'Ficha · cifras de las ventanas', 'Ficha · clientes de 12 meses', 'Ficha · clientes que dejaron de comprarlo']))
  })

  it('with fresh persisted tables the facts of the directory and the identity of the ficha are timed from both sources', () => {
    expect(names(null, true)).toContain(PERSISTED_FACTS)
    expect(names('IPC-A1', true)).toContain(PERSISTED_IDENTITY)
    expect(names('IPC-A1')).not.toContain(PERSISTED_IDENTITY)
  })

  it('without an inventory load the stock statement is not measured', () => {
    const statements = statementsToMeasure({ brandKeys: null, windows, itemKey: null, identity: null, brandKey: null, importId: null, costScope: { mode: 'all' } })

    expect(statements.map((statement) => statement.name)).not.toContain('Directorio · existencia comercial y de proyectos (cargador de Mi día)')
  })

  it('the statements are the very builders of the reads (same text, same values)', () => {
    const statements = statementsToMeasure({ brandKeys: null, windows, itemKey: null, identity: null, brandKey: null, importId: 7, costScope: { mode: 'all' }, persisted: true })
    const live = statements.find((statement) => statement.name === LIVE_FACTS)!
    const persisted = statements.find((statement) => statement.name === PERSISTED_FACTS)!
    const stock = statements.find((statement) => statement.name.startsWith('Directorio · existencia'))!

    expect(live.query.text).toContain('in_universe')
    expect(live.query.text).toContain('canonical_sales')
    expect(persisted.query.text).toContain('product_sales_day')
    expect(persisted.query.text).not.toContain('FROM sales_facts')
    expect(stock.query.text).toContain('projects_on_hand')
  })

  it('PR-001A-HOTFIX2: the total of the period is timed with the very function of the portfolio of Marcas (all the sales, no brand filter in Todas)', () => {
    const statements = statementsToMeasure({ brandKeys: null, windows, itemKey: null, identity: null, brandKey: null, importId: null, costScope: { mode: 'all' } })
    const total = statements.find((statement) => statement.name.startsWith('Directorio · venta total'))!

    expect(total.query.sql).toContain('SUM(revenue) FILTER')
    expect(total.query.sql).not.toContain('brand_key(f.brand)')
    expect(total.query.params).toEqual(expect.arrayContaining(['current', '2026-12-01', 'previous']))
  })
})

describe('PR-001A-HOTFIX3 live against persisted: times, goals and the proof that the answer is the same', () => {
  const row = (overrides: Record<string, unknown> = {}) => ({ item_key: 'A', item_code: 'A', model: 'M', brand: 'UNV', brand_key: 'UNV', revenue: 100, current_rows: 2, quantity: 3, customers: 2, previous_revenue: 50, previous_rows: 1, last_sale: '2026-11-20', demand_units: 9, demand_revenue: 90, in_universe: true, commercial_status: 'B', description: null, in_master: true, lost_customers: 1, ...overrides })

  it('the rows of the directory are compared product by product (amounts to half a cent, the rest exactly)', () => {
    const same = compareFactsRows([row(), row({ item_key: 'B' })], [row({ revenue: 100.004 }), row({ item_key: 'B' })])

    expect(same).toMatchObject({ products: 2, identical: true, different: [], onlyBefore: [], onlyAfter: [] })

    const different = compareFactsRows([row()], [row({ customers: 3, lost_customers: 2 }), row({ item_key: 'C' })])

    expect(different.identical).toBe(false)
    expect(different.different.map((item) => item.field)).toEqual(['customers', 'lost_customers'])
    expect(different.onlyAfter).toEqual(['C'])
  })

  it('two whole answers (the directory and the ficha) are compared field by field, with the path of each difference', () => {
    const live = { kpis: { products: 3, revenue: 100 }, page: { rows: [{ itemKey: 'A', revenue: 10, tags: ['x'] }] } }

    expect(compareResults(live, JSON.parse(JSON.stringify(live)))).toMatchObject({ identical: true, different: [] })
    expect(compareResults(live, { ...live, kpis: { products: 3, revenue: 100.003 } }).identical).toBe(true)

    const moved = compareResults(live, { kpis: { products: 4, revenue: 100 }, page: { rows: [{ itemKey: 'A', revenue: 10, tags: ['x', 'y'] }, { itemKey: 'B' }] } })

    expect(moved.identical).toBe(false)
    expect(moved.different.map((item) => item.path)).toEqual(expect.arrayContaining(['kpis.products', 'page.rows.length', 'page.rows[0].tags.length']))
    // A missing field is a difference, not a 0.
    expect(compareResults({ a: 5 }, { a: null }).identical).toBe(false)
  })

  it('says the times of both sources, the change, whether the goal is met and "resultado IDÉNTICO"', () => {
    const text = formatSourceComparison({
      label: 'Directorio · Todas',
      live: { ms: [2100, 1963] },
      persisted: { ms: [700, 640] },
      comparison: compareFactsRows([row(), row({ item_key: 'B' })], [row(), row({ item_key: 'B' })]),
      goalMs: DIRECTORY_GOAL_MS,
    })

    expect(text).toContain('Directorio · Todas')
    expect(text).toContain('en vivo     2100 ms / 1963 ms')
    expect(text).toContain('persistido  700 ms / 640 ms   (-67 % en la última corrida · meta < 1,000 ms: CUMPLE ✓)')
    expect(text).toContain('resultado IDÉNTICO: 2 productos, 0 diferencias')

    const whole = formatSourceComparison({ label: 'Ficha', live: { ms: [1000] }, persisted: { ms: [450] }, comparison: compareResults({ a: 1 }, { a: 1 }), goalMs: FICHA_GOAL_MS })

    expect(whole).toContain('resultado IDÉNTICO: 1 valores comparados, 0 diferencias')
    expect(whole).toContain('CUMPLE ✓')
  })

  it('a difference is told with its product and both values, and a missed goal says so', () => {
    const text = formatSourceComparison({
      label: 'Directorio · Todas',
      live: { ms: [1600] },
      persisted: { ms: [1300] },
      comparison: compareFactsRows([row()], [row({ customers: 3 }), row({ item_key: 'C' })]),
      goalMs: DIRECTORY_GOAL_MS,
    })

    expect(text).toContain('resultado DISTINTO ✗')
    expect(text).toContain('A · customers: en vivo 2 · persistido 3')
    expect(text).toContain('1 productos solo persistidos')
    expect(text).toContain('NO cumple ✗')
  })

  it('the goals of Juan: Todas directory under 1 s and ficha under 0.5 s', () => {
    expect(DIRECTORY_GOAL_MS).toBe(1000)
    expect(FICHA_GOAL_MS).toBe(500)
    expect(formatGoals({ directoryMs: 640, fichaMs: 420 })).toContain('directorio < 1,000 ms   640 ms · CUMPLE ✓')
    expect(formatGoals({ directoryMs: 1200, fichaMs: 620 })).toContain('NO cumple ✗')
    expect(formatGoals({ directoryMs: null, fichaMs: null })).toContain('no medido')
  })

  it('prints the state of the persisted tables: switch, from which imports, rows, sizes, and why they are not used', () => {
    const state = {
      fresh: true,
      reason: 'fresh',
      row: { enabled: true, built_at: '2026-12-10T08:00:00Z', build_ms: 6100, sales_import_id: 41, latest_sales_import_id: 41, products_import_id: 12, latest_products_import_id: 12, identity_rows: 9000, day_rows: 400000, customer_month_rows: 250000 },
    }
    const text = formatPersistedState(state, [{ table_name: 'product_sales_day', bytes: 41_943_040 }])

    expect(text).toContain('construidas            2026-12-10T08:00:00.000Z en 6,100 ms')
    expect(text).toContain('construida con #41 · última #41')
    expect(text).toContain('9,000 tuplas · 400,000 por tupla y día · 250,000 por tupla, cliente y mes')
    expect(text).toContain('product_sales_day 40.0 MB')
    expect(text).toContain('AL DÍA')
    expect(formatPersistedState({ ...state, fresh: false, reason: 'sales-import-changed' })).toContain('NO están al día (sales-import-changed)')
    expect(formatPersistedState({ fresh: false, reason: 'no-state', row: null })).toContain('la migración no se ha aplicado')
    expect(formatPersistedState({ ...state, row: { ...state.row, built_at: null } })).toContain('falta el primer llenado')
  })
})

describe('PR-001A the measure prints the times and flags what passes a second', () => {
  it('prints each view and statement with its runs, and marks the last run over 1 s', () => {
    expect(SLOW_THRESHOLD_MS).toBe(1000)

    const text = formatMeasurement([
      { view: 'Todas', what: 'directorio', ms: [1500, 900], summary: '3 productos' },
      { view: 'Todas', what: 'ficha de IPC-A1', ms: [200, 1200] },
    ])

    expect(text).toContain('Todas · directorio · 1500 ms / 900 ms')
    expect(text).not.toMatch(/directorio · 1500 ms \/ 900 ms\s*→/)
    expect(text).toContain('Todas · ficha de IPC-A1 · 200 ms / 1200 ms  → MÁS DE 1 s')
    expect(text).toContain('3 productos')
  })

  it('lists the warehouses of the latest inventory load with the stock each holds', () => {
    expect(LOCATIONS_QUERY).toContain('FROM inventory_snapshots')
    expect(LOCATIONS_QUERY).toContain('GROUP BY location')
  })

  it('says how big the identity is (lines and DISTINCT tuples), to compare with what the persisted tables hold', () => {
    const sql = IDENTITY_SIZE_QUERY.replace(/\s+/g, ' ')

    expect(sql).toContain('AS tuples_all')
    expect(sql).toContain('AS tuples_13m')
    expect(sql).toContain('AS tuples_24m')
    expect(sql).toContain('FROM products')
    expect(SOURCE).toContain('Tamaño de la identidad')
  })

  it('without fresh tables it says that the first fill is missing instead of inventing a comparison', () => {
    expect(SOURCE).toContain('node scripts/refreshProductIdentity.js')
    expect(SOURCE).toContain('solo se midió la cascada en vivo')
  })
})

describe('PR-001A the measure is read only and has no copy of the rules', () => {
  it('opens the database with the shared read-only opener and never imports the pool itself', () => {
    expect(SOURCE).toContain('openReadOnlyPool')
    expect(SOURCE).not.toMatch(/from '\.\.\/db\/pool\.js'/)
  })

  it('writes nothing (EXPLAIN ANALYZE of SELECTs only) and the numbers come from the reads of the endpoints', () => {
    expect(SOURCE).not.toMatch(/\b(INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|CREATE\s+(TABLE|INDEX|VIEW)|DROP\s+|ALTER\s+TABLE|TRUNCATE)\b/i)
    expect(SOURCE).toContain('loadProductDirectory')
    expect(SOURCE).toContain('loadProductFicha')
    expect(SOURCE).toContain('productFactsQuery')
    expect(SOURCE).toContain('productFactsAggregateQuery')
  })

  it('the pre-047 reference statement was removed once the persisted read replaced it', () => {
    expect(SOURCE).not.toContain('legacyProductFactsQuery')
    expect(SOURCE).not.toContain('STEP_ZERO')
  })
})
