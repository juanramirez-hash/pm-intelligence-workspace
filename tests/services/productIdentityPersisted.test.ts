// PR-001A-HOTFIX3 (migration 047): the persisted identity of the products and its aggregates. What is tested here without a database:
// the migration and its rollback, REQUIRED_SCHEMA, the SQL the refresh writes (the cascade is NOT copied: it comes from buildProductIdentityCtes),
// the refresh in a savepoint that never fails an import, the freshness guard with its live fallback and kill switch, and the reads of the
// directory and the ficha from the persisted tables (same columns as the live statement, consistent parameters).

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { REQUIRED_SCHEMA } from '../../server/db/schemaCheck.js'
import { EMPTY_CALENDAR } from '../../server/services/businessCalendar.js'
import {
  DAY_INSERT_SQL,
  CUSTOMER_MONTH_INSERT_SQL,
  identityInsertSql,
  identityUpdateSql,
  refreshProductIdentity,
  refreshProductIdentityMap,
  refreshProductIdentitySafely,
} from '../../server/services/productIdentityRefresh.js'
import { buildProductIdentityCtes } from '../../server/services/salesAnalyticsService.js'
import { productWindows } from '../../server/services/productRules.js'
import {
  IDENTITY_SOURCES,
  identityStateOf,
  loadProductDirectory,
  loadProductFicha,
  productFactsAggregateQuery,
  productFactsQuery,
  productIdentityPersistedQuery,
  productIdentityQuery,
  resolveIdentitySource,
  windowsAreWholeMonths,
} from '../../server/services/productsService.js'

const root = process.cwd()
const read = (...parts: string[]) => readFileSync(join(root, ...parts), 'utf8')
const flat = (sql: string) => sql.replace(/\s+/g, ' ')
const MIGRATION = read('server', 'migrations', '047_product_identity_and_aggregates.sql')
const ROLLBACK = read('server', 'migrations', 'rollback', '047_product_identity_and_aggregates.rollback.sql')

const CUTOFF = '2026-12-10'
const windows = productWindows('2026-12', CUTOFF, EMPTY_CALENDAR)

/** Every $n up to the number of values is used, and none above it (a parameter without use is a PostgreSQL error). */
function placeholdersAreConsistent(query: { text: string, values: unknown[] }) {
  const used = new Set([...query.text.matchAll(/\$(\d+)/g)].map((match) => Number(match[1])))
  const unused = query.values.map((_, index) => index + 1).filter((number) => !used.has(number))
  const above = [...used].filter((number) => number > query.values.length)

  return { unused, above }
}

type Handler = { match: (sql: string) => boolean, rows: Array<Record<string, unknown>> | ((values: unknown[]) => Array<Record<string, unknown>>) | Error }

function fakePool(handlers: Handler[]) {
  const calls: Array<{ sql: string, values: unknown[] }> = []

  return {
    calls,
    async query(sql: string, values: unknown[] = []) {
      const text = flat(sql)

      calls.push({ sql: text, values })

      const handler = handlers.find((item) => item.match(text))

      if (!handler) {
        return { rows: [] }
      }

      if (handler.rows instanceof Error) {
        throw handler.rows
      }

      return { rows: typeof handler.rows === 'function' ? handler.rows(values) : handler.rows }
    },
  }
}

const has = (...parts: string[]) => (sql: string) => parts.every((part) => sql.includes(part))

const FRESH_STATE = {
  enabled: true,
  built_at: '2026-12-10T08:00:00Z',
  sales_import_id: '41',
  products_import_id: 12,
  identity_rows: 9000,
  day_rows: 400000,
  customer_month_rows: 250000,
  build_ms: 6000,
  latest_sales_import_id: 41,
  latest_products_import_id: '12',
}

const stateHandler = (row: Record<string, unknown> | null): Handler => ({
  match: has('FROM sales_product_identity_state'),
  rows: row ? [row] : [],
})

