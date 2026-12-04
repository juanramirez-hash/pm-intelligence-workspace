// PR-001C: the comparison of the quality of the browser (the frozen oracle) against the report of the server, with sample rows and no database:
// the oracle adds up as the old accumulator did, the comparison finds every kind of difference and the report says it.

import { describe, expect, it } from 'vitest'

import type { NormalizedProductMasterRow } from '../../src/features/data-center/importers/products/productMasterTypes'
import type { NormalizedSalesRow } from '../../src/features/data-center/importers/sales/salesTypes'
import {
  QUALITY_KINDS,
  browserQuality,
  compareQuality,
  formatQualitySimulationReport,
  type QualitySimulationReport,
  type ServerQualityReport,
} from '../../src/features/product-identity-quality/simulation/qualityParitySimulation'
import { buildQualityReport, qualityGroupOf } from '../../server/services/productQualityRules.js'

const product = (overrides: Partial<NormalizedProductMasterRow> = {}): NormalizedProductMasterRow => ({
  erpInternalId: '1', code: 'A1', name: 'CI-IPC-A', brand: 'UNV', model: 'IPC-A', ...overrides,
} as NormalizedProductMasterRow)

const sale = (overrides: Partial<NormalizedSalesRow> = {}): NormalizedSalesRow => ({
  date: '2026-06-20', brand: 'UNV', revenue: 100, grossProfit: 25, customerId: 'C1', customerName: 'Cliente', productName: null, productCode: null,
  model: 'IPC-A', quantity: 1, documentNumber: 'F1', location: 'CDMX', salesRep: 'Ana', currency: 'MXN', ...overrides,
} as NormalizedSalesRow)

const MASTER = [product(), product({ erpInternalId: '2', code: 'D1', name: 'DUP', model: 'D' }), product({ erpInternalId: '3', code: 'D2', name: 'DUP', model: 'D' })]
const ROWS = [
  sale({ productName: 'CI-IPC-A', documentNumber: 'F1' }),
  sale({ productName: 'ci-ipc-a', documentNumber: 'F2', revenue: -40 }),
  // Same Name but another brand than the master: a warning (matched).
  sale({ productName: 'CI-IPC-A', brand: 'ZKTECO', documentNumber: 'F3', revenue: 60 }),
  sale({ productName: 'Viejo', model: 'OLD-M', documentNumber: 'F4', revenue: 30 }),
  sale({ productName: 'DUP', documentNumber: 'F5', revenue: 200 }),
  sale({ productName: 'DUP', documentNumber: 'F5', revenue: 50, quantity: 2 }),
  sale({ productName: null, productCode: 'ZZ', model: null, brand: null as unknown as string, documentNumber: 'F6', revenue: 20 }),
  sale({ productName: null, productCode: null, model: null, brand: null as unknown as string, documentNumber: null as unknown as string, revenue: 10 }),
]

describe('PR-001C the oracle of the browser', () => {
  const quality = browserQuality(ROWS, MASTER)

  it('adds up the rows and the ABSOLUTE value (a return does not reduce the exposure)', () => {
    expect(quality.totals.rows).toBe(8)
    expect(quality.totals.value).toBe(100 + 40 + 60 + 30 + 200 + 50 + 20 + 10)
    expect(quality.totals.matchedRows).toBe(4)
    expect(quality.totals.nameRows).toBe(4)
    expect(quality.totals.historicalRows).toBe(1)
    expect(quality.totals.warningRows).toBe(1)
    expect(quality.totals.ambiguousRows).toBe(2)
    expect(quality.totals.unmatchedRows).toBe(2)
    expect(quality.totals.missingIdentityRows).toBe(1)
    expect(quality.catalogProducts).toBe(3)
  })

  it('the issues are the ambiguous, the unmatched and the warnings, with the distinct documents', () => {
    const ambiguous = [...quality.issues.entries()].find(([id]) => id.startsWith('ambiguous_name::DUP'))!

    expect(ambiguous[1]).toMatchObject({ rows: 2, documents: 1, quantity: 3 })
    expect(quality.issues.size).toBe(4)
    expect(quality.attributeWarningGroups).toBe(1)
  })
})

