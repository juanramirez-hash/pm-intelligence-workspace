// CU-001B: Clientes is served by the server. The route has no datasets, the old browser engine (decision
// engine, view model, adapter, hook) is gone and nobody imports it, and the screens read /api/customers only.

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  datasetsForRoute,
  ROUTE_DATASETS,
} from '../../src/features/data-center/datasets/routeDatasets'

const ROOT = process.cwd()
const THIS_FILE = join('tests', 'architecture', 'customersScreens.test.ts')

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

describe('CU-001B the route of Clientes has no datasets', () => {
  it('the directory and the ficha download neither sales, nor customers, nor products', () => {
    expect(datasetsForRoute('customers')).toEqual([])
    expect(datasetsForRoute('customers/:customerId')).toEqual([])
  })

  it('nothing else in the registry hydrates the sales for a customer screen; the product ficha keeps its datasets until PR-001', () => {
    expect(datasetsForRoute('products/:productId')).toEqual(['sales', 'products', 'customers', 'inventory'])
    expect(ROUTE_DATASETS.filter((entry) => entry.path.startsWith('customers')).every((entry) => entry.datasets.length === 0)).toBe(true)
  })

  it('the router builds them from the registry (no gate: a route without datasets is not wrapped)', () => {
    const router = read(join(ROOT, 'src', 'app', 'router.tsx'))

    expect(router).toContain("'customers',\n              loadCustomerDirectory")
    expect(router).toContain("'customers/:customerId',\n              loadCustomerIntelligence")
  })
})

describe('CU-001B the screens read /api/customers only', () => {
  const screens = sources(join('src', 'features', 'customer-intelligence'))
    .filter((path) => !rel(path).includes('/simulation/') && !/\.test\.tsx?$/.test(path))

  it('there are screens and an API client', () => {
    expect(screens.map(rel)).toEqual(expect.arrayContaining([
      'src/features/customer-intelligence/api/customersApi.ts',
      'src/features/customer-intelligence/pages/CustomerDirectoryPage.tsx',
      'src/features/customer-intelligence/pages/CustomerIntelligencePage.tsx',
    ]))
  })

  it('none of them uses the datasets, the store, the gate or the repository of the browser', () => {
    for (const path of screens) {
      const source = code(path)

      expect(source, rel(path)).not.toMatch(/useWorkspaceContext|useDataCenterStore|DataHydrationGate|BusinessRepository|ensureDatasets/)
      expect(source, rel(path)).not.toContain('/api/data')
    }
  })

  it('the only server paths are /api/customers and, to create an action, /api/actions (through the flow of Inteligencia)', () => {
    const api = code(join(ROOT, 'src', 'features', 'customer-intelligence', 'api', 'customersApi.ts'))

    expect(api.match(/\/api\/[a-z-]+/g)?.every((path) => path === '/api/customers')).toBe(true)
  })

  it('the Clientes tab of the brand page shows the Top 10 of the server', () => {
    const tabs = read(join(ROOT, 'src', 'features', 'brands', 'components', 'BrandListTabs.tsx'))

    expect(tabs).toContain('TopCustomersTable')
    expect(tabs).toContain('<BrandTopCustomersBlock')
  })
})

describe('CU-001B the old browser engine of Clientes is retired and nobody imports it', () => {
  const RETIRED_FILES = [
    'src/core/decision/customers/customerDecisionEngine.ts',
    'src/core/decision/customers/customerDecisionRules.ts',
    'src/core/decision/customers/customerDecisionTypes.ts',
    'src/core/decision/customers/customerWorkspaceViewModel.ts',
    'src/core/decision/customers/customerDecisionEngine.test.ts',
    'src/core/decision/customers/index.ts',
    'src/features/customer-intelligence/adapters/customerWorkspaceAdapter.tsx',
    'src/features/customer-intelligence/adapters/index.ts',
    'src/features/customer-intelligence/hooks/useCustomerIntelligenceWorkspace.ts',
  ]

  it('the files are gone', () => {
    for (const path of RETIRED_FILES) {
      expect(existsSync(join(ROOT, path)), path).toBe(false)
    }
  })

  it('no source, test or script mentions the engine, its view model, its adapter or its hook', () => {
    const words = [
      'customerDecisionEngine',
      'CustomerDecisionEngine',
      'customerDecisionRules',
      'customerDecisionTypes',
      'customerWorkspaceViewModel',
      'buildCustomerWorkspaceViewModel',
      'CustomerWorkspaceViewModel',
      'customerWorkspaceAdapter',
      'buildCustomerKpis',
      'useCustomerIntelligenceWorkspace',
      'decision/customers',
    ]
    const all = [...sources('src'), ...sources('tests'), ...sources(join('server', 'scripts')), ...sources(join('server', 'services')), ...sources(join('server', 'routes'))]

    for (const path of all) {
      if (rel(path) === THIS_FILE.split(sep).join('/')) {
        continue
      }

      const source = read(path)

      for (const word of words) {
        expect(source, `${rel(path)} → ${word}`).not.toContain(word)
      }
    }
  })

  it('what Productos still shares stays: the cost labels of the decision core and its product engine', () => {
    expect(existsSync(join(ROOT, 'src', 'core', 'decision', 'costLabels.ts'))).toBe(true)
    expect(existsSync(join(ROOT, 'src', 'core', 'decision', 'products', 'productDecisionEngine.ts'))).toBe(true)
  })
})
