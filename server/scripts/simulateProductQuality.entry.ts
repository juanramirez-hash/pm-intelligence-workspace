// PR-001C: read-only simulation for PRODUCTION. It compares what "Calidad de producto" showed until now (the report that the browser built from
// ALL the sales and the Product Master) with what the server computes (productQualityService.js, the cascade of identity of SQL): the gate, the
// coverage by rows and by value, the causes and every exception or warning (rows, value, net sale, pieces and documents). Every type must be ZERO
// differences. It writes nothing: it only SELECTs, every connection is forced to be read only (and checked with SHOW before it queries) and the
// .env of the server is loaded from the real location of this file before the pool is created.
//
// From the repository, on a machine with the dependencies installed:
//
//   npm run build:simulation:quality      # dist-simulation/simulateProductQuality.mjs
//
// then copy that single file to server/scripts/ on the server and run it as the application user:
//
//   cd server
//   node --max-old-space-size=6144 scripts/simulateProductQuality.mjs                 # all the sales
//   node --max-old-space-size=6144 scripts/simulateProductQuality.mjs --max=20        # more examples of each difference
//   node scripts/simulateProductQuality.mjs --check-config                            # only the configuration
//
// The exit code is 0 without differences, 1 with them (2 on an error).

import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  createDirectFetch,
} from '../../src/features/purchasing-workspace/simulation/purchasingDemandSimulation'

import {
  formatQualitySimulationReport,
  simulateQuality,
} from '../../src/features/product-identity-quality/simulation/qualityParitySimulation'

// The server modules are plain JavaScript (no types): the entry is bundled, not type-checked.
import { loadProductDataset } from '../services/productReadService.js'
import { loadProductQualityReport } from '../services/productQualityService.js'
import { loadSalesDataset } from '../services/salesReadService.js'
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

  // Every sale and every cost: the quality is measured over the whole dataset, with no row hidden.
  const access = { scope: 'all', brandIds: [] }
  const costScope = { mode: 'all' }

  globalThis.fetch = createDirectFetch({
    '/api/data/sales': async () => ({ ok: true, dataset: 'sales', data: await loadSalesDataset(database, access, costScope) }),
    '/api/data/products': async () => ({ ok: true, dataset: 'products', data: await loadProductDataset(database, costScope) }),
  })

  const report = await simulateQuality(
    { report: () => loadProductQualityReport(database, costScope) },
    { maxSamples: Number(argument('max') ?? 10), scope: 'todas las ventas' },
  )

  console.log(formatQualitySimulationReport(report))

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
