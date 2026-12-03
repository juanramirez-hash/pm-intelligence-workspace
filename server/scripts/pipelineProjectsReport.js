// MB-002-HOTFIX1: read-only diagnostic of the PROJECT PIPELINE that enters the close of a month (default: the
// month of the data cutoff), for "Todas". It changes nothing and proposes nothing: it lists, with the SAME
// functions the close uses (loadPipelineProjects rules, loadExchangeRates, loadBilledAfterImport,
// pipelineContribution, computeForecast), the projects of stages 05 and 06 and what each one adds.
//
// For every project: id, brand, stage, billing date, class (vencida = date before the month, del mes, futura),
// amount to close, MXN, billed after the last projects import (matched invoices), net, weighted, whether it
// ENTERS the close and why not, the invoices it has in project_billings and the projects import it comes from
// (a project that is not in the latest file keeps the row of an earlier import: the import replaces the
// projects of the file, it does not remove the others).
//
// Run it from server/, as the application user (it loads server/.env from its own location, forces every
// connection to be read only and checks it with SHOW before it reads):
//
//   node scripts/pipelineProjectsReport.js                      # month of the cutoff, all brands
//   node scripts/pipelineProjectsReport.js --period=2026-12
//   node scripts/pipelineProjectsReport.js --format=csv > pipeline.csv
//   node scripts/pipelineProjectsReport.js --top=40            # rows of the detail (default 60)
//   node scripts/pipelineProjectsReport.js --check-config      # only the configuration

import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'

import { loadBusinessCalendar } from '../services/businessCalendar.js'
import { computeForecast, loadBilledAfterImport, loadExchangeRates } from '../services/forecastService.js'
import { FORECAST_RULES, pipelineContribution } from '../services/forecastRules.js'
import { MY_DAY_AVAILABILITY_RULES, localDateKey } from '../services/myDayAvailabilityRules.js'
import { loadLatestImports } from '../services/myDayAvailabilityService.js'
import { monthEnd, shiftMonth } from '../services/metricPeriods.js'
import { resolvePeriodWindow } from '../services/myDayRules.js'
import { loadActiveBrandKeys, loadDataCutoff } from '../services/myDayService.js'
import { isFromLatestImport } from '../services/projectsLatestImport.js'
import { openReadOnlyPool } from './lib/readOnlyPool.js'

