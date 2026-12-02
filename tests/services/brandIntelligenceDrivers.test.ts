// MB-004: "Clientes que impulsan la venta" — the rules (profile, kind of sale,
// action, reading of a product), the assembly of the block and the SQL builders.
// The example data follow the real case that defined the rules: ZKTECO SenseFace,
// November 2026 against October 2026.

import { describe, expect, it } from 'vitest'

import {
  BRAND_INTELLIGENCE_RULES,
  buildDrivers,
  classifyDriverCustomer,
  driverWindows,
  productReading,
} from '../../server/services/brandIntelligenceRules.js'

import {
  driverCustomerProductsQuery,
  driverCustomersQuery,
  driverProductsQuery,
  loadDriverCustomerPage,
  loadDrivers,
} from '../../server/services/brandIntelligenceService.js'

const flat = (sql: string) => sql.replace(/\s+/g, ' ').trim()
const WINDOWS = driverWindows('2026-11')
const COMPARISON = { currentFrom: '2026-11-01', currentTo: '2026-11-30', previousFrom: '2026-10-01', previousTo: '2026-10-31' }

interface Facts {
  firstSale?: string | null
  lastPreviousSale?: string | null
  activeMonths?: number
  documents?: number
  projectDocuments?: number
}

const classify = (facts: Facts) => classifyDriverCustomer(facts, WINDOWS)

describe('MB-004 constants (each one has its base)', () => {
  it('uses the decisions of the manager and the rules already approved', () => {
    const drivers = BRAND_INTELLIGENCE_RULES.drivers

    expect(drivers.version).toBe('impulsores-v1')
    expect(drivers.customerRows).toBe(BRAND_INTELLIGENCE_RULES.decline.explainRows)
    expect(drivers.productRows).toBe(BRAND_INTELLIGENCE_RULES.rowsPerList)
    expect(drivers.productsPerCustomer).toBe(3)
    expect(drivers.recurrent).toEqual({ lookbackMonths: 6, minimumMonths: 3 })
    expect(drivers.recoveredAfterInactiveMonths).toBe(2)
    expect(drivers.singleCustomerShare).toBe(0.7)
    expect(drivers.trendMinimumCustomers).toBe(3)
    expect(Object.isFrozen(drivers)).toBe(true)
    expect(BRAND_INTELLIGENCE_RULES.notes.drivers).toContain('Dar seguimiento')
  })

  it('the windows of november: the month, the 6 months before it and the recovered limit', () => {
    expect(WINDOWS).toEqual({ monthStart: '2026-11-01', historyFrom: '2026-05-01', recoveredBefore: '2026-09-01' })
    expect(driverWindows('2027-01')).toEqual({ monthStart: '2027-01-01', historyFrom: '2026-07-01', recoveredBefore: '2026-11-01' })
  })
})

