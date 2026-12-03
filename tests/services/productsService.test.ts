// PR-001A / PR-001A-HOTFIX1: the reads of "Productos" (server/services/productsService.js) with a fake pool that answers by the
// text of the SQL: the identity of the products (the ONE cascade of the browser that salesAnalyticsService has in SQL), the
// universe of the directory (12 months of sales + the stock of the latest load), the commercial stock (the warehouse of the
// projects apart, read by the loaders of Mi día), the SQL (brand scope of the lines, no profit in the directory, exclusions,
// minimum amount, the cost rule of the series) and the ficha (stock by branch, customers with their real sale, signals).

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { EMPTY_CALENDAR } from '../../server/services/businessCalendar.js'
import {
  identityOf,
  identityStatement,
  inventoryBranchesQuery,
  inventoryItemQuery,
  loadProductDirectory,
  loadProductFicha,
  lostCustomersOfItemQuery,
  mergeDirectoryFacts,
  normalizeItemKey,
  ownerScopeKeys,
  productCustomersQuery,
  productFactsQuery,
  productIdentityQuery,
  productSeriesQuery,
  productWindowsQuery,
  productYearTotalQuery,
  referenceStockQuery,
} from '../../server/services/productsService.js'
import { PRODUCT_RULES, productWindows } from '../../server/services/productRules.js'

const CUTOFF = '2026-12-10'
const PERIOD = '2026-12'
const windows = productWindows(PERIOD, CUTOFF, EMPTY_CALENDAR)
const flat = (sql: string) => sql.replace(/\s+/g, ' ')
const SOURCE = readFileSync(join(process.cwd(), 'server', 'services', 'productsService.js'), 'utf8')

type Handler = { match: (sql: string) => boolean, rows: Array<Record<string, unknown>> | ((values: unknown[]) => Array<Record<string, unknown>>) }

function fakePool(handlers: Handler[]) {
  const calls: Array<{ sql: string, values: unknown[] }> = []

  return {
    calls,
    async query(sql: string, values: unknown[] = []) {
      const text = flat(sql)

      calls.push({ sql: text, values })

      const handler = handlers.find((item) => item.match(text))

      if (!handler) {
        return { rows: [] }
      }

      return { rows: typeof handler.rows === 'function' ? handler.rows(values) : handler.rows }
    },
  }
}

const has = (...parts: string[]) => (sql: string) => parts.every((part) => sql.includes(part))

/** Every $n up to the number of values is used, and none above it (a parameter without use is a PostgreSQL error). */
function placeholdersAreConsistent(query: { text: string, values: unknown[] }) {
  const used = new Set([...query.text.matchAll(/\$(\d+)/g)].map((match) => Number(match[1])))
  const unused = query.values.map((_, index) => index + 1).filter((number) => !used.has(number))
  const above = [...used].filter((number) => number > query.values.length)

  return { unused, above }
}

const inventoryHandlers = (items: Array<Record<string, unknown>>): Handler[] => [
  { match: has('FROM data_imports'), rows: [{ dataset_type: 'inventory', id: 7, uploaded_at: '2026-12-09T10:00:00Z' }] },
  { match: has('AS item_records'), rows: [{ item_records: items.length, item_records_with_positions: items.length, item_records_with_status: items.length, position_articles: items.length, positions_have_status: true }] },
  { match: has('FROM inventory_items', 'AS projects_on_hand', 'items.total_on_hand'), rows: items },
]

const item = (key: string, overrides: Record<string, unknown> = {}) => ({
  item_key: key,
  item_code: key,
  brand: 'UNV (UNIVIEW)',
  brand_key: 'UNVUNIVIEW',
  catalog_status: 'DE LINEA',
  last_sale_date: null,
  on_hand: 0,
  projects_on_hand: 0,
  total_on_hand: 0,
  on_order: 0,
  positions: 1,
  ...overrides,
})

const sale = (key: string, overrides: Record<string, unknown> = {}) => ({
  item_key: key,
  item_code: key,
  model: `Modelo ${key}`,
  brand: 'UNV (UNIVIEW)',
  brand_key: 'UNVUNIVIEW',
  revenue: 1000,
  current_rows: 2,
  quantity: 10,
  customers: 2,
  previous_revenue: 1000,
  previous_rows: 2,
  last_sale: '2026-12-05',
  demand_units: 0,
  demand_revenue: 0,
  in_universe: true,
  commercial_status: 'B',
  description: `Descripción ${key}`,
  in_master: true,
  lost_customers: 0,
  ...overrides,
})

