// MB-002: the EXPLAIN script measures EXACTLY the SQL the endpoints run, in
// blocks that do not abort each other, with constants only in EXECUTE.

import { execFileSync } from 'node:child_process'

import { describe, expect, it, vi } from 'vitest'

import {
  BUSINESS_CALENDAR_SEED,
  createBusinessCalendar,
} from '../../server/services/businessCalendar.js'

import {
  billedAfterImportQuery,
  computeForecast,
  datasetPeriodsQuery,
  exchangeRatesQuery,
  pipelineProjectsQuery,
  projectSplitQuery,
  unmatchedDocumentsQuery,
} from '../../server/services/forecastService.js'

const flat = (sql: string) => sql.replace(/\s+/g, ' ').trim()

const script = execFileSync(
  process.execPath,
  ['server/scripts/explainForecastQueries.js', '--cutoff=2026-11-26', '--portfolio-mine=BELDEN,UNVUNIVIEW', '--portfolio-all', '--import-date=2026-11-25'],
  { encoding: 'utf8' },
)
const lines = script.split('\n')
const prepared = new Map(
  lines
    .map((line) => /^PREPARE q(\d+) AS (.*);$/.exec(line))
    .filter((match): match is RegExpExecArray => match !== null)
    .map((match) => [Number(match[1]), match[2] ?? '']),
)

