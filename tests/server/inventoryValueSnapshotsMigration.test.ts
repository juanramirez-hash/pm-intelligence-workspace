// IC-001A paso 2: migration 048 (inventory_value_snapshots, inventory_value_staging, inventory_value_import_chunks) and its rollback.
// Static checks of the SQL text: the migration is applied by hand in production, not here.

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { REQUIRED_SCHEMA } from '../../server/db/schemaCheck.js'

const migration = readFileSync('server/migrations/048_inventory_value_snapshots.sql', 'utf8')
const rollback = readFileSync('server/migrations/rollback/048_inventory_value_snapshots.rollback.sql', 'utf8')
const code = (sql: string) => sql.replace(/--.*$/gm, '')
const tableBody = (sql: string, table: string) => {
  const match = new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table} \\(([\\s\\S]*?)\\n\\);`).exec(code(sql))

  expect(match, table).not.toBeNull()

  return match?.[1] ?? ''
}

describe('IC-001A migration 048', () => {
  it('is one transaction and creates the three tables in public', () => {
    expect(migration.startsWith('BEGIN;')).toBe(true)
    expect(migration.trimEnd().endsWith('COMMIT;')).toBe(true)

    for (const table of ['inventory_value_snapshots', 'inventory_value_staging', 'inventory_value_import_chunks']) {
      expect(migration, table).toContain(`CREATE TABLE IF NOT EXISTS public.${table}`)
    }
  })

  it('the photo keeps the class, the on hand, the value in MXN, the cost, the dates and one row per load and article', () => {
    const body = tableBody(migration, 'inventory_value_snapshots')

    for (const column of [
      'import_id', 'snapshot_date', 'item_key', 'internal_id', 'name', 'brand', 'model', 'commercial_class', 'on_hand',
      'total_value_mxn', 'average_cost_usd', 'purchase_currency', 'last_purchase_date', 'last_sale_date',
    ]) {
      expect(body, column).toContain(column)
    }

    expect(body).toContain('snapshot_date DATE NOT NULL')
    expect(body).toContain('PRIMARY KEY (import_id, item_key)')
    expect(body).toContain('UNIQUE (import_id, internal_id)')
    // Missing data is NULL, never 0: no default on the quantities, values or dates.
    expect(body).not.toMatch(/(on_hand|total_value_mxn|average_cost_usd)[^,\n]*DEFAULT/)
    // The class is A-E or NULL ("Class" is the category and is not stored here).
    expect(body).toContain("commercial_class IS NULL OR commercial_class IN ('A', 'B', 'C', 'D', 'E')")
  })

  it('keeps EVERY photo: the loads are protected from deletion and the staging disappears with its load', () => {
    expect(tableBody(migration, 'inventory_value_snapshots')).toMatch(/REFERENCES public\.data_imports\(id\)\s+ON DELETE RESTRICT/)
    expect(tableBody(migration, 'inventory_value_staging')).toMatch(/REFERENCES public\.data_imports\(id\)\s+ON DELETE CASCADE/)
    expect(tableBody(migration, 'inventory_value_import_chunks')).toMatch(/REFERENCES public\.data_imports\(id\)\s+ON DELETE CASCADE/)
    // No retention rule: nothing in the migration prunes photos.
    expect(code(migration)).not.toMatch(/\b(DELETE FROM|TRUNCATE|DROP)\b/)
  })

  it('the staging mirrors the photo, with the date and the source row, and loads in chunks like the other importers', () => {
    const body = tableBody(migration, 'inventory_value_staging')

    for (const column of ['source_row_number', 'snapshot_date', 'item_key', 'internal_id', 'commercial_class', 'on_hand', 'total_value_mxn', 'average_cost_usd', 'last_purchase_date']) {
      expect(body, column).toContain(column)
    }

    expect(body).toContain('UNIQUE (import_id, source_row_number)')
    expect(tableBody(migration, 'inventory_value_import_chunks')).toContain('PRIMARY KEY (import_id, chunk_index)')
  })

  it('has the indexes for the photo of a date, the history of an article and the brand', () => {
    expect(migration).toContain('ON public.inventory_value_snapshots (snapshot_date, import_id)')
    expect(migration).toContain('ON public.inventory_value_snapshots (item_key, snapshot_date)')
    expect(migration).toContain('ON public.inventory_value_snapshots (import_id, brand)')
    expect(migration).toContain('ON public.inventory_value_staging (import_id)')
  })

  it('gives the application user SELECT, INSERT and DELETE (and the staging sequence), nothing else', () => {
    for (const table of ['inventory_value_snapshots', 'inventory_value_staging', 'inventory_value_import_chunks']) {
      expect(code(migration), table).toMatch(new RegExp(`GRANT SELECT, INSERT, DELETE\\s+ON TABLE public\\.${table}\\s+TO pm_intelligence;`))
    }

    expect(code(migration)).toMatch(/GRANT USAGE, SELECT\s+ON SEQUENCE public\.inventory_value_staging_id_seq\s+TO pm_intelligence;/)
    expect(code(migration)).not.toMatch(/GRANT[^;]*\b(UPDATE|ALL|TRUNCATE)\b/)
    expect(code(migration).match(/TO\s+(\w+)/g)?.every((target) => target === 'TO pm_intelligence')).toBe(true)
  })

  it('inserts no data, so it does not touch data_cache_version, and does not alter other tables', () => {
    expect(code(migration)).not.toMatch(/\b(INSERT INTO|UPDATE|ALTER TABLE)\b/)
    expect(code(migration)).not.toContain('data_cache_version')
    expect(migration).toMatch(/no sube data_cache_version/)
  })

  it('says how to apply it, that the date is captured by the user and that the value is MXN', () => {
    expect(migration).toMatch(/apply-migration/)
    expect(migration).toMatch(/pg_dump/)
    expect(migration).toMatch(/Fecha del corte/)
    expect(migration).toMatch(/total_value_mxn[^\n]*MXN/)
    expect(migration).toMatch(/NO esta en REQUIRED_SCHEMA todavia/)
  })
})

describe('IC-001A rollback of migration 048', () => {
  it('only drops its three tables inside one transaction and says to back up first', () => {
    expect(rollback.startsWith('BEGIN;')).toBe(true)
    expect(rollback.trimEnd().endsWith('COMMIT;')).toBe(true)

    for (const table of ['inventory_value_import_chunks', 'inventory_value_staging', 'inventory_value_snapshots']) {
      expect(rollback, table).toContain(`DROP TABLE IF EXISTS public.${table};`)
    }

    expect(code(rollback).match(/DROP\s+\w+/g)).toHaveLength(3)
    expect(code(rollback)).not.toMatch(/\bCASCADE\b/)
    expect(rollback).toMatch(/pg_dump/)
    expect(rollback).toMatch(/ANTES/)
    expect(rollback).toMatch(/REQUIRED_SCHEMA/)
  })

  it('drops the dependants before the photo (the order of the statements)', () => {
    const body = code(rollback)

    expect(body.indexOf('inventory_value_import_chunks')).toBeLessThan(body.indexOf('inventory_value_snapshots'))
    expect(body.indexOf('inventory_value_staging')).toBeLessThan(body.indexOf('inventory_value_snapshots'))
  })
})

describe('IC-001A REQUIRED_SCHEMA and migration 048', () => {
  // The importer (step 3) reads and writes these tables in the same deployment, so the backend must not start without the 048.
  it('requires the three tables and the columns the importer uses', () => {
    const entries = REQUIRED_SCHEMA.filter((entry: { migration: string }) => entry.migration === '048')
    const tables = entries.filter((entry: { column?: string }) => !entry.column).map((entry: { table: string }) => entry.table)

    expect(tables.sort()).toEqual(['inventory_value_import_chunks', 'inventory_value_snapshots', 'inventory_value_staging'])
    expect(entries.some((entry: { table: string; column?: string }) => entry.table === 'inventory_value_snapshots' && entry.column === 'total_value_mxn')).toBe(true)
  })
})
