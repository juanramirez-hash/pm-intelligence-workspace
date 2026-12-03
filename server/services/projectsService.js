// PRJ-001: the SQL reads and the assembly of the project analysis module (GET /api/projects). The rules are in
// projectRules.js; the month close rules and reads are reused (forecastRules.js / forecastService.js), never copied:
// pipelineContribution (the stage probabilities and the amount already billed), loadExchangeRates (the rate of the
// billing month), loadBilledAfterImport and the project documents of the close (PROJECT_DOCUMENTS_CTE).
//
// Every query is a builder returning { sql, params } so the tests use the very same SQL. Nothing is written.
//
// The projects of the module are the ALIVE ones: stages 01-06 of the LATEST projects load, not repeated
// (projectsLatestImport.js). They are a few hundred rows: the filters, the indicators and the paging are done on them
// in memory, after the reads.

import {
  buildYearWindowPlan,
  costVisibleForPortfolio,
  declineEvaluation,
} from './brandRules.js'

import {
  loadWindowRevenue,
  mapYearWindows,
  yearWindowsStatement,
} from './brandsService.js'

import {
  FORECAST_RULES,
  pipelineContribution,
} from './forecastRules.js'

import {
  assembleProjectYear,
} from './projectYearRules.js'

import {
  PROJECT_DOCUMENTS_CTE,
  loadBilledAfterImport,
  loadExchangeRates,
  normalized,
} from './forecastService.js'

import {
  MY_DAY_AVAILABILITY_RULES,
  localDateKey,
} from './myDayAvailabilityRules.js'

import {
  loadLatestImports,
} from './myDayAvailabilityService.js'

import {
  loadBrandLabels,
} from './myDayService.js'

import {
  monthEnd,
} from './metricPeriods.js'

import {
  resolvePeriodWindow,
} from './myDayRules.js'

import {
  PROJECT_RULES,
  applyProjectFilters,
  billedPercentage,
  buildIndicators,
  concentrationOf,
  isLowBilled,
  isMovedDate,
  isOverdue,
  movedDays,
  pipelineByMonth,
  projectEntry,
  sortProjects,
  textOptions,
} from './projectRules.js'

import {
  projectInLatestImportSql,
} from './projectsLatestImport.js'

const toNumber = (value) => (value === null || value === undefined ? null : Number(value))
const toDate = (value) => (value === null || value === undefined ? null : String(value).slice(0, 10))
const text = (value) => {
  const trimmed = value === null || value === undefined ? '' : String(value).trim()

  return trimmed === '' ? null : trimmed
}

// -- Reads ----------------------------------------------------------------------------------------

/** The alive projects: stages 01-06 of the latest load, not repeated. */
export function aliveProjectsQuery() {
  return {
    sql: `SELECT p.internal_id, p.project_id, p.name, p.customer_name, p.primary_brand,
                 brand_key(p.primary_brand) AS brand_key,
                 p.status_code, p.status_label, p.forecast_stage, p.closing_probability,
                 p.estimated_billing_date::TEXT AS estimated_billing_date,
                 p.estimated_close_date::TEXT AS estimated_close_date,
                 p.currency, p.amount_to_close, p.invoiced_amount, p.approximate_amount,
                 p.sales_executive, p.assigned_business_developer, p.assigned_product_manager, p.location,
                 p.import_id
            FROM projects p
           WHERE p.status_code = ANY($1::TEXT[])
             AND NOT p.is_duplicate
             AND ${projectInLatestImportSql('p')}`,
    params: [PROJECT_RULES.aliveStatusCodes],
  }
}

export async function loadAliveProjects(pool) {
  const { sql, params } = aliveProjectsQuery()

  return (await pool.query(sql, params)).rows.map((row) => ({
    internalId: row.internal_id,
    projectId: row.project_id,
    name: text(row.name),
    customerName: text(row.customer_name),
    brandLabel: text(row.primary_brand),
    brandKey: row.brand_key ?? null,
    statusCode: row.status_code,
    statusLabel: text(row.status_label),
    stage: row.forecast_stage,
    closingProbability: toNumber(row.closing_probability),
    estimatedBillingDate: toDate(row.estimated_billing_date),
    estimatedCloseDate: toDate(row.estimated_close_date),
    currency: row.currency ? String(row.currency).trim().toUpperCase() : null,
    amountToClose: toNumber(row.amount_to_close),
    invoicedAmount: toNumber(row.invoiced_amount),
    approximateAmount: toNumber(row.approximate_amount),
    executive: text(row.sales_executive),
    bd: text(row.assigned_business_developer),
    pm: text(row.assigned_product_manager),
    branch: text(row.location),
    importId: Number(row.import_id),
  }))
}