const argument = (name) => process.argv.find((item) => item.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null

export const PROJECTS_QUERY = `
  SELECT p.project_id, p.name, p.customer_name, p.primary_brand, brand_key(p.primary_brand) AS brand_key,
         p.status_code, p.status_label, p.forecast_stage, p.estimated_billing_date::TEXT AS estimated_billing_date,
         p.currency, p.amount_to_close, p.import_id
    FROM projects p
   WHERE p.status_code = ANY($1::TEXT[]) AND NOT p.is_duplicate`

export const IMPORTS_QUERY = `
  SELECT id, file_name, uploaded_at, completed_at
    FROM data_imports
   WHERE dataset_type = 'projects' AND status = 'completed'
   ORDER BY completed_at DESC NULLS LAST, id DESC`

/** Invoices of each project in project_billings: lines, active documents, the last date and the ones after the import. */
export const BILLINGS_QUERY = `
  SELECT b.project_id,
         COUNT(*) AS lines,
         COUNT(DISTINCT NULLIF(BTRIM(b.document_number), '')) FILTER (WHERE NOT b.is_voided) AS documents,
         MAX(b.billing_date)::TEXT AS last_billing_date,
         COUNT(*) FILTER (WHERE NOT b.is_voided AND b.billing_date > $2::DATE) AS lines_after_import,
         COUNT(*) FILTER (WHERE NOT b.is_voided AND b.billing_date BETWEEN $3::DATE AND $4::DATE) AS lines_in_month
    FROM project_billings b
   WHERE b.project_id = ANY($1::TEXT[])
   GROUP BY b.project_id`

const money = (value) => (value === null || value === undefined ? '—' : `$${Math.round(value).toLocaleString('es-MX')}`)
const pad = (value, width) => String(value ?? '').padEnd(width).slice(0, width)

export function classOfDate(date, monthStart, periodEnd) {
  if (!date) return 'sin fecha'
  if (date < monthStart) return 'vencida'
  if (date > periodEnd) return 'futura'

  return 'del mes'
}

/**
 * One row per project of stages 05-06 with what it adds to the close of the month.
 * @param {object} input
 */
export function buildPipelineRows({ projects, rates, billed, billings, imports, latestImportId, brandScope, monthStart, periodEnd, closing, projectsImport }) {
  const importById = new Map(imports.map((item) => [Number(item.id), item]))

  return projects.map((project) => {
    const klass = classOfDate(project.estimatedBillingDate, monthStart, periodEnd)
    const rate = project.currency ? rates.get(project.currency) ?? null : null
    const billedAfterImport = billed.get(project.projectId) ?? 0
    const contribution = pipelineContribution({
      amountToClose: project.amountToClose,
      rate,
      billedAfterImport,
      statusCode: project.statusCode,
    })
    const inScope = project.brandKey === null ? true : brandScope.has(project.brandKey)
    const mature = ['mature', 'potential'].includes(project.stage)
    let reason = null

    if (klass !== 'del mes') reason = `la fecha por facturar es ${klass}`
    else if (!mature) reason = `etapa ${project.stage}`
    else if (!inScope) reason = 'marca sin venta ni cuota en el mes ni el anterior (fuera de "Todas")'
    else if (contribution.status !== 'included') reason = contribution.status
    else if (!closing) reason = 'mes cerrado o sin días hábiles restantes'
    else if (!projectsImport) reason = 'sin carga de proyectos'

    // PRJ-001A: the close counts ONLY the projects of the latest load (the same rule as forecastService). The reason
    // above (without this rule) says whether it WOULD have entered: that is the impact of the rule.
    const fromLatest = isFromLatestImport(project, latestImportId)
    const enteredBeforeRule = reason === null

    if (reason === null && !fromLatest) reason = 'no viene en la última carga de proyectos'

    const origin = importById.get(project.importId)
    const invoices = billings.get(project.projectId) ?? { lines: 0, documents: 0, lastBillingDate: null, linesAfterImport: 0, linesInMonth: 0 }

    return {
      ...project,
      class: klass,
      rate,
      amountMxn: contribution.amountMxn,
      billedAfterImportMxn: contribution.billedMxn,
      netMxn: contribution.netMxn,
      weightedMxn: contribution.weightedMxn,
      enters: reason === null,
      enteredBeforeRule,
      reason,
      importId: project.importId,
      importFile: origin?.file_name ?? null,
      importDate: origin ? localDateKey(origin.uploaded_at, MY_DAY_AVAILABILITY_RULES.freshness.timeZone) : null,
      fromLatestImport: fromLatest,
      invoices,
    }
  })
}

/**
 * PRJ-001A: what the rule "only the latest load" takes out of the close: the projects that WOULD have entered before it
 * (same stage, date, scope, rate) and come from an older load, with their weighted amount.
 */
export function ruleImpact(rows) {
  const out = rows.filter((row) => row.enteredBeforeRule && !row.fromLatestImport)
  const sum = (key) => out.reduce((total, row) => total + (row[key] ?? 0), 0)

  return {
    projects: out.length,
    amountMxn: sum('netMxn'),
    weightedMxn: sum('weightedMxn'),
    byBrand: totalsBy(out, (row) => row.brandLabel ?? '(sin marca)'),
    top: [...out].sort((a, b) => (b.weightedMxn ?? 0) - (a.weightedMxn ?? 0)),
  }
}

/** Totals by group: count, amount to close in MXN, net, weighted, and how many come from an earlier import. */
export function totalsBy(rows, keyOf) {
  const groups = new Map()

  for (const row of rows) {
    const key = keyOf(row)
    const group = groups.get(key) ?? { key, count: 0, amountMxn: 0, netMxn: 0, weightedMxn: 0, earlierImport: 0, withInvoices: 0 }

    group.count += 1
    group.amountMxn += row.amountMxn ?? 0
    group.netMxn += row.netMxn ?? 0
    group.weightedMxn += row.weightedMxn ?? 0
    group.earlierImport += row.fromLatestImport ? 0 : 1
    group.withInvoices += row.invoices.lines > 0 ? 1 : 0
    groups.set(key, group)
  }

  return [...groups.values()].sort((a, b) => String(a.key).localeCompare(String(b.key)))
}

export function formatTotals(title, groups) {
  return [
    title,
    `  ${pad('grupo', 26)} ${pad('n', 5)} ${pad('monto por cerrar', 18)} ${pad('neto', 16)} ${pad('ponderado', 16)} ${pad('carga anterior', 15)} con facturas`,
    ...groups.map((group) => `  ${pad(group.key, 26)} ${pad(group.count, 5)} ${pad(money(group.amountMxn), 18)} ${pad(money(group.netMxn), 16)} ${pad(money(group.weightedMxn), 16)} ${pad(group.earlierImport, 15)} ${group.withInvoices}`),
  ]
}

const csvCell = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`

export function formatCsv(rows) {
  const header = ['proyecto', 'nombre', 'cliente', 'marca', 'etapa', 'estado_forecast', 'fecha_por_facturar', 'clase', 'moneda', 'monto_por_cerrar', 'tipo_cambio', 'monto_mxn', 'facturado_despues_de_la_carga_mxn', 'neto_mxn', 'ponderado_mxn', 'entra_al_cierre', 'motivo', 'carga_id', 'carga_archivo', 'carga_fecha', 'de_la_ultima_carga', 'habria_entrado_sin_la_regla', 'lineas_facturas', 'documentos_activos', 'ultima_factura', 'lineas_despues_de_la_carga', 'lineas_en_el_mes']

  return [
    header.join(','),
    ...rows.map((row) => [
      row.projectId, row.name, row.customerName, row.brandLabel, row.statusCode, row.stage, row.estimatedBillingDate, row.class, row.currency,
      row.amountToClose, row.rate, row.amountMxn, row.billedAfterImportMxn, row.netMxn, row.weightedMxn, row.enters ? 'sí' : 'no', row.reason,
      row.importId, row.importFile, row.importDate, row.fromLatestImport ? 'sí' : 'no', row.enteredBeforeRule ? 'sí' : 'no',
      row.invoices.lines, row.invoices.documents, row.invoices.lastBillingDate, row.invoices.linesAfterImport, row.invoices.linesInMonth,
    ].map(csvCell).join(',')),
  ].join('\n')
}

async function main() {
  const opened = await openReadOnlyPool({ scriptDir: dirname(fileURLToPath(import.meta.url)) })

  if ('code' in opened) {
    return opened.code
  }

  const { pool } = opened

  try {
    const dataCutoff = await loadDataCutoff(pool)

    if (!dataCutoff) {
      console.error('No hay ventas cargadas.')

      return 2
    }

    const period = argument('period') ?? dataCutoff.slice(0, 7)

    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) {
      console.error('--period debe ser YYYY-MM')

      return 2
    }

    const calendar = await loadBusinessCalendar(pool)
    const window = resolvePeriodWindow(period, dataCutoff, calendar)
    const monthStart = `${period}-01`
    const periodEnd = monthEnd(period)
    const to = dataCutoff < periodEnd ? dataCutoff : periodEnd
    const closing = window.periodStatus === 'open' && window.workingDays.remaining > 0
    const matureCodes = [...FORECAST_RULES.matureStatusCodes]

    const [imports, latestImports, rates, activeBrandKeys, projectRows] = await Promise.all([
      pool.query(IMPORTS_QUERY).then((result) => result.rows),
      loadLatestImports(pool, ['projects']),
      loadExchangeRates(pool, period),
      loadActiveBrandKeys(pool, period, shiftMonth(period, -1)),
      pool.query(PROJECTS_QUERY, [matureCodes]).then((result) => result.rows),
    ])

    const projectsImport = latestImports.get('projects') ?? null
    const importDate = projectsImport ? localDateKey(projectsImport.uploadedAt, MY_DAY_AVAILABILITY_RULES.freshness.timeZone) : null
    const projects = projectRows.map((row) => ({
      projectId: row.project_id,
      name: row.name,
      customerName: row.customer_name ?? null,
      brandLabel: row.primary_brand ?? null,
      brandKey: row.brand_key ?? null,
      statusCode: row.status_code,
      stage: row.forecast_stage,
      estimatedBillingDate: row.estimated_billing_date ?? null,
      currency: row.currency ? String(row.currency).trim().toUpperCase() : null,
      amountToClose: row.amount_to_close === null ? null : Number(row.amount_to_close),
      importId: Number(row.import_id),
    }))
    const ids = projects.map((project) => project.projectId)

    const [billed, billingRows] = await Promise.all([
      loadBilledAfterImport(pool, importDate, to, ids),
      pool.query(BILLINGS_QUERY, [ids, importDate ?? '1900-01-01', monthStart, periodEnd]).then((result) => result.rows),
    ])
    const billings = new Map(billingRows.map((row) => [row.project_id, {
      lines: Number(row.lines),
      documents: Number(row.documents),
      lastBillingDate: row.last_billing_date ?? null,
      linesAfterImport: Number(row.lines_after_import),
      linesInMonth: Number(row.lines_in_month),
    }]))

    const rows = buildPipelineRows({
      projects, rates, billed, billings, imports,
      latestImportId: projectsImport?.importId ?? null,
      brandScope: new Set(activeBrandKeys),
      monthStart, periodEnd, closing, projectsImport,
    })

    if (argument('format') === 'csv') {
      console.log(formatCsv(rows))

      return 0
    }

    // The close as Mi día "Todas" computes it: the figure to reconcile with.
    const forecast = await computeForecast({
      pool, period, dataCutoff, calendar,
      brandKeys: activeBrandKeys, includeUnattributed: true, allBrands: true,
      costScope: { mode: 'all' },
    })
    const entering = rows.filter((row) => row.enters)
    const enteringWeighted = entering.reduce((total, row) => total + row.weightedMxn, 0)
    const impact = ruleImpact(rows)

    const lines = [
      `Pipeline de proyectos 05–06 · ${period} · "Todas" · corte ${dataCutoff}`,
      '',
      `Mes: ${window.periodStatus} · días hábiles ${window.workingDays.elapsed} de ${window.workingDays.total} · restantes ${window.workingDays.remaining}`,
      `Carga de proyectos usada: ${projectsImport ? `#${projectsImport.importId}, ${importDate}` : 'ninguna'}  (el pipeline solo entra con una carga)`,
      `Tipos de cambio del mes: ${[...rates.entries()].map(([currency, rate]) => `${currency} ${rate}`).join(', ')}`,
      `Marcas de "Todas" (con venta o cuota en el mes y el anterior): ${activeBrandKeys.length}; proyectos sin marca: se cuentan`,
      '',
      'Reconciliación con el cierre de Mi día "Todas":',
      `  pipeline bruto del cierre ${money(forecast.portfolio.pipelineRaw)} · ponderado ${money(forecast.portfolio.pipelineWeighted)}`,
      `  esta lista (los que entran) bruto ${money(entering.reduce((total, row) => total + row.netMxn, 0))} · ponderado ${money(enteringWeighted)} · ${entering.length} proyectos`,
      `  diferencia de ponderado ${money(forecast.portfolio.pipelineWeighted - enteringWeighted)}`,
      '',
      'Regla "el cierre cuenta SOLO proyectos de la última carga" (PRJ-001A):',
      `  sale del cierre: ${impact.projects} proyectos, monto neto ${money(impact.amountMxn)}, PONDERADO ${money(impact.weightedMxn)}`,
      `  el ponderado del cierre sin la regla habría sido ${money(forecast.portfolio.pipelineWeighted + impact.weightedMxn)} (con la regla: ${money(forecast.portfolio.pipelineWeighted)})`,
      ...impact.byBrand.map((group) => `    ${pad(group.key, 26)} ${pad(group.count, 4)} proyectos · ponderado ${money(group.weightedMxn)}`),
      ...impact.top.slice(0, 15).map((row) => `    ${pad(row.projectId, 12)} ${pad(row.brandLabel ?? '(sin marca)', 20)} et ${row.statusCode} · fecha ${row.estimatedBillingDate} · ponderado ${money(row.weightedMxn)} · carga #${row.importId} ${row.importDate ?? ''}`),
      '',
      ...formatTotals('Por etapa y clase de fecha por facturar (todos los 05–06):', totalsBy(rows, (row) => `${row.statusCode} · ${row.class}`)),
      '  (el ponderado de las filas "vencida", "futura" o "sin fecha" NO entra al cierre: se muestra solo para ver su tamaño)',
      '',
      ...formatTotals('Lo que ENTRA al cierre, por etapa:', totalsBy(entering, (row) => `etapa ${row.statusCode}`)),
      '',
      ...formatTotals('Lo que ENTRA al cierre, por carga de origen:', totalsBy(entering, (row) => `#${row.importId} ${row.importDate ?? ''} ${row.fromLatestImport ? '(última)' : '(anterior)'}`)),
      '',
      ...formatTotals('Lo que ENTRA al cierre, con facturas en project_billings:', totalsBy(entering, (row) => (row.invoices.lines > 0 ? 'con facturas' : 'sin facturas'))),
      '',
      ...formatTotals('Lo que NO entra, por motivo:', totalsBy(rows.filter((row) => !row.enters), (row) => row.reason)),
      '',
      `Detalle de los que entran, por ponderado (primeros ${argument('top') ?? 60}):`,
      `  ${pad('proyecto', 12)} ${pad('marca', 20)} ${pad('et', 3)} ${pad('fecha', 11)} ${pad('monto por cerrar', 18)} ${pad('MXN', 14)} ${pad('facturado', 12)} ${pad('ponderado', 14)} ${pad('carga', 20)} facturas(líneas/docs/última)`,
      ...[...entering]
        .sort((a, b) => b.weightedMxn - a.weightedMxn)
        .slice(0, Number(argument('top') ?? 60))
        .map((row) => `  ${pad(row.projectId, 12)} ${pad(row.brandLabel ?? '(sin marca)', 20)} ${pad(row.statusCode, 3)} ${pad(row.estimatedBillingDate, 11)} ${pad(`${row.currency ?? '—'} ${money(row.amountToClose)}`, 18)} ${pad(money(row.amountMxn), 14)} ${pad(money(row.billedAfterImportMxn), 12)} ${pad(money(row.weightedMxn), 14)} ${pad(`#${row.importId} ${row.fromLatestImport ? 'última' : 'anterior'} ${row.importDate ?? ''}`, 20)} ${row.invoices.lines}/${row.invoices.documents}/${row.invoices.lastBillingDate ?? '—'}`),
      '',
      'La lista completa (también los que no entran) sale con --format=csv.',
    ]

    console.log(lines.join('\n'))

    return 0
  } finally {
    await pool.end().catch(() => {})
  }
}

// Only when it is run as a script (the tests import the functions).
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main()
    .then((code) => process.exit(code))
    .catch((error) => {
      console.error('El reporte falló:', error instanceof Error ? error.message : error)
      process.exit(2)
    })
}
