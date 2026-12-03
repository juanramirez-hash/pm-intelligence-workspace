// MB-002: the single rule of the month close (forecastRules.js), pure.

import { describe, expect, it } from 'vitest'

import {
  FORECAST_RULES,
  coefficientOfVariation,
  computeClose,
  confidenceLevel,
  confidenceScore,
  pipelineContribution,
  scenarioSpread,
  stageProbability,
  sumComponents,
} from '../../server/services/forecastRules.js'

import {
  closePace,
  quotaPace,
} from '../../server/services/myDayRules.js'

const OPEN = { elapsed: 18, total: 20, remaining: 2 }

const BELDEN = {
  actual: { transactional: 3_600_000, project: 400_000, transactionalGrossProfit: 720_000, projectGrossProfit: 60_000 },
  workingDays: OPEN,
  periodStatus: 'open',
  pipeline: { raw: 1_000_000, weighted: 800_000 },
  target: 5_000_000,
  spread: 0.1,
}

describe('MB-002 fixed probability by stage (decision of Juan, explicit and versioned)', () => {
  it('06 = 80 % and 05 = 60 %; nothing else has a probability', () => {
    expect(FORECAST_RULES.stageProbabilities).toEqual({ '05': 0.6, '06': 0.8 })
    expect(stageProbability('06')).toBe(0.8)
    expect(stageProbability('05')).toBe(0.6)

    for (const status of ['01', '02', '03', '04', '07', '08', 'unknown', '', undefined]) {
      expect(stageProbability(status as string), String(status)).toBeNull()
    }
  })

  it('the rules are frozen: nobody edits a probability at runtime', () => {
    expect(Object.isFrozen(FORECAST_RULES)).toBe(true)
    expect(Object.isFrozen(FORECAST_RULES.stageProbabilities)).toBe(true)
    expect(Object.isFrozen(FORECAST_RULES.confidence)).toBe(true)
    expect(Object.isFrozen(FORECAST_RULES.spread)).toBe(true)
    expect(FORECAST_RULES.matureStatusCodes).toEqual(['05', '06'])
    expect(FORECAST_RULES.opportunityStatusCodes).toEqual(['03', '04'])
    expect(FORECAST_RULES.projectsStaleAfterDays).toBe(7)
  })

  it('the probability of the file (closing_probability) is not an input of the pipeline', () => {
    const base = { amountToClose: 1000, rate: 20, statusCode: '06' }

    expect(pipelineContribution({ ...base, closingProbability: 0.1 } as never).weightedMxn)
      .toBe(pipelineContribution({ ...base, closingProbability: 1 } as never).weightedMxn)
    expect(pipelineContribution(base).weightedMxn).toBe(1000 * 20 * 0.8)
  })
})

describe('MB-002 pipeline of one project', () => {
  it('Monto por cerrar x exchange rate x the probability of the stage', () => {
    expect(pipelineContribution({ amountToClose: 50_000, rate: 18.5, statusCode: '06' })).toMatchObject({
      status: 'included',
      probability: 0.8,
      amountMxn: 925_000,
      netMxn: 925_000,
      weightedMxn: 740_000,
    })
    expect(pipelineContribution({ amountToClose: 50_000, rate: 18.5, statusCode: '05' }).weightedMxn).toBe(555_000)
    // MXN needs rate 1.
    expect(pipelineContribution({ amountToClose: 100_000, rate: 1, statusCode: '05' }).weightedMxn).toBe(60_000)
  })

  it('takes out what the project billed after the last import (already in the real sales), minimum 0', () => {
    const partial = pipelineContribution({ amountToClose: 10_000, rate: 20, billedAfterImport: 50_000, statusCode: '06' })

    expect(partial).toMatchObject({ amountMxn: 200_000, billedMxn: 50_000, netMxn: 150_000, weightedMxn: 120_000 })

    const over = pipelineContribution({ amountToClose: 10_000, rate: 20, billedAfterImport: 900_000, statusCode: '06' })

    expect(over).toMatchObject({ netMxn: 0, weightedMxn: 0, status: 'included' })
  })

  it('without a rate or with an invalid amount nothing is added, and it says why', () => {
    expect(pipelineContribution({ amountToClose: 1000, rate: null, statusCode: '06' })).toMatchObject({ status: 'missing-rate', weightedMxn: 0, netMxn: 0 })
    expect(pipelineContribution({ amountToClose: 1000, rate: 0, statusCode: '06' }).status).toBe('missing-rate')
    expect(pipelineContribution({ amountToClose: 0, rate: 20, statusCode: '06' }).status).toBe('invalid-amount')
    expect(pipelineContribution({ amountToClose: null, rate: 20, statusCode: '06' }).status).toBe('invalid-amount')
    expect(pipelineContribution({ amountToClose: -5, rate: 20, statusCode: '06' }).status).toBe('invalid-amount')
    // A stage without probability (03, 04) never weighs in.
    expect(pipelineContribution({ amountToClose: 1000, rate: 20, statusCode: '04' })).toMatchObject({ status: 'no-probability', weightedMxn: 0 })
  })
})

