// C-001B: the forecast of Compras computed with the demand the SERVER aggregates gives the same as
// the one computed with ALL the sales (what it computed before), over the same facts.
//
// "Before" = every sales row -> buildBusinessIntelligence -> purchasingForecast / purchasingInventory.
// "After"  = the same rows -> the real service of the endpoint (server/services/purchasingDemandService.js,
// against a pool that answers its queries from memory) -> purchasingDemandToSalesRows -> the same engine.
//
// The comparison (comparePurchasingForecast) covers everything Compras shows and uses; see its header
// for the one documented equivalence (a product with no sales in the window: demand null versus 0).

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { buildBusinessIntelligence } from '../../src/core/business/buildBusinessIntelligence'
import { buildBusinessDataModel } from '../../src/core/business/builders'
import {
  comparePurchasingForecast,
  type PurchasingReports,
} from '../../src/core/business/purchasingDemand/comparePurchasingForecast'
import {
  purchasingDemandToSalesRows,
  type PurchasingDemand,
} from '../../src/core/business/purchasingDemand/purchasingDemand'
import type { NormalizedSalesRow } from '../../src/features/data-center/importers/sales/salesTypes'
import { loadPurchasingDemand } from '../../server/services/purchasingDemandService.js'
import { fakeSalesPool } from '../services/fixtures/salesDemandFakePool'
import * as data from './fixtures/routeDatasetsData'

function sale(
  date: string,
  brand: string,
  name: string,
  quantity: number,
  code: string | null = name,
  productStatus: NormalizedSalesRow['productStatus'] = null,
): NormalizedSalesRow {
  return {
    date,
    brand,
    revenue: quantity * 10,
    grossProfit: quantity * 2.5,
    customerId: 'C-1',
    customerName: 'Cliente Uno',
    productName: name,
    productCode: code,
    model: name,
    productStatus,
    quantity,
    documentNumber: `D-${date}-${name}`,
    location: 'CDMX',
    salesRep: 'Ana',
    currency: 'MXN',
  }
}

const MONTHS = [
  '2025-01', '2025-02', '2025-03', '2025-04', /* 2025-05: no sales at all (a hole in the history) */ '2025-06',
  '2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12', '2026-01', '2026-02',
]

/** 14 months of history with a hole, products that sell, products that stopped, and one only in sales. */
function history(): NormalizedSalesRow[] {
  const rows: NormalizedSalesRow[] = []

  MONTHS.forEach((period, index) => {
    // Two rows of the same product in a month: they group into one demand row.
    // The sales carry a status of the product ("Estatus") that overrides the one of the master.
    rows.push(sale(`${period}-05`, 'UNV', 'P-1', 10 + (index % 3), 'P-1', 'C'))
    rows.push(sale(`${period}-15`, 'UNV', 'P-1', 2))
    rows.push(sale(`${period}-12`, 'HIKVISION', 'H-1', 30 + index))
    rows.push(sale(`${period}-20`, 'UNV', 'E-1', 2))
    rows.push(sale(`${period}-18`, 'UNV', 'P-OLD', 5))

    if (period >= '2025-06') {
      // Only in sales (not in the master).
      rows.push(sale(`${period}-09`, 'HIKVISION', 'S-ONLY', 3))
    }
  })

  // Sold only in the same month of last year and in the last month: seasonal reference.
  rows.push(sale('2025-03-11', 'HIKVISION', 'H-2', 4))
  rows.push(sale('2026-02-11', 'HIKVISION', 'H-2', 5))
  // Stopped selling long ago: outside the window of the demand.
  rows.push(sale('2025-02-10', 'UNV', 'P-IDLE', 7))
  // The master knows this code under another name: it merges into P-1 only with the master.
  rows.push(sale('2026-01-14', 'UNV', 'P-1 NOMBRE VIEJO', 4, 'P-1'))

  return rows
}

/** The month in progress, up to the 13th (in progress) or to the 31st (closed). */
function currentMonth(closed: boolean): NormalizedSalesRow[] {
  const last = closed ? '2026-03-31' : '2026-03-13'

  return [
    sale('2026-03-04', 'UNV', 'P-1', 10),
    sale(last, 'UNV', 'P-1', 3),
    sale('2026-03-05', 'HIKVISION', 'H-1', 32),
    sale('2026-03-06', 'UNV', 'E-1', 2),
    sale('2026-03-09', 'UNV', 'P-OLD', 2),
    sale('2026-03-10', 'HIKVISION', 'S-ONLY', 8),
    sale(last, 'HIKVISION', 'H-2', 1),
  ]
}

const BRAND_KEY = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, '')

interface Access {
  scope: 'all' | 'assigned'
  brandIds: string[]
}

const ALL: Access = { scope: 'all', brandIds: [] }

