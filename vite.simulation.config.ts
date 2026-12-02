// C-001B: bundles the production simulation of the demand of Compras
// (server/scripts/simulatePurchasingDemand.entry.ts) into ONE file that runs with plain node.
// pg and dotenv stay external: the file is copied to server/scripts/ and finds them in
// server/node_modules. See the header of the entry for how to run it.

import {
  defineConfig,
} from 'vite'

import {
  appDefine,
} from './vite.config.ts'

export default defineConfig({
  define: appDefine,

  build: {
    ssr: 'server/scripts/simulatePurchasingDemand.entry.ts',
    outDir: 'dist-simulation',
    copyPublicDir: false,
    emptyOutDir: true,
    target: 'node20',
    minify: false,
    rollupOptions: {
      output: {
        format: 'es',
        entryFileNames: 'simulatePurchasingDemand.mjs',
        codeSplitting: false,
      },
    },
  },

  ssr: {
    noExternal: true,
    external: ['pg', 'dotenv', 'dotenv/config'],
  },
})
