// EX-001-HOTFIX2: the named constant, the evaluation of an open month and the attention rule
// with and without the wait. Marcas, Mi día and Inteligencia wait with the SAME constant and
// function (their own behaviour is tested in brandsDirectoryDecline, myDayDecline and
// brandIntelligenceService); Pronóstico and the sales semaphore of the health do not.

import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import {
  BRAND_RULES,
  MIN_BUSINESS_DAYS_FOR_DECLINE,
  declineEvaluation,
} from '../../server/services/brandRules.js'

import {
  ATTENTION_REASONS,
  MY_DAY_RULES,
  attentionReason,
  buildMyDayBrands,
  resolvePeriodWindow,
} from '../../server/services/myDayRules.js'

import { EMPTY_CALENDAR } from '../../server/services/businessCalendar.js'

describe('EX-001-HOTFIX2 the constant and the evaluation', () => {
  it('the 10 is a named constant, also in the rules the pages receive', () => {
    expect(MIN_BUSINESS_DAYS_FOR_DECLINE).toBe(10)
    expect(BRAND_RULES.minBusinessDaysForDecline).toBe(MIN_BUSINESS_DAYS_FOR_DECLINE)
  })

  it('an open month is evaluable from business day 10 (never before)', () => {
    // 2026-11: Monday 2 is business day 1.
    const days: Array<[string, number, boolean]> = [
      ['2026-11-02', 1, false],
      ['2026-11-11', 8, false],
      ['2026-11-12', 9, false],
      ['2026-11-13', 10, true],
      ['2026-11-24', 17, true],
    ]

    for (const [cutoff, elapsed, evaluable] of days) {
      const window = resolvePeriodWindow('2026-11', cutoff, EMPTY_CALENDAR)

      expect(window.periodStatus, cutoff).toBe('open')
      expect(declineEvaluation(window), cutoff).toEqual({ minWorkingDays: 10, elapsed, total: 21, evaluable })
    }
  })

  it('a closed month is always evaluable and a month after the cutoff has nothing to judge', () => {
    const closed = resolvePeriodWindow('2026-10', '2026-11-13', EMPTY_CALENDAR)

    expect(closed.periodStatus).toBe('closed')
    expect(declineEvaluation(closed)).toMatchObject({ elapsed: 22, total: 22, evaluable: true })
    expect(declineEvaluation(resolvePeriodWindow('2026-12', '2026-11-13', EMPTY_CALENDAR)).evaluable).toBe(true)
  })

  it('the threshold can be given (the rule is not hidden in a number)', () => {
    const window = resolvePeriodWindow('2026-11', '2026-11-13', EMPTY_CALENDAR)

    expect(declineEvaluation(window, 11).evaluable).toBe(false)
    expect(declineEvaluation(window, 10).evaluable).toBe(true)
  })
})

describe('EX-001-HOTFIX2 the attention rule with the wait', () => {
  const threshold = MY_DAY_RULES.attentionDeclineThreshold

  it('a drop of 15 % or worse is attention only when it can be judged', () => {
    expect(attentionReason('active', 'declining', -0.4, threshold, true)).toBe(ATTENTION_REASONS.declining)
    expect(attentionReason('active', 'declining', -0.4, threshold, false)).toBeNull()
    // The default is "evaluable": whoever does not pass it (Mi día) is unchanged.
    expect(attentionReason('active', 'declining', -0.4, threshold)).toBe(ATTENTION_REASONS.declining)
  })

  it('lost and inactive count from day 1 whatever the wait says', () => {
    expect(attentionReason('lost', 'without_comparison', null, threshold, false)).toBe(ATTENTION_REASONS.lost)
    expect(attentionReason('inactive', 'stable', 0, threshold, false)).toBe(ATTENTION_REASONS.inactive)
  })

  const input = (declineEvaluable?: boolean) => buildMyDayBrands({
    window: resolvePeriodWindow('2026-11', '2026-11-02', EMPTY_CALENDAR),
    brands: [{ brandKey: 'BIG', brandLabel: 'BIG' }],
    current: new Map([['BIG', { revenue: 6000, grossProfit: 0, quantity: 1, documents: 1, customers: 1, products: 1 }]]),
    previous: new Map([['BIG', { revenue: 10000, grossProfit: 0, quantity: 1, documents: 1, customers: 1, products: 1 }]]),
    targets: new Map(),
    activeBeforePrevious: new Set(['BIG']),
    lostCustomers: new Map(),
    ...(declineEvaluable === undefined ? {} : { declineEvaluable }),
  })[0]

  it('MB-002-HOTFIX2: when the drop is not judged yet the variation is not shown ("—") and the trend has no Cae', () => {
    expect(input(false)).toMatchObject({
      requiresAttention: false,
      attentionReason: null,
      revenueVariation: null,
      revenueVariationPercentage: null,
      trendStatus: 'without_comparison',
    })
  })

  it('Mi día is unchanged: buildMyDayBrands judges the drop from day 1 unless it is told to wait', () => {
    expect(input()).toMatchObject({ requiresAttention: true, attentionReason: ATTENTION_REASONS.declining })
  })
})

