// SEC-003D (client side of SEC-003C): GET /api/data/sales may bring grossProfit null (no cost
// access). The repository keeps the sums working (0 inside) and flags costHidden so the engines and
// the screens never show it as a real 0.

import { afterEach, describe, expect, it, vi } from 'vitest'

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock('../../../shared/http/authenticatedFetch', () => ({
  authenticatedFetch: fetchMock,
}))

import { apiDataRepository } from './apiDataRepository'

const row = (grossProfit: number | null, revenue = 1000) => ({
  date: '2026-11-05',
  brand: 'UNV',
  revenue,
  grossProfit,
  customerId: 'C1',
  customerName: 'Uno',
  model: 'M1',
  quantity: 1,
  documentNumber: 'F1',
  location: 'CDMX',
  salesRep: 'Ana',
  currency: 'MXN',
})

function answer(data: unknown) {
  fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ ok: true, dataset: 'sales', data }) })
}

afterEach(() => fetchMock.mockReset())

describe('apiDataRepository GET of a dataset and the browser ETag cache (C-001A)', () => {
  it('sets no cache mode and no cache header: the browser revalidates with the ETag of the server', async () => {
    answer({ normalizedRows: [row(250)], costHidden: false, lastImportedFile: 'v.xlsx', lastImportedAt: '2026-12-01T00:00:00Z' })

    await apiDataRepository.loadSalesDataset()

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]

    expect(url).toBe('/api/data/sales')
    expect(init.method).toBe('GET')
    expect(init).not.toHaveProperty('cache')
    expect(init.headers).toBeUndefined()
  })
})

describe('apiDataRepository.loadSalesDataset with a hidden cost', () => {
  it('with cost: costHidden false and the profit as it came', async () => {
    answer({ normalizedRows: [row(250), row(100, 500)], costHidden: false, lastImportedFile: 'v.xlsx', lastImportedAt: '2026-12-01T00:00:00Z' })

    const dataset = await apiDataRepository.loadSalesDataset()

    expect(dataset?.costHidden).toBe(false)
    expect(dataset?.normalizedRows.map((item) => item.grossProfit)).toEqual([250, 100])
  })

  it('without cost (null): costHidden true, the sums keep working and the revenue is untouched', async () => {
    answer({ normalizedRows: [row(null), row(null, 500)], costHidden: true, lastImportedFile: 'v.xlsx', lastImportedAt: '2026-12-01T00:00:00Z' })

    const dataset = await apiDataRepository.loadSalesDataset()

    expect(dataset?.costHidden).toBe(true)
    expect(dataset?.normalizedRows.map((item) => item.grossProfit)).toEqual([0, 0])
    expect(dataset?.summary.totalSales).toBe(1500)
  })

  it('a single null row is enough to flag it (partial cost access by brand), even if the server flag is missing', async () => {
    answer({ normalizedRows: [row(250), row(null, 500)], lastImportedFile: 'v.xlsx', lastImportedAt: '2026-12-01T00:00:00Z' })

    const dataset = await apiDataRepository.loadSalesDataset()

    expect(dataset?.costHidden).toBe(true)
  })

  it('an empty dataset stays null', async () => {
    answer(null)

    expect(await apiDataRepository.loadSalesDataset()).toBeNull()
  })
})
