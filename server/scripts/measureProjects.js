// PRJ-001A: read-only measure of the project analysis module on the REAL data: the alive projects, the amount to
// close of the month (all stages and 05-06 weighted), the invoicing of the month, the overdue ones, the "muy poco
// facturado", the moved dates (with the history that exists), the concentration of the weighted amount and how many
// projects left the report (they are not in the latest load and no longer count). It changes nothing.
//
// It does not copy the rules: it calls loadProjectsModule (server/services/projectsService.js), the very read of
// GET /api/projects, so the numbers are the ones the module shows for that view and month.
//
// Run it from server/, as the application user (it loads server/.env from its own location, forces every connection
// to be read only and checks it with SHOW before it reads):
//
//   node scripts/measureProjects.js                                   # month of the cutoff, "Todas"
//   node scripts/measureProjects.js --month=2026-12 --brands=UNVUNIVIEW,ZKTECO
//   node scripts/measureProjects.js --month=all
//   node scripts/measureProjects.js --format=csv > proyectos.csv      # the rows of the table
//   node scripts/measureProjects.js --check-config                    # only the configuration
//
// --brands is the list of brand keys of ONE PM (their "Mis marcas"); without it only "Todas" is measured.

import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'

import { loadBusinessCalendar } from '../services/businessCalendar.js'
import { loadDataCutoff } from '../services/myDayService.js'
import { LATEST_PROJECTS_IMPORT_SQL } from '../services/projectsLatestImport.js'
import { PROJECT_RULES } from '../services/projectRules.js'
import { loadProjectsModule } from '../services/projectsService.js'
import { openReadOnlyPool } from './lib/readOnlyPool.js'

