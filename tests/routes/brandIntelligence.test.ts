// MB-003 GET /api/brands/:brand/intelligence: brand resolution, scope, cost
// visibility, the period and the write access flag, with the services mocked.

import { beforeEach, describe, expect, it, vi } from 'vitest'

const brands = vi.hoisted(() => ({ loadBrandIdentity: vi.fn() }))

vi.mock('../../server/services/brandsService.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...brands,
}))

const myDay = vi.hoisted(() => ({ loadDataCutoff: vi.fn() }))

vi.mock('../../server/services/myDayService.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...myDay,
}))

const calendarMock = vi.hoisted(() => ({ loadBusinessCalendar: vi.fn() }))

vi.mock('../../server/services/businessCalendar.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...calendarMock,
}))

const intelligence = vi.hoisted(() => ({ computeBrandIntelligence: vi.fn() }))

vi.mock('../../server/services/brandIntelligenceService.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...intelligence,
}))

import { EMPTY_CALENDAR } from '../../server/services/businessCalendar.js'
import { createBrandsRouter } from '../../server/routes/brands.js'

interface AuthUser {
  scope: string
  brandIds: string[]
  costAccess?: boolean
  writeAccess?: boolean
}

function buildResponse() {
  const res = { status: vi.fn(), json: vi.fn(), set: vi.fn() }

  res.status.mockReturnValue(res)
  res.json.mockReturnValue(res)
  res.set.mockReturnValue(res)

  return res
}

type Handler = (req: unknown, res: ReturnType<typeof buildResponse>, next?: () => void) => unknown

async function invoke(user: AuthUser, params: Record<string, string>, query: Record<string, string> = {}) {
  const router = createBrandsRouter({ query: vi.fn() }) as unknown as {
    stack: Array<{ route?: { path: string, stack: Array<{ handle: Handler }> }, handle: Handler }>
  }
  const res = buildResponse()
  const req = { authUser: user, query, params }

  for (const layer of router.stack.filter((item) => !item.route)) {
    layer.handle(req, res, () => {})
  }

  const route = router.stack.find((layer) => layer.route?.path === '/:brand/intelligence')?.route

  if (!route) {
    throw new Error('GET /:brand/intelligence was not found')
  }

  await route.stack[0]!.handle(req, res)

  return res
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const body = (res: ReturnType<typeof buildResponse>) => res.json.mock.calls[0]?.[0] as Record<string, any>
const statusOf = (res: ReturnType<typeof buildResponse>) => res.status.mock.calls[0]?.[0] as number | undefined

const PM: AuthUser = { scope: 'assigned', brandIds: ['BELDEN'], costAccess: true, writeAccess: true }
const PM_NO_COST: AuthUser = { scope: 'assigned', brandIds: ['BELDEN'], costAccess: false, writeAccess: true }
const READER: AuthUser = { scope: 'assigned', brandIds: ['BELDEN'], costAccess: true, writeAccess: false }

beforeEach(() => {
  vi.clearAllMocks()
  calendarMock.loadBusinessCalendar.mockResolvedValue(EMPTY_CALENDAR)
  myDay.loadDataCutoff.mockResolvedValue('2026-11-30')
  brands.loadBrandIdentity.mockResolvedValue({ known: true, label: 'BELDEN', firstSaleDate: '2019-01-02', lastSaleDate: '2026-11-30' })
  intelligence.computeBrandIntelligence.mockResolvedValue({
    version: 'inteligencia-v1',
    periodStatus: 'closed',
    month: { state: 'closed', text: 'Mes cerrado al 89.0 % de la cuota.' },
    health: { state: 'stable', components: [] },
    summary: { happens: null, matters: null, today: null },
    signals: [],
    plan: [],
  })
})

describe('MB-003 intelligence endpoint', () => {
  it('answers the four blocks for the brand and period, with the scope of the brand page', async () => {
    const res = await invoke(PM, { brand: 'BELDEN' }, { period: '2026-11' })
    const json = body(res)

    expect(statusOf(res)).toBeUndefined()
    expect(json).toMatchObject({
      ok: true,
      brandKey: 'BELDEN',
      brandLabel: 'BELDEN',
      period: '2026-11',
      dataCutoff: '2026-11-30',
      version: 'inteligencia-v1',
      costHidden: false,
      canCreateActions: true,
    })
    expect(res.set).toHaveBeenCalledWith('Cache-Control', 'no-store')

    const call = intelligence.computeBrandIntelligence.mock.calls[0]![0]

    expect(call).toMatchObject({ brandKey: 'BELDEN', period: '2026-11', dataCutoff: '2026-11-30', costVisible: true })
    expect(call.window.periodStatus).toBe('closed')
  })

  it('the default period is the month of the data cutoff', async () => {
    await invoke(PM, { brand: 'BELDEN' })

    expect(intelligence.computeBrandIntelligence.mock.calls[0]![0].period).toBe('2026-11')
  })

  it('without cost access the service gets costVisible false and the response says costHidden', async () => {
    const res = await invoke(PM_NO_COST, { brand: 'BELDEN' })

    expect(body(res).costHidden).toBe(true)
    expect(intelligence.computeBrandIntelligence.mock.calls[0]![0].costVisible).toBe(false)
  })

  it('a user without write access sees the plan but cannot create actions', async () => {
    expect(body(await invoke(READER, { brand: 'BELDEN' })).canCreateActions).toBe(false)
  })

  it('a brand outside the scope is 403, an invalid one 400, an unknown one 404', async () => {
    expect(statusOf(await invoke(PM, { brand: 'ZKTECO' }))).toBe(403)
    expect(statusOf(await invoke(PM, { brand: '***' }))).toBe(400)

    brands.loadBrandIdentity.mockResolvedValue({ known: false, label: 'BELDEN', firstSaleDate: null, lastSaleDate: null })

    expect(statusOf(await invoke(PM, { brand: 'BELDEN' }))).toBe(404)
    expect(intelligence.computeBrandIntelligence).not.toHaveBeenCalled()
  })

  it('without sales data it says why and does not compute anything', async () => {
    myDay.loadDataCutoff.mockResolvedValue(null)

    const res = await invoke(PM, { brand: 'BELDEN' })

    expect(body(res)).toMatchObject({ ok: true, reason: 'no-sales-data', intelligence: null })
    expect(intelligence.computeBrandIntelligence).not.toHaveBeenCalled()
  })

  it('an invalid period is a 400', async () => {
    expect(statusOf(await invoke(PM, { brand: 'BELDEN' }, { period: '2026-13' }))).toBe(400)
  })
})
