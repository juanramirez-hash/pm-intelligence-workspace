// EX-001-HOTFIX2: in "Mi día" the "en caída" attention of an OPEN month counts only from business
// day 10 (the same constant and function as the Marcas pages and Inteligencia): its reason column
// and its counter. Before it the variation is "—" (MB-002-HOTFIX2: null, trend "sin comparativo"). Lost and inactive count from day 1;
// closed months are unchanged. SQL services mocked.

import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

const mocks = vi.hoisted(() => ({
  loadDataCutoff: vi.fn(),
  loadActiveBrandKeys: vi.fn(),
  loadBrandLabels: vi.fn(),
  loadWindowMetrics: vi.fn(),
  loadTargets: vi.fn(),
  loadActiveBeforePrevious: vi.fn(),
  countLostCustomers: vi.fn(),
}))

vi.mock('../../server/services/myDayService.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...mocks,
}))

const forecastMock = vi.hoisted(() => ({ computeForecast: vi.fn() }))

vi.mock('../../server/services/forecastService.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...forecastMock,
}))

const calendarMock = vi.hoisted(() => ({ loadBusinessCalendar: vi.fn() }))

vi.mock('../../server/services/businessCalendar.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...calendarMock,
}))

import {
  EMPTY_CALENDAR,
  createBusinessCalendar,
} from '../../server/services/businessCalendar.js'
import { createMyDayRouter } from '../../server/routes/myDay.js'

function buildResponse() {
  const res = { status: vi.fn(), json: vi.fn(), set: vi.fn() }

  res.status.mockReturnValue(res)
  res.json.mockReturnValue(res)
  res.set.mockReturnValue(res)

  return res
}

type Handler = (req: unknown, res: ReturnType<typeof buildResponse>, next?: () => void) => unknown

async function myDay(query: Record<string, string> = {}) {
  const router = createMyDayRouter({ query: vi.fn() }) as unknown as {
    stack: Array<{ route?: { path: string, stack: Array<{ handle: Handler }> }, handle: Handler }>
  }
  const res = buildResponse()
  const req = { authUser: { scope: 'all', brandIds: [], costAccess: true }, query: { view: 'all', ...query }, params: {} }

  for (const layer of router.stack.filter((item) => !item.route)) {
    layer.handle(req, res, () => {})
  }

  await router.stack.find((layer) => layer.route?.path === '/')!.route!.stack[0]!.handle(req, res)

  return res.json.mock.calls[0]?.[0] as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
}

const metrics = (revenue: number) => ({
  revenue, grossProfit: revenue * 0.2, quantity: 10, documents: 3, customers: 2, products: 2,
})

// brand: [current, previous]
//   BIG -40 % and MID -20 %: a drop of 15 % or worse; SMALL -10 %: not that much;
//   LOST 0 vs 500: lost; IDLE 0 vs 0: inactive; GROW +50 %
const SALES: Record<string, [number, number]> = {
  BIG: [6000, 10000],
  MID: [800, 1000],
  SMALL: [450, 500],
  LOST: [0, 500],
  IDLE: [0, 0],
  GROW: [1500, 1000],
}

const attentionKeys = (result: Record<string, any>) => // eslint-disable-line @typescript-eslint/no-explicit-any
  result.brands.filter((row: { requiresAttention: boolean }) => row.requiresAttention).map((row: { brandKey: string }) => row.brandKey).sort()

const rowOf = (result: Record<string, any>, key: string) => // eslint-disable-line @typescript-eslint/no-explicit-any
  result.brands.find((row: { brandKey: string }) => row.brandKey === key)

beforeEach(() => {
  vi.clearAllMocks()
  calendarMock.loadBusinessCalendar.mockResolvedValue(EMPTY_CALENDAR)
  forecastMock.computeForecast.mockResolvedValue({ byBrand: new Map(), portfolio: null })
  mocks.loadActiveBrandKeys.mockResolvedValue(Object.keys(SALES))
  mocks.loadBrandLabels.mockResolvedValue(new Map(Object.keys(SALES).map((key) => [key, `Marca ${key}`])))
  mocks.loadWindowMetrics.mockResolvedValue({
    current: new Map(Object.entries(SALES).filter(([, [now]]) => now > 0).map(([key, [now]]) => [key, metrics(now)])),
    previous: new Map(Object.entries(SALES).filter(([, [, before]]) => before > 0).map(([key, [, before]]) => [key, metrics(before)])),
  })
  mocks.loadTargets.mockResolvedValue(new Map())
  mocks.loadActiveBeforePrevious.mockResolvedValue(new Set(Object.keys(SALES)))
  mocks.countLostCustomers.mockResolvedValue(new Map())
})

