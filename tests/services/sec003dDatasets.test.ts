// SEC-003D: GET /api/data/sales and GET /api/data/targets hide the gross profit (and the gross
// profit and margin targets) without cost access: SQL, parameters and the rows that go out. The
// cost scope is the SEC-003A one (resolveCostScope / buildCostVisibilityCondition).

import { describe, expect, it, vi } from 'vitest'

import { loadSalesDataset } from '../../server/services/salesReadService.js'
import { loadTargetDataset } from '../../server/services/targetReadService.js'
import { buildDatasetEtag } from '../../server/services/datasetCacheService.js'
import { DATASET_RESPONSE_FORMAT_VERSION } from '../../server/services/datasetCacheService.js'

const flat = (sql: string) => sql.replace(/\s+/g, ' ').trim()

/** A pool whose sales query answers like PostgreSQL would for the SQL it was given. */
function salesPool(rows: Array<Record<string, unknown>>) {
  const query = vi.fn(async (sql: string, params?: unknown[]) => {
    if (sql.includes('FROM data_imports')) {
      return { rowCount: 1, rows: [{ id: 5, file_name: 'ventas.xlsx', uploaded_at: new Date('2026-12-01T00:00:00Z') }] }
    }

    // The CASE of the SQL: the profit is returned only for the visible brands.
    const text = flat(sql)
    const costParam = text.match(/brand_key\(brand\) = ANY\(\$(\d+)::TEXT\[\]\)/)
    const visibleBrands = costParam ? (params?.[Number(costParam[1]) - 1] as string[]) : null
    const everyone = text.includes('CASE WHEN TRUE THEN gross_profit END')
    const nobody = text.includes('CASE WHEN FALSE THEN gross_profit END')
    const selected = rows.map((row) => ({
      ...row,
      gross_profit: everyone || (visibleBrands && visibleBrands.includes(String(row.brand).toUpperCase().replace(/[^A-Z0-9]/g, '')))
        ? row.gross_profit
        : nobody || visibleBrands ? null : null,
    }))

    return { rowCount: selected.length, rows: selected }
  })
  const release = vi.fn()

  return { pool: { connect: vi.fn(async () => ({ query, release })) }, query }
}

const ROWS = [
  { sale_date: new Date('2026-11-01T00:00:00Z'), brand: 'UNV', revenue: '1000', gross_profit: '250', customer_id: 'C1', customer_name: 'Uno', product_name: 'A', product_code: 'A', model: 'M', product_status: 'A', quantity: '1', document_number: 'F1', location: 'CDMX', sales_rep: 'X', currency: 'MXN' },
  { sale_date: new Date('2026-11-02T00:00:00Z'), brand: 'BELDEN', revenue: '500', gross_profit: '100', customer_id: 'C2', customer_name: 'Dos', product_name: 'B', product_code: 'B', model: 'M', product_status: 'A', quantity: '1', document_number: 'F2', location: 'CDMX', sales_rep: 'X', currency: 'MXN' },
]

