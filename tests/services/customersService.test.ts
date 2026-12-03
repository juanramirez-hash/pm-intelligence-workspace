// CU-001: the reads of Clientes (server/services/customersService.js) with a pool that answers each
// query by its text. The SQL itself is checked against the real database by the production
// simulation (server/scripts/simulateCustomers.entry.ts); here the parameters, the cost rule, the
// scope and the assembly of the answer.

import { describe, expect, it } from 'vitest'

import { EMPTY_CALENDAR } from '../../server/services/businessCalendar.js'
import { brandTopCustomersQuery, loadBrandTopCustomers } from '../../server/services/brandsService.js'
import { customerWindows } from '../../server/services/customerRules.js'
import {
  customerBrandMixQuery,
  customerSeriesQuery,
  directoryFactsQuery,
  loadCustomerDirectory,
  loadCustomerFicha,
  loadViewConsistency,
  resolveCustomerQueries,
  viewConsistencyQueries,
} from '../../server/services/customersService.js'

type Row = Record<string, unknown>
type Answers = Array<[RegExp, Row[] | ((values: unknown[]) => Row[])]>

function fakePool(answers: Answers) {
  const queries: Array<{ text: string, values: unknown[] }> = []

  return {
    queries,
    async query(arg: string | { text: string, values?: unknown[] }, params?: unknown[]) {
      const text = typeof arg === 'string' ? arg : arg.text
      const values = typeof arg === 'string' ? params ?? [] : arg.values ?? []

      queries.push({ text, values })

      const answer = answers.find(([pattern]) => pattern.test(text))

      if (!answer) {
        throw new Error(`Unexpected query: ${text.slice(0, 120)}`)
      }

      return { rows: typeof answer[1] === 'function' ? answer[1](values) : answer[1] }
    },
  }
}

const CUTOFF = '2026-11-26'
const WINDOWS = customerWindows('2026-11', CUTOFF, EMPTY_CALENDAR)
const ALL = { mode: 'all' }

describe('CU-001 directory queries', () => {
  it('reads the facts with the brands of the view, the period and the three windows', () => {
    const query = directoryFactsQuery(['UNVUNIVIEW', 'ZKTECO'], WINDOWS)

    expect(query.values).toEqual([
      ['UNVUNIVIEW', 'ZKTECO'],
      '2026-11',
      '2026-11-01', '2026-11-26',
      '2026-10-01', WINDOWS.comparison!.previousTo,
      '2026-08', '2026-08', '2026-09', '2026-10',
    ])
  })

  it('"Todos" passes no brand filter (NULL): the SQL does not restrict by brand', () => {
    expect(directoryFactsQuery(null, WINDOWS).values[0]).toBeNull()
    expect(directoryFactsQuery(null, WINDOWS).text).toContain('$1::TEXT[] IS NULL OR')
  })

  it('leaves out the manufacturers of the brands of the view, flags the generic accounts, and has no profit', () => {
    const { text } = directoryFactsQuery(['UNVUNIVIEW'], WINDOWS)

    expect(text).toContain('brand_manufacturer_customers')
    expect(text).toContain('NOT COALESCE(fl.manufacturer, FALSE)')
    expect(text).toContain('BOOL_OR(x.brand_key IS NULL) AS generic')
    expect(text).toContain('LEFT JOIN customers c ON c.customer_id = h.customer_id')
    expect(text).not.toMatch(/gross_profit|cost/i)
    // Sales without a customer code are not customers.
    expect(text).toContain("NULLIF(BTRIM(m.customer_id), '') IS NOT NULL")
  })

  const row = (id: string, overrides: Row = {}) => ({
    customer_id: id, sales_name: `Ventas ${id}`, master_name: null, first_period: '2025-01', last_sale: '2026-11-20',
    revenue: '1000', current_rows: '3', previous_revenue: '800', previous_rows: '2', excluded: false, to_recover: false,
    ...overrides,
  })

  it('assembles indicators, Top 10 and the page, with the brands of each customer', async () => {
    const pool = fakePool([
      [/WITH hist AS/, [row('C-1'), row('C-2', { revenue: '500', previous_revenue: '700', master_name: 'Maestro 2' }), row('GEN', { revenue: '9000', excluded: true })]],
      [/SELECT m\.customer_id, m\.brand_key, SUM/, [
        { customer_id: 'C-1', brand_key: 'UNVUNIVIEW', revenue: '900' },
        { customer_id: 'C-1', brand_key: 'ZKTECO', revenue: '100' },
        { customer_id: 'C-2', brand_key: 'ZKTECO', revenue: '500' },
      ]],
      [/FROM brand_period_metrics/, [{ brand_key: 'UNVUNIVIEW', brand_label: 'UNV (UNIVIEW)' }, { brand_key: 'ZKTECO', brand_label: 'ZKTECO' }]],
    ])
    const result = await loadCustomerDirectory(pool, {
      brandKeys: ['UNVUNIVIEW', 'ZKTECO'], period: '2026-11', cutoff: CUTOFF, calendar: EMPTY_CALENDAR, limit: 50, offset: 0,
    })

    expect(result.kpis).toMatchObject({ activeCustomers: 2, revenue: 1500, excluded: { customers: 1, revenue: 9000 } })
    expect(result.top10.map((item: { customerId: string }) => item.customerId)).toEqual(['C-1', 'C-2'])
    expect(result.page.rows[0]).toMatchObject({ customerId: 'GEN', excluded: true })
    expect(result.page.rows.find((item: { customerId: string }) => item.customerId === 'C-1').brands).toEqual({ count: 2, labels: ['UNV (UNIVIEW)', 'ZKTECO'] })
    expect(result.page.rows.find((item: { customerId: string }) => item.customerId === 'C-2').customerName).toBe('Maestro 2')
    expect(result.evaluation.evaluable).toBe(true)
    // Three reads: the facts, the brands of the page and the labels. No profit anywhere.
    expect(pool.queries.every((query) => !/gross_profit/.test(query.text))).toBe(true)
  })

  it('sections: only what is asked is read', async () => {
    const pool = fakePool([[/WITH hist AS/, [row('C-1')]]])
    const result = await loadCustomerDirectory(pool, {
      brandKeys: null, period: '2026-11', cutoff: CUTOFF, calendar: EMPTY_CALENDAR, sections: ['summary'],
    })

    expect(result.kpis).not.toBeNull()
    expect(result.top10).toBeNull()
    expect(result.page).toBeNull()
    expect(pool.queries).toHaveLength(1)
  })
})

