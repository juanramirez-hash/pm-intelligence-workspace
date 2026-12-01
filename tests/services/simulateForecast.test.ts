// MB-002: the read-only simulation Juan runs in production before approving the
// close: the approximation of the old Pronóstico, the comparison and that it
// writes nothing.

import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import {
  billedComparisonLines,
  buildComparison,
  linearProjection,
  oldTotalClose,
  oldTransactionalClose,
  serialQueryable,
  verificationLines,
} from '../../server/scripts/simulateForecast.js'

import {
  loadMatchedProjectDocuments,
  loadProjectSplitTotals,
  matchedProjectDocumentsQuery,
  projectSplitTotalsQuery,
} from '../../server/services/forecastService.js'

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

describe('MB-002 simulation: one query at a time on the same client', () => {
  it('chains the queries: the second starts when the first has finished', async () => {
    const events: string[] = []
    let running = 0
    let maxRunning = 0
    const client = {
      query: async (sql: string) => {
        running += 1
        maxRunning = Math.max(maxRunning, running)
        events.push(`start ${sql}`)
        await new Promise((resolve) => setTimeout(resolve, 5))
        events.push(`end ${sql}`)
        running -= 1

        return { rows: [sql] }
      },
    }
    const db = serialQueryable(client)
    const results = await Promise.all([db.query('a'), db.query('b'), db.query('c')])

    expect(maxRunning).toBe(1)
    expect(events).toEqual(['start a', 'end a', 'start b', 'end b', 'start c', 'end c'])
    expect(results.map((result) => result.rows[0])).toEqual(['a', 'b', 'c'])
  })

  it('an error of one query does not block the next, and it reaches its caller', async () => {
    const client = { query: async (sql: string) => { if (sql === 'bad') throw new Error('boom'); return { rows: [sql] } } }
    const db = serialQueryable(client)
    const [first, second] = await Promise.allSettled([db.query('bad'), db.query('good')])

    expect(first.status).toBe('rejected')
    expect(second.status).toBe('fulfilled')
  })

  it('the simulation sends every service call through the serial wrapper, never the raw client', () => {
    const source = readFileSync('server/scripts/simulateForecast.js', 'utf8')

    expect(source).toContain('const db = serialQueryable(client)')
    expect(source).not.toMatch(/(load[A-Za-z]+|computeForecast)\(client[,)]/)
    expect(source).not.toContain('pool: client')
  })

  it('the endpoints use the pool (each query its own connection), never one shared client', () => {
    for (const file of ['server/routes/forecast.js', 'server/routes/brands.js', 'server/routes/myDay.js']) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/pool\.connect\(/)
    }

    expect(readFileSync('server/services/forecastService.js', 'utf8')).not.toMatch(/\.connect\(/)
  })
})

describe('MB-002 simulation: verification of the split on the same basis', () => {
  const totals = {
    revenueByPeriod: 60_000_000,
    projectByPeriod: 10_344_925,
    projectUnbranded: 120_000,
    projectToCutoff: 7_187_266,
    projectAfterCutoff: 3_157_659,
    projectByDates: 10_344_925,
    revenuePeriodOutsideDates: 0,
  }
  const base = { period: '2026-11', cutoff: '2026-11-26', dataCutoff: '2026-11-30', matchedNew: 4200, used: 7_187_266 - 120_000 }

  it('says they agree when the same basis gives the same revenue, and where the rest of the used figure comes from', () => {
    const text = verificationLines({ ...base, existing: { project: 10_344_925, total: 60_000_000, matchedDocuments: 4200 }, totals }).join('\n')

    expect(text).toContain('Misma base')
    expect(text).toContain('hasta el fin de los datos (2026-11-30)')
    expect(text).toContain('diferencia 0 (coinciden)')
    expect(text).toContain('(coinciden)')
    expect(text).toContain('después del corte (hasta 2026-11-30): 3,157,659')
    expect(text).toContain('sin marca')
    expect(text).not.toContain('NO coinciden')
  })

  it('reports a difference and a different document criterion', () => {
    const text = verificationLines({ ...base, existing: { project: 11_000_000, total: 60_000_000, matchedDocuments: 4300 }, totals }).join('\n')

    expect(text).toContain('NO coinciden')
    expect(text).toContain('el criterio del documento difiere')
  })

  it('warns when sales of the period have a date outside the month', () => {
    const text = verificationLines({ ...base, existing: { project: 10_344_925, total: 1, matchedDocuments: 1 }, totals: { ...totals, revenuePeriodOutsideDates: 5000 } }).join('\n')

    expect(text).toContain('fecha fuera del mes')
  })

  it('the totals query uses the same basis as the existing reconciliation (sales period, all brands)', () => {
    const { sql, params } = projectSplitTotalsQuery('2026-11', '2026-11-01', '2026-11-30', '2026-11-26')

    expect(params).toEqual(['2026-11', '2026-11-01', '2026-11-30', '2026-11-26'])
    expect(sql).toContain('period_id = $1')
    expect(sql).not.toContain('ANY(')
    expect(sql).toContain('brand_key IS NULL')
    expect(sql).toContain('HAVING COUNT(*) = 1')
    expect(sql).not.toMatch(/(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|TRUNCATE)/)
    expect(matchedProjectDocumentsQuery().sql).toContain('JOIN sales_documents s')
  })

  it('loads the totals as numbers', async () => {
    const query = async () => ({ rows: [{ revenue_by_period: '5', project_by_period: '4', project_unbranded: '1', project_to_cutoff: '3', project_after_cutoff: '1', project_by_dates: '4', revenue_period_outside_dates: '0', matched: '9' }] })

    expect(await loadProjectSplitTotals({ query }, '2026-11', '2026-11-01', '2026-11-30', '2026-11-26')).toEqual(totals0)
    expect(await loadMatchedProjectDocuments({ query })).toBe(9)
  })
})

const totals0 = { revenueByPeriod: 5, projectByPeriod: 4, projectUnbranded: 1, projectToCutoff: 3, projectAfterCutoff: 1, projectByDates: 4, revenuePeriodOutsideDates: 0 }

describe('MB-002 simulation: narrowed billed amount against the exact rule', () => {
  it('says they match when every project has the same amount', () => {
    const lines = billedComparisonLines(new Map([['P-1', 100], ['P-2', 50]]), new Map([['P-1', 100], ['P-2', 50.4]]))

    expect(lines.join(' ')).toContain('COINCIDEN')
    expect(lines.join(' ')).not.toContain('NO COINCIDEN')
  })

  it('lists the projects that differ (also the one only one side finds)', () => {
    const lines = billedComparisonLines(new Map([['P-1', 100]]), new Map([['P-1', 100], ['P-9', 500]]))

    expect(lines.join(' ')).toContain('NO COINCIDEN en 1 proyectos')
    expect(lines.join(' ')).toContain('P-9')
  })
})
