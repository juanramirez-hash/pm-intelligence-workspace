// PR-001C: simulation that compares, over the REAL data, what "Calidad de producto" showed until now (the report that the browser built from
// ALL the sales and the Product Master) with what the server computes (productQualityService.js), for the gate, the coverage, the causes and
// every exception. It writes nothing.
//
// The "today" side is the arithmetic of the browser, FROZEN here as the oracle (the module that held it, core/business/quality, was retired in
// PR-001C because nothing else read it): apiDataRepository loads the datasets through fetch, reconcileSalesProduct (the reconciliation of the
// browser, which still feeds its model) decides every row, and this file adds them up exactly as the old accumulator did: the value of a row is
// the ABSOLUTE magnitude of its revenue, an exception is an ambiguous or unmatched row, an issue is a group of rows with the same cause, the
// same normalized Name, code, brand and model, the same candidates and the same warnings, and the documents of an issue are the distinct ones.
// The server side is injected (ServerQualityApi): in production the entry wires it to the services of the server, so nothing goes through HTTP.
//
// Every type must be ZERO differences: the figures are the same by construction (one cascade); a difference tells where the SQL cascade and
// the browser reconciliation part (for example a Product Master row without Name, or a letter that upper-cases differently).

import type {
  NormalizedProductMasterRow,
} from '../../data-center/importers/products/productMasterTypes'

import type {
  NormalizedSalesRow,
} from '../../data-center/importers/sales/salesTypes'

import {
  buildProductSalesReconciliationIndex,
  reconcileSalesProduct,
  type ProductSalesReconciliationResult,
} from '../../../core/business/reconciliation'

import {
  apiDataRepository,
} from '../../data-center/repositories/apiDataRepository'

/** The gate as the browser had it (the same thresholds the server has as named constants). */
const OLD_GATE = { approved: { rows: 0.9, value: 0.95 }, conditioned: { rows: 0.75, value: 0.85 } }

const TOLERANCE = 0.01

/** What the simulation reads of the server (the entry fills it with productQualityService.loadProductQualityReport). */
export interface ServerQualityReport {
  status: string
  totals: {
    rows: number
    value: number
    matchedRows: number
    matchedValue: number
    nameRows: number
    nameValue: number
    historicalRows: number
    warningRows: number
    fallbackRows: number
    ambiguousRows: number
    ambiguousValue: number
    unmatchedRows: number
    unmatchedValue: number
    missingIdentityRows: number
  }
  coverage: { rows: number, value: number, nameRows: number, nameValue: number }
  kpis: { catalogProducts: number, exceptionRows: number, exceptionGroups: number, attributeWarningGroups: number }
  reasons: Array<{ reason: string, rows: number, value: number }>
  issues: Array<{
    id: string
    reason: string
    rows: number
    value: number
    netRevenue: number
    grossProfit: number | null
    quantity: number
    documents: number
  }>
}

export interface ServerQualityApi {
  report(): Promise<ServerQualityReport>
}

export type QualityDifferenceKind = 'gate' | 'totals' | 'coverage' | 'catalog' | 'reasons' | 'issue-count' | 'issues'

export const QUALITY_KINDS: readonly QualityDifferenceKind[] = ['gate', 'totals', 'coverage', 'catalog', 'reasons', 'issue-count', 'issues']

export interface QualityKindReport {
  compared: number
  different: number
  samples: string[]
}

export interface BrowserQuality {
  status: string
  totals: ServerQualityReport['totals']
  coverage: ServerQualityReport['coverage']
  catalogProducts: number
  exceptionRows: number
  exceptionGroups: number
  attributeWarningGroups: number
  reasons: Map<string, { rows: number, value: number }>
  issues: Map<string, { reason: string, rows: number, value: number, netRevenue: number, grossProfit: number, quantity: number, documents: number }>
}

export interface QualitySimulationReport {
  scope: string
  rows: number
  catalogProducts: number
  server: { status: string, rowCoverage: number, valueCoverage: number, issues: number }
  browser: { status: string, rowCoverage: number, valueCoverage: number, issues: number }
  kinds: Record<QualityDifferenceKind, QualityKindReport>
  failingKinds: QualityDifferenceKind[]
  seconds: { loading: number, browserModel: number, server: number, comparing: number }
  // The report of the server WITHOUT cache (the simulation calls the service that computes it), in milliseconds: what the first read after an import costs.
  serverMs: number
}

