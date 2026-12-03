// CU-001: the rules of Clientes (server/services/customerRules.js), pure functions.

import { describe, expect, it } from 'vitest'

import { EMPTY_CALENDAR } from '../../server/services/businessCalendar.js'
import {
  ATTENTION_LABELS,
  CUSTOMER_RULES,
  CUSTOMER_STATUS_LABELS,
  assembleDirectory,
  attentionOf,
  belowMinimumOf,
  buildCustomerSeries,
  buildCustomerSignals,
  costVisibleForBrands,
  customerStatus,
  customerWindows,
  daysBetween,
  seriesPeriods,
  variationOf,
} from '../../server/services/customerRules.js'
import { MY_DAY_RULES } from '../../server/services/myDayRules.js'
import { BRAND_INTELLIGENCE_RULES } from '../../server/services/brandIntelligenceRules.js'
import { BRAND_RULES } from '../../server/services/brandRules.js'

// 26 Nov 2026: November is open with 19 business days elapsed (the decline can be judged).
const WINDOWS = customerWindows('2026-11', '2026-11-26', EMPTY_CALENDAR)
// 5 Nov 2026: only 4 business days elapsed (the decline cannot be judged yet).
const EARLY = customerWindows('2026-11', '2026-11-05', EMPTY_CALENDAR)

const facts = (overrides: Record<string, unknown> = {}) => ({
  currentRows: 3,
  firstPeriod: '2025-01',
  // CU-001B-HOTFIX1: the purchase before the period and the first one inside it (14 days apart: not recovered).
  previousPurchaseDate: '2026-10-20',
  firstPurchaseDate: '2026-11-03',
  lastSaleDate: '2026-11-20',
  period: '2026-11',
  referenceDate: '2026-11-26',
  ...overrides,
})

describe('CU-001 the rules reuse the thresholds that already exist', () => {
  it('decline, minimum amount, "por recuperar" and page size are the ones of the other screens', () => {
    expect(CUSTOMER_RULES.declineThreshold).toBe(MY_DAY_RULES.attentionDeclineThreshold)
    expect(CUSTOMER_RULES.declineThreshold).toBe(-0.15)
    expect(CUSTOMER_RULES.minimumListedAmount).toBe(BRAND_INTELLIGENCE_RULES.minimumListedAmount)
    expect(CUSTOMER_RULES.minimumListedAmount).toBe(1000)
    expect(CUSTOMER_RULES.lostCustomers).toEqual({ inactivePeriods: 2, basePeriods: 1 })
    expect(CUSTOMER_RULES.minBusinessDaysForDecline).toBe(10)
    expect(CUSTOMER_RULES.pageLimit).toEqual(BRAND_RULES.pageLimit)
  })

  it('the decided numbers: 90/180 days, Top 10, 24 months with 6 visible, 12 months, 10 products', () => {
    expect([CUSTOMER_RULES.inactiveDays, CUSTOMER_RULES.lostDays]).toEqual([90, 180])
    expect(CUSTOMER_RULES.topCustomers).toBe(10)
    expect([CUSTOMER_RULES.seriesMonths, CUSTOMER_RULES.visibleMonths, CUSTOMER_RULES.yearMonths]).toEqual([24, 6, 12])
    expect(CUSTOMER_RULES.listedProducts).toBe(10)
    // CU-001B-HOTFIX2: only these two count as "requieren atención"; Inactivo and Perdido are the status.
    expect(CUSTOMER_RULES.attentionPrecedence).toEqual(['to_recover', 'decline'])
    expect(CUSTOMER_RULES.filters).toEqual(['all', 'attention', 'idle'])
  })
})

