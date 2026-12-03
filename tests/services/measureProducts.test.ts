// PR-001A: the read-only measure of Productos (server/scripts/measureProducts.js): the periods and views it measures,
// the statements it times (the same builders as the reads), the 1-second threshold and that it writes nothing.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { EMPTY_CALENDAR } from '../../server/services/businessCalendar.js'
import { productWindows } from '../../server/services/productRules.js'
import { identityOf, productFactsQuery } from '../../server/services/productsService.js'
import {
  IDENTITY_SIZE_QUERY,
  LOCATIONS_QUERY,
  SLOW_THRESHOLD_MS,
  STEP_ZERO_BEFORE,
  compareFactsRows,
  formatStepZero,
  legacyProductFactsQuery,
  formatMeasurement,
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
  const names = (itemKey: string | null) => statementsToMeasure({ brandKeys: ['UNVUNIVIEW'], windows, itemKey, identity: itemKey ? identity : null, brandKey: 'UNVUNIVIEW', importId: 7, costScope: { mode: 'all' } }).map((statement) => statement.name)

  it('the directory: the identity apart, the sales by canonical product and the stock; the ficha adds its identity and its reads', () => {
    expect(names(null)).toEqual([
      'Directorio · identidad (la cascada sobre las tuplas)',
      'Directorio · ventas por producto canónico, maestro y clientes por recuperar',
      'Directorio · ventas por producto canónico (ANTES del Paso 0, referencia)',
      'Directorio · existencia comercial y de proyectos (cargador de Mi día)',
      'Directorio · venta total del periodo (la de Marcas)',
    ])
    expect(names('IPC-A1')).toEqual(expect.arrayContaining(['Ficha · identidad del producto', 'Ficha · 24 meses', 'Ficha · cifras de las ventanas', 'Ficha · clientes de 12 meses', 'Ficha · clientes que dejaron de comprarlo']))
  })

  it('without an inventory load the stock statement is not measured', () => {
    const statements = statementsToMeasure({ brandKeys: null, windows, itemKey: null, identity: null, brandKey: null, importId: null, costScope: { mode: 'all' } })

    expect(statements.map((statement) => statement.name)).not.toContain('Directorio · existencia comercial y de proyectos (cargador de Mi día)')
  })

  it('the statements are the very builders of the reads (same text, same values)', () => {
    const statements = statementsToMeasure({ brandKeys: null, windows, itemKey: null, identity: null, brandKey: null, importId: 7, costScope: { mode: 'all' } })
    const facts = statements.find((statement) => statement.name.startsWith('Directorio · ventas'))!
    const stock = statements.find((statement) => statement.name.startsWith('Directorio · existencia'))!

    expect(facts.query.text).toContain('in_universe')
    expect(facts.query.text).toContain('canonical_sales')
    expect(stock.query.text).toContain('projects_on_hand')
  })

  it('PASO 0: the statement of before is kept as a reference with the same parameters, to time both on the same data', () => {
    const before = legacyProductFactsQuery(['UNVUNIVIEW'], windows)
    const after = productFactsQuery(['UNVUNIVIEW'], windows)
    const text = before.text.replace(/\s+/g, ' ')
    const used = new Set([...before.text.matchAll(/\$(\d+)/g)].map((match) => Number(match[1])))

    // The reference is the old shape: the lines read twice (materialized) and a COUNT(DISTINCT) of customers.
    expect(text).toContain('lost AS (')
    expect(text).toMatch(/COUNT\(DISTINCT NULLIF\(BTRIM\(l\.customer_id\), ''\)\)/)
    expect(text.match(/FROM line l/g)!.length).toBeGreaterThan(1)
    expect(before.values).toEqual(after.values)
    expect(before.values.map((_, index) => index + 1).filter((number) => !used.has(number))).toEqual([])
    expect(STEP_ZERO_BEFORE).toContain('ANTES del Paso 0')
  })

  it('PASO 0: the output says the before and the after of the statement and whether the answer is the same', () => {
    const row = (overrides: Record<string, unknown> = {}) => ({ item_key: 'A', item_code: 'A', model: 'M', brand: 'UNV', brand_key: 'UNV', revenue: 100, current_rows: 2, quantity: 3, customers: 2, previous_revenue: 50, previous_rows: 1, last_sale: '2026-11-20', demand_units: 9, demand_revenue: 90, in_universe: true, commercial_status: 'B', description: null, in_master: true, lost_customers: 1, ...overrides })

    const same = compareFactsRows([row(), row({ item_key: 'B' })], [row({ revenue: 100.004 }), row({ item_key: 'B' })])

    expect(same).toMatchObject({ products: 2, identical: true, different: [], onlyBefore: [], onlyAfter: [] })

    const text = formatStepZero('Todas', { ms: [1700, 1600] }, { ms: [900, 800] }, same)

    expect(text).toContain('Paso 0 · Todas')
    expect(text).toContain('antes   1700 ms / 1600 ms')
    expect(text).toContain('después 900 ms / 800 ms   (-50 % en la última corrida)')
    expect(text).toContain('resultado IDÉNTICO: 2 productos, 0 diferencias')
    expect(text).not.toContain('MÁS DE 1 s')

    // Any field that moves is told, with the product and both values.
    const different = compareFactsRows([row()], [row({ customers: 3, lost_customers: 2 }), row({ item_key: 'C' })])

    expect(different.identical).toBe(false)
    expect(different.different.map((item) => item.field)).toEqual(['customers', 'lost_customers'])
    expect(different.onlyAfter).toEqual(['C'])

    const bad = formatStepZero('Todas', { ms: [1600] }, { ms: [1300] }, different)

    expect(bad).toContain('resultado DISTINTO ✗')
    expect(bad).toContain('A · customers: antes 2 · después 3')
    expect(bad).toContain('todavía MÁS DE 1 s')
  })

  it('PR-001A-HOTFIX2: the total of the period is timed with the very function of the portfolio of Marcas (all the sales, no brand filter in Todas)', () => {
    const statements = statementsToMeasure({ brandKeys: null, windows, itemKey: null, identity: null, brandKey: null, importId: null, costScope: { mode: 'all' } })
    const total = statements.find((statement) => statement.name.startsWith('Directorio · venta total'))!

    expect(total.query.sql).toContain('SUM(revenue) FILTER')
    expect(total.query.sql).not.toContain('brand_key(f.brand)')
    expect(total.query.params).toEqual(expect.arrayContaining(['current', '2026-12-01', 'previous']))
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

  it('PR-001A-HOTFIX2: says how big the identity is (lines and DISTINCT tuples) to size the persisted map of the migration 047', () => {
    const sql = IDENTITY_SIZE_QUERY.replace(/\s+/g, ' ')

    expect(sql).toContain('AS tuples_all')
    expect(sql).toContain('AS tuples_13m')
    expect(sql).toContain('AS tuples_24m')
    expect(sql).toContain('FROM products')
    expect(SOURCE).toContain('Tamaño de la identidad')
  })

  it('proposes the migration 047 only from a measured slow statement, never before', () => {
    expect(SOURCE).toContain('migración 047')
    expect(SOURCE).toContain('no hace falta la migración 047')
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
  })
})
