// EX-001: the EXPLAIN script of the portfolio trend measures EXACTLY the SQL the
// endpoint runs (Mis marcas of a PM and Todas), read only, in blocks that do not
// abort each other, with constants only in EXECUTE.

import { execFileSync } from 'node:child_process'

import { describe, expect, it } from 'vitest'

import {
  portfolioMonthlySeriesQuery,
  portfolioTargetsRangeQuery,
} from '../../server/services/brandsService.js'

const flat = (sql: string) => sql.replace(/\s+/g, ' ').trim()

const run = (...args: string[]) => execFileSync(
  process.execPath,
  ['server/scripts/explainPortfolioSeriesQueries.js', ...args],
  { encoding: 'utf8' },
)

const script = run('--cutoff=2026-11-30', '--portfolio-mine=BELDEN,UNV (UNIVIEW),ZKTECO')

describe('EX-001 EXPLAIN of the portfolio trend', () => {
  it('is read only, with a savepoint per block and timing', () => {
    expect(script.startsWith('\\set ON_ERROR_STOP off\nBEGIN READ ONLY;\n\\timing on')).toBe(true)
    expect(script.trimEnd().endsWith('ROLLBACK;')).toBe(true)
    expect(script).not.toMatch(/\b(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|TRUNCATE)\b/)
    expect(script.match(/^SAVEPOINT s\d+;$/gm)).toHaveLength(4)
    expect(script.match(/^ROLLBACK TO SAVEPOINT s\d+;$/gm)).toHaveLength(4)
    expect(script.match(/EXPLAIN \(ANALYZE, BUFFERS\) EXECUTE/g)).toHaveLength(4)
  })

  it('measures the very same SQL of the endpoint: 24 months ending at the period, Mis marcas and Todas', () => {
    const mine = ['BELDEN', 'UNVUNIVIEW', 'ZKTECO']

    for (const query of [
      portfolioMonthlySeriesQuery(mine, '2024-12', '2026-11'),
      portfolioTargetsRangeQuery(mine, '2024-12', '2026-11'),
      portfolioMonthlySeriesQuery(null, '2024-12', '2026-11'),
      portfolioTargetsRangeQuery(null, '2024-12', '2026-11'),
    ]) {
      expect(script).toContain(`PREPARE `)
      expect(script).toContain(flat(query.sql))
    }

    expect(script).toContain("EXECUTE q1('2024-12', '2026-11', ARRAY['BELDEN', 'UNVUNIVIEW', 'ZKTECO']::TEXT[]);")
    expect(script).toContain("EXECUTE q3('2024-12', '2026-11');")
  })

  it('Todas runs without a PM list; Mis marcas only when the brands are given', () => {
    const onlyAll = run('--cutoff=2026-11-30')

    expect(onlyAll.match(/EXPLAIN \(ANALYZE, BUFFERS\) EXECUTE/g)).toHaveLength(2)
    expect(onlyAll).not.toContain('Mis marcas')
    expect(run('--cutoff=2026-11-30', '--period=2026-09')).toContain("EXECUTE q1('2024-10', '2026-09');")
  })

  it('does not connect to a database', () => {
    const source = execFileSync(process.execPath, ['-e', "process.stdout.write(require('node:fs').readFileSync('server/scripts/explainPortfolioSeriesQueries.js','utf8'))"], { encoding: 'utf8' })

    expect(source).not.toMatch(/db\/pool|new Pool|pg'/)
  })
})