describe('PR-001A-HOTFIX3 the migration 047 and its rollback', () => {
  it('creates the four derived tables and gives them to the application user (the 037 lesson)', () => {
    for (const table of ['sales_product_identity', 'product_sales_day', 'product_customer_month', 'sales_product_identity_state']) {
      expect(MIGRATION).toContain(`CREATE TABLE IF NOT EXISTS public.${table}`)
      expect(MIGRATION).toContain(`ALTER TABLE public.${table} OWNER TO pm_intelligence`)
      expect(ROLLBACK).toContain(`DROP TABLE IF EXISTS public.${table}`)
    }
  })

  it('seeds NO business data: only the single state row, so data_cache_version is NOT raised', () => {
    const inserts = MIGRATION.match(/INSERT INTO [\w.]+/g) ?? []

    expect(inserts).toEqual(['INSERT INTO public.sales_product_identity_state'])
    expect(MIGRATION).not.toMatch(/UPDATE\s+public\.data_cache_version/)
    expect(MIGRATION).toMatch(/NO sube data_cache_version/)
    expect(ROLLBACK).not.toMatch(/UPDATE\s+public\.data_cache_version/)
  })

  it('is one transaction with its rollback (also one), and the rollback never touches sales_facts or products', () => {
    for (const sql of [MIGRATION, ROLLBACK]) {
      expect(sql.trimStart().startsWith('BEGIN;')).toBe(true)
      expect(sql.trimEnd().endsWith('COMMIT;')).toBe(true)
    }

    expect(ROLLBACK).not.toMatch(/DROP TABLE[^;]*(sales_facts|products)\b/)
    expect(ROLLBACK).toContain('enabled = FALSE')
  })

  it('the state is ONE row with a kill switch, and the tables keep unique keys', () => {
    expect(MIGRATION).toMatch(/enabled BOOLEAN NOT NULL DEFAULT TRUE/)
    expect(MIGRATION).toMatch(/CHECK\s*\(id = 1\)/)
    expect(MIGRATION).toMatch(/PRIMARY KEY \(identity_id, sale_date\)/)
    expect(MIGRATION).toMatch(/PRIMARY KEY \(identity_id, month_start, customer_id\)/)
    expect(MIGRATION).toMatch(/UNIQUE \(brand, product_name, product_code, model\)/)
  })

  it('REQUIRED_SCHEMA lists every table and every column of the migration (the backend does not start without them)', () => {
    const tables = new Map<string, string[]>()

    for (const block of MIGRATION.matchAll(/CREATE TABLE IF NOT EXISTS public\.(\w+) \(([\s\S]*?)\n\);/g)) {
      const columns = [...block[2].matchAll(/^ {2}(\w+) (?:INTEGER|TEXT|DATE|NUMERIC|BIGINT|SMALLINT|BOOLEAN|TIMESTAMPTZ)\b/gm)].map((match) => match[1])

      tables.set(block[1], columns)
    }

    expect([...tables.keys()].sort()).toEqual(['product_customer_month', 'product_sales_day', 'sales_product_identity', 'sales_product_identity_state'])

    for (const [table, columns] of tables) {
      expect(REQUIRED_SCHEMA).toContainEqual({ migration: '047', table })

      for (const column of columns) {
        expect(REQUIRED_SCHEMA).toContainEqual({ migration: '047', table, column })
      }
    }
  })
})

