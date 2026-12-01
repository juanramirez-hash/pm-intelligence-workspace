// MB-003: read-only simulation of the brand "Inteligencia". Run it BEFORE the
// screen is built. It writes nothing: every query is a SELECT inside
// BEGIN READ ONLY ... ROLLBACK.
//
// Usage (from server/, as the application user):
//   node scripts/simulateBrandIntelligence.js
//   node scripts/simulateBrandIntelligence.js --cutoff=2026-11-26,2026-11-30 \
//     --brands="BELDEN,UNV (UNIVIEW),STREAMAX - MERIVA,ZKTECO,AJAX,KIDDE" [--from-db]
//
// For each brand and cutoff it prints, side by side:
//   NEW  the four blocks of MB-003 (health with its four traffic lights, the
//        compliance of the month, the 3-line summary, the table of risks and
//        opportunities and the plan of at most 5 actions);
//   OLD  the numbers of the old tab that can be reproduced from the database
//        with the formulas of the old client engine (brandCommercialIntelligence,
//        brandForecastIntelligence, brandExecutiveActionCenter, the health
//        score): Executive Score and its components, probability of reaching the
//        quota, expected recovery (65 %), the "clientes que dejaron de comprar"
//        count with the old window and the revenue gap.
// The old tab runs in the browser with its own model, so this OLD column is a
// reproduction of the formulas, not a copy of the screen: compare orders of
// magnitude and the reason of each difference.
//
// The business calendar is the one of the CAL-001 seed unless --from-db is given
// (after migration 043). A cutoff later than the data is cut to the data.

import {
  BUSINESS_CALENDAR_SEED,
  createBusinessCalendar,
  loadBusinessCalendar,
} from '../services/businessCalendar.js'

import {
  moneyText,
  monthLabel,
  percentText,
  signedPercentText,
} from '../services/brandIntelligenceRules.js'

import {
  computeBrandIntelligence,
} from '../services/brandIntelligenceService.js'

import {
  normalizeBrandKey,
} from '../middleware/requireBrandScope.js'

import {
  monthEnd,
  shiftMonth,
} from '../services/metricPeriods.js'

import {
  loadBrandLabels,
  loadDataCutoff,
  loadTargets,
  loadWindowMetrics,
} from '../services/myDayService.js'

import {
  resolvePeriodWindow,
} from '../services/myDayRules.js'

import {
  serialQueryable,
} from './simulateForecast.js'

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value)
const round1 = (value) => Math.round(value * 10) / 10
const clamp = (value, minimum = 0, maximum = 100) => Math.min(maximum, Math.max(minimum, value))
const toNumber = (value) => {
  const parsed = Number(value)

  return Number.isFinite(parsed) ? parsed : 0
}

// -- The OLD engine, reproduced (client: src/core/decision/brands, business/health) -----------------

/** Weekdays (Monday to Friday, no holidays) of the period through the data end, capped by the quota template. */
export function oldElapsedDays(period, dataEnd, templateDays) {
  if (!Number.isInteger(templateDays) || templateDays <= 0 || !dataEnd) {
    return null
  }

  const [year, month] = period.split('-').map(Number)
  const end = new Date(`${dataEnd}T12:00:00Z`)
  const endYear = end.getUTCFullYear()
  const endMonth = end.getUTCMonth() + 1

  if (endYear > year || (endYear === year && endMonth > month)) {
    return templateDays
  }

  if (endYear < year || (endYear === year && endMonth < month)) {
    return 0
  }

  let count = 0

  for (let day = 1; day <= end.getUTCDate(); day += 1) {
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay()

    if (weekday !== 0 && weekday !== 6) {
      count += 1
    }
  }

  return Math.min(templateDays, count)
}

/**
 * The old "probabilidad de cumplir la cuota":
 * clamp(50 + (projected/target - 1) x 90 + (pace - 1) x 35 + elapsed x 0.8).
 * No closed-month branch (that is one of the defects of the old tab).
 */
export function oldProbability({ revenue, target, templateDays, elapsed }) {
  if (!isNumber(target) || target <= 0 || !isNumber(elapsed) || elapsed <= 0 || !isNumber(templateDays) || templateDays <= 0) {
    return null
  }

  const projected = (revenue / elapsed) * templateDays
  const expectedToDate = (target * elapsed) / templateDays
  const pace = expectedToDate > 0 ? revenue / expectedToDate : null

  if (pace === null) {
    return null
  }

  return round1(clamp(50 + (projected / target - 1) * 90 + (pace - 1) * 35 + elapsed * 0.8))
}

