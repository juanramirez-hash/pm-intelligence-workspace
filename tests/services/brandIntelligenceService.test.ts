// MB-003: the SQL of the brand "Inteligencia" (builders) and its assembly, with
// the reads mocked. The SQL text is the one the endpoint sends and the EXPLAIN
// script measures.

import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  computeForecast: vi.fn(),
  loadMonthlySeriesRows: vi.fn(),
  loadTargets: vi.fn(),
  loadWindowMetrics: vi.fn(),
  loadLatestImports: vi.fn(),
}))

vi.mock('../../server/services/forecastService.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  computeForecast: mocks.computeForecast,
}))

vi.mock('../../server/services/brandsService.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  loadMonthlySeriesRows: mocks.loadMonthlySeriesRows,
}))

vi.mock('../../server/services/myDayService.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  loadTargets: mocks.loadTargets,
  loadWindowMetrics: mocks.loadWindowMetrics,
}))

vi.mock('../../server/services/myDayAvailabilityService.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  loadLatestImports: mocks.loadLatestImports,
}))

import {
  EMPTY_CALENDAR,
  createBusinessCalendar,
} from '../../server/services/businessCalendar.js'

import {
  activeDistinctQuery,
  computeBrandIntelligence,
  customerRecoveryQuery,
  fallingCustomersListQuery,
  fallingCustomersTotalsQuery,
  itemRevenueQuery,
  lostCustomersListQuery,
  lostCustomersTotalsQuery,
  openRuleActionsQuery,
  opportunitySignal,
  productRecoveryQuery,
} from '../../server/services/brandIntelligenceService.js'

import {
  lostProductsListQuery,
  lostProductsQuery,
  lostProductsTotalsQuery,
} from '../../server/services/brandsService.js'

import {
  recoveryWindows,
} from '../../server/services/brandIntelligenceRules.js'

import {
  resolvePeriodWindow,
} from '../../server/services/myDayRules.js'

const flat = (sql: string) => sql.replace(/\s+/g, ' ').trim()
const WINDOW = { baseFrom: '2026-08', baseTo: '2026-08', inactiveFrom: '2026-09', inactiveTo: '2026-10' }
const COMPARISON = { currentFrom: '2026-11-01', currentTo: '2026-11-26', previousFrom: '2026-10-01', previousTo: '2026-10-27' }

describe('MB-003 SQL: the manufacturer of the brand and the generic accounts are excluded everywhere', () => {
  it('"por recuperar" customers (shared with Mi día and Clientes) skip brand_manufacturer_customers', () => {
    const { sql } = lostCustomersTotalsQuery('BELDEN', WINDOW, 1000)

    expect(flat(sql)).toContain('FROM brand_manufacturer_customers x WHERE (x.brand_key = m.brand_key OR x.brand_key IS NULL) AND x.customer_id = m.customer_id')
  })

  it('"por recuperar" products (shared with Productos) skip the sales to the manufacturer', () => {
    const { sql } = lostProductsQuery('BELDEN', WINDOW, 50, 0)

    expect(flat(sql)).toContain('FROM brand_manufacturer_customers x WHERE (x.brand_key = $1 OR x.brand_key IS NULL) AND x.customer_id = f.customer_id')
  })

  it('active customers, falling customers and recoveries skip it too', () => {
    const queries = [
      activeDistinctQuery('BELDEN', { current: { from: '2026-08', to: '2026-10' }, previous: { from: '2026-05', to: '2026-07' } }),
      fallingCustomersTotalsQuery('BELDEN', COMPARISON, 1000),
      fallingCustomersListQuery('BELDEN', COMPARISON, 1000, 5),
      customerRecoveryQuery('BELDEN', recoveryWindows('2026-10')),
      productRecoveryQuery('BELDEN', recoveryWindows('2026-10'), '2025-08', '2026-10'),
    ]

    for (const query of queries) {
      expect(flat(query.sql), flat(query.sql).slice(0, 60)).toContain('brand_manufacturer_customers')
      expect(flat(query.sql), flat(query.sql).slice(0, 60)).toContain('x.brand_key IS NULL')
    }
  })
})

