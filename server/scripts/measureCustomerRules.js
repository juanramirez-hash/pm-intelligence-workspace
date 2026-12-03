// CU-001B-HOTFIX1: read-only measure of the rules of Clientes on the REAL data: how many customers are in the
// universe (a sale in the last 12 months), how many are "Recuperados" and how many "requieren atención" (and why),
// for the months and the views you ask: "Todos" and the brands of a PM. It changes nothing.
//
// It does not copy the rules: it calls loadCustomerDirectory (server/services/customersService.js), the very read of
// GET /api/customers, so the numbers are the ones the screen shows for that view and period.
//
// Run it from server/, as the application user (it loads server/.env from its own location, forces every connection
// to be read only and checks it with SHOW before it reads):
//
//   node scripts/measureCustomerRules.js                                  # month of the cutoff and the one before, Todos
//   node scripts/measureCustomerRules.js --periods=2026-12,2026-11 --brands=UNVUNIVIEW,ZKTECO
//   node scripts/measureCustomerRules.js --format=csv > clientes.csv
//   node scripts/measureCustomerRules.js --check-config                    # only the configuration
//
// CU-001B-HOTFIX2: "requieren atención" = ONLY "por recuperar" and "caída", each with the minimum of $1,000. The
// measure reports it by reason, how many customers the minimum leaves out (below the minimum) and, apart, the
// "inactivos y perdidos" (the status, which no longer counts as attention).
//
// --brands is the list of brand keys of ONE PM (their "Mis clientes"); without it only "Todos" is measured.
// References measured in production after CU-001B-HOTFIX1 (Todos): December, day 3: universe 5,466, recovered 42,
// attention 3,415 (lost 1,051 · inactive 1,229 · por recuperar 1,135); November: attention 4,218 (lost 1,197 ·
// inactive 1,203 · por recuperar 734 · caída 1,084). That attention included lost and inactive and had no minimum.

import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'

import { loadBusinessCalendar } from '../services/businessCalendar.js'
import { CUSTOMER_RULES } from '../services/customerRules.js'
import { loadCustomerDirectory } from '../services/customersService.js'
import { shiftMonth } from '../services/metricPeriods.js'
import { loadDataCutoff } from '../services/myDayService.js'
import { openReadOnlyPool } from './lib/readOnlyPool.js'

