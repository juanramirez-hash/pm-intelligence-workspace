// C-001B: GET /api/purchasing/item-demand (access, ETag, answer, mount).

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const cache = vi.hoisted(() => ({ applyDatasetCache: vi.fn() }))

vi.mock('../../server/middleware/datasetCache.js', () => cache)

import { createPurchasingRouter } from '../../server/routes/purchasing.js'
import { fakeSalesPool } from '../services/fixtures/salesDemandFakePool'
import type { NormalizedSalesRow } from '../../src/features/data-center/importers/sales/salesTypes'

function buildResponse() {
  const res = { status: vi.fn(), json: vi.fn(), set: vi.fn() }

  res.status.mockReturnValue(res)
  res.json.mockReturnValue(res)
  res.set.mockReturnValue(res)

  return res
}

type Layer = { route?: { path: string, stack: Array<{ handle: (req: unknown, res: ReturnType<typeof buildResponse>) => unknown }> } }

async function get(pool: unknown, req: Record<string, unknown>) {
  const router = createPurchasingRouter(pool) as unknown as { stack: Layer[] }
  const res = buildResponse()

  await router.stack.find((layer) => layer.route?.path === '/item-demand')!.route!.stack[0]!.handle(req, res)

  return res
}

function sale(date: string, brand: string, name: string, quantity: number): NormalizedSalesRow {
  return {
    date,
    brand,
    revenue: quantity * 10,
    grossProfit: quantity * 3,
    customerId: 'C-1',
    customerName: 'Cliente',
    productName: name,
    productCode: name,
    model: name,
    productStatus: null,
    quantity,
    documentNumber: 'D-1',
    location: 'CDMX',
    salesRep: 'Ana',
    currency: 'MXN',
  }
}

const SALES = [
  sale('2026-01-10', 'UNV', 'P-1', 4),
  sale('2026-01-11', 'HIKVISION', 'H-1', 3),
  sale('2026-02-10', 'UNV', 'P-1', 5),
]

const ADMIN = { scope: 'all', writeAccess: true, costAccess: true }

beforeEach(() => {
  cache.applyDatasetCache.mockReset()
  cache.applyDatasetCache.mockResolvedValue(false)
})

describe('C-001B GET /api/purchasing/item-demand access: the one of GET /api/data/sales', () => {
  it('without a session it is 401', async () => {
    const res = await get(fakeSalesPool(SALES), {})

    expect(res.status).toHaveBeenCalledWith(401)
    expect(cache.applyDatasetCache).not.toHaveBeenCalled()
  })

  it('an invalid scope is 403 (pricing, legacy)', async () => {
    for (const scope of ['pricing', 'legacy', undefined]) {
      const res = await get(fakeSalesPool(SALES), { authUser: { scope } })

      expect(res.status, String(scope)).toHaveBeenCalledWith(403)
    }
  })

  it('invalid brand assignments are 403', async () => {
    for (const brandIds of [undefined, 'UNV', [''], [1], ['UNV', '  ']]) {
      const res = await get(fakeSalesPool(SALES), { authUser: { scope: 'assigned', brandIds } })

      expect(res.status, JSON.stringify(brandIds)).toHaveBeenCalledWith(403)
    }
  })

  it('any role with a valid scope gets its demand: admin, manager (all) and a PM (assigned brands)', async () => {
    for (const authUser of [ADMIN, { scope: 'all', writeAccess: true }, { scope: 'assigned', brandIds: ['UNV'], writeAccess: true }]) {
      const res = await get(fakeSalesPool(SALES), { authUser })

      expect(res.json.mock.calls[0]![0].ok).toBe(true)
    }
  })
})

describe('C-001B GET /api/purchasing/item-demand answer', () => {
  it('answers the demand of the scope; a PM gets only its brands', async () => {
    const all = await get(fakeSalesPool(SALES), { authUser: ADMIN })
    const pm = await get(fakeSalesPool(SALES), { authUser: { scope: 'assigned', brandIds: ['UNV'] } })

    expect(new Set(all.json.mock.calls[0]![0].data.rows.map((row: { brand: string }) => row.brand))).toEqual(new Set(['UNV', 'HIKVISION']))
    expect(new Set(pm.json.mock.calls[0]![0].data.rows.map((row: { brand: string }) => row.brand))).toEqual(new Set(['UNV']))
  })

  it('carries only the allowed keys and no cost', async () => {
    const res = await get(fakeSalesPool(SALES), { authUser: { ...ADMIN, costAccess: true } })
    const body = res.json.mock.calls[0]![0]

    expect(Object.keys(body)).toEqual(['ok', 'data'])
    expect(JSON.stringify(body)).not.toMatch(/grossProfit|gross_profit|cost|margin/i)
  })

  it('a failure is a 500 without details', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})

    try {
      const res = await get({ query: vi.fn().mockRejectedValue(new Error('boom')) }, { authUser: ADMIN })

      expect(res.status).toHaveBeenCalledWith(500)
      expect(res.json).toHaveBeenCalledWith({ ok: false, error: 'Purchasing demand load failed' })
    } finally {
      log.mockRestore()
    }
  })
})

describe('C-001B GET /api/purchasing/item-demand revalidates with the ETag of the sales', () => {
  it('asks applyDatasetCache for the sales state of the scope of the user (no cost scope: it carries no cost)', async () => {
    await get(fakeSalesPool(SALES), { authUser: { scope: 'assigned', brandIds: ['UNV', 'ZKTECO'] } })

    expect(cache.applyDatasetCache).toHaveBeenCalledTimes(1)
    expect(cache.applyDatasetCache.mock.calls[0]![3]).toEqual({
      datasetType: 'sales',
      access: { scope: 'assigned', brandIds: ['UNV', 'ZKTECO'] },
    })
  })

  it('a copy that did not change (304) is answered without reading the sales', async () => {
    cache.applyDatasetCache.mockResolvedValue(true)

    const pool = fakeSalesPool(SALES)
    const res = await get(pool, { authUser: ADMIN })

    expect(pool.queries).toHaveLength(0)
    expect(res.json).not.toHaveBeenCalled()
  })

  it('the tag is asked AFTER the scope is validated, so it always matches the rows the user may read', async () => {
    await get(fakeSalesPool(SALES), { authUser: { scope: 'legacy' } })

    expect(cache.applyDatasetCache).not.toHaveBeenCalled()
  })
})

describe('C-001B GET /api/purchasing/item-demand is mounted', () => {
  it('behind requireAuth and authenticatedUser, in that order, before the dataset routers', () => {
    const index = readFileSync(join(process.cwd(), 'server', 'index.js'), 'utf8')
    const block = /app\.use\(\s*'\/api\/purchasing',([\s\S]*?)\n\)/.exec(index)?.[1] ?? ''

    expect(block.replace(/\s+/g, ' ').trim()).toBe('requireAuth, authenticatedUser, createPurchasingRouter(pool),')
    expect(index.indexOf("'/api/purchasing'")).toBeLessThan(index.indexOf("'/api/data/sales'"))
  })
})