describe('MB-004 profile, kind of sale and action of a customer', () => {
  it('Nuevo: the first purchase of the brand is in the month -> Dar seguimiento (even with a project)', () => {
    expect(classify({ firstSale: '2026-11-09', documents: 7 })).toMatchObject({
      profile: 'new', profileLabel: 'Nuevo', saleType: 'multiple', action: 'follow_up', actionLabel: 'Dar seguimiento',
    })
    expect(classify({ firstSale: '2026-11-09', documents: 1, projectDocuments: 1 })).toMatchObject({
      profile: 'new', saleType: 'project', action: 'follow_up',
    })
  })

  it('Recuperado: history and no purchase in the 2 months before -> Dar seguimiento, even with one invoice', () => {
    // TVCenlinea: no ZKTECO since 2022, one invoice of 200 pieces.
    const tvc = classify({ firstSale: '2020-07-14', lastPreviousSale: '2022-04-01', activeMonths: 0, documents: 1 })

    expect(tvc).toMatchObject({ profile: 'recovered', saleType: 'single', action: 'follow_up' })
    expect(tvc.reason).toBe('Sin compra de la marca desde 2022-04-01.')
    // A purchase on the last day of August is still 2 months without purchase (sep and oct).
    expect(classify({ firstSale: '2019-01-01', lastPreviousSale: '2026-08-31', activeMonths: 4 }).profile).toBe('recovered')
    // A purchase in September is not.
    expect(classify({ firstSale: '2019-01-01', lastPreviousSale: '2026-09-01', activeMonths: 4 }).profile).toBe('recurrent')
  })

  it('Recurrente: 3 of the 6 previous months -> Cuidar, also when part of it is a project', () => {
    expect(classify({ firstSale: '2018-01-09', lastPreviousSale: '2026-10-30', activeMonths: 6, documents: 47 })).toMatchObject({
      profile: 'recurrent', action: 'care', actionLabel: 'Cuidar',
    })
    // YE Technologies: 5 of 6 months, one of its invoices is PROY3733.
    expect(classify({ firstSale: '2021-05-03', lastPreviousSale: '2026-10-30', activeMonths: 5, documents: 20, projectDocuments: 1 })).toMatchObject({
      profile: 'recurrent', saleType: 'project', action: 'care',
    })
    expect(classify({ firstSale: '2021-05-03', lastPreviousSale: '2026-10-30', activeMonths: 3 }).profile).toBe('recurrent')
  })

  it('Ocasional: one invoice or a project -> Venta puntual; several invoices -> Dar seguimiento', () => {
    const occasional = { firstSale: '2020-05-26', lastPreviousSale: '2026-09-02', activeMonths: 2 }

    expect(classify({ ...occasional, documents: 1 })).toMatchObject({ profile: 'occasional', saleType: 'single', action: 'one_off', actionLabel: 'Venta puntual' })
    expect(classify({ ...occasional, documents: 1, projectDocuments: 1 })).toMatchObject({ saleType: 'project', action: 'one_off' })
    // A project wins over several invoices.
    expect(classify({ ...occasional, documents: 3, projectDocuments: 1 })).toMatchObject({ saleType: 'project', action: 'one_off' })
    // CT Internacional del Noroeste: occasional with 2 invoices.
    expect(classify({ ...occasional, documents: 2 })).toMatchObject({ saleType: 'multiple', action: 'follow_up' })
    expect(classify({ ...occasional, documents: 2 }).reason).toBe('Compró en 2 de los 6 meses previos.')
  })
})

describe('MB-004 reading of a product', () => {
  it('a peak of one customer from 70 %, a trend from 3 customers, otherwise few customers', () => {
    expect(productReading(5, 0.74)).toBe('single_customer')
    expect(productReading(1, 1)).toBe('single_customer')
    expect(productReading(34, 0.27)).toBe('trend')
    expect(productReading(3, 0.69)).toBe('trend')
    expect(productReading(2, 0.6)).toBe('few_customers')
    expect(productReading(0, null)).toBeNull()
  })
})

// The SenseFace case, reduced: 2A grew with many customers, 7A with one customer.
const customer = (id: string, revenue: number, previousRevenue: number, facts: Facts & { customerName?: string, projects?: string[] }) => ({
  customerId: id,
  customerName: facts.customerName ?? id,
  revenue,
  previousRevenue,
  documents: facts.documents ?? 1,
  projectDocuments: facts.projectDocuments ?? 0,
  projects: facts.projects ?? [],
  activeMonths: facts.activeMonths ?? 0,
  lastPreviousSale: facts.lastPreviousSale ?? null,
  firstSale: facts.firstSale ?? '2018-01-01',
})

const CUSTOMERS = [
  customer('CYBER', 1_129_715, 166_531, { customerName: 'CYBERPUERTA', firstSale: '2018-01-09', lastPreviousSale: '2026-10-30', activeMonths: 6, documents: 47 }),
  customer('TVC', 275_930, 0, { customerName: 'TVCENLINEA', firstSale: '2020-07-14', lastPreviousSale: '2022-04-01', documents: 1 }),
  customer('ROJAS', 254_820, 0, { firstSale: '2026-11-09', documents: 7 }),
  customer('YE', 141_086, 941, { firstSale: '2021-05-03', lastPreviousSale: '2026-10-30', activeMonths: 5, documents: 20, projectDocuments: 1, projects: ['PROY3733'] }),
  customer('CT', 127_084, 0, { firstSale: '2020-05-26', lastPreviousSale: '2026-09-02', activeMonths: 2, documents: 2 }),
  customer('AJ', 29_046, 0, { firstSale: '2026-09-21', lastPreviousSale: '2026-09-21', activeMonths: 1, documents: 1 }),
  customer('SMALL', 1_500, 1_000, { firstSale: '2018-04-23', lastPreviousSale: '2026-10-09', activeMonths: 1 }),
  customer('DOWN', 1_000, 5_000, { firstSale: '2018-04-23', lastPreviousSale: '2026-10-09', activeMonths: 4 }),
]

