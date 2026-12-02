// C-001A: GET /api/data/summary (access, answer) and GET /api/settings/brands (light brand list).

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

import { requireDataImportAccess } from '../../server/middleware/requireWriteAccess.js'
import { createDataSummaryRouter } from '../../server/routes/dataSummary.js'
import {
  createSettingsBrandsRouter,
  loadSettingsBrands,
  settingsBrandId,
  settingsBrandName,
} from '../../server/routes/settingsBrands.js'

function buildResponse() {
  const res = { status: vi.fn(), json: vi.fn(), set: vi.fn() }

  res.status.mockReturnValue(res)
  res.json.mockReturnValue(res)
  res.set.mockReturnValue(res)

  return res
}

type Handler = (req: unknown, res: ReturnType<typeof buildResponse>, next?: () => void) => unknown
type Layer = { route?: { path: string, stack: Array<{ handle: Handler }> }, handle: Handler }

async function get(router: unknown, req: Record<string, unknown>) {
  const stack = (router as { stack: Layer[] }).stack
  const res = buildResponse()

  for (const layer of stack.filter((item) => !item.route)) {
    let proceeded = false

    layer.handle(req, res, () => { proceeded = true })

    if (!proceeded) {
      return res
    }
  }

  await stack.find((layer) => layer.route?.path === '/')!.route!.stack[0]!.handle(req, res)

  return res
}

const ROLES = {
  admin: { scope: 'all', writeAccess: true },
  manager: { scope: 'all', writeAccess: true },
  pm: { scope: 'assigned', writeAccess: true, brandIds: ['UNV'] },
  assistant: { scope: 'assigned', writeAccess: false, brandIds: ['UNV'] },
  engineering: { scope: 'all', writeAccess: false },
}

function access(user: unknown) {
  const res = buildResponse()
  const next = vi.fn()

  requireDataImportAccess({ authUser: user }, res, next)

  return { res, next }
}

describe('C-001A /api/data/summary access: the one of the Data Center (the imports)', () => {
  it('lets the roles that can open the Data Center (team-wide scope and write access)', () => {
    for (const role of ['admin', 'manager'] as const) {
      const { next, res } = access(ROLES[role])

      expect(next, role).toHaveBeenCalledTimes(1)
      expect(res.status).not.toHaveBeenCalled()
    }
  })

  it('a user without access to the Data Center does not see it: PM, assistant and engineering get 403', () => {
    for (const role of ['pm', 'assistant', 'engineering'] as const) {
      const { next, res } = access(ROLES[role])

      expect(next, role).not.toHaveBeenCalled()
      expect(res.status, role).toHaveBeenCalledWith(403)
    }
  })

  it('without a session it is 401', () => {
    const { next, res } = access(undefined)

    expect(next).not.toHaveBeenCalled()
    expect(res.status).toHaveBeenCalledWith(401)
  })

  it('is mounted behind requireAuth, authenticatedUser and requireDataImportAccess, in that order', () => {
    const index = readFileSync(join(process.cwd(), 'server', 'index.js'), 'utf8')
    const block = /app\.use\(\s*'\/api\/data\/summary',([\s\S]*?)\n\)/.exec(index)?.[1] ?? ''

    expect(block.replace(/\s+/g, ' ').trim()).toBe(
      'requireAuth, authenticatedUser, requireDataImportAccess, createDataSummaryRouter(pool),',
    )
    // Before the dataset routers, so no generic route answers it first.
    expect(index.indexOf("'/api/data/summary'")).toBeLessThan(index.indexOf("'/api/data/sales'"))
  })
})