describe('PR-001C the comparison with the server', () => {
  const browser = browserQuality(ROWS, MASTER)
  /** The server report as the SQL would give it for the same rows (groups already normalized). */
  const server = (): ServerQualityReport => {
    const groups = [
      qualityGroupOf({ status: 'matched', reason: 'matched_by_name', nameKey: 'CI-IPC-A', codeKey: null, brandKey: 'UNV', modelKey: 'IPC-A', rows: 2, value: 140, netRevenue: 60, grossProfit: 50, quantity: 2, documents: 2, candidateNames: ['CI-IPC-A'], candidateCodes: ['A1'], masterBrandKey: 'UNV', masterModelKey: 'IPC-A' }),
      qualityGroupOf({ status: 'matched', reason: 'matched_by_name', nameKey: 'CI-IPC-A', codeKey: null, brandKey: 'ZKTECO', modelKey: 'IPC-A', rows: 1, value: 60, netRevenue: 60, grossProfit: 25, quantity: 1, documents: 1, candidateNames: ['CI-IPC-A'], candidateCodes: ['A1'], masterBrandKey: 'UNV', masterModelKey: 'IPC-A' }),
      qualityGroupOf({ status: 'matched', reason: 'historical_unlisted', nameKey: 'VIEJO', codeKey: null, brandKey: 'UNV', modelKey: 'OLD-M', rows: 1, value: 30, netRevenue: 30, grossProfit: 25, quantity: 1, documents: 1, candidateNames: [], candidateCodes: [], masterBrandKey: null, masterModelKey: null }),
      qualityGroupOf({ status: 'ambiguous', reason: 'ambiguous_name', nameKey: 'DUP', codeKey: null, brandKey: 'UNV', modelKey: 'IPC-A', rows: 2, value: 250, netRevenue: 250, grossProfit: 50, quantity: 3, documents: 1, candidateNames: ['DUP', 'DUP'], candidateCodes: ['D1', 'D2'], masterBrandKey: null, masterModelKey: null }),
      qualityGroupOf({ status: 'unmatched', reason: 'product_not_found', nameKey: null, codeKey: 'ZZ', brandKey: null, modelKey: null, rows: 1, value: 20, netRevenue: 20, grossProfit: 25, quantity: 1, documents: 1, candidateNames: [], candidateCodes: [], masterBrandKey: null, masterModelKey: null }),
      qualityGroupOf({ status: 'unmatched', reason: 'missing_product_identity', nameKey: null, codeKey: null, brandKey: null, modelKey: null, rows: 1, value: 10, netRevenue: 10, grossProfit: 25, quantity: 1, documents: 0, candidateNames: [], candidateCodes: [], masterBrandKey: null, masterModelKey: null }),
    ]

    return buildQualityReport(groups, { catalogProducts: 3 }) as unknown as ServerQualityReport
  }

  it('the same data on both sides: zero differences in every kind', () => {
    const kinds = compareQuality(browser, server())

    for (const kind of QUALITY_KINDS) {
      expect(kinds[kind].different, `${kind}: ${kinds[kind].samples.join(' / ')}`).toBe(0)
      expect(kinds[kind].compared).toBeGreaterThan(0)
    }
  })

  it('tells each kind of difference: the gate, the totals, the catalog, the causes and every issue', () => {
    const changed = server()

    changed.status = 'passed'
    changed.totals.matchedRows -= 1
    changed.kpis.catalogProducts = 99
    changed.reasons = changed.reasons.map((item) => (item.reason === 'historical_unlisted' ? { ...item, rows: 9 } : item))
    changed.issues = changed.issues.slice(1).map((issue, index) => (index === 0 ? { ...issue, documents: issue.documents + 1 } : issue))

    const kinds = compareQuality(browser, changed)

    for (const kind of ['gate', 'totals', 'catalog', 'reasons', 'issue-count', 'issues'] as const) {
      expect(kinds[kind].different, kind).toBeGreaterThan(0)
    }
  })

  it('the report says OK / ERR per kind, the examples and the verdict', () => {
    const base = {
      scope: 'todas las ventas', rows: 8, catalogProducts: 3,
      server: { status: 'failed', rowCoverage: 0.5, valueCoverage: 0.4, issues: 4 },
      browser: { status: 'failed', rowCoverage: 0.5, valueCoverage: 0.4, issues: 4 },
      seconds: { loading: 1, browserModel: 2, server: 3, comparing: 0.1 },
      serverMs: 3456,
    }
    const clean = compareQuality(browser, server())
    const okReport: QualitySimulationReport = { ...base, kinds: clean, failingKinds: [] }
    const bad = server()

    bad.status = 'passed'

    const badKinds = compareQuality(browser, bad)
    const badReport: QualitySimulationReport = { ...base, kinds: badKinds, failingKinds: ['gate'] }

    expect(formatQualitySimulationReport(okReport)).toContain('Reporte del servidor sin caché: 3,456 ms')
    expect(formatQualitySimulationReport(okReport)).toContain('SIN DIFERENCIAS')
    expect(formatQualitySimulationReport(okReport)).toContain('OK  Estado del gate')
    expect(formatQualitySimulationReport(badReport)).toContain('ERR Estado del gate')
    expect(formatQualitySimulationReport(badReport)).toContain('navegador failed · servidor passed')
    expect(formatQualitySimulationReport(badReport)).toContain('DIFERENCIAS A REVISAR')
  })
})