describe('PR-001A-HOTFIX3 what the refresh writes', () => {
  it('the identity rows come from the ONE cascade (buildProductIdentityCtes): no copy of the CASE of the match', () => {
    const insert = identityInsertSql()
    const source = read('server', 'services', 'productIdentityRefresh.js')

    expect(insert).toContain('reconciled_sales')
    expect(insert).toContain('canonical_sales')
    expect(source).toContain('buildProductIdentityCtes')
    // The persisted columns are read from the canonical sales; the match itself is never decided in this file.
    expect(source).not.toMatch(/product_name_index|product_code_index|product_brand_model_index/)
    expect(flat(insert)).toContain('INSERT INTO sales_product_identity')
  })

  it('the cascade is run over the DISTINCT tuples with no owners (the owner of the scope is read later), and keeps what it decided', () => {
    const insert = flat(identityInsertSql())

    expect(insert).toContain('GROUP BY COALESCE(f.brand')
    expect(insert).toContain('WHERE FALSE')
    // fixed_product_id is NULL ONLY for a name outside the master that no owner has yet decided.
    expect(insert).toMatch(/matched_product_id IS NULL AND reconciliation_status <> 'ambiguous' AND base_id IS NOT NULL AND NOT base_in_master THEN NULL ELSE product_id END AS fixed_product_id/)
    expect(insert).toContain("'SALES::' || brand_id || '::' || base_id AS sales_product_id")
    expect(insert).toContain('brand_key(raw_brand) AS brand_key')
    // A line with no brand is not a sale of any brand: it has no identity.
    expect(insert).toContain("NULLIF(BTRIM(f.brand), '') IS NOT NULL")
  })

  it('the Product Master changed: only the identity columns are recomputed, in place (the identity_id of every tuple stays)', () => {
    const update = flat(identityUpdateSql())

    expect(update).toContain('UPDATE sales_product_identity i SET')
    expect(update).not.toContain('identity_id =')
    expect(update).toContain('canonical_sales')
  })

  it('the aggregates are grouped by the identity of the tuple and carry the figures the rules read', () => {
    const day = flat(DAY_INSERT_SQL)
    const month = flat(CUSTOMER_MONTH_INSERT_SQL)

    expect(day).toContain('INSERT INTO product_sales_day (identity_id, sale_date, revenue, quantity, line_count, positive_count)')
    expect(day).toContain('COUNT(*) FILTER (WHERE f.revenue > 0)')
    expect(day).toContain('GROUP BY i.identity_id, f.sale_date')
    expect(month).toContain('INSERT INTO product_customer_month (identity_id, month_start, customer_id, revenue, line_count)')
    expect(month).toContain("DATE_TRUNC('month', f.sale_date)")
    // The sales of nobody are not a customer.
    expect(month).toContain("NULLIF(BTRIM(f.customer_id), '') IS NOT NULL")
  })

  it('the lines join back to their identity by the same raw tuple as the live read (NULL and empty are one tuple)', () => {
    for (const sql of [DAY_INSERT_SQL, CUSTOMER_MONTH_INSERT_SQL].map(flat)) {
      expect(sql).toContain("i.brand = COALESCE(f.brand, '')")
      expect(sql).toContain("i.product_name = COALESCE(f.product_name, '')")
      expect(sql).toContain("i.product_code = COALESCE(f.product_code, '')")
      expect(sql).toContain("i.model = COALESCE(f.model, '')")
    }
  })

  it('the default text of the cascade does not change (Sales Analytics and Marcas read it): canonicalColumns only add', () => {
    const plain = buildProductIdentityCtes('')
    const withColumns = buildProductIdentityCtes('', { canonicalColumns: ['reconciled.status AS extra_status'] })

    expect(plain).not.toContain('extra_status')
    expect(withColumns).toContain('reconciled.status AS extra_status')
    expect(flat(withColumns).replace(', reconciled.status AS extra_status', '')).toBe(flat(plain))
  })

  it('rebuilds with DELETE (never TRUNCATE: it would lock the readers until the COMMIT), in order, analyzes and marks the state', async () => {
    const statements: string[] = []
    const client = {
      async query(sql: string) {
        const text = flat(sql)

        statements.push(text)

        return { rowCount: text.includes('INSERT INTO sales_product_identity ') ? 9000 : text.includes('INSERT INTO product_sales_day') ? 400000 : text.includes('INSERT INTO product_customer_month') ? 250000 : 0, rows: [] }
      },
    }
    const result = await refreshProductIdentity(client)
    const order = (needle: string) => statements.findIndex((statement) => statement.includes(needle))

    expect(statements.some((statement) => /TRUNCATE/i.test(statement))).toBe(false)
    expect(order('DELETE FROM product_customer_month')).toBeLessThan(order('DELETE FROM sales_product_identity'))
    expect(order('DELETE FROM sales_product_identity')).toBeLessThan(order('INSERT INTO sales_product_identity '))
    expect(order('INSERT INTO sales_product_identity ')).toBeLessThan(order('INSERT INTO product_sales_day'))
    expect(order('INSERT INTO product_sales_day')).toBeLessThan(order('INSERT INTO product_customer_month'))
    expect(statements.filter((statement) => statement.startsWith('ANALYZE')).length).toBe(3)

    const state = statements.find((statement) => statement.startsWith('UPDATE sales_product_identity_state'))!

    expect(state).toContain("dataset_type = 'sales'")
    expect(state).toContain("dataset_type = 'products'")
    expect(state).toContain('built_at = NOW()')
    expect(result).toMatchObject({ identityRows: 9000, dayRows: 400000, customerMonthRows: 250000 })
  })
})

