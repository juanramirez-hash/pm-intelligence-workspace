// PRJ-001C: year over year of the project invoicing (server/services/projectYearRules.js and the reads of
// projectsService.js): the windows and the assembly of the comparison of the portfolio of brands (MB-001C), applied to the
// project invoices, with the coverage, the cost rule, the filters and the wait of business day 10.

import { describe, expect, it } from 'vitest'

import {
  assembleYearComparison,
  buildYearWindowPlan,
  declineEvaluation,
} from '../../server/services/brandRules.js'
import { yearWindowsStatement, windowRevenueQuery } from '../../server/services/brandsService.js'
import {
  BUSINESS_CALENDAR_SEED,
  EMPTY_CALENDAR,
  createBusinessCalendar,
} from '../../server/services/businessCalendar.js'
import { PROJECT_RULES } from '../../server/services/projectRules.js'
import {
  assembleProjectYear,
  coverageComplete,
  incompleteWindows,
} from '../../server/services/projectYearRules.js'
import {
  loadProjectYearOverYear,
  projectCoverageQuery,
  projectYearWindowsQuery,
} from '../../server/services/projectsService.js'
import { resolvePeriodWindow } from '../../server/services/myDayRules.js'

const SEED = createBusinessCalendar([...BUSINESS_CALENDAR_SEED])
const flat = (sql: string) => sql.replace(/\s+/g, ' ').trim()

// December 2026, open, on business day 14 (the variation can be judged) and on day 3 (it cannot).
const LATE = { cutoff: '2026-12-21', period: '2026-12' }
const EARLY = { cutoff: '2026-12-03', period: '2026-12' }

const planOf = ({ cutoff, period }: { cutoff: string, period: string }, calendar = SEED) => buildYearWindowPlan(period, cutoff, calendar)
const evaluationOf = ({ cutoff, period }: { cutoff: string, period: string }, calendar = SEED) => declineEvaluation(resolvePeriodWindow(period, cutoff, calendar))

/** Sums for every window of the plan: the revenue of the window is its year x 1000 + a little by kind (so it can be recognized). */
function metricsFor(plan: ReturnType<typeof planOf>, overrides: Record<string, object> = {}) {
  const map = new Map<string, object>()

  for (const window of plan.windows ?? []) {
    const base = window.year * 10
    const kind = window.kind === 'monthly' ? 1 : window.kind === 'ytd' ? 2 : 3

    map.set(window.key, {
      revenue: base * kind,
      grossProfit: base * kind * 0.2,
      quantity: 0,
      documents: 4,
      customers: window.year - 2000,
      products: window.year - 2020,
      rowCount: 10,
      ...(overrides[window.key] ?? {}),
    })
  }

  return map
}

function totalsFor(plan: ReturnType<typeof planOf>) {
  return new Map((plan.windows ?? []).map((window: { key: string, year: number }) => [window.key, window.year * 100_000]))
}

const assemble = (when = LATE, overrides: Record<string, unknown> = {}) => {
  const plan = planOf(when)

  return assembleProjectYear({
    plan,
    metrics: metricsFor(plan),
    totals: totalsFor(plan),
    coverage: { from: '2025-01-02', to: '2026-12-02' },
    costVisible: true,
    evaluation: evaluationOf(when),
    calendar: SEED,
    ...overrides,
  } as never)
}

