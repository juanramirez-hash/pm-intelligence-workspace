// EX-001-HOTFIX1: the ONE rule of the monthly target of a set of brands (brandRules.js),
// used by the brand page (a set of one) and by the portfolio. Pure function; the SQL that
// feeds it is checked in portfolioTargets.test.ts.

import { describe, expect, it } from 'vitest'

import {
  combineMonthTarget,
  targetAggregateOfBrand,
} from '../../server/services/brandRules.js'

// What the portfolio query sums for a month of several brands.
const aggregate = (overrides: Record<string, unknown> = {}) => ({
  brands: 2,
  revenue: 4000,
  grossProfit: 1400,
  maxMargin: 0.4,
  withRevenue: 2,
  withGrossProfit: 2,
  withMargin: 2,
  revenueBase: 4000,
  grossProfitBase: 1400,
  weightedMargin: 1400,
  ...overrides,
})

describe('EX-001-HOTFIX1 target of a set of ONE brand = the brand page', () => {
  it('returns the stored figures as they are, even when they do not agree with each other', () => {
    // Gross profit 300 over revenue 1200 would be 0.25; the stored margin is 0.2 and stays 0.2.
    expect(combineMonthTarget(targetAggregateOfBrand({ revenue: 1200, grossProfit: 300, grossMargin: 0.2 })))
      .toEqual({ revenue: 1200, grossProfit: 300, grossMargin: 0.2 })
  })

  it('a missing figure stays missing: null, never inferred', () => {
    expect(combineMonthTarget(targetAggregateOfBrand({ revenue: 1000, grossProfit: null, grossMargin: null })))
      .toEqual({ revenue: 1000, grossProfit: null, grossMargin: null })
    expect(combineMonthTarget(targetAggregateOfBrand({ revenue: null, grossProfit: null, grossMargin: 0.3 })))
      .toEqual({ revenue: null, grossProfit: null, grossMargin: 0.3 })
  })
})

describe('EX-001-HOTFIX1 target of several brands', () => {
  it('margin = sum(revenue target x margin target) / sum(revenue target): weighted, never averaged', () => {
    const result = combineMonthTarget(aggregate())

    expect(result.grossMargin).toBe(0.35)
    // The simple average of 0.2 and 0.4 would be 0.3: it is not used.
    expect(result.grossMargin).not.toBeCloseTo(0.3, 5)
  })

  it('gross profit target = the sum of the gross profit targets', () => {
    expect(combineMonthTarget(aggregate()).grossProfit).toBe(1400)
  })

  it('margin is null when a brand with a revenue target has no margin target', () => {
    expect(combineMonthTarget(aggregate({ withMargin: 1 })).grossMargin).toBeNull()
    // The gross profit target is a different figure: it stays while its own coverage is complete.
    expect(combineMonthTarget(aggregate({ withMargin: 1 })).grossProfit).toBe(1400)
  })

  it('gross profit target is null when a brand with a revenue target has no gross profit target', () => {
    const result = combineMonthTarget(aggregate({ withGrossProfit: 1, grossProfitBase: 1200 }))

    expect(result.grossProfit).toBeNull()
    expect(result.grossMargin).toBe(0.35)
  })

  it('without any brand with a revenue target there is no base: margin and gross profit are null', () => {
    expect(combineMonthTarget(aggregate({ withRevenue: 0, withGrossProfit: 0, withMargin: 0, revenueBase: null, grossProfitBase: null, weightedMargin: null })))
      .toMatchObject({ grossProfit: null, grossMargin: null })
  })

  it('the revenue target is the sum of the registered ones, as before', () => {
    expect(combineMonthTarget(aggregate({ revenue: 5300 })).revenue).toBe(5300)
    expect(combineMonthTarget(aggregate({ revenue: null })).revenue).toBeNull()
  })

  it('a revenue target of 0 does not count as a revenue target', () => {
    const zero = targetAggregateOfBrand({ revenue: 0, grossProfit: 50, grossMargin: 0.5 })

    expect(zero).toMatchObject({ withRevenue: 0, withGrossProfit: 0, withMargin: 0, revenueBase: 0, weightedMargin: 0 })
  })
})
