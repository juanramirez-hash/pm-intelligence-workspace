// IC-001B paso A: migration 049 (inventory_aging_targets), its rollback, REQUIRED_SCHEMA and the admin routes.

import { readFileSync } from 'node:fs'

import { describe, expect, it, vi } from 'vitest'

import { REQUIRED_SCHEMA } from '../../server/db/schemaCheck.js'
import { createSettingsAgingTargetsRouter } from '../../server/routes/settingsAgingTargets.js'
import {
  nextQuarter,
  quarterOf,
  validateBrandKey,
  validateQuarter,
  validateTargetAmount,
} from '../../server/services/agingTargetsService.js'

const migration = readFileSync('server/migrations/049_inventory_aging_targets.sql', 'utf8')
const rollback = readFileSync('server/migrations/rollback/049_inventory_aging_targets.rollback.sql', 'utf8')
const code = (sql: string) => sql.replace(/--.*$/gm, '')

describe('IC-001B migration 049', () => {
  it('is one transaction, creates the table in public and the key is (quarter, brand_key)', () => {
    expect(migration.startsWith('BEGIN;')).toBe(true)
    expect(migration.trimEnd().endsWith('COMMIT;')).toBe(true)
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS public.inventory_aging_targets')
    expect(migration).toContain('PRIMARY KEY (quarter, brand_key)')
    expect(migration).toContain("quarter ~ '^[0-9]{4}-Q[1-4]$'")
    expect(migration).toContain('target_mxn >= 0')
  })

  it('grants UPDATE as well (the screen upserts with ON CONFLICT DO UPDATE)', () => {
    expect(code(migration)).toMatch(/GRANT SELECT, INSERT, UPDATE, DELETE\s+ON TABLE public\.inventory_aging_targets\s+TO pm_intelligence/)
  })

  it('seeds the 9 targets of 2026-Q4 with brand_key(), two distinct MERIVA brands, without overwriting', () => {
    const sql = code(migration)
    const seeded: Array<[string, number]> = [
      ['ZKTECO', 1061347], ['MERIVA TECHNOLOGY', 684255], ['UNV (UNIVIEW)', 794175], ['BELDEN', 357891], ['ENSON', 2127640],
      ['STREAMAX - MERIVA', 1684482], ['AJAX', 636152], ['PAAMON', 501956], ['UNIARCH BY UNV', 414898],
    ]

    for (const [label, amount] of seeded) {
      expect(sql, label).toContain(`('${label}', ${amount}::NUMERIC)`)
    }

    expect(sql).toContain("SELECT '2026-Q4', brand_key(seed.brand_label)")
    expect(sql).toContain('ON CONFLICT (quarter, brand_key) DO NOTHING')
  })

  it('bumps data_cache_version before COMMIT', () => {
    expect(migration).toMatch(/SET version = version \+ 1, updated_at = NOW\(\), note = '049_inventory_aging_targets'[\s\S]*COMMIT;/)
  })

  it('the rollback drops the table in one transaction', () => {
    expect(rollback.startsWith('BEGIN;')).toBe(true)
    expect(rollback.trimEnd().endsWith('COMMIT;')).toBe(true)
    expect(code(rollback)).toContain('DROP TABLE IF EXISTS public.inventory_aging_targets;')
  })

  it('REQUIRED_SCHEMA asks for the table and its columns', () => {
    const entries = REQUIRED_SCHEMA.filter((entry: { migration: string }) => entry.migration === '049')

    expect(entries.map((entry: { column?: string }) => entry.column ?? null)).toEqual([null, 'quarter', 'brand_key', 'target_mxn'])
    expect(entries.every((entry: { table: string }) => entry.table === 'inventory_aging_targets')).toBe(true)
  })

  it('the settings routes are mounted behind requireAdmin', () => {
    const index = readFileSync('server/index.js', 'utf8').replace(/\r/g, '')
    const mount = index.slice(index.indexOf("'/api/settings/aging-targets'"))

    expect(mount.slice(0, 200)).toMatch(/requireAuth,\s+authenticatedUser,\s+requireAdmin,\s+createSettingsAgingTargetsRouter\(pool\)/)
  })
})