describe('MB-003 SQL: builders', () => {
  it('customers to recover: the same SQL as Mi día with the minimum only in the list', () => {
    const totals = lostCustomersTotalsQuery('BELDEN', WINDOW, 1000)
    const list = lostCustomersListQuery('BELDEN', WINDOW, 1000, 5)

    expect(totals.params).toEqual([['BELDEN'], '2026-08', '2026-08', '2026-09', '2026-10', 1000])
    expect(list.params).toEqual([['BELDEN'], '2026-08', '2026-08', '2026-09', '2026-10', 1000, 5])
    // Totals count everything (below_minimum is only a count); the list filters.
    expect(flat(totals.sql)).toContain('COUNT(*) FILTER (WHERE base_revenue < $6) AS below_minimum')
    expect(flat(totals.sql)).not.toContain('WHERE base_revenue >=')
    expect(flat(list.sql)).toContain('WHERE base_revenue >= $6 ORDER BY base_revenue DESC, customer_id LIMIT $7')
    expect(flat(totals.sql)).toContain('HAVING SUM(m.revenue) > 0')
  })

  it('products to recover: totals complete, the list from the minimum, the same inner select', () => {
    const totals = lostProductsTotalsQuery('BELDEN', WINDOW, 1000)
    const list = lostProductsListQuery('BELDEN', WINDOW, 1000, 5)
    const original = lostProductsQuery('BELDEN', WINDOW, 50, 0)
    const inner = flat(original.sql).split(' ORDER BY')[0]!

    expect(flat(totals.sql)).toContain(inner)
    expect(flat(list.sql)).toContain(inner)
    expect(totals.params).toEqual(['BELDEN', '2026-08-01', '2026-08-31', '2026-09-01', '2026-10-31', 1000])
    expect(list.params).toEqual(['BELDEN', '2026-08-01', '2026-08-31', '2026-09-01', '2026-10-31', 1000, 5])
    // The query of the Productos tab keeps its parameters.
    expect(original.params).toEqual(['BELDEN', '2026-08-01', '2026-08-31', '2026-09-01', '2026-10-31', 51, 0])
  })

  it('falling customers use the windows of the comparison and the largest drop first', () => {
    const totals = fallingCustomersTotalsQuery('BELDEN', COMPARISON, 1000)
    const list = fallingCustomersListQuery('BELDEN', COMPARISON, 1000, 5)

    expect(totals.params).toEqual(['BELDEN', '2026-11-01', '2026-11-26', '2026-10-01', '2026-10-27', 1000])
    expect(flat(list.sql)).toContain('ORDER BY decline DESC, customer_id LIMIT $7')
    expect(flat(list.sql)).toContain('previous_revenue - revenue >= $6')
  })

  it('active customers and products: the windows of 3 months, with the definition of the brand page', () => {
    const query = activeDistinctQuery('BELDEN', { current: { from: '2026-08', to: '2026-10' }, previous: { from: '2026-05', to: '2026-07' } })

    expect(query.params).toEqual(['BELDEN', '2026-08-01', '2026-10-31', '2026-05-01', '2026-07-31'])
    expect(flat(query.sql)).toContain("COUNT(DISTINCT NULLIF(f.customer_id, ''))")
    expect(flat(query.sql)).toContain("COUNT(DISTINCT NULLIF(UPPER(BTRIM(f.product_name)), ''))")
  })

  it('the recovery of customers: lost in the base month, nothing in the next two, bought the month after', () => {
    const windows = recoveryWindows('2026-10')
    const query = customerRecoveryQuery('BELDEN', windows)

    expect(query.params[0]).toBe('BELDEN')
    expect(query.params[1]).toEqual(windows.base)
    expect(query.params[4]).toEqual(windows.next)
    expect(flat(query.sql)).toContain('r.period_id IN (w.inactive_first, w.inactive_last)')
    expect(flat(query.sql)).toContain('COUNT(*) FILTER (WHERE recovered)')
  })

  it('the out-of-stock items read their model from the sales (sales_facts.model), with the revenue', () => {
    const { sql } = itemRevenueQuery(['A'], { from: '2026-08-27', to: '2026-11-26' })

    expect(flat(sql)).toContain("MAX(NULLIF(BTRIM(model), '')) AS model")
    expect(flat(sql)).toContain('FROM sales_facts')
  })

  it('the revenue of the out-of-stock items and the open actions of the brand', () => {
    const revenue = itemRevenueQuery(['A', 'B'], { from: '2026-08-27', to: '2026-11-26' })
    const actions = openRuleActionsQuery('BELDEN', ['inteligencia.brecha-del-mes'])

    expect(revenue.params).toEqual(['2026-08-27', '2026-11-26', ['A', 'B']])
    expect(actions.params).toEqual(['BELDEN', ['inteligencia.brecha-del-mes'], ['open', 'in_progress', 'blocked']])
    expect(flat(actions.sql)).toContain("COALESCE(origin_entity_type, '') = 'brand'")
  })
})

