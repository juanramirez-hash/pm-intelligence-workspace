// IC-001A-HOTFIX1: migration 048 gives pm_intelligence only SELECT, INSERT and DELETE on inventory_value_*.
// FOR UPDATE needs the UPDATE privilege (production failed with 42501), so no query on those tables may need it.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

// @ts-expect-error plain JS module of the server
import { InventoryValueValidationError, appendInventoryValueChunk } from '../../server/services/inventoryValueChunkImportService.js'

const FILES = ['server/services/inventoryValueChunkImportService.js', 'server/routes/inventoryValue.js']
const sources = FILES.map((file) => readFileSync(resolve(process.cwd(), file), 'utf8'))

function sqlOnly(source: string) {
  return source.replace(/\/\/.*$/gm, '')
}

describe('inventory value SQL needs no UPDATE privilege on inventory_value_* tables', () => {
  it('has no UPDATE inventory_value_*, no DO UPDATE', () => {
    for (const source of sources.map(sqlOnly)) {
      expect(source).not.toMatch(/\bUPDATE\s+(public\.)?inventory_value_/i)
      expect(source).not.toMatch(/\bDO\s+UPDATE\b/i)
    }
  })

  it('FOR UPDATE appears only on data_imports (as the other importers do)', () => {
    const service = sqlOnly(sources[0])
    const matches = [...service.matchAll(/FOR\s+UPDATE/gi)]

    for (const match of matches) {
      const statement = service.slice(Math.max(0, (match.index ?? 0) - 300), match.index)
      const fromStart = statement.lastIndexOf('SELECT')

      expect(statement.slice(fromStart)).toMatch(/FROM data_imports/)
      expect(statement.slice(fromStart)).not.toMatch(/inventory_value_/)
    }

    expect(sqlOnly(sources[1])).not.toMatch(/FOR\s+UPDATE/i)
  })
})

function fakePool(chunkClaimRowCount: number, existingChecksum: string | null) {
  const queries: string[] = []
  const client = {
    async query(sql: string) {
      queries.push(sql)

      if (/FROM data_imports/.test(sql)) {
        return { rows: [{ id: 1, dataset_type: 'inventoryValue', status: 'processing', source_row_count: 1, snapshot_date: '2026-12-04' }], rowCount: 1 }
      }

      if (/ON CONFLICT/.test(sql)) {
        return { rows: [], rowCount: chunkClaimRowCount }
      }

      if (/SELECT checksum_sha256/.test(sql)) {
        return { rows: [{ checksum_sha256: existingChecksum }], rowCount: 1 }
      }

      return { rows: [], rowCount: 1 }
    },
    release() {},
  }

  return { pool: { connect: async () => client }, queries }
}

const row = {
  sourceRowNumber: 1, snapshotDate: '2026-12-04', itemKey: 'A', internalId: '1', name: 'A', brand: 'X', model: null,
  commercialClass: null, onHand: 1, totalValueMxn: 1, averageCostUsd: null, purchaseCurrency: null, lastPurchaseDate: null, lastSaleDate: null,
}

describe('appendInventoryValueChunk without FOR UPDATE', () => {
  it('first delivery: claims the chunk, inserts staging once, commits', async () => {
    const { pool, queries } = fakePool(1, null)
    const result = await appendInventoryValueChunk(pool, { importId: 1, chunkIndex: 0, rows: [row] })

    expect(result).toEqual({ duplicate: false, insertedRows: 1 })
    expect(queries.filter((sql) => /INSERT INTO inventory_value_staging/.test(sql))).toHaveLength(1)
    expect(queries.at(-1)).toBe('COMMIT')
  })

  it('same chunk and checksum again: OK, no staging insert', async () => {
    const { pool, queries } = fakePool(0, 'abc')
    const result = await appendInventoryValueChunk(pool, { importId: 1, chunkIndex: 0, rows: [row], checksumSha256: 'abc' })

    expect(result).toEqual({ duplicate: true, insertedRows: 0 })
    expect(queries.some((sql) => /INSERT INTO inventory_value_staging/.test(sql))).toBe(false)
  })

  it('same chunk with another checksum: clear error', async () => {
    const { pool } = fakePool(0, 'abc')

    await expect(
      appendInventoryValueChunk(pool, { importId: 1, chunkIndex: 0, rows: [row], checksumSha256: 'zzz' }),
    ).rejects.toThrow(InventoryValueValidationError)
  })
})
