// MB-001 / MB-003 3C: the server rules of the year over year comparison, year to
// date and annual close give the same windows, sums and projection as the client
// code they replaced (src/core/decision/brands/brandCommercialComparison.ts, deleted
// in the 3C). The client outputs are FROZEN in
// fixtures/brandCommercialParityBaseline.json for the same fixed data, open and
// closed months, and a missing year: the test compares brandRules.js against them.

import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import {
  resolveEquivalentWorkingDayCutoff,
} from '../../src/core/analytics/shared/dateAnalytics'

import {
  assembleYearComparison,
  buildYearWindowPlan,
  equivalentWorkingDayCutoff,
} from '../../server/services/brandRules.js'

import {
  equivalentPreviousCutoff,
  monthEnd,
  shiftMonth,
} from '../../server/services/metricPeriods.js'

interface Fact {
  date: string
  period: string
  revenue: number
  grossProfit: number
  quantity: number
  customer: string
  product: string
  document: string
}

type FrozenWindow = Record<string, unknown> | null

interface FrozenCase {
  monthly: Record<'current' | 'previousYear' | 'twoYearsBack', FrozenWindow>
  ytd: Record<'current' | 'previousYear' | 'twoYearsBack', FrozenWindow>
  annual: Record<'previousYear' | 'twoYearsBack', FrozenWindow>
  projection: Record<string, unknown> | null
  description: string
  currentYear: number
}

const BASELINE = JSON.parse(
  readFileSync(new URL('./fixtures/brandCommercialParityBaseline.json', import.meta.url), 'utf8'),
) as { note: string, cases: Record<string, FrozenCase> }

/** Deterministic daily sales (weekends included) from `from` to `to`. */
function buildFacts(from: string, to: string, skipYear?: number): Fact[] {
  const facts: Fact[] = []

  for (
    const cursor = new Date(`${from}T00:00:00Z`);
    cursor.toISOString().slice(0, 10) <= to;
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  ) {
    const date = cursor.toISOString().slice(0, 10)
    const year = Number(date.slice(0, 4))

    if (year === skipYear) {
      continue
    }

    const day = Math.floor(cursor.getTime() / 86_400_000)
    const revenue = 1000 + ((day * 37) % 900) + (year - 2023) * 150
    const grossProfit = Math.round(revenue * (0.18 + (day % 7) / 100))

    facts.push({
      date,
      period: date.slice(0, 7),
      revenue,
      grossProfit,
      quantity: 1 + (day % 4),
      customer: `C${day % 9}`,
      product: `P${day % 6}`,
      document: `D${date}`,
    })
  }

  return facts
}

function sums(facts: readonly Fact[], dateFrom: string, dateTo: string) {
  const rows = facts.filter((fact) => fact.date >= dateFrom && fact.date <= dateTo)

  return {
    revenue: rows.reduce((total, fact) => total + fact.revenue, 0),
    grossProfit: rows.reduce((total, fact) => total + fact.grossProfit, 0),
    quantity: rows.reduce((total, fact) => total + fact.quantity, 0),
    documents: new Set(rows.map((fact) => fact.document)).size,
    customers: new Set(rows.map((fact) => fact.customer)).size,
    products: new Set(rows.map((fact) => fact.product)).size,
    rowCount: rows.length,
  }
}

function serverComparison(facts: readonly Fact[], period: string, cutoff: string) {
  const plan = buildYearWindowPlan(period, cutoff)
  const metrics = new Map(
    (plan.available ? plan.windows : []).map((window: { key: string, dateFrom: string, dateTo: string }) => [
      window.key,
      sums(facts, window.dateFrom, window.dateTo),
    ]),
  )

  return assembleYearComparison(plan, metrics as never)
}

const WINDOW_FIELDS = [
  'periodId', 'dateFrom', 'dateTo', 'workingDays', 'revenue', 'grossProfit',
  'grossMargin', 'quantity', 'documents', 'customers', 'products', 'rowCount',
] as const

function windowOf(source: Record<string, unknown> | null) {
  return source === null
    ? null
    : Object.fromEntries(WINDOW_FIELDS.map((field) => [field, source[field] ?? null]))
}

/** The server comparison against the frozen output of the client for that case. */
function expectSameComparison(
  server: ReturnType<typeof serverComparison>,
  label: string,
) {
  const frozen = BASELINE.cases[label]

  expect(frozen, `case "${label}" is frozen`).toBeDefined()

  for (const kind of ['monthly', 'ytd'] as const) {
    for (const slot of ['current', 'previousYear', 'twoYearsBack'] as const) {
      expect({ label, kind, slot, window: windowOf(server[kind][slot]) }).toEqual({
        label,
        kind,
        slot,
        window: frozen![kind][slot],
      })
    }
  }

  for (const slot of ['previousYear', 'twoYearsBack'] as const) {
    expect({ label, slot, window: windowOf(server.annual[slot]) }).toEqual({
      label,
      slot,
      window: frozen!.annual[slot],
    })
  }

  const serverProjection = server.annual.projection

  expect({ label, hasProjection: serverProjection !== null }).toEqual({
    label,
    hasProjection: frozen!.projection !== null,
  })

  if (serverProjection && frozen!.projection) {
    for (const field of [
      'year', 'revenue', 'grossProfit', 'grossMargin',
      'historicalRevenueCompletionRatio', 'historicalGrossProfitCompletionRatio',
      'historicalYearsUsed',
    ] as const) {
      expect(serverProjection[field]).toEqual(frozen!.projection[field])
    }
  }

  expect(server.description).toBe(frozen!.description)
  expect(server.currentYear).toBe(frozen!.currentYear)
}

