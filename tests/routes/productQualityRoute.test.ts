// PR-001C: GET /api/data-quality/products and its export (answer, paging with the total, filter by cause, validation, cost, the mount for the
// roles of the Data Center), with the SQL service mocked.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const service = vi.hoisted(() => ({ loadProductQuality: vi.fn() }))

vi.mock('../../server/services/productQualityService.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...service,
}))

import { createProductQualityRouter } from '../../server/routes/productQuality.js'
import { buildQualityReport, qualityGroupOf } from '../../server/services/productQualityRules.js'

function buildResponse() {
  const res = { status: vi.fn(), json: vi.fn(), set: vi.fn() }

  res.status.mockReturnValue(res)
  res.json.mockReturnValue(res)
  res.set.mockReturnValue(res)

  return res
}

type Layer = { route?: { path: string, stack: Array<{ handle: (req: unknown, res: ReturnType<typeof buildResponse>) => unknown }> }, handle: (req: unknown, res: ReturnType<typeof buildResponse>, next?: () => void) => unknown }

async function call(path: string, req: Record<string, unknown>) {
  const router = createProductQualityRouter({ query: vi.fn() }) as unknown as { stack: Layer[] }
  const res = buildResponse()

  for (const layer of router.stack.filter((item) => !item.route)) {
    let proceeded = false

    await layer.handle(req, res, () => { proceeded = true })

    if (!proceeded) {
      return res
    }
  }

  await router.stack.find((layer) => layer.route?.path === path)!.route!.stack[0]!.handle(req, res)

  return res
}

const ADMIN = { id: 1, scope: 'all', brandIds: [], writeAccess: true, costAccess: true }
const MANAGER_NO_COST = { id: 2, scope: 'all', brandIds: [], writeAccess: true, costAccess: false }
const bodyOf = (res: ReturnType<typeof buildResponse>) => res.json.mock.calls[0]![0]
const request = (authUser: unknown, query: Record<string, unknown> = {}) => ({ authUser, query, params: {} })

const group = (overrides: Record<string, unknown> = {}) => qualityGroupOf({
  status: 'ambiguous', reason: 'ambiguous_name', nameKey: 'DUP', codeKey: null, brandKey: 'UNV', modelKey: null, rows: 4, value: 700, netRevenue: 650,
  grossProfit: 200, quantity: 8, documents: 3, candidateNames: ['DUP'], candidateCodes: ['1', '2'], masterBrandKey: null, masterModelKey: null, ...overrides,
} as Parameters<typeof qualityGroupOf>[0])

const REPORT = buildQualityReport([
  group({ status: 'matched', reason: 'matched_by_name', nameKey: 'OK', rows: 90, value: 9000, candidateNames: ['OK'] }),
  ...Array.from({ length: 120 }, (_, index) => group({ nameKey: `DUP-${index}`, rows: 1, value: 100 + index })),
  group({ status: 'unmatched', reason: 'product_not_found', nameKey: null, codeKey: 'ZZ', rows: 2, value: 40, candidateNames: [], candidateCodes: [] }),
], { catalogProducts: 4300 })

beforeEach(() => {
  service.loadProductQuality.mockReset()
  service.loadProductQuality.mockResolvedValue({ report: REPORT, sources: { salesImportId: 5, productsImportId: 3 }, cached: false })
})

