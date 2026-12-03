// PR-001A: the simulation of Productos (productParitySimulation.ts) over sample data. The "today" side is the real
// model of the browser built from the sales; the server side is an ORACLE built from that same model (the SQL is
// checked against the real database by the production script). So the tests check the comparison: it sees every type of
// difference, reports the ones with new rules without failing on them, and is deterministic.

import { afterEach, describe, expect, it } from 'vitest'

import { buildBusinessIntelligence } from '../../src/core/business/buildBusinessIntelligence'
import {
  KNOWN_KINDS,
  formatProductSimulationReport,
  normalizeItemKey,
  pickSample,
  seededRandom,
  simulateProducts,
  type ServerProductFicha,
  type ServerProductsApi,
} from '../../src/features/product-intelligence/simulation/productParitySimulation'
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
    '/api/data/products': async () => dataset('products', data.productMaster),
  })
}

const { repository } = buildBusinessIntelligence(data.sales, { productMaster: data.productMaster })
const PERIOD = '2026-03'

/** The server as the model says it should be: zero differences by construction. */
function oracle(overrides: Partial<ServerProductsApi> = {}, tamper?: (id: string, ficha: ServerProductFicha) => ServerProductFicha | null): ServerProductsApi {
  return {
    period: PERIOD,
    cutoff: '2026-03-13',
    wholeMonthWindow: true,
    async directory() {
      return {
        rows: repository.getProducts()
          .filter((product) => product.revenue !== 0)
          .map((product) => ({
            itemKey: normalizeItemKey(product.id),
            revenue: repository.product.findPeriod(product.id, PERIOD)?.revenue ?? 0,
            state: { code: 'active' },
          })),
      }
    },
    async ficha(itemKey) {
      const product = repository.findProduct(itemKey)

      if (!product) {
        return null
      }

      const periods = new Map(repository.product.findTimeline(product.id).map((period) => [period.periodId, period]))
      const current = periods.get(PERIOD)
      const ficha: ServerProductFicha = {
        header: { itemKey, state: { code: 'active' } },
        kpis: {
          period: { revenue: current?.revenue ?? 0, quantity: current?.quantity ?? 0, customers: current?.customers.size ?? 0 },
          customers: { concentration: { alert: false, topCustomer: null } },
        },
        series: ['2026-01', '2026-02', '2026-03'].map((period) => {
          const month = periods.get(period)

          return {
            period,
            hasSales: Boolean(month),
            revenue: month?.revenue ?? null,
            grossProfit: month?.grossProfit ?? null,
            costHidden: false,
            quantity: month?.quantity ?? null,
            customers: month?.customers.size ?? null,
          }
        }),
        customers: { lost: { count: 0 } },
      }

      return tamper ? tamper(itemKey, ficha) : ficha
    },
    ...overrides,
  }
}

describe('PR-001A the sample', () => {
  it('is deterministic and has no repeats: the same products in every run', () => {
    const products = Array.from({ length: 1000 }, (_, index) => ({ id: `P${index}`, revenue: 5000 - index }))
    const first = pickSample(products, 200, 100)
    const second = pickSample(products, 200, 100)

    expect(first).toEqual(second)
    expect(first.top).toHaveLength(200)
    expect(first.top[0]!.id).toBe('P0')
    expect(first.random).toHaveLength(100)
    expect(new Set([...first.top, ...first.random].map((item) => item.id)).size).toBe(300)
    expect(first.random.every((item) => item.revenue < 5000 - 199)).toBe(true)
  })

  it('takes what there is when there are fewer products than the sample, and the random numbers repeat with the same seed', () => {
    const small = pickSample([{ id: 'A', revenue: 1 }, { id: 'B', revenue: 2 }], 200, 100)

    expect(small.top.map((item) => item.id)).toEqual(['B', 'A'])
    expect(small.random).toEqual([])
    expect([seededRandom(7)(), seededRandom(7)()]).toEqual([seededRandom(7)(), seededRandom(7)()])
  })

  it('the item key is the one of Mi día', () => {
    expect(normalizeItemKey('  ipc-a1   2mp ')).toBe('IPC-A1 2MP')
  })
})

