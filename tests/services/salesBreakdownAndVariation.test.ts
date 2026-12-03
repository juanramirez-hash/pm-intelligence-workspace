// MB-002-HOTFIX2: two reading adjustments (no new rules).
//  1. The sales breakdown: "día a día" + "proyectos facturados" = the displayed sales, to the peso, from ONE function
//     (forecastRules.salesBreakdown); without project invoices there is no breakdown line.
//  2. The variation of an open month is "—" before business day 10 (the same constant and function as the "caída"
//     rule: brandRules.declineEvaluation) in Mi día, Marcas, the brand page and Clientes; closed months and day 10
//     onwards are unchanged.

import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { declineEvaluation } from '../../server/services/brandRules.js'
import { buildMonthStatus } from '../../server/services/brandIntelligenceRules.js'
import { EMPTY_CALENDAR } from '../../server/services/businessCalendar.js'
import { assembleDirectory, customerWindows, shownVariation } from '../../server/services/customerRules.js'
import { computeClose, salesBreakdown } from '../../server/services/forecastRules.js'
import { buildMyDayBrands, buildMyDayPortfolio, resolvePeriodWindow } from '../../server/services/myDayRules.js'

const metrics = (revenue: number) => ({ revenue, grossProfit: 0, quantity: 1, documents: 1, customers: 1, products: 1 })

function closeOf(transactional: number, project: number, window: ReturnType<typeof resolvePeriodWindow>) {
  return computeClose({
    actual: { transactional, project },
    workingDays: window.workingDays,
    periodStatus: window.periodStatus,
    pipeline: { raw: 0, weighted: 0 },
    target: null,
  })
}

describe('MB-002-HOTFIX2 the sales breakdown is ONE function and adds up to the peso', () => {
  it('daily + projects = the displayed sales, whatever the decimals', () => {
    for (const [revenue, project] of [
      [4_263_902, 1_263_902],
      [1234.5, 100.4],
      [999_999.49, 333_333.33],
      [10_000.5, 10_000.5],
      [0.4, 0.2],
    ]) {
      const result = salesBreakdown({ revenue, project })

      expect(result.revenue).toBe(Math.round(revenue))
      expect(result.daily + result.projects, `${revenue} / ${project}`).toBe(Math.round(revenue))
      expect(Number.isInteger(result.daily) && Number.isInteger(result.projects)).toBe(true)
    }
  })

  it('the numbers of today: 4,263,902 of sales with 1,263,902 of project invoices', () => {
    expect(salesBreakdown({ revenue: 4_263_902, project: 1_263_902 })).toEqual({
      revenue: 4_263_902,
      daily: 3_000_000,
      projects: 1_263_902,
      hasProjects: true,
    })
  })

  it('without project invoices (0, null, missing) there is no line', () => {
    for (const project of [0, null, undefined, 0.3, -50]) {
      expect(salesBreakdown({ revenue: 5000, project }), String(project)).toMatchObject({ projects: 0, daily: 5000, hasProjects: false })
    }
  })

  it('projects never exceed the sales (a credit note month cannot show a negative day by day)', () => {
    expect(salesBreakdown({ revenue: 1000, project: 4000 })).toMatchObject({ projects: 1000, daily: 0 })
    expect(salesBreakdown({ revenue: -200, project: 50 })).toMatchObject({ projects: 0, hasProjects: false })
  })
})