const finite = (value: number) => (Number.isFinite(value) ? value : 0)

const ratio = (part: number, total: number) => (total > 0 ? part / total : 0)

function oldGateStatus(totalRows: number, rowCoverage: number, valueCoverage: number): string {
  if (totalRows === 0) {
    return 'not_available'
  }

  if (rowCoverage >= OLD_GATE.approved.rows && valueCoverage >= OLD_GATE.approved.value) {
    return 'passed'
  }

  return rowCoverage >= OLD_GATE.conditioned.rows && valueCoverage >= OLD_GATE.conditioned.value ? 'warning' : 'failed'
}

function issueIdOf(result: ProductSalesReconciliationResult): string {
  return [
    result.reason,
    result.normalizedProductName ?? 'NO_NAME',
    result.normalizedProductCode ?? 'NO_CODE',
    result.normalizedBrandId ?? 'NO_BRAND',
    result.normalizedModel ?? 'NO_MODEL',
    result.candidateNames.join('|') || 'NO_CANDIDATE_NAMES',
    result.attributeWarnings.join('|') || 'NO_WARNINGS',
  ].join('::')
}

/**
 * The quality of the sales as the browser computed it: one pass over the rows with the reconciliation of the browser. Exported for the tests.
 */
export function browserQuality(
  rows: readonly NormalizedSalesRow[],
  productMaster: readonly NormalizedProductMasterRow[],
): BrowserQuality {
  const index = buildProductSalesReconciliationIndex(productMaster)
  const totals = {
    rows: 0, value: 0, matchedRows: 0, matchedValue: 0, nameRows: 0, nameValue: 0, historicalRows: 0, warningRows: 0, fallbackRows: 0,
    ambiguousRows: 0, ambiguousValue: 0, unmatchedRows: 0, unmatchedValue: 0, missingIdentityRows: 0,
  }
  const reasons = new Map<string, { rows: number, value: number }>()
  const documents = new Map<string, Set<string>>()
  const issues: BrowserQuality['issues'] = new Map()

  for (const row of rows) {
    const result = reconcileSalesProduct(row, index)
    const value = Math.abs(finite(row.revenue))

    totals.rows += 1
    totals.value += value

    const reason = reasons.get(result.reason) ?? { rows: 0, value: 0 }

    reason.rows += 1
    reason.value += value
    reasons.set(result.reason, reason)

    let isIssue = false

    if (result.status === 'matched') {
      totals.matchedRows += 1
      totals.matchedValue += value

      if (['matched_by_name', 'matched_by_name_with_attribute_warning', 'historical_unlisted'].includes(result.reason)) {
        totals.nameRows += 1
        totals.nameValue += value
      }

      if (result.reason === 'historical_unlisted') {
        totals.historicalRows += 1
      }

      if (result.reason === 'matched_by_name_with_attribute_warning') {
        totals.warningRows += 1
        isIssue = true
      }

      if (result.reason === 'matched_by_erp_code' || result.reason === 'matched_by_brand_model') {
        totals.fallbackRows += 1
      }
    } else if (result.status === 'ambiguous') {
      totals.ambiguousRows += 1
      totals.ambiguousValue += value
      isIssue = true
    } else {
      totals.unmatchedRows += 1
      totals.unmatchedValue += value

      if (result.reason === 'missing_product_identity') {
        totals.missingIdentityRows += 1
      }

      isIssue = true
    }

    if (isIssue) {
      const id = issueIdOf(result)
      const issue = issues.get(id) ?? { reason: result.reason, rows: 0, value: 0, netRevenue: 0, grossProfit: 0, quantity: 0, documents: 0 }

      issue.rows += 1
      issue.value += value
      issue.netRevenue += finite(row.revenue)
      issue.grossProfit += finite(row.grossProfit)
      issue.quantity += finite(row.quantity)

      if (row.documentNumber) {
        const set = documents.get(id) ?? new Set<string>()

        set.add(row.documentNumber)
        documents.set(id, set)
        issue.documents = set.size
      }

      issues.set(id, issue)
    }
  }

  const rowCoverage = ratio(totals.matchedRows, totals.rows)
  const valueCoverage = ratio(totals.matchedValue, totals.value)
  const list = [...issues.values()]

  return {
    status: oldGateStatus(totals.rows, rowCoverage, valueCoverage),
    totals,
    coverage: { rows: rowCoverage, value: valueCoverage, nameRows: ratio(totals.nameRows, totals.rows), nameValue: ratio(totals.nameValue, totals.value) },
    catalogProducts: productMaster.length,
    exceptionRows: totals.ambiguousRows + totals.unmatchedRows,
    exceptionGroups: list.filter((issue) => !['matched_by_name_with_attribute_warning'].includes(issue.reason)).length,
    attributeWarningGroups: list.filter((issue) => issue.reason === 'matched_by_name_with_attribute_warning').length,
    reasons,
    issues,
  }
}

