// PR-001C: the shapes of GET /api/data-quality/products and its export, as the server sends them (server/routes/productQuality.js, rules in
// services/productQualityRules.js). Nothing here is calculated in the browser: the gate, the coverage, the cards, the causes and the
// exceptions come ready, and the thresholds of the gate come in `rules` (the screen shows them, it does not repeat them).

export type QualityGateStatus = 'passed' | 'warning' | 'failed' | 'not_available'

export type QualityReasonStatus = 'matched' | 'ambiguous' | 'unmatched'

export type QualityReason =
  | 'matched_by_name'
  | 'matched_by_name_with_attribute_warning'
  | 'historical_unlisted'
  | 'matched_by_erp_code'
  | 'matched_by_brand_model'
  | 'ambiguous_name'
  | 'ambiguous_erp_code'
  | 'ambiguous_brand_model'
  | 'product_not_found'
  | 'missing_product_identity'

export type QualityAttributeWarning = 'brand_mismatch' | 'model_mismatch'

export interface QualityGateRule {
  minimumRowCoverage: number
  minimumValueCoverage: number
}

export interface QualityRules {
  gate: { approved: QualityGateRule, conditioned: QualityGateRule }
  reasons: ReadonlyArray<{ reason: QualityReason, status: QualityReasonStatus, label: string }>
  exportMaxRows: number
}

export interface QualityTotals {
  rows: number
  value: number
  matchedRows: number
  matchedValue: number
  nameRows: number
  nameValue: number
  historicalRows: number
  historicalValue: number
  warningRows: number
  warningValue: number
  fallbackRows: number
  fallbackValue: number
  ambiguousRows: number
  ambiguousValue: number
  unmatchedRows: number
  unmatchedValue: number
  missingIdentityRows: number
}

export interface QualityKpis {
  rowCoverage: number
  valueCoverage: number
  catalogProducts: number
  exceptionRows: number
  exceptionGroups: number
  attributeWarningGroups: number
}

export interface QualityCard {
  id: 'by_name' | 'historical' | 'warnings' | 'fallback' | 'ambiguous' | 'unmatched'
  label: string
  // false = it overlaps with other cards ("Por Name" includes the historical ones and the ones with a warning).
  exclusive: boolean
  note: string
  rows: number
  value: number
}

export interface QualityReasonSummary {
  reason: QualityReason
  status: QualityReasonStatus
  label: string
  rows: number
  value: number
}

export interface QualityException {
  id: string
  status: QualityReasonStatus
  reason: QualityReason
  nameKey: string | null
  codeKey: string | null
  brandKey: string | null
  modelKey: string | null
  candidateNames: string[]
  candidateCodes: string[]
  attributeWarnings: QualityAttributeWarning[]
  rows: number
  value: number
  netRevenue: number
  // null without cost access to every brand of the group (SEC-003D): never 0 in its place.
  grossProfit: number | null
  quantity: number
  documents: number
}

export interface QualityExceptionsPage {
  total: number
  hasMore: boolean
  limit: number
  offset: number
  reason: QualityReason | ''
  rows: QualityException[]
}

export interface QualityRequest {
  reason?: QualityReason | ''
  limit?: number
  offset?: number
}

export interface QualityResponse {
  ok: true
  rulesVersion: string
  rules: QualityRules
  notes: { identity: string, value: string, gate: string, exceptions: string }
  sources: { salesImportId: number | null, productsImportId: number | null }
  // 'no-sales-data': there is no diagnosis, never a 0 % gate.
  reason?: string
  costHidden: boolean
  status: QualityGateStatus
  statusLabel: string
  totals: QualityTotals
  coverage: { rows: number, value: number, nameRows: number, nameValue: number }
  kpis: QualityKpis
  cards: QualityCard[]
  reasons: QualityReasonSummary[]
  exceptions: QualityExceptionsPage
}

export interface QualityExportResponse {
  ok: true
  rulesVersion: string
  sources: { salesImportId: number | null, productsImportId: number | null }
  reason: QualityReason | ''
  costHidden: boolean
  maxRows: number
  truncated: boolean
  total: number
  columns: Array<{ key: string, label: string }>
  rows: Array<Record<string, string | number | null>>
}
