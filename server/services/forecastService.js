// MB-002: SQL reads and assembly of the month close (forecastRules.js). One
// service for Mi día, the brand page and /forecast, so the three show the same
// number.
//
// Every query is a builder returning { sql, params } (like brandsService.js) so
// the tests and the EXPLAIN script use the very same SQL. Brands and dates go as
// parameters.

import {
  costVisibleForBrand,
  costVisibleForPortfolio,
} from './brandRules.js'

import {
  FORECAST_RULES,
  computeClose,
  confidenceLevel,
  confidenceScore,
  coefficientOfVariation,
  pipelineContribution,
  scenarioSpread,
  sumComponents,
} from './forecastRules.js'

import {
  monthEnd,
  shiftMonth,
} from './metricPeriods.js'

import {
  resolvePeriodWindow,
} from './myDayRules.js'

import {
  buildStockAlerts,
  calendarDaysBetween,
  localDateKey,
  resolveInventoryCoverage,
  resolveSalesWindow,
  MY_DAY_AVAILABILITY_RULES,
} from './myDayAvailabilityRules.js'

import {
  loadInventoryCoverage,
  loadInventoryItemRecords,
  loadInventoryItems,
  loadItemSales,
  loadLatestImports,
} from './myDayAvailabilityService.js'

import {
  loadBrandLabels,
  loadTargets,
} from './myDayService.js'

import {
  projectInLatestImportSql,
} from './projectsLatestImport.js'

const toNumber = (value) => {
  const parsed = Number(value)

  return Number.isFinite(parsed) ? parsed : 0
}

// -- SQL building blocks ---------------------------------------------------------

/** Same normalization as the reconciliation (document numbers). */
export const normalized = (column) =>
  `REGEXP_REPLACE(UPPER(BTRIM(COALESCE(${column}, ''))), '[[:space:]]+', ' ', 'g')`

/**
 * The project billing documents that count as project sales: the active (not
 * voided) documents whose number belongs to ONE active document. Two active
 * documents with the same number are a conflict and stay transactional. Same
 * rules as projectBillingReconciliationReadService.js and the client
 * reconciliation (a project document is "matched" when it exists in sales).
 */
export const PROJECT_DOCUMENTS_CTE = `
  billing_lines AS (
    SELECT project_id, billing_date, is_voided, line_key,
           CASE WHEN NULLIF(BTRIM(internal_id), '') IS NOT NULL
                THEN internal_id
                ELSE ${normalized('document_number')}
           END AS document_id,
           ${normalized('document_number')} AS document_number
      FROM project_billings
  ),
  billing_documents AS (
    SELECT document_id,
           (ARRAY_AGG(project_id ORDER BY billing_date, document_number, line_key))[1] AS project_id,
           (ARRAY_AGG(document_number ORDER BY billing_date, document_number, line_key))[1] AS document_number,
           (ARRAY_AGG(billing_date ORDER BY billing_date, document_number, line_key))[1] AS billing_date,
           BOOL_OR(is_voided) AS is_voided
      FROM billing_lines
     GROUP BY document_id
  ),
  active_documents AS (
    SELECT * FROM billing_documents WHERE NOT is_voided AND document_number <> ''
  ),
  project_documents AS (
    SELECT document_number, project_id, billing_date
      FROM active_documents
     WHERE document_number IN (
             SELECT document_number FROM active_documents
              GROUP BY document_number HAVING COUNT(*) = 1)
  )`

// -- Sales of the month split in transactional and project -------------------------

/**
 * Sales by period and brand between two dates, with the part that belongs to
 * project documents. The window starts at the oldest closed period read for the
 * confidence and ends at the data cutoff.
 */
export function projectSplitQuery(from, to, brandKeys) {
  return {
    sql: `WITH ${PROJECT_DOCUMENTS_CTE},
          sales AS (
            SELECT f.period_id, brand_key(f.brand) AS brand_key,
                   f.revenue, f.gross_profit,
                   ${normalized('f.document_number')} AS document_number
              FROM sales_facts f
             WHERE f.sale_date BETWEEN $1::DATE AND $2::DATE
               AND brand_key(f.brand) = ANY($3::TEXT[])
          )
          SELECT s.period_id, s.brand_key,
                 SUM(s.revenue) AS revenue,
                 SUM(s.gross_profit) AS gross_profit,
                 COALESCE(SUM(s.revenue) FILTER (WHERE d.document_number IS NOT NULL), 0) AS project_revenue,
                 COALESCE(SUM(s.gross_profit) FILTER (WHERE d.document_number IS NOT NULL), 0) AS project_gross_profit
            FROM sales s
            LEFT JOIN project_documents d
              ON d.document_number = s.document_number AND s.document_number <> ''
           GROUP BY s.period_id, s.brand_key`,
    params: [from, to, brandKeys],
  }
}

