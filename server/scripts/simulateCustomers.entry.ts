// CU-001A: read-only simulation for PRODUCTION. It compares what "Clientes" shows today (the model that the
// browser builds from ALL the sales) with what the server computes (the services of GET /api/customers),
// for the 200 customers with the most revenue, 100 at random and, with --brands, the scope of a PM, and it
// checks the view brand_customer_period_metrics against sales_facts by customer, brand and period.
// Differences are reported BY TYPE (the invoices, the distinct products and the status are known and are
// reported, never hidden). It writes nothing: it only SELECTs, every connection is forced to be read only
// (and checked with SHOW before it queries) and the .env of the server is loaded from the real location
// of this file before the pool is created.
//
// From the repository, on a machine with the dependencies installed:
//
//   npm run build:simulation:customers      # dist-simulation/simulateCustomers.mjs
//
// then copy that single file to server/scripts/ on the server and run it as the application user:
//
//   cd server
//   node --max-old-space-size=6144 scripts/simulateCustomers.mjs                       # all the brands
//   node --max-old-space-size=6144 scripts/simulateCustomers.mjs --brands=UNV,ZKTECO   # a PM
//   node --max-old-space-size=6144 scripts/simulateCustomers.mjs --top=50 --random=20 --max=20
//   node scripts/simulateCustomers.mjs --check-config                                    # only the configuration
//
// The exit code is 0 without differences in the types that must be zero, 1 with them (2 on an error).

import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  createDirectFetch,
} from '../../src/features/purchasing-workspace/simulation/purchasingDemandSimulation'

import {
  formatCustomerSimulationReport,
  simulateCustomers,
} from '../../src/features/customer-intelligence/simulation/customerParitySimulation'

// The server modules are plain JavaScript (no types): the entry is bundled, not type-checked.
import { normalizeBrandKey } from '../middleware/requireBrandScope.js'
import { loadBusinessCalendar } from '../services/businessCalendar.js'
import { loadCustomerMasterDataset } from '../services/customerReadService.js'
import { customerWindows } from '../services/customerRules.js'
import { loadCustomerDirectory, loadCustomerFicha, loadViewConsistency } from '../services/customersService.js'
import { loadProductDataset } from '../services/productReadService.js'
import { loadSalesDataset } from '../services/salesReadService.js'
import { loadDataCutoff } from '../services/myDayService.js'
import { openReadOnlyPool } from './lib/readOnlyPool.js'

function argument(name: string): string | null {
  const found = process.argv.find((item) => item.startsWith(`--${name}=`))

  return found ? found.slice(name.length + 3) : null
}

type Pool = { end: () => Promise<void> }

let pool: Pool | null = null

async function main(): Promise<number> {
  const opened = await openReadOnlyPool({ scriptDir: dirname(fileURLToPath(import.meta.url)) })

  if ('code' in opened) {
    return opened.code
  }

  const database = opened.pool
  pool = database

  const brands = argument('brands')
    ?.split(',')
    .map((brand) => brand.trim())
    .filter(Boolean) ?? null
  const brandKeys = brands
    ? [...new Set(brands.map((brand) => normalizeBrandKey(brand)).filter((key): key is string => key !== null))]
    : null

  const access = brands
    ? { scope: 'assigned', brandIds: brands }
    : { scope: 'all', brandIds: [] }

  // The cost does not matter to this comparison: every cost is visible so no row is hidden.
  const costScope = { mode: 'all' }

  globalThis.fetch = createDirectFetch({
    '/api/data/sales': async () => ({ ok: true, dataset: 'sales', data: await loadSalesDataset(database, access, costScope) }),
    '/api/data/customers': async () => ({ ok: true, dataset: 'customers', data: await loadCustomerMasterDataset(database) }),
    '/api/data/products': async () => ({ ok: true, dataset: 'products', data: await loadProductDataset(database, costScope) }),
  })

  const [cutoff, calendar] = await Promise.all([loadDataCutoff(database), loadBusinessCalendar(database)])

  if (!cutoff) {
    console.error('No hay ventas cargadas.')

    return 2
  }

  const period = cutoff.slice(0, 7)
  const windows = customerWindows(period, cutoff, calendar)

  const report = await simulateCustomers(
    {
      period,
      cutoff,
      yearWindow: [windows.year.current.from, windows.year.current.to],
      brandKey: (brand: string) => normalizeBrandKey(brand) ?? brand,
      async directory() {
        const result = await loadCustomerDirectory(database, {
          brandKeys, period, cutoff, calendar, limit: 10_000_000, offset: 0, sections: ['summary', 'table'],
        })

        return {
          rows: result.page?.rows ?? [],
          revenue: result.kpis?.revenue ?? 0,
          excludedRevenue: result.kpis?.excluded.revenue ?? 0,
        }
      },
      async ficha(customerId: string) {
        return loadCustomerFicha(database, {
          customerId, brandKeys, brand: null, period, cutoff, calendar, costScope,
        })
      },
      consistency: () => loadViewConsistency(database, brandKeys),
    },
    {
      top: Number(argument('top') ?? 200),
      random: Number(argument('random') ?? 100),
      maxSamples: Number(argument('max') ?? 10),
      scope: brands ? `alcance asignado: ${brands.join(', ')}` : 'todas las marcas',
    },
  )

  console.log(formatCustomerSimulationReport(report))

  return report.failingKinds.length === 0 ? 0 : 1
}

main()
  .then(async (code) => {
    await pool?.end()
    process.exit(code)
  })
  .catch(async (error) => {
    console.error('La simulación falló:', error instanceof Error ? error.message : error)
    await pool?.end().catch(() => {})
    process.exit(2)
  })