describe('MB-002-HOTFIX2 every screen takes the breakdown from the close it already has', () => {
  const window = resolvePeriodWindow('2026-12', '2026-12-02', EMPTY_CALENDAR)
  const base = {
    window,
    brands: [{ brandKey: 'A', brandLabel: 'A' }, { brandKey: 'B', brandLabel: 'B' }],
    current: new Map([['A', metrics(4_263_902)], ['B', metrics(500_000)]]),
    previous: new Map([['A', metrics(1000)], ['B', metrics(1000)]]),
    targets: new Map(),
    activeBeforePrevious: new Set(['A', 'B']),
    lostCustomers: new Map(),
  }

  it('Mi día / Marcas / brand page rows: the breakdown adds up to the sales shown; a brand without projects has no line', () => {
    const forecasts = new Map([['A', closeOf(3_000_000, 1_263_902, window)], ['B', closeOf(500_000, 0, window)]])
    const [rowA, rowB] = buildMyDayBrands({ ...base, forecasts })

    expect(rowA.salesBreakdown).toEqual({ revenue: 4_263_902, daily: 3_000_000, projects: 1_263_902, hasProjects: true })
    expect(rowA.salesBreakdown.daily + rowA.salesBreakdown.projects).toBe(rowA.revenue)
    expect(rowB.salesBreakdown).toMatchObject({ projects: 0, hasProjects: false })
  })

  it('without the close of the month there is no breakdown (null), never an invented one', () => {
    expect(buildMyDayBrands(base)[0].salesBreakdown).toBeNull()
  })

  it('the portfolio (Mis marcas / Todas): its breakdown is the one of its own close', () => {
    const forecasts = new Map([['A', closeOf(3_000_000, 1_263_902, window)], ['B', closeOf(500_000, 0, window)]])
    const brands = buildMyDayBrands({ ...base, forecasts })
    const portfolio = buildMyDayPortfolio(brands, window, closeOf(3_500_000, 1_263_902, window))

    expect(portfolio.revenue).toBe(4_763_902)
    expect(portfolio.salesBreakdown).toEqual({ revenue: 4_763_902, daily: 3_500_000, projects: 1_263_902, hasProjects: true })
  })

  it('Inteligencia, compliance of the month: open and closed carry it; no project invoices, no line', () => {
    const forecast = { revenue: 4_263_902, project: 1_263_902, target: 5_000_000, close: 5_100_000, attainment: 1.02, gap: 0, neededDaily: 0, neededDailyStatus: 'reached', scenarios: null }

    expect(buildMonthStatus({ periodStatus: 'open', forecast }).salesBreakdown).toMatchObject({ daily: 3_000_000, projects: 1_263_902, hasProjects: true })
    expect(buildMonthStatus({ periodStatus: 'closed', forecast }).salesBreakdown).toMatchObject({ projects: 1_263_902 })
    expect(buildMonthStatus({ periodStatus: 'open', forecast: { ...forecast, project: 0 } }).salesBreakdown).toMatchObject({ hasProjects: false })
  })

  it('the rule is written once: the routes and rules call salesBreakdown, nobody subtracts by hand', () => {
    const read = (file: string) => readFileSync(file, 'utf8')

    expect(read('server/services/forecastRules.js').match(/export function salesBreakdown\(/g)).toHaveLength(1)
    expect(read('server/services/myDayRules.js')).toContain('salesBreakdown({')
    expect(read('server/services/brandIntelligenceRules.js')).toContain('salesBreakdown({')
  })
})

describe('MB-002-HOTFIX2 the variation waits for business day 10 of an open month', () => {
  // November 2026 starts on a Sunday: business day 1 = Mon 2, day 9 = Thu 12, day 10 = Fri 13.
  const rowsFor = (period: string, cutoff: string) => {
    const window = resolvePeriodWindow(period, cutoff, EMPTY_CALENDAR)
    const evaluation = declineEvaluation(window)
    const [row] = buildMyDayBrands({
      window,
      brands: [{ brandKey: 'A', brandLabel: 'A' }],
      current: new Map([['A', metrics(6000)]]),
      previous: new Map([['A', metrics(10_000)]]),
      targets: new Map(),
      activeBeforePrevious: new Set(['A']),
      lostCustomers: new Map(),
      declineEvaluable: evaluation.evaluable,
    })
    const portfolio = buildMyDayPortfolio([row], window, null, evaluation.evaluable)

    return { row, portfolio, evaluation }
  }

  it.each([
    ['day 1', '2026-11-02'],
    ['day 9', '2026-11-12'],
  ])('%s: "—" (null) in the column and no Crece/Cae, in the rows and in the portfolio', (_name, cutoff) => {
    const { row, portfolio, evaluation } = rowsFor('2026-11', cutoff)

    expect(evaluation.evaluable).toBe(false)
    expect(row).toMatchObject({ revenueVariation: null, revenueVariationPercentage: null, trendStatus: 'without_comparison' })
    expect(portfolio).toMatchObject({ revenueVariation: null, revenueVariationPercentage: null })
  })

  it('day 10: visible again (-40 %, Cae)', () => {
    const { row, portfolio, evaluation } = rowsFor('2026-11', '2026-11-13')

    expect(evaluation.evaluable).toBe(true)
    expect(row).toMatchObject({ revenueVariation: -4000, revenueVariationPercentage: -0.4, trendStatus: 'declining' })
    expect(portfolio).toMatchObject({ revenueVariation: -4000, revenueVariationPercentage: -0.4 })
  })

  it('a closed month: as always, from its first day of consultation', () => {
    const { row, evaluation } = rowsFor('2026-10', '2026-11-02')

    expect(evaluation.evaluable).toBe(true)
    expect(row).toMatchObject({ revenueVariation: -4000, revenueVariationPercentage: -0.4, trendStatus: 'declining' })
  })

  it('the constant is the same one of the "caída" rule (not a second number)', () => {
    const { evaluation } = rowsFor('2026-11', '2026-11-02')

    expect(evaluation.minWorkingDays).toBe(10)
    expect(readFileSync('server/services/myDayRules.js', 'utf8')).not.toMatch(/elapsed\s*(>=|<)\s*\d/)
  })
})

describe('MB-002-HOTFIX2 Clientes (CU-001): the same wait', () => {
  const fact = (customerId: string, revenue: number, previousRevenue: number) => ({
    customerId,
    salesName: customerId,
    masterName: customerId,
    revenue,
    previousRevenue,
    currentRows: 1,
    previousRows: 1,
    firstPeriod: '2025-01',
    lastSale: '2026-11-02',
    toRecover: false,
    excluded: false,
  })
  const facts = [fact('UP', 300, 100), fact('DOWN', 50, 400)]

  const directory = (cutoff: string, options: Record<string, unknown> = {}) => {
    const windows = customerWindows('2026-11', cutoff, EMPTY_CALENDAR)

    return assembleDirectory(facts, {
      windows,
      declineEvaluable: declineEvaluation(windows.window).evaluable,
      ...options,
    })
  }

  it.each([
    ['day 1', '2026-11-02'],
    ['day 9', '2026-11-12'],
  ])('%s: rows and indicator show "—"', (_name, cutoff) => {
    const { kpis, page } = directory(cutoff)

    expect(page.rows.every((row: { variation: unknown, variationPercentage: unknown }) => row.variation === null && row.variationPercentage === null)).toBe(true)
    expect(kpis).toMatchObject({ variation: null, variationPercentage: null })
    // The sales stay: only the comparison waits.
    expect(kpis.revenue).toBe(350)
    expect(page.rows.every((row: Record<string, unknown>) => !('rawVariation' in row))).toBe(true)
  })

  it('the growth / decline orders keep working with the real difference even if "—" is shown', () => {
    const ids = (sort: string) => directory('2026-11-02', { sort, limit: 10 }).page.rows.map((row: { customerId: string }) => row.customerId)

    expect(ids('growth')).toEqual(['UP', 'DOWN'])
    expect(ids('decline')).toEqual(['DOWN', 'UP'])
  })

  it('day 10 and a closed month: the variation is visible', () => {
    const open = directory('2026-11-13')
    const closed = assembleDirectory(facts, { windows: customerWindows('2026-10', '2026-11-13', EMPTY_CALENDAR), declineEvaluable: true })

    expect(open.page.rows.find((row: { customerId: string }) => row.customerId === 'UP')).toMatchObject({ variation: 200, variationPercentage: 2 })
    expect(open.kpis).toMatchObject({ variation: -150 })
    expect(closed.kpis.variation).toBe(-150)
  })

  it('shownVariation: the amount and the % together, or both null', () => {
    expect(shownVariation(60, 100, true)).toEqual({ variation: -40, variationPercentage: -0.4 })
    expect(shownVariation(60, 100, false)).toEqual({ variation: null, variationPercentage: null })
    expect(shownVariation(60, 100)).toEqual({ variation: -40, variationPercentage: -0.4 })
  })
})