/** The brands of the ITEMS invoiced for each project (active lines, all its life). */
export function invoicedBrandsQuery(projectIds) {
  return {
    sql: `SELECT b.project_id,
                 ARRAY_AGG(DISTINCT brand_key(b.brand)) FILTER (WHERE brand_key(b.brand) IS NOT NULL) AS brand_keys
            FROM project_billings b
           WHERE b.project_id = ANY($1::TEXT[]) AND NOT b.is_voided
           GROUP BY b.project_id`,
    params: [projectIds],
  }
}

export async function loadInvoicedBrands(pool, projectIds) {
  if (projectIds.length === 0) {
    return new Map()
  }

  const { sql, params } = invoicedBrandsQuery(projectIds)

  return new Map((await pool.query(sql, params)).rows.map((row) => [row.project_id, row.brand_keys ?? []]))
}

/**
 * What the project documents billed in MXN between two dates, by project and BRAND OF THE ITEM: the sales lines of the
 * documents of project invoices (the very documents the month close counts as project sales). It covers every
 * project, alive or not.
 */
export function billedMonthQuery(from, to) {
  return {
    sql: `WITH ${PROJECT_DOCUMENTS_CTE},
          sales AS (
            SELECT brand_key(f.brand) AS brand_key, f.revenue,
                   ${normalized('f.document_number')} AS document_number
              FROM sales_facts f
             WHERE f.sale_date BETWEEN $1::DATE AND $2::DATE
          )
          SELECT d.project_id, s.brand_key, SUM(s.revenue) AS revenue
            FROM sales s
            JOIN project_documents d ON d.document_number = s.document_number AND s.document_number <> ''
           GROUP BY d.project_id, s.brand_key`,
    params: [from, to],
  }
}

/** project_id -> Map(brand_key | null -> MXN). */
export async function loadBilledMonth(pool, from, to) {
  const { sql, params } = billedMonthQuery(from, to)
  const byProject = new Map()

  for (const row of (await pool.query(sql, params)).rows) {
    const brands = byProject.get(row.project_id) ?? new Map()

    brands.set(row.brand_key ?? null, toNumber(row.revenue) ?? 0)
    byProject.set(row.project_id, brands)
  }

  return byProject
}

/**
 * The history of each project (project_snapshots, from the deploy): how many rows, the first date on record, and how
 * many times the billing date and the amount to close changed. The first row of a project is its baseline: it is
 * not a change.
 */
export function projectHistoryQuery(internalIds) {
  return {
    sql: `WITH s AS (
            SELECT internal_id, captured_at, id,
                   estimated_billing_date AS billing_date, amount_to_close AS amount,
                   LAG(estimated_billing_date) OVER w AS previous_date,
                   LAG(amount_to_close) OVER w AS previous_amount,
                   ROW_NUMBER() OVER w AS position
              FROM project_snapshots
             WHERE internal_id = ANY($1::TEXT[])
            WINDOW w AS (PARTITION BY internal_id ORDER BY captured_at, id))
          SELECT internal_id,
                 COUNT(*) AS snapshots,
                 MIN(captured_at) AS first_captured_at,
                 COUNT(*) FILTER (WHERE position > 1 AND billing_date IS DISTINCT FROM previous_date) AS date_changes,
                 COUNT(*) FILTER (WHERE position > 1 AND amount IS DISTINCT FROM previous_amount) AS amount_changes,
                 (ARRAY_AGG(billing_date ORDER BY captured_at, id) FILTER (WHERE billing_date IS NOT NULL))[1]::TEXT AS first_billing_date
            FROM s
           GROUP BY internal_id`,
    params: [internalIds],
  }
}

export async function loadProjectHistory(pool, internalIds) {
  if (internalIds.length === 0) {
    return new Map()
  }

  const { sql, params } = projectHistoryQuery(internalIds)

  return new Map((await pool.query(sql, params)).rows.map((row) => [row.internal_id, {
    snapshots: toNumber(row.snapshots) ?? 0,
    firstCapturedAt: row.first_captured_at ?? null,
    dateChanges: toNumber(row.date_changes) ?? 0,
    amountChanges: toNumber(row.amount_changes) ?? 0,
    firstBillingDate: toDate(row.first_billing_date),
  }]))
}