describe('PR-001A-HOTFIX3 the refresh never fails an import (a savepoint)', () => {
  const logger = () => ({ error: vi.fn() })

  it('success: SAVEPOINT, the refresh and RELEASE; a sales import rebuilds everything, a products import only the map', async () => {
    const statements: string[] = []
    const client = {
      async query(sql: string) {
        statements.push(flat(sql))

        return { rowCount: 1, rows: [{ built: true, sales_current: true }] }
      },
    }
    const sales = await refreshProductIdentitySafely(client, 'sales', { log: logger() })

    expect(sales.ok).toBe(true)
    expect(statements[0]).toBe('SAVEPOINT product_identity_refresh')
    expect(statements.at(-1)).toBe('RELEASE SAVEPOINT product_identity_refresh')
    expect(statements.some((statement) => statement.startsWith('INSERT INTO product_sales_day'))).toBe(true)

    statements.length = 0

    const products = await refreshProductIdentitySafely(client, 'products', { log: logger() })

    expect(products.ok).toBe(true)
    expect(statements.some((statement) => statement.startsWith('INSERT INTO product_sales_day'))).toBe(false)
    expect(statements.some((statement) => statement.startsWith('UPDATE sales_product_identity i SET') || statement.includes('UPDATE sales_product_identity i SET'))).toBe(true)
  })

  it('a failure rolls back to the savepoint, is logged and does NOT throw: the import keeps its own work', async () => {
    const statements: string[] = []
    const log = logger()
    const client = {
      async query(sql: string) {
        statements.push(flat(sql))

        if (sql.includes('INSERT INTO product_sales_day')) {
          throw new Error('disk full')
        }

        return { rowCount: 0, rows: [] }
      },
    }
    const result = await refreshProductIdentitySafely(client, 'sales', { log })

    expect(result.ok).toBe(false)
    expect(statements).toContain('ROLLBACK TO SAVEPOINT product_identity_refresh')
    expect(statements.some((statement) => statement.startsWith('UPDATE sales_product_identity_state'))).toBe(false)
    expect(log.error).toHaveBeenCalled()
  })

  it('only when the savepoint cannot be rolled back (the transaction is aborted) the error goes up, like any other statement', async () => {
    const client = {
      async query(sql: string) {
        if (sql.startsWith('ROLLBACK TO SAVEPOINT') || sql.includes('INSERT INTO product_sales_day')) {
          throw new Error('aborted')
        }

        return { rowCount: 0, rows: [] }
      },
    }

    await expect(refreshProductIdentitySafely(client, 'sales', { log: logger() })).rejects.toThrow('aborted')
  })

  it('a products import leaves a state that was already stale (or never built) as it is', async () => {
    const statements: string[] = []
    const client = {
      async query(sql: string) {
        statements.push(flat(sql))

        return { rowCount: 0, rows: [{ built: true, sales_current: false }] }
      },
    }
    const result = await refreshProductIdentityMap(client)

    expect(result.skipped).toBe(true)
    expect(statements.length).toBe(1)
  })

  it('the importers call it in the same transaction, right before the COMMIT', () => {
    for (const [file, trigger] of [['salesChunkImportService.js', 'sales'], ['productChunkImportService.js', 'products']]) {
      const source = read('server', 'services', file)
      const call = source.indexOf(`refreshProductIdentitySafely(client, '${trigger}')`)

      expect(call).toBeGreaterThan(source.indexOf('refresh_sales_fallback_owner_candidates'))
      expect(source.indexOf("await client.query('COMMIT')", call)).toBeGreaterThan(call)
      expect(source.slice(call, source.indexOf("await client.query('COMMIT')", call))).not.toMatch(/\bBEGIN\b/)
    }
  })
})