const FICHA_ANSWERS = (overrides: Partial<Record<string, Row[]>> = {}): Answers => [
  [/SELECT customer_id FROM brand_customer_period_metrics\s+WHERE customer_id = \$1/, overrides.resolve ?? [{ customer_id: 'C-1' }]],
  [/FROM customers WHERE customer_id/, overrides.master ?? [{ name: 'Cliente Uno SA', kam: 'Ana KAM', sales_rep: 'Beto Rep' }]],
  [/FROM brand_manufacturer_customers WHERE customer_id/, overrides.exclusions ?? []],
  [/AS revenue_12m/, overrides.mix ?? [
    { brand_key: 'UNVUNIVIEW', sales_name: 'Cliente Uno', first_period: '2025-01', last_sale: '2026-11-20', revenue_12m: '90000', previous_revenue_12m: '60000' },
    { brand_key: 'ZKTECO', sales_name: 'Cliente Uno', first_period: '2025-03', last_sale: '2026-07-02', revenue_12m: '10000', previous_revenue_12m: '30000' },
  ]],
  [/BOOL_AND/, overrides.series ?? [
    { period_id: '2026-10', revenue: '8000', gross_profit: '2000', cost_hidden: false, documents: '3', products: '4', brands: '2' },
    { period_id: '2026-11', revenue: '9000', gross_profit: null, cost_hidden: true, documents: '2', products: '3', brands: '1' },
  ]],
  [/AS previous_rows/, overrides.pairs ?? [
    { brand_key: 'UNVUNIVIEW', revenue: '9000', current_rows: '4', previous_revenue: '5000', previous_rows: '3' },
    { brand_key: 'ZKTECO', revenue: '0', current_rows: '0', previous_revenue: '4000', previous_rows: '1' },
  ]],
  [/total_items/, overrides.top ?? [
    { item_key: 'P-1', item_code: 'P-1', model: 'M1', revenue: '5000', quantity: '10', last_sale: '2026-11-20', total_items: '7' },
  ]],
  [/HAVING SUM\(f\.revenue\) FILTER/, overrides.leftProducts ?? [
    { brand_key: 'ZKTECO', item_key: 'P-9', item_code: 'P-9', model: null, base_revenue: '2500' },
  ]],
  [/SELECT \* FROM \(/, overrides.leftBrands ?? [
    { brand_key: 'ZKTECO', customer_id: 'C-1', base_revenue: '4000', avg_monthly_revenue: '2000', last_sale_date: '2026-07-02' },
  ]],
  [/app_user_brand_assignments/, overrides.pms ?? [{ brand_key: 'UNVUNIVIEW', id: 7, name: 'PM Uno' }, { brand_key: 'ZKTECO', id: 8, name: 'PM Dos' }]],
  [/FROM pm_actions/, overrides.actions ?? [{ id: 55, brand_key: 'ZKTECO', origin_rule_code: 'customer.left-brand', status: 'open' }]],
  [/FROM brand_period_metrics/, [{ brand_key: 'UNVUNIVIEW', brand_label: 'UNV (UNIVIEW)' }, { brand_key: 'ZKTECO', brand_label: 'ZKTECO' }]],
  [/WITH facts AS/, overrides.driver ?? [{
    customer_id: 'C-1', customer_name: 'Cliente Uno', revenue: '9000', previous_revenue: '5000', current_rows: '4', documents: '2',
    active_months: '4', last_previous_sale: '2026-10-15', first_sale: '2025-01-10', project_documents: '0', projects: null,
  }]],
]

const FICHA = {
  customerId: 'C-1', brandKeys: ['UNVUNIVIEW', 'ZKTECO'], brand: null, period: '2026-11', cutoff: CUTOFF, calendar: EMPTY_CALENDAR, costScope: ALL,
}

describe('CU-001 ficha', () => {
  it('a customer without sales in the brands of the view is not found, and nothing else is read', async () => {
    const pool = fakePool([[/FROM brand_customer_period_metrics/, []]])

    expect(await loadCustomerFicha(pool, FICHA)).toBeNull()
    // The exact id and the normalized one.
    expect(pool.queries).toHaveLength(2)
    expect(resolveCustomerQueries('c-1', ['UNVUNIVIEW'])[1].text).toContain('UPPER(BTRIM(customer_id)) = UPPER(BTRIM($1))')
  })

  it('header: master name, KAM and sales representative (no contact data), status and the brands to filter by', async () => {
    const ficha = await loadCustomerFicha(fakePool(FICHA_ANSWERS()), FICHA)

    expect(ficha.header).toMatchObject({
      customerId: 'C-1', customerName: 'Cliente Uno SA', kam: 'Ana KAM', salesRep: 'Beto Rep', excluded: false,
    })
    expect(Object.keys(ficha.header).sort()).toEqual(['brandOptions', 'customerId', 'customerName', 'excluded', 'kam', 'salesRep', 'status'])
    expect(ficha.header.brandOptions).toEqual([
      { id: '', label: 'Todas las marcas' },
      { id: 'UNVUNIVIEW', label: 'UNV (UNIVIEW)' },
      { id: 'ZKTECO', label: 'ZKTECO' },
    ])
    expect(ficha.header.status.code).toBe('active')
  })

  it('the name falls back to the one of the sales, then to the code', async () => {
    const noMaster = await loadCustomerFicha(fakePool(FICHA_ANSWERS({ master: [] })), FICHA)

    expect(noMaster.header.customerName).toBe('Cliente Uno')
    expect(noMaster.header).toMatchObject({ kam: null, salesRep: null })
  })

  it('indicators: the period against the equivalent, 12 closed months against the 12 before, last purchase, active brands and products', async () => {
    const { kpis } = await loadCustomerFicha(fakePool(FICHA_ANSWERS()), FICHA)

    expect(kpis.period).toMatchObject({ revenue: 9000, previousRevenue: 9000, variation: 0 })
    expect(kpis.year).toMatchObject({ revenue: 100000, previousRevenue: 90000, from: '2025-11', to: '2026-10' })
    expect(kpis.lastPurchase).toEqual({ date: '2026-11-20', days: 6 })
    expect(kpis.active).toEqual({ brands: 2, products: 7 })
  })

  it('the series has 24 months, null (never 0) for a month without sales, and the profit only when the cost is visible', async () => {
    const { series } = await loadCustomerFicha(fakePool(FICHA_ANSWERS()), FICHA)

    expect(series).toHaveLength(24)
    expect(series[0]).toMatchObject({ hasSales: false, revenue: null, grossProfit: null })
    expect(series.at(-2)).toMatchObject({ period: '2026-10', revenue: 8000, grossProfit: 2000, margin: 0.25, costHidden: false })
    expect(series.at(-1)).toMatchObject({ period: '2026-11', revenue: 9000, grossProfit: null, margin: null, costHidden: true })
  })

  it('the brand mix: 12 months, variation, last purchase and the PM of each brand', async () => {
    const { brandMix } = await loadCustomerFicha(fakePool(FICHA_ANSWERS()), FICHA)

    expect(brandMix[0]).toMatchObject({
      brandKey: 'UNVUNIVIEW', brandLabel: 'UNV (UNIVIEW)', revenue12: 90000, previousRevenue12: 60000, variation: 30000,
      variationPercentage: 0.5, lastPurchaseDate: '2026-11-20', pms: [{ id: 7, name: 'PM Uno' }], excluded: false,
    })
    expect(brandMix[1].pms).toEqual([{ id: 8, name: 'PM Dos' }])
  })

  it('products: the top 12 months and what the customer stopped buying, with key and model', async () => {
    const { products } = await loadCustomerFicha(fakePool(FICHA_ANSWERS()), FICHA)

    expect(products.top).toEqual([{ itemKey: 'P-1', itemCode: 'P-1', model: 'M1', revenue: 5000, quantity: 10, lastPurchaseDate: '2026-11-20' }])
    expect(products.left).toEqual([{ itemKey: 'P-9', itemCode: 'P-9', model: null, brandKey: 'ZKTECO', brandLabel: 'ZKTECO', baseRevenue: 2500 }])
  })

  it('signals: left brand, decline, left products and the opportunity, with impact, action and the open action of the rule', async () => {
    const { signals } = await loadCustomerFicha(fakePool(FICHA_ANSWERS()), FICHA)

    expect(signals.map((signal: { id: string }) => signal.id)).toEqual([
      'left-brand:ZKTECO',
      'left-products:ZKTECO',
      'grows-in-brand:UNVUNIVIEW',
    ])
    expect(signals[0]).toMatchObject({ impact: 4000, existingAction: { id: '55', status: 'open' } })
    expect(signals[1]).toMatchObject({ impact: 2500, existingAction: null })
    expect(signals[2]).toMatchObject({ category: 'opportunity', impact: 4000, profile: { code: 'recurrent' } })
    expect(signals[2].create).toMatchObject({ originEntityType: 'customer', originEntityId: 'C-1', brandId: 'UNV (UNIVIEW)' })
  })

  it('the growth facts are read with the drivers query of ONE customer (its id as $7)', async () => {
    const pool = fakePool(FICHA_ANSWERS())

    await loadCustomerFicha(pool, FICHA)

    const driver = pool.queries.filter((query) => /WITH facts AS/.test(query.text))

    expect(driver).toHaveLength(1)
    expect(driver[0].text).toContain('f.customer_id = $7')
    expect(driver[0].values.at(-1)).toBe('C-1')
    expect(driver[0].values[0]).toBe('UNVUNIVIEW')
  })

  it('before business day 10 of an open month there is no decline nor growth signal', async () => {
    const early = { ...FICHA, cutoff: '2026-11-05' }
    const pool = fakePool(FICHA_ANSWERS())
    const { signals, evaluation } = await loadCustomerFicha(pool, early)

    expect(evaluation.evaluable).toBe(false)
    expect(signals.map((signal: { kind: string }) => signal.kind)).not.toContain('grows_in_brand')
    expect(signals.map((signal: { kind: string }) => signal.kind)).not.toContain('decline')
    expect(pool.queries.some((query) => /WITH facts AS/.test(query.text))).toBe(false)
  })

  it('a generic account has no signals; a manufacturer brand is marked excluded and gives none', async () => {
    const generic = await loadCustomerFicha(fakePool(FICHA_ANSWERS({ exclusions: [{ brand_key: null }] })), FICHA)

    expect(generic.header.excluded).toBe(true)
    expect(generic.signals).toEqual([])

    const manufacturer = await loadCustomerFicha(fakePool(FICHA_ANSWERS({ exclusions: [{ brand_key: 'ZKTECO' }] })), FICHA)

    expect(manufacturer.header.excluded).toBe(false)
    expect(manufacturer.brandMix.find((brand: { brandKey: string }) => brand.brandKey === 'ZKTECO').excluded).toBe(true)
    expect(manufacturer.signals.every((signal: { brandKey: string }) => signal.brandKey !== 'ZKTECO')).toBe(true)
  })

  it('the brand filter restricts the indicators, the series, the products and the signals; the mix keeps every brand', async () => {
    const pool = fakePool(FICHA_ANSWERS())
    const ficha = await loadCustomerFicha(pool, { ...FICHA, brand: 'UNVUNIVIEW' })

    expect(ficha.brand).toBe('UNVUNIVIEW')
    expect(ficha.brandMix).toHaveLength(2)
    expect(ficha.kpis.year.revenue).toBe(90000)

    const series = pool.queries.find((query) => /BOOL_AND/.test(query.text))!
    const mix = pool.queries.find((query) => /AS revenue_12m/.test(query.text))!

    expect(series.values[1]).toEqual(['UNVUNIVIEW'])
    expect(mix.values[1]).toEqual(['UNVUNIVIEW', 'ZKTECO'])
  })
})

describe('CU-001 the cost rule in the SQL (SEC-003D)', () => {
  const profitCondition = (scope: object) => customerSeriesQuery('C-1', ['UNVUNIVIEW', 'ZKTECO'], WINDOWS, scope)

  it('all the cost: visible; no cost access: never visible (FALSE); assigned: only those brands, bound as a parameter', () => {
    expect(profitCondition({ mode: 'all' }).text).toContain('BOOL_AND(TRUE)')
    expect(profitCondition({ mode: 'none' }).text).toContain('BOOL_AND(FALSE)')
    expect(profitCondition(undefined).text).toContain('BOOL_AND(FALSE)')

    const assigned = profitCondition({ mode: 'assigned', brandKeys: ['UNVUNIVIEW'] })

    expect(assigned.text).toContain('BOOL_AND(brand_key(f.brand) = ANY($5::TEXT[]))')
    expect(assigned.values.at(-1)).toEqual(['UNVUNIVIEW'])
  })

  it('the profit is a sum only when EVERY row of the month is visible (never a partial sum)', () => {
    const { text } = profitCondition({ mode: 'all' })

    expect(text).toContain('CASE WHEN BOOL_AND(TRUE) THEN SUM(f.gross_profit) END AS gross_profit')
    expect(text).toContain('NOT BOOL_AND(TRUE) AS cost_hidden')
  })

  it('the brand mix and the pair windows read revenue only', () => {
    expect(customerBrandMixQuery('C-1', null, WINDOWS).text).not.toMatch(/gross_profit/)
  })
})

describe('CU-001 view consistency and Top 10 of a brand', () => {
  it('compares the view with sales_facts by brand, customer and period', () => {
    const queries = viewConsistencyQueries(['UNVUNIVIEW'], 5)

    expect(queries.differences.text).toContain('FULL JOIN m ON m.brand_key = s.brand_key AND m.customer_id = s.customer_id AND m.period_id = s.period_id')
    expect(queries.differences.values).toEqual([['UNVUNIVIEW'], 5])
    expect(viewConsistencyQueries(null).counts.values).toEqual([null])
  })

  it('reports the counts and the rows that differ', async () => {
    const pool = fakePool([
      [/AS fact_rows/, [{ fact_rows: '1000', view_rows: '998' }]],
      [/different_rows/, [{ brand_key: 'ZKTECO', customer_id: 'C-9', period_id: '2026-10', fact_revenue: '10', view_revenue: null, fact_documents: '1', view_documents: null, different_rows: '2' }]],
    ])

    expect(await loadViewConsistency(pool, null)).toEqual({
      factRows: 1000,
      viewRows: 998,
      differentRows: 2,
      samples: [{ brandKey: 'ZKTECO', customerId: 'C-9', period: '2026-10', factRevenue: 10, viewRevenue: null, factDocuments: 1, viewDocuments: null }],
    })
  })

  it('the Top 10 of a brand leaves out the manufacturer and generic accounts and the sales without a customer code', () => {
    const { sql, params } = brandTopCustomersQuery('UNVUNIVIEW', WINDOWS.comparison!)

    expect(sql).toContain('NOT is_manufacturer AND current_rows > 0')
    expect(sql).toContain("customer_id <> ''")
    expect(sql).toContain('SUM(revenue) OVER () AS total_revenue')
    expect(params[0]).toBe('UNVUNIVIEW')
    expect(params.at(-1)).toBe(10)
  })

  it('the concentration is the Top 10 over the revenue of the same population', async () => {
    const pool = fakePool([[/total_revenue/, [
      { customer_id: 'A', customer_name: 'Uno', revenue: '600', previous_revenue: '300', last_sale_date: '2026-11-20', total_revenue: '1000' },
      { customer_id: 'B', customer_name: null, revenue: '200', previous_revenue: '0', last_sale_date: '2026-11-10', total_revenue: '1000' },
    ]]])
    const result = await loadBrandTopCustomers(pool, 'UNVUNIVIEW', WINDOWS.comparison!)

    expect(result.concentration).toEqual({ top10Revenue: 800, totalRevenue: 1000, sharePercent: 0.8 })
    expect(result.top10[0]).toMatchObject({ customerId: 'A', sharePercent: 0.6, variationPercentage: 1 })
    expect(result.top10[1]).toMatchObject({ variationPercentage: null })
  })
})