/** Since when the history exists (the baseline of the deploy) and how big it is. */
export const historySummaryQuery = () => ({
  sql: `SELECT MIN(captured_at) AS since, COUNT(*) AS snapshots, COUNT(DISTINCT internal_id) AS projects
          FROM project_snapshots`,
  params: [],
})

export async function loadHistorySummary(pool) {
  const { sql, params } = historySummaryQuery()
  const row = (await pool.query(sql, params)).rows[0] ?? {}

  return {
    since: row.since ?? null,
    snapshots: toNumber(row.snapshots) ?? 0,
    projects: toNumber(row.projects) ?? 0,
  }
}

// -- Assembly (pure) ---------------------------------------------------------------------------------

const labelOf = (labels, key, fallback = null) => (key === null || key === undefined ? null : labels.get(key) ?? fallback ?? key)

/**
 * The rows of the module from the facts already read. A project enters if its primary brand or a billed brand is in
 * the selection (selection null = every brand); it COUNTS (amounts to close and weighted) only by its primary brand.
 *
 * @param {object} input
 * @param {Map<string, Map<string, number>>} input.rates month -> currency -> MXN (the rate of the billing month)
 * @param {Map<string, number>} input.billedAfterImport MXN billed after the last load, by project
 * @param {Map<string, Map<string | null, number>>} input.billedByProject MXN billed in the month, by project and brand
 */
export function buildProjectRows({
  projects,
  invoicedBrands,
  history,
  billedByProject,
  rates,
  billedAfterImport,
  labels,
  selection,
  includeUnattributed,
  today,
  closingMonth = null,
  rules = FORECAST_RULES,
}) {
  const rows = []

  for (const project of projects) {
    const billedKeys = invoicedBrands.get(project.projectId) ?? []
    const entry = projectEntry({ brandKey: project.brandKey, billedKeys }, selection, includeUnattributed)

    if (entry === null) {
      continue
    }

    const month = project.estimatedBillingDate ? project.estimatedBillingDate.slice(0, 7) : null
    const rate = month && project.currency ? rates.get(month)?.get(project.currency) ?? null : null
    const mature = rules.matureStatusCodes.includes(project.statusCode)
    const contribution = mature
      ? pipelineContribution({
        amountToClose: project.amountToClose,
        rate,
        billedAfterImport: billedAfterImport.get(project.projectId) ?? 0,
        statusCode: project.statusCode,
      }, rules)
      : null
    const included = contribution?.status === 'included'
    const percentage = billedPercentage(project.invoicedAmount, project.amountToClose)
    const past = history.get(project.internalId) ?? null
    const moved = movedDays(project.estimatedBillingDate, past?.firstBillingDate ?? null)
    const billedBrands = billedByProject.get(project.projectId) ?? new Map()
    // The invoicing of the month in the brands of the selection (every brand when there is none).
    let billedMonthMxn = null

    for (const [brandKey, amount] of billedBrands) {
      if (selection === null || (brandKey === null ? includeUnattributed : selection.has(brandKey))) {
        billedMonthMxn = (billedMonthMxn ?? 0) + amount
      }
    }

    rows.push({
      projectId: project.projectId,
      internalId: project.internalId,
      name: project.name,
      customerName: project.customerName,
      primaryBrand: project.brandKey ? { key: project.brandKey, label: labelOf(labels, project.brandKey, project.brandLabel) } : null,
      billedBrands: billedKeys.map((key) => ({ key, label: labelOf(labels, key) })),
      entry,
      contributes: entry === 'primary',
      statusCode: project.statusCode,
      statusLabel: project.statusLabel,
      stage: project.stage,
      pm: project.pm,
      bd: project.bd,
      executive: project.executive,
      branch: project.branch,
      estimatedBillingDate: project.estimatedBillingDate,
      estimatedCloseDate: project.estimatedCloseDate,
      currency: project.currency,
      amountToClose: project.amountToClose,
      exchangeRate: rate,
      amountToCloseMxn: rate !== null && typeof project.amountToClose === 'number' ? project.amountToClose * rate : null,
      invoicedAmount: project.invoicedAmount,
      billedPercentage: percentage,
      lowBilled: isLowBilled(percentage),
      closingProbability: project.closingProbability,
      stageProbability: contribution?.probability ?? null,
      contribution: contribution?.status ?? null,
      netMxn: included ? contribution.netMxn : 0,
      weightedMxn: included ? contribution.weightedMxn : 0,
      // It weighs in the close of the month that is open now (the one of the data cutoff).
      entersClose: included && closingMonth !== null && month === closingMonth,
      billedMonthMxn,
      overdue: isOverdue(project.estimatedBillingDate, today),
      history: {
        snapshots: past?.snapshots ?? 0,
        firstBillingDate: past?.firstBillingDate ?? null,
        movedDays: moved,
        movedDate: isMovedDate(moved),
        dateChanges: past?.dateChanges ?? 0,
        amountChanges: past?.amountChanges ?? 0,
      },
    })
  }

  return rows
}

