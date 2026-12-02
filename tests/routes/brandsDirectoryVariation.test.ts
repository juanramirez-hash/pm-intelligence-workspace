// EX-001: the Marcas directory replaces "Marcas con mayor crecimiento / caída" and
// "Marcas en atención" of the retired Panorama ejecutivo: four variation sorts
// (largest growth / largest drop, in % and in $), ONE attention filter
// (attention=true: lost, inactive or a drop of 15 % or worse) and the reason of
// the attention on every row. SQL services mocked.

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

import { EMPTY_CALENDAR } from '../../server/services/businessCalendar.js'
import {
  createBrandsRouter,
  variationComparator,
} from '../../server/routes/brands.js'
import { MY_DAY_RULES } from '../../server/services/myDayRules.js'

interface AuthUser {
  scope: string
  brandIds: string[]
  costAccess?: boolean
}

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
  const user: AuthUser = { scope: 'all', brandIds: [], costAccess: true }
  const req = { authUser: user, query: { view: 'all', ...query }, params: {} }

  for (const layer of router.stack.filter((item) => !item.route)) {
    layer.handle(req, res, () => {})
  }

  await router.stack.find((layer) => layer.route?.path === '/')!.route!.stack[0]!.handle(req, res)

  return res
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const body = (res: ReturnType<typeof buildResponse>) => res.json.mock.calls[0]?.[0] as Record<string, any>
const statusOf = (res: ReturnType<typeof buildResponse>) => res.status.mock.calls[0]?.[0] as number | undefined
const keys = (res: ReturnType<typeof buildResponse>) => body(res).rows.map((row: { brandKey: string }) => row.brandKey)

const metrics = (revenue: number) => ({
  revenue, grossProfit: revenue * 0.2, quantity: 10, documents: 3, customers: 2, products: 2,
})

// brand: [current, previous]
//   GROW    +50 %   (+500)
//   BIG     -40 %   (-4000)   attention: a drop of 15 % or worse
//   MID     -20 %   (-200)    attention
//   SMALL   -10 %   (-50)     a decline, but not a 15 % drop: no attention
//   LOST    0 vs 500          attention: lost
//   NEW     500 vs 0          no comparison (null %), +500
const SALES: Record<string, [number, number]> = {
  GROW: [1500, 1000],
  BIG: [6000, 10000],
  MID: [800, 1000],
  SMALL: [450, 500],
  LOST: [0, 500],
  NEW: [500, 0],
}

beforeEach(() => {
  vi.clearAllMocks()
  calendarMock.loadBusinessCalendar.mockResolvedValue(EMPTY_CALENDAR)
  forecastMock.computeForecast.mockResolvedValue({ byBrand: new Map(), portfolio: null })
  myDay.loadDataCutoff.mockResolvedValue('2026-11-24')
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

describe('EX-001 variation sorts of the directory', () => {
  it('the default is by sales, as before', async () => {
    expect(keys(await directory())).toEqual(['BIG', 'GROW', 'MID', 'NEW', 'SMALL', 'LOST'])
  })

  it('Mayor crecimiento (%): from the largest growth down; no comparison goes last', async () => {
    expect(keys(await directory({ sort: 'variation' }))).toEqual(['GROW', 'SMALL', 'MID', 'BIG', 'LOST', 'NEW'])
  })

  it('Mayor caída (%): from the largest drop up; no comparison still goes last', async () => {
    const result = keys(await directory({ sort: 'variation', dir: 'asc' }))

    expect(result).toEqual(['LOST', 'BIG', 'MID', 'SMALL', 'GROW', 'NEW'])
    expect(result.at(-1)).toBe('NEW')
  })

  it('Mayor crecimiento ($): by the amount of the variation, from the largest growth down', async () => {
    expect(keys(await directory({ sort: 'variationAmount' }))).toEqual(['GROW', 'NEW', 'SMALL', 'MID', 'LOST', 'BIG'])
  })

  it('Mayor caída ($): from the largest drop in money up (a different order than in %)', async () => {
    expect(keys(await directory({ sort: 'variationAmount', dir: 'asc' }))).toEqual(['BIG', 'LOST', 'MID', 'SMALL', 'GROW', 'NEW'])
  })

  it('the sort by name does not depend on the direction', async () => {
    expect(keys(await directory({ sort: 'name' }))).toEqual(['BIG', 'GROW', 'LOST', 'MID', 'NEW', 'SMALL'])
  })

  it('validates the sort and the direction', async () => {
    expect(statusOf(await directory({ sort: 'raro' }))).toBe(400)
    expect(statusOf(await directory({ dir: 'sideways' }))).toBe(400)
    expect(statusOf(await directory({ sort: 'variationAmount', dir: 'asc' }))).toBeUndefined()
  })

  it('the comparator is stable: ties break by the name of the brand', () => {
    const rows = [
      { brandLabel: 'B', revenueVariation: 10, revenueVariationPercentage: 0.1 },
      { brandLabel: 'A', revenueVariation: 10, revenueVariationPercentage: 0.1 },
      { brandLabel: 'C', revenueVariation: null, revenueVariationPercentage: null },
    ]

    expect(rows.sort(variationComparator('variationAmount', 'desc')).map((row) => row.brandLabel)).toEqual(['A', 'B', 'C'])
    expect(rows.sort(variationComparator('variation', 'asc')).map((row) => row.brandLabel)).toEqual(['A', 'B', 'C'])
  })
})

describe('EX-001 ONE attention filter with the reason', () => {
  it('attention=true: lost, inactive and a drop of 15 % or worse; nothing else', async () => {
    const result = await directory({ attention: 'true', sort: 'variation', dir: 'asc' })

    expect(keys(result)).toEqual(['LOST', 'BIG', 'MID'])
    expect(body(result).total).toBe(3)
    // The summary counts every brand, not the filtered page.
    expect(body(result).summary).toMatchObject({ brands: 6, requiringAttention: 3 })
  })

  it('uses the single threshold of the rules (-15 %), the same as Mi día', () => {
    expect(MY_DAY_RULES.attentionDeclineThreshold).toBe(-0.15)
  })

  it('there is no separate "En caída" filter: the attention filter is the only one', async () => {
    const source = (await import('node:fs')).readFileSync('server/routes/brands.js', 'utf8')

    expect(source).not.toMatch(/req\.query\.decline|req\.query\.falling|req\.query\.enCaida/)
    expect(source).toContain("oneOf(req.query.attention, ['true', 'false'], 'attention')")
  })

  it('every row that requires attention carries the reason of the rule; the others carry none', async () => {
    const rows = body(await directory()).rows as Array<{ brandKey: string, requiresAttention: boolean, attentionReason: string | null }>

    for (const row of rows) {
      if (row.requiresAttention) {
        expect(row.attentionReason, row.brandKey).toEqual(expect.any(String))
        expect(row.attentionReason!.length).toBeGreaterThan(10)
      } else {
        expect(row.attentionReason, row.brandKey).toBeNull()
      }
    }

    expect(rows.find((row) => row.brandKey === 'MID')?.attentionReason).toBe('Marca con caída relevante de venta frente al periodo anterior.')
    expect(rows.find((row) => row.brandKey === 'LOST')?.attentionReason).toBe('Marca con venta en el periodo anterior y sin actividad en el periodo actual.')
  })

  it('attention=false is the complement', async () => {
    expect(keys(await directory({ attention: 'false', sort: 'name' }))).toEqual(['GROW', 'NEW', 'SMALL'])
  })
})
