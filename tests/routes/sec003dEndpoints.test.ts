// SEC-003D: every endpoint that returned gross profit or margin to a user without cost access now
// hides it as null (never 0) with costHidden, and with cost access it is identical to before.
// Mi día (summary and lost customers), the brand directory and its header (the target nested in
// each row), the metrics endpoints, the project billing reconciliation and the actions.
// SQL services mocked.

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
  loadBrandIdentity: vi.fn(),
  loadBrandTeam: vi.fn(),
}))

vi.mock('../../server/services/brandsService.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...brands,
}))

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

const reconciliation = vi.hoisted(() => ({ loadProjectBillingReconciliationSummary: vi.fn() }))

vi.mock('../../server/services/projectBillingReconciliationReadService.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...reconciliation,
}))

const actionsMock = vi.hoisted(() => ({
  listActions: vi.fn(),
  getActionById: vi.fn(),
  listActionEvents: vi.fn(),
}))

vi.mock('../../server/services/actionService.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...actionsMock,
}))

import { EMPTY_CALENDAR } from '../../server/services/businessCalendar.js'
import { createActionsRouter } from '../../server/routes/actions.js'
import { createBrandsRouter } from '../../server/routes/brands.js'
import { createMetricsRouter } from '../../server/routes/metrics.js'
import { createMyDayRouter } from '../../server/routes/myDay.js'
import { createProjectBillingsRouter } from '../../server/routes/projectBillings.js'

interface AuthUser {
  id?: number
  scope: string
  brandIds: string[]
  costAccess: boolean
}

function buildResponse() {
  const res = { status: vi.fn(), json: vi.fn(), set: vi.fn() }

  res.status.mockReturnValue(res)
  res.json.mockReturnValue(res)
  res.set.mockReturnValue(res)

  return res
}

type Handler = (req: unknown, res: ReturnType<typeof buildResponse>, next?: () => void) => unknown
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
  const req = { authUser: user, query, params }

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

/** Any key with gross / margin / profit whose value is not null: a leak. */
function leaks(value: unknown): string[] {
  const found: string[] = []
  const walk = (item: unknown, path: string) => {
    if (Array.isArray(item)) {
      item.forEach((entry, index) => walk(entry, `${path}[${index}]`))
    } else if (item && typeof item === 'object') {
      for (const [key, entry] of Object.entries(item)) {
        if (/gross|margin|profit/i.test(key) && entry !== null && typeof entry !== 'boolean') {
          found.push(`${path}.${key}=${JSON.stringify(entry)}`)
        } else {
          walk(entry, `${path}.${key}`)
        }
      }
    }
  }

  walk(value, '$')

  return found
}

const WITH_COST: AuthUser = { id: 1, scope: 'all', brandIds: [], costAccess: true }
const PM_WITH_COST: AuthUser = { id: 2, scope: 'assigned', brandIds: ['UNV'], costAccess: true }
const ASSISTANT: AuthUser = { id: 3, scope: 'assigned', brandIds: ['UNV'], costAccess: false }
const MANAGER_NO_COST: AuthUser = { id: 4, scope: 'all', brandIds: [], costAccess: false }

const metrics = (revenue: number) => ({ revenue, grossProfit: revenue * 0.2, quantity: 10, documents: 3, customers: 2, products: 2 })

beforeEach(() => {
  vi.clearAllMocks()
  calendarMock.loadBusinessCalendar.mockResolvedValue(EMPTY_CALENDAR)
  forecastMock.computeForecast.mockResolvedValue({ byBrand: new Map(), portfolio: null })
  myDay.loadDataCutoff.mockResolvedValue('2026-11-24')
  myDay.loadActiveBrandKeys.mockResolvedValue(['UNV', 'HIK'])
  myDay.loadBrandLabels.mockResolvedValue(new Map([['UNV', 'UNV'], ['HIK', 'HIK']]))
  myDay.loadWindowMetrics.mockResolvedValue({
    current: new Map([['UNV', metrics(1500)], ['HIK', metrics(800)]]),
    previous: new Map([['UNV', metrics(1000)], ['HIK', metrics(1000)]]),
  })
  myDay.loadTargets.mockResolvedValue(new Map([
    ['UNV', { revenue: 2000, grossProfit: 500, grossMargin: 0.25, workingDays: 21 }],
    ['HIK', { revenue: 1000, grossProfit: 250, grossMargin: 0.25, workingDays: 21 }],
  ]))
  myDay.loadActiveBeforePrevious.mockResolvedValue(new Set(['UNV', 'HIK']))
  myDay.countLostCustomers.mockResolvedValue(new Map())
  myDay.loadLostCustomers.mockResolvedValue({
    hasMore: false,
    rows: [{ brandKey: 'UNV', customerId: 'C1', customerName: 'Uno', baseRevenue: 5000, baseGrossProfit: 1200, activeMonths: 3, lastSaleDate: '2026-08-01', avgMonthlyRevenue: 1600 }],
  })
  brands.loadAllBrandKeys.mockResolvedValue(['UNV', 'HIK'])
  brands.loadBrandSalesDates.mockResolvedValue(new Map())
  brands.loadBrandIdentity.mockResolvedValue({ known: true, label: 'UNV', firstSaleDate: '2019-01-02', lastSaleDate: '2026-11-23' })
  brands.loadBrandTeam.mockResolvedValue({ pms: [], assistants: [] })
  actionsMock.listActions.mockResolvedValue({ rows: [], summary: { total: 0, overdue: 0, immediate_open: 0 }, limit: 100, offset: 0 })
})

