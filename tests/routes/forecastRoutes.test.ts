// MB-002: GET /api/forecast, GET /api/brands/:brand/forecast and the close of
// Mi día and the brand header: scope, cost, validation and the single number.
// The SQL services are mocked; the close is assembled by the real rules.

import { beforeEach, describe, expect, it, vi } from 'vitest'

const myDay = vi.hoisted(() => ({
  loadDataCutoff: vi.fn(),
  loadActiveBrandKeys: vi.fn(),
  loadBrandLabels: vi.fn(),
  loadWindowMetrics: vi.fn(),
  loadTargets: vi.fn(),
  loadActiveBeforePrevious: vi.fn(),
  countLostCustomers: vi.fn(),
  loadLostCustomers: vi.fn(),
}))

vi.mock('../../server/services/myDayService.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...myDay,
}))

const brandsService = vi.hoisted(() => ({
  loadBrandIdentity: vi.fn(),
  loadBrandTeam: vi.fn(),
  loadBrandSalesDates: vi.fn(),
  loadAllBrandKeys: vi.fn(),
}))

vi.mock('../../server/services/brandsService.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...brandsService,
}))

const actions = vi.hoisted(() => ({ listActions: vi.fn() }))

vi.mock('../../server/services/actionService.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...actions,
}))

const calendarMock = vi.hoisted(() => ({ loadBusinessCalendar: vi.fn() }))

vi.mock('../../server/services/businessCalendar.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...calendarMock,
}))

const forecastMock = vi.hoisted(() => ({ computeForecast: vi.fn() }))

vi.mock('../../server/services/forecastService.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...forecastMock,
}))

import { createBrandsRouter } from '../../server/routes/brands.js'
import { createForecastRouter } from '../../server/routes/forecast.js'
import { createMyDayRouter } from '../../server/routes/myDay.js'
import {
  BUSINESS_CALENDAR_SEED,
  createBusinessCalendar,
} from '../../server/services/businessCalendar.js'
import {
  assembleForecast,
} from '../../server/services/forecastService.js'
import {
  resolvePeriodWindow,
} from '../../server/services/myDayRules.js'

interface AuthUser {
  scope: string
  brandIds: string[]
  costAccess?: boolean
}

interface TestRequest {
  authUser: AuthUser
  query: Record<string, string>
  params: Record<string, string>
  brandScope?: unknown
}

function buildResponse() {
  const res = { status: vi.fn(), json: vi.fn(), set: vi.fn() }

  res.status.mockReturnValue(res)
  res.json.mockReturnValue(res)
  res.set.mockReturnValue(res)

  return res
}

type Handler = (req: TestRequest, res: ReturnType<typeof buildResponse>, next?: () => void) => unknown
type Layer = { route?: { path: string, stack: Array<{ handle: Handler }> }, handle: Handler }