export async function loadProjectSplit(pool, from, to, brandKeys) {
  const { sql, params } = projectSplitQuery(from, to, brandKeys)

  return (await pool.query(sql, params)).rows.map((row) => ({
    periodId: row.period_id,
    brandKey: row.brand_key,
    revenue: toNumber(row.revenue),
    grossProfit: toNumber(row.gross_profit),
    projectRevenue: toNumber(row.project_revenue),
    projectGrossProfit: toNumber(row.project_gross_profit),
  }))
}

// -- Verification of the split against the reconciliation of the server -----------------

/**
 * Totals of the month with NO brand filter, on the very same basis as the
 * existing reconciliation (projectBillingReconciliationReadService.js): the
 * project sales are the sales lines of the period (period_id) of the project
 * documents. It also tells how much of it is unbranded and how much is dated
 * after a cutoff, so a difference with the reconciliation can be explained
 * (cutoff, brand or criterion of the document). Diagnostic only.
 */
export function projectSplitTotalsQuery(period, from, to, cutoff) {
  return {
    sql: `WITH ${PROJECT_DOCUMENTS_CTE},
          sales AS (
            SELECT f.sale_date, f.period_id, brand_key(f.brand) AS brand_key, f.revenue,
                   ${normalized('f.document_number')} AS document_number
              FROM sales_facts f
             WHERE f.period_id = $1 OR f.sale_date BETWEEN $2::DATE AND $3::DATE
          ),
          tagged AS (
            SELECT s.*, (d.document_number IS NOT NULL AND s.document_number <> '') AS is_project
              FROM sales s
              LEFT JOIN project_documents d ON d.document_number = s.document_number
          )
          SELECT COALESCE(SUM(revenue) FILTER (WHERE period_id = $1), 0) AS revenue_by_period,
                 COALESCE(SUM(revenue) FILTER (WHERE is_project AND period_id = $1), 0) AS project_by_period,
                 COALESCE(SUM(revenue) FILTER (WHERE is_project AND period_id = $1 AND brand_key IS NULL), 0) AS project_unbranded,
                 COALESCE(SUM(revenue) FILTER (WHERE is_project AND period_id = $1 AND sale_date <= $4::DATE), 0) AS project_to_cutoff,
                 COALESCE(SUM(revenue) FILTER (WHERE is_project AND period_id = $1 AND sale_date > $4::DATE), 0) AS project_after_cutoff,
                 COALESCE(SUM(revenue) FILTER (WHERE is_project AND sale_date BETWEEN $2::DATE AND $3::DATE), 0) AS project_by_dates,
                 COALESCE(SUM(revenue) FILTER (WHERE period_id = $1 AND NOT (sale_date BETWEEN $2::DATE AND $3::DATE)), 0) AS revenue_period_outside_dates
            FROM tagged`,
    params: [period, from, to, cutoff],
  }
}

export async function loadProjectSplitTotals(pool, period, from, to, cutoff) {
  const { sql, params } = projectSplitTotalsQuery(period, from, to, cutoff)
  const [row] = (await pool.query(sql, params)).rows

  return {
    revenueByPeriod: toNumber(row?.revenue_by_period),
    projectByPeriod: toNumber(row?.project_by_period),
    projectUnbranded: toNumber(row?.project_unbranded),
    projectToCutoff: toNumber(row?.project_to_cutoff),
    projectAfterCutoff: toNumber(row?.project_after_cutoff),
    projectByDates: toNumber(row?.project_by_dates),
    revenuePeriodOutsideDates: toNumber(row?.revenue_period_outside_dates),
  }
}

/**
 * Project documents that have a sales document, on the whole data: the number
 * to compare with matchedBillingDocuments of the existing reconciliation (the
 * same criterion of document). Heavy: diagnostic only.
 */
export function matchedProjectDocumentsQuery() {
  return {
    sql: `WITH ${PROJECT_DOCUMENTS_CTE},
          sales_documents AS (
            SELECT DISTINCT ${normalized('f.document_number')} AS document_number
              FROM sales_facts f
          )
          SELECT COUNT(*) AS matched
            FROM project_documents d
            JOIN sales_documents s ON s.document_number = d.document_number`,
    params: [],
  }
}

export async function loadMatchedProjectDocuments(pool) {
  const { sql } = matchedProjectDocumentsQuery()

  return toNumber((await pool.query(sql)).rows[0]?.matched)
}

/** Periods with sales (the dataset): history, consecutive months, seasonal reference. */
export function datasetPeriodsQuery() {
  return {
    sql: 'SELECT DISTINCT period_id FROM brand_period_metrics ORDER BY period_id',
    params: [],
  }
}