describe('IC-001B aging targets validation', () => {
  it('quarter YYYY-Qn only', () => {
    expect(validateQuarter('2026-Q4')).toBe('2026-Q4')

    for (const bad of ['2026-Q5', '2026-q4', '26-Q4', '2026Q4', '1999-Q1', undefined, 4]) {
      expect(() => validateQuarter(bad), String(bad)).toThrow()
    }
  })

  it('quarters of a date and the next one', () => {
    expect(quarterOf(new Date('2026-12-10T12:00:00Z'))).toBe('2026-Q4')
    expect(quarterOf(new Date('2027-01-01T00:00:00Z'))).toBe('2027-Q1')
    expect(nextQuarter('2026-Q4')).toBe('2027-Q1')
    expect(nextQuarter('2026-Q2')).toBe('2026-Q3')
  })

  it('the brand key is the system one; the amount is a number >= 0 (0 is valid)', () => {
    expect(validateBrandKey('STREAMAX%20-%20MERIVA')).toBe('STREAMAXMERIVA')
    expect(validateBrandKey('MERIVA TECHNOLOGY')).toBe('MERIVATECHNOLOGY')
    expect(() => validateBrandKey('---')).toThrow()
    expect(validateTargetAmount(0)).toBe(0)
    expect(validateTargetAmount(1061347.456)).toBe(1061347.46)

    for (const bad of [-1, NaN, Infinity, '100', null, undefined]) {
      expect(() => validateTargetAmount(bad), String(bad)).toThrow()
    }
  })
})

interface Res { status: ReturnType<typeof vi.fn>, json: ReturnType<typeof vi.fn>, set: ReturnType<typeof vi.fn> }

function response(): Res {
  const res = { status: vi.fn(), json: vi.fn(), set: vi.fn() }

  res.status.mockReturnValue(res)
  res.json.mockReturnValue(res)

  return res
}

async function call(router: unknown, method: string, path: string, input: Record<string, unknown> = {}) {
  const stack = (router as { stack: Array<{ route?: { path: string, methods: Record<string, boolean>, stack: Array<{ handle: (req: unknown, res: Res) => unknown }> } }> }).stack
  const route = stack.find((layer) => layer.route?.path === path && layer.route.methods[method])?.route

  if (!route) {
    throw new Error(`${method} ${path}`)
  }

  const res = response()

  await route.stack[0]!.handle({ query: {}, params: {}, ...input }, res)

  return res
}

const NOW = () => new Date('2026-12-10T12:00:00Z')

function fakePool(rows: { upsert?: unknown[], remove?: unknown[] } = {}) {
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    if (sql.includes('INSERT INTO inventory_aging_targets')) {
      return { rows: rows.upsert ?? [{ quarter: '2026-Q4', brand_key: 'AJAX', brand_label: 'AJAX', target_mxn: '636152.00', inserted: false }] }
    }

    if (sql.includes('DELETE FROM inventory_aging_targets')) {
      return { rows: rows.remove ?? [{ brand_key: 'AJAX' }] }
    }

    if (sql.includes('SELECT brand_label FROM inventory_aging_targets')) {
      return { rows: params[0] === 'AJAX' ? [{ brand_label: 'AJAX' }] : [] }
    }

    if (sql.includes('SELECT DISTINCT quarter')) {
      return { rows: [{ quarter: '2026-Q4' }] }
    }

    if (sql.includes('FROM inventory_aging_targets')) {
      return { rows: [{ quarter: '2026-Q4', brand_key: 'AJAX', brand_label: 'AJAX', target_mxn: '636152.00', updated_at: null }, { quarter: '2026-Q4', brand_key: 'UNVUNIVIEW', brand_label: 'UNV (UNIVIEW)', target_mxn: '794175.00', updated_at: null }] }
    }

    if (sql.includes('FROM brand_period_metrics')) {
      return { rows: [{ brand_key: 'AJAX', brand_label: 'AJAX' }] }
    }

    if (sql.includes('FROM inventory_value_snapshots')) {
      return { rows: [{ brand_key: 'AJAX', brand_label: 'AJAX' }, { brand_key: 'UNV', brand_label: 'UNV' }] }
    }

    throw new Error(`unexpected SQL: ${sql}`)
  })

  return { query }
}

