// C-001B: the demand per item that Compras needs, aggregated by the server
// (server/services/purchasingDemandService.js).

import { describe, expect, it } from 'vitest'

import {
  DEMAND_LOOKBACK_PERIODS,
  DEMAND_ROW_KEYS,
  brandScopeCondition,
  demandPeriodsQuery,
  demandRowsQuery,
  loadPurchasingDemand,
  selectDemandWindow,
} from '../../server/services/purchasingDemandService.js'
import { normalizeAssignedBrandIds } from '../../server/services/salesReadService.js'
import { fakeSalesPool } from './fixtures/salesDemandFakePool'
import type { NormalizedSalesRow } from '../../src/features/data-center/importers/sales/salesTypes'

function sale(date: string, brand: string, name: string | null, quantity: number, code: string | null = name): NormalizedSalesRow {
  return {
    date,
    brand,
    revenue: quantity * 10,
    // The table has a gross profit; it must never leave the server in this endpoint.
    grossProfit: quantity * 3,
    customerId: 'C-1',
    customerName: 'Cliente',
    productName: name,
    productCode: code,
    model: name,
    productStatus: null,
    quantity,
    documentNumber: 'D-1',
    location: 'CDMX',
    salesRep: 'Ana',
    currency: 'MXN',
  }
}