export async function loadDatasetPeriods(pool) {
  const { sql } = datasetPeriodsQuery()

  return (await pool.query(sql)).rows.map((row) => row.period_id)
}

// -- Pipeline -----------------------------------------------------------------------------

/**
 * Projects of stages 03-06 billing inside the month, not repeated. The brand is
 * the primary brand of the project; a project without one only counts in the
 * portfolio when includeUnattributed (view "Todas").
 *
 * PRJ-001A (Juan): ONLY the projects of the LATEST projects load. A project that is no
 * longer in the file keeps its last stage and date but left the report (billed,
 * cancelled or filtered out): it does not weigh in the close (projectsLatestImport.js).
 */
export function pipelineProjectsQuery(from, to, brandKeys, includeUnattributed) {
  return {
    sql: `SELECT p.project_id, p.name, p.primary_brand,
                 brand_key(p.primary_brand) AS brand_key,
                 p.status_code, p.status_label, p.forecast_stage,
                 p.closing_probability, p.estimated_billing_date::TEXT AS estimated_billing_date,
                 p.currency, p.amount_to_close, p.customer_name
            FROM projects p
           WHERE p.forecast_stage IN ('mature', 'potential')
             AND NOT p.is_duplicate
             AND ${projectInLatestImportSql('p')}
             AND p.estimated_billing_date BETWEEN $1::DATE AND $2::DATE
             AND (brand_key(p.primary_brand) = ANY($3::TEXT[])
                  OR ($4::BOOLEAN AND brand_key(p.primary_brand) IS NULL))`,
    params: [from, to, brandKeys, includeUnattributed],
  }
}

export async function loadPipelineProjects(pool, from, to, brandKeys, includeUnattributed) {
  const { sql, params } = pipelineProjectsQuery(from, to, brandKeys, includeUnattributed)

  return (await pool.query(sql, params)).rows.map((row) => ({
    projectId: row.project_id,
    name: row.name,
    brandLabel: row.primary_brand ?? null,
    brandKey: row.brand_key ?? null,
    statusCode: row.status_code,
    statusLabel: row.status_label,
    stage: row.forecast_stage,
    closingProbability: row.closing_probability === null ? null : Number(row.closing_probability),
    estimatedBillingDate: row.estimated_billing_date,
    currency: row.currency ? String(row.currency).trim().toUpperCase() : null,
    amountToClose: row.amount_to_close === null ? null : Number(row.amount_to_close),
    customerName: row.customer_name ?? null,
  }))
}

/**
 * MXN billed by each project (matched project documents) dated AFTER the last
 * projects import. That revenue is already in the real sales, so it is taken
 * out of the pipeline of the project.
 *
 * Narrowed (runs on every "Mi día" load): it only reads the billing lines of the
 * given projects (05-06 of the month, of the scope) dated after the import, the
 * other lines of the same document numbers (to know if the document is voided or
 * repeated) and the sales lines of those numbers, all by the raw document_number
 * (indexed). The rule is the same as PROJECT_DOCUMENTS_CTE; the only difference
 * is that the numbers are looked up by their raw text (not normalized), see
 * billedAfterImportExactQuery.
 */
export function billedAfterImportQuery(importDate, cutoff, projectIds) {
  return {
    sql: `WITH candidate_numbers AS (
            SELECT DISTINCT document_number
              FROM project_billings
             WHERE project_id = ANY($3::TEXT[])
               AND billing_date > $1::DATE
               AND NULLIF(BTRIM(document_number), '') IS NOT NULL
          ),
          billing_lines AS (
            SELECT b.project_id, b.billing_date, b.is_voided, b.line_key,
                   CASE WHEN NULLIF(BTRIM(b.internal_id), '') IS NOT NULL
                        THEN b.internal_id
                        ELSE ${normalized('b.document_number')}
                   END AS document_id,
                   ${normalized('b.document_number')} AS document_number
              FROM project_billings b
             WHERE b.document_number IN (SELECT document_number FROM candidate_numbers)
          ),
          billing_documents AS (
            SELECT document_id,
                   (ARRAY_AGG(project_id ORDER BY billing_date, document_number, line_key))[1] AS project_id,
                   (ARRAY_AGG(document_number ORDER BY billing_date, document_number, line_key))[1] AS document_number,
                   (ARRAY_AGG(billing_date ORDER BY billing_date, document_number, line_key))[1] AS billing_date,
                   BOOL_OR(is_voided) AS is_voided
              FROM billing_lines
             GROUP BY document_id
          ),
          active_documents AS (
            SELECT * FROM billing_documents WHERE NOT is_voided AND document_number <> ''
          ),
          project_documents AS (
            SELECT document_number, project_id, billing_date
              FROM active_documents
             WHERE document_number IN (
                     SELECT document_number FROM active_documents
                      GROUP BY document_number HAVING COUNT(*) = 1)
               AND project_id = ANY($3::TEXT[])
               AND billing_date > $1::DATE
          ),
          sales AS (
            SELECT ${normalized('f.document_number')} AS document_number, f.revenue
              FROM sales_facts f
             WHERE f.sale_date BETWEEN $1::DATE AND $2::DATE
               AND f.document_number IN (SELECT document_number FROM candidate_numbers)
          )
          SELECT d.project_id, SUM(s.revenue) AS billed
            FROM project_documents d
            JOIN sales s ON s.document_number = d.document_number
           GROUP BY d.project_id`,
    params: [importDate, cutoff, projectIds],
  }
}

