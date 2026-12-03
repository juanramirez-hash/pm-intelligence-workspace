// PRJ-001A: migration 046 (project_snapshots), its rollback, the startup schema check, the history that is written
// when a projects load finishes (in the same transaction, only the changes) and the access to /api/data/projects.

import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const importService = vi.hoisted(() => ({
  cancelDataImport: vi.fn(),
  completeDataImport: vi.fn(),
  createDataImport: vi.fn(),
  failDataImport: vi.fn(),
}))

vi.mock('../../server/services/dataImportService.js', () => importService)

import { REQUIRED_SCHEMA, buildMissingSchemaSql } from '../../server/db/schemaCheck.js'
import { requireDataImportAccess } from '../../server/middleware/requireWriteAccess.js'
import { finalizeProjectChunkImport } from '../../server/services/projectChunkImportService.js'
import { INSERT_SNAPSHOTS_SQL, SNAPSHOT_FIELDS } from '../../server/services/projectSnapshots.js'

const migration = readFileSync('server/migrations/046_project_snapshots.sql', 'utf8')
const rollback = readFileSync('server/migrations/rollback/046_project_snapshots.rollback.sql', 'utf8')
const indexSource = readFileSync('server/index.js', 'utf8').replace(/\r\n/g, '\n')
const flat = (sql: string) => sql.replace(/\s+/g, ' ').trim()
const code = (sql: string) => sql.replace(/--.*$/gm, '')

describe('PRJ-001A migration 046', () => {
  it('creates project_snapshots with what is followed, one row per load and project, and the indexes', () => {
    expect(migration.startsWith('BEGIN;')).toBe(true)
    expect(migration.trimEnd().endsWith('COMMIT;')).toBe(true)
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS public.project_snapshots')

    for (const column of ['import_id', 'internal_id', 'project_id', 'status_code', 'estimated_billing_date', 'estimated_close_date', 'amount_to_close', 'invoiced_amount', 'currency', 'primary_brand', 'captured_at']) {
      expect(code(migration), column).toContain(column)
    }

    expect(migration).toContain('UNIQUE (import_id, internal_id)')
    expect(migration).toContain('REFERENCES public.data_imports(id)')
    expect(migration).toContain('ON public.project_snapshots (internal_id, captured_at, id)')
  })

  it('gives the application user only what it needs: read and insert (no update, no delete)', () => {
    expect(migration).toContain('GRANT SELECT, INSERT')
    expect(migration).toContain('TO pm_intelligence')
    expect(code(migration)).not.toMatch(/GRANT[^;]*\b(UPDATE|DELETE)\b/)
    expect(migration).toContain('GRANT USAGE, SELECT')
    expect(migration).toContain('project_snapshots_id_seq')
  })

  it('seeds the baseline from the projects of today, idempotently', () => {
    expect(code(migration)).toMatch(/INSERT INTO public\.project_snapshots[\s\S]*FROM public\.projects p/)
    expect(code(migration)).toContain('ON CONFLICT (import_id, internal_id) DO NOTHING')
    // The date of each baseline row is the one of the load its project row comes from.
    expect(code(migration)).toContain('COALESCE(i.completed_at, i.uploaded_at, NOW())')
    expect(code(migration)).toContain('p.import_id')
  })

  it('bumps data_cache_version at the end, inside its own transaction (it inserts data)', () => {
    const body = code(migration)

    expect(body).toMatch(/UPDATE public\.data_cache_version\s+SET version = version \+ 1,\s+updated_at = NOW\(\),\s+note = '046_project_snapshots'\s+WHERE id = 1;\s+COMMIT;/)
  })

  it('touches no other table and says how to apply it', () => {
    expect(code(migration)).not.toMatch(/\b(ALTER TABLE|DROP|DELETE FROM|TRUNCATE)\b/)
    expect(migration).toMatch(/apply-migration/)
    expect(migration).toMatch(/pg_dump/)
  })

  it('has a rollback that only drops its table and says to back up first', () => {
    expect(rollback).toContain('DROP TABLE IF EXISTS public.project_snapshots;')
    expect(rollback).toMatch(/pg_dump/)
    expect(rollback).toMatch(/ANTES/)
    expect(rollback.startsWith('BEGIN;')).toBe(true)
    expect(rollback.trimEnd().endsWith('COMMIT;')).toBe(true)
    expect(code(rollback)).not.toMatch(/\bDROP (VIEW|MATERIALIZED|SCHEMA|TABLE IF EXISTS public\.projects\b)/)
  })

  it('is a REQUIRED_SCHEMA requirement: the backend does not start without it', () => {
    expect(REQUIRED_SCHEMA).toContainEqual({ migration: '046', table: 'project_snapshots' })
    expect(REQUIRED_SCHEMA).toContainEqual({ migration: '046', table: 'project_snapshots', column: 'estimated_billing_date' })
    expect(buildMissingSchemaSql()).toContain('project_snapshots')
  })
})

