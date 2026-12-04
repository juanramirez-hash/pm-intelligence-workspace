// PR-001C: "Calidad de producto" (/data-quality/products) served by the server. The pure rules: the gate, the coverage, the causes, the
// groups of exceptions and the file of the Excel. No database here (productQualityService.js reads; routes/productQuality.js serves).
//
// WHAT IT MEASURES: how much of the sales is reconciled with the Product Master by the ONE cascade of identity (salesAnalyticsService.
// buildProductIdentityCtes: Name -> code -> brand + model). Every line of the sales counts, with or without brand. The value of a line is the
// ABSOLUTE magnitude of its revenue (a return must not hide exposure that is not reconciled).
//
// THE GATE (Juan, PR-001C): Aprobado = rows reconciled >= 90 % AND value >= 95 %; Condicionado = >= 75 % AND >= 85 %; Bloqueado = anything below.
// The numbers are named constants (PRODUCT_QUALITY_RULES.gate) and the screen SHOWS them. There is no "classified exception rate" any more:
// it was always 1 (every exception has one of the causes), so it never blocked anything.

export const PRODUCT_QUALITY_RULES = Object.freeze({
  version: 'calidad-producto-v1',
  gate: Object.freeze({
    approved: Object.freeze({ minimumRowCoverage: 0.9, minimumValueCoverage: 0.95 }),
    conditioned: Object.freeze({ minimumRowCoverage: 0.75, minimumValueCoverage: 0.85 }),
  }),
  pageLimit: Object.freeze({ default: 50, max: 500 }),
  exportMaxRows: 20000,
})

export const GATE_STATUS_LABELS = Object.freeze({
  passed: 'Aprobado',
  warning: 'Condicionado',
  failed: 'Bloqueado',
  not_available: 'Sin diagnóstico',
})

/** The causes of the cascade, each with its status and a label. The order is the one of the screen. */
export const QUALITY_REASONS = Object.freeze([
  { reason: 'matched_by_name', status: 'matched', label: 'Conciliado por Name' },
  { reason: 'matched_by_name_with_attribute_warning', status: 'matched', label: 'Conciliado por Name con advertencia' },
  { reason: 'historical_unlisted', status: 'matched', label: 'Producto histórico fuera del catálogo actual' },
  { reason: 'matched_by_erp_code', status: 'matched', label: 'Conciliado por código ERP' },
  { reason: 'matched_by_brand_model', status: 'matched', label: 'Conciliado por marca + modelo' },
  { reason: 'ambiguous_name', status: 'ambiguous', label: 'Name duplicado o ambiguo' },
  { reason: 'ambiguous_erp_code', status: 'ambiguous', label: 'Código ERP ambiguo' },
  { reason: 'ambiguous_brand_model', status: 'ambiguous', label: 'Marca + modelo ambiguos' },
  { reason: 'product_not_found', status: 'unmatched', label: 'Producto no encontrado' },
  { reason: 'missing_product_identity', status: 'unmatched', label: 'Identidad faltante' },
])

const REASON_BY_ID = new Map(QUALITY_REASONS.map((item) => [item.reason, item]))

export const reasonLabel = (reason) => REASON_BY_ID.get(reason)?.label ?? 'Producto no encontrado'

export const ATTRIBUTE_WARNING_LABELS = Object.freeze({
  brand_mismatch: 'Marca distinta a la del maestro',
  model_mismatch: 'Modelo distinto al del maestro',
})

/**
 * The cards of coverage. NOT all of them are exclusive: "Por Name" includes the historical products and the ones with a warning, so
 * those three do not add up with the rest. The exclusive ones partition the rows (name + fallback + ambiguous + unmatched = every row).
 */