describe('C-001B the window of periods is the one the forecast engine reads', () => {
  it('lookback is the 6 closed periods of the baseline engine (HISTORICAL_LOOKBACK_PERIODS)', () => {
    expect(DEMAND_LOOKBACK_PERIODS).toBe(6)
  })

  it('the month in progress, the 6 periods with sales before it and the same month of the previous year', () => {
    const periods = ['2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']
    const window = selectDemandWindow(periods)

    expect(window.currentPeriodId).toBe('2026-12')
    expect(window.seasonalPeriodId).toBe('2025-12')
    // The window measured in production on 2 Dec 2026: {2025-12, 2026-06..2026-12}.
    expect(window.windowPeriodIds).toEqual(['2025-12', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'])
    expect(window.periodIds).toEqual([...periods].sort())
  })

  it('counts the periods that HAVE sales (a month without sales is not a period)', () => {
    const window = selectDemandWindow(['2026-01', '2026-02', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'])

    // 2026-03 has no sales: the 7 periods are 2026-02 and the 6 that follow.
    expect(window.windowPeriodIds).toEqual(['2026-02', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'])
  })

  it('without sales the previous year the window has no seasonal period', () => {
    const window = selectDemandWindow(['2026-05', '2026-06', '2026-07', '2026-08'])

    expect(window.seasonalPeriodId).toBeNull()
    expect(window.windowPeriodIds).toEqual(['2026-05', '2026-06', '2026-07', '2026-08'])
  })

  it('no periods, no window; any order and duplicates', () => {
    expect(selectDemandWindow([])).toEqual({ periodIds: [], currentPeriodId: null, seasonalPeriodId: null, windowPeriodIds: [] })
    expect(selectDemandWindow(['2026-02', '2026-01', '2026-02', 'x']).windowPeriodIds).toEqual(['2026-01', '2026-02'])
  })
})

describe('C-001B the brand scope is the one of GET /api/data/sales', () => {
  it('an assigned scope compares the brands without symbols and in upper case, as the sales dataset does', () => {
    const access = { scope: 'assigned', brandIds: ['UNV (UNIVIEW)', 'zk-teco'] }
    const condition = brandScopeCondition(access, 1)

    expect(condition.params).toEqual([normalizeAssignedBrandIds(access.brandIds)])
    expect(condition.params[0]).toEqual(['UNVUNIVIEW', 'ZKTECO'])
    expect(condition.sql).toContain("REGEXP_REPLACE(UPPER(brand), '[^A-Z0-9]', '', 'g') = ANY($1::TEXT[])")
  })

  it('scope all has no brand condition', () => {
    expect(brandScopeCondition({ scope: 'all', brandIds: [] }, 1)).toEqual({ sql: '', params: [] })
  })

  it('the queries bind the parameters in order: window first, brands second', () => {
    const access = { scope: 'assigned', brandIds: ['UNV'] }
    const periods = demandPeriodsQuery(access)
    const rows = demandRowsQuery(access, ['2026-01', '2026-02'])

    expect(periods.values).toEqual([['UNV']])
    expect(periods.text).toContain('ANY($1::TEXT[])')
    expect(rows.values).toEqual([['2026-01', '2026-02'], ['UNV']])
    expect(rows.text).toContain('period_id = ANY($1::TEXT[])')
    expect(rows.text).toContain('ANY($2::TEXT[])')
    expect(demandRowsQuery({ scope: 'all', brandIds: [] }, ['2026-01']).values).toEqual([['2026-01']])
  })

  it('the query reads only the demand columns: no gross profit, no cost, no customer', () => {
    const text = demandRowsQuery({ scope: 'all', brandIds: [] }, ['2026-01']).text

    expect(text).not.toMatch(/gross_profit|cost|customer|document_number|sales_rep/i)
    expect(text).toContain('SUM(quantity)')
    expect(text).toContain('SUM(revenue)')
    expect(text).toContain('GROUP BY period_id, brand, product_code, product_name, model')
  })
})

describe('C-001B loadPurchasingDemand', () => {
  const rows = [
    sale('2026-01-05', 'UNV', 'P-1', 4),
    sale('2026-01-20', 'UNV', 'P-1', 6),
    sale('2026-01-10', 'HIKVISION', 'H-1', 3),
    sale('2026-02-03', 'UNV', 'P-1', 5),
    sale('2025-01-03', 'UNV', 'OLD', 9),
    sale('2026-02-25', 'UNV', null, 1, 'ONLY-CODE'),
  ]

  it('groups by period, brand, code, name and model; sums quantity and revenue; keeps the latest date', async () => {
    const demand = await loadPurchasingDemand(fakeSalesPool(rows), { scope: 'all', brandIds: [] })
    const january = demand.rows.find((row: { period: string, productName: string }) => row.period === '2026-01' && row.productName === 'P-1')

    expect(january).toEqual({
      period: '2026-01',
      brand: 'UNV',
      productCode: 'P-1',
      productName: 'P-1',
      model: 'P-1',
      quantity: 10,
      revenue: 100,
      lastDate: '2026-01-20',
    })
    expect(demand.currentPeriodId).toBe('2026-02')
    expect(demand.dataCutoff).toBe('2026-02-25')
    // Every period with sales, even the ones outside the window.
    expect(demand.periodIds).toEqual(['2025-01', '2026-01', '2026-02'])
    expect(demand.windowPeriodIds).toEqual(['2025-01', '2026-01', '2026-02'])
  })

  it('carries only the allowed keys: quantity and revenue, never the gross profit', async () => {
    const demand = await loadPurchasingDemand(fakeSalesPool(rows), { scope: 'all', brandIds: [] })

    expect(Object.keys(demand).sort()).toEqual(['currentPeriodId', 'dataCutoff', 'periodIds', 'rows', 'windowPeriodIds'])

    for (const row of demand.rows) {
      expect(Object.keys(row).sort()).toEqual([...DEMAND_ROW_KEYS].sort())
      expect(typeof row.quantity).toBe('number')
      expect(typeof row.revenue).toBe('number')
    }

    expect(JSON.stringify(demand)).not.toMatch(/grossProfit|gross_profit|margin|cost/i)
  })

  it('keeps a product with no name (only code) as its own group', async () => {
    const demand = await loadPurchasingDemand(fakeSalesPool(rows), { scope: 'all', brandIds: [] })

    expect(demand.rows.find((row: { productCode: string | null }) => row.productCode === 'ONLY-CODE')).toMatchObject({
      productName: null,
      quantity: 1,
    })
  })

  it('a PM only gets the demand of its brands (and the periods of its brands)', async () => {
    const pool = fakeSalesPool(rows)
    const demand = await loadPurchasingDemand(pool, { scope: 'assigned', brandIds: ['hikvision'] })

    expect(new Set(demand.rows.map((row: { brand: string }) => row.brand))).toEqual(new Set(['HIKVISION']))
    expect(demand.periodIds).toEqual(['2026-01'])
    expect(demand.currentPeriodId).toBe('2026-01')
    expect(pool.queries).toHaveLength(2)
  })

  it('only the rows of the window go out: 2 queries, no sales of the whole history', async () => {
    const many = Array.from({ length: 12 }, (_, index) => sale(`2026-${String(index + 1).padStart(2, '0')}-10`, 'UNV', 'P-1', 1))
    const pool = fakeSalesPool(many)
    const demand = await loadPurchasingDemand(pool, { scope: 'all', brandIds: [] })

    expect(demand.windowPeriodIds).toHaveLength(7)
    expect(demand.rows).toHaveLength(7)
    expect(demand.periodIds).toHaveLength(12)
    expect(pool.queries).toHaveLength(2)
  })

  it('without sales: an empty answer and one query only', async () => {
    const pool = fakeSalesPool([])
    const demand = await loadPurchasingDemand(pool, { scope: 'all', brandIds: [] })

    expect(demand).toEqual({ currentPeriodId: null, dataCutoff: null, periodIds: [], windowPeriodIds: [], rows: [] })
    expect(pool.queries).toHaveLength(1)
  })
})