describe('CU-001 windows', () => {
  it('an open month compares the same business days of the previous month', () => {
    expect(WINDOWS.comparison).toMatchObject({
      basis: 'equivalent-working-days',
      currentFrom: '2026-11-01',
      currentTo: '2026-11-26',
      previousFrom: '2026-10-01',
    })
    expect(WINDOWS.referenceDate).toBe('2026-11-26')
    expect(WINDOWS.window.workingDays.elapsed).toBe(19)
  })

  it('the 12 months are CLOSED months (an open period uses the last complete one); the series includes the open month', () => {
    expect(WINDOWS.year).toEqual({
      last: '2026-10',
      current: { from: '2025-11', to: '2026-10' },
      previous: { from: '2024-11', to: '2025-10' },
    })
    expect(WINDOWS.series).toEqual({ from: '2024-12', to: '2026-11' })
    expect(seriesPeriods('2026-11')).toHaveLength(24)
    expect(seriesPeriods('2026-11')[0]).toBe('2024-12')
    expect(seriesPeriods('2026-11').at(-1)).toBe('2026-11')
  })

  it('a closed month uses itself as the last closed month', () => {
    const closed = customerWindows('2026-09', '2026-11-26', EMPTY_CALENDAR)

    expect(closed.year.last).toBe('2026-09')
    expect(closed.comparison?.basis).toBe('full-month')
  })

  it('"por recuperar": the base month and the 2 complete months after it (Mi día)', () => {
    expect(WINDOWS.loss).toMatchObject({ baseFrom: '2026-08', baseTo: '2026-08', inactiveFrom: '2026-09', inactiveTo: '2026-10' })
  })
})

describe('CU-001 lifecycle', () => {
  it('Nuevo: the first purchase of history is in the period', () => {
    expect(customerStatus(facts({ firstPeriod: '2026-11' }))).toBe('new')
  })

  // CU-001B-HOTFIX1 (Juan): Recuperado = a purchase in the period AND the purchase before it was 90 days or more
  // earlier (the threshold of Inactivo). Counted from the previous purchase to the first purchase of the period.
  describe('Recuperado (CU-001B-HOTFIX1)', () => {
    const afterGap = (days: number) => {
      const previous = new Date(Date.UTC(2026, 10, 3) - days * 86400000).toISOString().slice(0, 10)

      return customerStatus(facts({ previousPurchaseDate: previous, firstPurchaseDate: '2026-11-03' }))
    }

    it('a purchase 30 days after the previous one is NOT recovered (active)', () => {
      expect(afterGap(30)).toBe('active')
    })

    it('a purchase 95 days after the previous one IS recovered', () => {
      expect(afterGap(95)).toBe('recovered')
    })

    it('the threshold is the one of Inactivo (90 days): 89 no, 90 yes', () => {
      expect(CUSTOMER_RULES.inactiveDays).toBe(90)
      expect(afterGap(89)).toBe('active')
      expect(afterGap(90)).toBe('recovered')
    })

    it('the first purchase of history is NEW, even with no previous purchase at all', () => {
      expect(customerStatus(facts({ firstPeriod: '2026-11', previousPurchaseDate: null }))).toBe('new')
      expect(customerStatus(facts({ firstPeriod: '2026-11', previousPurchaseDate: '2026-01-01' }))).toBe('new')
    })

    it('without a previous purchase (or without a purchase in the period) it cannot be recovered', () => {
      expect(customerStatus(facts({ previousPurchaseDate: null }))).toBe('active')
      expect(customerStatus(facts({ currentRows: 0, firstPurchaseDate: null, previousPurchaseDate: '2026-01-01', lastSaleDate: '2026-01-01' }))).toBe('lost')
    })

    it('it does not depend on the comparable window of the business day (nothing bought yet in it on day 3)', () => {
      // Day 3 of the month: the comparable window is tiny, and a customer that came back after 100 days is recovered.
      expect(customerStatus(facts({ currentRows: 1, previousPurchaseDate: '2026-07-25', firstPurchaseDate: '2026-11-03' }))).toBe('recovered')
      expect(Object.keys(facts())).not.toContain('previousRows')
    })

    it('Nuevo wins over Recuperado, and Recuperado over Perdido/Inactivo', () => {
      expect(customerStatus(facts({ firstPeriod: '2026-11', previousPurchaseDate: '2026-01-01' }))).toBe('new')
      // Bought this month after 150 days: recovered (the purchase of the period is the last one: not lost).
      expect(customerStatus(facts({ previousPurchaseDate: '2026-06-01', firstPurchaseDate: '2026-11-01', lastSaleDate: '2026-11-01' }))).toBe('recovered')
    })
  })

  it('Perdido from 180 days, Inactivo from 90 to 179, Activo below, counted to the end of the window', () => {
    const idle = (lastSaleDate: string) => customerStatus(facts({ currentRows: 0, previousPurchaseDate: null, firstPurchaseDate: null, lastSaleDate }))

    expect(daysBetween('2026-05-30', '2026-11-26')).toBe(180)
    expect(idle('2026-05-30')).toBe('lost')
    expect(idle('2026-05-31')).toBe('inactive')
    expect(idle('2026-08-28')).toBe('inactive')
    expect(daysBetween('2026-08-28', '2026-11-26')).toBe(90)
    expect(idle('2026-08-29')).toBe('active')
  })

  it('precedence: Nuevo, Recuperado, Perdido, Inactivo, Activo', () => {
    // A new customer with a purchase today is never lost.
    expect(customerStatus(facts({ firstPeriod: '2026-11', lastSaleDate: '2026-11-20' }))).toBe('new')
    // Without current purchases the days decide.
    expect(customerStatus(facts({ currentRows: 0, firstPurchaseDate: null, firstPeriod: '2026-11', lastSaleDate: '2026-01-01' }))).toBe('lost')
  })
})