/** The old window: the 3rd-to-last completed month of the dataset is the base; the last 2 are the inactivity. */
export function oldLossWindow(datasetPeriods, dataEnd) {
  const completed = [...datasetPeriods].sort().filter((periodId) => monthEnd(periodId) <= dataEnd)

  if (completed.length < 3) {
    return null
  }

  return {
    base: completed.at(-3),
    inactive: completed.slice(-2),
  }
}

/** The old "recuperación esperada": 65 % of the base revenue of the lost customers; coverage of the gap. */
export function oldRecovery({ lostBaseRevenue, gap }) {
  const expected = lostBaseRevenue * 0.65
  const coverage = !isNumber(gap) ? null : gap <= 0 ? 1 : Math.min(1, expected / gap)

  return { expected, coverage }
}

const HEALTH_WEIGHTS = Object.freeze({ revenue: 25, grossProfit: 20, margin: 15, forecast: 15, pace: 10 })

/** The old Health Score: weighted mean of the evaluable components (customers, products and trend are never evaluated). */
export function oldHealthScore({ revenue, grossProfit, target, targetGrossProfit, targetMargin, templateDays, elapsed }) {
  const ratio = (value, goal) => (isNumber(goal) && goal > 0 ? value / goal : null)
  const margin = revenue > 0 ? grossProfit / revenue : null
  const projected = isNumber(elapsed) && elapsed > 0 && isNumber(templateDays) ? (revenue / elapsed) * templateDays : null
  const expectedToDate = isNumber(elapsed) && isNumber(templateDays) && templateDays > 0 && isNumber(target) ? (target * elapsed) / templateDays : null
  const scores = {
    revenue: ratio(revenue, target),
    grossProfit: ratio(grossProfit, targetGrossProfit),
    margin: margin !== null ? ratio(margin, targetMargin) : null,
    forecast: projected !== null ? ratio(projected, target) : null,
    pace: expectedToDate ? revenue / expectedToDate : null,
  }
  let weighted = 0
  let weights = 0

  for (const [key, value] of Object.entries(scores)) {
    if (value !== null) {
      weighted += clamp(value * 100) * HEALTH_WEIGHTS[key]
      weights += HEALTH_WEIGHTS[key]
    }
  }

  return { score: weights === 0 ? null : round1(weighted / weights), scores }
}

export const OLD_GRADES = [
  { from: 85, label: 'Excelente' },
  { from: 70, label: 'Saludable' },
  { from: 55, label: 'Atención' },
  { from: 40, label: 'Riesgo' },
  { from: -Infinity, label: 'Crítico' },
]

/** The old Executive Score: health 40 + target 30 + customer retention 20 + product continuity 10. */
export function oldExecutiveScore({ health, attainments, previousCustomers, lostCustomers, previousProducts, lostProducts }) {
  const valid = attainments.filter(isNumber).map((value) => clamp(value * 100))
  const target = valid.length === 0 ? 50 : valid.reduce((total, value) => total + value, 0) / valid.length
  const retain = (previous, lost) => (!isNumber(previous) || previous <= 0 ? 100 : clamp(((previous - lost) / previous) * 100))
  const components = [
    { key: 'health', score: health ?? 50, weight: 40 },
    { key: 'target', score: target, weight: 30 },
    { key: 'customers', score: retain(previousCustomers, lostCustomers), weight: 20 },
    { key: 'products', score: retain(previousProducts, lostProducts), weight: 10 },
  ].map((item) => ({ ...item, weighted: round1((item.score * item.weight) / 100) }))
  const score = round1(components.reduce((total, item) => total + item.weighted, 0))

  return { score, label: OLD_GRADES.find((grade) => score >= grade.from).label, components }
}

// -- Reads of the OLD numbers (read only) ------------------------------------------------------------------

export function oldLostCustomersQuery(brandKey, window) {
  return {
    sql: `SELECT COUNT(*) AS customers, COALESCE(SUM(base_revenue), 0) AS base_revenue
            FROM (SELECT m.customer_id, SUM(m.revenue) AS base_revenue
                    FROM brand_customer_period_metrics m
                   WHERE m.brand_key = $1 AND m.period_id = $2
                     AND NOT EXISTS (
                       SELECT 1 FROM brand_customer_period_metrics r
                        WHERE r.brand_key = m.brand_key AND r.customer_id = m.customer_id
                          AND r.period_id = ANY($3::TEXT[]))
                   GROUP BY m.customer_id) lost`,
    params: [brandKey, window.base, window.inactive],
  }
}