describe('MB-003 projects 03-04 as a signal', () => {
  it('only the projects with an amount in MXN; the list from $1,000; the total complete', () => {
    const signal = opportunitySignal({
      opportunity: [
        { projectId: 'A', name: 'A', customerName: null, amountMxn: 500000, closingProbability: 0.3 },
        { projectId: 'B', name: 'B', customerName: null, amountMxn: 500, closingProbability: null },
        { projectId: 'C', name: 'C', customerName: null, amountMxn: null, closingProbability: null },
      ],
    }, 1000, 5)

    expect(signal).toMatchObject({ count: 2, amount: 500500, belowMinimum: 1 })
    expect(signal?.rows.map((row: { projectId: string }) => row.projectId)).toEqual(['A'])
    expect(opportunitySignal({ opportunity: [] }, 1000, 5)).toBeNull()
    expect(opportunitySignal(undefined, 1000, 5)).toBeNull()
  })
})

// -- Assembly with the reads mocked ------------------------------------------------------------------------------

type Row = Record<string, unknown>

function fakePool(overrides: { rows?: (sql: string) => Row[] | undefined } = {}) {
  const query = vi.fn(async (sql: string) => {
    const custom = overrides.rows?.(sql)

    if (custom) {
      return { rows: custom }
    }

    if (sql.includes('AS generic')) {
      return { rows: [{ manufacturers: '1', generic: '2' }] }
    }

    if (sql.includes('below_minimum') && sql.includes('FROM (') && sql.includes('base_revenue')) {
      return { rows: [{ total: '12', base_revenue: '90000', below_minimum: '3' }] }
    }

    if (sql.includes('COUNT(*) FILTER (WHERE revenue < previous_revenue) AS falling')) {
      return { rows: [{ falling: '30', amount: '120000', below_minimum: '10' }] }
    }

    if (sql.includes('FROM (SELECT') || sql.includes('LIMIT $7') || sql.includes('LIMIT $6')) {
      return { rows: [] }
    }

    if (sql.includes('AS observations')) {
      return { rows: [{ observations: '40', recovered: '10' }] }
    }

    if (sql.includes('FROM pm_actions')) {
      return { rows: [{ id: 17, origin_rule_code: 'inteligencia.clientes-por-recuperar', status: 'open' }] }
    }

    if (sql.includes('customers_current')) {
      return { rows: [{ customers_current: '90', customers_previous: '100', products_current: '50', products_previous: '50' }] }
    }

    return { rows: [] }
  })

  return { query }
}

const FORECAST_ROW = {
  revenue: 890,
  target: 1000,
  close: 890,
  attainment: 0.89,
  gap: 110,
  neededDaily: null,
  scenarios: {
    conservative: { revenue: 890, attainment: 0.89 },
    expected: { revenue: 890, attainment: 0.89 },
    accelerated: { revenue: 890, attainment: 0.89 },
  },
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.computeForecast.mockResolvedValue({
    byBrand: new Map([['BELDEN', FORECAST_ROW]]),
    projects: { included: [], opportunity: [], totals: {} },
    quality: { affectsClose: false, items: [], link: { label: 'Centro de datos', path: '/data-center' } },
  })
  mocks.loadMonthlySeriesRows.mockResolvedValue([])
  mocks.loadTargets.mockResolvedValue(new Map([['BELDEN', { revenue: 1000, grossProfit: null, grossMargin: 0.25, workingDays: 20 }]]))
  mocks.loadWindowMetrics.mockResolvedValue({
    current: new Map([['BELDEN', { revenue: 890, grossProfit: 160, quantity: 1, documents: 1, customers: 1, products: 1 }]]),
    previous: new Map([['BELDEN', { revenue: 1000, grossProfit: 250, quantity: 1, documents: 1, customers: 1, products: 1 }]]),
  })
  mocks.loadLatestImports.mockResolvedValue(new Map())
})