export const COVERAGE_CARDS = Object.freeze([
  { id: 'by_name', label: 'Por Name', exclusive: false, note: 'Incluye "Histórico por Name" y "Advertencias": no suma con ellas.' },
  { id: 'historical', label: 'Histórico por Name', exclusive: false, note: 'Name único que ya no está en el maestro; cuenta como conciliado. Ya está dentro de "Por Name".' },
  { id: 'warnings', label: 'Advertencias', exclusive: false, note: 'Conciliado por Name pero con otra marca o modelo que el maestro. Ya está dentro de "Por Name".' },
  { id: 'fallback', label: 'Fallback', exclusive: true, note: 'Conciliado por código ERP o por marca + modelo.' },
  { id: 'ambiguous', label: 'Ambiguo', exclusive: true, note: 'Más de un candidato en el maestro: no se concilia.' },
  { id: 'unmatched', label: 'Sin correspondencia', exclusive: true, note: 'Producto no encontrado o sin identidad.' },
])

/** The notes the screen shows (the rules are the server's: the screen repeats no number). */
export const PRODUCT_QUALITY_NOTES = Object.freeze({
  identity:
    'Cada línea de venta se concilia con el Product Master por la cascada de identidad: Name, luego código ERP y luego marca + modelo. Más de un candidato es ambiguo y se detiene; un Name único que ya no está en el maestro es histórico y cuenta como conciliado.',
  value:
    'El valor es la magnitud absoluta de la venta de cada línea: una devolución no oculta exposición no conciliada.',
  gate:
    'Aprobado: filas conciliadas ≥ 90 % y valor ≥ 95 %. Condicionado: ≥ 75 % y ≥ 85 %. Bloqueado: por debajo.',
  exceptions:
    'Cada fila es una identidad agregada (Name, código, marca y modelo normalizados), no una transacción. Se listan las excepciones (ambiguos y sin correspondencia) y las advertencias de atributo, ordenadas por el valor de venta afectado.',
})

const finite = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0)

// The candidates are NOT deduplicated: two master rows with the same Name ARE the ambiguity ("DUP, DUP" with two codes), as the old screen listed them.
const sortedList = (values) => (values ?? []).filter(Boolean).sort((a, b) => a.localeCompare(b))

/**
 * The attribute warnings of a line that was reconciled by Name with ONE candidate: the brand and the model of the line against the ones of
 * the master (normalized), only when both exist and differ.
 */
export function attributeWarningsOf({ reason, brandKey, modelKey, masterBrandKey, masterModelKey }) {
  if (reason !== 'matched_by_name') {
    return []
  }

  const warnings = []

  if (brandKey && masterBrandKey && brandKey !== masterBrandKey) {
    warnings.push('brand_mismatch')
  }

  if (modelKey && masterModelKey && modelKey !== masterModelKey) {
    warnings.push('model_mismatch')
  }

  return warnings
}

/**
 * One group of the sales with the same normalized identity (Name, code, brand and model) from the rows of the read. The reason of a group
 * that matched by Name with a warning is the variant with the warning.
 *
 * @param {{ status: string, reason: string, nameKey: string | null, codeKey: string | null, brandKey: string | null, modelKey: string | null,
 *   rows: number, value: number, netRevenue: number, grossProfit: number | null, quantity: number, documents: number,
 *   candidateNames: string[], candidateCodes: string[], masterBrandKey: string | null, masterModelKey: string | null }} group
 */
export function qualityGroupOf(group) {
  const warnings = attributeWarningsOf(group)

  return {
    status: group.status,
    reason: warnings.length > 0 ? 'matched_by_name_with_attribute_warning' : group.reason,
    nameKey: group.nameKey ?? null,
    codeKey: group.codeKey ?? null,
    brandKey: group.brandKey ?? null,
    modelKey: group.modelKey ?? null,
    candidateNames: sortedList(group.candidateNames),
    candidateCodes: sortedList(group.candidateCodes),
    attributeWarnings: warnings,
    rows: finite(group.rows),
    value: finite(group.value),
    netRevenue: finite(group.netRevenue),
    // null = the user has no cost access to every brand of the group (SEC-003D): never 0 in its place.
    grossProfit: group.grossProfit === null || group.grossProfit === undefined ? null : finite(group.grossProfit),
    quantity: finite(group.quantity),
    documents: finite(group.documents),
  }
}

