// EX-001: the SQL of the monthly trend of a portfolio (brandsService.js). It adds
// brand_period_metrics by month. The pool here is a tiny in-memory
// brand_period_metrics that applies the two statements the way PostgreSQL would,
// so the test checks the parameters, the mapping and that a portfolio of one
// brand gives the same months as the series of the brand page.

import { describe, expect, it, vi } from 'vitest'

import {
  seriesDifferences,
} from '../../server/scripts/simulateMyDayViews.js'

import {
  buildMonthlySeries,
} from '../../server/services/brandRules.js'

import {
  loadMonthlySeriesRows,
  loadPortfolioMonthlySeriesRows,
  monthlySeriesQuery,
  portfolioMonthlySeriesQuery,
} from '../../server/services/brandsService.js'

interface MetricRow {
  brand_key: string | null
  period_id: string
  revenue: number
  gross_profit: number
  gross_margin: number | null
  quantity: number
  active_customers: number
  active_products: number
  documents: number
}

const row = (
  brand: string | null,
  period: string,
  revenue: number,
  grossProfit: number,
  customers = 5,
): MetricRow => ({
  brand_key: brand,
  period_id: period,
  revenue,
  gross_profit: grossProfit,
  // The materialized view stores the margin as a NUMERIC; the portfolio computes it as a float,
  // so they differ in the last digits (~1e-17 in production): the parity has a tolerance.
  gross_margin: revenue !== 0 ? grossProfit / revenue + 1e-12 : null,
  quantity: Math.round(revenue / 100),
  active_customers: customers,
  active_products: 7,
  documents: 11,
})

const MV: MetricRow[] = [
  row('BELDEN', '2026-09', 1000, 200),
  row('BELDEN', '2026-10', 1500, 300),
  row('BELDEN', '2026-11', 800, 160),
  row('UNVUNIVIEW', '2026-09', 2000, 500, 9),
  row('UNVUNIVIEW', '2026-11', 2500, 600, 12),
  row('ZKTECO', '2026-10', 400, 40),
  // Sales without a brand: only "Todas" (no filter) includes them.
  row(null, '2026-10', 50, 5),
  row('BELDEN', '2025-01', 999, 99),
]

/** brand_period_metrics in memory: the two statements, applied like PostgreSQL. */
function memoryPool() {
  const query = vi.fn(async (sql: string, params: unknown[]) => {
    const text = sql.replace(/\s+/g, ' ')

    if (text.includes('SUM(revenue)')) {
      const [from, to, brands] = params as [string, string, string[] | undefined]
      const byPeriod = new Map<string, { revenue: number, gross_profit: number, quantity: number }>()

      for (const item of MV) {
        const included = text.includes('brand_key = ANY($3::TEXT[])')
          ? item.brand_key !== null && (brands ?? []).includes(item.brand_key)
          : true

        if (item.period_id >= from && item.period_id <= to && included) {
          const total = byPeriod.get(item.period_id) ?? { revenue: 0, gross_profit: 0, quantity: 0 }

          total.revenue += item.revenue
          total.gross_profit += item.gross_profit
          total.quantity += item.quantity
          byPeriod.set(item.period_id, total)
        }
      }

      return {
        rows: [...byPeriod.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([period_id, total]) => ({
          period_id,
          revenue: String(total.revenue),
          gross_profit: String(total.gross_profit),
          quantity: String(total.quantity),
        })),
      }
    }

    // The series of one brand: brand_key = $1.
    const [brand, from, to] = params as [string, string, string]

    return {
      rows: MV.filter((item) => item.brand_key === brand && item.period_id >= from && item.period_id <= to)
        .sort((a, b) => a.period_id.localeCompare(b.period_id))
        .map((item) => ({
          period_id: item.period_id,
          revenue: String(item.revenue),
          gross_profit: String(item.gross_profit),
          gross_margin: item.gross_margin === null ? null : String(item.gross_margin),
          quantity: String(item.quantity),
          active_customers: String(item.active_customers),
          active_products: String(item.active_products),
          documents: String(item.documents),
        })),
    }
  })

  return { pool: { query }, query }
}

const flat = (sql: string) => sql.replace(/\s+/g, ' ').trim()

