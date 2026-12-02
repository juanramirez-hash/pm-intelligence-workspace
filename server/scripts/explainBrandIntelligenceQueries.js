// MB-003: prints a psql script that measures with EXPLAIN (ANALYZE, BUFFERS) the
// very same SQL the brand "Inteligencia" runs (brandIntelligenceService.js and
// the "por recuperar" queries it shares with Mi día, Clientes and Productos). It
// only prints SQL: it does not connect to any database. The script is read only
// (BEGIN READ ONLY ... ROLLBACK) and each block runs inside its own SAVEPOINT,
// so an error in one block does not abort the others.
//
// Usage (from the repository, on the server):
//   node server/scripts/explainBrandIntelligenceQueries.js --brand=BELDEN \
//     --cutoff=2026-11-30 > /tmp/explain-intel.sql
//   sudo -u postgres psql -d pm_intelligence_db -P pager=off -f /tmp/explain-intel.sql
//
// --brand=KEY             brand_key of the brand to measure (default BELDEN)
// --cutoff=YYYY-MM-DD     data cutoff (default 2026-11-30); the period is its month
// --period=YYYY-MM        month to measure (default: the cutoff month)
//
// The SQL of every block is the one of the builders (the same text the endpoint
// sends); the parameters are the same values the endpoint binds. EXECUTE only
// accepts constants, so the item keys of the out-of-stock sales are first read
// into a psql variable (\gset) and passed as a quoted literal.

import {
  normalizeBrandKey,
} from '../middleware/requireBrandScope.js'

import {
  BRAND_INTELLIGENCE_RULES,
  driverWindows,
  healthWindows,
  lastClosedPeriod,
  recoveryWindows,
} from '../services/brandIntelligenceRules.js'

import {
  activeDistinctQuery,
  customerRecoveryQuery,
  driverCustomerProductsQuery,
  driverCustomersQuery,
  driverProductsQuery,
  fallingCustomersListQuery,
  fallingCustomersTotalsQuery,
  itemRevenueQuery,
  lostCustomersListQuery,
  lostCustomersTotalsQuery,
  openRuleActionsQuery,
  productRecoveryQuery,
} from '../services/brandIntelligenceService.js'

import {
  lostProductsListQuery,
  lostProductsTotalsQuery,
} from '../services/brandsService.js'

import {
  resolveLossWindow,
} from '../services/myDayService.js'

import {
  resolvePeriodWindow,
} from '../services/myDayRules.js'

import {
  resolveSalesWindow,
} from '../services/myDayAvailabilityRules.js'

import {
  itemModelsQuery,
} from '../services/myDayAvailabilityService.js'

/** A psql variable written as a constant: :'name'::TEXT[] */
const psqlArray = (name) => ({ psql: name })

/** A psql variable that holds a number: :name */
const psqlNumber = (name) => ({ psqlNumber: name })