async function call(router: unknown, path: string, user: AuthUser, query: Record<string, string> = {}, params: Record<string, string> = {}) {
  const stack = (router as { stack: Layer[] }).stack
  const res = buildResponse()
  const req: TestRequest = { authUser: user, query, params }

  for (const layer of stack.filter((item) => !item.route)) {
    layer.handle(req, res, () => {})
  }

  const route = stack.find((layer) => layer.route?.path === path)?.route

  if (!route) {
    throw new Error(`GET ${path} was not found`)
  }

  await route.stack[0]!.handle(req, res)

  return res
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const body = (res: ReturnType<typeof buildResponse>) => res.json.mock.calls[0]?.[0] as Record<string, any>
const statusOf = (res: ReturnType<typeof buildResponse>) => res.status.mock.calls[0]?.[0] as number | undefined

const forecastRouter = () => createForecastRouter({ query: vi.fn() })
const brandsRouter = () => createBrandsRouter({ query: vi.fn() })
const myDayRouter = () => createMyDayRouter({ query: vi.fn() })

const calendar = createBusinessCalendar([...BUSINESS_CALENDAR_SEED])
const WINDOW = resolvePeriodWindow('2026-11', '2026-11-26', calendar)

const PM: AuthUser = { scope: 'assigned', brandIds: ['BELDEN', 'UNV (UNIVIEW)'], costAccess: true }
const PM_NO_COST: AuthUser = { scope: 'assigned', brandIds: ['BELDEN', 'UNV (UNIVIEW)'], costAccess: false }
const ADMIN: AuthUser = { scope: 'all', brandIds: [], costAccess: true }
const ASSISTANT: AuthUser = { scope: 'assigned', brandIds: ['BELDEN', 'UNV (UNIVIEW)', 'ZKTECO'], costAccess: false }

const SPLIT = [
  { periodId: '2026-11', brandKey: 'BELDEN', revenue: 4_000_000, grossProfit: 780_000, projectRevenue: 400_000, projectGrossProfit: 60_000 },
  { periodId: '2026-11', brandKey: 'UNVUNIVIEW', revenue: 900_000, grossProfit: 90_000, projectRevenue: 0, projectGrossProfit: 0 },
]
const DATASET = ['2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']

/** What computeForecast returns: the real assembly with fixed facts. */
function fakeForecast(options: { brandKeys: string[], includeUnattributed?: boolean, allBrands?: boolean, costScope: unknown, period?: string }) {
  return assembleForecast({
    period: options.period ?? '2026-11',
    window: WINDOW,
    dataCutoff: '2026-11-26',
    brandKeys: options.brandKeys,
    includeUnattributed: options.includeUnattributed,
    allBrands: options.allBrands,
    labels: new Map([['BELDEN', 'BELDEN'], ['UNVUNIVIEW', 'UNV (UNIVIEW)'], ['ZKTECO', 'ZKTECO']]),
    targets: new Map([['BELDEN', { revenue: 6_000_000 }], ['UNVUNIVIEW', { revenue: 1_500_000 }]]),
    splitRows: SPLIT.filter((row) => options.brandKeys.includes(row.brandKey)),
    datasetPeriods: DATASET,
    projects: [{
      projectId: 'P-06', name: 'Proyecto', brandLabel: 'BELDEN', brandKey: 'BELDEN', statusCode: '06', statusLabel: '06', stage: 'mature',
      closingProbability: 0.1, estimatedBillingDate: '2026-11-30', currency: 'USD', amountToClose: 50_000, customerName: 'C',
    }],
    rates: new Map([['MXN', 1], ['USD', 18.5]]),
    projectsImport: { uploadedAt: '2026-11-25T15:00:00.000Z' },
    documents: { conflict: 0, pendingCutoff: 0, missingSales: 0 },
    outOfStock: { counts: new Map([['BELDEN', 2]]), reason: null },
    costScope: options.costScope as never,
    now: new Date('2026-11-27T12:00:00Z'),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  myDay.loadDataCutoff.mockResolvedValue('2026-11-26')
  myDay.loadActiveBrandKeys.mockResolvedValue(['BELDEN', 'UNVUNIVIEW', 'ZKTECO'])
  myDay.loadBrandLabels.mockResolvedValue(new Map([['BELDEN', 'BELDEN'], ['UNVUNIVIEW', 'UNV (UNIVIEW)']]))
  myDay.loadWindowMetrics.mockResolvedValue({
    current: new Map([
      ['BELDEN', { revenue: 4_000_000, grossProfit: 780_000, quantity: 1, documents: 10, customers: 5, products: 5 }],
      ['UNVUNIVIEW', { revenue: 900_000, grossProfit: 90_000, quantity: 1, documents: 3, customers: 2, products: 2 }],
    ]),
    previous: new Map(),
  })
  myDay.loadTargets.mockResolvedValue(new Map([
    ['BELDEN', { revenue: 6_000_000, grossProfit: null, grossMargin: null, workingDays: 20 }],
    ['UNVUNIVIEW', { revenue: 1_500_000, grossProfit: null, grossMargin: null, workingDays: 20 }],
  ]))
  myDay.loadActiveBeforePrevious.mockResolvedValue(new Set(['BELDEN', 'UNVUNIVIEW']))
  myDay.countLostCustomers.mockResolvedValue(new Map())
  myDay.loadLostCustomers.mockResolvedValue({ hasMore: false, rows: [] })
  brandsService.loadBrandIdentity.mockResolvedValue({ known: true, label: 'BELDEN', firstSaleDate: '2019-01-01', lastSaleDate: '2026-11-25' })
  brandsService.loadBrandTeam.mockResolvedValue({ pms: [], assistants: [] })
  brandsService.loadBrandSalesDates.mockResolvedValue(new Map())
  brandsService.loadAllBrandKeys.mockResolvedValue(['BELDEN', 'UNVUNIVIEW'])
  actions.listActions.mockResolvedValue({ summary: { total: 0 }, rows: [] })
  calendarMock.loadBusinessCalendar.mockResolvedValue(calendar)
  forecastMock.computeForecast.mockImplementation(async (options) => fakeForecast(options))
})

describe('MB-002 GET /api/forecast: scope', () => {
  it('Mis marcas: the effective brands of the user, as brand keys', async () => {
    const res = await call(forecastRouter(), '/', PM)
    const call0 = forecastMock.computeForecast.mock.calls[0]?.[0]

    expect(statusOf(res)).toBeUndefined()
    expect(call0).toMatchObject({ period: '2026-11', brandKeys: ['BELDEN', 'UNVUNIVIEW'], includeUnattributed: false, allBrands: false })
    expect(body(res)).toMatchObject({ ok: true, view: 'mine', brandSource: 'assigned', period: '2026-11' })
    expect(body(res).brands.map((brand: { brandKey: string }) => brand.brandKey)).toEqual(['BELDEN', 'UNVUNIVIEW'])
  })

  it('an assistant sees the brands of their PM (effective brands)', async () => {
    await call(forecastRouter(), '/', ASSISTANT)

    expect(forecastMock.computeForecast.mock.calls[0]?.[0].brandKeys).toEqual(['BELDEN', 'UNVUNIVIEW', 'ZKTECO'])
  })

  it('Todas (scope all): every active brand, with the projects without a brand', async () => {
    const res = await call(forecastRouter(), '/', ADMIN, { view: 'all' })

    expect(myDay.loadActiveBrandKeys).toHaveBeenCalledWith(expect.anything(), '2026-11', '2026-10')
    expect(forecastMock.computeForecast.mock.calls[0]?.[0]).toMatchObject({
      brandKeys: ['BELDEN', 'UNVUNIVIEW', 'ZKTECO'], includeUnattributed: true, allBrands: true,
    })
    expect(body(res)).toMatchObject({ view: 'all', brandSource: 'all-brands' })
  })

  it.each([PM, ASSISTANT])('view=all is a 403 for a user without scope all', async (user) => {
    const res = await call(forecastRouter(), '/', user, { view: 'all' })

    expect(statusOf(res)).toBe(403)
    expect(forecastMock.computeForecast).not.toHaveBeenCalled()
  })

  it('validates the view and the period (last 12 months)', async () => {
    expect(statusOf(await call(forecastRouter(), '/', PM, { view: 'otra' }))).toBe(400)
    expect(statusOf(await call(forecastRouter(), '/', PM, { period: '2025-01' }))).toBe(400)
    expect(statusOf(await call(forecastRouter(), '/', PM, { period: '2026-13' }))).toBe(400)
    expect(body(await call(forecastRouter(), '/', PM, { period: '2026-09' })).period).toBe('2026-09')
  })

  it('answers with the reason when there are no sales at all', async () => {
    myDay.loadDataCutoff.mockResolvedValue(null)

    expect(body(await call(forecastRouter(), '/', PM))).toMatchObject({ reason: 'no-sales-data', portfolio: null, brands: [] })
    expect(forecastMock.computeForecast).not.toHaveBeenCalled()
  })
})

describe('MB-002 GET /api/forecast: the four blocks', () => {
  it('a) portfolio close with composition, scenarios and attainment', async () => {
    const { portfolio } = body(await call(forecastRouter(), '/', PM))

    expect(portfolio.revenue).toBe(4_900_000)
    expect(portfolio.transactional).toBe(4_500_000)
    expect(portfolio.project).toBe(400_000)
    // 50,000 USD x 18.5 x 0.8 = 740,000 of weighted pipeline.
    expect(portfolio.pipelineWeighted).toBe(740_000)
    expect(portfolio.close).toBeCloseTo(4_900_000 + (4_500_000 / 18) * 2 + 740_000, 6)
    expect(portfolio.target).toBe(7_500_000)
    expect(portfolio.gap).toBeCloseTo(7_500_000 - portfolio.close, 6)
    expect(portfolio.scenarios.conservative.revenue).toBeLessThan(portfolio.scenarios.expected.revenue)
    expect(portfolio.scenarios.accelerated.revenue).toBeGreaterThan(portfolio.scenarios.expected.revenue)
  })

  it('b) brands with sales or quota, with out of stock with demand and no byBrand map', async () => {
    const result = body(await call(forecastRouter(), '/', PM))

    expect(result).not.toHaveProperty('byBrand')
    // BELDEN falls 860,000 short of its quota, UNV 500,000: the largest gap first.
    expect(result.brands[0]).toMatchObject({ brandKey: 'BELDEN', revenue: 4_000_000, target: 6_000_000, outOfStockWithDemand: 2 })
    expect(Object.keys(result.brands[1]).sort()).toEqual(expect.arrayContaining(['attainment', 'close', 'gap', 'outOfStockWithDemand', 'revenue', 'target']))
  })

  it('c) the projects that enter the close and the opportunity, d) the quality line', async () => {
    const result = body(await call(forecastRouter(), '/', PM))

    expect(result.projects.included.map((row: { projectId: string }) => row.projectId)).toEqual(['P-06'])
    expect(result.projects.opportunity).toEqual([])
    expect(result.quality).toEqual({ affectsClose: false, items: [], link: { label: 'Centro de datos', path: '/data-center' } })
  })
})

describe('MB-002 GET /api/forecast: costs', () => {
  it('shows gross profit with cost access', async () => {
    const result = body(await call(forecastRouter(), '/', PM))

    expect(result.costHidden).toBe(false)
    expect(result.portfolio.grossProfit).toMatchObject({ actual: 870_000 })
  })

  it('hides it as null plus costHidden (never 0) without cost access', async () => {
    for (const user of [PM_NO_COST, ASSISTANT]) {
      const result = body(await call(forecastRouter(), '/', user))

      expect(result.costHidden).toBe(true)
      expect(result.portfolio.grossProfit).toBeNull()
      expect(result.brands.every((brand: { grossProfit: unknown, costHidden: boolean }) => brand.grossProfit === null && brand.costHidden)).toBe(true)
      // The sales stay.
      expect(result.portfolio.revenue).toBeGreaterThan(0)
    }
  })

  it('Todas needs cost access to every brand', async () => {
    expect(body(await call(forecastRouter(), '/', ADMIN, { view: 'all' })).costHidden).toBe(false)
    expect(body(await call(forecastRouter(), '/', { ...ADMIN, costAccess: false }, { view: 'all' })).costHidden).toBe(true)
  })
})

describe('MB-002 GET /api/brands/:brand/forecast', () => {
  it('answers the close, projects, quality and rules of one brand', async () => {
    const res = await call(brandsRouter(), '/:brand/forecast', PM, {}, { brand: 'BELDEN' })
    const result = body(res)

    expect(forecastMock.computeForecast.mock.calls[0]?.[0]).toMatchObject({ brandKeys: ['BELDEN'], period: '2026-11' })
    expect(result).toMatchObject({ ok: true, brandKey: 'BELDEN', period: '2026-11', methodology: 'cierre-v1', costHidden: false })
    expect(result.forecast).toMatchObject({ brandKey: 'BELDEN', revenue: 4_000_000, outOfStockWithDemand: 2 })
    expect(result.forecast.close).toBeCloseTo(4_000_000 + 400_000 + 740_000, 6)
    expect(result.projects.included[0].projectId).toBe('P-06')
    expect(result.rules.stageProbabilities).toEqual({ '05': 0.6, '06': 0.8 })
    expect(result.workingDays).toMatchObject({ elapsed: 18, total: 20, remaining: 2 })
  })

  it('403 outside the scope, 404 for an unknown brand, 400 for a bad period', async () => {
    expect(statusOf(await call(brandsRouter(), '/:brand/forecast', PM, {}, { brand: 'HIKVISION' }))).toBe(403)

    brandsService.loadBrandIdentity.mockResolvedValue({ known: false, label: 'NADA', firstSaleDate: null, lastSaleDate: null })

    expect(statusOf(await call(brandsRouter(), '/:brand/forecast', ADMIN, {}, { brand: 'NADA' }))).toBe(404)

    brandsService.loadBrandIdentity.mockResolvedValue({ known: true, label: 'BELDEN', firstSaleDate: null, lastSaleDate: null })

    expect(statusOf(await call(brandsRouter(), '/:brand/forecast', PM, { period: '2025-01' }, { brand: 'BELDEN' }))).toBe(400)
  })

  it('hides gross profit as null plus costHidden without cost access', async () => {
    const result = body(await call(brandsRouter(), '/:brand/forecast', PM_NO_COST, {}, { brand: 'BELDEN' }))

    expect(result.costHidden).toBe(true)
    expect(result.forecast.grossProfit).toBeNull()
  })
})

describe('MB-002 one number: Mi día, the brand header and the forecast show the same close', () => {
  const belden = () => fakeForecast({ brandKeys: ['BELDEN', 'UNVUNIVIEW'], costScope: { mode: 'all' } }).byBrand.get('BELDEN')!

  it('Mi día brand row: projected close, attainment, gap and daily gap are those of the close', async () => {
    const res = await call(myDayRouter(), '/', PM)
    const row = (body(res).brands as Array<Record<string, any>>).find((item) => item.brandKey === 'BELDEN')! // eslint-disable-line @typescript-eslint/no-explicit-any

    expect(row.projectedRevenue).toBeCloseTo(belden().close!, 6)
    expect(row.projectedAttainment).toBeCloseTo(belden().attainment!, 10)
    expect(row.gap).toBeCloseTo(belden().gap!, 6)
    expect(row.dailyGap).toBeCloseTo(belden().neededDaily!, 6)
    // The actual attainment is still real sales / quota.
    expect(row.attainment).toBeCloseTo(4_000_000 / 6_000_000, 10)
    expect(row.forecast).toMatchObject({ transactional: 3_600_000, project: 400_000, pipelineWeighted: 740_000 })
    expect(row.forecast.scenarios.conservative.revenue).toBeLessThan(row.forecast.scenarios.accelerated.revenue)
  })

  it('Mi día portfolio is the close of the portfolio, not the pace of the total sales', async () => {
    const { portfolio } = body(await call(myDayRouter(), '/', PM))
    const result = fakeForecast({ brandKeys: ['BELDEN', 'UNVUNIVIEW'], costScope: { mode: 'all' } })

    expect(portfolio.projectedRevenue).toBeCloseTo(result.portfolio.close!, 6)
    expect(portfolio.projectedRevenue).not.toBeCloseTo((4_900_000 / 18) * 20, 0)
    expect(portfolio.gap).toBeCloseTo(result.portfolio.gap!, 6)
    // Brands with quota: the sum of their closes.
    expect(portfolio.projectedRevenueWithTarget).toBeCloseTo(
      (result.byBrand.get('BELDEN')!.close!) + (result.byBrand.get('UNVUNIVIEW')!.close!),
      6,
    )
  })

  it('Mi día asks for the close of its brands; in Todas it includes the projects without a brand', async () => {
    await call(myDayRouter(), '/', PM)
    await call(myDayRouter(), '/', ADMIN, { view: 'all' })

    expect(forecastMock.computeForecast.mock.calls[0]?.[0]).toMatchObject({ brandKeys: ['BELDEN', 'UNVUNIVIEW'], includeUnattributed: false, allBrands: false })
    expect(forecastMock.computeForecast.mock.calls[1]?.[0]).toMatchObject({ includeUnattributed: true, allBrands: true })
  })

  it('the brand header shows the same close as Mi día', async () => {
    const result = body(await call(brandsRouter(), '/:brand', PM, {}, { brand: 'BELDEN' }))

    expect(result.brand.projectedRevenue).toBeCloseTo(belden().close!, 6)
    expect(result.brand.projectedAttainment).toBeCloseTo(belden().attainment!, 10)
    expect(result.brand.forecast.pipelineWeighted).toBe(740_000)
  })

  it('the directory rows show the same close', async () => {
    const result = body(await call(brandsRouter(), '/', PM))
    const row = (result.rows as Array<Record<string, any>>).find((item) => item.brandKey === 'BELDEN')! // eslint-disable-line @typescript-eslint/no-explicit-any

    expect(row.projectedRevenue).toBeCloseTo(belden().close!, 6)
  })
})

describe('MB-002 mounting and scripts', () => {
  it('/api/forecast needs a session and is rate limited', async () => {
    const { readFileSync } = await import('node:fs')
    const index = readFileSync('server/index.js', 'utf8').replace(/\r\n/g, '\n')
    const business = readFileSync('server/registerBusinessRoutes.js', 'utf8').replace(/\r\n/g, '\n')
    const mount = business.slice(business.indexOf("'/api/forecast'"))

    expect(index).toContain("'/api/forecast',\n  createApiRateLimit()")
    expect(mount.slice(0, 200)).toContain('requireAuth')
    expect(mount.slice(0, 200)).toContain('createForecastRouter(pool)')
  })

  it('the EXPLAIN script prints a read-only psql script with the new queries', async () => {
    const { execFileSync } = await import('node:child_process')
    const output = execFileSync(
      process.execPath,
      ['server/scripts/explainForecastQueries.js', '--cutoff=2026-11-26', '--portfolio-mine=BELDEN,UNVUNIVIEW', '--portfolio-all'],
      { encoding: 'utf8' },
    )

    expect(output.startsWith('BEGIN READ ONLY;')).toBe(true)
    expect(output.trimEnd().endsWith('ROLLBACK;')).toBe(true)
    expect((output.match(/EXPLAIN \(ANALYZE, BUFFERS\)/g) ?? []).length).toBe(11)
    expect(output).not.toMatch(/\b(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|TRUNCATE)\b/)
    expect(output).toContain("ARRAY['BELDEN', 'UNVUNIVIEW']::TEXT[]")
  })
})