describe('CU-001 attention (CU-001B-HOTFIX2: only "por recuperar" and "caída", each with the minimum amount)', () => {
  const MINIMUM = CUSTOMER_RULES.minimumListedAmount
  const base = { excluded: false, toRecover: false, toRecoverRevenue: 0, currentRows: 2, revenue: 10000, previousRevenue: 10000, declineEvaluable: true }

  it('the minimum is the one of "impulsan" and "dejó de comprar" ($1,000): no new number', () => {
    expect(MINIMUM).toBe(1000)
    expect(MINIMUM).toBe(BRAND_INTELLIGENCE_RULES.minimumListedAmount)
  })

  it('the first reason that applies: Por recuperar, then Caída', () => {
    expect(attentionOf({ ...base, toRecover: true, toRecoverRevenue: 5000, currentRows: 0, revenue: 0 })).toBe('to_recover')
    expect(attentionOf({ ...base, revenue: 8000 })).toBe('decline')
    expect(attentionOf(base)).toBeNull()
  })

  it('Inactivo and Perdido are NOT attention (they are the status): the function does not even receive it', () => {
    // A customer idle for 200 days, with no "por recuperar" and no drop, has no reason.
    expect(attentionOf({ ...base, currentRows: 0, revenue: 0, previousRevenue: 0 })).toBeNull()
  })

  it('"por recuperar" needs a base sale of at least $1,000', () => {
    const recover = (toRecoverRevenue: number) => attentionOf({ ...base, toRecover: true, toRecoverRevenue, currentRows: 0, revenue: 0, previousRevenue: 0 })

    expect(recover(MINIMUM - 0.01)).toBeNull()
    expect(recover(MINIMUM)).toBe('to_recover')
    expect(recover(5000)).toBe('to_recover')
    expect(recover(0)).toBeNull()
  })

  it('a customer that bought in the period is not "por recuperar" (the loss window reads complete months)', () => {
    expect(attentionOf({ ...base, toRecover: true, toRecoverRevenue: 5000, currentRows: 1 })).toBeNull()
  })

  it('the decline is -15 % or worse AND a drop of at least $1,000; it waits for business day 10 of an open month', () => {
    // -15 % exactly and a drop of $1,500: yes.
    expect(attentionOf({ ...base, revenue: 8500 })).toBe('decline')
    expect(attentionOf({ ...base, revenue: 8500.01 })).toBeNull()
    // -50 % but only $400 less: below the minimum.
    expect(attentionOf({ ...base, previousRevenue: 800, revenue: 400 })).toBeNull()
    // -20 % with a drop of exactly $1,000: yes; $999: no.
    expect(attentionOf({ ...base, previousRevenue: 5000, revenue: 4000 })).toBe('decline')
    expect(attentionOf({ ...base, previousRevenue: 5000, revenue: 4001 })).toBeNull()
    expect(attentionOf({ ...base, previousRevenue: 3000, revenue: 2001 })).toBeNull()
    expect(attentionOf({ ...base, revenue: 10, declineEvaluable: false })).toBeNull()
    expect(attentionOf({ ...base, previousRevenue: 0, revenue: 0 })).toBeNull()
  })

  it('an excluded account has no reason of attention', () => {
    expect(attentionOf({ ...base, toRecover: true, toRecoverRevenue: 5000, currentRows: 0, revenue: 0, excluded: true })).toBeNull()
    expect(attentionOf({ ...base, revenue: 1000, excluded: true })).toBeNull()
  })

  it('the labels: two reasons; the five statuses', () => {
    expect(ATTENTION_LABELS).toEqual({ to_recover: 'Por recuperar', decline: 'Caída' })
    expect(CUSTOMER_STATUS_LABELS).toEqual({ new: 'Nuevo', recovered: 'Recuperado', active: 'Activo', inactive: 'Inactivo', lost: 'Perdido' })
  })

  it('the variation: null without a comparable base, 0 when both are 0', () => {
    expect(variationOf(120, 100)).toEqual({ variation: 20, variationPercentage: 0.2 })
    expect(variationOf(50, 0)).toEqual({ variation: 50, variationPercentage: null })
    expect(variationOf(0, 0)).toEqual({ variation: 0, variationPercentage: 0 })
  })
})