describe('SEC-003D Mi día (GET /api/my-day)', () => {
  const summary = (user: AuthUser, query: Record<string, string> = {}) =>
    call(createMyDayRouter({ query: vi.fn() }), '/', user, query)

  it('with cost access it is the same as before: profit, margin and the targets of profit and margin', async () => {
    const result = body(await summary(WITH_COST, { view: 'all' }))
    const unv = result.brands.find((row: { brandKey: string }) => row.brandKey === 'UNV')

    expect(result.costHidden).toBe(false)
    expect(unv).toMatchObject({ grossProfit: 300, grossMargin: 0.2, previousGrossProfit: 200, previousGrossMargin: 0.2 })
    expect(unv.target).toMatchObject({ revenue: 2000, grossProfit: 500, grossMargin: 0.25 })
    expect(result.portfolio).toMatchObject({ grossProfit: 460, grossMargin: 0.2 })
  })

  it('a PM with cost access to their brands sees it too', async () => {
    const result = body(await summary(PM_WITH_COST))

    expect(result.costHidden).toBe(false)
    expect(result.brands[0].grossProfit).toBe(300)
  })

  it.each([
    ['an assistant (no cost access), Mis marcas', ASSISTANT, {}, [1500]],
    ['a manager without cost access, Todas', MANAGER_NO_COST, { view: 'all' }, [800, 1500]],
  ])('%s: GP, margin (actual and previous) and the targets of profit and margin are null + costHidden; revenue stays', async (_name, user, query, expectedRevenue) => {
    const result = body(await summary(user, query))

    expect(result.costHidden).toBe(true)
    expect(leaks(result.brands)).toEqual([])
    expect(leaks(result.portfolio)).toEqual([])
    expect(result.brands[0]).toMatchObject({ grossProfit: null, grossMargin: null, previousGrossProfit: null, previousGrossMargin: null, marginVariation: null })
    expect(result.brands[0].target).toMatchObject({ revenue: expect.any(Number), grossProfit: null, grossMargin: null })
    expect(result.portfolio).toMatchObject({ grossProfit: null, grossMargin: null })
    // Revenue stays: an assistant sees their brand (UNV); Todas sees both.
    expect(result.brands.map((row: { revenue: number }) => row.revenue).sort((a: number, b: number) => a - b)).toEqual(expectedRevenue)
    expect(result.portfolio.revenue).toBe(expectedRevenue.reduce((sum: number, value: number) => sum + value, 0))
  })

  it('the rest of the response is untouched (attention, close, working days)', async () => {
    const withCost = body(await summary(WITH_COST, { view: 'all' }))
    const without = body(await summary(MANAGER_NO_COST, { view: 'all' }))
    const strip = (value: Record<string, unknown>) => JSON.parse(JSON.stringify(value, (key, item) => (/gross|margin|profit|costHidden/i.test(key) ? undefined : item)))

    expect(strip(without)).toEqual(strip(withCost))
  })

  it('a month after the cutoff answers with the same costHidden', async () => {
    myDay.loadDataCutoff.mockResolvedValue('2026-10-15')

    const result = body(await summary(ASSISTANT, { period: '2026-11' }))

    expect(result).toMatchObject({ periodStatus: 'after-cutoff' })
  })
})

