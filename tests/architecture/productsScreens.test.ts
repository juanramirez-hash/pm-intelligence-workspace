// PR-001B: Productos is served by the server. The two routes have no datasets, the old browser engine (decision engine, view model,
// adapter, hook, old pages and the catalog replacement panel) is gone and nobody imports it, the screens read /api/products only, the
// product ficha is linked from every screen that names a product, and the id of the global search is the item key of the server.

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  datasetsForRoute,
  ROUTE_DATASETS,
} from '../../src/features/data-center/datasets/routeDatasets'
import { normalizeItemKey } from '../../src/features/product-intelligence/format/productsFormat'

const ROOT = process.cwd()
const THIS_FILE = join('tests', 'architecture', 'productsScreens.test.ts')

function files(dir: string, accept: (name: string) => boolean): string[] {
  if (!existsSync(dir)) {
    return []
  }

  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)

    if (entry.isDirectory()) {
      return entry.name === 'node_modules' ? [] : files(path, accept)
    }

    return accept(entry.name) ? [path] : []
  })
}

const sources = (dir: string) => files(join(ROOT, dir), (name) => /\.(tsx?|js|mjs)$/.test(name))
const read = (path: string) => readFileSync(path, 'utf8')
// The code without its comments (a comment may name what the file does not use).
const code = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const rel = (path: string) => relative(ROOT, path).split(sep).join('/')
const feature = (...parts: string[]) => join(ROOT, 'src', 'features', ...parts)

describe('PR-001B the routes of Productos have no datasets', () => {
  it('the directory and the ficha download neither sales, nor products, nor customers, nor inventory', () => {
    expect(datasetsForRoute('products')).toEqual([])
    expect(datasetsForRoute('products/:itemKey')).toEqual([])
    expect(ROUTE_DATASETS.map((entry) => entry.path)).not.toContain('products/:productId')
  })

  it('Calidad de producto keeps its datasets until PR-001C', () => {
    expect(datasetsForRoute('data-quality/products')).toEqual(['sales', 'products'])
  })

  it('the router builds the two routes from the registry (no gate: a route without datasets is not wrapped), with the key as parameter', () => {
    const router = read(join(ROOT, 'src', 'app', 'router.tsx'))

    expect(router).toContain("'products',\n              loadProductDirectory")
    expect(router).toContain("'products/:itemKey',\n              loadProductIntelligence")
    expect(router).not.toContain(':productId')
  })
})

describe('PR-001B the screens read /api/products only', () => {
  const screens = sources(join('src', 'features', 'product-intelligence'))
    .filter((path) => !rel(path).includes('/simulation/') && !/\.test\.tsx?$/.test(path))

  it('there are screens, an API client and an export', () => {
    expect(screens.map(rel)).toEqual(expect.arrayContaining([
      'src/features/product-intelligence/api/productsApi.ts',
      'src/features/product-intelligence/export/exportProducts.ts',
      'src/features/product-intelligence/pages/ProductDirectoryPage.tsx',
      'src/features/product-intelligence/pages/ProductIntelligencePage.tsx',
    ]))
  })

  it('none of them uses the datasets, the store, the gate or the repository of the browser', () => {
    for (const path of screens) {
      const source = code(path)

      expect(source, rel(path)).not.toMatch(/useWorkspaceContext|useDataCenterStore|DataHydrationGate|BusinessRepository|ensureDatasets|apiDataRepository/)
      expect(source, rel(path)).not.toContain('/api/data')
    }
  })

  it('the only server path is /api/products (and /api/actions, through the flow of Inteligencia, to create an action)', () => {
    const api = code(feature('product-intelligence', 'api', 'productsApi.ts'))

    expect(api.match(/\/api\/[a-z-]+/g)?.every((path) => path === '/api/products')).toBe(true)
  })

  it('the screens repeat no rule of the server: the thresholds come from its answer (named constants), not from numbers in the markup', () => {
    for (const path of screens.filter((item) => /components|pages/.test(rel(item)))) {
      const source = code(path)

      expect(source, rel(path)).not.toMatch(/\b(?:0\.5|0\.15|30 días de|\* 100)\b.*(?:concentr|cobertura|caída)/i)
    }
  })

  it('the ficha reuses the "Crear acción" control of Clientes and the same flow of actions', () => {
    const signals = read(feature('product-intelligence', 'components', 'ProductSignals.tsx'))

    expect(signals).toContain('CreateSignalActionControl')
    expect(signals).toContain('createActionFlow')
  })
})

