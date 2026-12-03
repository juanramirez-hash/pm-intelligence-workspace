// PR-001A: the reads of "Productos" (server/services/productsService.js) with a fake pool that answers by the text of
// the SQL: the universe of the directory (12 months of sales + the stock of the latest load), the commercial stock
// (the warehouse of the projects apart), the SQL (brand scope, no profit in the directory, exclusions, minimum amount,
// the cost rule of the series) and the ficha (scope, stock by branch, customers with their real sale, signals).

import { describe, expect, it } from 'vitest'

import { EMPTY_CALENDAR } from '../../server/services/businessCalendar.js'
import {
  PROJECTS_WAREHOUSE_PARAM,
  inventoryStockQuery,
  loadProductDirectory,
  loadProductFicha,
  lostCustomersByItemQuery,
  lostCustomersOfItemQuery,
  mergeDirectoryFacts,
  normalizeItemKey,
  productCustomersQuery,
  productFactsQuery,
  productSeriesQuery,
  productWindowsQuery,
} from '../../server/services/productsService.js'
import { PRODUCT_RULES, productWindows } from '../../server/services/productRules.js'

const CUTOFF = '2026-12-10'
const PERIOD = '2026-12'
const windows = productWindows(PERIOD, CUTOFF, EMPTY_CALENDAR)
const flat = (sql: string) => sql.replace(/\s+/g, ' ')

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

const inventoryHandlers = (items: Array<Record<string, unknown>>, stock: Array<Record<string, unknown>>): Handler[] => [
  { match: has('FROM data_imports'), rows: [{ dataset_type: 'inventory', id: 7, uploaded_at: '2026-12-09T10:00:00Z' }] },
  { match: has('AS item_records'), rows: [{ item_records: items.length, item_records_with_positions: items.length, item_records_with_status: items.length, position_articles: items.length, positions_have_status: true }] },
  { match: has('SELECT items.*', 'FROM inventory_items'), rows: items },
  { match: has('commercial_on_hand'), rows: stock },
]

const item = (key: string, overrides: Record<string, unknown> = {}) => ({
  item_key: key,
  item_code: key,
  brand: 'UNV (UNIVIEW)',
  brand_key: 'UNVUNIVIEW',
  catalog_status: 'DE LINEA',
  last_sale_date: null,
  on_hand: 0,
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
  master_model: null,
  ...overrides,
})