const run = (period: string, cutoff: string, extra: { costVisible?: boolean, pool?: { query: unknown } } = {}) =>
  computeBrandIntelligence({
    pool: extra.pool ?? fakePool(),
    brandKey: 'BELDEN',
    brandLabel: 'BELDEN',
    period,
    dataCutoff: cutoff,
    calendar: EMPTY_CALENDAR,
    costScope: { mode: 'all' },
    costVisible: extra.costVisible ?? true,
    window: resolvePeriodWindow(period, cutoff, EMPTY_CALENDAR),
    now: new Date('2026-12-01T12:00:00Z'),
  })

describe('MB-003 computeBrandIntelligence', () => {
  it('a closed month: "Mes cerrado al X %", the signals with numbers and a plan without "cerrar la brecha"', async () => {
    const result = await run('2026-11', '2026-11-30')

    expect(result.periodStatus).toBe('closed')
    expect(result.month).toMatchObject({ state: 'closed', attainment: 0.89 })
    expect(result.month.text).toBe('Mes cerrado al 89.0 % de la cuota.')
    expect(result.signals.map((item: { code: string }) => item.code)).toContain('clientes-por-recuperar')
    expect(result.signals.map((item: { code: string }) => item.code)).not.toContain('brecha-del-mes')
    expect(result.plan.map((item: { code: string }) => item.code)).not.toContain('brecha-del-mes')
    expect(result.summary.happens?.text).toContain('Mes cerrado al 89.0 % de la cuota.')
    expect(result.manufacturersExcluded).toBe(1)
    expect(result.genericExcluded).toBe(2)
  })

  it('the loss window and the "last closed month" follow the selected period (as Clientes and Mi día)', async () => {
    const closed = await run('2026-11', '2026-11-30')
    const open = await run('2026-11', '2026-11-26')

    expect(closed.last).toBe('2026-11')
    expect(closed.lossWindow).toEqual({ baseFrom: '2026-09', baseTo: '2026-09', inactiveFrom: '2026-10', inactiveTo: '2026-11' })
    expect(open.last).toBe('2026-10')
    expect(open.lossWindow).toEqual({ baseFrom: '2026-08', baseTo: '2026-08', inactiveFrom: '2026-09', inactiveTo: '2026-10' })
  })

  it('there is no "Clientes que bajan" signal, with or without a net variation of the brand', async () => {
    mocks.loadMonthlySeriesRows.mockResolvedValue([
      { periodId: '2026-06', revenue: 1000, grossProfit: 0 }, { periodId: '2026-07', revenue: 1000, grossProfit: 0 }, { periodId: '2026-08', revenue: 1000, grossProfit: 0 },
      { periodId: '2026-09', revenue: 1170, grossProfit: 0 }, { periodId: '2026-10', revenue: 1170, grossProfit: 0 }, { periodId: '2026-11', revenue: 1170, grossProfit: 0 },
    ])

    const result = await run('2026-11', '2026-11-30')

    expect(result.signals.map((item: { code: string }) => item.code)).not.toContain('clientes-que-bajan')
    expect(result.plan.map((item: { code: string }) => item.code)).not.toContain('clientes-que-bajan')
    expect(JSON.stringify(result)).not.toMatch(/clientes-que-bajan|Clientes que bajan/)
  })

  it('when the sales of the period fall (red band) it is ONE signal and ONE action, with the customers that explain it', async () => {
    mocks.loadWindowMetrics.mockResolvedValue({
      current: new Map([['BELDEN', { revenue: 700, grossProfit: 100, quantity: 1, documents: 1, customers: 1, products: 1 }]]),
      previous: new Map([['BELDEN', { revenue: 1000, grossProfit: 250, quantity: 1, documents: 1, customers: 1, products: 1 }]]),
    })

    const result = await run('2026-11', '2026-11-30')
    const codes = result.signals.map((item: { code: string }) => item.code)

    expect(codes).toContain('caida-de-venta')
    expect(result.plan.filter((item: { code: string }) => item.code === 'caida-de-venta')).toHaveLength(1)
  })

  it('an open month: the close of MB-002, the gap and the outlook by scenarios', async () => {
    mocks.computeForecast.mockResolvedValue({
      byBrand: new Map([['BELDEN', {
        ...FORECAST_ROW,
        close: 950,
        attainment: 0.95,
        gap: 50,
        neededDaily: 25,
        scenarios: { conservative: { revenue: 900 }, expected: { revenue: 950 }, accelerated: { revenue: 1000 } },
      }]]),
      projects: { included: [], opportunity: [], totals: {} },
      quality: { affectsClose: false, items: [], link: { label: 'Centro de datos', path: '/data-center' } },
    })

    const result = await run('2026-11', '2026-11-26')

    expect(result.month).toMatchObject({ state: 'open', close: 950, gap: 50, outlook: 'posible' })
    expect(result.signals.map((item: { code: string }) => item.code)).toContain('brecha-del-mes')
  })

  it('a month after the data answers only the message', async () => {
    const result = await run('2026-12', '2026-11-30')

    expect(result.periodStatus).toBe('after-cutoff')
    expect(result.month.state).toBe('after-cutoff')
    expect(result.health).toBeNull()
    expect(result.signals).toEqual([])
    expect(result.plan).toEqual([])
    expect(result.summary).toEqual({ happens: null, matters: null, today: null })
    expect(mocks.computeForecast).not.toHaveBeenCalled()
  })

  it('the open action of a signal is returned so the screen does not duplicate it', async () => {
    const result = await run('2026-11', '2026-11-30')
    const lost = result.plan.find((item: { code: string }) => item.code === 'clientes-por-recuperar')

    expect(lost?.existingAction).toEqual({ id: '17', status: 'open' })
  })

  it('the recovery rate needs 20 observations: with them it is the probability of the action', async () => {
    const result = await run('2026-11', '2026-11-30')
    const lost = result.plan.find((item: { code: string }) => item.code === 'clientes-por-recuperar')

    expect(result.recovery.customers).toEqual({ rate: 0.25, observations: 40, recovered: 10 })
    expect(lost?.probability).toEqual({ kind: 'historical', rate: 0.25, observations: 40 })

    const poor = await run('2026-11', '2026-11-30', {
      pool: fakePool({ rows: (sql) => (sql.includes('AS observations') ? [{ observations: '5', recovered: '5' }] : undefined) }),
    })

    expect(poor.recovery.customers).toBeNull()
    expect(poor.plan.find((item: { code: string }) => item.code === 'clientes-por-recuperar')?.probability).toBeNull()
  })

  it('without cost access: no margin component, no margin signal, no gross profit anywhere', async () => {
    mocks.loadMonthlySeriesRows.mockResolvedValue([
      { periodId: '2026-08', revenue: 100, grossProfit: 20 },
      { periodId: '2025-08', revenue: 100, grossProfit: 20 },
    ])

    const result = await run('2026-11', '2026-11-30', { costVisible: false })

    expect(result.costHidden).toBe(true)
    expect(result.health.components.find((item: { key: string }) => item.key === 'margin')).toMatchObject({ costHidden: true, current: null })
    expect(result.signals.map((item: { code: string }) => item.code)).not.toContain('margen-bajo-objetivo')
    expect(JSON.stringify(result)).not.toMatch(/grossProfit|gross_profit/)
  })

  it('the margin signal compares the margin of the period with the target of the quota template, only with costs', async () => {
    const result = await run('2026-11', '2026-11-30')
    const margin = result.signals.find((item: { code: string }) => item.code === 'margen-bajo-objetivo')

    // actual 160/890 = 17.98 % against 25 %: (0.25 - 0.1798) x 890
    expect(margin?.amount).toBe(Math.round((0.25 - 160 / 890) * 890))
    expect(margin?.amount).toBe(63)
  })

  it('a brand without a margin target is not evaluated for margin', async () => {
    mocks.loadTargets.mockResolvedValue(new Map([['BELDEN', { revenue: 1000, grossProfit: null, grossMargin: null, workingDays: 20 }]]))

    const result = await run('2026-11', '2026-11-30')

    expect(result.signals.map((item: { code: string }) => item.code)).not.toContain('margen-bajo-objetivo')
  })

  it('the out-of-stock signal is missing (not 0) without inventory, with its reason', async () => {
    const result = await run('2026-11', '2026-11-30')

    expect(result.outOfStockReason).toBe('no-inventory-data')
    expect(result.signals.map((item: { code: string }) => item.code)).not.toContain('agotados-con-demanda')
  })

  it('the same version and notes as the rules file', async () => {
    expect((await run('2026-11', '2026-11-30')).version).toBe('inteligencia-v1')
  })
})