describe('PRJ-001A what the history follows and when a row is written', () => {
  it('follows the stage, the dates, the amounts, the currency and the primary brand', () => {
    expect(SNAPSHOT_FIELDS).toEqual(['status_code', 'estimated_billing_date', 'estimated_close_date', 'amount_to_close', 'invoiced_amount', 'currency', 'primary_brand'])
  })

  it('writes a row only for a new project or one whose tracked field differs from its latest row (only the changes)', () => {
    const sql = flat(INSERT_SNAPSHOTS_SQL)

    expect(sql).toContain('FROM project_import_staging s')
    expect(sql).toContain('LEFT JOIN LATERAL')
    expect(sql).toContain('ORDER BY x.captured_at DESC, x.id DESC LIMIT 1')
    expect(sql).toContain('prev.id IS NULL')
    expect(sql).toContain('IS DISTINCT FROM ROW(')
    expect(sql).toContain('ON CONFLICT (import_id, internal_id) DO NOTHING')

    for (const field of SNAPSHOT_FIELDS) {
      expect(sql, field).toContain(`s.${field}`)
      expect(sql, field).toContain(`prev.${field}`)
    }
  })

  it('does not follow the fields that change on every load without meaning (days elapsed, observations, probability)', () => {
    for (const noise of ['elapsed_days', 'observations', 'closing_probability', 'name']) {
      expect(SNAPSHOT_FIELDS).not.toContain(noise)
    }
  })
})

// -- The load that finishes ---------------------------------------------------------------------------

function fakeClient({ staged = 2, snapshots = 2 } = {}) {
  const queries: string[] = []
  const client = {
    queries,
    release: vi.fn(),
    async query(sql: string) {
      queries.push(sql)

      if (/FROM data_imports/.test(sql)) {
        return { rows: [{ id: 20, dataset_type: 'projects', status: 'processing', source_row_count: staged }] }
      }

      if (/COUNT\(\*\)::integer AS row_count/.test(sql)) {
        return { rows: [{ row_count: staged }] }
      }

      if (/INSERT INTO project_snapshots/.test(sql)) {
        return { rows: [], rowCount: snapshots }
      }

      if (/INSERT INTO projects/.test(sql)) {
        return { rows: [], rowCount: staged }
      }

      return { rows: [], rowCount: 0 }
    },
  }

  return client
}

const finish = (client: ReturnType<typeof fakeClient>) => finalizeProjectChunkImport({ connect: async () => client } as never, { importId: 20 })

beforeEach(() => {
  vi.clearAllMocks()
  importService.completeDataImport.mockResolvedValue({ id: 20, status: 'completed' })
})