describe('SEC-003D sales dataset', () => {
  it('with cost access to everything: the same rows as before, costHidden false', async () => {
    const { pool, query } = salesPool(ROWS)
    const dataset = await loadSalesDataset(pool, { scope: 'all', brandIds: [] }, { mode: 'all' })

    expect(dataset?.normalizedRows.map((row: { grossProfit: number | null }) => row.grossProfit)).toEqual([250, 100])
    expect(dataset?.costHidden).toBe(false)
    expect(flat(String(query.mock.calls[1]?.[0]))).toContain('CASE WHEN TRUE THEN gross_profit END AS gross_profit')
  })

  it('without cost access: grossProfit null on every row (never 0), costHidden true, revenue stays', async () => {
    const { pool, query } = salesPool(ROWS)
    const dataset = await loadSalesDataset(pool, { scope: 'all', brandIds: [] }, { mode: 'none' })

    expect(dataset?.normalizedRows.map((row: { grossProfit: number | null }) => row.grossProfit)).toEqual([null, null])
    expect(dataset?.normalizedRows.map((row: { revenue: number }) => row.revenue)).toEqual([1000, 500])
    expect(dataset?.costHidden).toBe(true)
    expect(flat(String(query.mock.calls[1]?.[0]))).toContain('CASE WHEN FALSE THEN gross_profit END AS gross_profit')
  })

  it('a missing scope denies the cost (the safe default)', async () => {
    const { pool } = salesPool(ROWS)
    const dataset = await loadSalesDataset(pool, { scope: 'all', brandIds: [] })

    expect(dataset?.normalizedRows.every((row: { grossProfit: number | null }) => row.grossProfit === null)).toBe(true)
    expect(dataset?.costHidden).toBe(true)
  })

  it('cost access to some brands only: brand by brand, and the cost scope is a parameter, not text', async () => {
    const { pool, query } = salesPool(ROWS)
    const dataset = await loadSalesDataset(
      pool,
      { scope: 'all', brandIds: [] },
      { mode: 'assigned', brandKeys: ['UNV'] },
    )
    const [sql, params] = query.mock.calls[1] as [string, unknown[]]

    expect(dataset?.normalizedRows.map((row: { grossProfit: number | null }) => row.grossProfit)).toEqual([250, null])
    expect(dataset?.costHidden).toBe(true)
    expect(flat(sql)).toContain('CASE WHEN brand_key(brand) = ANY($1::TEXT[]) THEN gross_profit END AS gross_profit')
    expect(sql).not.toContain('UNV')
    expect(params).toEqual([['UNV']])
  })

  it('an assigned user keeps their brand filter ($1) and the cost parameter goes after it ($2)', async () => {
    const { pool, query } = salesPool([ROWS[0]!])
    const dataset = await loadSalesDataset(
      pool,
      { scope: 'assigned', brandIds: ['UNV'] },
      { mode: 'assigned', brandKeys: ['UNV'] },
    )
    const [sql, params] = query.mock.calls[1] as [string, unknown[]]

    expect(flat(sql)).toContain('WHERE REGEXP_REPLACE( UPPER(brand), \'[^A-Z0-9]\', \'\', \'g\' ) = ANY($1::TEXT[])')
    expect(flat(sql)).toContain('CASE WHEN brand_key(brand) = ANY($2::TEXT[]) THEN gross_profit END')
    expect(params).toEqual([['UNV'], ['UNV']])
    expect(dataset?.costHidden).toBe(false)
  })

  it('the cost scope is part of the ETag and the format version was raised', () => {
    const state = { importCount: '1', maxImportId: '5', maxCompletedAt: 'x', dataVersion: '3' }
    const access = { scope: 'assigned', brandIds: ['UNV'] }
    const withCost = buildDatasetEtag({ datasetType: 'sales', state, access, costScope: { mode: 'assigned', brandKeys: ['UNV'] } })
    const withoutCost = buildDatasetEtag({ datasetType: 'sales', state, access, costScope: { mode: 'none' } })

    expect(withCost).not.toBe(withoutCost)
    expect(DATASET_RESPONSE_FORMAT_VERSION).toBe(4)
  })
})

describe('SEC-003D targets dataset', () => {
  function targetsPool() {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('FROM data_imports')) {
        return { rowCount: 1, rows: [{ file_name: 'cuotas.xlsx', uploaded_at: new Date('2026-12-01T00:00:00Z'), ignored_rows: 0 }] }
      }

      const hidden = flat(sql).includes('CASE WHEN FALSE')
      const row = { brand_id: 'UNV', period_id: '2026-11', target_revenue: '1000', target_gross_profit: hidden ? null : '250', target_gross_margin: hidden ? null : '0.25', working_days: 21 }

      return { rowCount: 1, rows: [row] }
    })

    return { pool: { connect: vi.fn(async () => ({ query, release: vi.fn() })) }, query }
  }

  it('without cost access the gross profit and margin targets are null (never 0); the revenue target stays', async () => {
    const { pool, query } = targetsPool()
    const dataset = await loadTargetDataset(pool, { mode: 'none' })

    expect(dataset?.normalizedRows[0]).toMatchObject({ targetRevenue: 1000, targetGrossProfit: null, targetGrossMargin: null, workingDays: 21 })
    expect(flat(String(query.mock.calls[0]?.[0]))).toContain('CASE WHEN FALSE THEN target_gross_profit END AS target_gross_profit')
  })

  it('with cost access they are the stored values, as before', async () => {
    const { pool } = targetsPool()
    const dataset = await loadTargetDataset(pool, { mode: 'all' })

    expect(dataset?.normalizedRows[0]).toMatchObject({ targetGrossProfit: 250, targetGrossMargin: 0.25 })
  })

  it('a missing scope denies them, and a brand scope is a parameter', async () => {
    const { pool, query } = targetsPool()

    expect((await loadTargetDataset(pool))?.normalizedRows[0]).toMatchObject({ targetGrossProfit: null })

    await loadTargetDataset(pool, { mode: 'assigned', brandKeys: ['UNV'] })

    const [sql, params] = query.mock.calls.at(-2) as [string, unknown[]]

    expect(flat(sql)).toContain('CASE WHEN brand_key(brand_id) = ANY($1::TEXT[]) THEN target_gross_profit END')
    expect(params).toEqual([['UNV']])
  })
})