describe('PR-001A-HOTFIX3 the persisted tables are used only when they are fresh (and fall back to the live cascade)', () => {
  it('fresh = switch on, built, and made from the latest import of sales AND of products (ids as numbers or text)', () => {
    expect(identityStateOf(FRESH_STATE)).toEqual({ fresh: true, reason: 'fresh' })
    expect(identityStateOf(null)).toEqual({ fresh: false, reason: 'no-state' })
    expect(identityStateOf({ ...FRESH_STATE, enabled: false })).toEqual({ fresh: false, reason: 'disabled' })
    expect(identityStateOf({ ...FRESH_STATE, built_at: null })).toEqual({ fresh: false, reason: 'never-built' })
    expect(identityStateOf({ ...FRESH_STATE, latest_sales_import_id: 42 })).toEqual({ fresh: false, reason: 'sales-import-changed' })
    expect(identityStateOf({ ...FRESH_STATE, latest_products_import_id: 13 })).toEqual({ fresh: false, reason: 'products-import-changed' })
    // No products import at all, and none when it was built: still the same state.
    expect(identityStateOf({ ...FRESH_STATE, products_import_id: null, latest_products_import_id: null }).fresh).toBe(true)
  })

  it('auto: the tables when fresh; the live cascade when stale, disabled, missing or unreadable', async () => {
    expect(await resolveIdentitySource(fakePool([stateHandler(FRESH_STATE)]))).toBe(IDENTITY_SOURCES.persisted)
    expect(await resolveIdentitySource(fakePool([stateHandler({ ...FRESH_STATE, latest_sales_import_id: 99 })]))).toBe(IDENTITY_SOURCES.live)
    expect(await resolveIdentitySource(fakePool([stateHandler({ ...FRESH_STATE, enabled: false })]))).toBe(IDENTITY_SOURCES.live)
    expect(await resolveIdentitySource(fakePool([stateHandler(null)]))).toBe(IDENTITY_SOURCES.live)
    expect(await resolveIdentitySource(fakePool([{ match: has('sales_product_identity_state'), rows: new Error('relation does not exist') }]))).toBe(IDENTITY_SOURCES.live)
  })

  it("'live' never reads the state; 'persisted' (measuring) throws when the tables cannot be used", async () => {
    const pool = fakePool([stateHandler(FRESH_STATE)])

    expect(await resolveIdentitySource(pool, 'live')).toBe('live')
    expect(pool.calls).toEqual([])
    await expect(resolveIdentitySource(fakePool([stateHandler({ ...FRESH_STATE, enabled: false })]), 'persisted')).rejects.toThrow('no están al día (disabled)')
    await expect(resolveIdentitySource(fakePool([{ match: has('sales_product_identity_state'), rows: new Error('boom') }]), 'persisted')).rejects.toThrow('boom')
  })

  it('the state is compared with the latest COMPLETED imports in the same order as loadLatestImports', async () => {
    const pool = fakePool([stateHandler(FRESH_STATE)])

    await resolveIdentitySource(pool)

    expect(pool.calls[0].sql).toContain("dataset_type = 'sales' AND status = 'completed' ORDER BY completed_at DESC NULLS LAST, id DESC LIMIT 1")
    expect(pool.calls[0].sql).toContain("dataset_type = 'products' AND status = 'completed'")
  })

  it('the aggregates answer only whole months of the data (the customers and the customers to recover are counted by month)', () => {
    const comparison = (currentFrom: string, currentTo: string) => ({ currentFrom, currentTo })

    expect(windowsAreWholeMonths(comparison('2026-12-01', '2026-12-31'), '2026-12-10')).toBe(true)
    // The open month up to the cutoff: nothing is after it.
    expect(windowsAreWholeMonths(comparison('2026-12-01', '2026-12-10'), '2026-12-10')).toBe(true)
    // A window that ends before the data does is not the whole month.
    expect(windowsAreWholeMonths(comparison('2026-12-01', '2026-12-10'), '2026-12-20')).toBe(false)
    expect(windowsAreWholeMonths(comparison('2026-12-05', '2026-12-31'), '2026-12-31')).toBe(false)
    expect(windowsAreWholeMonths(comparison('2026-10-01', '2026-12-31'), '2026-12-31')).toBe(true)
    expect(windowsAreWholeMonths(null, '2026-12-31')).toBe(false)
  })
})