function buildReports(
  rows: NormalizedSalesRow[],
  extra: { salesCostHidden?: boolean, knownPeriodIds?: readonly string[] } = {},
): PurchasingReports {
  const { repository } = buildBusinessIntelligence(rows, {
    brandTargets: data.targets,
    productMaster: data.productMaster,
    inventory: data.inventory,
    purchaseOrders: data.purchaseOrders,
    purchaseRequests: data.purchaseRequests,
    ...extra,
  })

  return {
    forecast: repository.purchasingForecast.getReport(),
    inventory: repository.purchasingInventory.getReport(),
  }
}

async function scenario(allRows: NormalizedSalesRow[], access: Access = ALL, shuffle = false) {
  const scoped = access.scope === 'assigned'
    ? allRows.filter((row) => access.brandIds.map(BRAND_KEY).includes(BRAND_KEY(row.brand)))
    : allRows

  // Different order of the rows for the "before" (the engine must not depend on it).
  const ordered = shuffle ? [...scoped].reverse() : scoped
  const before = buildReports(ordered)
  const demand = await loadPurchasingDemand(fakeSalesPool(allRows), access) as PurchasingDemand
  const after = buildReports(purchasingDemandToSalesRows(demand), {
    salesCostHidden: true,
    knownPeriodIds: demand.periodIds,
  })

  return { before, after, demand, comparison: comparePurchasingForecast(before, after), scoped }
}

const IN_PROGRESS = [...history(), ...currentMonth(false)]
const CLOSED = [...history(), ...currentMonth(true)]

describe('C-001B the forecast with the demand of the server is the one with all the sales', () => {
  it('all the brands, month in progress: demand, coverage, status and signals are the same', async () => {
    const { comparison, demand } = await scenario(IN_PROGRESS)

    expect(comparison.differences).toEqual([])
    expect(comparison.itemsCompared).toBeGreaterThanOrEqual(6)
    // The window: the month in progress, the 6 with sales before it and the same month of last year.
    expect(demand.currentPeriodId).toBe('2026-03')
    expect(demand.windowPeriodIds).toEqual(['2025-03', '2025-09', '2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03'])
    expect(demand.dataCutoff).toBe('2026-03-13')
  })

  it('includes the excess with an open purchase order: E-1 is a potential overbuy, the same as before', async () => {
    const { before, after, comparison } = await scenario(IN_PROGRESS)
    const beforeItem = before.forecast.items.find((item) => item.productId === 'E-1')!
    const afterItem = after.forecast.items.find((item) => item.productId === 'E-1')!

    expect(beforeItem.forecast.coverage.availableStatus).toBe('excess')
    expect(afterItem.forecast.coverage.availableStatus).toBe('excess')
    expect(afterItem.forecast.demand.expectedQuantity).toBe(beforeItem.forecast.demand.expectedQuantity)
    expect(afterItem.forecast.coverage.availableMonths).toBe(beforeItem.forecast.coverage.availableMonths)
    expect(after.forecast.summary.potentialOverbuyReviews).toBe(before.forecast.summary.potentialOverbuyReviews)
    expect(after.forecast.summary.potentialOverbuyReviews).toBeGreaterThanOrEqual(1)
    expect(comparison.overbuyReviews).toBeGreaterThanOrEqual(1)
  })

  it('the month already closed (the demand converges to what was sold): the same', async () => {
    const { comparison, demand } = await scenario(CLOSED)

    expect(demand.dataCutoff).toBe('2026-03-31')
    expect(comparison.differences).toEqual([])
  })

  it('the scope of a PM (UNV): only its brands, the same as the sales of its brands', async () => {
    const { comparison, demand } = await scenario(IN_PROGRESS, { scope: 'assigned', brandIds: ['UNV'] })

    expect(comparison.differences).toEqual([])
    expect(demand.rows.length).toBeGreaterThan(0)
    expect(new Set(demand.rows.map((row) => row.brand))).toEqual(new Set(['UNV']))
  })

  it('the order of the rows does not change it', async () => {
    const { comparison } = await scenario(IN_PROGRESS, ALL, true)

    expect(comparison.differences).toEqual([])
  })

  it('without sales the same month of last year (no seasonal reference): the same', async () => {
    const rows = IN_PROGRESS.filter((row) => !row.date.startsWith('2025-03'))
    const { comparison, demand } = await scenario(rows)

    expect(demand.windowPeriodIds).not.toContain('2025-03')
    expect(comparison.differences).toEqual([])
  })

  it('fewer than 7 months of history: the window is all of it', async () => {
    const rows = IN_PROGRESS.filter((row) => row.date >= '2025-12')
    const { comparison, demand } = await scenario(rows)

    expect(demand.windowPeriodIds).toEqual(['2025-12', '2026-01', '2026-02', '2026-03'])
    expect(comparison.differences).toEqual([])
  })

  it('a product that stopped selling before the window has no demand, as with zeros: the same coverage and signals', async () => {
    const { comparison, before, after } = await scenario(IN_PROGRESS)
    const idle = after.forecast.items.find((item) => item.productId === 'P-IDLE')!

    expect(idle.forecast.demand.expectedQuantity).toBeNull()
    expect(idle.forecast.coverage.availableStatus).toBe('no-demand')
    expect(before.forecast.items.find((item) => item.productId === 'P-IDLE')!.forecast.coverage.availableStatus).toBe('no-demand')
    expect(comparison.itemsWithoutSalesInWindow).toBeGreaterThanOrEqual(1)
    expect(comparison.differences).toEqual([])
  })

  it('the periods outside the window are registered (knownPeriodIds): without them the history looks consecutive and the confidence changes', async () => {
    // Without the sales of 2025-03 the window is consecutive (2025-09 to 2026-03) but the history is not.
    const { before, demand } = await scenario(IN_PROGRESS.filter((row) => !row.date.startsWith('2025-03')))
    const withoutKnown = buildReports(purchasingDemandToSalesRows(demand), { salesCostHidden: true })

    // 2025-05 has no sales: the history has a hole, only the full list of periods says so.
    expect(demand.periodIds).not.toContain('2025-05')
    expect(demand.periodIds).toContain('2025-01')
    expect(comparePurchasingForecast(before, withoutKnown).differences.length).toBeGreaterThan(0)
  })

  it('the subtitle counts the products with sales in the window, not every product that ever sold', async () => {
    const { before, after, demand } = await scenario(IN_PROGRESS)
    const inWindow = IN_PROGRESS.filter((row) => demand.windowPeriodIds.includes(row.date.slice(0, 7)))
    const model = buildBusinessDataModel(inWindow, {
      productMaster: data.productMaster,
      inventory: data.inventory,
    })
    const productsInWindow = new Set([...model.productPeriods.values()].map((period) => period.productId))

    expect(after.forecast.summary.productsWithSales).toBe(productsInWindow.size)
    // Before, forecastProducts counted P-IDLE (sold in 2025-02) too.
    expect(before.forecast.summary.productsWithSales).toBeGreaterThan(after.forecast.summary.productsWithSales)
  })

  it('what the server sends is far smaller than the sales and carries no cost', async () => {
    const { demand, scoped } = await scenario(IN_PROGRESS)

    expect(demand.rows.length).toBeLessThan(scoped.length)

    for (const row of demand.rows) {
      expect(Object.keys(row).sort()).toEqual(['brand', 'lastDate', 'model', 'period', 'productCode', 'productName', 'quantity', 'revenue'])
    }
  })
})

