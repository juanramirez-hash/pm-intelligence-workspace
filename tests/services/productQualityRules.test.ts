// PR-001C: the pure rules of "Calidad de producto": the gate (named constants, shown by the screen), the warnings of attributes, the groups and
// their identity, the report (coverage, cards that are NOT exclusive, causes, exceptions), the page and the file of the Excel (SEC-003D).

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  ATTRIBUTE_WARNING_LABELS,
  COVERAGE_CARDS,
  GATE_STATUS_LABELS,
  PRODUCT_QUALITY_NOTES,
  PRODUCT_QUALITY_RULES,
  QUALITY_REASONS,
  assembleExceptionPage,
  attributeWarningsOf,
  buildQualityReport,
  gateStatusOf,
  issueIdOf,
  qualityExportColumns,
  qualityExportRow,
  qualityGroupOf,
  reasonLabel,
} from '../../server/services/productQualityRules.js'

const SOURCE = readFileSync(join(process.cwd(), 'server', 'services', 'productQualityRules.js'), 'utf8')

const group = (overrides: Record<string, unknown> = {}) => qualityGroupOf({
  status: 'matched',
  reason: 'matched_by_name',
  nameKey: 'IPC-A1',
  codeKey: null,
  brandKey: 'UNV (UNIVIEW)',
  modelKey: 'IPC2122',
  rows: 10,
  value: 1000,
  netRevenue: 900,
  grossProfit: 300,
  quantity: 20,
  documents: 4,
  candidateNames: ['IPC-A1'],
  candidateCodes: ['A1'],
  masterBrandKey: 'UNV (UNIVIEW)',
  masterModelKey: 'IPC2122',
  ...overrides,
} as Parameters<typeof qualityGroupOf>[0])

describe('PR-001C the gate: named constants, shown by the screen', () => {
  it('Aprobado >= 90 % of the rows and >= 95 % of the value; Condicionado >= 75 % and >= 85 %', () => {
    expect(PRODUCT_QUALITY_RULES.gate.approved).toEqual({ minimumRowCoverage: 0.9, minimumValueCoverage: 0.95 })
    expect(PRODUCT_QUALITY_RULES.gate.conditioned).toEqual({ minimumRowCoverage: 0.75, minimumValueCoverage: 0.85 })
    expect(GATE_STATUS_LABELS).toMatchObject({ passed: 'Aprobado', warning: 'Condicionado', failed: 'Bloqueado' })
  })

  it('the boundaries belong to the better status; both coverages must reach it', () => {
    const status = (rowCoverage: number, valueCoverage: number, totalRows = 100) => gateStatusOf({ totalRows, rowCoverage, valueCoverage })

    expect(status(0.9, 0.95)).toBe('passed')
    expect(status(0.8999, 0.95)).toBe('warning')
    expect(status(0.9, 0.9499)).toBe('warning')
    expect(status(0.75, 0.85)).toBe('warning')
    expect(status(0.7499, 0.85)).toBe('failed')
    expect(status(0.75, 0.8499)).toBe('failed')
    // Many rows reconciled but little of the value is not enough.
    expect(status(0.99, 0.5)).toBe('failed')
    expect(status(0, 0, 0)).toBe('not_available')
  })

  it('the inert threshold (classifiedExceptionRate, always 1) is gone from the rules', () => {
    expect(SOURCE).not.toMatch(/classifiedExceptionRate|ClassifiedException/)
    expect(Object.keys(PRODUCT_QUALITY_RULES.gate.approved)).toEqual(['minimumRowCoverage', 'minimumValueCoverage'])
  })

  it('the notes the screen shows say the same numbers as the constants (no number of the gate is written twice by hand)', () => {
    expect(PRODUCT_QUALITY_NOTES.gate).toContain('90 %')
    expect(PRODUCT_QUALITY_NOTES.gate).toContain('95 %')
    expect(PRODUCT_QUALITY_NOTES.gate).toContain('75 %')
    expect(PRODUCT_QUALITY_NOTES.gate).toContain('85 %')
  })
})

