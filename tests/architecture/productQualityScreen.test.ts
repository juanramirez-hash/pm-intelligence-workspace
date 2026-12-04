// PR-001C: Calidad de producto is served by the server. The route has no datasets and no route of the registry asks for sales any more, the screen
// reads /api/data-quality/products only, the reconciliation is the ONE cascade of SQL (no copy), and the dead code of the browser that only this
// screen used is retired and nobody imports it.

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  datasetsForRoute,
  ROUTE_DATASETS,
} from '../../src/features/data-center/datasets/routeDatasets'

const ROOT = process.cwd()
const THIS_FILE = join('tests', 'architecture', 'productQualityScreen.test.ts').split(sep).join('/')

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
const code = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const rel = (path: string) => relative(ROOT, path).split(sep).join('/')
const feature = (...parts: string[]) => join(ROOT, 'src', 'features', 'product-identity-quality', ...parts)

describe('PR-001C the route of Calidad de producto has no datasets and nobody downloads the sales for a screen', () => {
  it('the route has none; no route of the registry asks for the sales dataset any more (C-001Z can retire GET /api/data/sales)', () => {
    expect(datasetsForRoute('data-quality/products')).toEqual([])
    expect(ROUTE_DATASETS.filter((entry) => entry.datasets.includes('sales')).map((entry) => entry.path)).toEqual([])
  })

  it('the router keeps it behind the workspace guard of the administrators and managers (product-quality)', () => {
    const router = read(join(ROOT, 'src', 'app', 'router.tsx'))
    const access = read(join(ROOT, 'src', 'features', 'auth', 'workspaceAccess.ts'))

    expect(router).toContain("'data-quality/products'")
    expect(router).toContain('workspaceId="product-quality"')
    expect(access.match(/'product-quality'/g)!.length).toBe(3)
  })
})

describe('PR-001C the screen reads /api/data-quality/products only', () => {
  const screens = sources(join('src', 'features', 'product-identity-quality'))
    .filter((path) => !rel(path).includes('/simulation/') && !/\.test\.tsx?$/.test(path))

  it('there are the API client, the export, the view and the page', () => {
    expect(screens.map(rel)).toEqual(expect.arrayContaining([
      'src/features/product-identity-quality/api/qualityApi.ts',
      'src/features/product-identity-quality/export/exportQuality.ts',
      'src/features/product-identity-quality/components/QualityView.tsx',
      'src/features/product-identity-quality/pages/ProductIdentityQualityPage.tsx',
    ]))
  })

  it('none of them uses the datasets, the store, the gate or the repository of the browser', () => {
    for (const path of screens) {
      const source = code(path)

      expect(source, rel(path)).not.toMatch(/useWorkspaceContext|useDataCenterStore|DataHydrationGate|BusinessRepository|ensureDatasets|apiDataRepository/)
      expect(source, rel(path)).not.toContain('/api/data/')
    }
  })

  it('the only server path is /api/data-quality/products', () => {
    const api = code(feature('api', 'qualityApi.ts'))

    expect(api.match(/\/api\/[a-z-]+\/[a-z-]+/g)?.every((path) => path === '/api/data-quality/products')).toBe(true)
  })

  it('the gate numbers are not written in the screen: they come from the rules of the server and are shown', () => {
    for (const path of screens.filter((item) => /components|format|pages/.test(rel(item)))) {
      expect(code(path), rel(path)).not.toMatch(/\b0\.(?:9|95|75|85)\b/)
    }
  })

  it('there is no hidden cap of 100 rows and the outdated warning is gone', () => {
    for (const path of screens) {
      const source = code(path)

      expect(source, rel(path)).not.toMatch(/slice\(0,\s*100\)/)
      expect(source, rel(path)).not.toMatch(/IQ-002|materializado/i)
    }
  })
})

describe('PR-001C the reconciliation is the one cascade of SQL (no copy)', () => {
  it('the service runs buildProductIdentityCtes and the rules have no match logic', () => {
    const service = read(join(ROOT, 'server', 'services', 'productQualityService.js'))
    const rules = read(join(ROOT, 'server', 'services', 'productQualityRules.js'))

    expect(service).toContain('buildProductIdentityCtes')
    expect(service).not.toMatch(/product_name_index|product_code_index|product_brand_model_index/)
    expect(rules).not.toMatch(/product_name_index|normalizeSql|REGEXP_REPLACE/)
  })

  it('the inert threshold is gone everywhere (it was always 1)', () => {
    const all = [...sources('src'), ...sources('server')].filter((path) => !/\.test\.tsx?$/.test(path))

    for (const path of all) {
      expect(code(path), rel(path)).not.toMatch(/classifiedExceptionRate|minimumClassifiedExceptionRate/i)
    }
  })
})

describe('PR-001C the dead code of the browser is retired and nobody imports it', () => {
  const RETIRED_FILES = [
    'src/core/business/quality/index.ts',
    'src/core/business/quality/productIdentityQuality.ts',
    'src/core/business/quality/productIdentityQuality.test.ts',
    'src/core/business/repository/productIdentityQualityQueries.ts',
    'src/core/business/repository/productIdentityQualityQueries.test.ts',
  ]

  it('the files are gone', () => {
    for (const path of RETIRED_FILES) {
      expect(existsSync(join(ROOT, path)), path).toBe(false)
    }

    expect(existsSync(join(ROOT, 'src', 'core', 'business', 'quality'))).toBe(false)
  })

  it('no source, test or script mentions what was retired', () => {
    const words = [
      'getTopIssues',
      'findIssuesByReason',
      'isGatePassed',
      'getProductIdentityQualityReport',
      'getProductReconciliationSummary',
      'ProductIdentityQualityQueries',
      'ProductIdentityQualityReport',
      'productIdentityQuality',
      'createProductIdentityQualityAccumulator',
      'finalizeProductIdentityQualityReport',
      'registerProductIdentityQualityResult',
      'ProductSalesReconciliationSummary',
      'createProductSalesReconciliationSummary',
      'registerProductSalesReconciliationResult',
      'getReconciliationSummary',
      'getReconciliationRate',
    ]
    const all = [...sources('src'), ...sources('tests'), ...sources(join('server', 'scripts')), ...sources(join('server', 'services')), ...sources(join('server', 'routes'))]

    for (const path of all) {
      if (rel(path) === THIS_FILE) {
        continue
      }

      const source = read(path)

      for (const word of words) {
        expect(source, `${rel(path)} → ${word}`).not.toContain(word)
      }
    }
  })

  it('the business model no longer carries the summary of the reconciliation nor the report of the quality', () => {
    const model = read(join(ROOT, 'src', 'core', 'business', 'models', 'businessDataModel.ts'))

    expect(model).not.toMatch(/productReconciliation\??:/)
    expect(model).not.toContain('IdentityQuality')
  })

  it('what the model still needs of the reconciliation stays: reconcileSalesProduct and its index', () => {
    const index = read(join(ROOT, 'src', 'core', 'business', 'reconciliation', 'index.ts'))

    expect(index).toContain('reconcileSalesProduct')
    expect(index).toContain('buildProductSalesReconciliationIndex')
    expect(index).not.toContain('Summary')
  })
})

describe('PR-001C the parity simulation of the quality', () => {
  it('the oracle of the browser is frozen in the simulation and compares the gate, the coverage, the causes and every exception', () => {
    const simulation = read(feature('simulation', 'qualityParitySimulation.ts'))

    expect(simulation).toContain('reconcileSalesProduct')
    expect(simulation).toContain("'gate' | 'totals' | 'coverage' | 'catalog' | 'reasons' | 'issue-count' | 'issues'")
  })
})
