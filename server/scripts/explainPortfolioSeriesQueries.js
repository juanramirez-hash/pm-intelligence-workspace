// EX-001: prints a psql script that measures with EXPLAIN (ANALYZE, BUFFERS) the
// very same SQL of the monthly trend of a portfolio (GET /api/brand-portfolio/series,
// brandsService.js): the sum of brand_period_metrics by month and the sum of the
// latest quota of each brand and month. It only prints SQL: it does not connect to
// any database. The script is read only (BEGIN READ ONLY ... ROLLBACK) and each
// block runs inside its own SAVEPOINT, so an error in one block does not abort
// the others.
//
// Usage (from the repository, on the server):
//   node server/scripts/explainPortfolioSeriesQueries.js --cutoff=2026-11-30 \
//     --portfolio-mine=BELDEN,UNVUNIVIEW,ZKTECO > /tmp/explain-series.sql
//   sudo -u postgres psql -d pm_intelligence_db -P pager=off -f /tmp/explain-series.sql
//
// --cutoff=YYYY-MM-DD     data cutoff (default 2026-11-30); the period is its month
// --period=YYYY-MM        last month of the series (default: the cutoff month)
// --portfolio-mine=A,B,C  the brand keys of a PM (Mis marcas); without it only Todas runs
//
// The SQL of every block is the one of the builders (the same text the endpoint
// sends); the parameters are the same values the endpoint binds: the 24 months
// ending at the period and, for Mis marcas, the brand keys of the PM.

import {
  normalizeBrandKeys,
} from '../middleware/requireBrandScope.js'

import {
  portfolioMonthlySeriesQuery,
  portfolioTargetsRangeQuery,
} from '../services/brandsService.js'

import {
  BRAND_RULES,
} from '../services/brandRules.js'

import {
  shiftMonth,
} from '../services/metricPeriods.js'

/** A value written as a SQL constant. */
function literal(value) {
  if (value === null || value === undefined) {
    return 'NULL'
  }

  if (Array.isArray(value)) {
    return `ARRAY[${value.map(literal).join(', ')}]::TEXT[]`
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }

  return `'${String(value).replace(/'/g, "''")}'`
}

/** (a, b) for a query with parameters; nothing at all (no parentheses) for one without. */
function executeArguments(params) {
  return params.length === 0 ? '' : `(${params.map(literal).join(', ')})`
}

const args = process.argv.slice(2)
const option = (name) => args.find((arg) => arg.startsWith(`--${name}=`))?.split('=')[1]
const cutoff = option('cutoff') ?? '2026-11-30'
const period = option('period') ?? cutoff.slice(0, 7)
const mine = normalizeBrandKeys((option('portfolio-mine') ?? '').split(',').filter(Boolean))

if (!/^\d{4}-\d{2}-\d{2}$/.test(cutoff) || !/^\d{4}-\d{2}$/.test(period)) {
  console.error('Uso: node server/scripts/explainPortfolioSeriesQueries.js [--cutoff=YYYY-MM-DD] [--period=YYYY-MM] [--portfolio-mine=A,B,C]')
  process.exit(1)
}

const from = shiftMonth(period, -(BRAND_RULES.seriesMonths - 1))
const output = ['\\set ON_ERROR_STOP off', 'BEGIN READ ONLY;', '\\timing on']
let counter = 0

/** One block: its own savepoint, the PREPARE of the endpoint SQL and its EXPLAIN. */
function measure(name, query) {
  counter += 1
  output.push(
    "\\echo ''",
    `\\echo '=== ${name} ==='`,
    `SAVEPOINT s${counter};`,
    `PREPARE q${counter} AS ${query.sql.replace(/\s+/g, ' ').trim()};`,
    `EXPLAIN (ANALYZE, BUFFERS) EXECUTE q${counter}${executeArguments(query.params)};`,
    `ROLLBACK TO SAVEPOINT s${counter};`,
    'DEALLOCATE ALL;',
    `RELEASE SAVEPOINT s${counter};`,
  )
}

if (mine.length > 0) {
  measure(`tendencia de la cartera · Mis marcas (${mine.length} marcas): suma de brand_period_metrics, ${from} a ${period}`, portfolioMonthlySeriesQuery(mine, from, period))
  measure(`tendencia de la cartera · Mis marcas (${mine.length} marcas): cuotas, ${from} a ${period}`, portfolioTargetsRangeQuery(mine, from, period))
}

measure(`tendencia de la cartera · Todas: suma de brand_period_metrics, ${from} a ${period}`, portfolioMonthlySeriesQuery(null, from, period))
measure(`tendencia de la cartera · Todas: cuotas, ${from} a ${period}`, portfolioTargetsRangeQuery(null, from, period))

output.push('ROLLBACK;')
console.log(output.join('\n'))
