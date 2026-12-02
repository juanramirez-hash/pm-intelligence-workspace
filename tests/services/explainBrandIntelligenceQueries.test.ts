// MB-003: the EXPLAIN script measures EXACTLY the SQL the endpoint runs, in
// blocks that do not abort each other, with constants only in EXECUTE.

import { execFileSync } from 'node:child_process'

import { describe, expect, it } from 'vitest'

import {
  BRAND_INTELLIGENCE_RULES,
  driverWindows,
  healthWindows,
  recoveryWindows,
} from '../../server/services/brandIntelligenceRules.js'

import {
  activeDistinctQuery,
  customerRecoveryQuery,
  driverCustomerProductsQuery,
  driverCustomersQuery,
  driverProductsQuery,
  fallingCustomersListQuery,
  fallingCustomersTotalsQuery,
  itemRevenueQuery,
  lostCustomersListQuery,
  lostCustomersTotalsQuery,
  openRuleActionsQuery,
  productRecoveryQuery,
} from '../../server/services/brandIntelligenceService.js'

import {
  lostProductsListQuery,
  lostProductsTotalsQuery,
} from '../../server/services/brandsService.js'

import {
  resolveLossWindow,
} from '../../server/services/myDayService.js'

import {
  resolvePeriodWindow,
} from '../../server/services/myDayRules.js'

import {
  resolveSalesWindow,
} from '../../server/services/myDayAvailabilityRules.js'

import {
  itemModelsQuery,
} from '../../server/services/myDayAvailabilityService.js'

const flat = (sql: string) => sql.replace(/\s+/g, ' ').trim()

const script = execFileSync(
  process.execPath,
  ['server/scripts/explainBrandIntelligenceQueries.js', '--brand=BELDEN', '--cutoff=2026-11-26'],
  { encoding: 'utf8' },
)
const lines = script.split('\n')
const prepared = new Map(
  lines
    .map((line) => /^PREPARE q(\d+) AS (.*);$/.exec(line))
    .filter((match): match is RegExpExecArray => match !== null)
    .map((match) => [Number(match[1]), match[2] ?? '']),
)
const executes = lines.filter((line) => line.startsWith('EXPLAIN (ANALYZE, BUFFERS) EXECUTE'))

describe('MB-003 EXPLAIN script', () => {
  it('is read only and one block per query, each inside its own savepoint', () => {
    expect(script.startsWith('\\set ON_ERROR_STOP off\nBEGIN READ ONLY;')).toBe(true)
    expect(script.trimEnd().endsWith('ROLLBACK;')).toBe(true)
    expect(prepared.size).toBe(15)
    expect(executes).toHaveLength(15)

    for (let block = 1; block <= 15; block += 1) {
      const start = lines.indexOf(`SAVEPOINT s${block};`)

      expect(start, `block ${block}`).toBeGreaterThan(-1)
      expect(lines[start + 3]).toBe(`ROLLBACK TO SAVEPOINT s${block};`)
      expect(lines[start + 4]).toBe('DEALLOCATE ALL;')
      expect(lines[start + 5]).toBe(`RELEASE SAVEPOINT s${block};`)
    }

    expect(script.replace(/'[^']*'/g, '')).not.toMatch(/\b(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|TRUNCATE)\b/)
  })

  it('EXECUTE only receives constants: no sub-select (the item keys are a psql variable)', () => {
    for (const line of executes) {
      expect(line).not.toMatch(/\(\s*SELECT/i)
    }

    expect(script).toContain(":'item_keys'::TEXT[]")
    expect(script).toMatch(/AS customer_ids \\gset/)
    expect(script).toMatch(/AS item_keys \\gset/)
  })

  it('the measured SQL is the text of the builders the endpoint uses', () => {
    const minimum = BRAND_INTELLIGENCE_RULES.minimumListedAmount
    const limit = BRAND_INTELLIGENCE_RULES.rowsPerList
    const last = '2026-10'
    const window = resolvePeriodWindow('2026-11', '2026-11-26')
    const loss = resolveLossWindow('2026-11', '2026-11-26', 2, 1)!
    const recovery = recoveryWindows(last)
    const expected = [
      activeDistinctQuery('BELDEN', healthWindows(last)),
      lostCustomersTotalsQuery('BELDEN', loss, minimum),
      lostCustomersListQuery('BELDEN', loss, minimum, limit),
      lostProductsTotalsQuery('BELDEN', loss, minimum),
      lostProductsListQuery('BELDEN', loss, minimum, limit),
      fallingCustomersTotalsQuery('BELDEN', window.comparison!, minimum),
      fallingCustomersListQuery('BELDEN', window.comparison!, minimum, BRAND_INTELLIGENCE_RULES.decline.explainRows),
      itemRevenueQuery(['x'], resolveSalesWindow('2026-11-26')!),
      customerRecoveryQuery('BELDEN', recovery),
      productRecoveryQuery('BELDEN', recovery, recovery.base[0]!, last),
      itemModelsQuery(['x'], '2026-11-26', 1, ['BELDEN']),
      openRuleActionsQuery('BELDEN', ['x']),
      // MB-004: the customers that drive the sales.
      driverCustomersQuery('BELDEN', window.comparison!, driverWindows('2026-11')),
      driverProductsQuery('BELDEN', window.comparison!, minimum, BRAND_INTELLIGENCE_RULES.drivers.productRows),
      driverCustomerProductsQuery('BELDEN', window.comparison!, ['x'], BRAND_INTELLIGENCE_RULES.drivers.productsPerCustomer),
    ]

    expected.forEach((query, index) => {
      expect(prepared.get(index + 1), `q${index + 1}`).toBe(flat(query.sql))
    })
  })

  it('the parameters are the values the endpoint binds', () => {
    expect(executes[0]).toContain("q1('BELDEN', '2026-08-01', '2026-10-31', '2026-05-01', '2026-07-31')")
    expect(executes[1]).toContain("q2(ARRAY['BELDEN']::TEXT[], '2026-08', '2026-08', '2026-09', '2026-10', 1000)")
    expect(executes[2]).toContain("'2026-10', 1000, 5)")
    expect(executes[5]).toContain("q6('BELDEN', '2026-11-01', '2026-11-26', '2026-10-01', '2026-10-27', 1000)")
    expect(executes[6]).toContain("'2026-10-27', 1000, 10)")
    expect(executes[7]).toContain("q8('2026-08-27', '2026-11-26', :'item_keys'::TEXT[])")
    // The models of the articles of a page: the item keys and the latest inventory import.
    expect(executes[10]).toContain("q11(:'item_keys'::TEXT[], '2026-11-26', :inventory_import, ARRAY['BELDEN']::TEXT[])")
    // There is no query for the articles with no brand any more (3C): the last block is the open actions.
    expect(executes[11]).toContain('q12(')
    expect(script).not.toContain('sin marca')
    // MB-004: the same windows as the fall; the listed customers are a psql variable.
    expect(executes[12]).toContain("q13('BELDEN', '2026-11-01', '2026-11-26', '2026-10-01', '2026-10-27', '2026-05-01')")
    expect(executes[13]).toContain("'2026-10-27', 1000, 5)")
    expect(executes[14]).toContain(":'customer_ids'::TEXT[], 3)")
  })

  it('a query without parameters would be executed without parentheses', () => {
    expect(executes.every((line) => !/EXECUTE q\d+\(\)/.test(line))).toBe(true)
  })
})