describe('C-001A /api/data/summary answer', () => {
  it('answers the 11 datasets with no-store and no rows', async () => {
    const query = vi.fn(async (sql: string) =>
      sql.includes('data_imports')
        ? { rows: [] }
        : { rows: [{ total_rows: 0, period_start: null, period_end: null }] })
    const res = await get(createDataSummaryRouter({ query }), { authUser: ROLES.admin })
    const body = res.json.mock.calls[0]![0]

    expect(res.set).toHaveBeenCalledWith('Cache-Control', 'no-store')
    expect(body.ok).toBe(true)
    expect(Object.keys(body.datasets)).toHaveLength(11)
  })

  it('a failure is a 500 without details', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})

    try {
      const res = await get(createDataSummaryRouter({ query: vi.fn().mockRejectedValue(new Error('boom')) }), { authUser: ROLES.admin })

      expect(res.status).toHaveBeenCalledWith(500)
      expect(res.json).toHaveBeenCalledWith({ ok: false, error: 'Data summary failed' })
    } finally {
      log.mockRestore()
    }
  })
})

describe('C-001A /api/settings/brands: names and keys only', () => {
  const rows = [
    { brand_key: 'UNVUNIVIEW', brand_label: 'UNV (UNIVIEW)' },
    { brand_key: 'STREAMAXMERIVA', brand_label: 'STREAMAX - MERIVA' },
    { brand_key: 'HIKVISION', brand_label: '  Hikvision   ' },
  ]
  const pool = () => ({ query: vi.fn(async () => ({ rows })) })

  it('keeps the format the screen always had: id in upper case with the spaces collapsed, visible name', () => {
    expect(settingsBrandId('  Hikvision   ')).toBe('HIKVISION')
    expect(settingsBrandName('  Hikvision   ')).toBe('Hikvision')
    expect(settingsBrandId('UNV  (UNIVIEW)')).toBe('UNV (UNIVIEW)')
    expect(settingsBrandId('MERIVA TECHNOLOGY - STREAMAX')).toBe('STREAMAX - MERIVA')
    expect(settingsBrandName('MERIVA TECHNOLOGY - STREAMAX')).toBe('STREAMAX - MERIVA')
  })

  it('lists every brand, sorted by name, with only brandId and brandName', async () => {
    const brands = await loadSettingsBrands(pool(), { mode: 'all', brandKeys: [] })

    expect(brands).toEqual([
      { brandId: 'HIKVISION', brandName: 'Hikvision' },
      { brandId: 'STREAMAX - MERIVA', brandName: 'STREAMAX - MERIVA' },
      { brandId: 'UNV (UNIVIEW)', brandName: 'UNV (UNIVIEW)' },
    ])
  })

  it('applies the brand scope of the user', async () => {
    const brands = await loadSettingsBrands(pool(), { mode: 'assigned', brandKeys: ['UNVUNIVIEW'] })

    expect(brands).toEqual([{ brandId: 'UNV (UNIVIEW)', brandName: 'UNV (UNIVIEW)' }])
  })

  it('is one query on the brand_period_metrics view (it reads no sales)', async () => {
    const p = pool()

    await loadSettingsBrands(p, { mode: 'all', brandKeys: [] })

    expect(p.query).toHaveBeenCalledTimes(1)
    expect(String(p.query.mock.calls[0]![0])).toContain('FROM brand_period_metrics')
    expect(String(p.query.mock.calls[0]![0])).not.toContain('sales_facts')
  })

  it('answers through the router with the brand scope of the session', async () => {
    const res = await get(createSettingsBrandsRouter(pool()), { authUser: { scope: 'assigned', brandIds: ['UNV (UNIVIEW)'], writeAccess: true } })

    expect(res.json.mock.calls[0]![0]).toEqual({
      ok: true,
      brands: [{ brandId: 'UNV (UNIVIEW)', brandName: 'UNV (UNIVIEW)' }],
    })
  })

  it('is mounted for administrators only', () => {
    const index = readFileSync(join(process.cwd(), 'server', 'index.js'), 'utf8')
    const block = /app\.use\(\s*'\/api\/settings\/brands',([\s\S]*?)\n\)/.exec(index)?.[1] ?? ''

    expect(block.replace(/\s+/g, ' ').trim()).toBe(
      'requireAuth, authenticatedUser, requireAdmin, createSettingsBrandsRouter(pool),',
    )
  })
})