describe('PR-001C causes, warnings and groups', () => {
  it('the causes are the ones of the cascade, each with its status', () => {
    expect(QUALITY_REASONS.map((item) => item.reason)).toEqual([
      'matched_by_name', 'matched_by_name_with_attribute_warning', 'historical_unlisted', 'matched_by_erp_code', 'matched_by_brand_model',
      'ambiguous_name', 'ambiguous_erp_code', 'ambiguous_brand_model', 'product_not_found', 'missing_product_identity',
    ])
    expect(reasonLabel('ambiguous_name')).toBe('Name duplicado o ambiguo')
    // Nothing of the old page is unreachable: every cause has a label and the unknown ones read as not found.
    expect(reasonLabel('anything')).toBe('Producto no encontrado')
  })

  it('a line reconciled by Name with another brand or model than the master carries a warning; without both values there is none', () => {
    const base = { reason: 'matched_by_name', brandKey: 'UNV', modelKey: 'M1', masterBrandKey: 'UNV', masterModelKey: 'M1' }

    expect(attributeWarningsOf(base)).toEqual([])
    expect(attributeWarningsOf({ ...base, brandKey: 'ZKTECO' })).toEqual(['brand_mismatch'])
    expect(attributeWarningsOf({ ...base, modelKey: 'M2' })).toEqual(['model_mismatch'])
    expect(attributeWarningsOf({ ...base, brandKey: 'ZKTECO', modelKey: 'M2' })).toEqual(['brand_mismatch', 'model_mismatch'])
    expect(attributeWarningsOf({ ...base, brandKey: null, masterModelKey: null })).toEqual([])
    // Only a match by Name with ONE candidate is judged.
    expect(attributeWarningsOf({ ...base, reason: 'matched_by_erp_code', brandKey: 'ZKTECO' })).toEqual([])
    expect(ATTRIBUTE_WARNING_LABELS.brand_mismatch).toContain('Marca')
  })

  it('the group with a warning changes its cause to the variant with the warning', () => {
    const warned = group({ brandKey: 'ZKTECO' })

    expect(warned.reason).toBe('matched_by_name_with_attribute_warning')
    expect(warned.attributeWarnings).toEqual(['brand_mismatch'])
    expect(group().reason).toBe('matched_by_name')
  })

  it('the candidates are sorted and NOT deduplicated (two master rows with one Name are the ambiguity); a missing profit stays null (never 0)', () => {
    const ambiguous = group({ status: 'ambiguous', reason: 'ambiguous_name', candidateNames: ['B', 'A', 'B'], candidateCodes: ['2', '1'], grossProfit: null })

    expect(ambiguous.candidateNames).toEqual(['A', 'B', 'B'])
    expect(ambiguous.candidateCodes).toEqual(['1', '2'])
    expect(ambiguous.grossProfit).toBeNull()
  })

  it('the id of an issue is the one of the browser: cause + normalized values + candidates + warnings', () => {
    expect(issueIdOf(group({ status: 'unmatched', reason: 'product_not_found', nameKey: null, codeKey: 'X1', brandKey: null, modelKey: null, candidateNames: [], candidateCodes: [] })))
      .toBe('product_not_found::NO_NAME::X1::NO_BRAND::NO_MODEL::NO_CANDIDATE_NAMES::NO_WARNINGS')
  })
})