describe('EX-001 portfolio series query', () => {
  it('Mis marcas: the brands go as ONE array parameter, never in the text', () => {
    const { sql, params } = portfolioMonthlySeriesQuery(['BELDEN', 'UNVUNIVIEW'], '2024-12', '2026-11')

    expect(flat(sql)).toContain('FROM brand_period_metrics WHERE period_id BETWEEN $1 AND $2 AND brand_key = ANY($3::TEXT[]) GROUP BY period_id ORDER BY period_id')
    expect(sql).not.toContain('BELDEN')
    expect(params).toEqual(['2024-12', '2026-11', ['BELDEN', 'UNVUNIVIEW']])
  })

  it('Todas: no brand filter at all (the sales without a brand included)', () => {
    const { sql, params } = portfolioMonthlySeriesQuery(null, '2024-12', '2026-11')

    expect(sql).not.toContain('brand_key')
    expect(flat(sql)).toContain('WHERE period_id BETWEEN $1 AND $2 GROUP BY period_id')
    expect(params).toEqual(['2024-12', '2026-11'])
  })

  it('adds only what can be added: revenue, gross profit and quantity (no distinct counts)', () => {
    const { sql } = portfolioMonthlySeriesQuery(['A'], '2026-01', '2026-11')

    expect(flat(sql)).toContain('SUM(revenue) AS revenue, SUM(gross_profit) AS gross_profit, SUM(quantity) AS quantity')
    expect(sql).not.toMatch(/active_customers|active_products|documents/)
  })

  it('is a read of the materialized view only, a SELECT with no values in the text', () => {
    for (const query of [portfolioMonthlySeriesQuery(['A'], '2026-01', '2026-11'), portfolioMonthlySeriesQuery(null, '2026-01', '2026-11')]) {
      expect(query.sql.replace(/'[^']*'/g, '')).not.toMatch(/\b(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|TRUNCATE)\b/)
      expect(query.sql).not.toContain('sales_facts')
      expect(query.sql).not.toMatch(/2026|2024/)
    }
  })
})

describe('EX-001 portfolio series rows', () => {
  it('adds the brands by month, oldest first, with the margin of the sum', async () => {
    const { pool } = memoryPool()
    const rows = await loadPortfolioMonthlySeriesRows(pool, ['BELDEN', 'UNVUNIVIEW'], '2026-09', '2026-11')

    expect(rows.map((item) => item.periodId)).toEqual(['2026-09', '2026-10', '2026-11'])
    expect(rows[0]).toMatchObject({ revenue: 3000, grossProfit: 700, quantity: 30 })
    expect(rows[0]!.grossMargin).toBeCloseTo(700 / 3000, 10)
    expect(rows[1]).toMatchObject({ revenue: 1500, grossProfit: 300 })
    expect(rows[2]).toMatchObject({ revenue: 3300, grossProfit: 760 })
  })

  it('customers, products and documents are null (not additive)', async () => {
    const { pool } = memoryPool()

    for (const item of await loadPortfolioMonthlySeriesRows(pool, ['BELDEN', 'UNVUNIVIEW'], '2026-09', '2026-11')) {
      expect(item).toMatchObject({ customers: null, products: null, documents: null })
    }
  })

  it('Todas includes the brands outside the PM list and the sales without a brand', async () => {
    const { pool } = memoryPool()
    const rows = await loadPortfolioMonthlySeriesRows(pool, null, '2026-09', '2026-11')

    // 2026-10: BELDEN 1500 + ZKTECO 400 + no brand 50.
    expect(rows.find((item) => item.periodId === '2026-10')).toMatchObject({ revenue: 1950, grossProfit: 345 })
  })

  it('a month without rows is missing (the series shows "—"), and the range limits the months', async () => {
    const { pool } = memoryPool()
    const rows = await loadPortfolioMonthlySeriesRows(pool, ['ZKTECO'], '2026-09', '2026-11')

    expect(rows.map((item) => item.periodId)).toEqual(['2026-10'])
  })
})

describe('EX-001 parity: a portfolio of one brand is the series of the brand page', () => {
  const seriesOf = (rows: unknown[]) => buildMonthlySeries({
    endPeriod: '2026-11',
    metricRows: rows,
    targetRows: [{ periodId: '2026-10', revenue: 2000, grossProfit: 400, grossMargin: null }],
    cutoff: '2026-11-24',
  })

  it.each(['BELDEN', 'UNVUNIVIEW', 'ZKTECO'])('%s: same months, revenue, gross profit, margin, quantity, quota and attainment', async (brand) => {
    const { pool } = memoryPool()
    const fromBrand = await loadMonthlySeriesRows(pool, brand, '2024-12', '2026-11')
    const fromPortfolio = await loadPortfolioMonthlySeriesRows(pool, [brand], '2024-12', '2026-11')

    expect(fromPortfolio.map((item) => item.periodId)).toEqual(fromBrand.map((item) => item.periodId))
    expect(seriesDifferences(seriesOf(fromBrand), seriesOf(fromPortfolio))).toEqual([])
    expect(seriesOf(fromPortfolio)).toHaveLength(24)
  })

  it('the SQL of both reads the same view and the same period range', () => {
    expect(flat(monthlySeriesQuery('BELDEN', '2024-12', '2026-11').sql)).toContain('FROM brand_period_metrics WHERE brand_key = $1 AND period_id BETWEEN $2 AND $3')
    expect(flat(portfolioMonthlySeriesQuery(['BELDEN'], '2024-12', '2026-11').sql)).toContain('FROM brand_period_metrics WHERE period_id BETWEEN $1 AND $2 AND brand_key = ANY($3::TEXT[])')
  })
})