/**
 * The same figure on the whole tables (the rule without the narrowing).
 * Diagnostic only: simulateForecast.js compares it with billedAfterImportQuery.
 */
export function billedAfterImportExactQuery(importDate, cutoff, projectIds) {
  return {
    sql: `WITH ${PROJECT_DOCUMENTS_CTE},
          sales AS (
            SELECT ${normalized('f.document_number')} AS document_number, f.revenue
              FROM sales_facts f
             WHERE f.sale_date BETWEEN $1::DATE AND $2::DATE
          )
          SELECT d.project_id, SUM(s.revenue) AS billed
            FROM project_documents d
            JOIN sales s ON s.document_number = d.document_number
           WHERE d.billing_date > $1::DATE
             AND d.project_id = ANY($3::TEXT[])
           GROUP BY d.project_id`,
    params: [importDate, cutoff, projectIds],
  }
}

export async function loadBilledAfterImport(pool, importDate, cutoff, projectIds) {
  if (projectIds.length === 0 || !importDate) {
    return new Map()
  }

  const { sql, params } = billedAfterImportQuery(importDate, cutoff, projectIds)

  return new Map(
    (await pool.query(sql, params)).rows.map((row) => [row.project_id, toNumber(row.billed)]),
  )
}

/** currency -> MXN of the billing period; MXN needs no row. */
export function exchangeRatesQuery(period) {
  return {
    sql: `SELECT source_currency, rate
            FROM exchange_rates
           WHERE period_id = $1 AND target_currency = 'MXN'`,
    params: [period],
  }
}

export async function loadExchangeRates(pool, period) {
  const { sql, params } = exchangeRatesQuery(period)
  const rates = new Map([['MXN', 1]])

  for (const row of (await pool.query(sql, params)).rows) {
    const rate = Number(row.rate)

    if (Number.isFinite(rate) && rate > 0) {
      rates.set(String(row.source_currency).trim().toUpperCase(), rate)
    }
  }

  return rates
}

// -- Quality: project invoices that do not reconcile ---------------------------------------

/**
 * Project billing documents of the month that are in conflict (two active
 * documents with the same number), have no sales document before the cutoff or
 * are after it. Only a notice: they are neither added nor subtracted. The sales
 * documents are looked for from a month before the billing month to the
 * cutoff.
 */
export function unmatchedDocumentsQuery(from, to, salesFrom, cutoff, brandKeys, includeUnattributed) {
  return {
    sql: `WITH ${PROJECT_DOCUMENTS_CTE},
          counts AS (
            SELECT document_number, COUNT(*) AS active_count
              FROM active_documents GROUP BY document_number
          ),
          month_documents AS (
            SELECT a.document_number, a.billing_date, c.active_count
              FROM active_documents a
              JOIN counts c ON c.document_number = a.document_number
              LEFT JOIN projects p ON p.project_id = a.project_id
             WHERE a.billing_date BETWEEN $1::DATE AND $2::DATE
               AND (brand_key(p.primary_brand) = ANY($5::TEXT[])
                    OR ($6::BOOLEAN AND brand_key(p.primary_brand) IS NULL))
          ),
          sales_documents AS (
            SELECT DISTINCT ${normalized('f.document_number')} AS document_number
              FROM sales_facts f
             WHERE f.sale_date BETWEEN $3::DATE AND $4::DATE
          )
          SELECT COUNT(*) FILTER (WHERE m.active_count > 1) AS conflict,
                 COUNT(*) FILTER (WHERE m.active_count = 1 AND s.document_number IS NULL
                                    AND m.billing_date > $4::DATE) AS pending_cutoff,
                 COUNT(*) FILTER (WHERE m.active_count = 1 AND s.document_number IS NULL
                                    AND m.billing_date <= $4::DATE) AS missing_sales
            FROM month_documents m
            LEFT JOIN sales_documents s ON s.document_number = m.document_number`,
    params: [from, to, salesFrom, cutoff, brandKeys, includeUnattributed],
  }
}

