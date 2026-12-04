// C-001A: the registry of datasets per route (routeDatasets.ts) is the ONE place, it covers every
// route, and it keeps what the sprint promises.

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  DATASET_DEPENDENCIES,
  HYDRATED_DATASET_IDS,
  ROUTES_WITHOUT_DATASETS,
  ROUTE_DATASETS,
  datasetsForRoute,
  withDatasetDependencies,
} from '../../src/features/data-center/datasets/routeDatasets'

const ROOT = process.cwd()

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)

    if (entry.isDirectory()) {
      return sourceFiles(path)
    }

    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : []
  })
}

describe('C-001A registry of datasets per route', () => {
  it('lists each route once, with datasets that exist', () => {
    const paths = ROUTE_DATASETS.map((entry) => entry.path)

    expect(new Set(paths).size).toBe(paths.length)

    for (const entry of ROUTE_DATASETS) {
      expect(entry.reason.length, entry.path).toBeGreaterThan(10)

      for (const id of entry.datasets) {
        expect(HYDRATED_DATASET_IDS, `${entry.path} ${id}`).toContain(id)
      }
    }
  })

  it('has the datasets the sprint decided for each screen', () => {
    // CU-001B: Clientes reads GET /api/customers: no sales, no customers, no products.
    expect(datasetsForRoute('customers')).toEqual([])
    expect(datasetsForRoute('customers/:customerId')).toEqual([])
    // PR-001B: Productos reads GET /api/products: no sales, no products, no customers, no inventory.
    expect(datasetsForRoute('products')).toEqual([])
    expect(datasetsForRoute('products/:itemKey')).toEqual([])
    // C-001B: Compras downloads no sales: the demand per item comes aggregated from the server.
    expect(datasetsForRoute('purchasing')).toEqual(['purchases', 'purchase-requests', 'inventory', 'products', 'targets', 'purchasing-demand'])
    expect(datasetsForRoute('purchasing')).not.toContain('sales')
    // PR-001C: Calidad de producto reads GET /api/data-quality/products: no sales, no products.
    expect(datasetsForRoute('data-quality/products')).toEqual([])
  })

  it('Inventario and the Laboratorio de precios download no sales; Actions, Configuración and Centro de datos download nothing', () => {
    expect(datasetsForRoute('inventory')).toEqual(['inventory', 'products'])
    expect(datasetsForRoute('pricing')).toEqual(['pricing', 'products'])
    expect(datasetsForRoute('inventory')).not.toContain('sales')
    expect(datasetsForRoute('pricing')).not.toContain('sales')

    for (const path of ['actions', 'settings', 'data-center']) {
      expect(datasetsForRoute(path), path).toEqual([])
    }
  })

  it('no route hydrates projects, project-billings or exchange-rates', () => {
    const used = new Set(ROUTE_DATASETS.flatMap((entry) => entry.datasets))

    for (const id of ['projects', 'project-billings', 'exchange-rates'] as const) {
      expect(used.has(id), id).toBe(false)
    }
  })

  // C-001A-HOTFIX1: no screen reads the targets, but the forecast engine of Compras does (working days
  // of the quota template of the brand of each product): only Compras hydrates them.
  it('only Compras hydrates the targets (the working days of its forecast engine)', () => {
    const routes = ROUTE_DATASETS.filter((entry) => entry.datasets.includes('targets')).map((entry) => entry.path)

    expect(routes).toEqual(['purchasing'])
    expect(ROUTE_DATASETS.find((entry) => entry.path === 'purchasing')!.reason).toContain('working_days')
  })

  it('Mi día, Marcas, Pronóstico and Proyectos are outside the registry (they read their own endpoints)', () => {
    // PRJ-001B: Proyectos reads GET /api/projects.
    expect(ROUTES_WITHOUT_DATASETS).toEqual(['', 'brands', 'brands/:brandId', 'forecast', 'projects'])
  })

  it('an unknown route is an error, not "no datasets"', () => {
    expect(() => datasetsForRoute('nueva-ruta')).toThrow(/no está en el registro/)
  })

  it('pricing brings the product master it is built against, once and first', () => {
    expect(DATASET_DEPENDENCIES.pricing).toEqual(['products'])
    expect(withDatasetDependencies(['pricing'])).toEqual(['products', 'pricing'])
    expect(withDatasetDependencies(['pricing', 'products'])).toEqual(['products', 'pricing'])
    expect(withDatasetDependencies(['sales', 'sales'])).toEqual(['sales'])
  })
})

describe('C-001A nothing reads the datasets nobody needs', () => {
  const features = sourceFiles(join(ROOT, 'src', 'features'))
    .filter((file) => !file.includes(`${join('src', 'features', 'data-center')}`))

  it('no screen reads projects, project billings, exchange rates or targets from the repository', () => {
    for (const file of features) {
      const source = readFileSync(file, 'utf8')

      expect(source, file).not.toMatch(/repository\.(projects|projectBillings|exchangeRates|projectBillingReconciliation|targets)\b/)
    }
  })

  it('every screen asks for its context with its route of the registry', () => {
    const calls = features.flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/useWorkspaceContext\(\s*'([^']+)',?\s*\)/g)]
        .map((match) => ({ file, route: match[1]! })))

    // CU-001B: the two Clientes screens no longer ask for a context (8 became 6); PR-001B: neither do the two Productos screens (6 became 4); PR-001C: nor Calidad de producto (4 became 3).
    expect(calls.length).toBeGreaterThanOrEqual(3)
    expect(calls.map((call) => call.route)).not.toEqual(expect.arrayContaining(['customers']))
    expect(calls.map((call) => call.route).filter((route) => route.startsWith('products'))).toEqual([])

    for (const call of calls) {
      expect(ROUTE_DATASETS.map((entry) => entry.path), `${call.file} ${call.route}`).toContain(call.route)
    }

    // No screen builds its context without a route (it would read every dataset of the store).
    for (const file of features) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/useWorkspaceContext\(\s*\)/)
    }
  })

  it('the Settings page does not use the datasets (its brand list is GET /api/settings/brands)', () => {
    const settings = readFileSync(join(ROOT, 'src', 'features', 'settings', 'SettingsPage.tsx'), 'utf8')

    expect(settings).not.toContain('useWorkspaceContext')
    expect(settings).not.toContain('dataCenterStore')
    expect(settings).toContain('loadSettingsBrands')
  })

  it('buildBusinessIntelligence no longer builds the metrics, the customer and brand intelligence nor the insights', () => {
    const source = readFileSync(join(ROOT, 'src', 'core', 'business', 'buildBusinessIntelligence.ts'), 'utf8')

    for (const word of ['buildBusinessMetrics', 'buildCustomerIntelligence', 'buildBrandIntelligence', 'buildInsights']) {
      expect(source, word).not.toContain(word)
    }
  })
})
