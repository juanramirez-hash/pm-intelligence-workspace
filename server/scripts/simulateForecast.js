// MB-002: read-only simulation of the month close. Run it BEFORE putting the
// new close in front of the screens. It writes nothing: every query is a SELECT
// inside BEGIN READ ONLY ... ROLLBACK.
//
// Usage (from server/, as the application user):
//   node scripts/simulateForecast.js                       # cutoff 2026-11-26
//   node scripts/simulateForecast.js --cutoff=2026-11-26 [--period=2026-11] [--from-db] [--brands=BELDEN,UNV]
//
// For the cutoff month it prints, per brand and for the portfolio:
//   - real sales to the cutoff, split in transactional and billed projects;
//   - the close TODAY in Mi día: sales / elapsed business days x total (the
//     pace of the total sales, with the business calendar);
//   - the close of the OLD Pronóstico, APPROXIMATED here: blend of the four
//     methods (run rate with the days of the quota template, average of the 6
//     closed months, trend of the last 4, same month of the previous year) with
//     weights 0.5 / 0.25 / 0.15 / 0.10 over the available ones, never below the
//     real transactional sales, plus the billed projects and the mature
//     pipeline at 100 %. The real old screen runs in the browser with its own
//     model, so this column is an approximation to compare orders of
//     magnitude, not a copy;
//   - the NEW close with its composition: real + transactional pace x remaining
//     days + mature pipeline weighted (06 = 80 %, 05 = 60 %), and the quota
//     attainment of each close.
// It also checks the new split of project sales against the existing
// reconciliation of the server (project revenue of the month): they must agree.
//
// The business calendar is the one of the CAL-001 seed unless --from-db is given
// (after migration 043).

import {
  BUSINESS_CALENDAR_SEED,
  createBusinessCalendar,
  EMPTY_CALENDAR,
  loadBusinessCalendar,
} from '../services/businessCalendar.js'

import {
  computeForecast,
  loadDatasetPeriods,
  loadProjectSplit,
  resolveHistory,
} from '../services/forecastService.js'

import {
  monthEnd,
  shiftMonth,
  weekdaysBetween,
} from '../services/metricPeriods.js'

import {
  loadActiveBrandKeys,
  loadBrandLabels,
  loadDataCutoff,
  loadTargets,
} from '../services/myDayService.js'

import {
  resolvePeriodWindow,
} from '../services/myDayRules.js'

const money = (value) =>
  value === null || value === undefined ? '—' : Math.round(value).toLocaleString('en-US')
const percent = (value) => (value === null || value === undefined ? '—' : `${(value * 100).toFixed(1)}%`)
const isNumber = (value) => typeof value === 'number' && Number.isFinite(value)

// -- The old Pronóstico, approximated ---------------------------------------------

const OLD_WEIGHTS = Object.freeze({ runRate: 0.5, average: 0.25, trend: 0.15, seasonal: 0.1 })
const OLD_TREND_PERIODS = 4

/** Linear projection of the next value (same as the old engine, never below 0). */
export function linearProjection(values) {
  if (values.length < 2) {
    return null
  }

  const xAverage = (values.length - 1) / 2
  const yAverage = values.reduce((total, value) => total + value, 0) / values.length
  let numerator = 0
  let denominator = 0

  values.forEach((value, index) => {
    numerator += (index - xAverage) * (value - yAverage)
    denominator += (index - xAverage) ** 2
  })

  if (denominator === 0) {
    return values.at(-1) ?? 0
  }

  const slope = numerator / denominator

  return Math.max(0, yAverage - slope * xAverage + slope * values.length)
}

/**
 * The transactional close of the old engine for one brand.
 * template: working days of the quota template (null = none); weekdaysElapsed:
 * Monday-to-Friday days to the cutoff (the old rule, no calendar).
 */
export function oldTransactionalClose({ actual, template, weekdaysElapsed, lookback, seasonal }) {
  const total = isNumber(template) && template > 0 ? template : null
  const elapsed = total !== null ? Math.min(total, weekdaysElapsed) : null

  if (total !== null && elapsed !== null && elapsed >= total) {
    return { close: actual, methods: { closed: true } }
  }

  const methods = {
    runRate: total !== null && elapsed > 0 ? actual * (total / elapsed) : null,
    average: lookback.length > 0 ? lookback.reduce((sum, value) => sum + value, 0) / lookback.length : null,
    trend: linearProjection(lookback.slice(-OLD_TREND_PERIODS)),
    seasonal: isNumber(seasonal) ? seasonal : null,
  }
  const available = Object.entries(methods).filter(([, value]) => value !== null)
  const weight = available.reduce((sum, [name]) => sum + OLD_WEIGHTS[name], 0)

  if (weight === 0) {
    return { close: null, methods }
  }

  const blended = available.reduce((sum, [name, value]) => sum + value * (OLD_WEIGHTS[name] / weight), 0)

  return { close: Math.max(blended, actual), methods }
}

/** The old total close: transactional + billed projects + mature pipeline at 100 %. */
export function oldTotalClose({ transactionalClose, projectActual, matureRaw }) {
  return transactionalClose === null ? null : transactionalClose + projectActual + matureRaw
}