const argument = (name) => process.argv.find((item) => item.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

export function monthToMeasure(value, dataCutoff) {
  const month = value ?? dataCutoff.slice(0, 7)

  if (month !== 'all' && !MONTH.test(month)) {
    throw new Error(`--month debe ser YYYY-MM o all (recibí "${month}")`)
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

/** The projects of stages 01-06 that are NOT in the latest load: they left the report and no longer count. */
export const LEFT_THE_REPORT_QUERY = `
  SELECT p.status_code, COUNT(*) AS projects, SUM(p.amount_to_close) FILTER (WHERE p.currency = 'USD') AS usd
    FROM projects p
   WHERE p.status_code = ANY($1::TEXT[]) AND NOT p.is_duplicate
     AND p.import_id IS DISTINCT FROM ${LATEST_PROJECTS_IMPORT_SQL}
   GROUP BY p.status_code
   ORDER BY p.status_code`

/** One measure of a view: the figures of the indicators and the concentration. */
export function measurementOf({ view, month, module }) {
  const { indicators, concentration } = module

  return {
    view: view.label,
    month,
    projectsImport: module.projectsImport,
    alive: module.total,
    toCloseAll: indicators.toClose.all,
    toCloseMature: indicators.toClose.mature,
    billedMonth: indicators.billedMonth,
    overdue: indicators.overdue,
    lowBilled: indicators.lowBilled,
    movedDates: indicators.movedDates,
    history: module.history,
    concentration,
  }
}

const number = (value) => (value === null || value === undefined ? '—' : Math.round(value).toLocaleString('es-MX'))
const money = (value) => (value === null || value === undefined ? '—' : `$${number(value)}`)
const percent = (value) => (value === null || value === undefined ? '—' : `${(value * 100).toFixed(1)} %`)

export function formatMeasurement(rows, left = []) {
  const lines = []

  for (const row of rows) {
    lines.push(
      `${row.view} · ${row.month === 'all' ? 'todos los meses' : row.month} · proyectos vivos: ${number(row.alive)} · carga de proyectos: ${row.projectsImport ? `#${row.projectsImport.importId} (${row.projectsImport.date})` : 'ninguna'}`,
      `  Por cerrar, todas las etapas (01–06): ${number(row.toCloseAll.count)} proyectos · USD ${number(row.toCloseAll.usd)} · MXN ${money(row.toCloseAll.mxn)}${row.toCloseAll.withoutRate > 0 ? ` · sin tipo de cambio: ${row.toCloseAll.withoutRate}` : ''}`,
      `  Por cerrar E5–E6: ${number(row.toCloseMature.count)} proyectos · USD ${number(row.toCloseMature.usd)} · MXN ${money(row.toCloseMature.mxn)} · neto ${money(row.toCloseMature.netMxn)} · PONDERADO ${money(row.toCloseMature.weightedMxn)}`,
      `  Facturado del mes (ventas de documentos de proyecto): ${row.billedMonth ? `${money(row.billedMonth.mxn)} en ${number(row.billedMonth.projects)} proyectos` : '— (todos los meses)'}`,
      `  Fecha vencida: ${number(row.overdue.count)} · muy poco facturado (< ${percent(row.lowBilled.threshold)}): ${number(row.lowBilled.count)} (sin dato para calcularlo: ${number(row.lowBilled.withoutData)}) · fecha recorrida (≥ ${row.movedDates.minimumDays} días): ${number(row.movedDates.count)}${row.movedDates.hasHistory ? '' : ' (sin historial todavía)'}`,
      `  Historial: ${row.history.hasHistory ? `${number(row.history.snapshots)} filas de ${number(row.history.projects)} proyectos desde ${String(row.history.since).slice(0, 10)}` : 'no hay'}`,
      `  Concentración del ponderado (${number(row.concentration.projects)} proyectos pesan; umbral ${percent(row.concentration.threshold)}): ${row.concentration.alert ? 'ALERTA' : 'sin alerta'} · los 5 primeros pesan ${percent(row.concentration.topShare)}`,
      ...row.concentration.top.map((item) => `    ${item.projectId} · ${item.brandLabel ?? '(sin marca)'} · et ${item.statusCode} · ponderado ${money(item.weightedMxn)} · ${percent(item.share)}${item.alert ? ' ← alerta' : ''}`),
      '',
    )
  }

  lines.push(
    'Proyectos 01–06 que salieron del reporte (no están en la última carga; ya no cuentan en el cierre ni en el módulo):',
    ...(left.length > 0
      ? left.map((item) => `  etapa ${item.status_code}: ${number(item.projects)} proyectos · USD ${number(item.usd)}`)
      : ['  ninguno']),
  )

  return lines.join('\n')
}

const csvCell = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`

export function toCsv(rows) {
  const header = ['proyecto', 'nombre', 'marca_principal', 'marcas_facturadas', 'etapa', 'pm', 'bd', 'ejecutivo', 'sucursal', 'fecha_por_facturar', 'moneda', 'monto_por_cerrar', 'monto_mxn', 'facturado_reporte', 'pct_facturado', 'ponderado_mxn', 'facturado_mes_mxn', 'dias_recorridos', 'cambios_fecha', 'cambios_monto', 'vencida', 'muy_poco_facturado', 'entra_por']

  return [
    header.join(','),
    ...rows.map((row) => [
      row.projectId, row.name, row.primaryBrand?.label, row.billedBrands.map((brand) => brand.label).join(' | '), row.statusCode, row.pm, row.bd,
      row.executive, row.branch, row.estimatedBillingDate, row.currency, row.amountToClose, row.amountToCloseMxn, row.invoicedAmount,
      row.billedPercentage, row.weightedMxn, row.billedMonthMxn, row.history.movedDays, row.history.dateChanges, row.history.amountChanges,
      row.overdue ? 'sí' : 'no', row.lowBilled ? 'sí' : 'no', row.entry,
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

    const month = monthToMeasure(argument('month'), dataCutoff)
    const views = viewsToMeasure(argument('brands'))
    const calendar = await loadBusinessCalendar(pool)
    const measures = []
    let csvRows = []

    for (const view of views) {
      const module = await loadProjectsModule(pool, {
        brandKeys: view.brandKeys,
        month,
        dataCutoff,
        calendar,
        paged: false,
      })

      measures.push(measurementOf({ view, month, module }))
      csvRows = module.rows
    }

    if (argument('format') === 'csv') {
      console.log(toCsv(csvRows))

      return 0
    }

    const left = (await pool.query(LEFT_THE_REPORT_QUERY, [PROJECT_RULES.aliveStatusCodes])).rows

    console.log(`Corte de datos: ${dataCutoff}\n\n${formatMeasurement(measures, left)}`)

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
