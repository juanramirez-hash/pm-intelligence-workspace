// MB-002: "agotados con demanda" by brand reuses the Mi día rules: DE LINEA with
// no stock (En Mano 0) and demand = net units sold in the last 3 months > 0.

import { beforeEach, describe, expect, it, vi } from 'vitest'

const availability = vi.hoisted(() => ({
  loadLatestImports: vi.fn(),
  loadInventoryCoverage: vi.fn(),
  loadInventoryItemRecords: vi.fn(),
  loadInventoryItems: vi.fn(),
  loadItemSales: vi.fn(),
}))

vi.mock('../../server/services/myDayAvailabilityService.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...availability,
}))

import {
  loadOutOfStockWithDemand,
} from '../../server/services/forecastService.js'

const item = (itemKey: string, brandKey: string, overrides: Record<string, unknown> = {}) => ({
  itemKey,
  itemCode: itemKey,
  brand: brandKey,
  brandKey,
  catalogStatus: 'DE LINEA',
  onHand: 0,
  pendingReceiptUnits: 0,
  lastSaleDate: null,
  positions: 0,
  ...overrides,
})

beforeEach(() => {
  vi.clearAllMocks()
  availability.loadLatestImports.mockResolvedValue(new Map([['inventory', { importId: 41, uploadedAt: '2026-11-25T10:00:00Z' }]]))
  availability.loadInventoryCoverage.mockResolvedValue({
    itemRecords: 5, itemRecordsWithPositions: 5, itemRecordsWithStatus: 5, positionArticles: 5, positionsHaveStatus: true,
  })
  availability.loadInventoryItemRecords.mockResolvedValue([
    item('A', 'BELDEN'), // out of stock, sold: counts
    item('B', 'BELDEN'), // out of stock, no sales: does not count
    item('C', 'BELDEN', { onHand: 12 }), // in stock: does not count
    item('D', 'BELDEN', { catalogStatus: 'DESCONTINUADO' }), // not DE LINEA
    item('E', 'UNVUNIVIEW'), // out of stock, sold
  ])
  availability.loadItemSales.mockResolvedValue(new Map([['A', 6], ['C', 40], ['D', 9], ['E', 1]]))
})

describe('MB-002 out of stock with demand by brand', () => {
  it('counts DE LINEA articles with On Hand 0 and sales in the last 3 months, by brand', async () => {
    const result = await loadOutOfStockWithDemand({ query: vi.fn() }, ['BELDEN', 'UNVUNIVIEW'], '2026-11-24')

    expect(result.reason).toBeNull()
    expect(result.counts).toEqual(new Map([['BELDEN', 1], ['UNVUNIVIEW', 1]]))
  })

  it('reads the sales of the DE LINEA articles in the Mi día window (3 months to the cutoff)', async () => {
    await loadOutOfStockWithDemand({ query: vi.fn() }, ['BELDEN'], '2026-11-24')

    const [, itemKeys, window] = availability.loadItemSales.mock.calls[0] as [unknown, string[], { from: string, to: string, months: number }]

    expect(itemKeys.sort()).toEqual(['A', 'B', 'C', 'E'])
    expect(window).toMatchObject({ from: '2026-08-25', to: '2026-11-24', months: 3 })
  })

  it('a sale of zero or negative net units is not demand', async () => {
    availability.loadItemSales.mockResolvedValue(new Map([['A', 0], ['E', -2]]))

    const result = await loadOutOfStockWithDemand({ query: vi.fn() }, ['BELDEN', 'UNVUNIVIEW'], '2026-11-24')

    expect(result.counts).toEqual(new Map())
  })

  it('without an inventory import the counts are missing (null), never 0', async () => {
    availability.loadLatestImports.mockResolvedValue(new Map())

    expect(await loadOutOfStockWithDemand({ query: vi.fn() }, ['BELDEN'], '2026-11-24')).toEqual({
      counts: null,
      reason: 'no-inventory-data',
    })
    expect(availability.loadInventoryItemRecords).not.toHaveBeenCalled()
  })

  it('an inventory without catalog status cannot say what is DE LINEA: missing, with its reason', async () => {
    availability.loadInventoryCoverage.mockResolvedValue({
      itemRecords: 5, itemRecordsWithPositions: 5, itemRecordsWithStatus: 0, positionArticles: 5, positionsHaveStatus: false,
    })

    expect(await loadOutOfStockWithDemand({ query: vi.fn() }, ['BELDEN'], '2026-11-24')).toEqual({
      counts: null,
      reason: 'catalog-status-missing',
    })
  })
})
