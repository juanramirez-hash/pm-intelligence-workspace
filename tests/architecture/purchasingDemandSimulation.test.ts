// C-001B: the production simulation (server/scripts/simulatePurchasingDemand.entry.ts) runs the real
// loaders of the browser through a fetch wired to the read services. Here the wiring answers with the
// sample data, so the whole flow (load, build, compare, report) is tested without a database.

import { afterEach, describe, expect, it } from 'vitest'

import { loadPurchasingDemand } from '../../server/services/purchasingDemandService.js'
import {
  createDirectFetch,
  formatSimulationReport,
  simulatePurchasingDemand,
} from '../../src/features/purchasing-workspace/simulation/purchasingDemandSimulation'
import { fakeSalesPool } from '../services/fixtures/salesDemandFakePool'
import * as data from './fixtures/routeDatasetsData'

const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
})

const dataset = (name: string, rows: unknown[], extra: Record<string, unknown> = {}) => ({
  ok: true,
  dataset: name,
  data: {
    normalizedRows: rows,
    ignoredRows: 0,
    lastImportedFile: 'archivo.xlsx',
    lastImportedAt: '2026-03-13T00:00:00.000Z',
    ...extra,
  },
})

function wire(demand: () => Promise<unknown> = async () => ({
  ok: true,
  data: await loadPurchasingDemand(fakeSalesPool(data.sales), { scope: 'all', brandIds: [] }),
})) {
  globalThis.fetch = createDirectFetch({
    '/api/data/sales': async () => dataset('sales', data.sales, { costHidden: false }),
    '/api/data/targets': async () => dataset('salesTargets', data.targets),
    '/api/data/products': async () => dataset('products', data.productMaster),
    '/api/data/inventory': async () => dataset('inventory', data.inventory),
    '/api/data/purchases': async () => dataset('purchases', data.purchaseOrders),
    '/api/data/purchase-requests': async () => dataset('purchaseRequests', data.purchaseRequests),
    '/api/purchasing/item-demand': demand,
  })
}

describe('C-001B production simulation', () => {
  it('over consistent data: no differences, with the numbers of the comparison', async () => {
    wire()

    const report = await simulatePurchasingDemand()

    expect(report.differences).toEqual([])
    expect(report.differenceCount).toBe(0)
    expect(report.salesRows).toBe(data.sales.length)
    expect(report.demandRows).toBeGreaterThan(0)
    expect(report.demandRows).toBeLessThanOrEqual(data.sales.length)
    expect(report.itemsCompared).toBeGreaterThanOrEqual(6)
    expect(report.overbuyReviewsBefore).toBeGreaterThanOrEqual(1)
    expect(report.overbuyReviewsAfter).toBe(report.overbuyReviewsBefore)
    expect(report.currentPeriodId).toBe('2026-03')

    const text = formatSimulationReport(report, 'todas las marcas')

    expect(text).toContain('SIN DIFERENCIAS')
    expect(text).toContain('todas las marcas')
    expect(text).toContain('Ventana: 2026-01, 2026-02, 2026-03')
  })

  it('it reports every difference when the demand of the server is wrong (a lost period, a changed quantity)', async () => {
    wire(async () => {
      const real = await loadPurchasingDemand(fakeSalesPool(data.sales), { scope: 'all', brandIds: [] })

      return {
        ok: true,
        data: {
          ...real,
          rows: real.rows
            .filter((row: { period: string }) => row.period !== '2026-01')
            .map((row: { productName: string, period: string, quantity: number }) =>
              (row.productName === 'H-1' && row.period === '2026-03' ? { ...row, quantity: row.quantity + 9 } : row)),
        },
      }
    })

    const report = await simulatePurchasingDemand({ maxDifferences: 5 })

    expect(report.differenceCount).toBeGreaterThan(0)
    expect(report.differences.length).toBeLessThanOrEqual(5)
    expect(Object.keys(report.differencesByField).length).toBeGreaterThan(0)

    const text = formatSimulationReport(report, 'todas las marcas')

    expect(text).toContain('DIFERENCIAS:')
    expect(text).toContain('antes:')
    expect(text).not.toContain('SIN DIFERENCIAS')
  })

  it('an unexpected path is a 404, not a silent empty answer', async () => {
    const direct = createDirectFetch({})
    const response = await direct('/api/data/nope')

    expect(response.status).toBe(404)
  })
})