const PRODUCTS = [
  {
    itemKey: 'CC023ZKT40', itemCode: 'CC023ZKT40', model: 'SENSEFACE 2A', revenue: 1_285_641, previousRevenue: 0,
    risingCustomers: [
      { customerId: 'CYBER', growth: 347_390 },
      { customerId: 'TVC', growth: 275_930 },
      { customerId: 'ROJAS', growth: 225_949 },
      { customerId: 'CT', growth: 127_084 },
    ],
  },
  {
    itemKey: 'CC023ZKT41', itemCode: 'CC023ZKT41', model: 'SENSEFACE 7A', revenue: 184_083, previousRevenue: 133_424,
    risingCustomers: [
      { customerId: 'CYBER', growth: 111_162 },
      { customerId: 'GONE', growth: 39_000 },
    ],
  },
]

const build = (extra: Partial<Parameters<typeof buildDrivers>[0]> = {}) => buildDrivers({
  evaluable: true,
  customers: CUSTOMERS,
  products: PRODUCTS,
  productCount: 7,
  customerProducts: new Map([['CYBER', [
    { itemKey: 'A', itemCode: 'A', model: null, revenue: 3, previousRevenue: 0, growth: 3 },
    { itemKey: 'B', itemCode: 'B', model: null, revenue: 2, previousRevenue: 0, growth: 2 },
    { itemKey: 'C', itemCode: 'C', model: null, revenue: 1, previousRevenue: 0, growth: 1 },
    { itemKey: 'D', itemCode: 'D', model: null, revenue: 0.5, previousRevenue: 0, growth: 0.5 },
  ]]]),
  windows: WINDOWS,
  ...extra,
})

describe('MB-004 the block "Clientes que impulsan la venta"', () => {
  it('while it cannot be judged (open month before business day 10) there is nothing', () => {
    expect(build({ evaluable: false })).toEqual({ version: 'impulsores-v1', evaluable: false, customers: null, products: null })
  })

  it('the customers that grew: count and amount complete, the list from $1,000, largest first', () => {
    const { customers } = build()

    expect(customers!.count).toBe(7)
    expect(customers!.belowMinimum).toBe(1)
    expect(customers!.amount).toBe(963_184 + 275_930 + 254_820 + 140_145 + 127_084 + 29_046 + 500)
    expect(customers!.rows.map((row: { customerId: string }) => row.customerId)).toEqual(['CYBER', 'TVC', 'ROJAS', 'YE', 'CT', 'AJ'])
  })

  it('the split by action covers every customer that grew', () => {
    const { byAction } = build().customers!

    expect(byAction.follow_up).toEqual({ count: 3, amount: 275_930 + 254_820 + 127_084 })
    expect(byAction.care).toEqual({ count: 2, amount: 963_184 + 140_145 })
    expect(byAction.one_off).toEqual({ count: 2, amount: 29_046 + 500 })
  })

  it('each listed customer says its profile, its kind of sale, its projects, its action and at most 3 products', () => {
    const rows = build().customers!.rows
    const cyber = rows.find((row: { customerId: string }) => row.customerId === 'CYBER')!
    const ye = rows.find((row: { customerId: string }) => row.customerId === 'YE')!

    expect(cyber).toMatchObject({ profile: 'recurrent', action: 'care', growth: 963_184, documents: 47 })
    expect(cyber.products.map((item: { itemCode: string }) => item.itemCode)).toEqual(['A', 'B', 'C'])
    expect(ye).toMatchObject({ saleType: 'project', projects: ['PROY3733'], action: 'care' })
    expect(rows.find((row: { customerId: string }) => row.customerId === 'TVC')).toMatchObject({ profile: 'recovered', action: 'follow_up', products: [] })
  })

  it('a product with many customers is a trend, with the mix of profiles of the customers that raised it', () => {
    const [senseFace2A] = build().products!.rows

    expect(senseFace2A).toMatchObject({
      itemCode: 'CC023ZKT40',
      growth: 1_285_641,
      growthPercentage: null,
      customersUp: 4,
      profiles: { new: 1, recovered: 1, recurrent: 1, occasional: 1, unknown: 0 },
      reading: 'trend',
      readingLabel: 'Tendencia',
    })
    expect(senseFace2A.topCustomers).toHaveLength(3)
    expect(senseFace2A.topCustomers[0]).toMatchObject({ customerId: 'CYBER', customerName: 'CYBERPUERTA', profile: 'recurrent', action: 'care' })
    expect(senseFace2A.topCustomerShare).toBeCloseTo(347_390 / 976_353, 4)
  })

  it('a product where one customer explains 70 % or more is a peak of one customer', () => {
    const senseFace7A = build().products!.rows[1]

    expect(senseFace7A).toMatchObject({ customersUp: 2, reading: 'single_customer', readingLabel: 'Pico de un cliente' })
    expect(senseFace7A.growthPercentage).toBeCloseTo(50_659 / 133_424, 4)
    expect(senseFace7A.topCustomerShare).toBeCloseTo(111_162 / 150_162, 4)
    // A customer of the product that is not among the buyers of the month has no profile (never invented).
    expect(senseFace7A.profiles.unknown).toBe(1)
    expect(senseFace7A.topCustomers[1]).toMatchObject({ customerId: 'GONE', customerName: null, profile: null })
  })

  it('the count of products is every product that grew, the list only the top', () => {
    expect(build().products).toMatchObject({ count: 7 })
    expect(build().products!.rows).toHaveLength(2)
  })
})