describe('MB-002 the close of the month', () => {
  it('real sales + transactional pace x remaining days + weighted pipeline', () => {
    const result = computeClose(BELDEN)

    // Real: 3.6 M transactional + 0.4 M projects. Pace: 3.6 M / 18 x 2 = 400 k.
    expect(result.revenue).toBe(4_000_000)
    expect(result.dailyPace).toBeCloseTo(200_000, 6)
    expect(result.paceRemaining).toBeCloseTo(400_000, 6)
    expect(result.pipelineWeighted).toBe(800_000)
    expect(result.close).toBeCloseTo(5_200_000, 6)
    expect(result.attainment).toBeCloseTo(1.04, 10)
  })

  it('the pace uses only the TRANSACTIONAL sales: billed projects are not extrapolated', () => {
    const withProject = computeClose(BELDEN)
    const moreProject = computeClose({ ...BELDEN, actual: { ...BELDEN.actual, project: 1_400_000 } })

    expect(moreProject.paceRemaining).toBe(withProject.paceRemaining)
    // Each peso of project billing counts once, as real sales.
    expect(moreProject.close! - withProject.close!).toBeCloseTo(1_000_000, 6)
  })

  it('a closed month, or an open one with no business days remaining, closes at the real sales and nothing more', () => {
    const closed = computeClose({ ...BELDEN, periodStatus: 'closed', workingDays: { elapsed: 20, total: 20, remaining: 0 } })
    const lastDay = computeClose({ ...BELDEN, workingDays: { elapsed: 20, total: 20, remaining: 0 } })

    for (const result of [closed, lastDay]) {
      expect(result.close).toBe(4_000_000)
      expect(result.paceRemaining).toBe(0)
      expect(result.pipelineWeighted).toBe(0)
      expect(result.pipelineRaw).toBe(0)
      expect(result.neededDaily).toBeNull()
      expect(result.neededDailyStatus).toBe('closed')
      expect(result.scenarios.conservative.revenue).toBe(4_000_000)
      expect(result.scenarios.accelerated.revenue).toBe(4_000_000)
    }
  })

  it('before the first business day there is no pace: the close is missing, never inferred', () => {
    const result = computeClose({ ...BELDEN, workingDays: { elapsed: 0, total: 20, remaining: 20 } })

    expect(result.close).toBeNull()
    expect(result.attainment).toBeNull()
    expect(result.gap).toBeNull()
    expect(result.scenarios.expected.revenue).toBeNull()
    expect(result.grossProfit.projected).toBeNull()
    expect(computeClose({ ...BELDEN, periodStatus: 'after-cutoff' }).close).toBeNull()
  })

  it('gap = quota - close (0 when reached); the daily sales needed are (quota - real sales) / remaining days, NOT net of the pipeline', () => {
    const short = computeClose({ ...BELDEN, target: 6_000_000 })

    expect(short.gap).toBeCloseTo(800_000, 6)
    // MB-002-HOTFIX1: the weighted projects are not subtracted from the daily number.
    expect(short.neededDaily).toBe(1_000_000)
    expect(short.neededDailyStatus).toBe('needed')
    expect(short.attainment).toBeCloseTo(5_200_000 / 6_000_000, 10)

    // The close covers the quota (gap 0) but the real sales do not: the daily number is still the total needed.
    const covered = computeClose({ ...BELDEN, target: 4_500_000 })

    expect(covered.gap).toBe(0)
    expect(covered.neededDaily).toBe(250_000)

    const reached = computeClose({ ...BELDEN, target: 4_000_000 })

    expect(reached.neededDaily).toBe(0)
    expect(reached.neededDailyStatus).toBe('reached')
  })

  it('without a quota there is no attainment, gap or daily sales needed (missing, not 0)', () => {
    for (const target of [null, 0]) {
      const result = computeClose({ ...BELDEN, target })

      expect(result.attainment).toBeNull()
      expect(result.gap).toBeNull()
      expect(result.neededDaily).toBeNull()
      expect(result.close).not.toBeNull()
    }
  })

  it('scenarios move only what has not happened: pace x remaining + weighted pipeline', () => {
    const result = computeClose(BELDEN)
    const unrealized = 400_000 + 800_000

    expect(result.scenarios.expected.revenue).toBeCloseTo(4_000_000 + unrealized, 6)
    expect(result.scenarios.conservative.revenue).toBeCloseTo(4_000_000 + unrealized * 0.9, 6)
    expect(result.scenarios.accelerated.revenue).toBeCloseTo(4_000_000 + unrealized * 1.1, 6)
    // The real sales are never scaled: with no spread all three are equal.
    const flat = computeClose({ ...BELDEN, spread: 0 })

    expect(flat.scenarios.conservative.revenue).toBe(flat.scenarios.accelerated.revenue)
    expect(result.scenarios.conservative.attainment).toBeCloseTo(result.scenarios.conservative.revenue! / 5_000_000, 10)
  })

  it('gross profit: real + transactional pace; the pipeline adds none', () => {
    const result = computeClose(BELDEN)

    // Real GP 780 k; pace 720 k / 18 x 2 = 80 k.
    expect(result.grossProfit.actual).toBe(780_000)
    expect(result.grossProfit.projected).toBeCloseTo(860_000, 6)
  })

  it('the close of a portfolio is the sum of its brands (the rule is linear)', () => {
    const a = computeClose(BELDEN)
    const b = computeClose({
      ...BELDEN,
      actual: { transactional: 900_000, project: 0, transactionalGrossProfit: 90_000, projectGrossProfit: 0 },
      pipeline: { raw: 0, weighted: 0 },
      target: 1_000_000,
    })
    const summed = sumComponents([a, b])
    const portfolio = computeClose({
      actual: { ...summed.actual, transactionalGrossProfit: 810_000, projectGrossProfit: 60_000 },
      workingDays: OPEN,
      periodStatus: 'open',
      pipeline: summed.pipeline,
      target: 6_000_000,
      spread: 0.1,
    })

    expect(portfolio.close).toBeCloseTo(a.close! + b.close!, 6)
  })
})

