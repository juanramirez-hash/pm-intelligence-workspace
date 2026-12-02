// EX-001: the timing script of Mi día (Todas) and of the Marcas page. Its helpers are
// pure; the whole script is smoke-tested here against a fake pool (no database), so
// the plumbing (the real routers mounted in-process, the timing of every query, the
// report and the series parity) works before it is run in production.

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  main,
  MONEY_TOLERANCE,
  RATIO_TOLERANCE,
  sameValue,
  seriesDifferences,
  sqlPreview,
  summarizeEndpoint,
} from '../../server/scripts/simulateMyDayViews.js'

describe('EX-001 simulation helpers', () => {
  it('summarizes an endpoint: queries, their sum and the slowest', () => {
    const row = summarizeEndpoint('GET /x', 120.4, 2048, [
      { ms: 10, sql: 'SELECT 1' },
      { ms: 80, sql: 'SELECT   *\n  FROM sales_facts' },
      { ms: 20, sql: 'SELECT 3' },
    ])

    expect(row).toMatchObject({ label: 'GET /x', wallMs: 120.4, bytes: 2048, queryCount: 3, queryMs: 110, slowestMs: 80 })
    expect(row.slowestSql).toBe('SELECT * FROM sales_facts')
    expect(summarizeEndpoint('GET /y', 5, 10, [])).toMatchObject({ queryCount: 0, slowestMs: 0, slowestSql: '' })
  })

  it('cuts a long query on one line', () => {
    expect(sqlPreview('A  B\nC')).toBe('A B C')
    expect(sqlPreview('x'.repeat(300), 20)).toHaveLength(20)
    expect(sqlPreview('x'.repeat(300), 20).endsWith('…')).toBe(true)
  })

  const month = (periodId: string, revenue: number | null, extra: Record<string, unknown> = {}) => ({
    periodId, hasSales: revenue !== null, partial: false, revenue, grossMargin: null, target: null, attainment: null, ...extra,
  })

  it('the series parity ignores what a portfolio cannot add (customers, products, documents)', () => {
    const brand = [month('2026-10', 100, { customers: 4, products: 5, documents: 6 }), month('2026-11', null)]
    const portfolio = [month('2026-10', 100, { customers: null, products: null, documents: null }), month('2026-11', null)]

    expect(seriesDifferences(brand, portfolio)).toEqual([])
  })

  it('the series parity reports the months that differ, and a missing series', () => {
    const differences = seriesDifferences([month('2026-10', 100), month('2026-11', 200)], [month('2026-10', 100), month('2026-11', 201)])

    expect(differences).toEqual(['2026-11 revenue: ficha 200 vs cartera 201'])
    expect(seriesDifferences([month('2026-10', 1)], [])[0]).toContain('months: ficha 1 vs cartera 0')
    expect(seriesDifferences(undefined, [])).toEqual(['series missing'])
  })

  it('ratios (margin, attainment) use a 1e-9 tolerance: 1e-17 is the same, 1e-6 is not', () => {
    const ficha = [month('2026-10', 100, { grossMargin: 0.2, attainment: 0.75, target: { revenue: 100, grossMargin: 0.2 } })]

    expect(seriesDifferences(ficha, [month('2026-10', 100, { grossMargin: 0.2 + 3e-17, attainment: 0.75 - 1e-12, target: { revenue: 100, grossMargin: 0.2 + 1e-12 } })])).toEqual([])
    expect(seriesDifferences(ficha, [month('2026-10', 100, { grossMargin: 0.200001, attainment: 0.75, target: { revenue: 100, grossMargin: 0.2 } })]))
      .toEqual(['2026-10 grossMargin: ficha 0.2 vs cartera 0.200001'])
    expect(RATIO_TOLERANCE).toBe(1e-9)
  })

  it('amounts are compared to the cent: half a cent is the same, two cents are not', () => {
    expect(seriesDifferences([month('2026-10', 100.004)], [month('2026-10', 100)])).toEqual([])
    expect(seriesDifferences([month('2026-10', 100.02)], [month('2026-10', 100)])).toHaveLength(1)
    expect(MONEY_TOLERANCE).toBe(0.005)
  })

  it('a value on one side only is a difference (null against a number), in both directions, and names the side', () => {
    const withMargin = month('2026-10', 100, { target: { revenue: 100, grossProfit: 20, grossMargin: 0.2 } })
    const withoutMargin = month('2026-10', 100, { target: { revenue: 100, grossProfit: 20, grossMargin: null } })

    expect(seriesDifferences([withMargin], [withoutMargin])).toEqual(['2026-10 target.grossMargin: ficha 0.2 vs cartera null'])
    expect(seriesDifferences([withoutMargin], [withMargin])).toEqual(['2026-10 target.grossMargin: ficha null vs cartera 0.2'])
    expect(sameValue('target.grossMargin', null, 0)).toBe(false)
  })
})