describe('C-001B the comparison has teeth', () => {
  it('it sees a window that is one period short, a missing product row and a changed quantity', async () => {
    const { before, demand } = await scenario(IN_PROGRESS)
    const build = (rows: PurchasingDemand['rows']) =>
      buildReports(purchasingDemandToSalesRows({ rows }), { salesCostHidden: true, knownPeriodIds: demand.periodIds })

    const shortWindow = build(demand.rows.filter((row) => row.period !== '2025-09'))
    const withoutE1 = build(demand.rows.filter((row) => row.productName !== 'E-1'))
    const changed = build(demand.rows.map((row) => (row.productName === 'H-1' && row.period === '2026-03' ? { ...row, quantity: row.quantity + 5 } : row)))

    expect(comparePurchasingForecast(before, shortWindow).differences.length).toBeGreaterThan(0)
    expect(comparePurchasingForecast(before, withoutE1).differences.length).toBeGreaterThan(0)
    expect(comparePurchasingForecast(before, changed).differences.length).toBeGreaterThan(0)
  })
})

describe('C-001B the commercial status of the sales is the one known difference', () => {
  it('the sales override the status of the master in the old model; the demand carries none: the context shows the master status', async () => {
    const { before, after, comparison } = await scenario(IN_PROGRESS)
    const beforeStatus = before.forecast.items.find((item) => item.productId === 'P-1')!.forecast.catalog.commercialStatus
    const afterStatus = after.forecast.items.find((item) => item.productId === 'P-1')!.forecast.catalog.commercialStatus

    expect(beforeStatus).toBe('C')
    expect(afterStatus).toBe('A')
    // It is the only thing that moves, and the comparison skips just that field.
    expect(comparison.differences).toEqual([])
  })

  it('nothing in Compras reads the commercial status: no screen, no analytics, no signal of the forecast', () => {
    const roots = [
      join(process.cwd(), 'src', 'features', 'purchasing-workspace'),
      join(process.cwd(), 'src', 'core', 'business', 'analytics', 'purchasingForecast'),
      join(process.cwd(), 'src', 'core', 'business', 'analytics', 'purchasingInventory'),
    ]
    const readers: string[] = []

    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name)

        if (entry.isDirectory()) {
          walk(path)
        } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) && readFileSync(path, 'utf8').includes('commercialStatus')) {
          readers.push(path)
        }
      }
    }

    roots.forEach(walk)

    expect(readers).toEqual([])

    // In the inventory engine the status only fills the catalog context; the signals read isSuperseded.
    const engine = readFileSync(join(process.cwd(), 'src', 'core', 'business', 'forecast', 'forecastInventoryIntelligence.ts'), 'utf8')

    expect(engine.split(/\r?\n/).filter((line) => line.includes('commercialStatus'))).toHaveLength(1)
  })
})