describe('MB-002 closePace (Mi día) uses the close, not the pace of the total sales', () => {
  it('projected close, attainment, gap and daily gap come from the close', () => {
    const forecast = computeClose({ ...BELDEN, target: 6_000_000 })
    const pace = closePace(4_000_000, 6_000_000, forecast)

    expect(pace.attainment).toBeCloseTo(4_000_000 / 6_000_000, 10)
    expect(pace.projectedRevenue).toBe(forecast.close)
    expect(pace.projectedAttainment).toBe(forecast.attainment)
    expect(pace.gap).toBe(forecast.gap)
    expect(pace.dailyGap).toBe(forecast.neededDaily)
  })

  it('differs from the old pace of the total sales (4 M / 18 x 20) when there is pipeline or project billing', () => {
    const forecast = computeClose(BELDEN)
    const old = quotaPace(4_000_000, 5_000_000, { elapsed: 18, total: 20, remaining: 2, holidaysExcluded: true }, 'open')

    expect(old.projectedRevenue).toBeCloseTo((4_000_000 / 18) * 20, 6)
    expect(closePace(4_000_000, 5_000_000, forecast).projectedRevenue).not.toBeCloseTo(old.projectedRevenue!, 0)
  })

  it('without a quota the quota fields stay null', () => {
    const pace = closePace(4_000_000, null, computeClose({ ...BELDEN, target: null }))

    expect(pace).toMatchObject({ attainment: null, gap: null, projectedAttainment: null, dailyGap: null })
    expect(pace.projectedRevenue).not.toBeNull()
  })
})

describe('MB-002 confidence and spread (the previous engine rule, kept)', () => {
  it('coefficient of variation: null with fewer than 2 values, 0 when all are 0', () => {
    expect(coefficientOfVariation([100])).toBeNull()
    expect(coefficientOfVariation([0, 0, 0])).toBe(0)
    expect(coefficientOfVariation([100, 100, 100])).toBe(0)
    expect(coefficientOfVariation([100, 300])).toBe(0.5)
    expect(coefficientOfVariation([-5, 5])).toBeNull()
  })

  it('score: 5 points per closed period (max 30) + 10 consecutive + 20 pace + progress (max 15) + 10 seasonal + stability (max 15)', () => {
    const full = confidenceScore({ historyPeriods: 6, consecutive: true, elapsed: 18, total: 20, hasSeasonalReference: true, variation: 0 })

    // 30 + 10 + 20 + 13.5 + 10 + 15
    expect(full).toBe(98.5)
    expect(confidenceLevel(full)).toBe('high')

    const poor = confidenceScore({ historyPeriods: 2, consecutive: false, elapsed: 0, total: 20, hasSeasonalReference: false, variation: null })

    expect(poor).toBe(10)
    expect(confidenceLevel(poor)).toBe('low')
    expect(confidenceLevel(60)).toBe('medium')
    expect(confidenceLevel(75)).toBe('high')
    expect(confidenceLevel(49.9)).toBe('low')
  })

  it('spread: 5 / 10 / 15 % by confidence plus volatility (max 5 points), kept between 5 and 20 %', () => {
    expect(scenarioSpread({ closed: false, level: 'high', variation: 0 })).toBe(0.05)
    expect(scenarioSpread({ closed: false, level: 'medium', variation: 0 })).toBe(0.1)
    expect(scenarioSpread({ closed: false, level: 'low', variation: 0 })).toBe(0.15)
    // Volatility 0.2 x 0.15 = 0.03.
    expect(scenarioSpread({ closed: false, level: 'medium', variation: 0.2 })).toBe(0.13)
    // Volatility is capped at 5 points.
    expect(scenarioSpread({ closed: false, level: 'low', variation: 2 })).toBe(0.2)
    // Unknown volatility uses 0.1 x 0.15.
    expect(scenarioSpread({ closed: false, level: 'high', variation: null })).toBe(0.065)
    expect(scenarioSpread({ closed: false, level: 'high', variation: 0 })).toBeGreaterThanOrEqual(0.05)
    expect(scenarioSpread({ closed: true, level: 'low', variation: 1 })).toBe(0)
  })
})
