// CU-001A: the simulation of Clientes (customerParitySimulation.ts) over sample data. The "today" side is the
// real model of the browser built from the sales; the server side is an ORACLE built from that same model
// (the SQL is checked against the real database by the production script). So the tests check the
// comparison: it sees every type of difference, reports the known ones without failing on them, and is
// deterministic.

import { afterEach, describe, expect, it } from 'vitest'

import { buildBusinessIntelligence } from '../../src/core/business/buildBusinessIntelligence'
import {
  KNOWN_KINDS,
  formatCustomerSimulationReport,
  pickSample,
  seededRandom,
  simulateCustomers,
  type ServerCustomersApi,
  type ServerFicha,
} from '../../src/features/customer-intelligence/simulation/customerParitySimulation'
import { createDirectFetch } from '../../src/features/purchasing-workspace/simulation/purchasingDemandSimulation'
import * as data from './fixtures/routeDatasetsData'

const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
})

const dataset = (name: string, rows: unknown[], extra: Record<string, unknown> = {}) => ({
  ok: true,
  dataset: name,
  data: { normalizedRows: rows, ignoredRows: 0, lastImportedFile: 'a.xlsx', lastImportedAt: '2026-03-13T00:00:00.000Z', ...extra },
})

function wire() {
  globalThis.fetch = createDirectFetch({
    '/api/data/sales': async () => dataset('sales', data.sales, { costHidden: false }),
    '/api/data/customers': async () => dataset('customers', data.customers),
    '/api/data/products': async () => dataset('products', data.productMaster),
  })
}

const { repository } = buildBusinessIntelligence(data.sales, {
  customerMaster: data.customers,
  productMaster: data.productMaster,
})
const PERIOD = '2026-03'
const brandKey = (brand: string) => brand.toUpperCase().replace(/[^A-Z0-9]/g, '')

/** The server as the model says it should be: zero differences by construction. */
function oracle(overrides: Partial<ServerCustomersApi> = {}, tamper?: (id: string, ficha: ServerFicha) => ServerFicha): ServerCustomersApi {
  const periodOf = (id: string, period: string) => repository.customer.findPeriod(id, period)

  return {
    period: PERIOD,
    cutoff: '2026-03-13',
    yearWindow: ['2025-03', '2026-02'],
    brandKey,
    async directory() {
      const rows = repository.getCustomers()
        .filter((customer) => customer.revenue !== 0)
        .map((customer) => ({
          customerId: customer.id,
          customerName: customer.name,
          excluded: false,
          status: { code: 'active' },
          revenue: periodOf(customer.id, PERIOD)?.revenue ?? 0,
        }))

      return { rows, revenue: rows.reduce((total, row) => total + row.revenue, 0), excludedRevenue: 0 }
    },
    async ficha(customerId) {
      const customer = repository.findCustomer(customerId)

      if (!customer) {
        return null
      }

      const periods = new Map(repository.customer.findPeriodsByCustomerId(customerId).map((period) => [period.periodId, period]))
      const ficha: ServerFicha = {
        header: { customerName: customer.name, excluded: false, status: { code: 'active' } },
        kpis: { period: { revenue: periods.get(PERIOD)?.revenue ?? 0 }, active: { brands: 0, products: 0 } },
        series: ['2026-01', '2026-02', '2026-03'].map((period) => {
          const month = periods.get(period)

          return {
            period,
            hasSales: Boolean(month),
            revenue: month?.revenue ?? null,
            grossProfit: month?.grossProfit ?? null,
            costHidden: false,
            documents: month?.documents ?? null,
            products: month?.products.size ?? null,
            brands: month?.brands.size ?? null,
          }
        }),
        brandMix: [...new Set(
          repository.customerBrand.findPeriodsByCustomerId(customerId)
            .filter((period) => period.periodId >= '2025-03' && period.periodId <= '2026-02' && period.revenue > 0)
            .map((period) => brandKey(period.brandId)),
        )].map((key) => ({ brandKey: key, revenue12: 1, positiveMonths12: 1, active12: true })),
      }

      return tamper ? tamper(customerId, ficha) : ficha
    },
    async consistency() {
      return { factRows: 100, viewRows: 100, differentRows: 0, samples: [] }
    },
    ...overrides,
  }
}