/** The identity of an issue, the same as the one of the browser: cause + the normalized values + candidates + warnings. */
export function issueIdOf(group) {
  return [
    group.reason,
    group.nameKey ?? 'NO_NAME',
    group.codeKey ?? 'NO_CODE',
    group.brandKey ?? 'NO_BRAND',
    group.modelKey ?? 'NO_MODEL',
    group.candidateNames.join('|') || 'NO_CANDIDATE_NAMES',
    group.attributeWarnings.join('|') || 'NO_WARNINGS',
  ].join('::')
}

const ratio = (part, total) => (total > 0 ? part / total : 0)

/** The status of the gate from the coverage. null coverage (no rows) is "not_available". */
export function gateStatusOf({ totalRows, rowCoverage, valueCoverage }, gate = PRODUCT_QUALITY_RULES.gate) {
  if (totalRows === 0) {
    return 'not_available'
  }

  if (rowCoverage >= gate.approved.minimumRowCoverage && valueCoverage >= gate.approved.minimumValueCoverage) {
    return 'passed'
  }

  if (rowCoverage >= gate.conditioned.minimumRowCoverage && valueCoverage >= gate.conditioned.minimumValueCoverage) {
    return 'warning'
  }

  return 'failed'
}

const MATCHED_BY_NAME = new Set(['matched_by_name', 'matched_by_name_with_attribute_warning', 'historical_unlisted'])
const FALLBACK = new Set(['matched_by_erp_code', 'matched_by_brand_model'])

/**
 * The whole report from the groups (qualityGroupOf): the gate, the coverage, the cards, the causes and the groups that are exceptions or
 * warnings. Nothing is paged here (assembleExceptionPage).
 *
 * @param {ReturnType<typeof qualityGroupOf>[]} groups
 * @param {{ catalogProducts: number }} context
 */
export function buildQualityReport(groups, { catalogProducts = 0 } = {}) {
  const totals = {
    rows: 0,
    value: 0,
    matchedRows: 0,
    matchedValue: 0,
    nameRows: 0,
    nameValue: 0,
    historicalRows: 0,
    historicalValue: 0,
    warningRows: 0,
    warningValue: 0,
    fallbackRows: 0,
    fallbackValue: 0,
    ambiguousRows: 0,
    ambiguousValue: 0,
    unmatchedRows: 0,
    unmatchedValue: 0,
    missingIdentityRows: 0,
  }
  const byReason = new Map(QUALITY_REASONS.map((item) => [item.reason, { reason: item.reason, status: item.status, label: item.label, rows: 0, value: 0 }]))
  const issues = []

  for (const group of groups) {
    totals.rows += group.rows
    totals.value += group.value

    const entry = byReason.get(group.reason)

    if (entry) {
      entry.rows += group.rows
      entry.value += group.value
    }

    if (group.status === 'matched') {
      totals.matchedRows += group.rows
      totals.matchedValue += group.value

      if (MATCHED_BY_NAME.has(group.reason)) {
        totals.nameRows += group.rows
        totals.nameValue += group.value
      }

      if (group.reason === 'historical_unlisted') {
        totals.historicalRows += group.rows
        totals.historicalValue += group.value
      }

      if (group.reason === 'matched_by_name_with_attribute_warning') {
        totals.warningRows += group.rows
        totals.warningValue += group.value
        issues.push(group)
      }

      if (FALLBACK.has(group.reason)) {
        totals.fallbackRows += group.rows
        totals.fallbackValue += group.value
      }

      continue
    }

    if (group.status === 'ambiguous') {
      totals.ambiguousRows += group.rows
      totals.ambiguousValue += group.value
    } else {
      totals.unmatchedRows += group.rows
      totals.unmatchedValue += group.value

      if (group.reason === 'missing_product_identity') {
        totals.missingIdentityRows += group.rows
      }
    }

    issues.push(group)
  }

  const rowCoverage = ratio(totals.matchedRows, totals.rows)
  const valueCoverage = ratio(totals.matchedValue, totals.value)
  const status = gateStatusOf({ totalRows: totals.rows, rowCoverage, valueCoverage })
  const exceptionRows = totals.ambiguousRows + totals.unmatchedRows
  const orderedIssues = issues
    .map((group) => ({ id: issueIdOf(group), ...group }))
    .sort((a, b) => b.value - a.value || b.rows - a.rows || a.id.localeCompare(b.id))
  const cardFigures = {
    by_name: { rows: totals.nameRows, value: totals.nameValue },
    historical: { rows: totals.historicalRows, value: totals.historicalValue },
    warnings: { rows: totals.warningRows, value: totals.warningValue },
    fallback: { rows: totals.fallbackRows, value: totals.fallbackValue },
    ambiguous: { rows: totals.ambiguousRows, value: totals.ambiguousValue },
    unmatched: { rows: totals.unmatchedRows, value: totals.unmatchedValue },
  }

  return {
    status,
    statusLabel: GATE_STATUS_LABELS[status],
    totals,
    coverage: {
      rows: rowCoverage,
      value: valueCoverage,
      nameRows: ratio(totals.nameRows, totals.rows),
      nameValue: ratio(totals.nameValue, totals.value),
    },
    kpis: {
      rowCoverage,
      valueCoverage,
      catalogProducts: Math.max(0, Math.floor(catalogProducts)),
      exceptionRows,
      exceptionGroups: orderedIssues.filter((issue) => issue.status !== 'matched').length,
      attributeWarningGroups: orderedIssues.filter((issue) => issue.reason === 'matched_by_name_with_attribute_warning').length,
    },
    cards: COVERAGE_CARDS.map((card) => ({ ...card, ...cardFigures[card.id] })),
    reasons: [...byReason.values()].filter((entry) => entry.rows > 0).sort((a, b) => b.value - a.value || b.rows - a.rows),
    issues: orderedIssues,
  }
}

