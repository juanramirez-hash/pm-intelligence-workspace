// MB-002: prints a psql script that measures with EXPLAIN (ANALYZE, BUFFERS) the
// very same SQL the month close runs (forecastService.js). It only prints SQL:
// it does not connect to any database. The script is read only (BEGIN READ ONLY
// ... ROLLBACK) and each block runs inside its own SAVEPOINT, so an error in
// one block does not abort the others.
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
// --portfolio-all         the close of ALL the brands of the period
//
// The SQL of every block is the one of the builders of forecastService.js (the
// same text the endpoints send); the parameters are the same values the
// endpoints bind. EXECUTE only accepts constants, so the list of brands of
// "Todas" (the brands with sales or quota in the period and the previous one,
// like loadActiveBrandKeys) and the mature projects of the month are first read
// into psql variables (\gset) and passed as ':'var'::TEXT[]' literals.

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

/** A psql variable written as a constant: :'name'::TEXT[] */
const psqlArray = (name) => ({ psql: name })

/** A value written as a SQL constant. */
function literal(value) {
  if (value === null || value === undefined) {
    return 'NULL'
  }

  if (typeof value === 'object' && !Array.isArray(value) && 'psql' in value) {
    return `:'${value.psql}'::TEXT[]`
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
const previousPeriod = shiftMonth(period, -1)
const output = ['\\set ON_ERROR_STOP off', 'BEGIN READ ONLY;', '\\timing on']
let counter = 0

/** (a, b) for a query with parameters; nothing at all (no parentheses) for one without. */
function executeArguments(params) {
  return params.length === 0 ? '' : `(${params.map(literal).join(', ')})`
}

/**
 * One block: its own savepoint, the PREPARE of the endpoint SQL and its
 * EXPLAIN. ROLLBACK TO SAVEPOINT leaves the transaction usable after an error.
 */
function measure(label, name, query) {
  counter += 1
  output.push(
    "\\echo ''",
    `\\echo '=== ${label} · ${name} ==='`,
    `SAVEPOINT s${counter};`,
    `PREPARE q${counter} AS ${query.sql.replace(/\s+/g, ' ').trim()};`,
    `EXPLAIN (ANALYZE, BUFFERS) EXECUTE q${counter}${executeArguments(query.params)};`,
    `ROLLBACK TO SAVEPOINT s${counter};`,
    'DEALLOCATE ALL;',
    `RELEASE SAVEPOINT s${counter};`,
  )
}

/** Reads a list into a psql variable (\gset) for the EXECUTE parameters. */
function readList(name, selectSql) {
  output.push(
    `SAVEPOINT g_${name};`,
    `SELECT COALESCE((${selectSql}), ARRAY[]::TEXT[])::TEXT AS ${name} \\gset`,
    `ROLLBACK TO SAVEPOINT g_${name};`,
    `RELEASE SAVEPOINT g_${name};`,
  )
}

const cases = [
  ...(mine.length > 0 ? [{ label: `MIS MARCAS (${mine.length})`, brandKeys: mine, unattributed: false }] : []),
  ...(all ? [{ label: 'TODAS', brandKeys: psqlArray('all_brands'), unattributed: true }] : []),
]

if (all) {
  // The brands loadActiveBrandKeys returns for the period and the previous one.
  readList(
    'all_brands',
    `SELECT ARRAY_AGG(brand_key ORDER BY brand_key) FROM (
       SELECT brand_key FROM brand_period_metrics WHERE period_id IN ('${period}', '${previousPeriod}')
       UNION
       SELECT brand_key(brand_id) FROM brand_targets WHERE period_id IN ('${period}', '${previousPeriod}')
     ) keys WHERE brand_key IS NOT NULL AND brand_key <> ''`,
  )
}

readList(
  'mature_ids',
  `SELECT ARRAY_AGG(project_id) FROM projects WHERE forecast_stage = 'mature' AND NOT is_duplicate AND estimated_billing_date BETWEEN '${monthStart}' AND '${end}'`,
)

for (const item of cases) {
  measure(item.label, 'ventas separadas, 6 meses cerrados + mes abierto', projectSplitQuery(historyFrom, to, item.brandKeys))
  measure(item.label, 'ventas separadas, solo el mes', projectSplitQuery(monthStart, to, item.brandKeys))
  measure(item.label, 'proyectos del mes (03–06)', pipelineProjectsQuery(monthStart, end, item.brandKeys, item.unattributed))
  measure(item.label, 'facturas sin conciliar del mes', unmatchedDocumentsQuery(monthStart, end, salesFrom, cutoff, item.brandKeys, item.unattributed))
}

measure('GENERAL', 'facturado por los proyectos 05–06 después de la carga', billedAfterImportQuery(importDate, cutoff, psqlArray('mature_ids')))
measure('GENERAL', 'tipos de cambio del periodo', exchangeRatesQuery(period))
measure('GENERAL', 'periodos con venta', datasetPeriodsQuery())

output.push('ROLLBACK;')
console.log(output.join('\n'))