/** A value written as a SQL constant. */
function literal(value) {
  if (value === null || value === undefined) {
    return 'NULL'
  }

  if (typeof value === 'object' && !Array.isArray(value) && 'psql' in value) {
    return `:'${value.psql}'::TEXT[]`
  }

  if (typeof value === 'object' && !Array.isArray(value) && 'psqlNumber' in value) {
    return `:${value.psqlNumber}`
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
const brandKey = normalizeBrandKey(option('brand') ?? 'BELDEN')
const cutoff = option('cutoff') ?? '2026-11-30'

if (!brandKey || !/^\d{4}-\d{2}-\d{2}$/.test(cutoff)) {
  console.error('Uso: node server/scripts/explainBrandIntelligenceQueries.js [--brand=KEY] [--cutoff=YYYY-MM-DD] [--period=YYYY-MM]')
  process.exit(1)
}

const period = option('period') ?? cutoff.slice(0, 7)
const minimum = BRAND_INTELLIGENCE_RULES.minimumListedAmount
const limit = BRAND_INTELLIGENCE_RULES.rowsPerList
const last = lastClosedPeriod(period, cutoff)
const health = healthWindows(last)
const window = resolvePeriodWindow(period, cutoff)
const lossWindow = resolveLossWindow(period, cutoff, 2, 1)
const recovery = recoveryWindows(last)
const salesWindow = resolveSalesWindow(cutoff)
const output = ['\\set ON_ERROR_STOP off', 'BEGIN READ ONLY;', '\\timing on']
let counter = 0

/**
 * One block: its own savepoint, the PREPARE of the endpoint SQL and its
 * EXPLAIN. ROLLBACK TO SAVEPOINT leaves the transaction usable after an error.
 */
function measure(name, query) {
  counter += 1
  output.push(
    "\\echo ''",
    `\\echo '=== ${brandKey} · ${name} ==='`,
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

// The items sold in the last 3 months by the brand (the out-of-stock candidates).
readList(
  'item_keys',
  `SELECT ARRAY_AGG(DISTINCT UPPER(BTRIM(REGEXP_REPLACE(product_name, '\\s+', ' ', 'g')))) FROM sales_facts
     WHERE brand_key(brand) = '${brandKey}' AND sale_date BETWEEN '${salesWindow?.from ?? `${period}-01`}' AND '${cutoff}'
       AND NULLIF(BTRIM(product_name), '') IS NOT NULL`,
)

// The latest inventory import (the models of the positions are read from it).
output.push(
  'SAVEPOINT g_inventory_import;',
  "SELECT COALESCE((SELECT id FROM data_imports WHERE dataset_type = 'inventory' ORDER BY uploaded_at DESC LIMIT 1), 0) AS inventory_import \\gset",
  'ROLLBACK TO SAVEPOINT g_inventory_import;',
  'RELEASE SAVEPOINT g_inventory_import;',
)

measure('salud: clientes y productos activos (3 contra 3 meses)', activeDistinctQuery(brandKey, health))

if (lossWindow) {
  measure('clientes por recuperar: totales', lostCustomersTotalsQuery(brandKey, lossWindow, minimum))
  measure('clientes por recuperar: lista', lostCustomersListQuery(brandKey, lossWindow, minimum, limit))
  measure('productos por recuperar: totales', lostProductsTotalsQuery(brandKey, lossWindow, minimum))
  measure('productos por recuperar: lista', lostProductsListQuery(brandKey, lossWindow, minimum, limit))
}

if (window.comparison) {
  measure('caída de venta: clientes que más la explican, totales', fallingCustomersTotalsQuery(brandKey, window.comparison, minimum))
  measure('caída de venta: clientes que más la explican, lista', fallingCustomersListQuery(brandKey, window.comparison, minimum, BRAND_INTELLIGENCE_RULES.decline.explainRows))
}

if (salesWindow) {
  measure('agotados con demanda: venta de los artículos', itemRevenueQuery(psqlArray('item_keys'), salesWindow))
}

measure('tasa de recuperación de clientes (12 meses)', customerRecoveryQuery(brandKey, recovery))
measure('tasa de recuperación de productos (12 meses)', productRecoveryQuery(brandKey, recovery, recovery.base[0], last))
measure('modelos de los artículos de una página (Mi día y Productos), por marca', itemModelsQuery(psqlArray('item_keys'), cutoff, psqlNumber('inventory_import'), [brandKey]))
measure('acciones abiertas de la marca', openRuleActionsQuery(brandKey, ['inteligencia.clientes-por-recuperar', 'inteligencia.brecha-del-mes']))

// MB-004: the customers that drive the sales (the same window as "Caída de venta").
if (window.comparison) {
  const drivers = BRAND_INTELLIGENCE_RULES.drivers

  // The 10 customers with the largest sales of the month stand for the listed ones.
  readList(
    'customer_ids',
    `SELECT ARRAY_AGG(customer_id) FROM (
       SELECT customer_id FROM sales_facts
        WHERE brand_key(brand) = '${brandKey}' AND sale_date BETWEEN '${window.comparison.currentFrom}' AND '${window.comparison.currentTo}'
          AND NULLIF(customer_id, '') IS NOT NULL
        GROUP BY customer_id ORDER BY SUM(revenue) DESC LIMIT ${drivers.customerRows}) top`,
  )
  measure('impulsan: clientes del mes con su perfil', driverCustomersQuery(brandKey, window.comparison, driverWindows(period)))
  measure('impulsan: productos que crecen con sus clientes', driverProductsQuery(brandKey, window.comparison, minimum, drivers.productRows))
  measure('impulsan: productos de los clientes listados', driverCustomerProductsQuery(brandKey, window.comparison, psqlArray('customer_ids'), drivers.productsPerCustomer))
}

output.push('ROLLBACK;')
console.log(output.join('\n'))