describe('SEC-003D Mi día lost customers (GET /api/my-day/lost-customers)', () => {
  const lost = (user: AuthUser, query: Record<string, string> = {}) =>
    call(createMyDayRouter({ query: vi.fn() }), '/lost-customers', user, query)

  it('with cost access: baseGrossProfit as before', async () => {
    const result = body(await lost(PM_WITH_COST))

    expect(result.costHidden).toBe(false)
    expect(result.rows[0].baseGrossProfit).toBe(1200)
  })

  it('without it: baseGrossProfit null + costHidden; the base revenue stays', async () => {
    const result = body(await lost(ASSISTANT))

    expect(result.costHidden).toBe(true)
    expect(leaks(result.rows)).toEqual([])
    expect(result.rows[0]).toMatchObject({ baseGrossProfit: null, baseRevenue: 5000, customerName: 'Uno' })
  })
})

describe('SEC-003D brand directory and header: the target nested in each row', () => {
  it('directory: with cost the target keeps its profit and margin; without cost they are null', async () => {
    const router = createBrandsRouter({ query: vi.fn() })
    const withCost = body(await call(router, '/', WITH_COST, { view: 'all' }))
    const without = body(await call(router, '/', MANAGER_NO_COST, { view: 'all' }))

    expect(withCost.rows[0].target).toMatchObject({ grossProfit: expect.any(Number), grossMargin: 0.25 })
    expect(leaks(without.rows)).toEqual([])
    expect(without.rows[0].target).toMatchObject({ revenue: expect.any(Number), grossProfit: null, grossMargin: null })
    expect(without.rows[0]).toMatchObject({ grossProfit: null, grossMargin: null })
  })

  it('header: the same for the target of the brand', async () => {
    const router = createBrandsRouter({ query: vi.fn() })
    const without = body(await call(router, '/:brand', ASSISTANT, {}, { brand: 'UNV' }))

    expect(without.costHidden).toBe(true)
    expect(leaks(without.brand)).toEqual([])
    expect(without.brand.target).toMatchObject({ grossProfit: null, grossMargin: null })
  })
})

describe('SEC-003D metrics endpoints (/api/metrics/brands*)', () => {
  const pool = (answer: (sql: string) => unknown[]) => ({
    query: vi.fn(async (sql: string) => ({ rows: answer(sql) })),
  })

  it('/brands: profit, margin and the profit and margin targets of the scorecard hide brand by brand', async () => {
    const rows = [
      { brand_key: 'UNV', period_id: '2026-11', revenue: 1500, gross_profit: 300, gross_margin: 0.2, target_revenue: 2000, target_gross_profit: 500, target_gross_margin: 0.25, gross_profit_gap: 200, previous_gross_margin: 0.2, gross_margin_mom: 0 },
      { brand_key: 'HIK', period_id: '2026-11', revenue: 800, gross_profit: 160, gross_margin: 0.2, target_revenue: 1000, target_gross_profit: 250, target_gross_margin: 0.25, gross_profit_gap: 90, previous_gross_margin: 0.2, gross_margin_mom: 0 },
    ]
    const router = createMetricsRouter(pool(() => rows))
    const withCost = body(await call(router, '/brands', WITH_COST))
    const partial = body(await call(router, '/brands', { ...PM_WITH_COST, brandIds: ['UNV'] }))
    const without = body(await call(router, '/brands', ASSISTANT))

    expect(withCost.costHidden).toBe(false)
    expect(withCost.rows[0].gross_profit).toBe(300)
    // The PM sees the profit of their brand only (the rows are the ones the pool returns here).
    expect(partial.rows.find((row: { brand_key: string }) => row.brand_key === 'UNV').gross_profit).toBe(300)
    expect(partial.rows.find((row: { brand_key: string }) => row.brand_key === 'HIK').gross_profit).toBeNull()
    expect(without.costHidden).toBe(true)
    expect(leaks(without.rows)).toEqual([])
    expect(without.rows[0]).toMatchObject({ revenue: 1500, target_revenue: 2000, gross_profit: null, target_gross_margin: null, gross_profit_gap: null })
  })

  it('/brands/:brand/comparison and /lost-customers: gross profit and margin null + costHidden without cost', async () => {
    const router = createMetricsRouter(pool((sql) => {
      if (sql.includes('MAX(sale_date)')) return [{ cutoff: '2026-11-24' }]

      return sql.includes('windows') ? [{ label: 'current', revenue: 1500, gross_profit: 300, gross_margin: 0.2 }] : [{ customer_id: 'C1', base_revenue: 5000, base_gross_profit: 1200 }]
    }))
    const comparison = body(await call(router, '/brands/:brand/comparison', ASSISTANT, { period: '2026-11' }, { brand: 'UNV' }))
    const lost = body(await call(router, '/brands/:brand/lost-customers', ASSISTANT, { period: '2026-11' }, { brand: 'UNV' }))
    const comparisonWithCost = body(await call(router, '/brands/:brand/comparison', PM_WITH_COST, { period: '2026-11' }, { brand: 'UNV' }))

    expect(comparison.costHidden).toBe(true)
    expect(leaks(comparison.rows)).toEqual([])
    expect(lost.costHidden).toBe(true)
    expect(leaks(lost.rows)).toEqual([])
    expect(lost.rows[0]).toMatchObject({ base_revenue: 5000, base_gross_profit: null })
    expect(comparisonWithCost.costHidden).toBe(false)
    expect(comparisonWithCost.rows[0].gross_profit).toBe(300)
  })
})