describe('MB-004 SQL builders', () => {
  it('the customers of the month with the facts of their profile, without manufacturer or generic accounts', () => {
    const query = driverCustomersQuery('ZKTECO', COMPARISON, WINDOWS)
    const sql = flat(query.sql)

    expect(query.params).toEqual(['ZKTECO', '2026-11-01', '2026-11-30', '2026-10-01', '2026-10-31', '2026-05-01'])
    expect(sql).toContain('brand_manufacturer_customers')
    expect(sql).toContain('NULLIF(f.customer_id, \'\') IS NOT NULL')
    expect(sql).toContain('MIN(f.sale_date)::TEXT AS first_sale')
    expect(sql).toContain("COUNT(DISTINCT TO_CHAR(f.sale_date, 'YYYY-MM')) FILTER (WHERE f.sale_date >= $6::DATE AND f.sale_date < $2::DATE) AS active_months")
    expect(sql).toContain('WHERE pc.current_rows > 0')
  })

  it('the project invoices come from "Facturas por proyecto": invoices of the month, not voided, matched by document', () => {
    const sql = flat(driverCustomersQuery('ZKTECO', COMPARISON, WINDOWS).sql)

    expect(sql).toContain('FROM project_billings pb')
    expect(sql).toContain("pb.document_type = 'invoice' AND NOT pb.is_voided")
    expect(sql).toContain('pb.billing_date BETWEEN $2::DATE AND $3::DATE')
    expect(sql).toContain("REGEXP_REPLACE(UPPER(BTRIM(COALESCE(pb.document_number, ''))), '[[:space:]]+', ' ', 'g')")
    expect(sql).toContain("REGEXP_REPLACE(UPPER(BTRIM(COALESCE(f.document_number, ''))), '[[:space:]]+', ' ', 'g')")
  })

  it('the products that grew from the minimum, with their rising customers and the count of all of them', () => {
    const query = driverProductsQuery('ZKTECO', COMPARISON, 1000, 5)
    const sql = flat(query.sql)

    expect(query.params).toEqual(['ZKTECO', '2026-11-01', '2026-11-30', '2026-10-01', '2026-10-31', 1000, 5])
    expect(sql).toContain('WHERE revenue - previous_revenue >= $6')
    expect(sql).toContain('COUNT(*) OVER () AS rising_items')
    expect(sql).toContain('brand_manufacturer_customers')
    expect(sql).toContain("UPPER(BTRIM(REGEXP_REPLACE(f.product_name, '\\s+', ' ', 'g')))")
  })

  it('the top products of the listed customers, 3 each', () => {
    const query = driverCustomerProductsQuery('ZKTECO', COMPARISON, ['A', 'B'], 3)

    expect(query.params).toEqual(['ZKTECO', '2026-11-01', '2026-11-30', '2026-10-01', '2026-10-31', ['A', 'B'], 3])
    expect(flat(query.sql)).toContain('f.customer_id = ANY($6::TEXT[])')
    expect(flat(query.sql)).toContain('WHERE position <= $7')
  })
})