export async function loadUnmatchedDocuments(pool, from, to, salesFrom, cutoff, brandKeys, includeUnattributed) {
  const { sql, params } = unmatchedDocumentsQuery(from, to, salesFrom, cutoff, brandKeys, includeUnattributed)
  const [row] = (await pool.query(sql, params)).rows

  return {
    conflict: toNumber(row?.conflict),
    pendingCutoff: toNumber(row?.pending_cutoff),
    missingSales: toNumber(row?.missing_sales),
  }
}

// -- Out of stock with demand ---------------------------------------------------------------------

/**
 * DE LINEA articles with no stock (Mi día definition) that sold units in the
 * last 3 months, by brand. counts null = no inventory loaded (missing, not 0).
 */
export async function loadOutOfStockWithDemand(pool, brandKeys, cutoff) {
  const imports = await loadLatestImports(pool, ['inventory'])
  const inventoryImport = imports.get('inventory') ?? null

  if (!inventoryImport) {
    return { counts: null, reason: 'no-inventory-data' }
  }

  const { coverage, hasCatalogStatus } = resolveInventoryCoverage(
    await loadInventoryCoverage(pool, inventoryImport.importId),
  )

  if (!hasCatalogStatus) {
    return { counts: null, reason: 'catalog-status-missing' }
  }

  const items = await (coverage.source === 'items' ? loadInventoryItemRecords : loadInventoryItems)(
    pool,
    inventoryImport.importId,
    brandKeys,
  )
  const window = resolveSalesWindow(cutoff)
  const itemKeys = items
    .filter((item) => item.catalogStatus === MY_DAY_AVAILABILITY_RULES.catalogStatus)
    .map((item) => item.itemKey)
  const salesByItem = await loadItemSales(pool, itemKeys, window)
  const { outOfStock } = buildStockAlerts({
    items,
    salesByItem,
    linesByItem: new Map(),
    window,
    cutoff,
  })
  const counts = new Map()

  for (const row of outOfStock) {
    // Demand: net units sold in the window > 0.
    if (row.netUnits > 0 && row.brandKey) {
      counts.set(row.brandKey, (counts.get(row.brandKey) ?? 0) + 1)
    }
  }

  return { counts, reason: null }
}

// -- Assembly (pure) ----------------------------------------------------------------------------------

const sumBy = (items, pick) => items.reduce((total, item) => total + pick(item), 0)

// Contributions with a convertible amount (the raw pipeline of the month).
const PIPELINE_STATUSES = new Set(['included', 'no-remaining-days', 'no-projects-import'])

/** Closed periods before `period` (the last N of the dataset) and the facts of the spread. */
export function resolveHistory(period, datasetPeriods, rules = FORECAST_RULES) {
  const before = datasetPeriods.filter((candidate) => candidate < period)
  const lookback = before.slice(-rules.lookbackPeriods)
  let consecutive = true

  for (let index = 1; index < datasetPeriods.length; index += 1) {
    if (shiftMonth(datasetPeriods[index - 1], 1) !== datasetPeriods[index]) {
      consecutive = false
    }
  }

  return {
    lookback,
    consecutive,
    hasSeasonalReference: datasetPeriods.includes(shiftMonth(period, -12)),
  }
}

function projectRows({ projects, rates, billed, closing, pipelineAllowed, includeUnattributed, brandKeys, labels, rules }) {
  const inScope = (project) =>
    project.brandKey === null ? includeUnattributed : brandKeys.includes(project.brandKey)

  return projects
    .filter(inScope)
    .map((project) => {
      const mature = rules.matureStatusCodes.includes(project.statusCode)
      const rate = project.currency ? rates.get(project.currency) ?? null : null
      const billedAfterImport = billed.get(project.projectId) ?? 0
      const base = {
        projectId: project.projectId,
        name: project.name,
        brandKey: project.brandKey,
        brandLabel: project.brandKey ? labels.get(project.brandKey) ?? project.brandLabel ?? project.brandKey : null,
        statusCode: project.statusCode,
        statusLabel: project.statusLabel,
        stage: project.stage,
        customerName: project.customerName,
        estimatedBillingDate: project.estimatedBillingDate,
        currency: project.currency,
        amountToClose: project.amountToClose,
        exchangeRate: rate,
        // Informative: the close uses the fixed probability of the stage.
        closingProbability: project.closingProbability,
      }

      if (!mature) {
        return {
          ...base,
          entersClose: false,
          contribution: 'opportunity',
          amountMxn: rate !== null && project.amountToClose > 0 ? project.amountToClose * rate : null,
          stageProbability: null,
          billedAfterImportMxn: null,
          netMxn: null,
          weightedMxn: null,
        }
      }

      const contribution = pipelineContribution({
        amountToClose: project.amountToClose,
        rate,
        billedAfterImport,
        statusCode: project.statusCode,
      }, rules)
      const entersClose = contribution.status === 'included' && closing && pipelineAllowed
      // A project without currency cannot be converted: it is reported apart
      // from a missing rate.
      const status = !project.currency && contribution.status === 'missing-rate'
        ? 'missing-currency'
        : contribution.status

      return {
        ...base,
        entersClose,
        contribution: status === 'included'
          ? (!pipelineAllowed ? 'no-projects-import' : !closing ? 'no-remaining-days' : 'included')
          : status,
        amountMxn: contribution.amountMxn,
        stageProbability: contribution.probability,
        billedAfterImportMxn: contribution.billedMxn,
        netMxn: contribution.netMxn,
        weightedMxn: entersClose ? contribution.weightedMxn : 0,
      }
    })
}