describe('EX-001-HOTFIX2 Marcas, Mi día and Inteligencia wait with the SAME constant and function', () => {
  const read = (path: string) => readFileSync(path, 'utf8')

  it('the three routes/services ask declineEvaluation (one function) and pass its result', () => {
    expect(read('server/routes/brands.js')).toContain('declineEvaluable: declineEvaluation(window).evaluable')
    expect(read('server/routes/myDay.js')).toContain('const decline = declineEvaluation(window)')
    expect(read('server/routes/myDay.js')).toContain('declineEvaluable: decline.evaluable')
    expect(read('server/services/brandIntelligenceService.js')).toContain('const decline = declineEvaluation(window)')
    expect(read('server/services/brandIntelligenceService.js')).toContain('declineEvaluable: decline.evaluable')
  })

  it('the 10 is written ONCE: nobody repeats the number nor the evaluation', () => {
    for (const file of [
      'server/routes/brands.js',
      'server/routes/myDay.js',
      'server/services/brandIntelligenceService.js',
      'server/services/brandIntelligenceRules.js',
      'server/services/myDayRules.js',
    ]) {
      expect(read(file), file).not.toMatch(/elapsed\s*(>=|<)\s*\d/)
      expect(read(file), file).not.toContain('MIN_BUSINESS_DAYS_FOR_DECLINE =')
    }

    expect(read('server/services/brandRules.js').match(/MIN_BUSINESS_DAYS_FOR_DECLINE = 10/g)).toHaveLength(1)
  })

  it('Pronóstico and the sales semaphore of the health do not use the wait', () => {
    for (const file of [
      'server/services/forecastRules.js',
      'server/services/forecastService.js',
    ]) {
      const source = read(file)

      expect(source, file).not.toContain('declineEvaluat')
      expect(source, file).not.toContain('MIN_BUSINESS_DAYS_FOR_DECLINE')
    }

    // The health is built from closed months: it receives no flag of the wait.
    const rules = read('server/services/brandIntelligenceRules.js')
    const buildHealth = rules.slice(rules.indexOf('export function buildHealth'), rules.indexOf('export function buildSignals'))

    expect(buildHealth.length).toBeGreaterThan(100)
    expect(buildHealth).not.toContain('declineEvaluable')
  })

  it('the three screens show the same note, from ONE function, with the data the server sends', () => {
    expect(read('src/features/my-day/pages/MyDayPage.tsx')).toContain('declineNote(data?.declineEvaluation)')
    expect(read('src/features/brands/pages/BrandsDirectoryPage.tsx')).toContain('declineNote(data?.declineEvaluation)')
    expect(read('src/features/brand-insights/components/SignalsTable.tsx')).toContain('declineNote(declineEvaluation)')
    expect(read('src/features/brand-insights/pages/BrandIntelligenceTab.tsx')).toContain('declineEvaluation={data.declineEvaluation}')
    expect(read('src/shared/calendar/calendarText.ts')).toContain('export function declineNote(')
    // Nobody builds the text of the note on its own.
    for (const file of [
      'src/features/my-day/pages/MyDayPage.tsx',
      'src/features/brands/pages/BrandsDirectoryPage.tsx',
      'src/features/brand-insights/components/SignalsTable.tsx',
      'src/features/brands/format/brandsFormat.ts',
    ]) {
      expect(read(file), file).not.toContain('La caída se evalúa')
    }
  })

  it('the rules: a signal with no flag (undefined) is judged as always', () => {
    const rules = read('server/services/brandIntelligenceRules.js')

    expect(rules).toContain('input.declineEvaluable !== false')
  })
})