describe('PRJ-001C the windows are the ones of the comparison of the portfolio (nothing is written again)', () => {
  it('the same plan: equivalent working days of the month, year to date and annual close, for three years', () => {
    const plan = planOf(LATE)

    expect(plan.windows.map((window: { key: string }) => window.key)).toEqual([
      'monthly:2026', 'ytd:2026', 'monthly:2025', 'ytd:2025', 'monthly:2024', 'ytd:2024', 'fy:2025', 'fy:2024',
    ])
    expect(plan.windows.find((window: { key: string }) => window.key === 'monthly:2026')).toMatchObject({ dateFrom: '2026-12-01', dateTo: '2026-12-21' })
  })

  it('the assembly is the one of the portfolio: with a full coverage the shape and the figures are its own', () => {
    const plan = planOf(LATE)
    const metrics = metricsFor(plan)
    const portfolio = assembleYearComparison(plan, metrics, { costVisible: true })
    const projects = assemble(LATE)

    expect(projects.monthly.current.revenue).toBe(portfolio.monthly.current.revenue)
    expect(projects.monthly.previousYear.revenue).toBe(portfolio.monthly.previousYear.revenue)
    expect(projects.ytd.twoYearsBack).toBeNull()
    expect(projects.monthly.variations.vsPreviousYear.revenue).toEqual(portfolio.monthly.variations.vsPreviousYear.revenue)
  })

  it('an unavailable comparison (a month without cutoff) says why, like the portfolio', () => {
    const plan = buildYearWindowPlan('2027-02', '2026-12-21', SEED)
    const result = assembleProjectYear({ plan, metrics: new Map(), totals: new Map(), coverage: { from: '2025-01-02', to: null }, costVisible: true, evaluation: null, calendar: SEED } as never)

    expect(result).toMatchObject({ available: false })
    expect(result.description).toMatch(/todavía no tiene corte/)
  })
})

describe('PRJ-001C the concepts of each window', () => {
  const result = assemble(LATE)
  const current = result.monthly.current

  it('project invoicing, its % of the total sales, gross profit, margin, projects invoiced and customers with an invoice', () => {
    expect(current).toMatchObject({ year: 2026, revenue: 20260, totalRevenue: 202_600_000, grossProfit: 4052, projects: 6, clients: 26 })
    expect(current.share).toBeCloseTo(20260 / 202_600_000, 12)
    expect(current.grossMargin).toBeCloseTo(0.2, 10)
  })

  it('the share of the previous year is its own (each window against the total sales of ITS window)', () => {
    expect(result.monthly.previousYear.share).toBeCloseTo(20250 / 202_500_000, 12)
  })

  it('the variation of the share is in percentage points; projects and customers have their variations', () => {
    const vs = result.monthly.variations.vsPreviousYear

    expect(vs.sharePoints).toBeCloseTo((current.share - result.monthly.previousYear.share) * 100, 10)
    expect(vs.revenue.amount).toBe(20260 - 20250)
    expect(vs.projects.amount).toBe(6 - 5)
    expect(vs.clients.amount).toBe(26 - 25)
  })

  it('without sales of the scope in a window the share is "—" (never a division by zero)', () => {
    const plan = planOf(LATE)
    const totals = totalsFor(plan)

    totals.set('monthly:2026', 0)

    const out = assembleProjectYear({ plan, metrics: metricsFor(plan), totals, coverage: { from: '2025-01-02', to: null }, costVisible: true, evaluation: evaluationOf(LATE), calendar: SEED } as never)

    expect(out.monthly.current.share).toBeNull()
    expect(out.monthly.variations.vsPreviousYear.sharePoints).toBeNull()
  })
})

