// Bundles a production simulation into ONE file that runs with plain node. pg and dotenv stay
// external: the file is copied to server/scripts/ and finds them in server/node_modules.
//   npm run build:simulation             C-001B: demand of Compras (server/scripts/simulatePurchasingDemand.entry.ts)
//   npm run build:simulation:customers   CU-001A: Clientes (server/scripts/simulateCustomers.entry.ts)
//   npm run build:simulation:products    PR-001A: Productos (server/scripts/simulateProducts.entry.ts)
//   npm run build:simulation:quality     PR-001C: Calidad de producto (server/scripts/simulateProductQuality.entry.ts)
// See the header of each entry for how to run it.

import {
  defineConfig,
} from 'vite'

import {
  appDefine,
} from './vite.config.ts'

const ENTRIES = {
  purchasing: { entry: 'server/scripts/simulatePurchasingDemand.entry.ts', file: 'simulatePurchasingDemand.mjs' },
  customers: { entry: 'server/scripts/simulateCustomers.entry.ts', file: 'simulateCustomers.mjs' },
  products: { entry: 'server/scripts/simulateProducts.entry.ts', file: 'simulateProducts.mjs' },
  quality: { entry: 'server/scripts/simulateProductQuality.entry.ts', file: 'simulateProductQuality.mjs' },
}

export default defineConfig(({ mode }) => {
  const selected = mode === 'customers'
    ? ENTRIES.customers
    : mode === 'products'
      ? ENTRIES.products
      : mode === 'quality' ? ENTRIES.quality : ENTRIES.purchasing

  return {
    define: appDefine,

    build: {
      ssr: selected.entry,
      outDir: 'dist-simulation',
      // Both bundles live in the same folder: building one must not delete the other.
      emptyOutDir: false,
      copyPublicDir: false,
      target: 'node20',
      minify: false,
      rollupOptions: {
        output: {
          format: 'es',
          entryFileNames: selected.file,
          codeSplitting: false,
        },
      },
    },

    ssr: {
      noExternal: true,
      external: ['pg', 'dotenv', 'dotenv/config'],
    },
  }
})
