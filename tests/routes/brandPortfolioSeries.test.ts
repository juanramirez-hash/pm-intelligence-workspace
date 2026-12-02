// EX-001: monthly trend of a portfolio (/api/brand-portfolio/series): scope
// mine/all/403, hidden costs, the quota of the months, and parity with the series
// of the brand page when the portfolio is one brand. SQL services mocked; the
// SQL itself is checked in tests/services/portfolioSeries.test.ts.

import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

const brands = vi.hoisted(() => ({
  loadBrandIdentity: vi.fn(),
  loadMonthlySeriesRows: vi.fn(),
  loadTargetsRange: vi.fn(),
  loadPortfolioMonthlySeriesRows: vi.fn(),
  loadPortfolioTargetsRange: vi.fn(),
}))

vi.mock('../../server/services/brandsService.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...brands,
}))

const myDay = vi.hoisted(() => ({
  loadDataCutoff: vi.fn(),
  loadWindowMetrics: vi.fn(),
}))

vi.mock('../../server/services/myDayService.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...myDay,
}))

const calendarMock = vi.hoisted(() => ({ loadBusinessCalendar: vi.fn() }))

vi.mock('../../server/services/businessCalendar.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...calendarMock,
}))

import { EMPTY_CALENDAR } from '../../server/services/businessCalendar.js'
import { createBrandPortfolioRouter } from '../../server/routes/brandPortfolio.js'
import { createBrandsRouter } from '../../server/routes/brands.js'
import { seriesDifferences } from '../../server/scripts/simulateMyDayViews.js'
import { memoryTargetsPool, type MemoryTarget } from '../helpers/memoryBrandTargets'

interface AuthUser {
  scope: string
  brandIds: string[]
  costAccess?: boolean
}

