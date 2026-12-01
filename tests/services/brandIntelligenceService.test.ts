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
} from '../../server/services/businessCalendar.js'

import {
  activeDistinctQuery,
  computeBrandIntelligence,
  customerRecoveryQuery,
  decliningCustomersListQuery,
  decliningCustomersTotalsQuery,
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
const HEALTH = { current: { from: '2026-08', to: '2026-10' }, previous: { from: '2026-05', to: '2026-07' } }
const COMPARISON = { currentFrom: '2026-11-01', currentTo: '2026-11-26', previousFrom: '2026-10-01', previousTo: '2026-10-27' }

describe('MB-003 SQL: the manufacturer of the brand is excluded everywhere', () => {
  it('"por recuperar" customers (shared with Mi día and Clientes) skip brand_manufacturer_customers', () => {
    const { sql } = lostCustomersTotalsQuery('BELDEN', WINDOW, 1000)

    expect(flat(sql)).toContain('FROM brand_manufacturer_customers x WHERE x.brand_key = m.brand_key AND x.customer_id = m.customer_id')
  })

  it('"por recuperar" products (shared with Productos) skip the sales to the manufacturer', () => {
    const { sql } = lostProductsQuery('BELDEN', WINDOW, 50, 0)

    expect(flat(sql)).toContain('FROM brand_manufacturer_customers x WHERE x.brand_key = $1 AND x.customer_id = f.customer_id')
  })

  it('active customers, falling customers and recoveries skip it too', () => {
    const queries = [
      activeDistinctQuery('BELDEN', { current: { from: '2026-08', to: '2026-10' }, previous: { from: '2026-05', to: '2026-07' } }),
      fallingCustomersTotalsQuery('BELDEN', COMPARISON, 1000),
      fallingCustomersListQuery('BELDEN', COMPARISON, 1000, 5),
      decliningCustomersTotalsQuery('BELDEN', HEALTH, -0.15, 1000),
      decliningCustomersListQuery('BELDEN', HEALTH, -0.15, 1000, 5),
      customerRecoveryQuery('BELDEN', recoveryWindows('2026-10')),
      productRecoveryQuery('BELDEN', recoveryWindows('2026-10'), '2025-08', '2026-10'),
    ]

    for (const query of queries) {
      expect(flat(query.sql), flat(query.sql).slice(0, 60)).toContain('brand_manufacturer_customers')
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

  it('customers that fall: last 3 closed months against the 3 before, only a fall of more than 15 %, the impact is the sum of their falls', () => {
    const totals = decliningCustomersTotalsQuery('BELDEN', HEALTH, -0.15, 1000)
    const list = decliningCustomersListQuery('BELDEN', HEALTH, -0.15, 1000, 5)

    expect(totals.params).toEqual(['BELDEN', '2026-08-01', '2026-10-31', '2026-05-01', '2026-07-31', -0.15, 1000])
    expect(list.params).toEqual(['BELDEN', '2026-08-01', '2026-10-31', '2026-05-01', '2026-07-31', -0.15, 1000, 5])
    expect(flat(totals.sql)).toContain('previous_revenue > 0 AND revenue < previous_revenue * (1 + $6::NUMERIC)')
    expect(flat(totals.sql)).toContain('COALESCE(SUM(previous_revenue - revenue), 0) AS amount')
    // The minimum is only for the list rows; the totals keep everything.
    expect(flat(totals.sql)).toContain('COUNT(*) FILTER (WHERE previous_revenue - revenue < $7) AS below_minimum')
    expect(flat(totals.sql)).not.toContain('WHERE previous_revenue - revenue >=')
    expect(flat(list.sql)).toContain('WHERE previous_revenue - revenue >= $7 ORDER BY decline DESC, customer_id LIMIT $8')
    // The part of the fall that is from customers with no purchase at all (overlap with "por recuperar").
    expect(flat(totals.sql)).toContain('FILTER (WHERE revenue <= 0), 0) AS stopped_amount')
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

    if (sql.includes('FROM brand_manufacturer_customers WHERE brand_key')) {
      return { rows: [{ total: '1' }] }
    }

    if (sql.includes('below_minimum') && sql.includes('FROM (') && sql.includes('base_revenue')) {
      return { rows: [{ total: '12', base_revenue: '90000', below_minimum: '3' }] }
    }

    if (sql.includes('AS stopped_amount')) {
      return { rows: [{ falling: '6', amount: '400000', below_minimum: '2', stopped_amount: '150000' }] }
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
  })

  it('the loss window and the "last closed month" follow the selected period (as Clientes and Mi día)', async () => {
    const closed = await run('2026-11', '2026-11-30')
    const open = await run('2026-11', '2026-11-26')

    expect(closed.last).toBe('2026-11')
    expect(closed.lossWindow).toEqual({ baseFrom: '2026-09', baseTo: '2026-09', inactiveFrom: '2026-10', inactiveTo: '2026-11' })
    expect(open.last).toBe('2026-10')
    expect(open.lossWindow).toEqual({ baseFrom: '2026-08', baseTo: '2026-08', inactiveFrom: '2026-09', inactiveTo: '2026-10' })
  })

  it('the customers that fall come with the NET variation of the brand in the same 3 months', async () => {
    mocks.loadWindowMetrics.mockResolvedValue({
      current: new Map([['BELDEN', { revenue: 1000, grossProfit: 250, quantity: 1, documents: 1, customers: 1, products: 1 }]]),
      previous: new Map([['BELDEN', { revenue: 1000, grossProfit: 250, quantity: 1, documents: 1, customers: 1, products: 1 }]]),
    })
    mocks.loadMonthlySeriesRows.mockResolvedValue([
      { periodId: '2026-06', revenue: 1000, grossProfit: 0 }, { periodId: '2026-07', revenue: 1000, grossProfit: 0 }, { periodId: '2026-08', revenue: 1000, grossProfit: 0 },
      { periodId: '2026-09', revenue: 1013, grossProfit: 0 }, { periodId: '2026-10', revenue: 1013, grossProfit: 0 }, { periodId: '2026-11', revenue: 1013, grossProfit: 0 },
    ])

    const result = await run('2026-11', '2026-11-30')
    const falling = result.signals.find((item: { code: string }) => item.code === 'clientes-que-bajan')

    expect(falling).toMatchObject({ amount: 400000, count: 6, netVariation: 0.013, stoppedAmount: 150000 })
    expect(falling?.data).toContain('La venta neta de la marca en el mismo periodo es +1.3 %.')
    expect(result.signals.map((item: { code: string }) => item.code)).not.toContain('caida-de-venta')
  })

  it('when the sales of the period fall (red band) the falling customers are NOT a second signal', async () => {
    mocks.loadWindowMetrics.mockResolvedValue({
      current: new Map([['BELDEN', { revenue: 700, grossProfit: 100, quantity: 1, documents: 1, customers: 1, products: 1 }]]),
      previous: new Map([['BELDEN', { revenue: 1000, grossProfit: 250, quantity: 1, documents: 1, customers: 1, products: 1 }]]),
    })

    const result = await run('2026-11', '2026-11-30')
    const codes = result.signals.map((item: { code: string }) => item.code)

    expect(codes).toContain('caida-de-venta')
    expect(codes).not.toContain('clientes-que-bajan')
    expect(result.plan.filter((item: { code: string }) => ['caida-de-venta', 'clientes-que-bajan'].includes(item.code))).toHaveLength(1)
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
