// Bundles a production simulation into ONE file that runs with plain node. pg and dotenv stay
// external: the file is copied to server/scripts/ and finds them in server/node_modules.
//   npm run build:simulation             C-001B: demand of Compras (server/scripts/simulatePurchasingDemand.entry.ts)
//   npm run build:simulation:customers   CU-001A: Clientes (server/scripts/simulateCustomers.entry.ts)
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
}

export default defineConfig(({ mode }) => {
  const selected = mode === 'customers' ? ENTRIES.customers : ENTRIES.purchasing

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