describe('PRJ-001C coverage: a year without complete project invoices is "—" with its note, never 0', () => {
  it('coverage from 2025-01-02: the windows of 2024 are incomplete; the ones of 2025 and 2026 are complete (1 Jan is a holiday)', () => {
    const plan = planOf(LATE)
    const incomplete = incompleteWindows(plan, '2025-01-02', SEED)

    expect([...incomplete].sort()).toEqual(['fy:2024', 'monthly:2024', 'ytd:2024'])
  })

  it('a holiday before the first invoice does not make the window incomplete; a business day does', () => {
    expect(coverageComplete('2025-01-01', '2025-01-02', SEED)).toBe(true)
    // Without the calendar the 1 Jan is a Wednesday: a business day with no data.
    expect(coverageComplete('2025-01-01', '2025-01-02', EMPTY_CALENDAR)).toBe(false)
    expect(coverageComplete('2025-01-01', '2025-01-03', SEED)).toBe(false)
    expect(coverageComplete('2025-03-01', '2025-01-02', SEED)).toBe(true)
    expect(coverageComplete('2025-01-04', '2025-01-06', SEED)).toBe(true)
  })

  it('without any project invoice on record nothing is complete', () => {
    expect(coverageComplete('2026-12-01', null, SEED)).toBe(false)
  })

  it('an incomplete year comes out null in the three tabs and its variation is "—", even if the sums had figures', () => {
    const result = assemble(LATE)

    expect(result.monthly.twoYearsBack).toBeNull()
    expect(result.ytd.twoYearsBack).toBeNull()
    expect(result.annual.twoYearsBack).toBeNull()
    expect(result.monthly.incomplete).toEqual({ previousYear: false, twoYearsBack: true })
    expect(result.ytd.incomplete).toEqual({ previousYear: false, twoYearsBack: true })
    expect(result.annual.incomplete).toEqual({ previousYear: false, twoYearsBack: true })
    expect(result.monthly.variations.vsTwoYearsBack).toBeNull()
    expect(result.ytd.variations.vsTwoYearsBack).toBeNull()
    // The year that IS covered keeps its figures.
    expect(result.monthly.previousYear.revenue).toBe(20250)
    expect(result.coverage).toMatchObject({ from: '2025-01-02', incomplete: expect.arrayContaining(['monthly:2024', 'ytd:2024', 'fy:2024']) })
  })

  it('a later coverage also leaves 2025 out: its windows start before the first invoice', () => {
    const result = assemble(LATE, { coverage: { from: '2025-07-01', to: '2026-12-02' } })

    expect(result.ytd.previousYear).toBeNull()
    expect(result.annual.previousYear).toBeNull()
    expect(result.ytd.incomplete.previousYear).toBe(true)
    // December 2025 starts after the first invoice: the month is complete, the year to date is not.
    expect(result.monthly.previousYear).not.toBeNull()
  })

  it('without any invoice on record every column is "—" (no zeros invented), the current one included', () => {
    const result = assemble(LATE, { coverage: { from: null, to: null } })

    expect(result.monthly.current).toBeNull()
    expect(result.ytd.current).toBeNull()
    expect(result.annual.current).toBeNull()
    expect(result.monthly.previousYear).toBeNull()
    expect(result.monthly.twoYearsBack).toBeNull()
    expect(result.monthly.variations.vsPreviousYear).toBeNull()
  })

  it('a COVERED window without any project invoice is a real zero (nothing was invoiced), with its variation; not covered stays "—"', () => {
    const plan = planOf(LATE)
    const metrics = metricsFor(plan, { 'monthly:2025': { revenue: 0, grossProfit: 0, documents: 0, customers: 0, products: 0, rowCount: 0 } })
    const result = assembleProjectYear({
      plan,
      metrics,
      totals: totalsFor(plan),
      coverage: { from: '2025-01-02', to: '2026-12-02' },
      costVisible: true,
      evaluation: { evaluable: true, minWorkingDays: 10, elapsed: 12, total: 22 },
      calendar: SEED,
    } as never)

    expect(result.monthly.incomplete.previousYear).toBe(false)
    expect(result.monthly.previousYear).toMatchObject({ revenue: 0, projects: 0, clients: 0 })
    expect(result.monthly.previousYear.share).toBe(0)
    // From a zero base the percentage does not exist ("—"), the amount does.
    expect(result.monthly.variations.vsPreviousYear.revenue.percentage).toBeNull()
    expect(result.monthly.variations.vsPreviousYear.revenue.amount).toBe(result.monthly.current.revenue)
    // 2024 is not covered: still "—", not a zero.
    expect(result.monthly.twoYearsBack).toBeNull()
    expect(result.monthly.variations.vsTwoYearsBack).toBeNull()
  })

  it('the reads ask for the first and the last active project invoice', () => {
    const query = flat(projectCoverageQuery().sql)

    expect(query).toContain('MIN(billing_date)')
    expect(query).toContain('MAX(billing_date)')
    expect(query).toContain('FROM project_billings')
    expect(query).toContain('NOT is_voided')
  })
})

