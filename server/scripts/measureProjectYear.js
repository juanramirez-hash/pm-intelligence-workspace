// PRJ-001C: read-only measure of the year over year of the project invoicing (GET /api/projects/year-over-year) on the
// REAL data: from when there are project invoices (the coverage), how long the comparison takes for "Todas" and for the
// brands of a PM (one call answers the three tabs: Mes equivalente, Acumulado YTD and Cierre anual) and, with
// --explain, the plan of the two statements that it runs. It changes nothing.
//
// It does not copy the rules: it calls loadProjectYearOverYear (server/services/projectsService.js), the very read of
// the endpoint, so the numbers and the times are the ones of the screen. If "Todas" takes more than 1 second the panel
// is collapsed in the screen, as the one of Marcas is.
//
// Run it from server/, as the application user (it loads server/.env from its own location, forces every connection
// to be read only and checks it with SHOW before it reads):
//
//   node scripts/measureProjectYear.js                                 # month of the cutoff, "Todas"
//   node scripts/measureProjectYear.js --month=2026-12 --brands=UNVUNIVIEW,ZKTECO
//   node scripts/measureProjectYear.js --explain                       # + EXPLAIN (ANALYZE, BUFFERS) of the reads
//   node scripts/measureProjectYear.js --runs=3                        # repeat each view (the first one warms the cache)
//   node scripts/measureProjectYear.js --check-config                  # only the configuration
//
// --brands is the list of brand keys of ONE PM (their "Mis marcas"); without it only "Todas" is measured.

import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'

import { buildYearWindowPlan } from '../services/brandRules.js'
import { windowRevenueQuery } from '../services/brandsService.js'
import { loadBusinessCalendar } from '../services/businessCalendar.js'
import { loadDataCutoff } from '../services/myDayService.js'
import { loadProjectYearOverYear, projectYearWindowsQuery } from '../services/projectsService.js'
import { openReadOnlyPool } from './lib/readOnlyPool.js'