// -- Tables ----------------------------------------------------------------------------

/** Rows of the comparison: today (Mi día), the old Pronóstico (approx.) and the new close. */
export function buildComparison({ forecast, workingDays, oldByBrand }) {
  const today = (revenue) =>
    workingDays.elapsed > 0 ? (revenue / workingDays.elapsed) * workingDays.total : null

  const line = (item, old) => ({
    label: item.brandLabel ?? 'CARTERA',
    revenue: item.revenue,
    transactional: item.transactional,
    project: item.project,
    todayMiDia: workingDays.remaining > 0 ? today(item.revenue) : item.revenue,
    oldForecast: old ?? null,
    paceRemaining: item.paceRemaining,
    pipelineWeighted: item.pipelineWeighted,
    close: item.close,
    target: item.target ?? null,
    attainmentToday: item.target > 0
      ? (workingDays.remaining > 0 ? today(item.revenue) : item.revenue) / item.target
      : null,
    attainmentOld: item.target > 0 && old !== null && old !== undefined ? old / item.target : null,
    attainment: item.attainment,
  })

  const brands = forecast.brands.map((brand) => line(brand, oldByBrand.get(brand.brandKey)))
  const sum = (pick) => brands.reduce((total, row) => total + (pick(row) ?? 0), 0)
  const oldKnown = brands.every((row) => row.oldForecast !== null)
  const portfolio = line(
    { ...forecast.portfolio, brandLabel: 'CARTERA' },
    oldKnown ? sum((row) => row.oldForecast) : null,
  )

  return { brands, portfolio }
}

function printTable(title, comparison) {
  const cell = (value, width) => String(value).padStart(width)
  const head = 'Marca'.padEnd(26) + ['Venta real', 'Transacc.', 'Proyectos', 'Mi día hoy', 'Pron. viejo*', 'Ritmo rest.', 'Pipeline pond.', 'CIERRE NUEVO', 'Cuota'].map((text) => cell(text, 14)).join('')

  console.log(title)
  console.log(head + '  Avance hoy / viejo / nuevo')

  const render = (row) =>
    row.label.slice(0, 25).padEnd(26) +
    [row.revenue, row.transactional, row.project, row.todayMiDia, row.oldForecast, row.paceRemaining, row.pipelineWeighted, row.close, row.target]
      .map((value) => cell(money(value), 14)).join('') +
    `  ${percent(row.attainmentToday)} / ${percent(row.attainmentOld)} / ${percent(row.attainment)}`

  for (const row of comparison.brands) {
    console.log(render(row))
  }

  console.log('-'.repeat(head.length + 30))
  console.log(render(comparison.portfolio))
  console.log('')
}