// November 2026 starts on a Sunday: business day 1 = Mon 2, day 9 = Thu 12, day 10 = Fri 13.
describe('EX-001-HOTFIX2 Mi día: the drop counts from business day 10 of an open month', () => {
  it.each([
    ['day 1', '2026-11-02', 1],
    ['day 9', '2026-11-12', 9],
  ])('%s: a drop of 15 percent or worse is NOT attention (reason column and counter); lost and inactive are', async (_name, cutoff, elapsed) => {
    mocks.loadDataCutoff.mockResolvedValue(cutoff)

    const result = await myDay()

    expect(attentionKeys(result)).toEqual(['IDLE', 'LOST'])
    expect(result.portfolio.brandsRequiringAttention).toBe(2)
    expect(result.declineEvaluation).toEqual({ minWorkingDays: 10, elapsed, total: 21, evaluable: false })
    // MB-002-HOTFIX2: no reason, and the variation and Crece/Cae are not shown yet.
    expect(rowOf(result, 'BIG')).toMatchObject({
      requiresAttention: false,
      attentionReason: null,
      revenueVariation: null,
      revenueVariationPercentage: null,
      trendStatus: 'without_comparison',
    })
  })

  it('day 10: the drop counts: the reason column and the counter include BIG and MID', async () => {
    mocks.loadDataCutoff.mockResolvedValue('2026-11-13')

    const result = await myDay()

    expect(attentionKeys(result)).toEqual(['BIG', 'IDLE', 'LOST', 'MID'])
    expect(result.portfolio.brandsRequiringAttention).toBe(4)
    expect(result.declineEvaluation).toEqual({ minWorkingDays: 10, elapsed: 10, total: 21, evaluable: true })
    expect(rowOf(result, 'BIG').attentionReason).toBe('Marca con caída relevante de venta frente al periodo anterior.')
  })

  it('a decline that is not a 15 percent drop is never attention, at any day', async () => {
    for (const cutoff of ['2026-11-02', '2026-11-13', '2026-11-24']) {
      mocks.loadDataCutoff.mockResolvedValue(cutoff)

      expect(rowOf(await myDay(), 'SMALL').requiresAttention, cutoff).toBe(false)
    }
  })

  it('a closed month is unchanged: every day is there, the drop counts', async () => {
    // The data cutoff is in December: November is a closed month with its 21 business days.
    mocks.loadDataCutoff.mockResolvedValue('2026-12-04')

    const result = await myDay({ period: '2026-11' })

    expect(result.periodStatus).toBe('closed')
    expect(attentionKeys(result)).toEqual(['BIG', 'IDLE', 'LOST', 'MID'])
    expect(result.declineEvaluation).toEqual({ minWorkingDays: 10, elapsed: 21, total: 21, evaluable: true })
  })

  it('lost and inactive count from the first business day, with their own reason', async () => {
    mocks.loadDataCutoff.mockResolvedValue('2026-11-02')

    const result = await myDay()

    expect(rowOf(result, 'LOST').attentionReason).toBe('Marca con venta en el periodo anterior y sin actividad en el periodo actual.')
    expect(rowOf(result, 'IDLE').attentionReason).toBe('Marca sin actividad en los periodos actual y anterior.')
  })

  it('the days are the business calendar ones: a company day off before the cutoff delays day 10', async () => {
    calendarMock.loadBusinessCalendar.mockResolvedValue(createBusinessCalendar([
      { date: '2026-11-03', kind: 'company', name: 'Día de la empresa' },
    ]))
    mocks.loadDataCutoff.mockResolvedValue('2026-11-13')

    const delayed = await myDay()

    expect(delayed.declineEvaluation).toMatchObject({ elapsed: 9, total: 20, evaluable: false })
    expect(attentionKeys(delayed)).toEqual(['IDLE', 'LOST'])

    mocks.loadDataCutoff.mockResolvedValue('2026-11-16')

    expect((await myDay()).declineEvaluation).toMatchObject({ elapsed: 10, evaluable: true })
  })

  it('Mis marcas follows the same rule (the view does not matter)', async () => {
    mocks.loadDataCutoff.mockResolvedValue('2026-11-02')

    const router = createMyDayRouter({ query: vi.fn() }) as unknown as {
      stack: Array<{ route?: { path: string, stack: Array<{ handle: Handler }> }, handle: Handler }>
    }
    const res = buildResponse()
    const req = { authUser: { scope: 'assigned', brandIds: Object.keys(SALES), costAccess: true }, query: {}, params: {} }

    for (const layer of router.stack.filter((item) => !item.route)) {
      layer.handle(req, res, () => {})
    }

    await router.stack.find((layer) => layer.route?.path === '/')!.route!.stack[0]!.handle(req, res)

    expect(attentionKeys(res.json.mock.calls[0]?.[0])).toEqual(['IDLE', 'LOST'])
  })
})