function fact(id: string, revenue: number, overrides: Record<string, unknown> = {}) {
  return {
    customerId: id,
    salesName: `Ventas ${id}`,
    masterName: `Maestro ${id}`,
    revenue,
    previousRevenue: revenue,
    currentRows: revenue > 0 ? 2 : 0,
    previousRows: 2,
    firstPeriod: '2025-01',
    lastSale: revenue > 0 ? '2026-11-20' : '2026-01-10',
    // 14 days between the previous purchase and the first of the period: active, not recovered.
    previousPurchase: '2026-10-20',
    firstPurchase: revenue > 0 ? '2026-11-03' : null,
    toRecover: false,
    excluded: false,
    ...overrides,
  }
}

describe('CU-001 directory', () => {
  const customers = [
    ...Array.from({ length: 12 }, (_, index) => fact(`C${String(index + 1).padStart(2, '0')}`, 1000 - index * 10)),
    fact('GENERIC', 5000, { masterName: 'Venta público general', excluded: true }),
    fact('NEW1', 40, { firstPeriod: '2026-11', previousRows: 0, previousRevenue: 0 }),
    fact('BACK1', 30, { previousRows: 0, previousRevenue: 0, firstPeriod: '2025-03', previousPurchase: '2026-02-10', firstPurchase: '2026-11-04' }),
    fact('LOST1', 0, { lastSale: '2026-02-01', previousRevenue: 0 }),
    fact('ACCENT', 20, { masterName: 'Peña Núñez SA' }),
  ]
  const options = { windows: WINDOWS, declineEvaluable: true }

  it('the name is the master one, then the one of the sales, then the code', () => {
    const rows = assembleDirectory([
      fact('A', 10, { masterName: null }),
      fact('B', 9, { masterName: null, salesName: null }),
      fact('C', 8),
    ], { ...options, limit: 10 }).page.rows

    expect(rows.map((row: { customerName: string }) => row.customerName)).toEqual(['Ventas A', 'B', 'Maestro C'])
  })

  it('indicators: active customers, revenue, Top 10 with its share, new and recovered; the excluded account is out of all of them', () => {
    const { kpis, top10 } = assembleDirectory(customers, options)
    const regular = customers.filter((customer) => !customer.excluded)
    const revenue = regular.reduce((total, customer) => total + customer.revenue, 0)

    expect(kpis.revenue).toBe(revenue)
    expect(kpis.activeCustomers).toBe(regular.filter((customer) => customer.currentRows > 0).length)
    expect(top10).toHaveLength(10)
    expect(top10[0].customerId).toBe('C01')
    expect(top10.map((row: { customerId: string }) => row.customerId)).not.toContain('GENERIC')
    expect(kpis.top10.revenue).toBe(top10.reduce((total: number, row: { revenue: number }) => total + row.revenue, 0))
    expect(kpis.top10.sharePercent).toBeCloseTo(kpis.top10.revenue / revenue, 10)
    expect(kpis.newCustomers).toBe(1)
    expect(kpis.recoveredCustomers).toBe(1)
    expect(kpis.excluded).toEqual({ customers: 1, revenue: 5000 })
  })

  it('the excluded account stays in the table with its label and no attention', () => {
    const row = assembleDirectory(customers, { ...options, limit: 100 }).page.rows.find((item: { customerId: string }) => item.customerId === 'GENERIC')

    expect(row).toMatchObject({ excluded: true, attention: null })
    // It is the first by revenue in the table, but not in the Top 10.
    expect(assembleDirectory(customers, { ...options, limit: 1 }).page.rows[0].customerId).toBe('GENERIC')
  })

  const rowsOf = (page: { rows: Array<{ customerId: string, attention: { code: string } | null }> }) =>
    page.rows.map((row) => [row.customerId, row.attention?.code ?? null]).sort()

  const mixed = [
    fact('LOST', 0, { lastSale: '2026-02-01' }),
    fact('IDLE', 0, { lastSale: '2026-08-01' }),
    fact('BACK', 0, { lastSale: '2026-10-01', toRecover: true, toRecoverRevenue: 5000 }),
    fact('BACKSMALL', 0, { lastSale: '2026-10-01', toRecover: true, toRecoverRevenue: 400 }),
    fact('FALLS', 5000, { previousRevenue: 10000 }),
    fact('FALLSSMALL', 500, { previousRevenue: 900 }),
    fact('FINE', 10000),
  ]

  it('"Requieren atención" is ONLY por recuperar and caída, each over the minimum; lost and inactive are not in it', () => {
    const attention = assembleDirectory(mixed, { ...options, filter: 'attention', limit: 10 })

    expect(rowsOf(attention.page)).toEqual([['BACK', 'to_recover'], ['FALLS', 'decline']])
    expect(attention.page.total).toBe(2)
    expect(attention.kpis.attentionCustomers).toBe(2)
    expect(attention.kpis.attentionByReason).toEqual({ to_recover: 1, decline: 1 })
  })

  it('"Inactivos y perdidos" is its own filter and counter: the status, not the attention', () => {
    const idle = assembleDirectory(mixed, { ...options, filter: 'idle', limit: 10 })

    expect(idle.page.rows.map((row: { customerId: string, status: { code: string } }) => [row.customerId, row.status.code]).sort()).toEqual([
      ['IDLE', 'inactive'],
      ['LOST', 'lost'],
    ])
    // Idle or lost, with no reason of attention of their own.
    expect(idle.page.rows.every((row: { attention: unknown }) => row.attention === null)).toBe(true)
    expect(idle.kpis.idleCustomers).toBe(2)
    // They keep their chip (the status) in the table without filter.
    const all = assembleDirectory(mixed, { ...options, limit: 20 }).page.rows
    expect(all.find((row: { customerId: string }) => row.customerId === 'LOST').status.code).toBe('lost')
    expect(all.find((row: { customerId: string }) => row.customerId === 'LOST').attention).toBeNull()
  })

  it('the three lists add up on their own: attention + idle are different questions, nothing is counted twice by the counters', () => {
    const { kpis } = assembleDirectory(mixed, options)

    expect(kpis.statusCounts.lost + kpis.statusCounts.inactive).toBe(kpis.idleCustomers)
    expect(Object.values(kpis.attentionByReason).reduce((a: number, b) => a + (b as number), 0)).toBe(kpis.attentionCustomers)
  })

  it('the decline is not judged before business day 10 of an open month', () => {
    const early = assembleDirectory([fact('FALLS', 50, { previousRevenue: 100 })], { windows: EARLY, declineEvaluable: false, filter: 'attention' })

    expect(EARLY.window.workingDays.elapsed).toBeLessThan(10)
    expect(early.page.rows).toEqual([])
  })

  it('search by code or name, without accents', () => {
    const search = (q: string) => assembleDirectory(customers, { ...options, q, limit: 100 }).page.rows.map((row: { customerId: string }) => row.customerId)

    expect(search('accent')).toEqual(['ACCENT'])
    expect(search('PENA NUNEZ')).toEqual(['ACCENT'])
    expect(search('peña')).toEqual(['ACCENT'])
    expect(search('c01')).toEqual(['C01'])
    expect(search('publico general')).toEqual(['GENERIC'])
  })

  it('sorts: revenue, growth, decline ($) and last purchase; pages of 50', () => {
    const items = [
      fact('A', 100, { previousRevenue: 50, lastSale: '2026-11-01' }),
      fact('B', 80, { previousRevenue: 200, lastSale: '2026-11-25' }),
      fact('C', 60, { previousRevenue: 60, lastSale: '2026-11-10' }),
    ]
    const ids = (sort: string, direction = 'desc') =>
      assembleDirectory(items, { ...options, sort, direction, limit: 10 }).page.rows.map((row: { customerId: string }) => row.customerId)

    expect(ids('revenue')).toEqual(['A', 'B', 'C'])
    expect(ids('growth')).toEqual(['A', 'C', 'B'])
    expect(ids('decline')).toEqual(['B', 'C', 'A'])
    expect(ids('last-purchase')).toEqual(['B', 'C', 'A'])
    expect(ids('revenue', 'asc')).toEqual(['C', 'B', 'A'])

    const many = Array.from({ length: 120 }, (_, index) => fact(`X${String(index).padStart(3, '0')}`, 1000 - index))
    const page = assembleDirectory(many, { ...options, limit: 50, offset: 100 }).page

    expect(page.total).toBe(120)
    expect(page.rows).toHaveLength(20)
    expect(page.hasMore).toBe(false)
    expect(assembleDirectory(many, options).page.hasMore).toBe(true)
  })

  it('carries no gross profit nor cost', () => {
    const output = JSON.stringify(assembleDirectory(customers, options))

    expect(output).not.toMatch(/grossProfit|gross_profit|margin|cost/i)
  })
})