describe('PR-001B the old browser engine of Productos is retired and nobody imports it', () => {
  const RETIRED_FILES = [
    'src/core/decision/products/productDecisionEngine.ts',
    'src/core/decision/products/productDecisionRules.ts',
    'src/core/decision/products/productDecisionTypes.ts',
    'src/core/decision/products/productWorkspaceViewModel.ts',
    'src/core/decision/products/productDecisionEngine.test.ts',
    'src/core/decision/products/index.ts',
    'src/core/decision/products/intelligence/bcgEngine.ts',
    'src/core/decision/products/intelligence/productAdoptionEngine.ts',
    'src/core/decision/products/intelligence/productRadarEngine.ts',
    'src/core/decision/products/intelligence/productDnaBuilder.ts',
    'src/core/decision/costLabels.ts',
    'src/core/decision/index.ts',
    'src/core/decision/sec003dCostHidden.test.ts',
    'src/features/product-intelligence/adapters/productWorkspaceAdapter.tsx',
    'src/features/product-intelligence/adapters/index.ts',
    'src/features/product-intelligence/hooks/useProductIntelligenceWorkspace.ts',
    'src/features/product-intelligence/components/ProductCatalogReplacementPanel.tsx',
    'src/features/product-intelligence/engine/productCatalogReplacement.ts',
    'src/features/product-intelligence/engine/productCatalogReplacement.test.ts',
  ]

  it('the files are gone', () => {
    for (const path of RETIRED_FILES) {
      expect(existsSync(join(ROOT, path)), path).toBe(false)
    }

    expect(existsSync(join(ROOT, 'src', 'core', 'decision'))).toBe(false)
  })

  it('no source, test or script mentions the engine, its view model, its adapter, its hook or the catalog replacement', () => {
    const words = [
      'ProductDecisionEngine',
      'productDecisionEngine',
      'productDecisionRules',
      'productDecisionTypes',
      'productWorkspaceViewModel',
      'buildProductWorkspaceViewModel',
      'ProductWorkspaceViewModel',
      'productWorkspaceAdapter',
      'useProductIntelligenceWorkspace',
      'ProductCatalogReplacementPanel',
      'productCatalogReplacement',
      'decision/products',
    ]
    const all = [...sources('src'), ...sources('tests'), ...sources(join('server', 'scripts')), ...sources(join('server', 'services')), ...sources(join('server', 'routes'))]

    for (const path of all) {
      // This file and the guards of the earlier retirements name the words on purpose.
      if (rel(path) === THIS_FILE.split(sep).join('/') || rel(path).endsWith('customersScreens.test.ts') || rel(path).endsWith('brandInsightsWiring.test.ts')) {
        continue
      }

      const source = read(path)

      for (const word of words) {
        expect(source, `${rel(path)} → ${word}`).not.toContain(word)
      }
    }
  })

  it('nothing in src imports the retired decision core', () => {
    for (const path of sources('src')) {
      expect(read(path), rel(path)).not.toMatch(/from\s+'[^']*\/decision(\/[^']*)?'/)
    }
  })

  it('the parity simulation of PR-001A does not need the engine any more: it compares facts only', () => {
    const simulation = read(feature('product-intelligence', 'simulation', 'productParitySimulation.ts'))

    expect(code(feature('product-intelligence', 'simulation', 'productParitySimulation.ts'))).not.toMatch(/ProductDecisionEngine|decision\//)
    expect(simulation).toContain('apiDataRepository')
  })
})

describe('PR-001B the product ficha is linked from every screen that names a product', () => {
  const LINKED: Array<[string, string]> = [
    ['Mi día (por agotarse y agotados)', join('my-day', 'components', 'MyDayStockBlocks.tsx')],
    ['la pestaña Productos de la ficha de marca', join('brands', 'components', 'BrandListTabs.tsx')],
    ['la ficha de cliente (productos)', join('customer-intelligence', 'components', 'CustomerFichaParts.tsx')],
    ['Inventario', join('inventory-workspace', 'components', 'InventoryTables.tsx')],
    ['Compras (inventario)', join('purchasing-workspace', 'components', 'PurchasingInventoryTable.tsx')],
    ['Compras (pronóstico)', join('purchasing-workspace', 'components', 'PurchasingForecastTable.tsx')],
    ['Compras (solicitudes)', join('purchasing-workspace', 'components', 'PurchasingTables.tsx')],
  ]

  for (const [name, path] of LINKED) {
    it(`${name} links the key to /products/:itemKey`, () => {
      const source = code(feature(path))

      expect(source).toMatch(/productHref(ByName)?\(/)
      expect(source).toContain('data-product-link')
    })
  }

  it('the global search opens the same route with the id of the product', () => {
    const search = read(feature('global-search', 'repositories', 'globalSearchRepository.ts'))

    expect(search).toContain('`/products/${encodeURIComponent(product.id)}`')
  })

  it('the id of the global search is the item key of the server: the same normalization of the Name (capitals, one space, no spaces at the ends)', () => {
    const search = read(join(ROOT, 'server', 'services', 'globalSearchService.js'))
    const cascade = read(join(ROOT, 'server', 'services', 'salesAnalyticsService.js'))
    const products = read(join(ROOT, 'server', 'services', 'productsService.js'))

    // The search builds route_id with the very normalizeSql of the cascade (the key of the master is name_key = normalizeSql('name')).
    expect(search).toMatch(/normalizeSql\(\s*'COALESCE\(name, code\)',?\s*\)/)
    expect(cascade).toMatch(/normalizeSql\('name'\)\}\s+AS name_key/)
    // And the ficha asks for the key normalized the same way (the browser helper is the twin of normalizeItemKey of the service).
    expect(products).toMatch(/String\(value \?\? ''\)\.replace\(\/\\s\+\/g, ' '\)\.trim\(\)\.toUpperCase\(\)/)
    expect(normalizeItemKey('  cb02  bbel03 ')).toBe('CB02 BBEL03')
  })
})

describe('PR-001B what stays of the customer master', () => {
  it('GET /api/data/customers has no screen as a client: only the customer master loader of the Data Center (the import verifies what it saved) and the parity simulation of Clientes', () => {
    const clients = sources('src')
      .filter((path) => !/\.test\.tsx?$/.test(path))
      .filter((path) => code(path).includes('/api/data/customers'))
      .map(rel)

    expect(clients).toEqual(['src/features/data-center/repositories/apiDataRepository.ts'])
    expect(ROUTE_DATASETS.filter((entry) => entry.datasets.includes('customers'))).toEqual([])
  })
})