interface TestRequest {
  authUser: AuthUser
  query: Record<string, string>
  params?: Record<string, string>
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

async function call(
  router: unknown,
  path: string,
  user: AuthUser,
  query: Record<string, string> = {},
  params: Record<string, string> = {},
) {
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

const series = (user: AuthUser, query: Record<string, string> = {}) =>
  call(createBrandPortfolioRouter({ query: vi.fn() }), '/series', user, query)

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const body = (res: ReturnType<typeof buildResponse>) => res.json.mock.calls[0]?.[0] as Record<string, any>
const statusOf = (res: ReturnType<typeof buildResponse>) => res.status.mock.calls[0]?.[0] as number | undefined

const PM: AuthUser = { scope: 'assigned', brandIds: ['BELDEN', 'UNV (UNIVIEW)'], costAccess: true }
const PM_NO_COST: AuthUser = { scope: 'assigned', brandIds: ['BELDEN', 'UNV (UNIVIEW)'], costAccess: false }
const ASSISTANT: AuthUser = { scope: 'assigned', brandIds: ['BELDEN', 'UNV (UNIVIEW)', 'ZKTECO'], costAccess: false }
const ADMIN: AuthUser = { scope: 'all', brandIds: [], costAccess: true }
const ADMIN_NO_COST: AuthUser = { scope: 'all', brandIds: [], costAccess: false }
const NO_BRANDS: AuthUser = { scope: 'assigned', brandIds: [], costAccess: true }

// Months 2025-01 .. 2026-11 with sales except 2025-04 (a month without sales).
function monthlyRows(withNonAdditive: boolean) {
  const rows = []

  for (let index = 0; index < 23; index += 1) {
    const periodId = `${2025 + Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`

    if (periodId === '2025-04') {
      continue
    }

    const revenue = 100000 + index * 1500

    rows.push({
      periodId,
      revenue,
      grossProfit: revenue * 0.2,
      grossMargin: 0.2,
      quantity: 50 + index,
      customers: withNonAdditive ? 30 + index : null,
      products: withNonAdditive ? 80 + index : null,
      documents: withNonAdditive ? 200 + index : null,
    })
  }

  return rows
}

const TARGETS = [
  { periodId: '2026-09', revenue: 120000, grossProfit: 24000, grossMargin: null },
  { periodId: '2026-10', revenue: 125000, grossProfit: 25000, grossMargin: null },
  { periodId: '2026-11', revenue: 130000, grossProfit: 26000, grossMargin: null },
]

beforeEach(() => {
  vi.clearAllMocks()
  calendarMock.loadBusinessCalendar.mockResolvedValue(EMPTY_CALENDAR)
  myDay.loadDataCutoff.mockResolvedValue('2026-11-24')
  brands.loadPortfolioMonthlySeriesRows.mockResolvedValue(monthlyRows(false))
  brands.loadPortfolioTargetsRange.mockResolvedValue(TARGETS)
  brands.loadMonthlySeriesRows.mockResolvedValue(monthlyRows(true))
  brands.loadTargetsRange.mockResolvedValue(TARGETS)
  brands.loadBrandIdentity.mockResolvedValue({
    known: true, label: 'UNV (UNIVIEW)', firstSaleDate: '2019-01-02', lastSaleDate: '2026-11-23',
  })
})

describe('EX-001 series scope', () => {
  it('Mis marcas reads the effective brands of the user, 24 months ending at the period', async () => {
    const res = await series(PM)

    expect(statusOf(res)).toBeUndefined()
    expect(brands.loadPortfolioMonthlySeriesRows.mock.calls[0]?.slice(1)).toEqual([['BELDEN', 'UNVUNIVIEW'], '2024-12', '2026-11'])
    expect(brands.loadPortfolioTargetsRange.mock.calls[0]?.slice(1)).toEqual([['BELDEN', 'UNVUNIVIEW'], '2024-12', '2026-11'])
    expect(body(res)).toMatchObject({ ok: true, view: 'mine', brandSource: 'assigned', brandCount: 2, period: '2026-11' })
    expect(body(res).series).toHaveLength(24)
  })

  it('an assistant sees the brands of their PM (effective brands)', async () => {
    await series(ASSISTANT)

    expect(brands.loadPortfolioMonthlySeriesRows.mock.calls[0]?.[1]).toEqual(['BELDEN', 'UNVUNIVIEW', 'ZKTECO'])
  })

  it('Todas (scope all) has no brand filter: brands without a PM included', async () => {
    const res = await series(ADMIN, { view: 'all' })

    expect(brands.loadPortfolioMonthlySeriesRows.mock.calls[0]?.[1]).toBeNull()
    expect(brands.loadPortfolioTargetsRange.mock.calls[0]?.[1]).toBeNull()
    expect(body(res)).toMatchObject({ view: 'all', brandSource: 'all-brands', brandCount: null })
  })

  it('an admin without assigned brands sees everything in Mis marcas, like the directory', async () => {
    const res = await series(ADMIN)

    expect(brands.loadPortfolioMonthlySeriesRows.mock.calls[0]?.[1]).toBeNull()
    expect(body(res).brandSource).toBe('all-brands')
  })

  it.each([PM, ASSISTANT])('view=all is a 403 for a user without scope all', async (user) => {
    const res = await series(user, { view: 'all' })

    expect(statusOf(res)).toBe(403)
    expect(brands.loadPortfolioMonthlySeriesRows).not.toHaveBeenCalled()
  })

  it('a user without assigned brands is stopped by the brand scope, with no query', async () => {
    const res = await series(NO_BRANDS)

    expect(statusOf(res)).toBe(403)
    expect(body(res).ok).toBe(false)
    expect(brands.loadPortfolioMonthlySeriesRows).not.toHaveBeenCalled()
  })

  it('answers with the reason when there are no sales at all', async () => {
    myDay.loadDataCutoff.mockResolvedValue(null)

    expect(body(await series(PM))).toMatchObject({ reason: 'no-sales-data', series: null, period: null })
    expect(brands.loadPortfolioMonthlySeriesRows).not.toHaveBeenCalled()
  })

  it('validates the view and the period (last 12 months); the series ends at the period', async () => {
    expect(statusOf(await series(PM, { view: 'otra' }))).toBe(400)
    expect(statusOf(await series(PM, { period: '2025-01' }))).toBe(400)
    expect(body(await series(PM, { period: '2026-09' })).period).toBe('2026-09')
    expect(brands.loadPortfolioMonthlySeriesRows.mock.calls.at(-1)?.slice(2)).toEqual(['2024-10', '2026-09'])
  })
})

describe('EX-001 series content', () => {
  it('a month without sales is "—" (hasSales false, null), never 0; the cutoff month is partial', async () => {
    const months = body(await series(PM)).series as Array<Record<string, unknown>>
    const missing = months.find((month) => month.periodId === '2025-04')
    const last = months.at(-1)

    expect(missing).toMatchObject({ hasSales: false, revenue: null, attainment: null })
    expect(last).toMatchObject({ periodId: '2026-11', partial: true })
    expect(months.filter((month) => month.partial)).toHaveLength(1)
  })

  it('carries the quota of each month and the attainment', async () => {
    const last = (body(await series(PM)).series as Array<Record<string, unknown>>).at(-1)

    expect(last).toMatchObject({ target: { revenue: 130000 } })
    expect(last?.attainment).toBeCloseTo((100000 + 22 * 1500) / 130000, 10)
  })

  it('customers, products and documents are null: they cannot be added across brands', async () => {
    for (const month of body(await series(PM)).series as Array<Record<string, unknown>>) {
      expect(month.customers).toBeNull()
      expect(month.products).toBeNull()
      expect(month.documents).toBeNull()
    }
  })
})

describe('EX-001 series hidden costs', () => {
  it('shows gross profit and margin with cost access to every included brand', async () => {
    const result = body(await series(PM))

    expect(result.costHidden).toBe(false)
    expect(result.series.at(-1).grossProfit).toBeCloseTo((100000 + 22 * 1500) * 0.2, 6)
    expect(result.series.at(-1).target.grossProfit).toBe(26000)
  })

  it('hides them as null plus costHidden (never 0) without cost access; revenue stays', async () => {
    for (const user of [PM_NO_COST, ASSISTANT]) {
      const result = body(await series(user))
      const last = result.series.at(-1)

      expect(result.costHidden).toBe(true)
      expect(last.grossProfit).toBeNull()
      expect(last.grossMargin).toBeNull()
      expect(last.target.grossProfit).toBeNull()
      expect(last.revenue).toBeGreaterThan(0)
      expect(JSON.stringify(result.series)).not.toMatch(/"grossProfit":[1-9]/)
    }
  })

  it('Todas needs cost access to all the brands', async () => {
    expect(body(await series(ADMIN, { view: 'all' })).costHidden).toBe(false)
    expect(body(await series(ADMIN_NO_COST, { view: 'all' })).costHidden).toBe(true)
  })
})

describe('EX-001 parity with the series of the brand page', () => {
  const fichaSeries = async (user: AuthUser) => {
    const res = await call(
      createBrandsRouter({ query: vi.fn() }),
      '/:brand/sales',
      user,
      { sections: 'series' },
      { brand: 'UNVUNIVIEW' },
    )

    expect(statusOf(res)).toBeUndefined()

    return body(res).series as Array<Record<string, unknown>>
  }

  // The brand page also shows customers, products and documents of the month; the portfolio
  // cannot add them, so they are the only fields that may differ. seriesDifferences is the
  // comparison of the production script: ratios within 1e-9, amounts to the cent.

  it('a portfolio of one brand gives the same 24 months, revenue, quota and attainment as the brand page', async () => {
    const user: AuthUser = { scope: 'assigned', brandIds: ['UNV (UNIVIEW)'], costAccess: true }
    const brandMonths = await fichaSeries(user)
    const portfolioMonths = body(await series(user)).series as Array<Record<string, unknown>>

    expect(portfolioMonths).toHaveLength(24)
    expect(seriesDifferences(brandMonths, portfolioMonths)).toEqual([])
    // Same keys and the same range went to the brand SQL and to the portfolio SQL.
    expect(brands.loadMonthlySeriesRows.mock.calls[0]?.slice(1)).toEqual(['UNVUNIVIEW', '2024-12', '2026-11'])
    expect(brands.loadPortfolioMonthlySeriesRows.mock.calls[0]?.slice(1)).toEqual([['UNVUNIVIEW'], '2024-12', '2026-11'])
  })

  it('the same holds with the cost hidden', async () => {
    const user: AuthUser = { scope: 'assigned', brandIds: ['UNV (UNIVIEW)'], costAccess: false }
    const brandMonths = await fichaSeries(user)
    const portfolioMonths = body(await series(user)).series as Array<Record<string, unknown>>

    expect(seriesDifferences(brandMonths, portfolioMonths)).toEqual([])
  })
})

// EX-001-HOTFIX1: the targets are REAL rows of an in-memory brand_targets, read by the REAL
// loaders of both routes (the brand page and the portfolio), not mocked on each side. The
// earlier tests mocked grossMargin null for both and did not see the difference.
describe('EX-001-HOTFIX1 margin target and gross profit target through the routes', () => {
  const TARGETS: MemoryTarget[] = [
    { brand: 'BELDEN', period: '2026-08', revenue: 1000, grossProfit: 200, margin: 0.2 },
    { brand: 'BELDEN', period: '2026-09', revenue: 1200, grossProfit: 300, margin: 0.2 },
    { brand: 'BELDEN', period: '2026-10', revenue: 1000, grossProfit: null, margin: null },
    { brand: 'UNVUNIVIEW', period: '2026-08', revenue: 3000, grossProfit: 1200, margin: 0.4 },
    { brand: 'UNVUNIVIEW', period: '2026-09', revenue: 2000, grossProfit: null, margin: 0.3 },
    { brand: 'UNVUNIVIEW', period: '2026-10', revenue: 1500, grossProfit: 600, margin: 0.4 },
  ]

  beforeEach(async () => {
    const actual = await vi.importActual<typeof import('../../server/services/brandsService.js')>('../../server/services/brandsService.js')
    const pool = memoryTargetsPool(TARGETS)

    brands.loadTargetsRange.mockImplementation((_pool: unknown, ...args: unknown[]) =>
      (actual.loadTargetsRange as (...all: unknown[]) => unknown)(pool, ...args))
    brands.loadPortfolioTargetsRange.mockImplementation((_pool: unknown, ...args: unknown[]) =>
      (actual.loadPortfolioTargetsRange as (...all: unknown[]) => unknown)(pool, ...args))
  })

  const targetOf = (months: Array<Record<string, unknown>>, periodId: string) =>
    months.find((month) => month.periodId === periodId)?.target as Record<string, number | null>

  const ficha = async (user: AuthUser, brand: string) => {
    const res = await call(createBrandsRouter({ query: vi.fn() }), '/:brand/sales', user, { sections: 'series' }, { brand })

    return body(res).series as Array<Record<string, unknown>>
  }

  it('one brand: the portfolio is the brand page, in every field of the target (margin and gross profit included)', async () => {
    const user: AuthUser = { scope: 'assigned', brandIds: ['BELDEN'], costAccess: true }
    const brandMonths = await ficha(user, 'BELDEN')
    const portfolioMonths = body(await series(user)).series as Array<Record<string, unknown>>

    expect(seriesDifferences(brandMonths, portfolioMonths)).toEqual([])
    expect(targetOf(portfolioMonths, '2026-08')).toMatchObject({ revenue: 1000, grossProfit: 200, grossMargin: 0.2 })
    expect(targetOf(brandMonths, '2026-08')).toMatchObject({ revenue: 1000, grossProfit: 200, grossMargin: 0.2 })
    expect(targetOf(portfolioMonths, '2026-10')).toMatchObject({ revenue: 1000, grossProfit: null, grossMargin: null })
  })

  it('several brands: the margin is weighted by the revenue target; incomplete coverage is null', async () => {
    const months = body(await series(PM)).series as Array<Record<string, unknown>>

    expect(targetOf(months, '2026-08')).toMatchObject({ revenue: 4000, grossProfit: 1400 })
    expect(targetOf(months, '2026-08').grossMargin).toBeCloseTo(0.35, 12)
    // 09: UNV has no gross profit target: gross profit null; the margin is still weighted.
    expect(targetOf(months, '2026-09')).toMatchObject({ revenue: 3200, grossProfit: null })
    expect(targetOf(months, '2026-09').grossMargin).toBeCloseTo(0.2625, 12)
    // 10: BELDEN has neither: both null.
    expect(targetOf(months, '2026-10')).toMatchObject({ revenue: 2500, grossProfit: null, grossMargin: null })
  })

  it('Todas uses the same rule over every target', async () => {
    const months = body(await series(ADMIN, { view: 'all' })).series as Array<Record<string, unknown>>

    expect(targetOf(months, '2026-08').grossMargin).toBeCloseTo(0.35, 12)
    expect(targetOf(months, '2026-10')).toMatchObject({ grossProfit: null, grossMargin: null })
  })

  it('without cost access both go null on both sides (and match)', async () => {
    const user: AuthUser = { scope: 'assigned', brandIds: ['BELDEN'], costAccess: false }
    const brandMonths = await ficha(user, 'BELDEN')
    const portfolioMonths = body(await series(user)).series as Array<Record<string, unknown>>

    expect(seriesDifferences(brandMonths, portfolioMonths)).toEqual([])
    expect(targetOf(portfolioMonths, '2026-08')).toEqual({ revenue: 1000, grossProfit: null, grossMargin: null })
  })
})
