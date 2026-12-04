// PR-001C: the reads of "Calidad de producto" with a fake pool: the SQL reuses the cascade of identity (no copy), counts EVERY line, takes the
// absolute value per line, hides the profit without cost access, and the result is kept per import.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'

import {
  CATALOG_PRODUCTS_QUERY,
  DATA_VERSION_QUERY,
  clearProductQualityCache,
  loadProductQuality,
  loadProductQualityReport,
  productQualityGroupsQuery,
} from '../../server/services/productQualityService.js'

const SERVICE = readFileSync(join(process.cwd(), 'server', 'services', 'productQualityService.js'), 'utf8')
const flat = (sql: string) => sql.replace(/\s+/g, ' ')

/** Every $n up to the number of values is used, and none above it (a parameter without use is a PostgreSQL error). */
function placeholdersAreConsistent(query: { text: string, values: unknown[] }) {
  const used = new Set([...query.text.matchAll(/\$(\d+)/g)].map((match) => Number(match[1])))

  return {
    unused: query.values.map((_, index) => index + 1).filter((number) => !used.has(number)),
    above: [...used].filter((number) => number > query.values.length),
  }
}

const groupRow = (overrides: Record<string, unknown> = {}) => ({
  status: 'matched', reason: 'matched_by_name', name_key: 'IPC-A1', code_key: null, brand_key: 'UNV', model_key: 'M1',
  rows: '10', value: '1000.50', net_revenue: '900', gross_profit: '300', quantity: '20', documents: '4',
  candidate_names: ['IPC-A1'], candidate_codes: ['A1'], master_brand_key: 'UNV', master_model_key: 'M1', ...overrides,
})

describe('PR-001C the SQL reuses the cascade of identity', () => {
  const query = productQualityGroupsQuery({ mode: 'all' })
  const text = flat(query.text)

  it('runs buildProductIdentityCtes (the one cascade) and keeps no copy of it', () => {
    expect(SERVICE).toContain('buildProductIdentityCtes')
    expect(text).toContain('reconciled_sales')
    expect(text).toContain('canonical_sales')
    expect(text).toContain('product_name_index')
    // The service has none of the indexes or the CASE of the match of its own.
    expect(SERVICE).not.toMatch(/product_name_index|product_code_index|product_brand_model_index|matched_by_name'\s*THEN/)
  })

  it('groups the lines by the four NORMALIZED values and counts every line (with or without brand)', () => {
    expect(text).toContain('GROUP BY l.name_key, l.code_key, l.brand_key, l.model_key')
    expect(text).not.toMatch(/WHERE[^)]*BTRIM\(f\.brand\)/)
    expect(text).toContain('COUNT(*) AS q_rows')
  })

  it('the value is the absolute value of EACH line; the documents are the distinct ones of the group', () => {
    expect(text).toContain('SUM(ABS(COALESCE(l.revenue, 0))) AS q_value')
    expect(text).toContain('COUNT(DISTINCT l.document_key) AS q_documents')
    expect(text).toContain("NULLIF(BTRIM(f.document_number), '') AS document_key")
  })

  it('the cause, the normalized values and the candidates of the master come out of the cascade', () => {
    for (const column of ['status', 'reason', 'name_key', 'code_key', 'brand_key', 'model_key', 'candidate_names', 'candidate_codes', 'master_brand_key', 'master_model_key']) {
      expect(text).toMatch(new RegExp(`\\bAS ${column}\\b|\\b${column}\\b`))
    }

    expect(text).toContain("c.q_reason IN ('matched_by_name', 'ambiguous_name') AND np.name_key = c.q_name_key")
    expect(text).toContain("c.q_reason IN ('matched_by_erp_code', 'ambiguous_erp_code') AND np.code_key = c.q_code_key")
    expect(text).toContain("c.q_reason IN ('matched_by_brand_model', 'ambiguous_brand_model') AND np.brand_key = c.q_brand_key AND np.model_key = c.q_model_key")
  })

  it('the profit is NULL (never 0) when any line of the group is out of the cost scope (SEC-003D)', () => {
    expect(text).toContain('CASE WHEN BOOL_AND(l.cost_visible) THEN SUM(COALESCE(l.gross_profit, 0)) END AS q_gross_profit')
    expect(flat(productQualityGroupsQuery({ mode: 'all' }).text)).toContain('TRUE AS cost_visible')
    expect(flat(productQualityGroupsQuery({ mode: 'none' }).text)).toContain('FALSE AS cost_visible')
  })

  it('parameters are consistent in every cost scope', () => {
    for (const scope of [{ mode: 'all' }, { mode: 'none' }, { mode: 'assigned', brandKeys: ['UNVUNIVIEW'] }]) {
      expect(placeholdersAreConsistent(productQualityGroupsQuery(scope))).toEqual({ unused: [], above: [] })
    }

    expect(productQualityGroupsQuery({ mode: 'assigned', brandKeys: ['UNVUNIVIEW'] }).values).toEqual([['UNVUNIVIEW']])
  })

  it('reads nothing of the 047 tables (they are by raw tuple and day: this needs the absolute value of each line)', () => {
    expect(SERVICE).not.toMatch(/product_sales_day|product_customer_month|sales_product_identity/)
  })
})

