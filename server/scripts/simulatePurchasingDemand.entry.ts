// C-001B: read-only simulation for PRODUCTION. It compares the forecast of Compras computed with the
// demand the server aggregates (GET /api/purchasing/item-demand) against the one computed with ALL the
// sales (what Compras computed before C-001B), for all the brands or for the brands of a PM, and
// reports every difference in demand, coverage, status and signals. It writes nothing: it only
// SELECTs, through the same read services the endpoints use.
//
// It runs the TypeScript of the browser (the engine, the loaders, the comparison), so it is bundled
// into one file first. From the repository, on a machine with the dependencies installed:
//
//   npm run build:simulation                       # dist-simulation/simulatePurchasingDemand.mjs
//
// then copy that single file to server/scripts/ on the server (it finds pg and dotenv in
// server/node_modules) and run it as the application user:
//
//   cd server
//   node --max-old-space-size=4096 scripts/simulatePurchasingDemand.mjs                   # all the brands
//   node --max-old-space-size=4096 scripts/simulatePurchasingDemand.mjs --brands=UNV,ZKTECO   # a PM
//   node --max-old-space-size=4096 scripts/simulatePurchasingDemand.mjs --max=200            # more differences
//
// The exit code is 0 without differences and 1 with them (2 on an error).

import {
  formatSimulationReport,
  createDirectFetch,
  simulatePurchasingDemand,
} from '../../src/features/purchasing-workspace/simulation/purchasingDemandSimulation'

// The server modules are plain JavaScript (no types): the entry is bundled, not type-checked.
import { pool } from '../db/pool.js'
import { loadInventoryDataset } from '../services/inventoryReadService.js'
import { loadProductDataset } from '../services/productReadService.js'
import { loadPurchaseOrderDataset } from '../services/purchaseOrderReadService.js'
import { loadPurchaseRequestDataset } from '../services/purchaseRequestReadService.js'
import { loadPurchasingDemand } from '../services/purchasingDemandService.js'
import { loadSalesDataset } from '../services/salesReadService.js'
import { loadTargetDataset } from '../services/targetReadService.js'

function argument(name: string): string | null {
  const found = process.argv.find((item) => item.startsWith(`--${name}=`))

  return found ? found.slice(name.length + 3) : null
}

async function main(): Promise<number> {
  await import('dotenv/config')

  const brands = argument('brands')
    ?.split(',')
    .map((brand) => brand.trim())
    .filter(Boolean) ?? null

  const access = brands
    ? { scope: 'assigned', brandIds: brands }
    : { scope: 'all', brandIds: [] }

  // The cost does not matter to Compras: every cost is visible so no row is hidden.
  const costScope = { mode: 'all' }

  globalThis.fetch = createDirectFetch({
    '/api/data/sales': async () => ({ ok: true, dataset: 'sales', data: await loadSalesDataset(pool, access, costScope) }),
    '/api/data/targets': async () => ({ ok: true, dataset: 'salesTargets', data: await loadTargetDataset(pool, costScope) }),
    '/api/data/products': async () => ({ ok: true, dataset: 'products', data: await loadProductDataset(pool, costScope) }),
    '/api/data/inventory': async () => ({ ok: true, dataset: 'inventory', data: await loadInventoryDataset(pool, costScope) }),
    '/api/data/purchases': async () => ({ ok: true, dataset: 'purchases', data: await loadPurchaseOrderDataset(pool, costScope) }),
    '/api/data/purchase-requests': async () => ({ ok: true, dataset: 'purchaseRequests', data: await loadPurchaseRequestDataset(pool) }),
    '/api/purchasing/item-demand': async () => ({ ok: true, data: await loadPurchasingDemand(pool, access) }),
  })

  const maxDifferences = Number(argument('max') ?? 50)
  const report = await simulatePurchasingDemand({ maxDifferences })

  console.log(
    formatSimulationReport(
      report,
      brands ? `alcance asignado: ${brands.join(', ')}` : 'todas las marcas',
    ),
  )

  return report.differenceCount === 0 ? 0 : 1
}

main()
  .then(async (code) => {
    await pool.end()
    process.exit(code)
  })
  .catch(async (error) => {
    console.error('La simulación falló:', error)
    await pool.end().catch(() => {})
    process.exit(2)
  })
