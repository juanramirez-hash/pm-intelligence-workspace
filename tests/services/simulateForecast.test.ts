// MB-002: the read-only simulation Juan runs in production before approving the
// close: the approximation of the old Pronóstico, the comparison and that it
// writes nothing.

import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import {
  buildComparison,
  linearProjection,
  oldTotalClose,
  oldTransactionalClose,
} from '../../server/scripts/simulateForecast.js'

describe('MB-002 simulation: the old Pronóstico, approximated', () => {
  it('linear projection of the next value, never below 0', () => {
    expect(linearProjection([100])).toBeNull()
    expect(linearProjection([100, 200, 300])).toBe(400)
    expect(linearProjection([300, 200, 100])).toBe(0)
    expect(linearProjection([50, 50, 50])).toBe(50)
  })

  it('a month that already has all its template days closes at the real transactional sales', () => {
    expect(oldTransactionalClose({ actual: 900, template: 20, weekdaysElapsed: 21, lookback: [1000], seasonal: 1000 }).close).toBe(900)
  })

  it('blends run rate, average, trend and seasonal with the weights 0.5 / 0.25 / 0.15 / 0.10', () => {
    const result = oldTransactionalClose({
      actual: 900,
      template: 20,
      weekdaysElapsed: 10,
      lookback: [1000, 1100, 1200, 1300],
      seasonal: 1500,
    })
    // Run rate 900 x 20 / 10 = 1,800; average 1,150; trend 1,400; seasonal 1,500.
    const expected = 1800 * 0.5 + 1150 * 0.25 + 1400 * 0.15 + 1500 * 0.1

    expect(result.close).toBeCloseTo(expected, 6)
  })

  it('normalizes the weights over the methods that exist and never goes below the real sales', () => {
    // No template: no run rate. Average and seasonal only (0.25 / 0.10).
    const result = oldTransactionalClose({ actual: 5000, template: null, weekdaysElapsed: 10, lookback: [1000, 1000], seasonal: 2000 })

    expect(result.close).toBe(5000)

    const normalized = oldTransactionalClose({ actual: 100, template: null, weekdaysElapsed: 10, lookback: [1000, 1000], seasonal: 2000 })

    expect(normalized.close).toBeCloseTo((1000 * 0.25 + 1000 * 0.15 + 2000 * 0.1) / 0.5, 6)
    expect(oldTransactionalClose({ actual: 100, template: null, weekdaysElapsed: 0, lookback: [], seasonal: null }).close).toBeNull()
  })

  it('the template caps the elapsed days; the old total adds billed projects and the mature pipeline at 100 %', () => {
    const capped = oldTransactionalClose({ actual: 900, template: 5, weekdaysElapsed: 10, lookback: [], seasonal: null })

    expect(capped.close).toBe(900)
    expect(oldTotalClose({ transactionalClose: 1000, projectActual: 200, matureRaw: 300 })).toBe(1500)
    expect(oldTotalClose({ transactionalClose: null, projectActual: 200, matureRaw: 300 })).toBeNull()
  })
})

describe('MB-002 simulation: comparison today / old / new', () => {
  const workingDays = { elapsed: 18, total: 20, remaining: 2 }
  const brand = (overrides: Record<string, unknown>) => ({
    brandKey: 'BELDEN', brandLabel: 'BELDEN', revenue: 4_000_000, transactional: 3_600_000, project: 400_000,
    paceRemaining: 400_000, pipelineWeighted: 740_000, close: 5_140_000, target: 6_000_000, attainment: 5_140_000 / 6_000_000,
    ...overrides,
  })
  const forecast = {
    brands: [brand({}), brand({ brandKey: 'UNV', brandLabel: 'UNV', revenue: 900_000, transactional: 900_000, project: 0, paceRemaining: 100_000, pipelineWeighted: 0, close: 1_000_000, target: 1_500_000, attainment: 1_000_000 / 1_500_000 })],
    portfolio: brand({ brandLabel: undefined, revenue: 4_900_000, transactional: 4_500_000, close: 6_140_000, target: 7_500_000, attainment: 6_140_000 / 7_500_000 }),
  }

  it('Mi día today is sales / elapsed x total; the new close has its composition', () => {
    const { brands, portfolio } = buildComparison({ forecast, workingDays, oldByBrand: new Map([['BELDEN', 5_800_000], ['UNV', 950_000]]) })

    expect(brands[0]!.todayMiDia).toBeCloseTo((4_000_000 / 18) * 20, 6)
    expect(brands[0]!.close).toBe(5_140_000)
    expect(brands[0]!.oldForecast).toBe(5_800_000)
    expect(brands[0]!.attainmentToday).toBeCloseTo(((4_000_000 / 18) * 20) / 6_000_000, 10)
    expect(brands[0]!.attainmentOld).toBeCloseTo(5_800_000 / 6_000_000, 10)
    expect(brands[0]!.attainment).toBeCloseTo(5_140_000 / 6_000_000, 10)
    // The old portfolio is the sum of its brands.
    expect(portfolio.oldForecast).toBe(6_750_000)
    expect(portfolio.label).toBe('CARTERA')
  })

  it('without the old forecast of some brand the old portfolio is missing, never partial', () => {
    const { portfolio } = buildComparison({ forecast, workingDays, oldByBrand: new Map([['BELDEN', 5_800_000]]) })

    expect(portfolio.oldForecast).toBeNull()
    expect(portfolio.attainmentOld).toBeNull()
  })

  it('a closed month shows the real sales as Mi día today', () => {
    const { brands } = buildComparison({ forecast, workingDays: { elapsed: 20, total: 20, remaining: 0 }, oldByBrand: new Map() })

    expect(brands[0]!.todayMiDia).toBe(4_000_000)
  })
})

describe('MB-002 simulation is read only', () => {
  const source = readFileSync('server/scripts/simulateForecast.js', 'utf8')

  it('opens a read-only transaction, rolls it back and issues no write statement', () => {
    expect(source).toContain("client.query('BEGIN READ ONLY')")
    expect(source).toContain("client.query('ROLLBACK')")
    expect(source.replace(/\/\/.*$/gm, '')).not.toMatch(/\b(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|TRUNCATE|GRANT)\b/)
  })

  it('uses the calendar of the script unless --from-db, and compares with the existing reconciliation', () => {
    expect(source).toContain('createBusinessCalendar([...BUSINESS_CALENDAR_SEED])')
    expect(source).toContain('loadProjectBillingReconciliationSummary')
  })
})