/** The invoicing of the month in the selection: every project billed, alive or not. */
export function billedMonthTotal(billedByProject, selection, includeUnattributed) {
  let mxn = 0
  const projects = new Set()

  for (const [projectId, brands] of billedByProject) {
    for (const [brandKey, amount] of brands) {
      if (selection === null || (brandKey === null ? includeUnattributed : selection.has(brandKey))) {
        mxn += amount
        projects.add(projectId)
      }
    }
  }

  return { mxn, projects: projects.size }
}

// -- The module ----------------------------------------------------------------------------------------

/** The brand options of the filter: the brands of the rows (primary or billed) that are inside the selection. */
function brandOptions(rows, selection, labels) {
  const counts = new Map()

  for (const row of rows) {
    const keys = new Set([row.primaryBrand?.key, ...row.billedBrands.map((brand) => brand.key)].filter(Boolean))

    for (const key of keys) {
      if (selection === null || selection.has(key)) {
        counts.set(key, (counts.get(key) ?? 0) + 1)
      }
    }
  }

  return [...counts.entries()]
    .map(([value, count]) => ({ value, label: labelOf(labels, value), count }))
    .sort((a, b) => a.label.localeCompare(b.label, 'es'))
}

/**
 * The module for a view and a month.
 *
 * @param {{ query: Function }} pool
 * @param {{ brandKeys: string[] | null, brand?: string | null, month: string, filters?: object, sort?: string,
 *   direction?: string, limit?: number, offset?: number, paged?: boolean, dataCutoff: string, calendar: object,
 *   today?: string }} input
 *   brandKeys = the brands of the view (null = every brand, "Todas"); brand = the brand filter (inside the view).
 *   month = YYYY-MM or "all". paged false = every row (the Excel).
 */