describe('PRJ-001C costs (SEC-003D): gross profit and margin are "—" without cost access', () => {
  it('with access they are in every tab', () => {
    const result = assemble(LATE)

    expect(result.costHidden).toBe(false)
    expect(result.monthly.current.grossProfit).toBe(4052)
    expect(result.ytd.current.grossMargin).toBeCloseTo(0.2, 10)
    expect(result.monthly.variations.vsPreviousYear.grossProfit.amount).not.toBeNull()
  })

  it('without it the figures are null (never a hidden sum, never 0) and so are their variations', () => {
    const result = assemble(LATE, { costVisible: false })
    const json = JSON.stringify(result)

    expect(result.costHidden).toBe(true)

    for (const slot of [result.monthly, result.ytd]) {
      for (const window of [slot.current, slot.previousYear]) {
        expect(window.grossProfit).toBeNull()
        expect(window.grossMargin).toBeNull()
      }

      expect(slot.variations.vsPreviousYear.grossProfit).toEqual({ amount: null, percentage: null })
      expect(slot.variations.vsPreviousYear.grossMarginPoints).toBeNull()
    }

    expect(result.annual.current.grossProfit).toBeNull()
    // The raw profit of the sample (revenue x 0.2) is nowhere in the answer.
    expect(json).not.toContain('"_grossProfit"')
    expect(json).not.toMatch(/"grossProfit":\d|"grossMargin":\d/)
    // The revenue side is untouched.
    expect(result.monthly.current.revenue).toBe(20260)
  })
})

describe('PRJ-001C business day 10 of an open month (the rule of Marcas)', () => {
  it('before it, the variations of the equivalent month are "—" with the evaluation that the screen turns into the note', () => {
    const early = assemble(EARLY)

    expect(early.declineEvaluation).toMatchObject({ evaluable: false, minWorkingDays: 10 })

    for (const vs of [early.monthly.variations.vsPreviousYear, early.monthly.variations.vsTwoYearsBack]) {
      expect(vs.revenue).toEqual({ amount: null, percentage: null })
      expect(vs.projects).toEqual({ amount: null, percentage: null })
      expect(vs.sharePoints).toBeNull()
    }

    // The sales themselves stay: only the comparison waits.
    expect(early.monthly.current.revenue).toBeGreaterThan(0)
    expect(early.monthly.previousYear.revenue).toBeGreaterThan(0)
  })

  it('the year to date does not wait: it keeps its variations on day 3', () => {
    expect(assemble(EARLY).ytd.variations.vsPreviousYear.revenue.amount).not.toBeNull()
  })

  it('from business day 10 the variation is visible; so it is in a closed month', () => {
    expect(evaluationOf(LATE).evaluable).toBe(true)
    expect(assemble(LATE).monthly.variations.vsPreviousYear.revenue.amount).toBe(10)

    const closed = { cutoff: '2026-12-31', period: '2026-11' }

    expect(assemble(closed).monthly.variations.vsPreviousYear.revenue.amount).not.toBeNull()
  })

  it('the constant is the one of Marcas (not a second number)', () => {
    expect(evaluationOf(EARLY).minWorkingDays).toBe(10)
  })
})

describe('PRJ-001C only what was realized: no projection', () => {
  const result = assemble(LATE)

  it('the annual close has no projection nor target; the year in course is what was invoiced up to the cutoff', () => {
    expect(result.realizedOnly).toBe(true)
    expect(JSON.stringify(result)).not.toMatch(/projection|target/i)
    expect(result.annual.current.periodId).toBe('2026-YTD')
    expect(result.annual.current.revenue).toBe(result.ytd.current.revenue)
    expect(result.annual.previousYear.periodId).toBe('2025-FY')
  })

  it('a year to date against a whole year is not a variation', () => {
    expect(result.annual.variations.vsPreviousYear.revenue).toEqual({ amount: null, percentage: null })
  })
})