/** A page of the exceptions (already ordered by value) with the total, so nothing is cut without telling. `reason` filters by cause. */
export function assembleExceptionPage(issues, { reason = '', limit = PRODUCT_QUALITY_RULES.pageLimit.default, offset = 0 } = {}) {
  const filtered = reason === '' ? issues : issues.filter((issue) => issue.reason === reason)

  return {
    total: filtered.length,
    hasMore: offset + limit < filtered.length,
    limit,
    offset,
    rows: filtered.slice(offset, offset + limit),
  }
}

// -- Excel -------------------------------------------------------------------------------------

const BASE_EXPORT_COLUMNS = Object.freeze([
  { key: 'reason', label: 'Causa' },
  { key: 'name', label: 'Name' },
  { key: 'code', label: 'Código producto' },
  { key: 'brand', label: 'Marca' },
  { key: 'model', label: 'Modelo' },
  { key: 'candidateNames', label: 'Names candidatos' },
  { key: 'candidateCodes', label: 'Códigos candidatos' },
  { key: 'attributeWarnings', label: 'Advertencias' },
  { key: 'rows', label: 'Filas' },
  { key: 'value', label: 'Valor venta' },
  { key: 'netRevenue', label: 'Venta neta' },
  { key: 'grossProfit', label: 'Gross Profit' },
  { key: 'quantity', label: 'Cantidad' },
  { key: 'documents', label: 'Documentos' },
])

/**
 * The columns of the file. "Gross Profit" only with cost access to every brand (SEC-003D): without it the column is not even sent, so
 * the file never has a 0 in its place.
 */
export const qualityExportColumns = ({ costVisible }) =>
  BASE_EXPORT_COLUMNS.filter((column) => column.key !== 'grossProfit' || costVisible)

/** One row of the file from one issue. */
export function qualityExportRow(issue, { costVisible }) {
  const row = {
    reason: reasonLabel(issue.reason),
    name: issue.nameKey,
    code: issue.codeKey,
    brand: issue.brandKey,
    model: issue.modelKey,
    candidateNames: issue.candidateNames.join(' | '),
    candidateCodes: issue.candidateCodes.join(' | '),
    attributeWarnings: issue.attributeWarnings.map((warning) => ATTRIBUTE_WARNING_LABELS[warning] ?? warning).join(' | '),
    rows: issue.rows,
    value: issue.value,
    netRevenue: issue.netRevenue,
    quantity: issue.quantity,
    documents: issue.documents,
  }

  return costVisible ? { ...row, grossProfit: issue.grossProfit } : row
}