describe('PR-001A-HOTFIX1 the identity is the ONE cascade of the browser (no third copy)', () => {
  const facts = productFactsQuery(['UNVUNIVIEW'], windows)
  const sql = flat(facts.text)

  it('reads through buildProductIdentityCtes: Name -> code -> brand + model, the master brand, SALES:: per brand for the unlisted', () => {
    for (const part of ['product_name_index', 'product_code_index', 'product_brand_model_index', 'canonical_sales', "'SALES::'", "'AMBIGUOUS::'", 'sales_fallback_owner_candidates']) {
      expect(sql, part).toContain(part)
    }

    // The cascade runs on the DISTINCT identity tuples of the lines, not on every line.
    expect(sql).toContain('GROUP BY COALESCE(f.brand, \'\'), COALESCE(f.product_name, \'\'), COALESCE(f.product_code, \'\'), COALESCE(f.model, \'\')')
    expect(sql).toContain('identity_map AS (')
  })

  it('productsService has no copy of the cascade: it never decides a match by itself', () => {
    const code = SOURCE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

    expect(code).toContain("from './salesAnalyticsService.js'")
    expect(code).toContain('buildProductIdentityCtes')
    expect(code).not.toMatch(/matched_by_name|ambiguous_name|historical_unlisted|product_name_index|name_candidate_count/)
  })

  it('the lines join back to their canonical product by the raw tuple (NULL and empty are the same tuple)', () => {
    expect(sql).toContain("JOIN identity_map m ON m.raw_brand = COALESCE(f.brand, '') AND m.raw_product_name = COALESCE(f.product_name, '') AND m.raw_product_code = COALESCE(f.product_code, '') AND m.raw_model = COALESCE(f.model, '')")
  })

  it('the unlisted names of the same Name in two brands are two products (the owner keeps the bare Name): the ids come from the cascade', () => {
    // COSTO DE ENVIO sold under many brands: the first one owns "COSTO DE ENVIO", the others are SALES::BRAND::COSTO DE ENVIO.
    expect(sql).toContain("'SALES::' || reconciled.brand_id || '::'")
    expect(sql).toContain('owner.brand_id = reconciled.brand_id')
  })

  it('a product of the master takes the master brand, model, description and A-E status; an unlisted one keeps the line brand', () => {
    expect(sql).toContain('COALESCE(master_info.brand, agg.line_brand) AS brand')
    expect(sql).toContain('brand_key(COALESCE(master_info.brand, agg.line_brand)) AS brand_key')
    expect(sql).toContain('COALESCE(master_info.model, agg.line_model) AS model')
    expect(sql).toContain('master_info.commercial_status')
    expect(sql).toContain('master_info.description')
  })

  it('the scope of a view is the sales LINES of its brands (the same rows as /api/data/sales); Todas has no brand filter', () => {
    expect(sql).toContain('brand_key(f.brand) = ANY($1::TEXT[])')
    expect(facts.values[0]).toEqual(['UNVUNIVIEW'])
    expect(flat(productFactsQuery(null, windows).text)).not.toContain('brand_key(f.brand) = ANY')
    // A line without brand is not a sale of any brand (as in the browser).
    expect(sql).toContain("NULLIF(BTRIM(f.brand), '') IS NOT NULL")
  })

  it('the owners of the unlisted names use the persisted candidates of the scope, with the alias of Streamax; Todas has none', () => {
    expect(facts.values[1]).toEqual(['UNVUNIVIEW'])
    expect(ownerScopeKeys(['STREAMAXMERIVA', 'UNVUNIVIEW'])).toEqual(['STREAMAXMERIVA', 'MERIVATECHNOLOGYSTREAMAX', 'UNVUNIVIEW'])
    expect(sql).toContain('candidate.scope_brand_key = ANY($2::TEXT[])')

    const all = flat(productFactsQuery(null, windows).text)

    expect(all).toContain('FROM public.sales_fallback_owner_candidates')
    expect(all).not.toContain('candidate.scope_brand_key =')
  })

  it('the statement of the identity is reusable: the tail only adds what it reads', () => {
    const statement = identityStatement({ brandKeys: null, from: '2026-01-01', to: '2026-12-10', tail: () => 'SELECT COUNT(*) FROM identity_map' })

    expect(flat(statement.text)).toMatch(/identity_map AS \( SELECT raw_brand, raw_product_name, raw_product_code, raw_model, product_id FROM canonical_sales WHERE product_id IS NOT NULL \) SELECT COUNT\(\*\) FROM identity_map$/)
    expect(statement.values).toEqual(['2026-01-01', '2026-12-10'])
  })
})