function emptyKinds(): Record<QualityDifferenceKind, QualityKindReport> {
  return Object.fromEntries(
    QUALITY_KINDS.map((kind) => [kind, { compared: 0, different: 0, samples: [] as string[] }]),
  ) as unknown as Record<QualityDifferenceKind, QualityKindReport>
}

/** Compares the two sides. Exported for the tests (with sample rows, no database). */
export function compareQuality(browser: BrowserQuality, server: ServerQualityReport, maxSamples = 10): Record<QualityDifferenceKind, QualityKindReport> {
  const kinds = emptyKinds()
  const record = (kind: QualityDifferenceKind, same: boolean, detail: string) => {
    const report = kinds[kind]

    report.compared += 1

    if (!same) {
      report.different += 1

      if (report.samples.length < maxSamples) {
        report.samples.push(detail)
      }
    }
  }
  const close = (a: number, b: number) => Math.abs(a - b) <= TOLERANCE

  record('gate', browser.status === server.status, `navegador ${browser.status} · servidor ${server.status}`)

  for (const key of Object.keys(browser.totals) as Array<keyof ServerQualityReport['totals']>) {
    record('totals', close(browser.totals[key], server.totals[key]), `${key}: navegador ${browser.totals[key]} · servidor ${server.totals[key]}`)
  }

  for (const key of Object.keys(browser.coverage) as Array<keyof ServerQualityReport['coverage']>) {
    record('coverage', Math.abs(browser.coverage[key] - server.coverage[key]) <= 1e-9, `${key}: navegador ${browser.coverage[key]} · servidor ${server.coverage[key]}`)
  }

  record('catalog', browser.catalogProducts === server.kpis.catalogProducts, `maestro: navegador ${browser.catalogProducts} · servidor ${server.kpis.catalogProducts}`)

  const serverReasons = new Map(server.reasons.map((item) => [item.reason, item]))

  for (const reason of new Set([...browser.reasons.keys(), ...serverReasons.keys()])) {
    const mine = browser.reasons.get(reason) ?? { rows: 0, value: 0 }
    const theirs = serverReasons.get(reason) ?? { rows: 0, value: 0 }

    record('reasons', mine.rows === theirs.rows && close(mine.value, theirs.value), `${reason}: navegador ${mine.rows} filas ${mine.value.toFixed(2)} · servidor ${theirs.rows} filas ${theirs.value.toFixed(2)}`)
  }

  record(
    'issue-count',
    browser.issues.size === server.issues.length,
    `excepciones y advertencias: navegador ${browser.issues.size} · servidor ${server.issues.length}`,
  )

  const serverIssues = new Map(server.issues.map((issue) => [issue.id, issue]))

  for (const [id, mine] of browser.issues) {
    const theirs = serverIssues.get(id)

    if (!theirs) {
      record('issues', false, `${id}: solo en el navegador (${mine.rows} filas, ${mine.value.toFixed(2)})`)
      continue
    }

    const same = mine.rows === theirs.rows
      && close(mine.value, theirs.value)
      && close(mine.netRevenue, theirs.netRevenue)
      && close(mine.quantity, theirs.quantity)
      && mine.documents === theirs.documents
      // The profit travels with cost access (the simulation reads with every cost visible).
      && (theirs.grossProfit === null || close(mine.grossProfit, theirs.grossProfit))

    record('issues', same, `${id}: navegador ${mine.rows} filas ${mine.value.toFixed(2)} ${mine.documents} docs · servidor ${theirs.rows} filas ${theirs.value.toFixed(2)} ${theirs.documents} docs`)
  }

  for (const id of serverIssues.keys()) {
    if (!browser.issues.has(id)) {
      record('issues', false, `${id}: solo en el servidor`)
    }
  }

  return kinds
}

