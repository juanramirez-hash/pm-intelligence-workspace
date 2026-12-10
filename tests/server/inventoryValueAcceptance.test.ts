// IC-001A step 3 acceptance: the NetSuite report "TS - Valor del inventario PM Detalle" (875 file) with cut date 2026-12-04.
// The file is business data: it lives in tmp/ (never in Git), so the test is skipped where it is not present.
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import * as XLSX from 'xlsx'
import { describe, expect, it } from 'vitest'

import { buildInventoryValueBusinessModel } from '../../src/features/data-center/importers/inventory-value/inventoryValueBusinessModel'
import { normalizeInventoryValueRows } from '../../src/features/data-center/importers/inventory-value/inventoryValueNormalizer'
import { validateInventoryValueHeaders } from '../../src/features/data-center/importers/inventory-value/inventoryValueValidator'
import { inventoryValueImportPlugin } from '../../src/features/data-center/importers/inventory-value/inventoryValuePlugin'
import { parseSpreadsheetSheet } from '../../src/features/data-center/parsers/spreadsheetParser'
// @ts-expect-error plain JS module of the server
import { agingThresholdDate, summarizeInventoryValueRows } from '../../server/services/inventoryValueRules.js'

const FILE = resolve(process.cwd(), 'tmp', 'TSValordelinventarioPMDetalleResults875.xlsx')

describe('inventory value acceptance (875 file, cut 2026-12-04)', () => {
  it('threshold: Q4 start 2026-10-01 minus 150 days', () => {
    expect(agingThresholdDate('2026-12-04')).toBe('2026-05-04')
    expect(agingThresholdDate('2026-03-31')).toBe('2025-08-04')
  })

  it.skipIf(!existsSync(FILE))('sum of Total Value $92,661,768 and AGING $20,891,126', () => {
    const workbook = XLSX.read(readFileSync(FILE), { type: 'buffer', cellDates: true })
    const sheet = parseSpreadsheetSheet(workbook, workbook.SheetNames[0])
    const headers = inventoryValueImportPlugin.extractHeaders(sheet.rows)
    const validation = validateInventoryValueHeaders(headers)

    expect(validation.valid).toBe(true)
    expect(inventoryValueImportPlugin.detect(headers).valid).toBe(true)

    const normalized = normalizeInventoryValueRows(sheet.rows, validation)
    const model = buildInventoryValueBusinessModel(normalized.rows, normalized.ignoredRows)

    expect(model.summary.ignoredRows).toBe(48)
    expect(model.summary.duplicateRows).toBe(0)
    expect(model.summary.stockWithoutValueRows).toBe(4)
    expect(model.summary.negativeValueRows).toBe(2)

    const summary = summarizeInventoryValueRows(normalized.rows, '2026-12-04')

    expect(Math.round(summary.totalValueMxn)).toBe(92661768)
    expect(Math.round(model.summary.totalValueMxn)).toBe(92661768)
    expect(Math.round(summary.agingValueMxn)).toBe(20891126)
    expect(summary.agingRowCount).toBe(670)
  })
})