const row = (id: string, revenue: number, previous: number, extra: Record<string, unknown> = {}) => ({
  customer_id: id,
  customer_name: id,
  revenue: String(revenue),
  previous_revenue: String(previous),
  current_rows: '1',
  documents: '1',
  active_months: '0',
  last_previous_sale: null,
  first_sale: '2018-01-01',
  project_documents: '0',
  projects: null,
  ...extra,
})

function driverPool(customerRows: unknown[], productRows: unknown[] = [], pairRows: unknown[] = []) {
  const calls: string[] = []

  return {
    calls,
    query: async (sql: string) => {
      calls.push(sql)

      if (sql.includes('per_customer_projects')) {
        return { rows: customerRows }
      }

      if (sql.includes('rising_items')) {
        return { rows: productRows }
      }

      if (sql.includes('ROW_NUMBER()')) {
        return { rows: pairRows }
      }

      return { rows: [] }
    },
  }
}

describe('MB-004 reads', () => {
  it('nothing is read while it cannot be judged', async () => {
    const pool = driverPool([])
    const result = await loadDrivers(pool, 'ZKTECO', COMPARISON, '2026-11', false)

    expect(result.evaluable).toBe(false)
    expect(pool.calls).toHaveLength(0)
  })

  it('the products of the customers are read only for the listed ones (from $1,000, top 10)', async () => {
    const pool = driverPool(
      [row('BIG', 5000, 0), row('TINY', 1500, 1000), row('DOWN', 0, 900)],
      [{ item_key: 'X', item_code: 'X', model: null, revenue: '5000', previous_revenue: '0', rising_items: '1', rising_customers: [{ customerId: 'BIG', growth: 5000 }] }],
      [{ customer_id: 'BIG', item_key: 'X', item_code: 'X', model: null, revenue: '5000', previous_revenue: '0' }],
    )
    const result = await loadDrivers(pool, 'ZKTECO', COMPARISON, '2026-11', true)

    expect(result.customers.count).toBe(2)
    expect(result.customers.rows).toHaveLength(1)
    expect(result.customers.rows[0]).toMatchObject({ customerId: 'BIG', profile: 'recovered', products: [{ itemCode: 'X', growth: 5000 }] })
    expect(result.products).toMatchObject({ count: 1, rows: [{ itemCode: 'X', customersUp: 1, reading: 'single_customer' }] })
  })

  it('the filter "Impulsan" pages every customer that grew, classified, with its products', async () => {
    const pool = driverPool(
      [row('A', 300, 100), row('B', 900, 0, { first_sale: '2026-11-03' }), row('C', 50, 10), row('D', 0, 100)],
      [],
      [{ customer_id: 'B', item_key: 'X', item_code: 'X', model: 'M', revenue: '900', previous_revenue: '0' }],
    )
    const page = await loadDriverCustomerPage(pool, 'ZKTECO', COMPARISON, '2026-11', { limit: 2, offset: 0 })

    expect(page.total).toBe(3)
    expect(page.hasMore).toBe(true)
    expect(page.rows.map((item: { customerId: string }) => item.customerId)).toEqual(['B', 'A'])
    expect(page.rows[0]).toMatchObject({ growth: 900, profile: 'new', action: 'follow_up', products: [{ itemCode: 'X', model: 'M' }] })
  })
})

describe('MB-004 "Nuevo" is new in the loaded sales history', () => {
  it('the reason says so: a customer older than the loaded history reads as new', () => {
    expect(classify({ firstSale: '2026-11-06', documents: 1 }).reason).toBe('Primera compra de la marca en el historial cargado.')
    expect(BRAND_INTELLIGENCE_RULES.notes.drivers).toContain('historial de ventas cargado')
  })
})