/**
 * The month close of every brand, the portfolio, the projects and the quality
 * line, from already loaded facts.
 */
export function assembleForecast({
  period,
  window,
  dataCutoff,
  brandKeys,
  includeUnattributed = false,
  allBrands = false,
  labels = new Map(),
  targets = new Map(),
  splitRows = [],
  datasetPeriods = [],
  projects = [],
  rates = new Map([['MXN', 1]]),
  billed = new Map(),
  projectsImport = null,
  documents = null,
  outOfStock = { counts: null, reason: 'no-inventory-data' },
  costScope = { mode: 'none' },
  now = new Date(),
  rules = FORECAST_RULES,
}) {
  const closing = window.periodStatus === 'open' && window.workingDays.remaining > 0
  const closed = !closing
  const history = resolveHistory(period, datasetPeriods, rules)
  const lookback = new Set(history.lookback)
  const current = splitRows.filter((row) => row.periodId === period)
  const pastRows = splitRows.filter((row) => lookback.has(row.periodId))
  // Without a projects import the billed-after-import rule cannot be applied:
  // the pipeline is not added.
  const pipelineAllowed = projectsImport !== null
  const rows = projectRows({ projects, rates, billed, closing, pipelineAllowed, includeUnattributed, brandKeys, labels, rules })
  const matureRows = rows.filter((row) => row.contribution !== 'opportunity')

  const seriesOf = (keys) => history.lookback.map((periodId) =>
    sumBy(
      pastRows.filter((row) => row.periodId === periodId && keys.includes(row.brandKey)),
      (row) => row.revenue - row.projectRevenue,
    ))
  const spreadOf = (keys) => {
    const variation = coefficientOfVariation(seriesOf(keys))
    const score = confidenceScore({
      historyPeriods: history.lookback.length,
      consecutive: history.consecutive,
      elapsed: window.workingDays.elapsed,
      total: window.workingDays.total,
      hasSeasonalReference: history.hasSeasonalReference,
      variation,
    }, rules)
    const level = confidenceLevel(score, rules)

    return { confidence: { score, level }, spread: scenarioSpread({ closed, level, variation }, rules), variation }
  }

  const brands = brandKeys.map((brandKey) => {
    const mine = current.filter((row) => row.brandKey === brandKey)
    const revenue = sumBy(mine, (row) => row.revenue)
    const projectRevenue = sumBy(mine, (row) => row.projectRevenue)
    const grossProfit = sumBy(mine, (row) => row.grossProfit)
    const projectGrossProfit = sumBy(mine, (row) => row.projectGrossProfit)
    const brandProjects = matureRows.filter((row) => row.brandKey === brandKey)
    const target = targets.get(brandKey)?.revenue ?? null
    const { confidence, spread } = spreadOf([brandKey])
    const pipeline = {
      raw: sumBy(brandProjects, (row) => (PIPELINE_STATUSES.has(row.contribution) ? row.netMxn : 0)),
      weighted: sumBy(brandProjects, (row) => row.weightedMxn ?? 0),
    }
    const close = computeClose({
      actual: {
        transactional: revenue - projectRevenue,
        project: projectRevenue,
        transactionalGrossProfit: grossProfit - projectGrossProfit,
        projectGrossProfit,
      },
      workingDays: window.workingDays,
      periodStatus: window.periodStatus,
      pipeline,
      target,
      spread,
    })
    const costVisible = costVisibleForBrand(costScope, brandKey)

    return {
      brandKey,
      brandLabel: labels.get(brandKey) ?? brandKey,
      target,
      ...close,
      confidence,
      grossProfit: costVisible ? close.grossProfit : null,
      costHidden: !costVisible,
      outOfStockWithDemand: outOfStock.counts ? outOfStock.counts.get(brandKey) ?? 0 : null,
      // Sales or quota in the month: the brands the page lists.
      hasActivity: close.revenue !== 0 || (target ?? 0) > 0,
      _transactionalGrossProfit: grossProfit - projectGrossProfit,
      _projectGrossProfit: projectGrossProfit,
    }
  })

  // Portfolio = sum of its brands (the close is linear in its components) plus
  // the pipeline of projects without a brand when the view is "Todas".
  const unattributed = includeUnattributed
    ? matureRows.filter((row) => row.brandKey === null)
    : []
  const totals = sumComponents(brands)
  const unattributedWeighted = sumBy(unattributed, (row) => row.weightedMxn ?? 0)
  const unattributedRaw = sumBy(unattributed, (row) => (PIPELINE_STATUSES.has(row.contribution) ? row.netMxn : 0))
  const portfolioTarget = brands.some((brand) => brand.target !== null)
    ? sumBy(brands, (brand) => brand.target ?? 0)
    : null
  const portfolioSpread = spreadOf(brandKeys)
  const portfolioClose = computeClose({
    actual: {
      ...totals.actual,
      transactionalGrossProfit: sumBy(brands, (brand) => brand._transactionalGrossProfit),
      projectGrossProfit: sumBy(brands, (brand) => brand._projectGrossProfit),
    },
    workingDays: window.workingDays,
    periodStatus: window.periodStatus,
    pipeline: {
      raw: totals.pipeline.raw + unattributedRaw,
      weighted: totals.pipeline.weighted + unattributedWeighted,
    },
    target: portfolioTarget,
    spread: portfolioSpread.spread,
  })
  const portfolioCostVisible = costVisibleForPortfolio(costScope, allBrands ? null : brandKeys)
  const portfolio = {
    ...portfolioClose,
    brands: brands.length,
    target: portfolioTarget,
    confidence: portfolioSpread.confidence,
    grossProfit: portfolioCostVisible ? portfolioClose.grossProfit : null,
    costHidden: !portfolioCostVisible,
    outOfStockWithDemand: outOfStock.counts
      ? sumBy(brands, (brand) => brand.outOfStockWithDemand ?? 0)
      : null,
  }

  const included = rows.filter((row) => row.contribution !== 'opportunity')
  const opportunity = rows.filter((row) => row.contribution === 'opportunity')
  const byAmount = (left, right) =>
    (right.amountMxn ?? right.amountToClose ?? 0) - (left.amountMxn ?? left.amountToClose ?? 0) ||
    String(left.projectId).localeCompare(String(right.projectId))

  const projectTotals = {
    included: included.filter((row) => row.entersClose).length,
    rawMxn: sumBy(included, (row) => (row.entersClose ? row.netMxn : 0)),
    weightedMxn: sumBy(included, (row) => row.weightedMxn ?? 0),
    opportunityProjects: opportunity.length,
    opportunityMxn: sumBy(opportunity, (row) => row.amountMxn ?? 0),
  }

  const quality = buildQuality({ included, projectsImport, documents, rules, now })

  return {
    period,
    periodStatus: window.periodStatus,
    dataCutoff,
    methodology: rules.version,
    workingDays: window.workingDays,
    calendarMissingYears: window.calendarMissingYears ?? [],
    portfolio,
    // Brands with sales or quota in the month, by gap (the largest first).
    brands: brands
      .filter((brand) => brand.hasActivity)
      .sort((left, right) =>
        (right.gap ?? -1) - (left.gap ?? -1) ||
        right.revenue - left.revenue ||
        left.brandLabel.localeCompare(right.brandLabel, 'es-MX'))
      .map(({ _transactionalGrossProfit, _projectGrossProfit, ...brand }) => brand),
    // Every brand asked for (Mi día reads its own).
    byBrand: new Map(brands.map(({ _transactionalGrossProfit, _projectGrossProfit, ...brand }) => [brand.brandKey, brand])),
    projects: {
      included: included.sort(byAmount),
      opportunity: opportunity.sort(byAmount),
      totals: projectTotals,
    },
    outOfStock: { reason: outOfStock.reason },
    quality,
    rules: {
      version: rules.version,
      stageProbabilities: rules.stageProbabilities,
      projectsStaleAfterDays: rules.projectsStaleAfterDays,
      notes: rules.notes,
    },
  }
}