// EX-001-HOTFIX2: the "Caída de venta" signal of an OPEN month waits for business day 10 (the same
// constant and function as the Marcas pages and Mi día). The sales semaphore of the health
// (3 closed months) and the other signals do not wait; closed months are unchanged.
describe('EX-001-HOTFIX2 Caída de venta waits for business day 10 of an open month', () => {
  // November 2026 starts on a Sunday: business day 1 = Mon 2, day 9 = Thu 12, day 10 = Fri 13.
  const FALLING = {
    current: new Map([['BELDEN', { revenue: 700, grossProfit: 100, quantity: 1, documents: 1, customers: 1, products: 1 }]]),
    previous: new Map([['BELDEN', { revenue: 1000, grossProfit: 250, quantity: 1, documents: 1, customers: 1, products: 1 }]]),
  }

  const runWith = (period: string, cutoff: string, calendar = EMPTY_CALENDAR) => computeBrandIntelligence({
    pool: fakePool(),
    brandKey: 'BELDEN',
    brandLabel: 'BELDEN',
    period,
    dataCutoff: cutoff,
    calendar,
    costScope: { mode: 'all' },
    costVisible: true,
    window: resolvePeriodWindow(period, cutoff, calendar),
    now: new Date('2026-12-01T12:00:00Z'),
  })
  const codes = (result: { signals: Array<{ code: string }> }) => result.signals.map((item) => item.code)

  beforeEach(() => {
    mocks.loadWindowMetrics.mockResolvedValue(FALLING)
  })

  it.each([
    ['day 1', '2026-11-02', 1],
    ['day 9', '2026-11-12', 9],
  ])('%s: a fall of 30 percent is NOT a signal nor an action; the note data says so', async (_name, cutoff, elapsed) => {
    const result = await runWith('2026-11', cutoff)

    expect(result.periodStatus).toBe('open')
    expect(codes(result)).not.toContain('caida-de-venta')
    expect(result.plan.map((item: { code: string }) => item.code)).not.toContain('caida-de-venta')
    expect(result.declineEvaluation).toEqual({ minWorkingDays: 10, elapsed, total: 21, evaluable: false })
  })

  it('day 10: the fall is a signal and an action', async () => {
    const result = await runWith('2026-11', '2026-11-13')

    expect(codes(result)).toContain('caida-de-venta')
    expect(result.plan.filter((item: { code: string }) => item.code === 'caida-de-venta')).toHaveLength(1)
    expect(result.declineEvaluation).toEqual({ minWorkingDays: 10, elapsed: 10, total: 21, evaluable: true })
  })

  it('a closed month is unchanged: the fall counts', async () => {
    const result = await runWith('2026-11', '2026-11-30')

    expect(result.periodStatus).toBe('closed')
    expect(codes(result)).toContain('caida-de-venta')
    expect(result.declineEvaluation).toMatchObject({ elapsed: 21, total: 21, evaluable: true })
  })

  it('the days are the business calendar ones: a company day off before the cutoff delays day 10', async () => {
    const calendar = createBusinessCalendar([{ date: '2026-11-03', kind: 'company', name: 'Día de la empresa' }])
    const delayed = await runWith('2026-11', '2026-11-13', calendar)

    expect(delayed.declineEvaluation).toMatchObject({ elapsed: 9, total: 20, evaluable: false })
    expect(codes(delayed)).not.toContain('caida-de-venta')
    expect(codes(await runWith('2026-11', '2026-11-16', calendar))).toContain('caida-de-venta')
  })

  it('only that signal waits: the rest of the signals, the health and its sales semaphore do not change', async () => {
    const early = await runWith('2026-11', '2026-11-02')
    const judged = await runWith('2026-11', '2026-11-13')

    expect(codes(judged).filter((code) => code !== 'caida-de-venta')).toEqual(codes(early))
    // The health reads closed months: the same on day 1 and on day 10.
    expect(early.health).toEqual(judged.health)
  })

  it('the customers that explain the fall are not read while the fall cannot be judged yet', async () => {
    const pool = fakePool()

    await computeBrandIntelligence({
      pool,
      brandKey: 'BELDEN',
      brandLabel: 'BELDEN',
      period: '2026-11',
      dataCutoff: '2026-11-02',
      calendar: EMPTY_CALENDAR,
      costScope: { mode: 'all' },
      costVisible: true,
      window: resolvePeriodWindow('2026-11', '2026-11-02', EMPTY_CALENDAR),
      now: new Date('2026-12-01T12:00:00Z'),
    })

    const sqls = (pool.query as unknown as { mock: { calls: unknown[][] } }).mock.calls.map((call) => String(call[0]))

    expect(sqls.some((sql) => sql.includes('FILTER (WHERE revenue < previous_revenue) AS falling'))).toBe(false)
  })

  it('a month after the data keeps answering only the message, with the evaluation', async () => {
    const result = await runWith('2026-12', '2026-11-30')

    expect(result.periodStatus).toBe('after-cutoff')
    expect(result.signals).toEqual([])
    expect(result.declineEvaluation).toMatchObject({ evaluable: true })
  })
})