describe('PRJ-001A the history is written when a projects load finishes, in the same transaction', () => {
  it('after replacing the projects and before closing the load: all of it between BEGIN and COMMIT, on one connection', async () => {
    const client = fakeClient()
    const result = await finish(client)
    const at = (pattern: RegExp) => client.queries.findIndex((sql) => pattern.test(sql))

    expect(client.queries[0]).toBe('BEGIN')
    expect(client.queries.at(-1)).toBe('COMMIT')
    expect(at(/INSERT INTO projects/)).toBeGreaterThan(-1)
    expect(at(/INSERT INTO project_snapshots/)).toBeGreaterThan(at(/INSERT INTO projects/))
    expect(at(/INSERT INTO project_snapshots/)).toBeLessThan(at(/DELETE\s+FROM project_import_staging/))
    expect(at(/INSERT INTO project_snapshots/)).toBeLessThan(client.queries.length - 1)
    expect(result).toMatchObject({ insertedRows: 2, snapshotRows: 2 })
    expect(importService.completeDataImport).toHaveBeenCalledTimes(1)
  })

  it('the staging is read BEFORE it is deleted: the history is taken from it', async () => {
    const client = fakeClient()

    await finish(client)

    const snapshot = client.queries.findIndex((sql) => /INSERT INTO project_snapshots/.test(sql))
    const cleanup = client.queries.findIndex((sql) => /DELETE\s+FROM project_import_staging/.test(sql))

    expect(snapshot).toBeLessThan(cleanup)
  })

  it('a failure while writing the history undoes the whole load (nothing is half done)', async () => {
    const client = fakeClient()
    const original = client.query.bind(client)

    client.query = async (sql: string) => {
      if (/INSERT INTO project_snapshots/.test(sql)) {
        throw new Error('snapshot failed')
      }

      return original(sql)
    }

    await expect(finish(client)).rejects.toThrow('snapshot failed')
    expect(client.queries).toContain('ROLLBACK')
    expect(client.queries).not.toContain('COMMIT')
    expect(importService.failDataImport).toHaveBeenCalled()
  })

  it('an empty file writes no history', async () => {
    const client = fakeClient({ staged: 0 })
    const result = await finish(client)

    expect(client.queries.some((sql) => /INSERT INTO project_snapshots/.test(sql))).toBe(false)
    expect(result).toMatchObject({ insertedRows: 0, snapshotRows: 0 })
  })
})

describe('PRJ-001A /api/data/projects and /api/data/project-billings: the Data Center only', () => {
  const mount = (path: string) => {
    const start = indexSource.indexOf(`'${path}',`)

    return indexSource.slice(start, indexSource.indexOf(')', indexSource.indexOf('create', start)) + 1)
  }

  it('both are mounted behind a session AND the import access (team-wide scope with write access), like /api/data/summary', () => {
    for (const path of ['/api/data/projects', '/api/data/project-billings', '/api/data/summary']) {
      const block = mount(path).replace(/\s+/g, ' ')

      expect(block, path).toMatch(/requireAuth, authenticatedUser, requireDataImportAccess, create/)
    }
  })

  it('the module reads GET /api/projects (scoped by brand), which does NOT need the Data Center', () => {
    const registered = readFileSync('server/registerBusinessRoutes.js', 'utf8')

    expect(registered).toContain("'/api/projects'")
    expect(registered.slice(registered.indexOf("'/api/projects'"), registered.indexOf("'/api/projects'") + 200)).not.toContain('requireDataImportAccess')
  })

  const call = (user: unknown) => {
    const res = { status: vi.fn(), json: vi.fn() }

    res.status.mockReturnValue(res)
    res.json.mockReturnValue(res)

    const next = vi.fn()

    requireDataImportAccess({ authUser: user } as never, res as never, next)

    return { res, next }
  }

  it('a PM with assigned brands, a team-wide user without write access and a visitor are refused; a team-wide writer passes', () => {
    expect(call({ scope: 'assigned', writeAccess: true }).res.status).toHaveBeenCalledWith(403)
    expect(call({ scope: 'all', writeAccess: false }).res.status).toHaveBeenCalledWith(403)
    expect(call(undefined).res.status).toHaveBeenCalledWith(401)
    expect(call({ scope: 'all', writeAccess: true }).next).toHaveBeenCalled()
  })

  it('no screen downloads the project datasets (they are only for the Data Center)', () => {
    const registry = readFileSync('src/features/data-center/datasets/routeDatasets.ts', 'utf8')
    const gated = registry.slice(registry.indexOf('export const ROUTE_DATASETS'), registry.indexOf('/** Routes that never use the datasets'))

    expect(gated).not.toMatch(/'projects'|'project-billings'/)
  })
})