describe('PR-001C the report', () => {
  const groups = [
    group({ rows: 80, value: 8000 }),
    group({ reason: 'historical_unlisted', nameKey: 'OLD-1', rows: 5, value: 500, candidateNames: [], candidateCodes: [] }),
    group({ nameKey: 'WARN-1', brandKey: 'ZKTECO', rows: 3, value: 300 }),
    group({ reason: 'matched_by_erp_code', nameKey: null, codeKey: 'C1', rows: 2, value: 200 }),
    group({ reason: 'matched_by_brand_model', nameKey: null, rows: 1, value: 100 }),
    group({ status: 'ambiguous', reason: 'ambiguous_name', nameKey: 'DUP-1', rows: 4, value: 700, candidateNames: ['DUP-1', 'DUP-1'], candidateCodes: ['1', '2'] }),
    group({ status: 'unmatched', reason: 'product_not_found', nameKey: null, codeKey: 'ZZ', brandKey: null, modelKey: null, rows: 3, value: 150, candidateNames: [], candidateCodes: [] }),
    group({ status: 'unmatched', reason: 'missing_product_identity', nameKey: null, codeKey: null, brandKey: null, modelKey: null, rows: 2, value: 50, candidateNames: [], candidateCodes: [] }),
  ]
  const report = buildQualityReport(groups, { catalogProducts: 4300 })

  it('the totals, the coverage by rows and by value and the gate', () => {
    // 100 rows reconciled of 100 + ... : rows 80+5+3+2+1+4+3+2 = 100; matched 91; value 10000; matched 9100.
    expect(report.totals.rows).toBe(100)
    expect(report.totals.matchedRows).toBe(91)
    expect(report.totals.value).toBe(10000)
    expect(report.totals.matchedValue).toBe(9100)
    expect(report.coverage.rows).toBeCloseTo(0.91, 5)
    expect(report.coverage.value).toBeCloseTo(0.91, 5)
    // 91 % of the rows but 91 % of the value: below 95 % of the value, so Condicionado.
    expect(report.status).toBe('warning')
    expect(report.statusLabel).toBe('Condicionado')
  })

  it('the 4 indicators: coverage by rows, by value, products of the master and exceptions (with their groups and warnings)', () => {
    expect(report.kpis).toMatchObject({ catalogProducts: 4300, exceptionRows: 9, exceptionGroups: 3, attributeWarningGroups: 1 })
    expect(report.kpis.rowCoverage).toBe(report.coverage.rows)
    expect(report.kpis.valueCoverage).toBe(report.coverage.value)
  })

  it('the cards say which are NOT exclusive: "Por Name" includes the historical ones and the ones with a warning', () => {
    const byId = Object.fromEntries(report.cards.map((card) => [card.id, card]))

    expect(COVERAGE_CARDS.map((card) => card.id)).toEqual(['by_name', 'historical', 'warnings', 'fallback', 'ambiguous', 'unmatched'])
    expect(byId.by_name).toMatchObject({ exclusive: false, rows: 88, value: 8800 })
    expect(byId.by_name.note).toContain('Incluye')
    expect(byId.historical).toMatchObject({ exclusive: false, rows: 5 })
    expect(byId.warnings).toMatchObject({ exclusive: false, rows: 3 })
    expect(byId.fallback).toMatchObject({ exclusive: true, rows: 3, value: 300 })
    expect(byId.ambiguous).toMatchObject({ exclusive: true, rows: 4, value: 700 })
    expect(byId.unmatched).toMatchObject({ exclusive: true, rows: 5, value: 200 })
    // The exclusive ones plus "Por Name" cover every row exactly once.
    expect(byId.by_name.rows + byId.fallback.rows + byId.ambiguous.rows + byId.unmatched.rows).toBe(report.totals.rows)
    expect(byId.by_name.rows).toBeGreaterThanOrEqual(byId.historical.rows + byId.warnings.rows)
  })

  it('the causes add up to every row and are ordered by value', () => {
    expect(report.reasons.reduce((total, item) => total + item.rows, 0)).toBe(100)
    expect(report.reasons[0]!.reason).toBe('matched_by_name')
    expect(report.reasons.map((item) => item.value)).toEqual([...report.reasons.map((item) => item.value)].sort((a, b) => b - a))
  })

  it('the issues are the exceptions and the warnings (never a clean match), ordered by the value affected', () => {
    expect(report.issues.map((issue) => issue.reason)).toEqual([
      'ambiguous_name',
      'matched_by_name_with_attribute_warning',
      'product_not_found',
      'missing_product_identity',
    ])
    expect(report.issues.map((issue) => issue.value)).toEqual([700, 300, 150, 50])
    expect(report.issues.every((issue) => typeof issue.id === 'string')).toBe(true)
  })

  it('without sales there is no diagnosis, not a 0 % gate', () => {
    const empty = buildQualityReport([], { catalogProducts: 10 })

    expect(empty.status).toBe('not_available')
    expect(empty.coverage.rows).toBe(0)
  })

  it('a return does not hide exposure: the value of a group is the sum of the absolute values the service gives (SUM(ABS) per line)', () => {
    const service = readFileSync(join(process.cwd(), 'server', 'services', 'productQualityService.js'), 'utf8')

    expect(service).toContain('SUM(ABS(COALESCE(l.revenue, 0)))')
  })
})