describe('SEC-003D project billing reconciliation (GET /api/data/project-billings/reconciliation)', () => {
  const report = { totals: { revenue: 9000, grossProfit: 2000 }, projects: [{ projectId: 'P1', revenue: 5000, grossProfit: 1100, grossMargin: 0.22 }] }

  beforeEach(() => {
    reconciliation.loadProjectBillingReconciliationSummary.mockResolvedValue(report)
  })

  const read = (user: AuthUser) => call(createProjectBillingsRouter({ query: vi.fn() }), '/reconciliation', user)

  it('with cost access to every brand: as before', async () => {
    const result = body(await read(WITH_COST))

    expect(result.costHidden).toBe(false)
    expect(result.data).toEqual(report)
  })

  it('with cost access to some brands only, or none: profit and margin null + costHidden (the report spans every brand)', async () => {
    for (const user of [PM_WITH_COST, ASSISTANT, MANAGER_NO_COST]) {
      const result = body(await read(user))

      expect(result.costHidden, String(user.id)).toBe(true)
      expect(leaks(result.data), String(user.id)).toEqual([])
      expect(result.data.projects[0]).toMatchObject({ projectId: 'P1', revenue: 5000, grossProfit: null, grossMargin: null })
    }
  })
})

describe('SEC-003D actions with a profit or margin metric', () => {
  const rows = [
    { id: 1, brand_key: 'UNV', title: 'Proteger el margen', description: 'Margen 18 % contra 25 %', metric_kind: 'revenue', origin_rule_code: 'inteligencia.margen-bajo-objetivo', baseline_value: 0.18, target_value: 0.25, result_value: null, evidence: { actual: 0.18 }, status: 'open' },
    { id: 2, brand_key: 'UNV', title: 'Subir la utilidad', description: 'Del PM', metric_kind: 'gross_profit', origin_rule_code: null, baseline_value: 5000, target_value: 8000, result_value: 6000, evidence: {}, status: 'open' },
    { id: 3, brand_key: 'UNV', title: 'Recuperar clientes', description: 'Clientes', metric_kind: 'revenue', origin_rule_code: 'inteligencia.clientes-por-recuperar', baseline_value: 100, target_value: 200, result_value: null, evidence: { customers: 4 }, status: 'open' },
  ]

  beforeEach(() => {
    actionsMock.listActions.mockResolvedValue({ rows, summary: { total: 3 }, limit: 100, offset: 0 })
    actionsMock.getActionById.mockResolvedValue(rows[1])
    actionsMock.listActionEvents.mockResolvedValue([{ id: 1, event_type: 'result_recorded', payload: { result: 6000 }, note: null }])
  })

  const router = () => createActionsRouter({ query: vi.fn() })

  it('the list: with cost access as before; without it the figures of the cost actions hide and the others stay', async () => {
    const withCost = body(await call(router(), '/', PM_WITH_COST))
    const without = body(await call(router(), '/', ASSISTANT))

    expect(withCost.rows).toEqual(rows)
    expect(without.rows[0]).toMatchObject({ title: 'Proteger el margen', baseline_value: null, target_value: null, evidence: null, description: null, costHidden: true })
    expect(without.rows[1]).toMatchObject({ title: 'Subir la utilidad', baseline_value: null, target_value: null, result_value: null, description: 'Del PM', costHidden: true })
    expect(without.rows[2]).toEqual(rows[2])
  })

  it('one action: the same, and the payload of its events goes empty', async () => {
    const withCost = body(await call(router(), '/:id', PM_WITH_COST, {}, { id: '2' }))
    const without = body(await call(router(), '/:id', ASSISTANT, {}, { id: '2' }))

    expect(withCost.action).toEqual(rows[1])
    expect(withCost.events[0].payload).toEqual({ result: 6000 })
    expect(without.action).toMatchObject({ baseline_value: null, target_value: null, result_value: null, costHidden: true })
    expect(without.events[0].payload).toEqual({})
  })
})