const argument = (name) => process.argv.find((item) => item.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

/** The slowest "Todas" can be before the screen collapses the panel (as the portfolio of Marcas does). */
export const COLLAPSE_THRESHOLD_MS = 1000

export function monthToMeasure(value, dataCutoff) {
  const month = value ?? dataCutoff.slice(0, 7)

  if (!MONTH.test(month)) {
    throw new Error(`--month debe ser YYYY-MM (recibí "${month}")`)
  }

  return month
}

export function viewsToMeasure(brandsValue) {
  const brands = brandsValue ? brandsValue.split(',').map((item) => item.trim()).filter(Boolean) : []

  return [
    { label: 'Todas', brandKeys: null },
    ...(brands.length > 0 ? [{ label: `Un PM (${brands.join(', ')})`, brandKeys: brands }] : []),
  ]
}

/** The invoices of the project documents by month: where the coverage starts and whether it has holes. */
export const COVERAGE_BY_MONTH_QUERY = `
  SELECT to_char(billing_date, 'YYYY-MM') AS month,
         COUNT(DISTINCT document_number) AS documents,
         COUNT(DISTINCT project_id) AS projects
    FROM project_billings
   WHERE NOT is_voided
   GROUP BY 1
   ORDER BY 1`

const number = (value) => (value === null || value === undefined ? '—' : Math.round(value).toLocaleString('es-MX'))
const money = (value) => (value === null || value === undefined ? '—' : `$${number(value)}`)
const percent = (value) => (value === null || value === undefined ? '—' : `${(value * 100).toFixed(2)} %`)

/** One tab of the comparison as a table of lines: the three years and the concepts. */
export function describeSlots(name, slots, costHidden) {
  const cell = (window, pick) => (window ? pick(window) : '—')
  const lines = [`  ${name}`]

  for (const [label, key, pick] of [
    ['Facturación de proyectos', 'revenue', (window) => money(window.revenue)],
    ['% de la venta total', 'share', (window) => percent(window.share)],
    ['Utilidad bruta', 'grossProfit', (window) => (costHidden ? '—' : money(window.grossProfit))],
    ['Margen', 'grossMargin', (window) => (costHidden ? '—' : percent(window.grossMargin))],
    ['Proyectos facturados', 'projects', (window) => number(window.projects)],
    ['Clientes con factura', 'clients', (window) => number(window.clients)],
  ]) {
    lines.push(`    ${label.padEnd(26)} ${String(cell(slots.current, pick)).padStart(16)} ${String(cell(slots.previousYear, pick)).padStart(16)} ${String(cell(slots.twoYearsBack, pick)).padStart(16)}  (${key})`)
  }

  const incomplete = Object.entries(slots.incomplete ?? {}).filter(([, value]) => value).map(([key]) => (key === 'previousYear' ? 'año anterior' : 'hace 2 años'))

  if (incomplete.length > 0) {
    lines.push(`    SIN COBERTURA: ${incomplete.join(' y ')}`)
  }

  return lines
}

export function formatMeasurement(rows) {
  const lines = []

  for (const row of rows) {
    const year = row.result.yearOverYear

    lines.push(
      `${row.view} · ${row.result.period} · ${row.ms.map((ms) => `${ms} ms`).join(' / ')}${row.ms.at(-1) > COLLAPSE_THRESHOLD_MS ? '  → MÁS DE 1 s: el panel va colapsado' : ''}`,
    )

    if (!year?.available) {
      lines.push(`  No disponible: ${year?.description ?? '—'}`, '')
      continue
    }

    lines.push(
      `  Cobertura de facturas de proyecto: ${year.coverage.from ?? 'ninguna'} a ${year.coverage.to ?? '—'} · ventanas sin cobertura: ${year.coverage.incomplete.join(', ') || 'ninguna'}`,
      `  Costos: ${year.costHidden ? 'OCULTOS (utilidad y margen "—")' : 'visibles'} · variación del mes: ${year.declineEvaluation && !year.declineEvaluation.evaluable ? `espera el día hábil ${year.declineEvaluation.minWorkingDays} (hoy ${year.declineEvaluation.elapsed})` : 'visible'}`,
      ...describeSlots('Mes equivalente (columnas: año actual · año anterior · hace 2 años)', year.monthly, year.costHidden),
      ...describeSlots('Acumulado YTD', year.ytd, year.costHidden),
      ...describeSlots('Cierre anual (el año en curso es lo realizado al corte)', year.annual, year.costHidden),
      '',
    )
  }

  return lines.join('\n')
}

async function explain(pool, title, query) {
  const result = await pool.query(`EXPLAIN (ANALYZE, BUFFERS) ${query.sql}`, query.params)

  return [title, ...result.rows.map((row) => `  ${row['QUERY PLAN']}`), '']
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

    const month = monthToMeasure(argument('month'), dataCutoff)
    const runs = Math.max(1, Number(argument('runs') ?? 2))
    const views = viewsToMeasure(argument('brands'))
    const calendar = await loadBusinessCalendar(pool)
    const rows = []

    for (const view of views) {
      const ms = []
      let result = null

      for (let run = 0; run < runs; run += 1) {
        const start = performance.now()

        result = await loadProjectYearOverYear(pool, { brandKeys: view.brandKeys, month, dataCutoff, calendar, costScope: { mode: 'all' } })
        ms.push(Math.round(performance.now() - start))
      }

      rows.push({ view: view.label, ms, result })
    }

    const coverage = (await pool.query(COVERAGE_BY_MONTH_QUERY)).rows
    const lines = [
      `Corte de datos: ${dataCutoff}`,
      '',
      'Facturas de proyecto por mes (documentos activos): ' + (coverage.length > 0 ? `de ${coverage[0].month} a ${coverage.at(-1).month}, ${coverage.length} meses` : 'ninguna'),
      ...coverage.map((item) => `  ${item.month}  ${String(item.documents).padStart(5)} documentos · ${String(item.projects).padStart(4)} proyectos`),
      '',
      formatMeasurement(rows),
    ]

    if (process.argv.includes('--explain')) {
      const plan = buildYearWindowPlan(month, dataCutoff, calendar)

      if (plan.available) {
        for (const view of views) {
          lines.push(
            ...(await explain(pool, `EXPLAIN · ${view.label} · facturas de proyecto por ventana`, projectYearWindowsQuery(view.brandKeys, {}, plan.windows))),
            ...(await explain(pool, `EXPLAIN · ${view.label} · venta total por ventana`, windowRevenueQuery(view.brandKeys, plan.windows))),
          )
        }
      }
    }

    console.log(lines.join('\n'))

    return 0
  } finally {
    await pool.end().catch(() => {})
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main()
    .then((code) => process.exit(code))
    .catch((error) => {
      console.error(error instanceof Error ? error.message : error)
      process.exit(2)
    })
}