export function oldLostProductsQuery(brandKey, window) {
  return {
    sql: `WITH monthly AS (
            SELECT UPPER(BTRIM(f.product_name)) AS item_key, TO_CHAR(f.sale_date, 'YYYY-MM') AS period_id
              FROM sales_facts f
             WHERE brand_key(f.brand) = $1
               AND TO_CHAR(f.sale_date, 'YYYY-MM') = ANY($2::TEXT[])
               AND NULLIF(BTRIM(f.product_name), '') IS NOT NULL
             GROUP BY 1, 2)
          SELECT COUNT(*) AS products
            FROM monthly m
           WHERE m.period_id = $3
             AND NOT EXISTS (SELECT 1 FROM monthly r WHERE r.item_key = m.item_key AND r.period_id = ANY($4::TEXT[]))`,
    params: [brandKey, [window.base, ...window.inactive], window.base, window.inactive],
  }
}

async function readOld(db, { brandKey, period, cutoff, datasetPeriods }) {
  const dataEnd = cutoff
  const targets = await loadTargets(db, [brandKey], period)
  const target = targets.get(brandKey) ?? null
  const upTo = cutoff < monthEnd(period) ? cutoff : monthEnd(period)
  const previousPeriod = shiftMonth(period, -1)
  const comparison = {
    currentFrom: `${period}-01`,
    currentTo: upTo,
    previousFrom: `${previousPeriod}-01`,
    previousTo: monthEnd(previousPeriod),
  }
  const metrics = await loadWindowMetrics(db, [brandKey], comparison)
  const current = metrics.current.get(brandKey) ?? { revenue: 0, grossProfit: 0 }
  const previous = metrics.previous.get(brandKey) ?? { customers: 0, products: 0 }
  const lossWindow = oldLossWindow(datasetPeriods, dataEnd)
  const lostCustomers = lossWindow
    ? (await db.query(...Object.values(oldLostCustomersQuery(brandKey, lossWindow)))).rows[0]
    : { customers: 0, base_revenue: 0 }
  const lostProducts = lossWindow
    ? (await db.query(...Object.values(oldLostProductsQuery(brandKey, lossWindow)))).rows[0]
    : { products: 0 }
  const templateDays = target?.workingDays ?? null
  const elapsed = oldElapsedDays(period, dataEnd, templateDays)
  const revenueGap = isNumber(target?.revenue) ? Math.max(target.revenue - current.revenue, 0) : null
  const health = oldHealthScore({
    revenue: current.revenue,
    grossProfit: current.grossProfit,
    target: target?.revenue ?? null,
    targetGrossProfit: target?.grossProfit ?? null,
    targetMargin: target?.grossMargin ?? null,
    templateDays,
    elapsed,
  })
  const ratio = (value, goal) => (isNumber(goal) && goal > 0 ? value / goal : null)
  const margin = current.revenue > 0 ? current.grossProfit / current.revenue : null
  const executive = oldExecutiveScore({
    health: health.score,
    attainments: [
      ratio(current.revenue, target?.revenue),
      ratio(current.grossProfit, target?.grossProfit),
      margin !== null ? ratio(margin, target?.grossMargin) : null,
    ],
    previousCustomers: previous.customers,
    lostCustomers: toNumber(lostCustomers.customers),
    previousProducts: previous.products,
    lostProducts: toNumber(lostProducts.products),
  })

  return {
    templateDays,
    elapsed,
    window: lossWindow,
    probability: oldProbability({ revenue: current.revenue, target: target?.revenue ?? null, templateDays, elapsed }),
    recovery: oldRecovery({ lostBaseRevenue: toNumber(lostCustomers.base_revenue), gap: revenueGap }),
    lostCustomers: toNumber(lostCustomers.customers),
    lostProducts: toNumber(lostProducts.products),
    revenueGap,
    health,
    executive,
    revenue: current.revenue,
    target: target?.revenue ?? null,
    attainment: ratio(current.revenue, target?.revenue),
  }
}

// -- Printing ---------------------------------------------------------------------------------------------------

const BAND = { green: 'verde', amber: 'ámbar', red: 'rojo' }

function variationText(value) {
  return isNumber(value) ? `${value >= 0 ? '+' : ''}${(value * 100).toFixed(1)} %` : '—'
}