describe('CU-001A the sample', () => {
  it('is deterministic and has no repeats: the same customers in every run', () => {
    const customers = Array.from({ length: 1000 }, (_, index) => ({ id: `C${index}`, revenue: 5000 - index }))
    const first = pickSample(customers, 200, 100)
    const second = pickSample(customers, 200, 100)

    expect(first).toEqual(second)
    expect(first.top).toHaveLength(200)
    expect(first.top[0]!.id).toBe('C0')
    expect(first.random).toHaveLength(100)
    expect(new Set([...first.top, ...first.random].map((item) => item.id)).size).toBe(300)
    // The random ones are never from the top 200.
    expect(first.random.every((item) => item.revenue < 5000 - 199)).toBe(true)
  })

  it('takes what there is when there are fewer customers than the sample', () => {
    const small = pickSample([{ id: 'A', revenue: 1 }, { id: 'B', revenue: 2 }], 200, 100)

    expect(small.top.map((item) => item.id)).toEqual(['B', 'A'])
    expect(small.random).toEqual([])
  })

  it('the random numbers repeat with the same seed', () => {
    expect([seededRandom(7)(), seededRandom(7)()]).toEqual([seededRandom(7)(), seededRandom(7)()])
  })
})

describe('CU-001A the simulation', () => {
  it('over consistent data there is nothing to review, and the report says what was compared', async () => {
    wire()

    const report = await simulateCustomers(oracle())

    expect(report.failingKinds).toEqual([])
    expect(report.customersWithSales).toBeGreaterThanOrEqual(3)
    expect(report.sampled.total).toBe(report.customersWithSales)
    expect(report.kinds['history-revenue'].compared).toBeGreaterThan(0)
    expect(report.kinds['brands-12m'].compared).toBe(report.sampled.total)
    expect(report.kinds['directory-total'].different).toBe(0)

    const text = formatCustomerSimulationReport(report)

    expect(text).toContain('SIN DIFERENCIAS EN LOS TIPOS QUE DEBEN SER CERO')
    expect(text).toContain('Venta del periodo (ficha)')
  })

  it('sees a revenue that differs, in the period and in the month by month history', async () => {
    wire()

    const report = await simulateCustomers(oracle({}, (_id, ficha) => ({
      ...ficha,
      kpis: { ...ficha.kpis, period: { revenue: ficha.kpis.period.revenue + 50 } },
      series: ficha.series.map((month) => (month.revenue === null ? month : { ...month, revenue: month.revenue + 1 })),
    })))

    expect(report.kinds['period-revenue'].different).toBeGreaterThan(0)
    expect(report.kinds['history-revenue'].different).toBeGreaterThan(0)
    expect(report.failingKinds).toEqual(expect.arrayContaining(['period-revenue', 'history-revenue']))
    expect(formatCustomerSimulationReport(report)).toContain('DIFERENCIAS A REVISAR')
  })

  it('sees the profit, the brands, the brand mix and the name', async () => {
    wire()

    const report = await simulateCustomers(oracle({}, (_id, ficha) => ({
      ...ficha,
      header: { ...ficha.header, customerName: 'Otro nombre' },
      series: ficha.series.map((month) => (month.hasSales ? { ...month, grossProfit: (month.grossProfit ?? 0) + 5, brands: (month.brands ?? 0) + 1 } : month)),
      brandMix: [...ficha.brandMix, { brandKey: 'INVENTADA', revenue12: 10, positiveMonths12: 1, active12: true }],
    })))

    for (const kind of ['name', 'history-gross-profit', 'history-brands', 'brands-12m'] as const) {
      expect(report.kinds[kind].different, kind).toBeGreaterThan(0)
    }
  })

  it('the documents, the distinct products and the status are REPORTED but do not fail the run', async () => {
    wire()

    const report = await simulateCustomers(oracle({}, (_id, ficha) => ({
      ...ficha,
      series: ficha.series.map((month) => (month.hasSales ? { ...month, documents: 99, products: 99 } : month)),
    })))

    expect(KNOWN_KINDS).toEqual(['history-documents', 'history-products', 'status'])
    expect(report.kinds['history-documents'].different).toBeGreaterThan(0)
    expect(report.kinds['history-products'].different).toBeGreaterThan(0)
    expect(report.failingKinds).toEqual([])

    const text = formatCustomerSimulationReport(report)

    expect(text).toContain('INF Historial 24 meses · documentos (conocida)')
    expect(text).toContain('INF Historial 24 meses · productos distintos (conocida)')
  })

  it('the status against the current lifecycle: the changes are listed by transition', async () => {
    wire()

    // The oracle says "lost" for everybody: the current rule says active/new/recovered for those who bought.
    const report = await simulateCustomers(oracle({
      async directory() {
        const rows = repository.getCustomers()
          .filter((customer) => customer.revenue !== 0)
          .map((customer) => ({
            customerId: customer.id,
            customerName: customer.name,
            excluded: false,
            status: { code: 'lost' },
            revenue: repository.customer.findPeriod(customer.id, PERIOD)?.revenue ?? 0,
          }))

        return { rows, revenue: rows.reduce((total, row) => total + row.revenue, 0), excludedRevenue: 0 }
      },
    }))

    expect(report.kinds.status.different).toBeGreaterThan(0)
    expect(report.statusTransitions.every((transition) => transition.to === 'lost')).toBe(true)
    expect(formatCustomerSimulationReport(report)).toContain('Cambios de estado (hoy → servidor):')
    expect(report.failingKinds).toEqual([])
  })

  it('a stale view (rows that differ from sales_facts) fails the run and is listed', async () => {
    wire()

    const report = await simulateCustomers(oracle({
      async consistency() {
        return { factRows: 100, viewRows: 98, differentRows: 3, samples: [{ brandKey: 'ZKTECO', customerId: 'C-9', period: '2026-03' }] }
      },
    }))

    expect(report.failingKinds).toContain('view-consistency')
    expect(formatCustomerSimulationReport(report)).toContain('"customerId":"C-9"')
  })

  it('the total of the period must add up: the server may only leave out the manufacturers', async () => {
    wire()

    const report = await simulateCustomers(oracle({
      async directory() {
        const real = await oracle().directory()

        return { ...real, revenue: real.revenue - 1000 }
      },
    }))

    expect(report.failingKinds).toContain('directory-total')
  })

  it('a customer that the server does not know is a difference', async () => {
    wire()

    const report = await simulateCustomers(oracle({ ficha: async () => null }))

    expect(report.kinds.name.different).toBe(report.sampled.total)
    expect(report.failingKinds).toContain('name')
  })
})

describe('CU-001A the simulation explains a brand that differs', () => {
  it('names the brand and what each side has (the net of the 12 months and the months with a purchase)', async () => {
    wire()

    const report = await simulateCustomers(oracle({}, (_id, ficha) => ({
      ...ficha,
      // The server says this brand is not active; the model has purchases of it.
      brandMix: ficha.brandMix.map((brand, index) => (index === 0 ? { ...brand, revenue12: -300, positiveMonths12: 0, active12: false } : brand)),
    })))

    expect(report.kinds['brands-12m'].different).toBeGreaterThan(0)
    expect(report.kinds['brands-12m'].samples[0]).toMatch(/servidor suma 12 m -300, 0 meses con compra · hoy \[/)
  })

  it('a brand whose net is below zero but had purchases is NOT a difference (the rule is a purchase, as in the model)', async () => {
    wire()

    const report = await simulateCustomers(oracle({}, (_id, ficha) => ({
      ...ficha,
      brandMix: ficha.brandMix.map((brand) => ({ ...brand, revenue12: -300, positiveMonths12: 2, active12: true })),
    })))

    expect(report.kinds['brands-12m'].different).toBe(0)
  })
})
