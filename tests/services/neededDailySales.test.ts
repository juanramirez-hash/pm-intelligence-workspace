// MB-002-HOTFIX1: "Venta diaria necesaria" = (cuota − venta real) ÷ días hábiles restantes, the TOTAL needed to
// reach 100 %. One function (forecastRules.neededDailySales); the weighted projects are NOT subtracted.

import { describe, expect, it } from 'vitest'

import { createBusinessCalendar } from '../../server/services/businessCalendar.js'
import {
  FORECAST_RULES,
  NEEDED_DAILY_STATUS_LABELS,
  computeClose,
  neededDailySales,
  sumComponents,
} from '../../server/services/forecastRules.js'
import { closePace, quotaPace, resolvePeriodWindow } from '../../server/services/myDayRules.js'
import { buildMonthStatus } from '../../server/services/brandIntelligenceRules.js'

const OPEN = { elapsed: 4, total: 23, remaining: 19 }

describe('MB-002-HOTFIX1 the rule with the numbers of today (Todas, December 2026)', () => {
  it('quota 53,678,862, real sales 4,263,902, 19 business days: 2,600,787 (to the peso)', () => {
    const result = neededDailySales({ target: 53_678_862, revenue: 4_263_902, workingDays: OPEN, periodStatus: 'open' })

    expect(result).toEqual({ amount: 2_600_787, status: 'needed' })
    // (53,678,862 - 4,263,902) / 19 = 2,600,787.36...
    expect((53_678_862 - 4_263_902) / 19).toBeCloseTo(2_600_787.37, 1)
  })

  it('rounds to the peso (never decimals)', () => {
    expect(neededDailySales({ target: 1000, revenue: 0, workingDays: { remaining: 3 }, periodStatus: 'open' }).amount).toBe(333)
    expect(neededDailySales({ target: 1000, revenue: 0, workingDays: { remaining: 7 }, periodStatus: 'open' }).amount).toBe(143)
    expect(Number.isInteger(neededDailySales({ target: 999.99, revenue: 12.5, workingDays: { remaining: 11 }, periodStatus: 'open' }).amount)).toBe(true)
  })

  it('a closed month: no number ("—"), also when the quota was reached', () => {
    expect(neededDailySales({ target: 1000, revenue: 400, workingDays: { remaining: 0 }, periodStatus: 'closed' })).toEqual({ amount: null, status: 'closed' })
    expect(neededDailySales({ target: 1000, revenue: 1500, workingDays: { remaining: 0 }, periodStatus: 'closed' })).toEqual({ amount: null, status: 'closed' })
  })

  it('an open month with no business day left is closed for this number', () => {
    expect(neededDailySales({ target: 1000, revenue: 400, workingDays: { remaining: 0 }, periodStatus: 'open' })).toEqual({ amount: null, status: 'closed' })
  })

  it('the quota already reached: $0 with "Cuota alcanzada"', () => {
    expect(neededDailySales({ target: 1000, revenue: 1000, workingDays: { remaining: 5 }, periodStatus: 'open' })).toEqual({ amount: 0, status: 'reached' })
    expect(neededDailySales({ target: 1000, revenue: 4000, workingDays: { remaining: 5 }, periodStatus: 'open' })).toEqual({ amount: 0, status: 'reached' })
    expect(NEEDED_DAILY_STATUS_LABELS.reached).toBe('Cuota alcanzada')
  })

  it('without a quota: no number', () => {
    for (const target of [null, undefined, 0, -5]) {
      expect(neededDailySales({ target, revenue: 400, workingDays: { remaining: 5 }, periodStatus: 'open' })).toEqual({ amount: null, status: 'no-target' })
    }
  })

  it('a month after the cutoff has nothing to judge', () => {
    expect(neededDailySales({ target: 1000, revenue: 0, workingDays: { remaining: 21 }, periodStatus: 'after-cutoff' })).toEqual({ amount: null, status: 'no-days' })
  })
})