export async function simulateQuality(api: ServerQualityApi, options: { maxSamples?: number, scope?: string } = {}): Promise<QualitySimulationReport> {
  const startedAt = Date.now()
  const [sales, productMaster] = await Promise.all([
    apiDataRepository.loadSalesDataset(),
    apiDataRepository.loadProductMasterDataset(),
  ])
  const loaded = Date.now()
  const rows = sales?.normalizedRows ?? []
  const browser = browserQuality(rows, productMaster?.normalizedRows ?? [])
  const modelled = Date.now()
  const server = await api.report()
  const served = Date.now()
  const kinds = compareQuality(browser, server, options.maxSamples ?? 10)

  return {
    scope: options.scope ?? 'todas las ventas',
    rows: rows.length,
    catalogProducts: browser.catalogProducts,
    server: { status: server.status, rowCoverage: server.coverage.rows, valueCoverage: server.coverage.value, issues: server.issues.length },
    browser: { status: browser.status, rowCoverage: browser.coverage.rows, valueCoverage: browser.coverage.value, issues: browser.issues.size },
    kinds,
    failingKinds: QUALITY_KINDS.filter((kind) => kinds[kind].different > 0),
    serverMs: served - modelled,
    seconds: {
      loading: (loaded - startedAt) / 1000,
      browserModel: (modelled - loaded) / 1000,
      server: (served - modelled) / 1000,
      comparing: (Date.now() - served) / 1000,
    },
  }
}

const KIND_LABELS: Record<QualityDifferenceKind, string> = {
  gate: 'Estado del gate',
  totals: 'Filas y valor: totales, por Name, histórico, advertencias, fallback, ambiguo y sin correspondencia',
  coverage: 'Cobertura por filas y por valor (total y por Name)',
  catalog: 'Productos del maestro',
  reasons: 'Filas y valor por causa',
  'issue-count': 'Cantidad de excepciones y advertencias',
  issues: 'Cada excepción y advertencia (filas, valor, venta neta, piezas y documentos)',
}

const percent = (value: number) => `${(value * 100).toFixed(2)} %`

export function formatQualitySimulationReport(report: QualitySimulationReport): string {
  const lines = [
    `Simulación PR-001C · Calidad de producto del servidor contra el navegador · ${report.scope}`,
    '',
    `${report.rows.toLocaleString('es-MX')} filas de venta · ${report.catalogProducts.toLocaleString('es-MX')} productos en el maestro`,
    `Navegador: ${report.browser.status} · filas ${percent(report.browser.rowCoverage)} · valor ${percent(report.browser.valueCoverage)} · ${report.browser.issues.toLocaleString('es-MX')} excepciones y advertencias`,
    `Servidor:  ${report.server.status} · filas ${percent(report.server.rowCoverage)} · valor ${percent(report.server.valueCoverage)} · ${report.server.issues.toLocaleString('es-MX')} excepciones y advertencias`,
    `Reporte del servidor sin caché: ${report.serverMs.toLocaleString('es-MX')} ms`,
    `Tiempos: carga ${report.seconds.loading.toFixed(1)} s · modelo del navegador ${report.seconds.browserModel.toFixed(1)} s · servidor ${report.seconds.server.toFixed(1)} s · comparación ${report.seconds.comparing.toFixed(1)} s`,
    '',
    'Diferencias por tipo (comparadas · distintas):',
  ]

  for (const kind of QUALITY_KINDS) {
    const item = report.kinds[kind]

    lines.push(`  ${item.different === 0 ? 'OK ' : 'ERR'} ${KIND_LABELS[kind]}: ${item.compared.toLocaleString('es-MX')} · ${item.different.toLocaleString('es-MX')}`)
  }

  for (const kind of QUALITY_KINDS) {
    const item = report.kinds[kind]

    if (item.different > 0) {
      lines.push('', `${KIND_LABELS[kind]} · ejemplos:`)

      for (const sample of item.samples) {
        lines.push(`  ${sample}`)
      }
    }
  }

  lines.push(
    '',
    report.failingKinds.length === 0
      ? 'SIN DIFERENCIAS: el gate, la cobertura y las excepciones del servidor son iguales a los del navegador.'
      : `DIFERENCIAS A REVISAR: ${report.failingKinds.map((kind) => KIND_LABELS[kind]).join('; ')}`,
  )

  return lines.join('\n')
}