export async function loadProjectsModule(pool, input) {
  const {
    brandKeys,
    brand = null,
    month,
    filters = {},
    sort = 'weighted',
    direction = 'desc',
    limit = PROJECT_RULES.pageLimit.default,
    offset = 0,
    paged = true,
    dataCutoff,
    calendar,
  } = input
  const today = input.today ?? localDateKey(new Date(), MY_DAY_AVAILABILITY_RULES.freshness.timeZone)
  const selection = brand ? new Set([brand]) : brandKeys === null ? null : new Set(brandKeys)
  // The unbranded projects only count in "Todas" without a brand filter (as in the month close).
  const includeUnattributed = brandKeys === null && !brand

  const [imports, projects, historySummary] = await Promise.all([
    loadLatestImports(pool, ['projects']),
    loadAliveProjects(pool),
    loadHistorySummary(pool),
  ])
  const projectsImport = imports.get('projects') ?? null
  const importDate = projectsImport
    ? localDateKey(projectsImport.uploadedAt, MY_DAY_AVAILABILITY_RULES.freshness.timeZone)
    : null
  const invoicedBrands = await loadInvoicedBrands(pool, projects.map((project) => project.projectId))

  // Who enters the selection (before the filters) decides what else is read.
  const entering = projects.filter((project) =>
    projectEntry({ brandKey: project.brandKey, billedKeys: invoicedBrands.get(project.projectId) ?? [] }, selection, includeUnattributed) !== null)
  const months = [...new Set(entering.map((project) => project.estimatedBillingDate?.slice(0, 7)).filter(Boolean))].sort()
  const matureIds = entering
    .filter((project) => PROJECT_RULES.matureStatusCodes.includes(project.statusCode))
    .map((project) => project.projectId)
  const monthly = month !== 'all'
  const closingWindow = resolvePeriodWindow(dataCutoff.slice(0, 7), dataCutoff, calendar)
  const closingMonth = closingWindow.periodStatus === 'open' && closingWindow.workingDays.remaining > 0
    ? dataCutoff.slice(0, 7)
    : null

  const [rateEntries, history, billedAfterImport, billedByProject] = await Promise.all([
    Promise.all([...new Set([...months, ...(monthly ? [month] : [])])].map(async (key) => [key, await loadExchangeRates(pool, key)])),
    loadProjectHistory(pool, entering.map((project) => project.internalId)),
    projectsImport && matureIds.length > 0
      ? loadBilledAfterImport(pool, importDate, dataCutoff, matureIds)
      : new Map(),
    monthly ? loadBilledMonth(pool, `${month}-01`, monthEnd(month)) : new Map(),
  ])
  const keys = new Set(projects.flatMap((project) => [project.brandKey, ...(invoicedBrands.get(project.projectId) ?? [])]).filter(Boolean))
  const labels = await loadBrandLabels(pool, [...keys])

  const all = buildProjectRows({
    projects,
    invoicedBrands,
    history,
    billedByProject,
    rates: new Map(rateEntries),
    billedAfterImport,
    labels,
    selection,
    includeUnattributed,
    today,
    closingMonth,
  })

  // The options reflect every month of the selection; the indicators and the table, the filters and the month.
  const filtered = applyProjectFilters(all, { ...filters, month })
  const withoutMonth = applyProjectFilters(all, { ...filters, month: 'all' })
  const hasHistory = historySummary.snapshots > 0
  const sorted = sortProjects(filtered, sort, direction)
  const concentration = concentrationOf(filtered)
  const shares = new Map(concentration.top.map((row) => [row.projectId, row]))
  const decorate = (row) => ({
    ...row,
    concentrationShare: shares.get(row.projectId)?.share ?? null,
    concentrationAlert: shares.get(row.projectId)?.alert ?? false,
  })

  return {
    projectsImport: projectsImport
      ? { importId: projectsImport.importId, uploadedAt: projectsImport.uploadedAt, date: importDate }
      : null,
    month,
    window: monthly
      ? (({ periodStatus, workingDays }) => ({ periodStatus, workingDays }))(resolvePeriodWindow(month, dataCutoff, calendar))
      : null,
    history: { since: historySummary.since, snapshots: historySummary.snapshots, projects: historySummary.projects, hasHistory },
    indicators: {
      ...buildIndicators(filtered, { hasHistory }),
      // The invoicing of the month (any project, alive or not) in the brands of the selection.
      billedMonth: monthly ? billedMonthTotal(billedByProject, selection, includeUnattributed) : null,
    },
    concentration,
    pipeline: pipelineByMonth(withoutMonth),
    options: {
      months: months.map((value) => ({
        value,
        count: all.filter((row) => (row.estimatedBillingDate ?? '').slice(0, 7) === value).length,
      })),
      brands: brandOptions(all, selection, labels),
      stages: PROJECT_RULES.aliveStatusCodes
        .map((code) => ({
          value: code,
          label: all.find((row) => row.statusCode === code)?.statusLabel ?? code,
          count: all.filter((row) => row.statusCode === code).length,
        }))
        .filter((option) => option.count > 0),
      pm: textOptions(all, (row) => row.pm, 'Sin PM asignado'),
      bd: textOptions(all, (row) => row.bd, 'Sin BD asignado'),
      executive: textOptions(all, (row) => row.executive, 'Sin ejecutivo asignado'),
      branch: textOptions(all, (row) => row.branch, 'Sin sucursal'),
    },
    total: sorted.length,
    hasMore: paged ? offset + limit < sorted.length : false,
    rows: (paged ? sorted.slice(offset, offset + limit) : sorted).map(decorate),
  }
}

// -- Year over year of the project invoicing (PRJ-001C) -----------------------------------------------

/**
 * The first and the last project invoice on record (active lines of project_billings): where the coverage of the
 * comparison starts. A window that starts before the first one has no data (it is "—", never 0).
 */