const argument = (name) => process.argv.find((item) => item.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null

const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/

/** The months to measure: the ones asked for, or the month of the cutoff and the one before it. */
export function periodsToMeasure(value, dataCutoff) {
  const asked = value ? value.split(',').map((item) => item.trim()).filter(Boolean) : []

  if (asked.length > 0) {
    const invalid = asked.find((item) => !PERIOD.test(item))

    if (invalid) {
      throw new Error(`--periods debe ser YYYY-MM[,YYYY-MM] (recibí "${invalid}")`)
    }

    return asked
  }

  const current = dataCutoff.slice(0, 7)

  return [current, shiftMonth(current, -1)]
}

/** The views to measure: "Todos" and, when a list of brand keys comes, "Mis clientes" of that PM. */
export function viewsToMeasure(brandsValue) {
  const brands = brandsValue ? brandsValue.split(',').map((item) => item.trim()).filter(Boolean) : []

  return [
    { label: 'Todos', brandKeys: null },
    ...(brands.length > 0 ? [{ label: `Un PM (${brands.join(', ')})`, brandKeys: brands }] : []),
  ]
}

/** One line of the measure from the directory of a view and period (the same kpis as the screen). */
export function measurementRow({ period, view, directory }) {
  const kpis = directory.kpis

  return {
    period,
    view: view.label,
    window: directory.windows.comparison
      ? `${directory.windows.comparison.currentFrom} a ${directory.windows.comparison.currentTo}`
      : null,
    elapsed: directory.evaluation.elapsed,
    total: directory.evaluation.total,
    evaluable: directory.evaluation.evaluable,
    universe: kpis.customers,
    withSalesInPeriod: kpis.activeCustomers,
    new: kpis.statusCounts.new,
    recovered: kpis.statusCounts.recovered,
    active: kpis.statusCounts.active,
    inactive: kpis.statusCounts.inactive,
    lost: kpis.statusCounts.lost,
    // CU-001B-HOTFIX2: "requieren atención" (por recuperar + caída) and, apart, the status inactive + lost.
    attention: kpis.attentionCustomers,
    attentionByReason: kpis.attentionByReason,
    belowMinimum: kpis.belowMinimum,
    idle: kpis.idleCustomers,
    excluded: kpis.excluded.customers,
  }
}

const number = (value) => (value === null || value === undefined ? '—' : Number(value).toLocaleString('es-MX'))

export function formatMeasurement(rows) {
  const lines = []

  for (const row of rows) {
    lines.push(
      `${row.period} · ${row.view} · ventana ${row.window ?? 'sin ventana comparable'} · día hábil ${row.elapsed} de ${row.total}${row.evaluable ? '' : ' (la caída aún no se evalúa)'}`,
      `  Universo (venta en los últimos ${CUSTOMER_RULES.universeMonths} meses): ${number(row.universe)} · con venta en el periodo: ${number(row.withSalesInPeriod)} · excluidas: ${number(row.excluded)}`,
      `  Estado: nuevos ${number(row.new)} · RECUPERADOS ${number(row.recovered)} · activos ${number(row.active)} · inactivos ${number(row.inactive)} · perdidos ${number(row.lost)}`,
      `  REQUIEREN ATENCIÓN: ${number(row.attention)} (por recuperar ${number(row.attentionByReason.to_recover)} · caída ${number(row.attentionByReason.decline)})`,
      `  Los deja fuera el mínimo de $${number(CUSTOMER_RULES.minimumListedAmount)}: por recuperar ${number(row.belowMinimum.to_recover)} · caída ${number(row.belowMinimum.decline)}`,
      `  INACTIVOS Y PERDIDOS (estado): ${number(row.idle)} (inactivos ${number(row.inactive)} · perdidos ${number(row.lost)}), ya no cuentan como atención`,
      '',
    )
  }

  return lines.join('\n')
}

export function toCsv(rows) {
  const header = ['periodo', 'vista', 'dia_habil', 'dias_habiles', 'universo', 'con_venta_periodo', 'nuevos', 'recuperados', 'activos', 'inactivos', 'perdidos', 'requieren_atencion', 'por_recuperar', 'caida', 'fuera_por_minimo_por_recuperar', 'fuera_por_minimo_caida', 'inactivos_y_perdidos', 'excluidas']

  return [
    header.join(','),
    ...rows.map((row) => [
      row.period, `"${row.view}"`, row.elapsed, row.total, row.universe, row.withSalesInPeriod, row.new, row.recovered, row.active,
      row.inactive, row.lost, row.attention, row.attentionByReason.to_recover, row.attentionByReason.decline,
      row.belowMinimum.to_recover, row.belowMinimum.decline, row.idle, row.excluded,
    ].join(',')),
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

    const periods = periodsToMeasure(argument('periods'), dataCutoff)
    const views = viewsToMeasure(argument('brands'))
    const calendar = await loadBusinessCalendar(pool)
    const rows = []

    for (const period of periods) {
      for (const view of views) {
        const directory = await loadCustomerDirectory(pool, {
          brandKeys: view.brandKeys,
          period,
          cutoff: dataCutoff,
          calendar,
          sections: ['summary'],
          limit: 1,
          offset: 0,
        })

        if (directory.empty) {
          console.error(`${period}: sin ventana comparable (el periodo es posterior al corte).`)
          continue
        }

        rows.push(measurementRow({ period, view, directory }))
      }
    }

    console.log(argument('format') === 'csv' ? toCsv(rows) : `Corte de datos: ${dataCutoff}\n\n${formatMeasurement(rows)}`)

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