describe('PR-001C the report and the cache per import', () => {
  beforeEach(() => clearProductQualityCache())

  const pool = (imports: { sales: number, products: number }, calls: string[] = [], version: number | 'missing' | 'error' = 1) => ({
    async query(sql: string) {
      const text = flat(sql)

      calls.push(text.slice(0, 60))

      if (text === DATA_VERSION_QUERY) {
        if (version === 'error') {
          throw new Error('relation "data_cache_version" does not exist')
        }

        return { rows: version === 'missing' ? [] : [{ version: String(version) }] }
      }

      if (text.includes('FROM data_imports')) {
        return {
          rows: [
            { dataset_type: 'sales', id: imports.sales, uploaded_at: '2026-12-01T10:00:00Z' },
            { dataset_type: 'products', id: imports.products, uploaded_at: '2026-12-01T09:00:00Z' },
          ],
        }
      }

      if (text === CATALOG_PRODUCTS_QUERY) {
        return { rows: [{ products: '4300' }] }
      }

      return { rows: [groupRow(), groupRow({ status: 'ambiguous', reason: 'ambiguous_name', name_key: 'DUP', rows: '2', value: '50', gross_profit: null, candidate_names: ['DUP', 'DUP'], candidate_codes: ['1', '2'] })] }
    },
  })

  it('builds the report from the groups (numbers come as text from PostgreSQL)', async () => {
    const report = await loadProductQualityReport(pool({ sales: 1, products: 1 }), { mode: 'all' })

    expect(report.totals.rows).toBe(12)
    expect(report.totals.value).toBeCloseTo(1050.5, 5)
    expect(report.kpis.catalogProducts).toBe(4300)
    expect(report.issues).toHaveLength(1)
    expect(report.issues[0]).toMatchObject({ reason: 'ambiguous_name', grossProfit: null })
  })

  it('keeps the result per (latest sales import, latest products import, cost scope) and recomputes when an import closes', async () => {
    const calls: string[] = []
    const first = await loadProductQuality(pool({ sales: 1, products: 1 }, calls), { mode: 'all' })
    const second = await loadProductQuality(pool({ sales: 1, products: 1 }, calls), { mode: 'all' })

    expect(first.cached).toBe(false)
    expect(second.cached).toBe(true)
    expect(second.report).toBe(first.report)
    expect(first.sources).toEqual({ salesImportId: 1, productsImportId: 1 })

    // A new sales import, another products import and another cost scope are other results.
    expect((await loadProductQuality(pool({ sales: 2, products: 1 }, calls), { mode: 'all' })).cached).toBe(false)
    expect((await loadProductQuality(pool({ sales: 2, products: 2 }, calls), { mode: 'all' })).cached).toBe(false)
    expect((await loadProductQuality(pool({ sales: 2, products: 2 }, calls), { mode: 'none' })).cached).toBe(false)
    expect((await loadProductQuality(pool({ sales: 2, products: 2 }, calls), { mode: 'none' })).cached).toBe(true)
  })

  it('the manual version of the data (data_cache_version) is part of the key: a correction with psql that raises it invalidates the report', async () => {
    const calls: string[] = []
    const reads = () => calls.filter((call) => call.includes('WITH sales_source')).length
    const first = await loadProductQuality(pool({ sales: 1, products: 1 }, calls, 7), { mode: 'all' })
    const same = await loadProductQuality(pool({ sales: 1, products: 1 }, calls, 7), { mode: 'all' })
    const raised = await loadProductQuality(pool({ sales: 1, products: 1 }, calls, 8), { mode: 'all' })
    const again = await loadProductQuality(pool({ sales: 1, products: 1 }, calls, 8), { mode: 'all' })

    expect([first.cached, same.cached, raised.cached, again.cached]).toEqual([false, true, false, true])
    expect(reads()).toBe(2)
    // The version is read from the same table as the ETag of /api/data/*.
    expect(DATA_VERSION_QUERY).toBe('SELECT version FROM public.data_cache_version WHERE id = 1')
    expect(SERVICE).toContain('data_cache_version')
  })

  it('if the version cannot be read (error or no row) it computes every time and keeps nothing', async () => {
    for (const version of ['error', 'missing'] as const) {
      clearProductQualityCache()

      const calls: string[] = []
      const first = await loadProductQuality(pool({ sales: 1, products: 1 }, calls, version), { mode: 'all' })
      const second = await loadProductQuality(pool({ sales: 1, products: 1 }, calls, version), { mode: 'all' })

      expect([first.cached, second.cached], version).toEqual([false, false])
      expect(calls.filter((call) => call.includes('WITH sales_source')), version).toHaveLength(2)

      // And a report kept before is not served while the version is unreadable.
      await loadProductQuality(pool({ sales: 1, products: 1 }, [], 3), { mode: 'all' })

      expect((await loadProductQuality(pool({ sales: 1, products: 1 }, [], version), { mode: 'all' })).cached, version).toBe(false)
    }
  })
})