describe('PR-001C the page of the exceptions: no hidden cap', () => {
  const issues = Array.from({ length: 130 }, (_, index) => ({ id: `i${index}`, reason: index % 2 === 0 ? 'ambiguous_name' : 'product_not_found', value: 1000 - index }))

  it('pages the whole list and says the total (there is no cap of 100)', () => {
    const first = assembleExceptionPage(issues as never, { limit: 50, offset: 0 })
    const third = assembleExceptionPage(issues as never, { limit: 50, offset: 100 })

    expect(first).toMatchObject({ total: 130, hasMore: true, limit: 50, offset: 0 })
    expect(first.rows).toHaveLength(50)
    expect(third).toMatchObject({ total: 130, hasMore: false })
    expect(third.rows).toHaveLength(30)
    expect(PRODUCT_QUALITY_RULES.pageLimit).toEqual({ default: 50, max: 500 })
  })

  it('filters by cause and counts the filtered total', () => {
    const page = assembleExceptionPage(issues as never, { reason: 'ambiguous_name', limit: 500, offset: 0 })

    expect(page.total).toBe(65)
    expect(page.rows.every((issue) => (issue as { reason: string }).reason === 'ambiguous_name')).toBe(true)
  })
})

describe('PR-001C the Excel: Gross Profit only with cost access, never 0 in its place', () => {
  const issue = { ...report0(), grossProfit: 321.5 }

  function report0() {
    return buildQualityReport([group({ status: 'ambiguous', reason: 'ambiguous_name', rows: 2, value: 10, candidateNames: ['A', 'B'] })]).issues[0]!
  }

  it('with cost access the column is there with the real profit', () => {
    const columns = qualityExportColumns({ costVisible: true })
    const row = qualityExportRow(issue as never, { costVisible: true })

    expect(columns.map((column) => column.label)).toContain('Gross Profit')
    expect(row.grossProfit).toBe(321.5)
    expect(columns.map((column) => column.key).every((key) => key in row)).toBe(true)
  })

  it('without it the column is not even sent and the row has no profit (not 0, not empty)', () => {
    const columns = qualityExportColumns({ costVisible: false })
    const row = qualityExportRow({ ...issue, grossProfit: null } as never, { costVisible: false })

    expect(columns.map((column) => column.label)).not.toContain('Gross Profit')
    expect(columns.map((column) => column.key)).not.toContain('grossProfit')
    expect('grossProfit' in row).toBe(false)
    expect(Object.values(row)).not.toContain(0)
  })

  it('the cause and the warnings are written in words; the candidates are joined', () => {
    const row = qualityExportRow({ ...issue, attributeWarnings: ['brand_mismatch'] } as never, { costVisible: false })

    expect(row.reason).toBe('Name duplicado o ambiguo')
    expect(row.candidateNames).toBe('A | B')
    expect(row.attributeWarnings).toBe('Marca distinta a la del maestro')
  })
})