describe('CU-001 series of 24 months', () => {
  it('a month without sales is missing data (null), never 0', () => {
    const series = buildCustomerSeries('2026-11', [
      { period: '2026-11', revenue: 100, grossProfit: 25, costHidden: false, documents: 2, products: 3, brands: 1 },
    ])

    expect(series).toHaveLength(24)
    expect(series.at(-1)).toMatchObject({ period: '2026-11', hasSales: true, revenue: 100, grossProfit: 25, margin: 0.25 })
    expect(series[0]).toEqual({
      period: '2024-12', hasSales: false, revenue: null, grossProfit: null, margin: null, costHidden: false, documents: null, products: null, brands: null,
    })
  })

  it('the profit hidden (no cost access to a brand of the month) is null with costHidden, never 0 and never a partial sum', () => {
    const [month] = buildCustomerSeries('2026-11', [
      { period: '2026-11', revenue: 100, grossProfit: null, costHidden: true, documents: 1, products: 1, brands: 2 },
    ]).slice(-1)

    expect(month).toMatchObject({ revenue: 100, grossProfit: null, margin: null, costHidden: true })
  })

  it('the cost is visible only when it is for EVERY brand of the row', () => {
    const scope = { mode: 'assigned', brandKeys: ['UNVUNIVIEW'] }

    expect(costVisibleForBrands(scope, ['UNVUNIVIEW'])).toBe(true)
    expect(costVisibleForBrands(scope, ['UNVUNIVIEW', 'ZKTECO'])).toBe(false)
    expect(costVisibleForBrands({ mode: 'all' }, ['A', 'B'])).toBe(true)
    expect(costVisibleForBrands({ mode: 'none' }, ['A'])).toBe(false)
    expect(costVisibleForBrands({ mode: 'all' }, [])).toBe(false)
  })
})