describe('MB-002-HOTFIX1 the projects are NOT subtracted: the close does not change, the daily number does not look at the pipeline', () => {
  const brand = (weighted: number) => ({
    actual: { transactional: 3_000_000, project: 1_263_902, transactionalGrossProfit: 0, projectGrossProfit: 0 },
    workingDays: OPEN,
    periodStatus: 'open',
    pipeline: { raw: weighted / 0.7, weighted },
    target: 53_678_862,
    spread: 0.1,
  })

  it('with or without 27 M of weighted projects the daily number is the same', () => {
    const without = computeClose(brand(0))
    const withProjects = computeClose(brand(27_100_000))

    expect(withProjects.neededDaily).toBe(2_600_787)
    expect(without.neededDaily).toBe(2_600_787)
    // The close does include the pipeline (it did not change).
    expect(withProjects.close! - without.close!).toBeCloseTo(27_100_000, 6)
  })

  it('the close of the month is the same as before the hotfix (real + pace x remaining + weighted projects)', () => {
    const result = computeClose(brand(1_000_000))
    const pace = 3_000_000 / 4

    expect(result.close).toBeCloseTo(4_263_902 + pace * 19 + 1_000_000, 6)
    expect(result.gap).toBeCloseTo(53_678_862 - result.close!, 6)
  })

  it('before the first business day the close is missing but the daily number can still be told', () => {
    const result = computeClose({ ...brand(0), workingDays: { elapsed: 0, total: 23, remaining: 23 } })

    expect(result.close).toBeNull()
    expect(result.neededDaily).toBe(Math.round((53_678_862 - 4_263_902) / 23))
  })

  it('a portfolio is the sum of the brands: the daily number comes from its real sales and its total quota', () => {
    const sum = sumComponents([
      { transactional: 2_000_000, project: 500_000, pipelineWeighted: 5_000_000 },
      { transactional: 1_000_000, project: 763_902, pipelineWeighted: 22_100_000 },
    ])
    const portfolio = computeClose({ ...sum, workingDays: OPEN, periodStatus: 'open', target: 53_678_862 })

    expect(portfolio.revenue).toBe(4_263_902)
    expect(portfolio.neededDaily).toBe(2_600_787)
  })
})

describe('MB-002-HOTFIX1 every screen takes it from the same function', () => {
  const forecast = computeClose({
    actual: { transactional: 3_000_000, project: 1_263_902 },
    workingDays: OPEN,
    periodStatus: 'open',
    pipeline: { raw: 0, weighted: 27_100_000 },
    target: 53_678_862,
  })

  it('Mi día with the close (closePace) and without it (quotaPace) give the same number and status', () => {
    const withClose = closePace(4_263_902, 53_678_862, forecast)
    const withoutClose = quotaPace(4_263_902, 53_678_862, OPEN, 'open')

    expect(withClose.dailyGap).toBe(2_600_787)
    expect(withoutClose.dailyGap).toBe(2_600_787)
    expect(withClose.dailyGapStatus).toBe('needed')
    expect(withoutClose.dailyGapStatus).toBe('needed')
  })

  it('Mi día: no quota, quota reached and closed month', () => {
    expect(closePace(100, null, forecast)).toMatchObject({ dailyGap: null, dailyGapStatus: 'no-target' })
    expect(closePace(100, 90, computeClose({ actual: { transactional: 100, project: 0 }, workingDays: OPEN, periodStatus: 'open', pipeline: { raw: 0, weighted: 0 }, target: 90 })))
      .toMatchObject({ dailyGap: 0, dailyGapStatus: 'reached' })
    expect(quotaPace(100, 500, { elapsed: 21, total: 21, remaining: 0 }, 'closed')).toMatchObject({ dailyGap: null, dailyGapStatus: 'closed' })
  })

  it('the business days remaining are the ones of the calendar CAL-001 (a holiday is not a day)', () => {
    const calendar = createBusinessCalendar([{ date: '2026-12-25', type: 'official', description: 'Navidad' }])
    const window = resolvePeriodWindow('2026-12', '2026-12-02', calendar)
    const plain = resolvePeriodWindow('2026-12', '2026-12-02')

    expect(window.workingDays.remaining).toBe(plain.workingDays.remaining - 1)

    const needed = (days: { remaining: number }) => neededDailySales({ target: 53_678_862, revenue: 4_263_902, workingDays: days, periodStatus: 'open' }).amount!

    expect(needed(window.workingDays)).toBeGreaterThan(needed(plain.workingDays))
  })

  it('Inteligencia carries the number and its status', () => {
    const month = buildMonthStatus({
      periodStatus: 'open',
      forecast: { revenue: 4_263_902, target: 53_678_862, close: 57_038_970, attainment: 1.06, gap: 0, neededDaily: 2_600_787, neededDailyStatus: 'needed', scenarios: null },
    })

    expect(month).toMatchObject({ neededDaily: 2_600_787, neededDailyStatus: 'needed' })
  })

  it('the rule is written for the manager ("Cómo se calcula"): the total, with no projects subtracted', () => {
    expect(FORECAST_RULES.notes.neededDaily).toContain('(cuota − venta real) ÷ días hábiles restantes')
    expect(FORECAST_RULES.notes.neededDaily).toContain('No resta los proyectos por facturar')
    // The close keeps its version: the rule of the close did not change.
    expect(FORECAST_RULES.version).toBe('cierre-v1')
  })
})
