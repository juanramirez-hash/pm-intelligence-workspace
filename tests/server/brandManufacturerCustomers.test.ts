// MB-003: migration 044 (brand_manufacturer_customers), its rollback, the
// startup schema check and that the shared "por recuperar" SQL excludes the
// manufacturer of the brand.

import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { REQUIRED_SCHEMA, buildMissingSchemaSql } from '../../server/db/schemaCheck.js'

import { LOST_CUSTOMERS_SQL } from '../../server/services/myDayService.js'

import {
  customerCountsQuery,
  customerRowsQuery,
  lostProductsQuery,
} from '../../server/services/brandsService.js'

const migration = readFileSync('server/migrations/044_brand_manufacturer_customers.sql', 'utf8')
const rollback = readFileSync('server/migrations/rollback/044_brand_manufacturer_customers.rollback.sql', 'utf8')
const flat = (sql: string) => sql.replace(/\s+/g, ' ').trim()

describe('MB-003 migration 044', () => {
  it('creates the table with the key (brand, customer), the grants and no seed data (it starts empty)', () => {
    expect(migration.startsWith('BEGIN;')).toBe(true)
    expect(migration.trimEnd().endsWith('COMMIT;')).toBe(true)
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS public.brand_manufacturer_customers')
    expect(migration).toContain('PRIMARY KEY (brand_key, customer_id)')
    expect(migration).toContain('GRANT SELECT, INSERT, UPDATE, DELETE')
    expect(migration).toContain('TO pm_intelligence')
    expect(migration).not.toMatch(/INSERT INTO/i)
  })

  it('does not touch business data (no data_cache_version bump, no other table)', () => {
    const code = migration.replace(/--.*$/gm, '')

    expect(code).not.toMatch(/data_cache_version/i)
    expect(code).not.toMatch(/\b(ALTER TABLE|DROP|DELETE FROM|UPDATE )\b/)
  })

  it('has a rollback that only drops its table and says how to apply it safely', () => {
    expect(rollback).toContain('DROP TABLE IF EXISTS public.brand_manufacturer_customers;')
    expect(rollback).toMatch(/pg_dump/)
    expect(rollback).toMatch(/antes/i)
    expect(rollback.replace(/--.*$/gm, '')).not.toMatch(/\bDROP (VIEW|MATERIALIZED|SCHEMA)\b/)
  })

  it('is a REQUIRED_SCHEMA requirement: the backend does not start without it', () => {
    expect(REQUIRED_SCHEMA).toContainEqual({ migration: '044', table: 'brand_manufacturer_customers' })
    expect(buildMissingSchemaSql()).toContain("'044', 'brand_manufacturer_customers'")
  })
})

describe('MB-003 the manufacturer is not a customer to recover anywhere', () => {
  it('the SQL shared by Mi día and Clientes (customers to recover) excludes it', () => {
    expect(flat(LOST_CUSTOMERS_SQL)).toContain(
      'AND NOT EXISTS ( SELECT 1 FROM brand_manufacturer_customers x WHERE x.brand_key = m.brand_key AND x.customer_id = m.customer_id)',
    )
  })

  it('the SQL of Productos (products to recover) does not count the sales to it', () => {
    const { sql } = lostProductsQuery('BELDEN', { baseFrom: '2026-09', baseTo: '2026-09', inactiveFrom: '2026-10', inactiveTo: '2026-11' }, 50, 0)

    expect(flat(sql)).toContain('FROM brand_manufacturer_customers x WHERE x.brand_key = $1 AND x.customer_id = f.customer_id')
  })

  it('the "bajan" filter of the Clientes tab skips it too (same as Inteligencia); the other filters keep it', () => {
    const comparison = { currentFrom: '2026-11-01', currentTo: '2026-11-26', previousFrom: '2026-10-01', previousTo: '2026-10-27' }
    const bajan = flat(customerRowsQuery('BELDEN', comparison, 'bajan', 50, 0).sql)
    const activos = flat(customerRowsQuery('BELDEN', comparison, 'activos', 50, 0).sql)

    expect(bajan).toContain('pc.customer_id IN ( SELECT x.customer_id FROM brand_manufacturer_customers x WHERE x.brand_key = $1) AS is_manufacturer')
    expect(bajan).toContain('WHERE revenue - previous_revenue < 0 AND NOT is_manufacturer ORDER BY')
    // The total of "bajan" does not count it either.
    expect(bajan).toContain('COUNT(*) FILTER (WHERE revenue - previous_revenue < 0 AND NOT is_manufacturer) OVER () AS falling_total')
    expect(flat(customerCountsQuery('BELDEN', comparison).sql)).toContain('COUNT(*) FILTER (WHERE revenue - previous_revenue < 0 AND NOT is_manufacturer) AS falling')
    expect(activos).toContain('WHERE current_rows > 0 ORDER BY')
    expect(activos).not.toContain('AND NOT is_manufacturer ORDER BY')
  })

  it('the legacy metrics endpoint agrees with them', () => {
    const source = readFileSync('server/routes/metrics.js', 'utf8')

    expect(source).toContain('brand_manufacturer_customers')
  })

  it('every "por recuperar" read goes through those two SQL texts (no other copy without the exclusion)', () => {
    for (const file of ['server/routes/brands.js', 'server/routes/myDay.js']) {
      const source = readFileSync(file, 'utf8')

      expect(source, file).not.toMatch(/FROM brand_customer_period_metrics m\s+WHERE m\.brand_key/)
    }
  })
})