describe('CU-001 signals (per customer x brand, impact in $)', () => {
  const labels = new Map([['UNVUNIVIEW', 'UNV (UNIVIEW)'], ['ZKTECO', 'ZKTECO'], ['HIKVISION', 'HIKVISION']])
  const input = (overrides: Record<string, unknown> = {}) => ({
    customerId: 'C-1',
    period: '2026-11',
    declineEvaluable: true,
    labels,
    pairs: [],
    leftBrands: [],
    leftProducts: [],
    growth: [],
    loss: WINDOWS.loss,
    ...overrides,
  })
  const driver = (overrides: Record<string, unknown> = {}) => ({
    customerId: 'C-1', revenue: 5000, previousRevenue: 3000, documents: 3, projectDocuments: 0, activeMonths: 4,
    lastPreviousSale: '2026-10-15', firstSale: '2025-01-10', ...overrides,
  })

  it('brands the customer left: the "por recuperar" rule, impact = revenue of the base month', () => {
    const [signal] = buildCustomerSignals(input({
      leftBrands: [{ brandKey: 'ZKTECO', baseRevenue: 12000, avgMonthlyRevenue: 6000, lastSaleDate: '2026-08-20' }],
    }))

    expect(signal).toMatchObject({ kind: 'left_brand', category: 'risk', brandKey: 'ZKTECO', impact: 12000, ruleCode: 'customer.left-brand' })
    expect(signal.create).toMatchObject({
      brandId: 'ZKTECO', periodId: '2026-11', origin: 'rule', originRuleCode: 'customer.left-brand',
      originEntityType: 'customer', originEntityId: 'C-1', metricKind: 'revenue', horizon: 'short',
    })
    expect(signal.detail).toContain('2 meses completos')
  })

  it('decline: -15 % or worse in a brand, from business day 10, impact = the drop', () => {
    const pairs = [
      { brandKey: 'UNVUNIVIEW', revenue: 8000, previousRevenue: 10000, excluded: false },
      { brandKey: 'ZKTECO', revenue: 8500, previousRevenue: 10000, excluded: false },
      { brandKey: 'HIKVISION', revenue: 8501, previousRevenue: 10000, excluded: false },
    ]
    const signals = buildCustomerSignals(input({ pairs }))

    expect(signals.map((signal: { id: string }) => signal.id)).toEqual(['decline:UNVUNIVIEW', 'decline:ZKTECO'])
    expect(signals[0]).toMatchObject({ impact: 2000, evidence: { threshold: -0.15 } })
    expect(buildCustomerSignals(input({ pairs, declineEvaluable: false }))).toEqual([])
  })

  it('a brand that was left is not also reported as a decline', () => {
    const signals = buildCustomerSignals(input({
      pairs: [{ brandKey: 'ZKTECO', revenue: 0, previousRevenue: 9000, excluded: false }],
      leftBrands: [{ brandKey: 'ZKTECO', baseRevenue: 9000, avgMonthlyRevenue: 9000, lastSaleDate: '2026-08-20' }],
    }))

    expect(signals.map((signal: { kind: string }) => signal.kind)).toEqual(['left_brand'])
  })

  it('products the customer left, per brand, only the ones of at least $1,000; impact = their base revenue', () => {
    const signals = buildCustomerSignals(input({
      leftProducts: [
        { brandKey: 'ZKTECO', itemKey: 'A', itemCode: 'PROD-A', model: 'MA', baseRevenue: 3000 },
        { brandKey: 'ZKTECO', itemKey: 'B', itemCode: 'PROD-B', model: null, baseRevenue: 1000 },
        { brandKey: 'ZKTECO', itemKey: 'C', itemCode: 'PROD-C', model: null, baseRevenue: 999 },
        { brandKey: 'UNVUNIVIEW', itemKey: 'D', itemCode: 'PROD-D', model: null, baseRevenue: 500 },
      ],
    }))

    expect(signals).toHaveLength(1)
    expect(signals[0]).toMatchObject({ kind: 'left_products', brandKey: 'ZKTECO', impact: 4000 })
    expect(signals[0].evidence.count).toBe(2)
  })

  it('"crece en una marca" (opportunity): an increase of at least $1,000, from business day 10, with the profile of the drivers', () => {
    const [signal] = buildCustomerSignals(input({ growth: [{ brandKey: 'UNVUNIVIEW', customer: driver() }] }))

    expect(signal).toMatchObject({ kind: 'grows_in_brand', category: 'opportunity', brandKey: 'UNVUNIVIEW', impact: 2000 })
    expect(signal.profile).toMatchObject({ code: 'recurrent', label: 'Recurrente' })
    expect(signal.create.horizon).toBe('medium')
    // Below the minimum, or before the day 10: nothing.
    expect(buildCustomerSignals(input({ growth: [{ brandKey: 'UNVUNIVIEW', customer: driver({ revenue: 3999 }) }] }))).toEqual([])
    expect(buildCustomerSignals(input({ declineEvaluable: false, growth: [{ brandKey: 'UNVUNIVIEW', customer: driver() }] }))).toEqual([])
  })

  it('the profile is the one of the drivers: Nuevo, Recuperado, Recurrente or Ocasional', () => {
    const profile = (customer: Record<string, unknown>) =>
      buildCustomerSignals(input({ growth: [{ brandKey: 'ZKTECO', customer: driver(customer) }] }))[0].profile.code

    expect(profile({ firstSale: '2026-11-03', lastPreviousSale: null, activeMonths: 0 })).toBe('new')
    expect(profile({ lastPreviousSale: '2026-03-10', activeMonths: 1 })).toBe('recovered')
    expect(profile({ activeMonths: 3 })).toBe('recurrent')
    expect(profile({ activeMonths: 2 })).toBe('occasional')
  })

  it('an excluded pair gives no signal of any kind', () => {
    const excluded = { brandKey: 'ZKTECO', revenue: 100, previousRevenue: 10000, excluded: true }
    const signals = buildCustomerSignals(input({
      pairs: [excluded],
      leftBrands: [{ brandKey: 'ZKTECO', baseRevenue: 5000, avgMonthlyRevenue: 5000, lastSaleDate: '2026-08-20' }],
      leftProducts: [{ brandKey: 'ZKTECO', itemKey: 'A', itemCode: 'A', model: null, baseRevenue: 5000 }],
      growth: [{ brandKey: 'ZKTECO', customer: driver() }],
    }))

    expect(signals).toEqual([])
  })

  it('risks first (largest impact), then the opportunities', () => {
    const signals = buildCustomerSignals(input({
      pairs: [{ brandKey: 'UNVUNIVIEW', revenue: 5000, previousRevenue: 9000, excluded: false }],
      leftBrands: [{ brandKey: 'ZKTECO', baseRevenue: 12000, avgMonthlyRevenue: 6000, lastSaleDate: '2026-08-20' }],
      growth: [{ brandKey: 'HIKVISION', customer: driver({ revenue: 50000, previousRevenue: 10000 }) }],
    }))

    expect(signals.map((signal: { kind: string }) => signal.kind)).toEqual(['left_brand', 'decline', 'grows_in_brand'])
  })
})