describe('PR-001A the universe of the directory', () => {
  const pool = (extra: Handler[] = []) => fakePool([
    ...inventoryHandlers(
      [
        item('IPC-A1', { on_hand: 120, positions: 3 }),
        item('STOCKONLY', { on_hand: 15, positions: 1 }),
        item('EMPTY', { on_hand: 0, positions: 0 }),
      ],
      [
        { item_key: 'IPC-A1', commercial_on_hand: 100, projects_on_hand: 20, total_on_hand: 120 },
        { item_key: 'STOCKONLY', commercial_on_hand: null, projects_on_hand: 15, total_on_hand: 15 },
      ],
    ),
    { match: has('in_universe'), rows: [sale('IPC-A1', { demand_units: 91 }), sale('SOLD-NO-INV'), sale('OLDONE', { in_universe: false, current_rows: 0, revenue: 0, last_sale: '2025-09-01' })] },
    { match: has('COUNT(*) AS customers', 'SUM(base_revenue)'), rows: [{ item_key: 'SOLD-NO-INV', customers: 2, base_revenue: 5000 }] },
    { match: has('p.superseded_by'), rows: [{ item_key: 'STOCKONLY', name: 'STOCKONLY', commercial_status: 'E', description: 'Producto nuevo', model: 'Nuevo', superseded_by: null, direct_substitute: null }] },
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

  it('an article with stock that did not sell takes its A-E status from the master (Nuevo for E) and is not 0 in stock', async () => {
    const result = await loadProductDirectory(pool(), input)
    const stockOnly = result.page!.rows.find((row: { itemKey: string }) => row.itemKey === 'STOCKONLY')

    expect(stockOnly).toMatchObject({ commercialStatus: 'E', state: { code: 'new' }, revenue: 0, customers: 0, lastSaleDate: null })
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

  it('without an inventory load the stock is missing for every row and nothing breaks', async () => {
    const noInventory = fakePool([
      { match: has('in_universe'), rows: [sale('IPC-A1')] },
      { match: has('FROM brand_period_metrics'), rows: [] },
    ])
    const result = await loadProductDirectory(noInventory, input)

    expect(result.inventory).toBeNull()
    expect(result.page!.rows[0]).toMatchObject({ available: null, coverageDays: null })
  })

  it('answers the sections that were asked for, and nothing when the period has no comparison window', async () => {
    const onlySummary = await loadProductDirectory(pool(), { ...input, sections: ['summary'] })

    expect(onlySummary.kpis).not.toBeNull()
    expect(onlySummary.top10).toBeNull()
    expect(onlySummary.page).toBeNull()
  })

  it('merges by the item key: the NetSuite date of the last sale is only the fallback of an article with no sale line', () => {
    const facts = mergeDirectoryFacts({
      salesRows: [sale('A', { last_sale: null, current_rows: 0, revenue: 0, in_universe: true }), sale('B', { last_sale: '2026-12-01' })],
      masterRows: [],
      inventory: {
        items: new Map([
          ['A', { itemKey: 'A', itemCode: 'A', brand: null, brandKey: null, catalogStatus: 'DE LINEA', lastSaleDate: '2026-10-15', onHand: 5, projectsOnHand: 0, totalOnHand: 5, pendingReceiptUnits: 0, positions: 1 }],
          ['B', { itemKey: 'B', itemCode: 'B', brand: null, brandKey: null, catalogStatus: 'DE LINEA', lastSaleDate: '2026-12-09', onHand: 5, projectsOnHand: 0, totalOnHand: 5, pendingReceiptUnits: 0, positions: 1 }],
        ]),
      },
      lostRows: [],
      referenceDate: CUTOFF,
    })

    expect(facts.find((fact: { itemKey: string }) => fact.itemKey === 'A')!.lastSaleDate).toBe('2026-10-15')
    expect(facts.find((fact: { itemKey: string }) => fact.itemKey === 'B')!.lastSaleDate).toBe('2026-12-01')
  })
})

describe('PR-001A the SQL of the directory', () => {
  const facts = productFactsQuery(['UNVUNIVIEW'], windows)

  it('reads the sales by the brand index and the item key of Mi día, never the profit', () => {
    const sql = flat(facts.text)

    expect(sql).toContain('($1::TEXT[] IS NULL OR brand_key(f.brand) = ANY($1::TEXT[]))')
    expect(sql).toContain("UPPER(BTRIM(REGEXP_REPLACE(f.product_name, '\\s+', ' ', 'g')))")
    expect(sql).not.toMatch(/gross_profit|cost|margin/i)
    expect(facts.values[0]).toEqual(['UNVUNIVIEW'])
    // Todas: no brand filter.
    expect(productFactsQuery(null, windows).values[0]).toBeNull()
  })

  it('the windows: the period, the comparable one, the 12-month universe and the 3 months of demand', () => {
    expect(facts.values.slice(1, 8)).toEqual(['2026-12-01', '2026-12-10', '2026-11-01', '2026-11-11', '2026-01-01', windows.demand!.from, windows.demand!.to])
    // The scan covers from the earliest date to the latest one.
    expect(facts.values[8]).toBe('2026-01-01')
    expect(facts.values[9]).toBe('2026-12-10')
  })

  it('joins the Product Master by the normalized Name (A-E status and description)', () => {
    const sql = flat(facts.text)

    expect(sql).toContain('FROM products p')
    expect(sql).toContain('m.commercial_status')
    expect(sql).toContain('m.description')
    expect(sql).toContain('LEFT JOIN m ON m.item_key = s.item_key')
  })

  it('"por recuperar": no manufacturers nor generic accounts, the minimum amount per customer, no sale in the 2 complete months', () => {
    const lost = lostCustomersByItemQuery(['UNVUNIVIEW'], windows)
    const sql = flat(lost.text)

    expect(sql).toContain('brand_manufacturer_customers')
    expect(sql).toContain('x.brand_key IS NULL OR x.brand_key = brand_key(f.brand)')
    expect(sql).toContain('>= $6')
    expect(sql).toContain('= 0')
    expect(lost.values).toEqual([['UNVUNIVIEW'], '2026-09-01', '2026-09-30', '2026-10-01', '2026-11-30', PRODUCT_RULES.minimumListedAmount])
    expect(PRODUCT_RULES.minimumListedAmount).toBe(1000)
  })

  it('the stock of the latest load is split by warehouse kind, with the projects warehouse names as a parameter', () => {
    const stock = inventoryStockQuery(7, ['UNVUNIVIEW'])
    const sql = flat(stock.text)

    expect(sql).toContain('FILTER (WHERE NOT COALESCE(')
    expect(sql).toContain('AS commercial_on_hand')
    expect(sql).toContain('AS projects_on_hand')
    expect(stock.values[2]).toEqual(PROJECTS_WAREHOUSE_PARAM)
    expect(PROJECTS_WAREHOUSE_PARAM).toEqual(['PROYECTOS', '002 CDMX PROYECTOS'])
    expect(stock.values[3]).toBeNull()
  })
})

describe('PR-001A the SQL of the ficha', () => {
  it('the series carries the profit only with cost access to every brand of the month (SEC-003D), and the Name of the article is a parameter', () => {
    const series = productSeriesQuery('IPC-A1', ['UNVUNIVIEW'], windows, { mode: 'assigned', brandKeys: ['UNVUNIVIEW'] })
    const sql = flat(series.text)

    expect(sql).toContain('CASE WHEN BOOL_AND(')
    expect(sql).toContain('NOT BOOL_AND(')
    expect(sql).toContain('AS cost_hidden')
    expect(series.values.slice(0, 4)).toEqual(['IPC-A1', ['UNVUNIVIEW'], '2025-01-01', '2026-12-10'])
  })

  it('the figures: the period, the comparable window, the 12 closed months, the 12 before, the demand and the last sale', () => {
    const query = productWindowsQuery('IPC-A1', ['UNVUNIVIEW'], windows)
    const sql = flat(query.text)

    for (const alias of ['AS revenue', 'AS previous_revenue', 'AS year_revenue', 'AS year_customers', 'AS previous_year_revenue', 'AS demand_units', 'AS demand_revenue', 'AS last_sale']) {
      expect(sql).toContain(alias)
    }

    expect(query.values.slice(2, 12)).toEqual(['2026-12-01', '2026-12-10', '2026-11-01', '2026-11-11', '2025-12-01', '2026-11-30', '2024-12-01', '2025-11-30', windows.demand!.from, windows.demand!.to])
    expect(sql).not.toMatch(/gross_profit/)
  })

  it('the customers have their REAL sale, the total of the product and the excluded accounts of the brand of the article', () => {
    const query = productCustomersQuery('IPC-A1', ['UNVUNIVIEW'], windows, 'UNVUNIVIEW')
    const sql = flat(query.text)

    expect(sql).toContain('brand_manufacturer_customers')
    expect(sql).toContain('x.brand_key IS NULL OR x.brand_key = $5::TEXT')
    expect(query.values.slice(2, 5)).toEqual(['2025-12-01', '2026-11-30', 'UNVUNIVIEW'])
  })

  it('"dejaron de comprarlo": the rule of por recuperar, without manufacturers, with the minimum amount', () => {
    const query = lostCustomersOfItemQuery('IPC-A1', ['UNVUNIVIEW'], windows)
    const sql = flat(query.text)

    expect(sql).toContain('brand_manufacturer_customers')
    expect(sql).toContain('>= $7')
    expect(query.values.slice(2, 8)).toEqual(['2026-09-01', '2026-09-30', '2026-10-01', '2026-11-30', 1000, PRODUCT_RULES.lostCustomersListed])
  })

  it('normalizes the key of the article like Mi día (capitals, one space, no spaces at the ends)', () => {
    expect(normalizeItemKey('  ipc-a1   2mp ')).toBe('IPC-A1 2MP')
    expect(normalizeItemKey(null)).toBe('')
  })
})

describe('PR-001A the ficha', () => {
  const ficha = (overrides: Record<string, unknown> = {}) => {
    const rows = {
      identity: [{ item_code: 'IPC-A1', model: 'Cámara bala', brand: 'UNV (UNIVIEW)', brand_key: 'UNVUNIVIEW' }],
      ...overrides,
    }

    return fakePool([
      { match: has('FROM data_imports'), rows: [{ dataset_type: 'inventory', id: 7, uploaded_at: '2026-12-09T10:00:00Z' }] },
      { match: has('brand_key(MAX(f.brand))'), rows: rows.identity as Array<Record<string, unknown>> },
      { match: has('brand_key(MAX(brand))', 'FROM inventory_items'), rows: [{ item_code: 'IPC-A1', brand: 'UNV (UNIVIEW)', brand_key: 'UNVUNIVIEW', catalog_status: 'DE LINEA', last_sale_date: '2026-12-05', on_hand: 130, on_order: 50 }] },
      { match: has('p.superseded_by', "p.name"), rows: (values: unknown[]) => (values[0] as string[]).includes('IPC-A1')
        ? [{ item_key: 'IPC-A1', name: 'IPC-A1', commercial_status: 'A', description: 'Cámara IP', model: 'Cámara bala', superseded_by: 'IPC-A2', direct_substitute: null }]
        : [{ item_key: 'IPC-A2', name: 'IPC-A2', commercial_status: 'B', description: null, model: 'Cámara bala v2', superseded_by: null, direct_substitute: null }] },
      { match: has('GROUP BY location'), rows: [
        { location: 'CEDIS CDMX', catalog_status: 'DE LINEA', last_sale_date: '2026-12-05', on_hand: 100, available: 90, committed: 10, in_transit: 5, on_order: 30 },
        { location: 'PROYECTOS', catalog_status: 'DE LINEA', last_sale_date: '2026-12-05', on_hand: 30, available: 30, committed: 0, in_transit: 0, on_order: 0 },
      ] },
      { match: has('FROM purchase_orders'), rows: [{ purchase_order_number: 'PO-1', supplier_name: 'Proveedor', status: 'Pending Receipt', shipment_status: null, expected_receipt_date: '2026-12-20', quantity: 50 }] },
      { match: has('commercial_on_hand'), rows: [{ item_key: 'IPC-A2', commercial_on_hand: 40, projects_on_hand: 5, total_on_hand: 45 }] },
      { match: has('GROUP BY f.period_id'), rows: [
        { period_id: '2026-11', revenue: 2000, gross_profit: 500, cost_hidden: false, quantity: 20, customers: 3 },
        { period_id: '2026-12', revenue: 1000, gross_profit: null, cost_hidden: true, quantity: 10, customers: 2 },
      ] },
      { match: has('AS year_revenue'), rows: [{ revenue: 1000, current_rows: 2, quantity: 10, customers: 2, previous_revenue: 4000, previous_rows: 4, year_revenue: 20000, year_customers: 8, previous_year_revenue: 15000, demand_units: 182, demand_revenue: 9000, last_sale: '2026-12-05' }] },
      { match: has('WITH per AS'), rows: [
        { customer_id: 'MOSTRADOR', sales_name: 'Mostrador', master_name: null, revenue: 5000, last_sale: '2026-11-20', total_revenue: 20000, excluded: true },
        { customer_id: 'C1', sales_name: 'Cliente Uno', master_name: 'Cliente Uno SA', revenue: 12000, last_sale: '2026-12-01', total_revenue: 20000, excluded: false },
        { customer_id: 'C2', sales_name: 'Cliente Dos', master_name: null, revenue: 3000, last_sale: '2026-10-01', total_revenue: 20000, excluded: false },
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

  it('is null when the article belongs to a brand outside the view', async () => {
    expect(await loadProductFicha(ficha(), { ...input, brandKeys: ['ZKTECO'] })).toBeNull()
    expect(await loadProductFicha(ficha({ identity: [{ item_code: 'IPC-A1', model: null, brand: 'ZKTECO', brand_key: 'ZKTECO' }] }), input)).toBeNull()
  })

  it('the header: A-E status, state, catalog, the PM of the brand and the substitutes with their existence', async () => {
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