describe('PR-001A the SQL of the directory', () => {
  const facts = productFactsQuery(['UNVUNIVIEW'], windows)
  const sql = flat(facts.text)

  it('never reads the profit or the cost', () => {
    // The shared cascade carries gross_profit only as an EMPTY column of the identity tuples (NULL::NUMERIC) and in a CTE the
    // directory never uses; everything the directory reads (from the lines on) has no profit, cost or margin.
    const reads = sql.slice(sql.indexOf('line AS ('))

    expect(sql).toContain('NULL::NUMERIC AS gross_profit')
    expect(reads).not.toMatch(/gross_profit|unit_cost|inventory_value|margin/i)
  })

  it('the windows: the period, the comparable one, the 12-month universe, the 3 months of demand and "por recuperar"', () => {
    expect(facts.values).toEqual(expect.arrayContaining(['2026-12-01', '2026-12-10', '2026-11-01', '2026-11-11', windows.demand!.from, windows.demand!.to]))
    // The scan covers from the earliest date to the latest one.
    expect(facts.values[2]).toBe('2026-01-01')
    expect(facts.values[3]).toBe('2026-12-10')
  })

  it('"por recuperar": no manufacturers nor generic accounts, the minimum amount per customer, no sale in the 2 complete months', () => {
    expect(sql).toContain('brand_manufacturer_customers')
    expect(sql).toContain('x.brand_key IS NULL OR x.brand_key = brand_key(f.brand)')
    // The lines of a manufacturer or of a generic account do not count in the base nor in the inactive months.
    expect(sql).toContain('SUM(l.revenue) FILTER (WHERE NOT l.excluded AND l.sale_date BETWEEN')
    expect(sql).toContain('COUNT(*) FILTER (WHERE NOT l.excluded AND l.sale_date BETWEEN')
    // A customer to recover: a base sale of the minimum and no sale (not excluded) in the 2 complete months.
    expect(sql).toMatch(/COUNT\(\*\) FILTER \(WHERE p\.customer_id IS NOT NULL AND p\.base_revenue >= \$\d+ AND p\.inactive_rows = 0\) AS lost_customers/)
    expect(facts.values).toEqual(expect.arrayContaining(['2026-09-01', '2026-09-30', '2026-10-01', '2026-11-30', PRODUCT_RULES.minimumListedAmount]))
    expect(PRODUCT_RULES.minimumListedAmount).toBe(1000)
  })

  it('without a "por recuperar" window the read has no customers to recover and nothing breaks', () => {
    const noLoss = productFactsQuery(['UNVUNIVIEW'], { ...windows, loss: null })
    const text = flat(noLoss.text)

    expect(text).toContain('0::BIGINT AS lost_customers')
    expect(text).toContain('NULL::NUMERIC AS base_revenue')
    expect(text).not.toContain('brand_manufacturer_customers')
    expect(placeholdersAreConsistent(noLoss)).toEqual({ unused: [], above: [] })
  })

  it('PASO 0: the lines are read ONCE (product x customer pairs), the customers are a count of pairs, not a COUNT(DISTINCT)', () => {
    // "FROM line l" only in the pair CTE: line is read by ONE CTE, so it is not materialized (before it was read by agg and by lost).
    expect(sql.match(/FROM line l/g)).toHaveLength(1)
    expect(sql).toContain('pair AS (')
    expect(sql).toContain('GROUP BY l.product_id, l.customer_id')
    expect(sql).toContain('FROM pair p GROUP BY p.product_id')
    expect(sql).not.toContain('lost AS (')
    expect(sql).not.toMatch(/COUNT\(DISTINCT/)
    // The customers of the period: the pairs with a sale in it.
    expect(sql).toContain('COUNT(*) FILTER (WHERE p.customer_id IS NOT NULL AND p.current_rows > 0) AS customers')
  })

  it('PASO 0: the answer has the same columns as before (the rules and the merge read them unchanged)', () => {
    for (const column of ['item_key', 'item_code', 'model', 'brand', 'brand_key', 'revenue', 'current_rows', 'quantity', 'customers', 'previous_revenue', 'previous_rows', 'last_sale', 'demand_units', 'demand_revenue', 'in_universe', 'commercial_status', 'description', 'in_master', 'lost_customers']) {
      expect(sql, column).toMatch(new RegExp(`(agg\\.${column}|AS ${column}|master_info\\.${column})`))
    }
  })

  it('every statement has a consistent set of parameters (PostgreSQL refuses an unused one)', () => {
    const identity = identityOf([{ raw_brand: 'UNV', raw_product_name: 'A', raw_product_code: '', raw_model: 'M' }])
    const statements = [
      productFactsQuery(['UNVUNIVIEW'], windows),
      productFactsQuery(null, windows),
      productIdentityQuery('A', ['UNVUNIVIEW'], windows),
      productIdentityQuery('A', null, windows),
      productSeriesQuery(identity, ['UNVUNIVIEW'], windows, { mode: 'assigned', brandKeys: ['UNVUNIVIEW'] }),
      productSeriesQuery(identity, null, windows, { mode: 'all' }),
      productSeriesQuery(identity, null, windows, { mode: 'none' }),
      productWindowsQuery(identity, null, windows),
      productCustomersQuery(identity, ['UNVUNIVIEW'], windows, 'UNVUNIVIEW'),
      productYearTotalQuery(identity, null, windows),
      lostCustomersOfItemQuery(identity, ['UNVUNIVIEW'], windows),
    ]

    for (const [index, statement] of statements.entries()) {
      expect(placeholdersAreConsistent(statement), `statement ${index}`).toEqual({ unused: [], above: [] })
    }
  })
})

describe('PR-001A the universe of the directory', () => {
  const pool = (extra: Handler[] = []) => fakePool([
    ...inventoryHandlers([
      item('IPC-A1', { on_hand: 100, projects_on_hand: 20, total_on_hand: 120, positions: 3 }),
      item('STOCKONLY', { on_hand: 0, projects_on_hand: 15, total_on_hand: 15, positions: 1 }),
      item('EMPTY', { positions: 0 }),
    ]),
    { match: has('identity_map', 'in_universe'), rows: [sale('IPC-A1', { demand_units: 91 }), sale('SOLD-NO-INV', { lost_customers: 2 }), sale('OLDONE', { in_universe: false, current_rows: 0, revenue: 0, last_sale: '2025-09-01' })] },
    { match: has('p.superseded_by'), rows: [{ item_key: 'STOCKONLY', name: 'STOCKONLY', brand: 'UNV (UNIVIEW)', commercial_status: 'E', description: 'Producto nuevo', model: 'Nuevo', superseded_by: null, direct_substitute: null }] },
    { match: has('FROM brand_period_metrics'), rows: [{ brand_key: 'UNVUNIVIEW', brand_label: 'UNV (UNIVIEW)' }] },
    ...extra,
  ])
  const input = { brandKeys: ['UNVUNIVIEW'], period: PERIOD, cutoff: CUTOFF, calendar: EMPTY_CALENDAR }

  it('the products with a sale in the last 12 months plus every article with stock, even if it did not sell', async () => {
    const result = await loadProductDirectory(pool(), input)
    const keys = result.page!.rows.map((row: { itemKey: string }) => row.itemKey).sort()

    // OLDONE (a sale 15 months ago, no stock) and EMPTY (no stock, no sale) are out of the universe.
    expect(keys).toEqual(['IPC-A1', 'SOLD-NO-INV', 'STOCKONLY'])
    expect(result.kpis!.products).toBe(3)
  })

  it('the status E of the master is Nuevo ALWAYS: an article with stock that did not sell, and one with no sale in months', async () => {
    const result = await loadProductDirectory(pool(), input)
    const stockOnly = result.page!.rows.find((row: { itemKey: string }) => row.itemKey === 'STOCKONLY')

    expect(stockOnly).toMatchObject({ commercialStatus: 'E', state: { code: 'new' }, revenue: 0, customers: 0, lastSaleDate: null })

    // A product E that sold 8 months ago is still Nuevo, not Dormido.
    const old = fakePool([
      ...inventoryHandlers([]),
      { match: has('identity_map', 'in_universe'), rows: [sale('E-OLD', { commercial_status: 'E', last_sale: '2026-04-01', current_rows: 0, revenue: 0, in_universe: true })] },
    ])
    const resultOld = await loadProductDirectory(old, input)

    expect(resultOld.page!.rows[0]).toMatchObject({ commercialStatus: 'E', state: { code: 'new' }, monthsWithoutSale: 8 })
  })

  it('the stock is COMMERCIAL: the warehouse of the projects is shown apart and the article of the projects only is not available', async () => {
    const result = await loadProductDirectory(pool(), input)
    const byKey = Object.fromEntries(result.page!.rows.map((row: { itemKey: string }) => [row.itemKey, row]))

    expect(byKey['IPC-A1']).toMatchObject({ available: 100, projectsOnHand: 20 })
    expect(byKey['STOCKONLY']).toMatchObject({ available: 0, projectsOnHand: 15 })
    // Not in the latest inventory: "—", never 0.
    expect(byKey['SOLD-NO-INV']).toMatchObject({ available: null, projectsOnHand: null, coverageDays: null })
  })

  it('the coverage is the commercial stock over the daily demand of the last 3 months; the clients to recover are attention', async () => {
    const result = await loadProductDirectory(pool(), input)
    const byKey = Object.fromEntries(result.page!.rows.map((row: { itemKey: string }) => [row.itemKey, row]))

    // 91 units in the demand window (91 days): 1 a day; 100 available: 100 days (not low stock).
    expect(byKey['IPC-A1']).toMatchObject({ coverageDays: 100, attention: null })
    expect(byKey['SOLD-NO-INV'].attention).toMatchObject({ code: 'to_recover' })
    expect(byKey['SOLD-NO-INV'].lostCustomers).toBe(2)
  })

  it('the brand of the row is the one of the master (the inventory one for an article that is not in the master)', async () => {
    const result = await loadProductDirectory(pool(), input)
    const stockOnly = result.page!.rows.find((row: { itemKey: string }) => row.itemKey === 'STOCKONLY')
    const sold = result.page!.rows.find((row: { itemKey: string }) => row.itemKey === 'IPC-A1')

    expect(stockOnly.brandLabel).toBe('UNV (UNIVIEW)')
    expect(sold.brandKey).toBe('UNVUNIVIEW')
  })

  it('without an inventory load the stock is missing for every row and nothing breaks', async () => {
    const noInventory = fakePool([
      { match: has('identity_map', 'in_universe'), rows: [sale('IPC-A1')] },
      { match: has('FROM brand_period_metrics'), rows: [] },
    ])
    const result = await loadProductDirectory(noInventory, input)

    expect(result.inventory).toBeNull()
    expect(result.page!.rows[0]).toMatchObject({ available: null, coverageDays: null })
  })

  it('answers the sections that were asked for', async () => {
    const onlySummary = await loadProductDirectory(pool(), { ...input, sections: ['summary'] })

    expect(onlySummary.kpis).not.toBeNull()
    expect(onlySummary.top10).toBeNull()
    expect(onlySummary.page).toBeNull()
  })

  it('merges by the canonical product: the NetSuite date of the last sale is only the fallback of an article with no sale line', () => {
    const facts = mergeDirectoryFacts({
      salesRows: [sale('A', { last_sale: null, current_rows: 0, revenue: 0, in_universe: true }), sale('B', { last_sale: '2026-12-01' })],
      masterRows: [],
      inventory: {
        items: new Map([
          ['A', { itemKey: 'A', itemCode: 'A', brand: null, brandKey: null, catalogStatus: 'DE LINEA', lastSaleDate: '2026-10-15', onHand: 5, projectsOnHand: 0, totalOnHand: 5, pendingReceiptUnits: 0, positions: 1 }],
          ['B', { itemKey: 'B', itemCode: 'B', brand: null, brandKey: null, catalogStatus: 'DE LINEA', lastSaleDate: '2026-12-09', onHand: 5, projectsOnHand: 0, totalOnHand: 5, pendingReceiptUnits: 0, positions: 1 }],
        ]),
      },
      referenceDate: CUTOFF,
    })

    expect(facts.find((fact: { itemKey: string }) => fact.itemKey === 'A')!.lastSaleDate).toBe('2026-10-15')
    expect(facts.find((fact: { itemKey: string }) => fact.itemKey === 'B')!.lastSaleDate).toBe('2026-12-01')
  })
})

describe('PR-001A the SQL of the ficha', () => {
  const identity = identityOf([
    { raw_brand: 'UNV (UNIVIEW)', raw_product_name: 'IPC-A1', raw_product_code: 'IPC-A1', raw_model: 'Cámara bala' },
    { raw_brand: 'UNV (UNIVIEW)', raw_product_name: 'IPC A1 VIEJO', raw_product_code: 'IPC-A1', raw_model: '' },
  ])

  it('the identity of the product: the raw tuples of the lines that the cascade says are ONE product', () => {
    const query = productIdentityQuery('IPC-A1', ['UNVUNIVIEW'], windows)

    expect(flat(query.text)).toContain('FROM identity_map WHERE product_id = $')
    expect(query.values.at(-1)).toBe('IPC-A1')
    expect(identity.names).toEqual(['IPC-A1', 'IPC A1 VIEJO'])
    expect(identity.models).toEqual(['Cámara bala', ''])
  })

  it('every read of the product filters the lines by those tuples, never by the Name of the line alone', () => {
    for (const query of [
      productSeriesQuery(identity, ['UNVUNIVIEW'], windows, { mode: 'all' }),
      productWindowsQuery(identity, ['UNVUNIVIEW'], windows),
      productCustomersQuery(identity, ['UNVUNIVIEW'], windows, 'UNVUNIVIEW'),
      productYearTotalQuery(identity, ['UNVUNIVIEW'], windows),
      lostCustomersOfItemQuery(identity, ['UNVUNIVIEW'], windows),
    ]) {
      const sql = flat(query.text)

      expect(sql).toContain('JOIN unnest(')
      expect(sql).toContain("t.product_name = COALESCE(f.product_name, '')")
      expect(sql).toContain("t.product_code = COALESCE(f.product_code, '')")
      expect(query.values).toEqual(expect.arrayContaining([identity.brands, identity.names, identity.codes, identity.models]))
    }
  })

  it('the series carries the profit only with cost access to every brand of the month (SEC-003D)', () => {
    const series = productSeriesQuery(identity, ['UNVUNIVIEW'], windows, { mode: 'assigned', brandKeys: ['UNVUNIVIEW'] })
    const sql = flat(series.text)

    expect(sql).toContain('CASE WHEN BOOL_AND(')
    expect(sql).toContain('NOT BOOL_AND(')
    expect(sql).toContain('AS cost_hidden')
    expect(series.values).toEqual(expect.arrayContaining(['2025-01-01', '2026-12-10']))
  })

  it('the figures: the period, the comparable window, the 12 closed months, the 12 before, the demand and the last sale', () => {
    const query = productWindowsQuery(identity, ['UNVUNIVIEW'], windows)
    const sql = flat(query.text)

    for (const alias of ['AS revenue', 'AS previous_revenue', 'AS year_revenue', 'AS year_customers', 'AS previous_year_revenue', 'AS demand_units', 'AS demand_revenue', 'AS last_sale']) {
      expect(sql).toContain(alias)
    }

    expect(query.values).toEqual(expect.arrayContaining(['2026-12-01', '2026-12-10', '2026-11-01', '2026-11-11', '2025-12-01', '2026-11-30', '2024-12-01', '2025-11-30', windows.demand!.from, windows.demand!.to]))
    expect(sql).not.toMatch(/gross_profit/)
  })

  it('the customers have their REAL sale and the excluded accounts of the brand of the product', () => {
    const query = productCustomersQuery(identity, ['UNVUNIVIEW'], windows, 'UNVUNIVIEW')
    const sql = flat(query.text)

    expect(sql).toContain('brand_manufacturer_customers')
    expect(sql).toMatch(/x\.brand_key IS NULL OR x\.brand_key = \$\d+::TEXT/)
    expect(query.values).toEqual(expect.arrayContaining(['2025-12-01', '2026-11-30', 'UNVUNIVIEW']))
  })

  it('"dejaron de comprarlo": the rule of por recuperar, without manufacturers, with the minimum amount', () => {
    const query = lostCustomersOfItemQuery(identity, ['UNVUNIVIEW'], windows)
    const sql = flat(query.text)

    expect(sql).toContain('brand_manufacturer_customers')
    expect(sql).toMatch(/>= \$\d+ AND COUNT\(\*\) FILTER/)
    expect(query.values).toEqual(expect.arrayContaining(['2026-09-01', '2026-09-30', '2026-10-01', '2026-11-30', 1000, PRODUCT_RULES.lostCustomersListed]))
  })

  it('the stock of the substitutes is split by warehouse with the same rule of Mi día', () => {
    const query = referenceStockQuery(7, ['IPC-A2'])
    const sql = flat(query.text)

    expect(sql).toContain('AS commercial_on_hand')
    expect(sql).toContain('AS projects_on_hand')
    expect(query.values[2]).toEqual(['PROYECTOS', '002 CDMX PROYECTOS'])
    expect(placeholdersAreConsistent(query)).toEqual({ unused: [], above: [] })
  })

  it('the stock of the article by branch and its record in the load', () => {
    expect(flat(inventoryBranchesQuery(7, 'IPC-A1').text)).toContain('GROUP BY location')
    expect(inventoryItemQuery(7, 'IPC-A1', ['UNVUNIVIEW']).values).toEqual([7, 'IPC-A1', ['UNVUNIVIEW']])
  })

  it('normalizes the key of the article like Mi día (capitals, one space, no spaces at the ends)', () => {
    expect(normalizeItemKey('  ipc-a1   2mp ')).toBe('IPC-A1 2MP')
    expect(normalizeItemKey(null)).toBe('')
    expect(normalizeItemKey('sales::unv (uniview)::costo  de envio')).toBe('SALES::UNV (UNIVIEW)::COSTO DE ENVIO')
  })
})

describe('PR-001A the ficha', () => {
  const ficha = (overrides: Record<string, unknown> = {}) => {
    const rows = {
      tuples: [
        { raw_brand: 'UNV (UNIVIEW)', raw_product_name: 'IPC-A1', raw_product_code: 'IPC-A1', raw_model: 'Cámara bala' },
        { raw_brand: 'UNV (UNIVIEW)', raw_product_name: 'IPC A1 VIEJO', raw_product_code: 'IPC-A1', raw_model: '' },
      ],
      ...overrides,
    }

    return fakePool([
      { match: has('FROM data_imports'), rows: [{ dataset_type: 'inventory', id: 7, uploaded_at: '2026-12-09T10:00:00Z' }] },
      { match: has('FROM identity_map WHERE product_id ='), rows: rows.tuples as Array<Record<string, unknown>> },
      { match: has('brand_key(MAX(brand))', 'FROM inventory_items'), rows: [{ item_code: 'IPC-A1', brand: 'UNV (UNIVIEW)', brand_key: 'UNVUNIVIEW', catalog_status: 'DE LINEA', last_sale_date: '2026-12-05', on_hand: 130, on_order: 50 }] },
      { match: has('p.superseded_by'), rows: (values: unknown[]) => (values[0] as string[]).includes('IPC-A1')
        ? [{ item_key: 'IPC-A1', name: 'IPC-A1', brand: 'UNV (UNIVIEW)', commercial_status: 'A', description: 'Cámara IP', model: 'Cámara bala', superseded_by: 'IPC-A2', direct_substitute: null }]
        : [{ item_key: 'IPC-A2', name: 'IPC-A2', brand: 'UNV (UNIVIEW)', commercial_status: 'B', description: null, model: 'Cámara bala v2', superseded_by: null, direct_substitute: null }] },
      { match: has('GROUP BY location'), rows: [
        { location: 'CEDIS CDMX', catalog_status: 'DE LINEA', last_sale_date: '2026-12-05', on_hand: 100, available: 90, committed: 10, in_transit: 5, on_order: 30 },
        { location: 'PROYECTOS', catalog_status: 'DE LINEA', last_sale_date: '2026-12-05', on_hand: 30, available: 30, committed: 0, in_transit: 0, on_order: 0 },
      ] },
      { match: has('FROM purchase_orders'), rows: [{ purchase_order_number: 'PO-1', supplier_name: 'Proveedor', status: 'Pending Receipt', shipment_status: null, expected_receipt_date: '2026-12-20', quantity: 50 }] },
      { match: has('AS commercial_on_hand'), rows: [{ item_key: 'IPC-A2', commercial_on_hand: 40, projects_on_hand: 5 }] },
      { match: has('GROUP BY f.period_id'), rows: [
        { period_id: '2026-11', revenue: 2000, gross_profit: 500, cost_hidden: false, quantity: 20, customers: 3 },
        { period_id: '2026-12', revenue: 1000, gross_profit: null, cost_hidden: true, quantity: 10, customers: 2 },
      ] },
      { match: has('AS year_revenue'), rows: [{ revenue: 1000, current_rows: 2, quantity: 10, customers: 2, previous_revenue: 4000, previous_rows: 4, year_revenue: 20000, year_customers: 8, previous_year_revenue: 15000, demand_units: 182, demand_revenue: 9000, last_sale: '2026-12-05' }] },
      { match: has('WITH per AS'), rows: [
        { customer_id: 'MOSTRADOR', sales_name: 'Mostrador', master_name: null, revenue: 5000, last_sale: '2026-11-20', excluded: true },
        { customer_id: 'C1', sales_name: 'Cliente Uno', master_name: 'Cliente Uno SA', revenue: 12000, last_sale: '2026-12-01', excluded: false },
        { customer_id: 'C2', sales_name: 'Cliente Dos', master_name: null, revenue: 3000, last_sale: '2026-10-01', excluded: false },
      ] },
      { match: has('AS total_revenue', 'COALESCE(SUM(f.revenue), 0)'), rows: [{ total_revenue: 20000 }] },
      { match: has('lost_total'), rows: [{ customer_id: 'C9', sales_name: 'Cliente Nueve', master_name: null, base_revenue: 4000, last_sale: '2026-09-15', lost_total: 1, lost_base_revenue: 4000 }] },
      { match: has('FROM app_user_brand_assignments'), rows: [{ brand_key: 'UNVUNIVIEW', id: 5, name: 'Ana PM' }] },
      { match: has('FROM pm_actions'), rows: [{ id: 99, brand_key: 'UNVUNIVIEW', origin_rule_code: 'product.concentration', status: 'open' }] },
      { match: has('FROM brand_period_metrics'), rows: [{ brand_key: 'UNVUNIVIEW', brand_label: 'UNV (UNIVIEW)' }] },
    ])
  }
  // Business day 12 of the open month: the variation and the decline can already be judged.
  const LATE = '2026-12-16'
  const input = { itemKey: 'ipc-a1', brandKeys: ['UNVUNIVIEW'], period: PERIOD, cutoff: LATE, calendar: EMPTY_CALENDAR, costScope: { mode: 'none' } }

  it('is null (a 404) when the article has no sales nor stock in the brands of the view', async () => {
    const empty = fakePool([{ match: has('FROM data_imports'), rows: [{ dataset_type: 'inventory', id: 7, uploaded_at: null }] }])

    expect(await loadProductFicha(empty, input)).toBeNull()
  })

  it('the scope is enforced by the reads: the identity and the record of the load are asked for the brands of the view', async () => {
    const pool = ficha()

    await loadProductFicha(pool, { ...input, brandKeys: ['ZKTECO'] })

    const identityCall = pool.calls.find((call) => call.sql.includes('FROM identity_map WHERE product_id ='))!
    const inventoryCall = pool.calls.find((call) => call.sql.includes('brand_key(MAX(brand))'))!

    expect(identityCall.values[0]).toEqual(['ZKTECO'])
    expect(inventoryCall.values[2]).toEqual(['ZKTECO'])
  })

  it('the lines of the product are the ones of its identity tuples: every read gets them', async () => {
    const pool = ficha()

    await loadProductFicha(pool, input)

    for (const marker of ['GROUP BY f.period_id', 'AS year_revenue', 'WITH per AS', 'lost_total']) {
      const call = pool.calls.find((item) => item.sql.includes(marker))!

      expect(call.values, marker).toEqual(expect.arrayContaining([['IPC-A1', 'IPC A1 VIEJO'], ['IPC-A1', 'IPC-A1']]))
    }
  })

  it('the header: A-E status, state, catalog, the MASTER brand, the PM of the brand and the substitutes with their existence', async () => {
    const result = (await loadProductFicha(ficha(), input))!

    expect(result.header).toMatchObject({
      itemKey: 'IPC-A1',
      itemCode: 'IPC-A1',
      model: 'Cámara bala',
      brandKey: 'UNVUNIVIEW',
      commercialStatus: 'A',
      commercialStatusLabel: 'A · Alta penetración',
      state: { code: 'active', label: 'Activo' },
      catalogStatus: 'DE LINEA',
      inMaster: true,
      pm: { label: 'Ana PM', canCreate: true },
    })
    expect(result.header.supersededBy).toMatchObject({ reference: 'IPC-A2', resolved: true, model: 'Cámara bala v2', available: 40, projectsOnHand: 5 })
    expect(result.header.directSubstitute).toBeNull()
  })

  it('a product that is not in the master (SALES::brand::name) keeps the brand of its lines and has no A-E status', async () => {
    const pool = fakePool([
      { match: has('FROM data_imports'), rows: [] },
      { match: has('FROM identity_map WHERE product_id ='), rows: [{ raw_brand: 'HIKVISION', raw_product_name: 'COSTO DE ENVIO', raw_product_code: '', raw_model: '' }] },
      { match: has('GROUP BY f.period_id'), rows: [{ period_id: '2026-12', revenue: 300, gross_profit: 0, cost_hidden: false, quantity: 3, customers: 1 }] },
      { match: has('AS year_revenue'), rows: [{ revenue: 300, current_rows: 1, quantity: 3, customers: 1, previous_revenue: 0, previous_rows: 0, year_revenue: 300, year_customers: 1, previous_year_revenue: 0, demand_units: 3, demand_revenue: 300, last_sale: '2026-12-05' }] },
    ])
    const result = (await loadProductFicha(pool, { ...input, itemKey: 'SALES::HIKVISION::COSTO DE ENVIO', brandKeys: null }))!

    expect(result.header).toMatchObject({ itemKey: 'SALES::HIKVISION::COSTO DE ENVIO', itemCode: 'COSTO DE ENVIO', brandKey: 'HIKVISION', commercialStatus: null, inMaster: false })
    expect(result.kpis.period.revenue).toBe(300)
  })

  it('the stock by branch separates the warehouse of the projects: the commercial available does not count it', async () => {
    const result = (await loadProductFicha(ficha(), input))!

    expect(result.inventory!.branches.map((branch: { location: string, projects: boolean }) => [branch.location, branch.projects])).toEqual([['CEDIS CDMX', false], ['PROYECTOS', true]])
    expect(result.inventory!.commercial).toMatchObject({ onHand: 100, available: 90, committed: 10 })
    expect(result.inventory!.projects).toMatchObject({ onHand: 30 })
    expect(result.kpis.availability).toMatchObject({ available: 100, projectsOnHand: 30, pendingReceiptUnits: 50, nextArrival: '2026-12-20' })
    expect(result.inventory!.purchaseOrders).toEqual([expect.objectContaining({ purchaseOrderNumber: 'PO-1', expectedReceiptDate: '2026-12-20', overdue: false, quantity: 50 })])
  })

  it('the four indicators: period, 12 months, availability with coverage and customers with the concentration', async () => {
    const result = (await loadProductFicha(ficha(), { ...input, costScope: { mode: 'all' } }))!

    expect(result.kpis.period).toMatchObject({ revenue: 1000, previousRevenue: 4000, quantity: 10, customers: 2, variationPercentage: -0.75 })
    expect(result.kpis.year).toMatchObject({ revenue: 20000, previousRevenue: 15000, customers: 8, from: '2025-12', to: '2026-11' })
    // 182 units in 91 days = 2 a day; 100 commercial -> 50 days.
    expect(result.kpis.availability).toMatchObject({ coverageDays: 50, kind: null })
    expect(result.kpis.customers.concentration).toMatchObject({ alert: true, topCustomer: { customerId: 'C1', sharePercent: 0.6 } })
  })

  it('the main customers have their real sale and share; the generic account is flagged and never the concentration', async () => {
    const result = (await loadProductFicha(ficha(), input))!

    expect(result.customers.top.map((customer: { customerId: string }) => customer.customerId)).toEqual(['MOSTRADOR', 'C1', 'C2'])
    expect(result.customers.top[0]).toMatchObject({ excluded: true, sharePercent: 0.25 })
    expect(result.customers.top[1]).toMatchObject({ customerName: 'Cliente Uno SA', revenue: 12000, sharePercent: 0.6, excluded: false })
    expect(result.customers.concentration.topCustomer.customerId).toBe('C1')
    expect(result.customers.lost).toMatchObject({ count: 1, baseRevenue: 4000, minimum: 1000 })
    expect(result.customers.lost.rows[0]).toMatchObject({ customerId: 'C9', baseRevenue: 4000 })
  })

  it('the 24 months: the profit is null (never 0) where the cost is hidden, and the whole answer says it', async () => {
    const result = (await loadProductFicha(ficha(), input))!

    expect(result.series).toHaveLength(24)
    expect(result.series.at(-1)).toMatchObject({ period: '2026-12', revenue: 1000, grossProfit: null, margin: null, costHidden: true })
    expect(result.series.at(-2)).toMatchObject({ period: '2026-11', grossProfit: 500, margin: 0.25, costHidden: false })
    expect(result.series[0]).toMatchObject({ hasSales: false, revenue: null })
  })

  it('the signals carry the action: the PM, the open action and the body of "Crear acción"', async () => {
    const result = (await loadProductFicha(ficha(), input))!
    const byId = Object.fromEntries(result.signals.map((signal: { id: string }) => [signal.id, signal]))

    expect(Object.keys(byId).sort()).toEqual(['concentration', 'decline', 'lost-customers'])
    expect(byId['concentration']).toMatchObject({ ruleCode: 'product.concentration', canCreate: true, existingAction: { id: '99', status: 'open' } })
    expect(byId['decline']).toMatchObject({ existingAction: null, canCreate: true })
    expect(byId['lost-customers'].create).toMatchObject({ originEntityType: 'product', originEntityId: 'IPC-A1', brandId: 'UNV (UNIVIEW)', periodId: PERIOD })
  })

  it('a brand with no PM cannot receive the action and says why', async () => {
    const pool = ficha()
    const noPm = fakePool([{ match: has('FROM app_user_brand_assignments'), rows: [] }])
    const original = pool.query.bind(pool)
    const patched = { ...pool, query: async (sql: string, values: unknown[]) => (flat(sql).includes('FROM app_user_brand_assignments') ? noPm.query(sql, values) : original(sql, values)) }
    const result = (await loadProductFicha(patched as never, input))!

    expect(result.header.pm).toMatchObject({ label: '—', canCreate: false })
    expect(result.signals.every((signal: { canCreate: boolean }) => signal.canCreate === false)).toBe(true)
    expect(result.signals[0].createDisabledReason).toBeTruthy()
  })
})