export const projectCoverageQuery = () => ({
  sql: `SELECT MIN(billing_date)::TEXT AS first_date, MAX(billing_date)::TEXT AS last_date
          FROM project_billings
         WHERE NOT is_voided`,
  params: [],
})

export async function loadProjectCoverage(pool) {
  const { sql, params } = projectCoverageQuery()
  const row = (await pool.query(sql, params)).rows[0] ?? {}

  return { from: toDate(row.first_date), to: toDate(row.last_date) }
}

// The text of the file that each filter compares with (the same columns as the table of the module).
const FILTER_COLUMNS = Object.freeze({
  pm: 'p.assigned_product_manager',
  bd: 'p.assigned_business_developer',
  executive: 'p.sales_executive',
  branch: 'p.location',
})

/**
 * The sums of the project invoices in each window of the comparison of the portfolio (MB-001C: the SAME statement,
 * yearWindowsStatement, with the project invoices as the sales): the sales lines whose document is a project document
 * of the month close (PROJECT_DOCUMENTS_CTE, the rule of "Facturado del mes"), in the brands of the selection
 * (the brand of each ITEM; null = every brand) and, when a filter of the screen is on, of the projects that have that
 * PM, BD, executive or branch (the text of the file; "sin asignar" = empty). The stage and the search do not apply.
 * "products" counts the distinct projects; "customers", the customers with a project invoice.
 */
export function projectYearWindowsQuery(selection, filters, windows) {
  const params = []
  const conditions = []

  if (selection !== null) {
    params.push(selection)
    conditions.push(`brand_key(f.brand) = ANY($${params.length}::TEXT[])`)
  }

  for (const [name, column] of Object.entries(FILTER_COLUMNS)) {
    const value = filters?.[name]

    if (value === undefined || value === null || value === '') {
      continue
    }

    if (value === PROJECT_RULES.noValue) {
      conditions.push(`NULLIF(BTRIM(${column}), '') IS NULL`)
    } else {
      params.push(value)
      conditions.push(`NULLIF(BTRIM(${column}), '') = $${params.length}`)
    }
  }

  return yearWindowsStatement(windows, conditions.length > 0 ? conditions.join(' AND ') : null, params, {
    prefix: `${PROJECT_DOCUMENTS_CTE},`,
    source: `sales_facts f
              JOIN project_documents d ON d.document_number = ${normalized('f.document_number')} AND f.document_number <> ''
              LEFT JOIN projects p ON p.project_id = d.project_id`,
    productKey: 'd.project_id',
  })
}

export async function loadProjectYearWindows(pool, selection, filters, windows) {
  const { sql, params } = projectYearWindowsQuery(selection, filters, windows)

  return mapYearWindows((await pool.query(sql, params)).rows)
}

/**
 * Year over year of the project invoicing for a view, a month and the filters of the screen.
 *
 * @param {{ query: Function }} pool
 * @param {{ brandKeys: string[] | null, brand?: string | null, month?: string, filters?: object, dataCutoff: string,
 *   calendar: object, costScope: object }} input
 *   brandKeys = the brands of the view (null = every brand); brand = the brand filter (inside the view);
 *   month = YYYY-MM; "all" or empty compares the month of the data cutoff.
 */
export async function loadProjectYearOverYear(pool, input) {
  const { brandKeys, brand = null, filters = {}, dataCutoff, calendar, costScope } = input
  const selection = brand ? [brand] : brandKeys
  const period = input.month && input.month !== 'all' ? input.month : dataCutoff.slice(0, 7)
  // The windows are the ones of the comparison of the portfolio of brands (CAL-001: the same calendar).
  const plan = buildYearWindowPlan(period, dataCutoff, calendar)
  const costVisible = costVisibleForPortfolio(costScope, selection)
  const evaluation = declineEvaluation(resolvePeriodWindow(period, dataCutoff, calendar))
  const coverage = await loadProjectCoverage(pool)
  const [metrics, totals] = plan.available
    ? await Promise.all([
      loadProjectYearWindows(pool, selection, filters, plan.windows),
      loadWindowRevenue(pool, selection, plan.windows),
    ])
    : [new Map(), new Map()]

  return {
    period,
    costHidden: !costVisible,
    yearOverYear: assembleProjectYear({
      plan,
      metrics,
      totals,
      coverage,
      costVisible,
      evaluation,
      calendar,
    }),
  }
}