async function main() {
  const args = process.argv.slice(2)
  const option = (name, fallback) => args.find((arg) => arg.startsWith(`--${name}=`))?.split('=')[1] ?? fallback
  const cutoffArg = option('cutoff', '2026-11-26')

  if (!/^\d{4}-\d{2}-\d{2}$/.test(cutoffArg)) {
    console.error('Uso: node scripts/simulateForecast.js [--cutoff=YYYY-MM-DD] [--period=YYYY-MM] [--brands=A,B] [--from-db]')
    process.exit(1)
  }

  await import('dotenv/config')

  const { pool } = await import('../db/pool.js')
  const period = option('period', cutoffArg.slice(0, 7))
  const only = (option('brands', '') ?? '').split(',').map((name) => name.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')).filter(Boolean)
  const client = await pool.connect()

  try {
    await client.query('BEGIN READ ONLY')

    const calendar = args.includes('--from-db')
      ? await loadBusinessCalendar(client)
      : createBusinessCalendar([...BUSINESS_CALENDAR_SEED])
    const dataCutoff = (await loadDataCutoff(client)) ?? cutoffArg
    // The simulation uses the cutoff of the data unless a smaller one is given.
    const cutoff = cutoffArg < dataCutoff ? cutoffArg : dataCutoff
    const window = resolvePeriodWindow(period, cutoff, calendar)
    let brandKeys = await loadActiveBrandKeys(client, period, shiftMonth(period, -1))

    if (only.length > 0) {
      brandKeys = brandKeys.filter((key) => only.includes(key))
    }

    console.log(`Cierre del mes ${period} con corte ${cutoff} · días hábiles ${window.workingDays.elapsed} de ${window.workingDays.total} (restan ${window.workingDays.remaining})`)
    console.log(args.includes('--from-db') ? 'Calendario leído de business_calendar.' : 'Calendario interno del script (semilla de la migración 043).')
    console.log(`Marcas: ${brandKeys.length}. No se escribe nada.\n`)

    const forecast = await computeForecast({
      pool: client,
      period,
      dataCutoff: cutoff,
      calendar,
      brandKeys,
      includeUnattributed: true,
      allBrands: only.length === 0,
      costScope: { mode: 'all' },
    })

    // The old Pronóstico, approximated, with the same facts.
    const datasetPeriods = await loadDatasetPeriods(client)
    const history = resolveHistory(period, datasetPeriods)
    const seasonalPeriod = shiftMonth(period, -12)
    const from = history.lookback[0] ? `${history.lookback[0]}-01` : `${period}-01`
    const [historyRows, seasonalRows, targets] = await Promise.all([
      loadProjectSplit(client, from, cutoff, brandKeys),
      history.hasSeasonalReference ? loadProjectSplit(client, `${seasonalPeriod}-01`, monthEnd(seasonalPeriod), brandKeys) : [],
      loadTargets(client, brandKeys, period),
    ])
    const transactionalOf = (rows, brandKey, periodId) =>
      rows
        .filter((row) => row.brandKey === brandKey && row.periodId === periodId)
        .reduce((total, row) => total + row.revenue - row.projectRevenue, 0)
    const weekdaysElapsed = weekdaysBetween(`${period}-01`, cutoff < monthEnd(period) ? cutoff : monthEnd(period), EMPTY_CALENDAR)
    const matureRaw = new Map()

    for (const project of forecast.projects.included) {
      if (project.brandKey && isNumber(project.amountMxn) && ['included', 'no-remaining-days'].includes(project.contribution)) {
        matureRaw.set(project.brandKey, (matureRaw.get(project.brandKey) ?? 0) + project.amountMxn)
      }
    }

    const oldByBrand = new Map()

    for (const brandKey of brandKeys) {
      const brand = forecast.byBrand.get(brandKey)
      const old = oldTransactionalClose({
        actual: brand.transactional,
        template: targets.get(brandKey)?.workingDays ?? null,
        weekdaysElapsed,
        lookback: history.lookback.map((periodId) => transactionalOf(historyRows, brandKey, periodId)),
        seasonal: history.hasSeasonalReference ? transactionalOf(seasonalRows, brandKey, seasonalPeriod) : null,
      })

      oldByBrand.set(brandKey, oldTotalClose({
        transactionalClose: old.close,
        projectActual: brand.project,
        matureRaw: matureRaw.get(brandKey) ?? 0,
      }))
    }

    const labels = await loadBrandLabels(client, brandKeys)
    const named = { ...forecast, brands: forecast.brands.map((brand) => ({ ...brand, brandLabel: labels.get(brand.brandKey) ?? brand.brandLabel })) }

    printTable(
      `== Cierre por marca (importes en MXN). * Pronóstico viejo APROXIMADO (ver el encabezado del script)`,
      buildComparison({ forecast: named, workingDays: window.workingDays, oldByBrand }),
    )

    const unattributed = forecast.projects.included.filter((row) => row.brandKey === null && row.entersClose)

    if (unattributed.length > 0) {
      console.log(`Pipeline ponderado de proyectos sin marca (solo en la cartera): ${money(unattributed.reduce((total, row) => total + (row.weightedMxn ?? 0), 0))}\n`)
    }

    console.log(`== Pipeline del mes: ${forecast.projects.totals.included} proyectos 05–06 entran · bruto neto ${money(forecast.projects.totals.rawMxn)} · ponderado ${money(forecast.projects.totals.weightedMxn)} · oportunidad 03–04 fuera del cierre ${money(forecast.projects.totals.opportunityMxn)}`)

    for (const row of forecast.projects.included.slice(0, 15)) {
      console.log(`  ${String(row.projectId).padEnd(14)} ${String(row.brandLabel ?? 'sin marca').padEnd(18)} ${row.statusCode} ${String(row.contribution).padEnd(18)} monto ${money(row.amountMxn).padStart(12)} facturado después de la carga ${money(row.billedAfterImportMxn).padStart(11)} neto ${money(row.netMxn).padStart(12)} ponderado ${money(row.weightedMxn).padStart(12)}`)
    }

    console.log('')
    console.log(`== Calidad: ${forecast.quality.affectsClose ? '' : 'nada afecta el cierre'}`)

    for (const item of forecast.quality.items) {
      console.log(`  - ${item.message}`)
    }

    console.log('')

    // The new split against the existing reconciliation of the server.
    const { loadProjectBillingReconciliationSummary } = await import('../services/projectBillingReconciliationReadService.js')
    const summary = await loadProjectBillingReconciliationSummary(client)
    const existing = summary.periods.find((item) => item.periodId === period)?.project.revenue ?? null
    const split = forecast.portfolio.project

    console.log('== Verificación del desglose contra la conciliación que ya existe en el servidor')
    console.log(`  Venta de proyectos del mes, desglose nuevo (marcas listadas): ${money(split)}`)
    console.log(`  Venta de proyectos del mes, conciliación existente (todas las marcas): ${money(existing)}`)
    console.log(`  Diferencia: ${money(existing === null ? null : existing - split)} ${existing !== null && Math.abs(existing - split) < 1 ? '(coinciden)' : '(revisar: ventas de marcas fuera de la lista o sin marca)'}`)
  } finally {
    await client.query('ROLLBACK').catch(() => {})
    client.release()
    await pool.end()
  }
}

// Only when it is run as a script (the tests import the functions).
if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/simulateForecast.js')) {
  main().catch((error) => {
    console.error(error)
    process.exit(1)
  })
}
