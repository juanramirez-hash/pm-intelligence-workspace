// PR-001C: "Calidad de producto" served by the server.
//
// GET /api/data-quality/products           the gate, the 4 indicators, the cards of coverage, the causes and a PAGE of the exceptions
// GET /api/data-quality/products/export    EVERY exception (up to the maximum of an Excel), with its columns
//
// Same access as the Data Center (team-wide scope and write access: admin and manager), mounted behind requireDataImportAccess in
// registerBusinessRoutes.js. The whole sales are measured (not scoped by brand): the gate is about the dataset.
//
// The reconciliation is the one cascade of identity (productQualityService.js, no copy). The rules (gate, causes, groups) are in
// productQualityRules.js. Cost (SEC-003D): the profit of an exception is only sent with cost access to every brand; without it the
// column is not even in the file and `costHidden` is true.

import { Router } from 'express'

import {
  resolveCostScope,
} from '../middleware/requireBrandScope.js'

import {
  handleRouteError,
  httpError,
  pageInteger,
} from '../services/actionValidation.js'

import {
  PRODUCT_QUALITY_NOTES,
  PRODUCT_QUALITY_RULES,
  QUALITY_REASONS,
  assembleExceptionPage,
  qualityExportColumns,
  qualityExportRow,
} from '../services/productQualityRules.js'

import {
  loadProductQuality,
} from '../services/productQualityService.js'

const MAX_REASON_LENGTH = 60

function resolveReason(value) {
  if (value === undefined || value === '') {
    return ''
  }

  if (typeof value !== 'string' || value.length > MAX_REASON_LENGTH || !QUALITY_REASONS.some((item) => item.reason === value)) {
    throw httpError(400, 'reason inválido')
  }

  return value
}

/** Only with cost access to every brand: the users of this route have team-wide scope, so it is "all" or "none". */
const costVisibleOf = (costScope) => costScope.mode === 'all'

/** The named constants of the rules, so the screen shows them and never repeats a number. */
const rulesOf = () => ({
  gate: PRODUCT_QUALITY_RULES.gate,
  reasons: QUALITY_REASONS,
  exportMaxRows: PRODUCT_QUALITY_RULES.exportMaxRows,
})

export function createProductQualityRouter(pool) {
  const router = Router()

  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })

  router.get('/', async (req, res) => {
    try {
      const reason = resolveReason(req.query.reason)
      const limit = pageInteger(req.query.limit, PRODUCT_QUALITY_RULES.pageLimit.default, PRODUCT_QUALITY_RULES.pageLimit.max, 1)
      const offset = pageInteger(req.query.offset, 0, 1000000)
      const costScope = resolveCostScope(req.authUser)
      const { report, sources } = await loadProductQuality(pool, costScope)
      const costVisible = costVisibleOf(costScope)
      const page = assembleExceptionPage(report.issues, { reason, limit, offset })

      return res.json({
        ok: true,
        rulesVersion: PRODUCT_QUALITY_RULES.version,
        rules: rulesOf(),
        notes: PRODUCT_QUALITY_NOTES,
        sources,
        // No sales loaded = no diagnosis (the screen explains it, never invents numbers).
        reason: report.totals.rows === 0 ? 'no-sales-data' : undefined,
        costHidden: !costVisible,
        status: report.status,
        statusLabel: report.statusLabel,
        totals: report.totals,
        coverage: report.coverage,
        kpis: report.kpis,
        cards: report.cards,
        reasons: report.reasons,
        exceptions: {
          ...page,
          reason,
          rows: page.rows.map((issue) => ({ ...issue, grossProfit: costVisible ? issue.grossProfit : null })),
        },
      })
    } catch (error) {
      return handleRouteError(res, error, 'No se pudo consultar la calidad de producto')
    }
  })

  // "Descargar Excel": the whole list (the cause filter included), up to the maximum of an Excel.
  router.get('/export', async (req, res) => {
    try {
      const reason = resolveReason(req.query.reason)
      const costScope = resolveCostScope(req.authUser)
      const { report, sources } = await loadProductQuality(pool, costScope)
      const costVisible = costVisibleOf(costScope)
      const filtered = reason === '' ? report.issues : report.issues.filter((issue) => issue.reason === reason)
      const rows = filtered.slice(0, PRODUCT_QUALITY_RULES.exportMaxRows)

      return res.json({
        ok: true,
        rulesVersion: PRODUCT_QUALITY_RULES.version,
        sources,
        reason,
        costHidden: !costVisible,
        maxRows: PRODUCT_QUALITY_RULES.exportMaxRows,
        truncated: filtered.length > PRODUCT_QUALITY_RULES.exportMaxRows,
        total: rows.length,
        columns: qualityExportColumns({ costVisible }),
        rows: rows.map((issue) => qualityExportRow(issue, { costVisible })),
      })
    } catch (error) {
      return handleRouteError(res, error, 'No se pudo preparar la descarga de excepciones')
    }
  })

  return router
}