// A pool with almost no data: every query answers with no rows except the data cutoff and
// the identity of a brand. The real routers run all their queries and answer with empty
// results, which is enough to run the whole plumbing of the script.
const fake = vi.hoisted(() => {
  const queries: string[] = []
  const pool = {
    on: vi.fn(),
    end: vi.fn(async () => {}),
    query: vi.fn(async (sql: unknown) => {
      queries.push(typeof sql === 'string' ? sql : '')

      if (typeof sql === 'string' && sql.includes('SHOW transaction_read_only')) {
        return { rows: [{ transaction_read_only: 'on' }] }
      }

      // The data cutoff and a known brand: enough for the routes to run their queries.
      if (typeof sql === 'string' && sql.includes('MAX(sale_date)')) {
        return { rows: [{ cutoff: '2026-11-24' }] }
      }

      if (typeof sql === 'string' && sql.includes('AS known')) {
        return { rows: [{ known: true, label: 'BELDEN', first_sale_date: '2019-01-02', last_sale_date: '2026-11-23' }] }
      }

      return { rows: [] }
    }),
  }

  return { pool, queries }
})

vi.mock('dotenv/config', () => ({}))
vi.mock('../../server/db/pool.js', () => ({ pool: fake.pool }))

describe('EX-001 the script runs the real routers and reports', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('Todas and Mis marcas, every block of Mi día, the Marcas page and the parity of one brand', async () => {
    const logs: string[] = []

    vi.spyOn(console, 'log').mockImplementation((...parts: unknown[]) => { logs.push(parts.join(' ')) })

    await main(['--mine=BELDEN,UNV (UNIVIEW)', '--period=2026-11', '--repeat=1'])

    const output = logs.join('\n')

    // Read only: every connection starts read only through a startup parameter (not a query
    // on the pool 'connect' event, which made pg warn "already executing a query") and it
    // is checked before starting.
    expect(process.env.PGOPTIONS).toContain('-c default_transaction_read_only=on')
    expect(fake.pool.on).not.toHaveBeenCalled()
    expect(output).toContain('solo lectura: on')
    // Mi día in Todas with ALL its blocks, and in Mis marcas.
    for (const label of [
      'GET /api/my-day (Todas)',
      'GET /api/my-day/lost-customers (Todas, limit 5)',
      'GET /api/my-day/stock-alerts (Todas, limit 10)',
      'GET /api/my-day/arrivals (Todas, upcoming, 20)',
      'GET /api/actions (abiertas, 500)',
      'GET /api/my-day (Mis marcas)',
      'GET /api/brand-portfolio/series (Todas)',
      'GET /api/brand-portfolio/series (Mis marcas)',
      'GET /api/brands (directorio, Todas)',
    ]) {
      expect(output, label).toContain(label)
    }
    expect(output).toContain('la página completa (todos a la vez, como el navegador)')
    expect(output).toContain('Paridad: cartera de una marca (BELDEN)')
    expect(output).toContain('Mi día · Todas (view=all), todos los bloques')
    // Nothing is written.
    expect(fake.queries.join('\n').replace(/'[^']*'/g, '')).not.toMatch(/\b(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|TRUNCATE)\b/)
    expect(fake.pool.end).toHaveBeenCalled()
  })
})