describe('MB-003 3C the frozen baseline', () => {
  it('has the 59 cases of the client outputs, each with its windows', () => {
    const labels = Object.keys(BASELINE.cases)

    // open, closed, 11 months x 5 cutoffs, a missing year and a single year.
    expect(labels).toHaveLength(59)
    expect(labels).toContain('open')
    expect(labels).toContain('closed')
    expect(labels).toContain('missing 2024')
    expect(labels).toContain('only 2026')
    expect(labels.filter((label) => label.includes(' @ '))).toHaveLength(55)
    expect(BASELINE.note).toContain('brandCommercialComparison.ts')

    for (const label of labels) {
      expect(Object.keys(BASELINE.cases[label]!).sort(), label).toEqual(['annual', 'currentYear', 'description', 'monthly', 'projection', 'ytd'])
    }
  })
})

describe('MB-001 parity with the client comparison (frozen outputs)', () => {
  const facts = buildFacts('2024-01-01', '2026-12-31')

  it('equivalent working day cutoffs match the client and MD-001 for every day', () => {
    let compared = 0

    for (const source of ['2024-03', '2025-02', '2026-02', '2026-07', '2026-11']) {
      for (
        const cursor = new Date(`${source}-01T00:00:00Z`);
        cursor.toISOString().slice(0, 7) === source;
        cursor.setUTCDate(cursor.getUTCDate() + 1)
      ) {
        const cutoff = cursor.toISOString().slice(0, 10)

        for (const target of ['2023-02', '2024-02', '2025-02', '2025-11', '2026-11']) {
          expect(equivalentWorkingDayCutoff(source, cutoff, target)).toBe(
            resolveEquivalentWorkingDayCutoff(source, cutoff, target, monthEnd(target)),
          )
          compared += 1
        }

        // Same rule MD-001 uses against the previous month.
        expect(equivalentWorkingDayCutoff(source, cutoff, shiftMonth(source, -1))).toBe(
          equivalentPreviousCutoff(source, cutoff),
        )
      }
    }

    expect(compared).toBeGreaterThan(700)
  })

  it('gives the same comparison for an open month (24 Nov 2026)', () => {
    expectSameComparison(serverComparison(facts, '2026-11', '2026-11-24'), 'open')
  })

  it('gives the same comparison for a closed month (September, cutoff 24 Nov)', () => {
    expectSameComparison(serverComparison(facts, '2026-09', '2026-11-24'), 'closed')
  })

  it('gives the same comparison for every month and several cutoffs of 2026', () => {
    let cases = 0

    for (let month = 1; month <= 11; month += 1) {
      const period = `2026-${String(month).padStart(2, '0')}`

      for (const day of [3, 10, 17, 24, 28]) {
        const cutoff = `${period}-${String(day).padStart(2, '0')}`

        // The cutoff is the last date with sales: nothing after it.
        const cut = facts.filter((fact) => fact.date <= cutoff)

        expectSameComparison(serverComparison(cut, period, cutoff), `${period} @ ${cutoff}`)
        cases += 1
      }
    }

    expect(cases).toBe(55)
  })

  it('treats a year without sales as missing and projects with the years that have data', () => {
    const withoutOldest = buildFacts('2024-01-01', '2026-12-31', 2024)
    const server = serverComparison(withoutOldest, '2026-11', '2026-11-24')

    expectSameComparison(server, 'missing 2024')
    expect(server.monthly.twoYearsBack).toBeNull()
    expect(server.ytd.twoYearsBack).toBeNull()
    expect(server.annual.twoYearsBack).toBeNull()
    expect(server.annual.projection?.historicalYearsUsed).toEqual([2025])
  })

  it('has no projection without any previous year', () => {
    const onlyCurrent = buildFacts('2026-01-01', '2026-12-31')
    const server = serverComparison(onlyCurrent, '2026-11', '2026-11-24')

    expectSameComparison(server, 'only 2026')
    expect(server.annual.projection).toBeNull()
    expect(server.monthly.previousYear).toBeNull()
    // The current year keeps its window.
    expect(server.monthly.current?.rowCount).toBeGreaterThan(0)
  })

  it('reproduces a fixed case by hand', () => {
    // 2026-11 open at the 24th: 17 weekdays; the same 17th weekday of 2025
    // and 2024 is 25 Nov of both years.
    const server = serverComparison(facts, '2026-11', '2026-11-24')

    expect(server.monthly.current).toMatchObject({ dateFrom: '2026-11-01', dateTo: '2026-11-24', workingDays: 17 })
    expect(server.monthly.previousYear).toMatchObject({ dateTo: '2025-11-25', workingDays: 17 })
    expect(server.monthly.twoYearsBack).toMatchObject({ dateTo: '2024-11-25', workingDays: 17 })
    expect(server.ytd.current).toMatchObject({ dateFrom: '2026-01-01', dateTo: '2026-11-24' })
    expect(server.annual.previousYear).toMatchObject({ dateFrom: '2025-01-01', dateTo: '2025-12-31' })
    expect(server.annual.projection?.historicalYearsUsed).toEqual([2025, 2024])
  })
})
