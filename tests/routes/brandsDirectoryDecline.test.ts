// EX-001-HOTFIX2: the "en caída" reason of the attention of the Marcas directory. In an OPEN month
// it counts only from the business day 10 (calendar: Monday to Friday minus business_calendar,
// the same function as the rest). Before it the variation is "—" (MB-002-HOTFIX2) and it does not mark the
// brand as requiring attention nor enter the count. Lost and inactive count from day 1; closed
// months are unchanged. SQL services mocked.

import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

const brands = vi.hoisted(() => ({
  loadAllBrandKeys: vi.fn(),
  loadBrandSalesDates: vi.fn(),
}))

vi.mock('../../server/services/brandsService.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...brands,
}))

const myDay = vi.hoisted(() => ({
  loadDataCutoff: vi.fn(),
  loadBrandLabels: vi.fn(),
  loadWindowMetrics: vi.fn(),
  loadTargets: vi.fn(),
  loadActiveBeforePrevious: vi.fn(),
  countLostCustomers: vi.fn(),
}))

vi.mock('../../server/services/myDayService.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...myDay,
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
import { createBrandsRouter } from '../../server/routes/brands.js'

function buildResponse() {
  const res = { status: vi.fn(), json: vi.fn(), set: vi.fn() }

  res.status.mockReturnValue(res)
  res.json.mockReturnValue(res)
  res.set.mockReturnValue(res)

  return res
}

type Handler = (req: unknown, res: ReturnType<typeof buildResponse>, next?: () => void) => unknown

async function directory(query: Record<string, string> = {}) {
  const router = createBrandsRouter({ query: vi.fn() }) as unknown as {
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
//   BIG   -40 % and MID -20 %: a drop of 15 % or worse
//   SMALL -10 %: a decline, but not a 15 % drop
//   LOST  0 vs 500: lost
//   IDLE  0 vs 0: inactive
//   GROW  +50 %
const SALES: Record<string, [number, number]> = {
  BIG: [6000, 10000],
  MID: [800, 1000],
  SMALL: [450, 500],
  LOST: [0, 500],
  IDLE: [0, 0],
  GROW: [1500, 1000],
}

const attentionKeys = (result: Record<string, any>) => // eslint-disable-line @typescript-eslint/no-explicit-any
  result.rows.filter((row: { requiresAttention: boolean }) => row.requiresAttention).map((row: { brandKey: string }) => row.brandKey).sort()

const rowOf = (result: Record<string, any>, key: string) => // eslint-disable-line @typescript-eslint/no-explicit-any
  result.rows.find((row: { brandKey: string }) => row.brandKey === key)

beforeEach(() => {
  vi.clearAllMocks()
  calendarMock.loadBusinessCalendar.mockResolvedValue(EMPTY_CALENDAR)
  forecastMock.computeForecast.mockResolvedValue({ byBrand: new Map(), portfolio: null })
  brands.loadAllBrandKeys.mockResolvedValue(Object.keys(SALES))
  brands.loadBrandSalesDates.mockResolvedValue(new Map())
  myDay.loadBrandLabels.mockResolvedValue(new Map(Object.keys(SALES).map((key) => [key, `Marca ${key}`])))
  myDay.loadWindowMetrics.mockResolvedValue({
    current: new Map(Object.entries(SALES).filter(([, [now]]) => now > 0).map(([key, [now]]) => [key, metrics(now)])),
    previous: new Map(Object.entries(SALES).filter(([, [, before]]) => before > 0).map(([key, [, before]]) => [key, metrics(before)])),
  })
  myDay.loadTargets.mockResolvedValue(new Map())
  myDay.loadActiveBeforePrevious.mockResolvedValue(new Set(Object.keys(SALES)))
  myDay.countLostCustomers.mockResolvedValue(new Map())
})

// November 2026 starts on a Sunday: business day 1 = Mon 2, day 9 = Thu 12, day 10 = Fri 13.
describe('EX-001-HOTFIX2 the drop counts from business day 10 of an open month', () => {
  it.each([
    ['day 1', '2026-11-02', 1],
    ['day 9', '2026-11-12', 9],
  ])('%s: a drop of 15 percent or worse is NOT attention; lost and inactive are', async (_name, cutoff, elapsed) => {
    myDay.loadDataCutoff.mockResolvedValue(cutoff)

    const result = await directory()

    expect(attentionKeys(result)).toEqual(['IDLE', 'LOST'])
    expect(result.summary.requiringAttention).toBe(2)
    expect(result.declineEvaluation).toEqual({ minWorkingDays: 10, elapsed, total: 21, evaluable: false })
    // MB-002-HOTFIX2: the variation and the trend are not shown yet.
    expect(rowOf(result, 'BIG')).toMatchObject({
      requiresAttention: false,
      attentionReason: null,
      revenueVariationPercentage: null,
      revenueVariation: null,
      trendStatus: 'without_comparison',
    })
    expect(rowOf(result, 'MID')).toMatchObject({ requiresAttention: false, revenueVariationPercentage: null })
  })

  it('day 10: the drop counts: BIG and MID are attention with their reason', async () => {
    myDay.loadDataCutoff.mockResolvedValue('2026-11-13')

    const result = await directory()

    expect(attentionKeys(result)).toEqual(['BIG', 'IDLE', 'LOST', 'MID'])
    expect(result.summary.requiringAttention).toBe(4)
    expect(result.declineEvaluation).toEqual({ minWorkingDays: 10, elapsed: 10, total: 21, evaluable: true })
    expect(rowOf(result, 'BIG').attentionReason).toBe('Marca con caída relevante de venta frente al periodo anterior.')
  })

  it('a decline that is not a 15 % drop is never attention, at any day', async () => {
    for (const cutoff of ['2026-11-02', '2026-11-13', '2026-11-24']) {
      myDay.loadDataCutoff.mockResolvedValue(cutoff)

      expect(rowOf(await directory(), 'SMALL').requiresAttention, cutoff).toBe(false)
    }
  })

  it('a closed month is unchanged: every day is there, the drop counts', async () => {
    // The data cutoff is in December: November is a closed month, with its 21 business days.
    myDay.loadDataCutoff.mockResolvedValue('2026-12-04')

    const result = await directory({ period: '2026-11' })

    expect(result.periodStatus).toBe('closed')
    expect(attentionKeys(result)).toEqual(['BIG', 'IDLE', 'LOST', 'MID'])
    expect(result.declineEvaluation).toEqual({ minWorkingDays: 10, elapsed: 21, total: 21, evaluable: true })
  })

  it('lost and inactive count from the first business day, with their own reason', async () => {
    myDay.loadDataCutoff.mockResolvedValue('2026-11-02')

    const result = await directory({ attention: 'true', sort: 'name' })

    expect(result.rows.map((row: { brandKey: string }) => row.brandKey)).toEqual(['IDLE', 'LOST'])
    expect(rowOf(result, 'LOST').attentionReason).toBe('Marca con venta en el periodo anterior y sin actividad en el periodo actual.')
    expect(rowOf(result, 'IDLE').attentionReason).toBe('Marca sin actividad en los periodos actual y anterior.')
  })

  it('the attention filter and the counter follow the rule (a drop before day 10 is not listed)', async () => {
    myDay.loadDataCutoff.mockResolvedValue('2026-11-12')

    const filtered = await directory({ attention: 'true' })

    expect(filtered.total).toBe(2)
    expect(filtered.summary.requiringAttention).toBe(2)
    expect((await directory({ attention: 'false', sort: 'name' })).rows.map((row: { brandKey: string }) => row.brandKey))
      .toEqual(['BIG', 'GROW', 'MID', 'SMALL'])
  })

  it('the days are the business calendar ones: a company day off before the cutoff delays day 10', async () => {
    // Fri 13 Nov is business day 10 with Monday-to-Friday; with Tue 3 Nov off it is day 9.
    calendarMock.loadBusinessCalendar.mockResolvedValue(createBusinessCalendar([
      { date: '2026-11-03', kind: 'company', name: 'Día de la empresa' },
    ]))
    myDay.loadDataCutoff.mockResolvedValue('2026-11-13')

    const delayed = await directory()

    expect(delayed.declineEvaluation).toMatchObject({ elapsed: 9, total: 20, evaluable: false })
    expect(attentionKeys(delayed)).toEqual(['IDLE', 'LOST'])

    myDay.loadDataCutoff.mockResolvedValue('2026-11-16')

    expect((await directory()).declineEvaluation).toMatchObject({ elapsed: 10, evaluable: true })
  })
})

// MB-002-HOTFIX2: the directory carries the breakdown of the sales (from the close of the month) and the variation
// waits for business day 10 in the same response.
describe('MB-002-HOTFIX2 the directory: breakdown of the sales and variation at the start of the month', () => {
  it('BIG has 1,500 of project invoices inside its 6,000; the other brands have no breakdown line', async () => {
    myDay.loadDataCutoff.mockResolvedValue('2026-11-13')
    forecastMock.computeForecast.mockResolvedValue({
      byBrand: new Map([
        ['BIG', {
          transactional: 4500, project: 1500, dailyPace: 0, paceRemaining: 0, pipelineRaw: 0, pipelineWeighted: 0, close: 6000, scenarios: null, spread: 0,
          gap: null, attainment: null, neededDaily: null, neededDailyStatus: 'no-target',
        }],
        ['GROW', {
          transactional: 1500, project: 0, dailyPace: 0, paceRemaining: 0, pipelineRaw: 0, pipelineWeighted: 0, close: 1500, scenarios: null, spread: 0,
          gap: null, attainment: null, neededDaily: null, neededDailyStatus: 'no-target',
        }],
      ]),
      portfolio: null,
    })

    const result = await directory()
    const big = rowOf(result, 'BIG').salesBreakdown
    const grow = rowOf(result, 'GROW').salesBreakdown

    expect(big).toEqual({ revenue: 6000, daily: 4500, projects: 1500, hasProjects: true })
    expect(big.daily + big.projects).toBe(rowOf(result, 'BIG').revenue)
    expect(grow).toMatchObject({ projects: 0, hasProjects: false })
  })

  it('day 1: variation "—" and no Crece/Cae in the response; the sales are still there', async () => {
    myDay.loadDataCutoff.mockResolvedValue('2026-11-02')

    const result = await directory()

    expect(rowOf(result, 'BIG')).toMatchObject({ revenue: 6000, revenueVariation: null, revenueVariationPercentage: null, trendStatus: 'without_comparison' })
    expect(rowOf(result, 'GROW')).toMatchObject({ revenueVariation: null, trendStatus: 'without_comparison' })
    expect(result.declineEvaluation).toMatchObject({ evaluable: false, minWorkingDays: 10 })
  })
})