describe('PRJ-001C the reads: the project invoices of the close, by the brand of the item, and the filters of the screen', () => {
  const plan = planOf(LATE)
  const windows = plan.windows

  it('the lines are the sales of the project documents of the month close (the rule of "Facturado del mes")', () => {
    const { sql } = projectYearWindowsQuery(null, {}, windows)
    const query = flat(sql)

    expect(query).toContain('project_documents AS (')
    expect(query).toContain("JOIN project_documents d ON d.document_number = REGEXP_REPLACE(UPPER(BTRIM(COALESCE(f.document_number, ''))), '[[:space:]]+', ' ', 'g') AND f.document_number <> ''")
    expect(query).toContain('d.project_id AS product_key')
    // The same windows as the portfolio: one value per window of the plan.
    expect(query.match(/::DATE/g)?.length).toBeGreaterThanOrEqual(windows.length * 2)
  })

  it('"Todas" (null selection) has no brand filter; a selection filters by the brand of the item', () => {
    expect(flat(projectYearWindowsQuery(null, {}, windows).sql)).not.toContain('brand_key(f.brand)')

    const mine = projectYearWindowsQuery(['UNVUNIVIEW', 'ZKTECO'], {}, windows)

    expect(flat(mine.sql)).toContain('brand_key(f.brand) = ANY($1::TEXT[])')
    expect(mine.params[0]).toEqual(['UNVUNIVIEW', 'ZKTECO'])
  })

  it('PM, BD, executive and branch compare with the text of the file; "sin asignar" is the empty ones; the stage and the search do not apply', () => {
    const filtered = projectYearWindowsQuery(['UNVUNIVIEW'], { pm: 'RH100 ANA PM', bd: PROJECT_RULES.noValue, executive: 'RH300 CARLA', branch: 'CDMX', stage: '05', q: 'torre' }, windows)
    const query = flat(filtered.sql)

    expect(query).toContain("NULLIF(BTRIM(p.assigned_product_manager), '') = $2")
    expect(query).toContain("NULLIF(BTRIM(p.assigned_business_developer), '') IS NULL")
    expect(query).toContain("NULLIF(BTRIM(p.sales_executive), '') = $3")
    expect(query).toContain("NULLIF(BTRIM(p.location), '') = $4")
    expect(filtered.params.slice(0, 4)).toEqual([['UNVUNIVIEW'], 'RH100 ANA PM', 'RH300 CARLA', 'CDMX'])
    expect(query).not.toMatch(/status_code|torre|stage/)
    expect(filtered.params).not.toContain('05')
    expect(filtered.params).not.toContain('torre')
  })

  it('the total sales of the scope is a lean read (no distinct counts) of the same windows', () => {
    const total = windowRevenueQuery(['UNVUNIVIEW'], windows)

    expect(flat(total.sql)).toContain('brand_key(f.brand) = ANY($1::TEXT[])')
    expect(flat(total.sql)).not.toMatch(/COUNT\(|BOOL_OR/)
    expect(flat(windowRevenueQuery(null, windows).sql)).not.toContain('brand_key(f.brand)')
  })

  it('the generic statement of the portfolio is unchanged for the sales of the brands', () => {
    const { sql } = yearWindowsStatement(windows, 'brand_key(f.brand) = ANY($1::TEXT[])', [['UNV']])

    expect(flat(sql)).toContain("NULLIF(UPPER(BTRIM(f.product_name)), '') AS product_key")
    expect(flat(sql)).toContain('FROM sales_facts f WHERE')
    expect(flat(sql)).not.toContain('project_documents')
  })
})

// -- The whole read, with a pool that answers by the text of the query ---------------------------------

describe('PRJ-001C the module: a view, a month, the filters and the cost scope', () => {
  const windowRows = (plan: ReturnType<typeof planOf>) => (plan.windows as Array<{ key: string, year: number }>).map((window) => ({
    key: window.key, revenue: String(window.year * 10), gross_profit: String(window.year * 2), quantity: '0', documents: '3', customers: '5', products: '2', row_count: '10',
  }))

  function pool(plan: ReturnType<typeof planOf>, coverageFrom: string | null = '2025-01-02') {
    const queries: string[] = []

    return {
      queries,
      async query(sql: string) {
        queries.push(sql)

        if (/MIN\(billing_date\)/.test(sql)) return { rows: [{ first_date: coverageFrom, last_date: '2026-12-02' }] }
        if (/d\.project_id AS product_key/.test(sql)) return { rows: windowRows(plan) }
        if (/SUM\(revenue\) FILTER/.test(sql)) {
          return { rows: (plan.windows as Array<{ key: string, year: number }>).map((window) => ({ key: window.key, revenue: String(window.year * 1000) })) }
        }

        throw new Error(`Unexpected query: ${sql.slice(0, 80)}`)
      },
    }
  }

  const input = (overrides: Record<string, unknown> = {}) => ({
    brandKeys: null, month: '2026-12', dataCutoff: LATE.cutoff, calendar: SEED, costScope: { mode: 'all' }, ...overrides,
  })

  it('answers the comparison with the share, the coverage and the cost rule', async () => {
    const plan = planOf(LATE)
    const result = await loadProjectYearOverYear(pool(plan), input())

    expect(result.period).toBe('2026-12')
    expect(result.costHidden).toBe(false)
    expect(result.yearOverYear.monthly.current).toMatchObject({ revenue: 20260, totalRevenue: 2_026_000, clients: 5, projects: 2 })
    expect(result.yearOverYear.monthly.twoYearsBack).toBeNull()
    expect(result.yearOverYear.coverage.from).toBe('2025-01-02')
  })

  it('the cost scope decides: a PM with cost access to only some brands of the view does not see the profit', async () => {
    const plan = planOf(LATE)
    const some = await loadProjectYearOverYear(pool(plan), input({ brandKeys: ['UNVUNIVIEW', 'ZKTECO'], costScope: { mode: 'assigned', brandKeys: ['UNVUNIVIEW'] } }))
    const every = await loadProjectYearOverYear(pool(plan), input({ brandKeys: ['UNVUNIVIEW', 'ZKTECO'], costScope: { mode: 'assigned', brandKeys: ['UNVUNIVIEW', 'ZKTECO'] } }))
    const none = await loadProjectYearOverYear(pool(plan), input({ costScope: { mode: 'none' } }))

    expect(some.costHidden).toBe(true)
    expect(some.yearOverYear.monthly.current.grossProfit).toBeNull()
    expect(every.costHidden).toBe(false)
    expect(none.yearOverYear.monthly.current.grossMargin).toBeNull()
  })

  it('the brand filter is the selection (and the cost rule looks at that one brand)', async () => {
    const plan = planOf(LATE)
    const db = pool(plan)
    const result = await loadProjectYearOverYear(db, input({ brandKeys: ['UNVUNIVIEW', 'ZKTECO'], brand: 'ZKTECO', costScope: { mode: 'assigned', brandKeys: ['ZKTECO'] } }))
    const windowsSql = db.queries.find((sql) => /d\.project_id AS product_key/.test(sql))!

    expect(flat(windowsSql)).toContain('brand_key(f.brand) = ANY($1::TEXT[])')
    expect(result.costHidden).toBe(false)
  })

  it('"Todos los meses" compares the month of the cutoff; a month without cutoff says why and reads nothing', async () => {
    const plan = planOf(LATE)
    const all = await loadProjectYearOverYear(pool(plan), input({ month: 'all' }))
    const future = pool(plan)
    const later = await loadProjectYearOverYear(future, input({ month: '2027-03' }))

    expect(all.period).toBe('2026-12')
    expect(later.yearOverYear.available).toBe(false)
    expect(future.queries.filter((sql) => /d\.project_id AS product_key|SUM\(revenue\) FILTER/.test(sql))).toEqual([])
  })

  it('on business day 10 the answer carries the evaluation that hides the variation of the month', async () => {
    const plan = planOf(EARLY)
    const result = await loadProjectYearOverYear(pool(plan), input({ dataCutoff: EARLY.cutoff }))

    expect(result.yearOverYear.declineEvaluation).toMatchObject({ evaluable: false })
    expect(result.yearOverYear.monthly.variations.vsPreviousYear.revenue).toEqual({ amount: null, percentage: null })
  })

  it('without project invoices on record the history is "—", not a zero', async () => {
    const plan = planOf(LATE)
    const result = await loadProjectYearOverYear(pool(plan, null), input())

    expect(result.yearOverYear.monthly.previousYear).toBeNull()
    expect(result.yearOverYear.coverage).toMatchObject({ from: null })
  })

  it('every read is a SELECT: nothing is written', async () => {
    const plan = planOf(LATE)
    const db = pool(plan)

    await loadProjectYearOverYear(db, input())

    for (const sql of db.queries) {
      expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE)\b/i)
    }
  })
})