describe('PR-001C GET /api/data-quality/products', () => {
  it('answers the gate, the 4 indicators, the cards (with which ones are not exclusive), the causes and the page of exceptions', async () => {
    const body = bodyOf(await call('/', request(ADMIN)))

    expect(body).toMatchObject({ ok: true, status: REPORT.status, statusLabel: REPORT.statusLabel, rulesVersion: 'calidad-producto-v1', costHidden: false, sources: { salesImportId: 5, productsImportId: 3 } })
    expect(body.kpis).toMatchObject({ catalogProducts: 4300 })
    expect(body.cards.map((card: { id: string, exclusive: boolean }) => [card.id, card.exclusive])).toEqual([
      ['by_name', false], ['historical', false], ['warnings', false], ['fallback', true], ['ambiguous', true], ['unmatched', true],
    ])
    expect(body.rules.gate).toEqual({
      approved: { minimumRowCoverage: 0.9, minimumValueCoverage: 0.95 },
      conditioned: { minimumRowCoverage: 0.75, minimumValueCoverage: 0.85 },
    })
    expect(JSON.stringify(body)).not.toContain('classifiedExceptionRate')
    expect(body.notes.gate).toContain('90 %')
  })

  it('pages the exceptions with the TOTAL (there is no hidden cap): 121 exceptions, 50 per page', async () => {
    const first = bodyOf(await call('/', request(ADMIN)))
    const last = bodyOf(await call('/', request(ADMIN, { limit: '50', offset: '100' })))

    expect(first.exceptions).toMatchObject({ total: 121, hasMore: true, limit: 50, offset: 0 })
    expect(first.exceptions.rows).toHaveLength(50)
    expect(last.exceptions).toMatchObject({ total: 121, hasMore: false })
    expect(last.exceptions.rows).toHaveLength(21)
    // Ordered by the value affected.
    const values = first.exceptions.rows.map((row: { value: number }) => row.value)

    expect(values).toEqual([...values].sort((a: number, b: number) => b - a))
  })

  it('filters by cause and validates it', async () => {
    const body = bodyOf(await call('/', request(ADMIN, { reason: 'product_not_found' })))

    expect(body.exceptions).toMatchObject({ total: 1, reason: 'product_not_found' })

    const bad = await call('/', request(ADMIN, { reason: 'drop table' }))

    expect(bad.status).toHaveBeenCalledWith(400)
  })

  it('the profit of an exception travels only with cost access: null (never 0) without it, and the screen is told', async () => {
    const withCost = bodyOf(await call('/', request(ADMIN)))
    const without = bodyOf(await call('/', request(MANAGER_NO_COST)))

    expect(withCost.costHidden).toBe(false)
    expect(withCost.exceptions.rows[0].grossProfit).toBe(200)
    expect(without.costHidden).toBe(true)
    expect(without.exceptions.rows.every((row: { grossProfit: number | null }) => row.grossProfit === null)).toBe(true)
    // The cost scope reaches the service: the profit is masked in the SQL too.
    expect(service.loadProductQuality).toHaveBeenLastCalledWith(expect.anything(), { mode: 'none' })
  })

  it('without sales says so (no diagnosis), never a 0 % gate', async () => {
    service.loadProductQuality.mockResolvedValue({ report: buildQualityReport([], { catalogProducts: 3 }), sources: { salesImportId: null, productsImportId: null }, cached: false })

    const body = bodyOf(await call('/', request(ADMIN)))

    expect(body).toMatchObject({ reason: 'no-sales-data', status: 'not_available' })
    expect(body.exceptions).toMatchObject({ total: 0, rows: [] })
  })

  it('answers an error with the message of the route, not the detail', async () => {
    service.loadProductQuality.mockRejectedValue(new Error('boom: password=secret'))

    const res = await call('/', request(ADMIN))

    expect(res.status).toHaveBeenCalledWith(500)
    expect(JSON.stringify(res.json.mock.calls[0])).not.toContain('secret')
  })
})

describe('PR-001C GET /api/data-quality/products/export', () => {
  it('sends EVERY exception with its columns, "Gross Profit" only with cost access', async () => {
    const withCost = bodyOf(await call('/export', request(ADMIN)))
    const without = bodyOf(await call('/export', request(MANAGER_NO_COST)))

    expect(withCost).toMatchObject({ ok: true, total: 121, truncated: false, maxRows: 20000, costHidden: false })
    expect(withCost.rows).toHaveLength(121)
    expect(withCost.columns.map((column: { label: string }) => column.label)).toContain('Gross Profit')
    expect(withCost.rows[0].grossProfit).toBe(200)
    expect(without.columns.map((column: { label: string }) => column.label)).not.toContain('Gross Profit')
    expect(without.costHidden).toBe(true)
    expect('grossProfit' in without.rows[0]).toBe(false)
  })

  it('the file is the list of the filter on the screen', async () => {
    const body = bodyOf(await call('/export', request(ADMIN, { reason: 'product_not_found' })))

    expect(body.total).toBe(1)
    expect(body.rows[0].reason).toBe('Producto no encontrado')
  })
})

describe('PR-001C the mount: the roles of the Data Center only', () => {
  const routes = readFileSync(join(process.cwd(), 'server', 'registerBusinessRoutes.js'), 'utf8')
  const index = readFileSync(join(process.cwd(), 'server', 'index.js'), 'utf8')

  it('is behind the session, the loaded user and requireDataImportAccess (team-wide scope and write access: admin and manager)', () => {
    const mount = routes.slice(routes.indexOf("'/api/data-quality/products'"))

    expect(mount.slice(0, 260)).toMatch(/requireAuth,\s*authenticatedUser,\s*requireDataImportAccess,\s*createProductQualityRouter\(pool\)/)
  })

  it('is rate limited like the other business routes', () => {
    expect(index).toMatch(/'\/api\/data-quality',\s*createApiRateLimit\(\)/)
  })
})