describe('MB-002 EXPLAIN script', () => {
  it('is read only and one block per query, each inside its own savepoint', () => {
    expect(script.startsWith('\\set ON_ERROR_STOP off\nBEGIN READ ONLY;')).toBe(true)
    expect(script.trimEnd().endsWith('ROLLBACK;')).toBe(true)
    expect(prepared.size).toBe(11)
    expect((script.match(/EXPLAIN \(ANALYZE, BUFFERS\)/g) ?? []).length).toBe(11)

    for (let block = 1; block <= 11; block += 1) {
      const start = lines.indexOf(`SAVEPOINT s${block};`)

      expect(start, `block ${block}`).toBeGreaterThan(-1)
      expect(lines[start + 3]).toBe(`ROLLBACK TO SAVEPOINT s${block};`)
      expect(lines[start + 4]).toBe('DEALLOCATE ALL;')
      expect(lines[start + 5]).toBe(`RELEASE SAVEPOINT s${block};`)
    }

    expect(script.replace(/'[^']*'/g, '')).not.toMatch(/\b(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|TRUNCATE)\b/)
  })

  it('EXECUTE only receives constants: no sub-select (psql variables are written as quoted literals)', () => {
    const executes = lines.filter((line) => line.startsWith('EXPLAIN (ANALYZE, BUFFERS) EXECUTE'))

    expect(executes).toHaveLength(11)

    for (const line of executes) {
      expect(line).not.toMatch(/\(\s*SELECT/i)
    }

    expect(script).toContain(":'all_brands'::TEXT[]")
    expect(script).toContain(":'mature_ids'::TEXT[]")
    // The lists are read before, into the variables, outside the measured blocks.
    expect(script).toMatch(/AS all_brands \\gset/)
    expect(script).toMatch(/AS mature_ids \\gset/)
  })

  it('the measured SQL is the text of the builders the endpoints use', () => {
    const mine = ['BELDEN', 'UNVUNIVIEW']
    const expected = [
      projectSplitQuery('2026-05-01', '2026-11-26', mine),
      projectSplitQuery('2026-11-01', '2026-11-26', mine),
      pipelineProjectsQuery('2026-11-01', '2026-11-30', mine, false),
      unmatchedDocumentsQuery('2026-11-01', '2026-11-30', '2026-10-01', '2026-11-26', mine, false),
      projectSplitQuery('2026-05-01', '2026-11-26', []),
      projectSplitQuery('2026-11-01', '2026-11-26', []),
      pipelineProjectsQuery('2026-11-01', '2026-11-30', [], true),
      unmatchedDocumentsQuery('2026-11-01', '2026-11-30', '2026-10-01', '2026-11-26', [], true),
      billedAfterImportQuery('2026-11-25', '2026-11-26', []),
      exchangeRatesQuery('2026-11'),
      datasetPeriodsQuery(),
    ]

    expected.forEach((query, index) => {
      expect(prepared.get(index + 1), `q${index + 1}`).toBe(flat(query.sql))
    })
  })

  it('the parameters are the values the endpoints bind', () => {
    const executes = lines.filter((line) => line.startsWith('EXPLAIN (ANALYZE, BUFFERS) EXECUTE'))

    expect(executes[0]).toContain("q1('2026-05-01', '2026-11-26', ARRAY['BELDEN', 'UNVUNIVIEW']::TEXT[])")
    expect(executes[2]).toContain("q3('2026-11-01', '2026-11-30', ARRAY['BELDEN', 'UNVUNIVIEW']::TEXT[], false)")
    expect(executes[6]).toContain("q7('2026-11-01', '2026-11-30', :'all_brands'::TEXT[], true)")
    expect(executes[8]).toContain("q9('2026-11-25', '2026-11-26', :'mature_ids'::TEXT[])")
    expect(executes[9]).toContain("q10('2026-11')")
  })
})

describe('MB-002 the endpoint sends the same SQL', () => {
  it('computeForecast sends the text of every builder, with its parameters', async () => {
    const sent: Array<{ sql: string, params: unknown[] }> = []
    const query = vi.fn(async (sql: string, params: unknown[] = []) => {
      sent.push({ sql, params })

      if (sql.includes('DISTINCT period_id')) {
        return { rows: ['2025-11', '2026-10', '2026-11'].map((period_id) => ({ period_id })) }
      }

      if (sql.includes('FROM projects p')) {
        return { rows: [{ project_id: 'P-06', name: 'P', primary_brand: 'BELDEN', brand_key: 'BELDEN', status_code: '06', status_label: '06', forecast_stage: 'mature', closing_probability: null, estimated_billing_date: '2026-11-30', currency: 'USD', amount_to_close: '10', customer_name: null }] }
      }

      if (sql.includes('FROM data_imports')) {
        return { rows: [{ dataset_type: 'projects', id: '1', uploaded_at: new Date('2026-11-25T15:00:00Z') }] }
      }

      return { rows: [] }
    })

    await computeForecast({
      pool: { query },
      period: '2026-11',
      dataCutoff: '2026-11-26',
      calendar: createBusinessCalendar([...BUSINESS_CALENDAR_SEED]),
      brandKeys: ['BELDEN', 'UNVUNIVIEW'],
      costScope: { mode: 'all' },
      now: new Date('2026-11-27T12:00:00Z'),
    })

    const find = (builder: { sql: string, params: unknown[] }) =>
      sent.find((item) => flat(item.sql) === flat(builder.sql))

    const split = find(projectSplitQuery('x', 'y', []))
    const pipeline = find(pipelineProjectsQuery('x', 'y', [], false))
    const billed = find(billedAfterImportQuery('x', 'y', []))
    const rates = find(exchangeRatesQuery('x'))
    const unmatched = find(unmatchedDocumentsQuery('x', 'y', 'z', 'w', [], false))
    const periods = find(datasetPeriodsQuery())

    for (const [name, item] of Object.entries({ split, pipeline, billed, rates, unmatched, periods })) {
      expect(item, name).toBeDefined()
    }

    // Same SQL as the script, with the values of the endpoint.
    expect(split!.params).toEqual(['2025-11-01', '2026-11-26', ['BELDEN', 'UNVUNIVIEW']])
    expect(pipeline!.params).toEqual(['2026-11-01', '2026-11-30', ['BELDEN', 'UNVUNIVIEW'], false])
    expect(billed!.params).toEqual(['2026-11-25', '2026-11-26', ['P-06']])
    expect(rates!.params).toEqual(['2026-11'])
    expect(unmatched!.params).toEqual(['2026-11-01', '2026-11-30', '2026-10-01', '2026-11-26', ['BELDEN', 'UNVUNIVIEW'], false])
  })
})