/** The quality line: only what changes the number, with its counts. */
export function buildQuality({ included, projectsImport, documents, rules = FORECAST_RULES, now = new Date() }) {
  const items = []

  if (!projectsImport) {
    items.push({ code: 'no-projects-import', count: null, message: 'No hay una carga de proyectos: los proyectos por facturar no se suman al cierre.' })
  } else {
    const daysSince = calendarDaysBetween(
      localDateKey(projectsImport.uploadedAt, MY_DAY_AVAILABILITY_RULES.freshness.timeZone),
      localDateKey(now, MY_DAY_AVAILABILITY_RULES.freshness.timeZone),
    )

    if (daysSince !== null && daysSince > rules.projectsStaleAfterDays) {
      items.push({
        code: 'projects-stale',
        count: daysSince,
        message: `La última carga de proyectos tiene ${daysSince} días: los proyectos por facturar pueden estar desactualizados.`,
      })
    }
  }

  const missingCurrency = included.filter((row) => row.contribution === 'missing-currency')
  const missingRate = included.filter((row) => row.contribution === 'missing-rate')

  if (missingRate.length > 0) {
    const currencies = [...new Set(missingRate.map((row) => row.currency).filter(Boolean))]

    items.push({
      code: 'missing-exchange-rate',
      count: missingRate.length,
      message: `${missingRate.length} ${missingRate.length === 1 ? 'proyecto' : 'proyectos'} 05–06 del mes sin tipo de cambio${currencies.length > 0 ? ` (${currencies.join(', ')}→MXN)` : ''}: no se ${missingRate.length === 1 ? 'suma' : 'suman'} al cierre.`,
    })
  }

  if (missingCurrency.length > 0) {
    items.push({
      code: 'missing-currency',
      count: missingCurrency.length,
      message: `${missingCurrency.length} ${missingCurrency.length === 1 ? 'proyecto' : 'proyectos'} 05–06 del mes sin moneda: no se ${missingCurrency.length === 1 ? 'suma' : 'suman'} al cierre.`,
    })
  }

  const unmatched = documents
    ? documents.conflict + documents.pendingCutoff + documents.missingSales
    : 0

  if (unmatched > 0) {
    items.push({
      code: 'unmatched-project-documents',
      count: unmatched,
      message: `${unmatched} ${unmatched === 1 ? 'factura de proyecto' : 'facturas de proyecto'} del mes sin conciliar con ventas o en conflicto: no se suman ni se restan.`,
      detail: documents,
    })
  }

  return {
    affectsClose: items.length > 0,
    items,
    link: { label: 'Centro de datos', path: '/data-center' },
  }
}