describe('PR-001A the simulation', () => {
  it('over consistent data there is nothing to review, and the report says what was compared', async () => {
    wire()

    const report = await simulateProducts(oracle())

    expect(report.failingKinds).toEqual([])
    expect(report.productsWithSales).toBeGreaterThanOrEqual(3)
    expect(report.sampled.total).toBe(report.productsWithSales)
    expect(report.kinds['history-revenue'].compared).toBeGreaterThan(0)
    expect(report.kinds['history-customers'].compared).toBeGreaterThan(0)
    expect(report.kinds['directory-revenue'].compared).toBeGreaterThan(0)
    expect(report.kinds['directory-total'].different).toBe(0)

    const text = formatProductSimulationReport(report)

    expect(text).toContain('SIN DIFERENCIAS EN LOS TIPOS QUE DEBEN SER CERO')
    expect(text).toContain('Venta del periodo (ficha)')
  })

  it('sees a revenue that differs, in the period and in the month by month history', async () => {
    wire()

    const report = await simulateProducts(oracle({}, (_id, ficha) => ({
      ...ficha,
      kpis: { ...ficha.kpis, period: { ...ficha.kpis.period, revenue: ficha.kpis.period.revenue + 50 } },
      series: ficha.series.map((month) => (month.revenue === null ? month : { ...month, revenue: month.revenue + 1 })),
    })))

    expect(report.kinds['period-revenue'].different).toBeGreaterThan(0)
    expect(report.kinds['history-revenue'].different).toBeGreaterThan(0)
    expect(report.failingKinds).toEqual(expect.arrayContaining(['period-revenue', 'history-revenue']))
    expect(formatProductSimulationReport(report)).toContain('DIFERENCIAS A REVISAR')
  })

  it('sees the profit, the pieces and the customers of the month', async () => {
    wire()

    const report = await simulateProducts(oracle({}, (_id, ficha) => ({
      ...ficha,
      kpis: { ...ficha.kpis, period: { ...ficha.kpis.period, quantity: ficha.kpis.period.quantity + 3 } },
      series: ficha.series.map((month) => (month.hasSales ? { ...month, grossProfit: (month.grossProfit ?? 0) + 5, quantity: (month.quantity ?? 0) + 2, customers: (month.customers ?? 0) + 1 } : month)),
    })))

    for (const kind of ['period-quantity', 'history-gross-profit', 'history-quantity', 'history-customers'] as const) {
      expect(report.kinds[kind].different, kind).toBeGreaterThan(0)
    }
  })

  it('a month where the cost is hidden does not compare the profit (SEC-003D)', async () => {
    wire()

    const report = await simulateProducts(oracle({}, (_id, ficha) => ({
      ...ficha,
      series: ficha.series.map((month) => (month.hasSales ? { ...month, grossProfit: null, costHidden: true } : month)),
    })))

    expect(report.kinds['history-gross-profit'].compared).toBe(0)
    expect(report.failingKinds).toEqual([])
  })

  it('the state, the concentration and the customers to recover have NEW rules: REPORTED, never hidden, never failing', async () => {
    wire()

    expect(KNOWN_KINDS).toEqual(['identity', 'not-listed', 'state', 'concentration', 'lost-customers'])

    // The oracle says Dormido, a concentration alert and 9 customers to recover for everybody.
    const report = await simulateProducts(oracle({}, (_id, ficha) => ({
      ...ficha,
      header: { ...ficha.header, state: { code: 'dormant' } },
      kpis: { ...ficha.kpis, customers: { concentration: { alert: true, topCustomer: { sharePercent: 0.9 } } } },
      customers: { lost: { count: 9 } },
    })))

    expect(report.kinds.state.compared).toBeGreaterThan(0)
    expect(report.kinds.state.different).toBeGreaterThan(0)
    expect(report.kinds.concentration.different).toBeGreaterThan(0)
    expect(report.kinds['lost-customers'].different).toBeGreaterThan(0)
    expect(report.stateTransitions.every((transition) => transition.to === 'dormant')).toBe(true)
    expect(report.failingKinds).toEqual([])

    const text = formatProductSimulationReport(report)

    expect(text).toContain('INF Estado nuevo contra el ciclo de vida de hoy (regla nueva)')
    expect(text).toContain('INF Alerta de concentración, venta real contra repartida (regla nueva)')
    expect(text).toContain('INF Clientes por recuperar, regla del servidor contra la de hoy (regla nueva)')
    expect(text).toContain('Estado: donde las dos reglas no coinciden')
  })

  it('a product that the server cannot find by the item key is informative, not a failure', async () => {
    wire()

    const report = await simulateProducts(oracle({ async ficha() { return null } }))

    expect(report.kinds.identity.different).toBe(report.sampled.total)
    expect(report.failingKinds).toEqual([])
    expect(formatProductSimulationReport(report)).toContain('sin ficha en el servidor')
  })

  it('the revenue of the directory must add up, product by product and in total', async () => {
    wire()

    const report = await simulateProducts(oracle({
      async directory() {
        const real = await oracle().directory()

        return { rows: real.rows.map((row, index) => (index === 0 ? { ...row, revenue: row.revenue + 1000 } : row)) }
      },
    }))

    expect(report.failingKinds).toEqual(expect.arrayContaining(['directory-revenue', 'directory-total']))
  })

  it('PR-001A-HOTFIX2: the products the directory does not list are REPORTED apart; the total adds up with the articles outside the directory', async () => {
    wire()

    const real = await oracle().directory()
    const hidden = real.rows.find((row) => row.itemKey === 'H-1')!
    const rows = real.rows.filter((row) => row.itemKey !== 'H-1')
    const listed = rows.reduce((total, row) => total + row.revenue, 0)
    const report = await simulateProducts(oracle({
      async directory() {
        return {
          rows,
          // The table, the article outside it (H-1) and 1,234.50 of lines that are not a product (the browser never assigns them).
          totals: { revenue: listed + hidden.revenue + 1234.5, listedRevenue: listed, unlistedRevenue: hidden.revenue, withoutProductRevenue: 1234.5 },
        }
      },
    }))

    expect(hidden.revenue).not.toBe(0)
    expect(report.kinds['not-listed'].compared).toBe(1)
    expect(report.kinds['not-listed'].samples[0]).toContain('H-1')
    // What the products add up to is the same on both sides: nothing to review.
    expect(report.kinds['directory-total'].different).toBe(0)
    expect(report.failingKinds).toEqual([])
    expect(report.directory).toMatchObject({ totalRevenue: listed + hidden.revenue + 1234.5, otherSalesRevenue: 1234.5, notListed: { products: 1, revenue: hidden.revenue } })

    const text = formatProductSimulationReport(report)

    expect(text).toContain('Ventas sin artículo (el navegador no las asigna a ningún producto): $1,234.50')
    expect(text).toContain('como ajustes y notas de crédito fuera del directorio')
    expect(text).toContain('Productos de hoy que el directorio no lista: 1')
    expect(text).toContain('INF Productos de hoy que el directorio no lista')
  })

  it('PR-001A-HOTFIX2: if the server says the wrong amount for the articles outside the directory the total fails', async () => {
    wire()

    const real = await oracle().directory()
    const rows = real.rows.filter((row) => row.itemKey !== 'H-1')
    const listed = rows.reduce((total, row) => total + row.revenue, 0)
    const report = await simulateProducts(oracle({
      async directory() {
        // The article outside the directory is told as 0: the total of the products does not add up.
        return { rows, totals: { revenue: listed, listedRevenue: listed, unlistedRevenue: 0, withoutProductRevenue: 0 } }
      },
    }))

    expect(report.failingKinds).toContain('directory-total')
  })

  it('in an open month (a partial window) the revenue of the directory is not compared; the 24 months are', async () => {
    wire()

    const report = await simulateProducts(oracle({
      wholeMonthWindow: false,
      async directory() {
        const real = await oracle().directory()

        return { rows: real.rows.map((row) => ({ ...row, revenue: row.revenue * 2 })) }
      },
    }))

    expect(report.kinds['directory-revenue'].compared).toBe(0)
    expect(report.kinds['directory-total'].compared).toBe(0)
    expect(report.kinds['history-revenue'].compared).toBeGreaterThan(0)
    expect(report.failingKinds).toEqual([])
    expect(formatProductSimulationReport(report)).toContain('mes abierto')
  })

  it('is deterministic: two runs give the same report', async () => {
    wire()

    const first = await simulateProducts(oracle())
    const second = await simulateProducts(oracle())

    expect({ ...first, seconds: null }).toEqual({ ...second, seconds: null })
  })

  it('writes nothing and reads only the datasets of the server through fetch', async () => {
    const calls: string[] = []

    globalThis.fetch = createDirectFetch({
      '/api/data/sales': async () => { calls.push('sales'); return dataset('sales', data.sales, { costHidden: false }) },
      '/api/data/products': async () => { calls.push('products'); return dataset('products', data.productMaster) },
    })

    await simulateProducts(oracle())

    expect(calls.sort()).toEqual(['products', 'sales'])
  })
})
