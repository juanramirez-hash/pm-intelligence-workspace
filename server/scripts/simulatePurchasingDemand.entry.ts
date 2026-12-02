// C-001B: read-only simulation for PRODUCTION. It compares the forecast of Compras computed with the
// demand the server aggregates (GET /api/purchasing/item-demand) against the one computed with ALL the
// sales (what Compras computed before C-001B), for all the brands or for the brands of a PM, and
// reports every difference in demand, coverage, status and signals. It writes nothing: it only
// SELECTs, through the same read services the endpoints use, and it forces every connection to be
// read only by itself (and checks it with SHOW before it queries).
//
// It runs the TypeScript of the browser (the engine, the loaders, the comparison), so it is bundled
// into one file first. From the repository, on a machine with the dependencies installed:
//
//   npm run build:simulation                       # dist-simulation/simulatePurchasingDemand.mjs
//
// then copy that single file to server/scripts/ on the server (it finds pg and dotenv in
// server/node_modules and loads server/.env from ITS location) and run it as the application user:
//
//   cd server
//   node --max-old-space-size=4096 scripts/simulatePurchasingDemand.mjs                   # all the brands
//   node --max-old-space-size=4096 scripts/simulatePurchasingDemand.mjs --brands=UNV,ZKTECO   # a PM
//   node --max-old-space-size=4096 scripts/simulatePurchasingDemand.mjs --max=200            # more differences
//   node scripts/simulatePurchasingDemand.mjs --check-config                       # only the configuration
//
// The exit code is 0 without differences and 1 with them (2 on an error).

import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  formatSimulationReport,
  createDirectFetch,
  simulatePurchasingDemand,
} from '../../src/features/purchasing-workspace/simulation/purchasingDemandSimulation'

// The server modules are plain JavaScript (no types): the entry is bundled, not type-checked.
// db/pool.js is NOT imported here: it creates the pool (and reads DB_PASSWORD) when it loads, so it
// is imported below, after the .env is loaded.
import { loadInventoryDataset } from '../services/inventoryReadService.js'
import { loadProductDataset } from '../services/productReadService.js'
import { loadPurchaseOrderDataset } from '../services/purchaseOrderReadService.js'
import { loadPurchaseRequestDataset } from '../services/purchaseRequestReadService.js'
import { loadPurchasingDemand } from '../services/purchasingDemandService.js'
import { loadSalesDataset } from '../services/salesReadService.js'
import { loadTargetDataset } from '../services/targetReadService.js'
import {
  REQUIRED_DATABASE_VARIABLES,
  loadScriptEnvironment,
  missingConfigurationMessage,
} from './lib/scriptEnvironment.js'

function argument(name: string): string | null {
  const found = process.argv.find((item) => item.startsWith(`--${name}=`))

  return found ? found.slice(name.length + 3) : null
}

type Pool = {
  query: (text: string) => Promise<{ rows: Array<Record<string, string>> }>
  end: () => Promise<void>
}

let pool: Pool | null = null

async function main(): Promise<number> {
  // The .env of the server, found from the real location of this file.
  const environment = await loadScriptEnvironment({
    scriptDir: dirname(fileURLToPath(import.meta.url)),
  })

  if (environment.missing.length > 0) {
    console.error(missingConfigurationMessage(environment))

    return 2
  }

  if (process.argv.includes('--check-config')) {
    console.log(
      `Configuración de la base completa (${REQUIRED_DATABASE_VARIABLES.join(', ')}); ` +
      `.env: ${environment.path ?? 'ninguno (variables del entorno)'}. No se imprime ningún valor.`,
    )

    return 0
  }

  // Read only from the start of every connection: a startup parameter (PGOPTIONS is read by pg), not
  // a query on the pool 'connect' event, which does not wait for the query.
  process.env.PGOPTIONS = [process.env.PGOPTIONS, '-c default_transaction_read_only=on']
    .filter(Boolean)
    .join(' ')

  pool = (await import('../db/pool.js')).pool as Pool

  // Every connection of the pool is read only; checked before anything is read.
  const readOnly = (await pool.query('SHOW transaction_read_only')).rows[0]?.transaction_read_only

  if (readOnly !== 'on') {
    console.error('La conexión no quedó en solo lectura (transaction_read_only no es "on"): no se consulta nada.')

    return 2
  }

  const connected = pool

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
    '/api/data/sales': async () => ({ ok: true, dataset: 'sales', data: await loadSalesDataset(connected, access, costScope) }),
    '/api/data/targets': async () => ({ ok: true, dataset: 'salesTargets', data: await loadTargetDataset(connected, costScope) }),
    '/api/data/products': async () => ({ ok: true, dataset: 'products', data: await loadProductDataset(connected, costScope) }),
    '/api/data/inventory': async () => ({ ok: true, dataset: 'inventory', data: await loadInventoryDataset(connected, costScope) }),
    '/api/data/purchases': async () => ({ ok: true, dataset: 'purchases', data: await loadPurchaseOrderDataset(connected, costScope) }),
    '/api/data/purchase-requests': async () => ({ ok: true, dataset: 'purchaseRequests', data: await loadPurchaseRequestDataset(connected) }),
    '/api/purchasing/item-demand': async () => ({ ok: true, data: await loadPurchasingDemand(connected, access) }),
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
    await pool?.end()
    process.exit(code)
  })
  .catch(async (error) => {
    console.error('La simulación falló:', error instanceof Error ? error.message : error)
    await pool?.end().catch(() => {})
    process.exit(2)
  })
