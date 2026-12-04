// PR-001A: read-only simulation for PRODUCTION. It compares what "Productos" shows today (the model that the browser
// builds from ALL the sales and the Product Master) with what the server computes (the services of GET /api/products),
// for the 200 products with the most revenue, 100 at random and, with --brands, the scope of a PM. Differences are
// reported BY TYPE: the facts (revenue, profit, pieces and customers of the period and of the 24 months) must agree;
// the identity and the articles outside the directory are reported, not failed (PR-001B: the browser decision engine was
// retired, so the state, the concentration and the customers to recover are no longer compared). It writes nothing: it only SELECTs, every connection is forced to be read only (and checked
// with SHOW before it queries) and the .env of the server is loaded from the real location of this file before the pool
// is created.
//
// From the repository, on a machine with the dependencies installed:
//
//   npm run build:simulation:products      # dist-simulation/simulateProducts.mjs
//
// then copy that single file to server/scripts/ on the server and run it as the application user:
//
//   cd server
//   node --max-old-space-size=6144 scripts/simulateProducts.mjs                       # all the brands
//   node --max-old-space-size=6144 scripts/simulateProducts.mjs --brands=UNV,ZKTECO   # a PM
//   node --max-old-space-size=6144 scripts/simulateProducts.mjs --period=2026-11      # a closed month: the whole month is compared
//   node --max-old-space-size=6144 scripts/simulateProducts.mjs --top=50 --random=20 --max=20
//   node scripts/simulateProducts.mjs --check-config                                    # only the configuration
//
// The exit code is 0 without differences in the types that must be zero, 1 with them (2 on an error).

import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  createDirectFetch,
} from '../../src/features/purchasing-workspace/simulation/purchasingDemandSimulation'

import {
  formatProductSimulationReport,
  simulateProducts,
} from '../../src/features/product-intelligence/simulation/productParitySimulation'

// The server modules are plain JavaScript (no types): the entry is bundled, not type-checked.
import { normalizeBrandKey } from '../middleware/requireBrandScope.js'
import { loadBusinessCalendar } from '../services/businessCalendar.js'
import { monthEnd } from '../services/metricPeriods.js'
import { productWindows } from '../services/productRules.js'
import { loadProductDirectory, loadProductFicha } from '../services/productsService.js'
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
    '/api/data/products': async () => ({ ok: true, dataset: 'products', data: await loadProductDataset(database, costScope) }),
  })

  const [cutoff, calendar] = await Promise.all([loadDataCutoff(database), loadBusinessCalendar(database)])

  if (!cutoff) {
    console.error('No hay ventas cargadas.')

    return 2
  }

  const requested = argument('period')

  if (requested !== null && !/^\d{4}-(0[1-9]|1[0-2])$/.test(requested)) {
    console.error(`--period debe ser YYYY-MM (recibí "${requested}")`)

    return 2
  }

  const period = requested ?? cutoff.slice(0, 7)
  const windows = productWindows(period, cutoff, calendar)

  if (!windows.comparison) {
    console.error('El periodo no tiene ventana de comparación.')

    return 2
  }

  const report = await simulateProducts(
    {
      period,
      cutoff,
      // The revenue of the directory is the one of the comparable window: it is the month's only when the window is the whole month.
      wholeMonthWindow: windows.comparison.currentTo === monthEnd(period),
      async directory() {
        const result = await loadProductDirectory(database, {
          brandKeys, period, cutoff, calendar, limit: 10_000_000, offset: 0, sections: ['summary', 'table'],
        })
        const kpis = result.kpis

        return {
          rows: result.page?.rows ?? [],
          // The total of the period is ALL the sales (as Marcas); the simulation compares what is a product.
          totals: kpis
            ? {
              revenue: kpis.revenue,
              listedRevenue: kpis.listed.revenue,
              unlistedRevenue: kpis.otherSales.unlisted.revenue,
              withoutProductRevenue: kpis.otherSales.withoutProduct.revenue,
            }
            : undefined,
        }
      },
      async ficha(itemKey: string) {
        return loadProductFicha(database, {
          itemKey, brandKeys, period, cutoff, calendar, costScope,
        })
      },
    },
    {
      top: Number(argument('top') ?? 200),
      random: Number(argument('random') ?? 100),
      maxSamples: Number(argument('max') ?? 10),
      scope: brands ? `alcance asignado: ${brands.join(', ')}` : 'todas las marcas',
    },
  )

  console.log(formatProductSimulationReport(report))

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