describe('PR-001A-HOTFIX3 the directory read from the persisted aggregates', () => {
  const live = productFactsQuery(['UNVUNIVIEW'], windows)
  const persisted = productFactsAggregateQuery(['UNVUNIVIEW'], windows)
  const finalSelect = (sql: string) => sql.slice(sql.lastIndexOf('SELECT '))
  const COLUMNS = ['item_key', 'item_code', 'model', 'brand', 'brand_key', 'revenue', 'current_rows', 'quantity', 'customers', 'previous_revenue', 'previous_rows', 'last_sale', 'demand_units', 'demand_revenue', 'in_universe', 'commercial_status', 'description', 'in_master', 'lost_customers']

  it('answers the same columns as the live statement (the rules and the merge read them unchanged)', () => {
    for (const column of COLUMNS) {
      expect(finalSelect(live.text)).toMatch(new RegExp(`\\b${column}\\b`))
      expect(finalSelect(persisted.text)).toMatch(new RegExp(`\\b${column}\\b`))
    }
  })

  it('reads the tables, never the sales lines, and the identity from the persisted map with the owners of the SCOPE', () => {
    const text = flat(persisted.text)

    expect(text).toContain('FROM product_sales_day d')
    expect(text).toContain('FROM product_customer_month c')
    expect(text).toContain('FROM sales_product_identity i')
    expect(text).not.toContain('FROM sales_facts')
    // The same CTE of the owners as the live read (the persisted candidates of the 035), filtered by the scope of the view.
    expect(text).toContain('public.sales_fallback_owner_candidates')
    expect(text).toContain('candidate.scope_brand_key = ANY(')
    expect(text).toContain('i.brand_key = ANY(')
    expect(text).toContain('o.brand_id = i.brand_id AND o.resolved_model_key = i.owner_model_key THEN i.base_id ELSE i.sales_product_id')
    // The product is the fixed one (match with the master, ambiguous...) or the one the owner of the scope decides.
    expect(text).toContain('COALESCE( i.fixed_product_id,')
  })

  it('"Todas" has no brand filter and no owner scope (every candidate counts, as in the live read)', () => {
    const all = productFactsAggregateQuery(null, windows)

    expect(flat(all.text)).not.toContain('scope_brand_key = ANY')
    expect(flat(all.text)).toContain('WHERE TRUE')
    expect(placeholdersAreConsistent(all)).toEqual({ unused: [], above: [] })
  })

  it('the rules are the same as the live statement: the period, the equivalent window (business day 10 comes with the windows), demand, universe', () => {
    const text = flat(persisted.text)

    expect(text).toContain('MAX(d.sale_date) FILTER (WHERE d.positive_count > 0 AND d.sale_date <=')
    expect(text).toContain('BOOL_OR(d.positive_count > 0 AND d.sale_date BETWEEN')
    expect(text).toContain('previous_revenue')
    expect(text).toContain('demand_units')
    // The windows are the very ones of productWindows: the same dates reach the persisted statement as the live one.
    for (const value of live.values.filter((item) => typeof item === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item as string))) {
      expect(persisted.values).toContain(value)
    }
  })

  it('"por recuperar": no manufacturers nor generic accounts (044/045), the minimum amount, no sale in the 2 complete months', () => {
    const text = flat(persisted.text)

    expect(text).toContain('FROM brand_manufacturer_customers x')
    expect(text).toContain('x.brand_key IS NULL OR x.brand_key = m.brand_key')
    expect(text).toMatch(/p\.base_revenue >= \$\d+ AND p\.inactive_rows = 0/)
    expect(persisted.values).toContain(PRODUCT_MINIMUM)
  })

  it('without a "por recuperar" window the read has no customers to recover and nothing breaks', () => {
    const noLoss = { ...windows, loss: null }
    const query = productFactsAggregateQuery(['UNVUNIVIEW'], noLoss as typeof windows)

    expect(flat(query.text)).toContain('0::BIGINT AS lost_customers')
    expect(flat(query.text)).not.toContain('brand_manufacturer_customers')
    expect(placeholdersAreConsistent(query)).toEqual({ unused: [], above: [] })
  })

  it('every statement has a consistent set of parameters (PostgreSQL refuses an unused one)', () => {
    for (const brandKeys of [null, ['UNVUNIVIEW'], ['STREAMAXMERIVA', 'ZKTECO']]) {
      expect(placeholdersAreConsistent(productFactsAggregateQuery(brandKeys, windows))).toEqual({ unused: [], above: [] })
      expect(placeholdersAreConsistent(productIdentityPersistedQuery('IPC-A1', brandKeys, windows))).toEqual({ unused: [], above: [] })
    }
  })

  it('a user of STREAMAX - MERIVA also owns the historical alias in the owners of the scope', () => {
    const query = productFactsAggregateQuery(['STREAMAXMERIVA'], windows)

    expect(query.values).toContainEqual(['STREAMAXMERIVA', 'MERIVATECHNOLOGYSTREAMAX'])
  })

  it('the ficha identity keeps only the tuples that have sales in the dates of the read, like the live read', () => {
    const query = productIdentityPersistedQuery('IPC-A1', ['UNVUNIVIEW'], windows)
    const text = flat(query.text)
    const liveText = flat(productIdentityQuery('IPC-A1', ['UNVUNIVIEW'], windows).text)

    expect(text).toContain('m.product_id = $')
    expect(text).toContain('EXISTS (SELECT 1 FROM product_sales_day d WHERE d.identity_id = m.identity_id AND d.sale_date BETWEEN')
    expect(query.values).toContain('IPC-A1')
    expect(text).toContain('raw_brand')
    expect(liveText).toContain('raw_brand')
    expect(query.values).toContain(`${windows.series.from}-01`)
    expect(query.values).toContain(windows.comparison!.currentTo)
  })
})