// MB-004: "Clientes que impulsan la venta" is a block of its own in the answer,
// with the same window and the same wait for business day 10 as "Caída de venta".
describe('MB-004 drivers inside computeBrandIntelligence', () => {
  const sqlsOf = (pool: { query: unknown }) =>
    (pool.query as unknown as { mock: { calls: unknown[][] } }).mock.calls.map((call) => String(call[0]))

  it('a closed month answers the block, read with the comparison window of the month', async () => {
    const pool = fakePool()
    const result = await run('2026-11', '2026-11-30', { pool })

    expect(result.drivers).toMatchObject({ version: 'impulsores-v1', evaluable: true })
    expect(result.drivers.customers).toMatchObject({ count: 0, rows: [] })
    expect(result.drivers.products).toMatchObject({ count: 0, rows: [] })

    const driverSql = sqlsOf(pool).find((sql) => sql.includes('per_customer_projects'))
    const call = (pool.query as unknown as { mock: { calls: unknown[][] } }).mock.calls
      .find((item) => String(item[0]).includes('per_customer_projects'))

    expect(driverSql).toBeDefined()
    expect(call?.[1]).toEqual(['BELDEN', '2026-11-01', '2026-11-30', '2026-10-01', '2026-10-31', '2026-05-01'])
  })

  it('an open month before business day 10 does not read it and says it cannot be judged yet', async () => {
    const pool = fakePool()
    const result = await run('2026-11', '2026-11-12', { pool })

    expect(result.drivers).toEqual({ version: 'impulsores-v1', evaluable: false, customers: null, products: null })
    expect(sqlsOf(pool).some((sql) => sql.includes('per_customer_projects') || sql.includes('rising_items'))).toBe(false)
  })

  it('a month after the data has no block (null)', async () => {
    expect((await run('2026-12', '2026-11-30')).drivers).toBeNull()
  })

  it('the block does not change the signals nor the plan', async () => {
    const result = await run('2026-11', '2026-11-30')

    expect(result.signals.map((item: { code: string }) => item.code)).not.toContain('impulsan')
    expect(result.plan.every((item: { code: string }) => !item.code.includes('impuls'))).toBe(true)
  })
})
