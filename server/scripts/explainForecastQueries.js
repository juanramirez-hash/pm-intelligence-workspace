// MB-002: prints a psql script that measures with EXPLAIN (ANALYZE, BUFFERS) the
// very same SQL the month close runs (forecastService.js). It only prints SQL:
// it does not connect to any database. The script is read only (BEGIN READ ONLY
// ... ROLLBACK).
//
// Usage (from the repository, on the server):
//   node server/scripts/explainForecastQueries.js --cutoff=2026-11-26 \
//     --portfolio-mine=BELDEN,UNVUNIVIEW,ZKTECO --portfolio-all > /tmp/explain-forecast.sql
//   sudo -u postgres psql -d pm_intelligence_db -P pager=off -f /tmp/explain-forecast.sql
//
// --cutoff=YYYY-MM-DD     data cutoff (MAX(sale_date)); the period is its month
// --period=YYYY-MM        month to measure (default: the cutoff month)
// --import-date=YYYY-MM-DD  date of the last projects import (default: the day before the cutoff)
// --portfolio-mine=A,B,C  the close of a PM portfolio (brand keys)
// --portfolio-all         the close of ALL the brands (the brands of the period)
// Each case measures: the split of sales (6 closed months + the month, open),
// the split of the month alone (closed month), the projects of the month, what
// they billed after the import, the exchange rates, the unmatched project
// invoices and the dataset periods.

import {
  normalizeBrandKey,
} from '../middleware/requireBrandScope.js'

import {
  billedAfterImportQuery,
  datasetPeriodsQuery,
  exchangeRatesQuery,
  pipelineProjectsQuery,
  projectSplitQuery,
  unmatchedDocumentsQuery,
} from '../services/forecastService.js'

import {
  monthEnd,
  shiftMonth,
} from '../services/metricPeriods.js'

/** A value written as SQL; { raw } is written as is (a sub-select). */
function literal(value) {
  if (value === null || value === undefined) {
    return 'NULL'
  }

  if (typeof value === 'object' && !Array.isArray(value) && 'raw' in value) {
    return value.raw
  }

  if (Array.isArray(value)) {
    return `ARRAY[${value.map(literal).join(', ')}]::TEXT[]`
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }

  return `'${String(value).replace(/'/g, "''")}'`
}

const args = process.argv.slice(2)
const option = (name) => args.find((arg) => arg.startsWith(`--${name}=`))?.split('=')[1]
const cutoff = option('cutoff')
const mine = (option('portfolio-mine') ?? '')
  .split(',')
  .map((name) => normalizeBrandKey(name))
  .filter(Boolean)
const all = args.includes('--portfolio-all')

if (!cutoff || !/^\d{4}-\d{2}-\d{2}$/.test(cutoff) || (mine.length === 0 && !all)) {
  console.error('Uso: node server/scripts/explainForecastQueries.js --cutoff=YYYY-MM-DD [--period=YYYY-MM] [--import-date=YYYY-MM-DD] [--portfolio-mine=A,B,C] [--portfolio-all]')
  process.exit(1)
}

const period = option('period') ?? cutoff.slice(0, 7)
const monthStart = `${period}-01`
const end = monthEnd(period)
const to = cutoff < end ? cutoff : end
const historyFrom = `${shiftMonth(period, -6)}-01`
const importDate = option('import-date') ?? new Date(new Date(`${cutoff}T12:00:00Z`).getTime() - 86_400_000).toISOString().slice(0, 10)
const salesFrom = `${shiftMonth(period, -1)}-01`
const output = ['BEGIN READ ONLY;', '\\timing on']
let counter = 0

function measure(label, name, query) {
  counter += 1
  output.push(
    "\\echo ''",
    `\\echo '=== ${label} · ${name} ==='`,
    `PREPARE q${counter} AS ${query.sql.replace(/\s+/g, ' ').trim()};`,
    `EXPLAIN (ANALYZE, BUFFERS) EXECUTE q${counter}(${query.params.map(literal).join(', ')});`,
    `DEALLOCATE q${counter};`,
  )
}

const allBrands = {
  raw: `(SELECT ARRAY_AGG(DISTINCT brand_key) FROM (SELECT brand_key FROM brand_period_metrics WHERE period_id IN ('${period}', '${shiftMonth(period, -1)}') UNION SELECT brand_key(brand_id) FROM brand_targets WHERE period_id IN ('${period}', '${shiftMonth(period, -1)}')) keys WHERE brand_key IS NOT NULL)`,
}
const matureProjects = {
  raw: `(SELECT COALESCE(ARRAY_AGG(project_id), ARRAY[]::TEXT[]) FROM projects WHERE forecast_stage = 'mature' AND estimated_billing_date BETWEEN '${monthStart}' AND '${end}' AND NOT is_duplicate)`,
}

const cases = [
  ...(mine.length > 0 ? [{ label: `MIS MARCAS (${mine.length})`, brandKeys: mine, unattributed: false }] : []),
  ...(all ? [{ label: 'TODAS', brandKeys: allBrands, unattributed: true }] : []),
]

for (const item of cases) {
  measure(item.label, 'ventas separadas, 6 meses cerrados + mes abierto', projectSplitQuery(historyFrom, to, item.brandKeys))
  measure(item.label, 'ventas separadas, solo el mes', projectSplitQuery(monthStart, to, item.brandKeys))
  measure(item.label, 'proyectos del mes (03–06)', pipelineProjectsQuery(monthStart, end, item.brandKeys, item.unattributed))
  measure(item.label, 'facturas sin conciliar del mes', unmatchedDocumentsQuery(monthStart, end, salesFrom, cutoff, item.brandKeys, item.unattributed))
}

measure('GENERAL', 'facturado por los proyectos 05–06 después de la carga', billedAfterImportQuery(importDate, cutoff, matureProjects))
measure('GENERAL', 'tipos de cambio del periodo', exchangeRatesQuery(period))
measure('GENERAL', 'periodos con venta', datasetPeriodsQuery())

output.push('ROLLBACK;')
console.log(output.join('\n'))