/** The NEW blocks as lines of text. */
export function formatNew(result) {
  const lines = ['  NUEVO · bloques de MB-003']
  const { health, month } = result

  if (month.state === 'after-cutoff') {
    return [...lines, `    ${month.text}`]
  }

  lines.push('    1. Estado de la marca')
  lines.push(`       Salud: ${health?.stateLabel ?? 'sin datos suficientes'} (meses cerrados hasta ${monthLabel(health?.last)})`)

  for (const item of health?.components ?? []) {
    const data = item.costHidden
      ? 'sin acceso a costos'
      : item.band === null
        ? 'sin dato para comparar'
        : `${item.key === 'margin' ? percentText(item.current) : item.current?.toLocaleString('en-US')} contra ${item.key === 'margin' ? percentText(item.comparison) : item.comparison?.toLocaleString('en-US')} → ${variationText(item.variation)} · ${BAND[item.band]}`

    lines.push(`         - ${item.label}: ${data}`)
  }

  lines.push(`       Cumplimiento del mes: ${month.text}`)

  if (month.state === 'open') {
    lines.push(`         avance ${percentText(month.attainment)} · brecha ${moneyText(month.gap)} · venta diaria necesaria ${moneyText(month.neededDaily)} · probabilidad ${month.outlook ?? '—'}`)
  } else if (month.state === 'closed') {
    lines.push(`         brecha final ${moneyText(month.gap)}`)
  }

  lines.push('    2. Resumen')

  for (const [label, key] of [['Qué pasa', 'happens'], ['Por qué importa', 'matters'], ['Qué hacer hoy', 'today']]) {
    lines.push(`       ${label}: ${result.summary[key]?.text ?? '—'}`)
  }

  lines.push('    3. Riesgos y oportunidades')

  if (result.signals.length === 0) {
    lines.push('       (sin señales con número)')
  }

  for (const item of result.signals) {
    const extra = item.code === 'clientes-que-bajan'
      ? ` · venta neta de la marca en el mismo periodo ${signedPercentText(item.netVariation)}${item.stoppedAmount ? ` · ${moneyText(item.stoppedAmount)} de la caída son clientes sin ninguna compra en esos 3 meses` : ''}`
      : ''

    lines.push(`       - ${item.type === 'risk' ? 'Riesgo' : 'Oportunidad'} · ${item.title} · impacto ${moneyText(item.amount)} · ${item.data} → pestaña ${item.link.tab}${item.link.filter ? ` (${item.link.filter})` : ''}${item.moreNote ? ` · ${item.moreNote}` : ''}${extra}`)

    if (item.code === 'caida-de-venta' || item.code === 'clientes-que-bajan') {
      for (const row of item.rows.slice(0, 10)) {
        lines.push(`           · ${row.customerName ?? row.customerId ?? '—'} ${moneyText(row.decline)}`)
      }
    }
  }

  lines.push('    4. Plan de acción')

  if (result.plan.length === 0) {
    lines.push('       (sin acciones)')
  }

  for (const item of result.plan) {
    const probability = item.probability?.kind === 'historical'
      ? `${(item.probability.rate * 100).toFixed(1)} % (tasa de ${item.probability.observations} observaciones)`
      : item.probability?.kind === 'outlook' ? item.probability.state : '—'

    lines.push(`       ${item.rank}. ${item.title} · impacto ${moneyText(item.amount)} · recuperable esperado ${moneyText(item.expectedAmount)} · probabilidad ${probability}${item.existingAction ? ` · ya existe la acción #${item.existingAction.id}` : ''}`)
  }

  const rates = result.recovery
  lines.push(`       Tasas observadas (12 meses): clientes ${rates?.customers ? `${(rates.customers.rate * 100).toFixed(1)} % de ${rates.customers.observations}` : `— (${rates?.observed.customers.observations ?? 0} observaciones, mínimo 20)`} · productos ${rates?.products ? `${(rates.products.rate * 100).toFixed(1)} % de ${rates.products.observations}` : `— (${rates?.observed.products.observations ?? 0} observaciones, mínimo 20)`}`)
  lines.push(`       Fabricantes excluidos configurados: ${result.manufacturersExcluded ?? 0}`)

  return lines
}

/** The OLD numbers (reproduced) as lines, with the reason of each difference. */
export function formatOld(old, result) {
  const lines = ['  ANTERIOR · números reproducibles de la Inteligencia vieja']
  const newLost = result.signals.find((item) => item.code === 'clientes-por-recuperar')

  lines.push(`    Executive Score: ${old.executive.label} · ${old.executive.score} (salud ${old.health.score ?? '—'}; ${old.executive.components.map((item) => `${item.key} ${round1(item.score)}`).join(', ')})`)
  lines.push(`    Probabilidad de cumplir la cuota: ${old.probability === null ? '—' : `${old.probability} %`} (días: ${old.elapsed ?? '—'} de ${old.templateDays ?? '—'} de la plantilla; sin rama de mes cerrado)`)
  lines.push(`    Brecha de venta: ${moneyText(old.revenueGap)} · avance ${percentText(old.attainment)}`)
  lines.push(`    Recuperación esperada: ${moneyText(old.recovery.expected)} (65 % de la venta base) · cubre ${old.recovery.coverage === null ? '—' : percentText(old.recovery.coverage)} de la brecha`)
  lines.push(`    Clientes que dejaron de comprar: ${old.lostCustomers}${old.window ? ` (base ${monthLabel(old.window.base)}, sin compra en ${old.window.inactive.map(monthLabel).join(' y ')}, sin filtro de venta > 0)` : ' (sin ventana suficiente)'}`)
  lines.push(`      ahora: ${newLost ? `${newLost.count} clientes por recuperar, ${moneyText(newLost.amount)}` : 'ninguno con número'}`)
  lines.push(`    Productos que perdieron actividad: ${old.lostProducts}`)

  return lines
}

async function main() {
  const args = process.argv.slice(2)
  const option = (name, fallback) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback
  const cutoffs = option('cutoff', '2026-11-26,2026-11-30').split(',').map((value) => value.trim()).filter(Boolean)
  const names = option('brands', 'BELDEN,UNV (UNIVIEW),STREAMAX - MERIVA,ZKTECO,AJAX,KIDDE').split(',').map((value) => value.trim()).filter(Boolean)

  if (cutoffs.some((value) => !/^\d{4}-\d{2}-\d{2}$/.test(value)) || names.length === 0) {
    console.error('Uso: node scripts/simulateBrandIntelligence.js [--cutoff=YYYY-MM-DD,YYYY-MM-DD] [--brands="A,B"] [--from-db]')
    process.exit(1)
  }

  await import('dotenv/config')

  const { pool } = await import('../db/pool.js')
  const client = await pool.connect()

  try {
    await client.query('BEGIN READ ONLY')

    const db = serialQueryable(client)
    const calendar = args.includes('--from-db')
      ? await loadBusinessCalendar(db)
      : createBusinessCalendar([...BUSINESS_CALENDAR_SEED])
    const dataCutoff = await loadDataCutoff(db)
    const brandKeys = names.map((name) => normalizeBrandKey(name)).filter(Boolean)
    const labels = await loadBrandLabels(db, brandKeys)
    const datasetPeriods = (await db.query('SELECT DISTINCT period_id FROM brand_period_metrics ORDER BY period_id')).rows.map((row) => row.period_id)

    console.log('Inteligencia de marca (MB-003): simulación de solo lectura. No se escribe nada.')
    console.log(args.includes('--from-db') ? 'Calendario leído de business_calendar.' : 'Calendario interno del script (semilla de la migración 043).')
    console.log(`Datos de la base hasta ${dataCutoff}.`)

    for (const cutoffArg of cutoffs) {
      const cutoff = dataCutoff && cutoffArg > dataCutoff ? dataCutoff : cutoffArg
      const period = cutoff.slice(0, 7)
      const window = resolvePeriodWindow(period, cutoff, calendar)

      for (const brandKey of brandKeys) {
        const label = labels.get(brandKey) ?? brandKey

        console.log(`\n=== ${label} · periodo ${period} · corte ${cutoff} (${window.periodStatus === 'open' ? 'mes abierto' : window.periodStatus === 'closed' ? 'mes cerrado' : 'posterior al corte'}) ===`)

        const result = await computeBrandIntelligence({
          pool: db,
          brandKey,
          brandLabel: label,
          period,
          dataCutoff: cutoff,
          calendar,
          costScope: { mode: 'all' },
          costVisible: true,
          window,
        })

        for (const line of formatNew(result)) {
          console.log(line)
        }

        const old = await readOld(db, { brandKey, period, cutoff, datasetPeriods })

        for (const line of formatOld(old, result)) {
          console.log(line)
        }
      }
    }
  } finally {
    await client.query('ROLLBACK').catch(() => {})
    client.release()
    await pool.end()
  }
}

// Only when it is run as a script (the tests import the functions).
if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/simulateBrandIntelligence.js')) {
  main().catch((error) => {
    console.error(error)
    process.exit(1)
  })
}