describe('IC-001B settings aging targets routes', () => {
  it('GET returns the quarter (current by default), the quarters offered and whether each target matches the photo', async () => {
    const router = createSettingsAgingTargetsRouter(fakePool(), NOW)
    const res = await call(router, 'get', '/')
    const body = res.json.mock.calls[0]![0]

    expect(body.quarter).toBe('2026-Q4')
    expect(body.quarters).toEqual(['2026-Q4', '2027-Q1'])
    expect(body.targets.map((target: { brandKey: string, inPhoto: boolean, targetMxn: number }) => [target.brandKey, target.inPhoto, target.targetMxn])).toEqual([
      ['AJAX', true, 636152],
      ['UNVUNIVIEW', false, 794175],
    ])
  })

  it('GET with a bad quarter is a 400', async () => {
    const res = await call(createSettingsAgingTargetsRouter(fakePool(), NOW), 'get', '/', { query: { quarter: 'hoy' } })

    expect(res.status).toHaveBeenCalledWith(400)
  })

  it('PUT upserts with the user and answers 200 (change) or 201 (new)', async () => {
    const pool = fakePool()
    const res = await call(createSettingsAgingTargetsRouter(pool, NOW), 'put', '/:quarter/:brandKey', {
      params: { quarter: '2026-Q4', brandKey: 'AJAX' }, body: { targetMxn: 700000 }, authUser: { id: 7 },
    })

    expect(res.status).toHaveBeenCalledWith(200)

    const upsert = pool.query.mock.calls.find(([sql]) => String(sql).includes('INSERT INTO inventory_aging_targets'))!

    expect(upsert[1]).toEqual(['2026-Q4', 'AJAX', 'AJAX', 700000, 7])

    const created = await call(createSettingsAgingTargetsRouter(fakePool({ upsert: [{ quarter: '2027-Q1', brand_key: 'AJAX', brand_label: 'AJAX', target_mxn: '1.00', inserted: true }] }), NOW), 'put', '/:quarter/:brandKey', {
      params: { quarter: '2027-Q1', brandKey: 'AJAX' }, body: { targetMxn: 1 },
    })

    expect(created.status).toHaveBeenCalledWith(201)
  })

  it('PUT rejects a bad quarter, a bad amount and an unknown brand without writing', async () => {
    const pool = fakePool()
    const router = createSettingsAgingTargetsRouter(pool, NOW)

    for (const input of [
      { params: { quarter: '2026-Q9', brandKey: 'AJAX' }, body: { targetMxn: 1 } },
      { params: { quarter: '2026-Q4', brandKey: 'AJAX' }, body: { targetMxn: -5 } },
      { params: { quarter: '2026-Q4', brandKey: 'AJAX' }, body: {} },
    ]) {
      expect((await call(router, 'put', '/:quarter/:brandKey', input)).status).toHaveBeenCalledWith(400)
    }

    const unknown = await call(router, 'put', '/:quarter/:brandKey', { params: { quarter: '2026-Q4', brandKey: 'NOEXISTE' }, body: { targetMxn: 1 } })

    expect(unknown.status).toHaveBeenCalledWith(400)
    expect(pool.query.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO inventory_aging_targets'))).toBe(false)
  })

  it('DELETE removes the target or answers 404', async () => {
    const ok = await call(createSettingsAgingTargetsRouter(fakePool(), NOW), 'delete', '/:quarter/:brandKey', { params: { quarter: '2026-Q4', brandKey: 'AJAX' } })

    expect(ok.json.mock.calls[0]![0]).toEqual({ ok: true, removed: 'AJAX' })

    const missing = await call(createSettingsAgingTargetsRouter(fakePool({ remove: [] }), NOW), 'delete', '/:quarter/:brandKey', { params: { quarter: '2026-Q4', brandKey: 'AJAX' } })

    expect(missing.status).toHaveBeenCalledWith(404)
  })
})