// -- Orchestration ------------------------------------------------------------------------------------

/**
 * Loads what the close needs and assembles it.
 *
 * brandKeys: the brands of the view (Mi día / Todas). includeUnattributed:
 * projects without a primary brand count in the portfolio (view "Todas").
 * allBrands: the portfolio is every brand (cost scope check).
 */
export async function computeForecast({
  pool,
  period,
  dataCutoff,
  calendar,
  brandKeys,
  includeUnattributed = false,
  allBrands = false,
  costScope,
  now = new Date(),
  rules = FORECAST_RULES,
}) {
  const window = resolvePeriodWindow(period, dataCutoff, calendar)
  const monthStart = `${period}-01`
  const periodEnd = monthEnd(period)
  const to = dataCutoff && dataCutoff < periodEnd ? dataCutoff : periodEnd
  const closing = window.periodStatus === 'open' && window.workingDays.remaining > 0
  const datasetPeriods = await loadDatasetPeriods(pool)
  const history = resolveHistory(period, datasetPeriods, rules)
  // The history is read only while the month is open (the spread needs it).
  const from = closing && history.lookback.length > 0 ? `${history.lookback[0]}-01` : monthStart

  const [splitRows, targets, labels, projects, rates, imports, outOfStock] = await Promise.all([
    window.periodStatus === 'after-cutoff' ? [] : loadProjectSplit(pool, from, to, brandKeys),
    loadTargets(pool, brandKeys, period),
    loadBrandLabels(pool, brandKeys),
    loadPipelineProjects(pool, monthStart, periodEnd, brandKeys, includeUnattributed),
    loadExchangeRates(pool, period),
    loadLatestImports(pool, ['projects']),
    dataCutoff ? loadOutOfStockWithDemand(pool, brandKeys, dataCutoff) : { counts: null, reason: 'no-sales-data' },
  ])
  const projectsImport = imports.get('projects') ?? null
  const importDate = projectsImport
    ? localDateKey(projectsImport.uploadedAt, MY_DAY_AVAILABILITY_RULES.freshness.timeZone)
    : null
  const matureIds = projects
    .filter((project) => rules.matureStatusCodes.includes(project.statusCode))
    .map((project) => project.projectId)
  const salesFrom = `${shiftMonth(period, -1)}-01`
  const [billed, documents] = await Promise.all([
    loadBilledAfterImport(pool, importDate, to, matureIds),
    dataCutoff
      ? loadUnmatchedDocuments(pool, monthStart, periodEnd, salesFrom, dataCutoff, brandKeys, includeUnattributed)
      : null,
  ])

  return assembleForecast({
    period,
    window,
    dataCutoff,
    brandKeys,
    includeUnattributed,
    allBrands,
    labels,
    targets,
    splitRows,
    datasetPeriods,
    projects,
    rates,
    billed,
    projectsImport,
    documents,
    outOfStock,
    costScope,
    now,
    rules,
  })
}