const PRODUCT_MINIMUM = 1000

const sale = (key: string, overrides: Record<string, unknown> = {}) => ({
  item_key: key, item_code: key, model: 'M', brand: 'UNV (UNIVIEW)', brand_key: 'UNVUNIVIEW', revenue: 1000, current_rows: 2, quantity: 5, customers: 2,
  previous_revenue: 500, previous_rows: 1, last_sale: '2026-12-05', demand_units: 30, demand_revenue: 3000, in_universe: true, commercial_status: 'B',
  description: null, in_master: true, lost_customers: 0, ...overrides,
})

describe('PR-001A-HOTFIX3 the endpoints choose the source and never fail because of the tables', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const input = { brandKeys: ['UNVUNIVIEW'], period: '2026-12', cutoff: CUTOFF, calendar: EMPTY_CALENDAR, limit: 25, offset: 0 }
  const brandHandlers: Handler[] = [
    { match: has('FROM brand_period_metrics'), rows: [{ brand_key: 'UNVUNIVIEW', brand_label: 'UNV (UNIVIEW)' }] },
  ]
  const rowsOf = (result: Awaited<ReturnType<typeof loadProductDirectory>>) => result.page?.rows.map((row: { itemKey: string }) => row.itemKey)

  it('fresh tables and whole months: the directory reads the aggregates, once', async () => {
    const pool = fakePool([
      stateHandler(FRESH_STATE),
      { match: has('product_sales_day', 'in_universe'), rows: [sale('FROM-AGGREGATES')] },
      { match: has('canonical_sales', 'in_universe'), rows: [sale('FROM-LIVE')] },
      ...brandHandlers,
    ])
    const result = await loadProductDirectory(pool, input)

    expect(rowsOf(result)).toEqual(['FROM-AGGREGATES'])
    expect(pool.calls.filter((call) => call.sql.includes('canonical_sales')).length).toBe(0)
  })

  it('stale tables (another import was loaded): the live cascade, with no error', async () => {
    const pool = fakePool([
      stateHandler({ ...FRESH_STATE, latest_sales_import_id: 99 }),
      { match: has('product_sales_day', 'in_universe'), rows: [sale('FROM-AGGREGATES')] },
      { match: has('canonical_sales', 'in_universe'), rows: [sale('FROM-LIVE')] },
      ...brandHandlers,
    ])

    expect(rowsOf(await loadProductDirectory(pool, input))).toEqual(['FROM-LIVE'])
  })

  it('the switch off (enabled = false): the live cascade, nothing else changes', async () => {
    const pool = fakePool([
      stateHandler({ ...FRESH_STATE, enabled: false }),
      { match: has('product_sales_day', 'in_universe'), rows: [sale('FROM-AGGREGATES')] },
      { match: has('canonical_sales', 'in_universe'), rows: [sale('FROM-LIVE')] },
      ...brandHandlers,
    ])

    expect(rowsOf(await loadProductDirectory(pool, input))).toEqual(['FROM-LIVE'])
  })

  it('a failure of the aggregate read is logged and falls back to the live cascade (the screen still answers)', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const pool = fakePool([
      stateHandler(FRESH_STATE),
      { match: has('product_sales_day', 'in_universe'), rows: new Error('column does not exist') },
      { match: has('canonical_sales', 'in_universe'), rows: [sale('FROM-LIVE')] },
      ...brandHandlers,
    ])

    expect(rowsOf(await loadProductDirectory(pool, input))).toEqual(['FROM-LIVE'])
    expect(error).toHaveBeenCalled()
  })

  it("'live' (what measureProducts compares against) never touches the persisted tables", async () => {
    const pool = fakePool([
      stateHandler(FRESH_STATE),
      { match: has('canonical_sales', 'in_universe'), rows: [sale('FROM-LIVE')] },
      ...brandHandlers,
    ])

    expect(rowsOf(await loadProductDirectory(pool, { ...input, identitySource: 'live' }))).toEqual(['FROM-LIVE'])
    expect(pool.calls.some((call) => call.sql.includes('product_sales_day') || call.sql.includes('sales_product_identity_state'))).toBe(false)
  })

  it("'persisted' demanded but not usable throws (a measure must not silently compare live with live)", async () => {
    const pool = fakePool([stateHandler({ ...FRESH_STATE, enabled: false }), ...brandHandlers])

    await expect(loadProductDirectory(pool, { ...input, identitySource: 'persisted' })).rejects.toThrow('no están al día')
  })

  it('the window that does not end where the data does is read live (the month aggregates would count other days)', async () => {
    const early = productWindows('2026-12', '2026-12-20', EMPTY_CALENDAR)

    // An explicit cutoff after the end of the current window of a closed period.
    expect(windowsAreWholeMonths({ currentFrom: '2026-11-01', currentTo: '2026-11-30' }, '2026-12-20')).toBe(true)
    expect(windowsAreWholeMonths({ currentFrom: '2026-11-01', currentTo: '2026-11-15' }, '2026-12-20')).toBe(false)
    expect(early.comparison).toBeTruthy()
  })

  it('the ficha: the identity of the product from the tables when fresh, from the cascade otherwise; the other reads do not change', async () => {
    const ficha = { itemKey: 'IPC-A1', brandKeys: ['UNVUNIVIEW'], period: '2026-12', cutoff: CUTOFF, calendar: EMPTY_CALENDAR, costScope: { mode: 'all' } }
    const tuple = { raw_brand: 'UNV (UNIVIEW)', raw_product_name: 'IPC-A1', raw_product_code: 'IPC-A1', raw_model: '' }
    const handlers = (state: Record<string, unknown> | null): Handler[] => [
      stateHandler(state),
      { match: has('FROM identity_map m', 'product_sales_day'), rows: [tuple] },
      { match: has('FROM identity_map WHERE product_id ='), rows: [tuple] },
      { match: has('FROM data_imports', 'UNION'), rows: [] },
    ]
    const fresh = fakePool(handlers(FRESH_STATE))
    const stale = fakePool(handlers({ ...FRESH_STATE, enabled: false }))

    await loadProductFicha(fresh, ficha)
    await loadProductFicha(stale, ficha)

    expect(fresh.calls.some((call) => call.sql.includes('FROM identity_map m') && call.sql.includes('product_sales_day'))).toBe(true)
    expect(fresh.calls.some((call) => call.sql.includes('canonical_sales'))).toBe(false)
    expect(stale.calls.some((call) => call.sql.includes('FROM identity_map WHERE product_id ='))).toBe(true)
    expect(stale.calls.some((call) => call.sql.includes('FROM identity_map m'))).toBe(false)
  })
})

describe('PR-001A-HOTFIX3 the first fill script writes only the four tables of the 047', () => {
  const script = read('server', 'scripts', 'refreshProductIdentity.js')

  it('runs the same function as the importers, in ONE transaction, with --dry-run (ROLLBACK) and the switch', () => {
    expect(script).toContain('refreshProductIdentity(client)')
    expect(script).toContain("'BEGIN'")
    expect(script).toContain("dryRun ? 'ROLLBACK' : 'COMMIT'")
    expect(script).toContain('--switch=')
    expect(script).toContain('--check-config')
    expect(script).toContain('TABLE_SIZES_QUERY')
  })

  it('touches nothing else: no other table is written and no SQL of the rules is copied', () => {
    const writes = [...script.matchAll(/\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM|TRUNCATE)\s+([\w.]+)/gi)].map((match) => match[2])

    expect(writes.every((table) => table === 'sales_product_identity_state')).toBe(true)
    expect(script).not.toMatch(/FROMs+sales_facts/)
  })
})