describe('CU-001B-HOTFIX2 the minimum amount: what it leaves out, and the signals of the ficha', () => {
  const base = { excluded: false, toRecover: false, toRecoverRevenue: 0, currentRows: 2, revenue: 10000, previousRevenue: 10000, declineEvaluable: true }

  it('the measure of what the minimum leaves out: por recuperar under $1,000 and a drop of -15 % or worse under $1,000', () => {
    expect(belowMinimumOf({ ...base, toRecover: true, toRecoverRevenue: 400, currentRows: 0, revenue: 0 })).toBe('to_recover')
    expect(belowMinimumOf({ ...base, toRecover: true, toRecoverRevenue: 1000, currentRows: 0, revenue: 0 })).toBeNull()
    expect(belowMinimumOf({ ...base, previousRevenue: 900, revenue: 500 })).toBe('decline')
    expect(belowMinimumOf({ ...base, revenue: 8000 })).toBeNull()
    expect(belowMinimumOf({ ...base, previousRevenue: 900, revenue: 500, declineEvaluable: false })).toBeNull()
    expect(belowMinimumOf({ ...base, previousRevenue: 900, revenue: 500, excluded: true })).toBeNull()
  })

  it('the indicator separates the ones that count, the ones the minimum leaves out and the idle ones', () => {
    const rows = [
      fact('BACK', 0, { toRecover: true, toRecoverRevenue: 5000 }),
      fact('BACKSMALL', 0, { toRecover: true, toRecoverRevenue: 400 }),
      fact('FALLS', 5000, { previousRevenue: 10000 }),
      fact('FALLSSMALL', 500, { previousRevenue: 900 }),
    ]
    const { kpis } = assembleDirectory(rows, { windows: WINDOWS, declineEvaluable: true })

    expect(kpis.attentionByReason).toEqual({ to_recover: 1, decline: 1 })
    expect(kpis.belowMinimum).toEqual({ to_recover: 1, decline: 1 })
    expect(kpis.attentionCustomers).toBe(2)
  })

  const pair = (brandKey: string, revenue: number, previousRevenue: number) => ({ brandKey, revenue, previousRevenue, currentRows: 1, previousRows: 1, excluded: false })
  const signalsOf = (overrides: Record<string, unknown>) => buildCustomerSignals({
    customerId: 'C-1', period: '2026-11', declineEvaluable: true, labels: new Map([['A', 'A'], ['B', 'B']]),
    pairs: [], leftBrands: [], leftProducts: [], growth: [], loss: { baseFrom: '2026-08' },
    ...overrides,
  } as never)

  it('the signals use the same minimum: "dejó de comprar una marca" needs a base sale of $1,000 and the drop a fall of $1,000', () => {
    const left = (baseRevenue: number) => signalsOf({ leftBrands: [{ brandKey: 'A', baseRevenue, avgMonthlyRevenue: null, lastSaleDate: '2026-08-10' }] }).map((signal: { kind: string }) => signal.kind)

    expect(left(999)).toEqual([])
    expect(left(1000)).toEqual(['left_brand'])

    const drop = (revenue: number, previousRevenue: number) => signalsOf({ pairs: [pair('B', revenue, previousRevenue)] }).map((signal: { kind: string }) => signal.kind)

    expect(drop(4000, 5000)).toEqual(['decline'])
    expect(drop(4001, 5000)).toEqual([])
    // -50 % but only $400 less.
    expect(drop(400, 800)).toEqual([])
  })
})
