// C-001A: each screen shows THE SAME with only the datasets of its route as with every dataset
// loaded (what it showed before), and every dataset of its route is needed by it.
//
// The real screens are rendered (static markup) against the real store, with sample data built so
// that every dependency between datasets shows (tests/architecture/fixtures/routeDatasetsData.ts).
// routeDatasets.ts is the registry under test: if a screen starts to use another dataset, or stops
// using one, this test fails and says which.
//
// C-001A-HOTFIX1: the HTML is not enough. A screen can show nothing of a dataset and still be fed by
// it through the engine (the forecast of Compras reads the working days of the targets, which no
// screen shows: the coverage and the "posible sobrecompra" signal moved without the page noticing).
// So every render also records EVERY call the screen makes to the repository, with its result
// (the engine it really uses), and the parity is checked on those calls too.
//
// Known difference (Inventario): the catalog of the inventory is the product master; before, sales
// also marked products with a status and created products that exist only in sales, and the
// inventory read them. Inventario no longer reads sales (the registry says so) and the test below
// ("Inventario") states exactly what changes.

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// "Before C-001A" = a screen whose context is NOT limited to the datasets of its route.
const flags = vi.hoisted(() => ({ unmasked: false }))

// Records every call a screen makes to the repository (member.method(args) => result).
const recorder = vi.hoisted(() => {
  const VOLATILE = new Set(['generatedAt', 'forecastGeneratedAt', 'purchasingGeneratedAt'])

  function serialize(value: unknown): string {
    return JSON.stringify(value, (key, item) => {
      if (VOLATILE.has(key)) {
        return undefined
      }

      if (item instanceof Map) {
        return [...item.entries()]
      }

      if (item instanceof Set) {
        return [...item]
      }

      return item
    })?.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/g, '<timestamp>') ?? 'undefined'
  }

  function record(target: object, log: string[], path: string, depth = 0): object {
    return new Proxy(target, {
      get(object, property) {
        const value = Reflect.get(object, property, object) as unknown

        if (typeof property === 'symbol') {
          return value
        }

        const name = path + '.' + property

        if (typeof value === 'function') {
          return (...args: unknown[]) => {
            const result = (value as (...inner: unknown[]) => unknown).apply(object, args)

            log.push(name + '(' + serialize(args) + ') => ' + serialize(result))

            return result
          }
        }

        if (
          value !== null &&
          typeof value === 'object' &&
          !(value instanceof Map) &&
          !(value instanceof Set) &&
          !Array.isArray(value) &&
          depth < 2
        ) {
          return record(value, log, name, depth + 1)
        }

        log.push(name + ' => ' + serialize(value))

        return value
      },
    })
  }

  return { log: null as string[] | null, record }
})

vi.mock('../../src/core/business/buildBusinessIntelligence', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('../../src/core/business/buildBusinessIntelligence')
  >()

  return {
    ...actual,
    buildBusinessIntelligence: (
      ...args: Parameters<typeof actual.buildBusinessIntelligence>
    ) => {
      const model = actual.buildBusinessIntelligence(...args)

      return recorder.log
        ? { ...model, repository: recorder.record(model.repository, recorder.log, 'repository') as typeof model.repository }
        : model
    },
  }
})

vi.mock('../../src/features/data-center/datasets/routeDatasets', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('../../src/features/data-center/datasets/routeDatasets')
  >()

  return {
    ...actual,
    datasetsForRoute: (path: string) =>
      flags.unmasked ? actual.HYDRATED_DATASET_IDS : actual.datasetsForRoute(path),
  }
})

// Static rendering (server) of a zustand hook reads the INITIAL state of the store, never the one
// set by the test. The hook reads the current state here, so the screens render what the store has.
vi.mock('../../src/features/data-center/store/dataCenterStore', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('../../src/features/data-center/store/dataCenterStore')
  >()
  const store = actual.useDataCenterStore
  const useCurrentState = Object.assign(
    (selector: (state: unknown) => unknown) => selector(store.getState()),
    { getState: store.getState, setState: store.setState },
  )

  return { ...actual, useDataCenterStore: useCurrentState }
})

import { AuthProvider } from '../../src/features/auth/AuthContext'
import type { AuthenticatedUser } from '../../src/features/auth/authTypes'
import { CustomerDirectoryPage } from '../../src/features/customer-intelligence/pages/CustomerDirectoryPage'
import { CustomerIntelligencePage } from '../../src/features/customer-intelligence/pages/CustomerIntelligencePage'
import {
  datasetsForRoute,
  withDatasetDependencies,
  type HydratedDatasetId,
} from '../../src/features/data-center/datasets/routeDatasets'
import { initialDatasetStatus } from '../../src/features/data-center/store/datasetLoaders'
import { useDataCenterStore } from '../../src/features/data-center/store/dataCenterStore'
import { InventoryWorkspacePage } from '../../src/features/inventory-workspace/pages/InventoryWorkspacePage'
import { PricingLaboratoryPage } from '../../src/features/pricing-laboratory/pages/PricingLaboratoryPage'
import { ProductIdentityQualityPage } from '../../src/features/product-identity-quality/pages/ProductIdentityQualityPage'
import { ProductDirectoryPage } from '../../src/features/product-intelligence/pages/ProductDirectoryPage'
import { ProductIntelligencePage } from '../../src/features/product-intelligence/pages/ProductIntelligencePage'
import { PurchasingWorkspacePage } from '../../src/features/purchasing-workspace/pages/PurchasingWorkspacePage'
import * as data from './fixtures/routeDatasetsData'

// Every dataset has sample data (C-001A-HOTFIX1: projects and project-billings too, so that the
// engine audit would see a screen fed by them).
const SAMPLE_DATASETS: HydratedDatasetId[] = [
  'sales',
  'targets',
  'products',
  'inventory',
  'purchases',
  'purchase-requests',
  'projects',
  'project-billings',
  'exchange-rates',
  'pricing',
  'customers',
  'purchasing-demand',
]

// What a screen had before C-001B: every dataset, and no demand (Compras read the sales).
const BEFORE_DATASETS = SAMPLE_DATASETS.filter((id) => id !== 'purchasing-demand')

const EMPTY = {
  salesSummary: null,
  normalizedSales: [],
  salesCostHidden: false,
  lastImportedFile: null,
  lastImportedAt: null,
  targetSummary: null,
  normalizedTargets: [],
  purchasingDemand: null,
  productMasterSummary: null,
  normalizedProductMaster: [],
  inventorySummary: null,
  normalizedInventory: [],
  purchaseOrderSummary: null,
  normalizedPurchaseOrders: [],
  purchaseRequestSummary: null,
  normalizedPurchaseRequests: [],
  projectsSummary: null,
  normalizedProjects: [],
  projectBillingSummary: null,
  normalizedProjectBillings: [],
  exchangeRateSummary: null,
  normalizedExchangeRates: [],
  pricingSummary: null,
  normalizedPricing: [],
  customerMasterSummary: null,
  normalizedCustomerMaster: [],
  importStatus: 'idle' as const,
  datasetStatus: initialDatasetStatus(),
}

/** The store as the loaders leave it after loading exactly these datasets (and their dependencies). */
function storeFor(ids: readonly HydratedDatasetId[]) {
  const loaded = new Set(withDatasetDependencies(ids))
  const state: Record<string, unknown> = { ...EMPTY }

  if (loaded.has('sales')) {
    state.normalizedSales = data.sales
    state.salesSummary = { processedRows: data.sales.length }
    state.lastImportedAt = '2026-03-14T00:00:00Z'
  }

  if (loaded.has('targets')) {
    state.normalizedTargets = data.targets
  }

  if (loaded.has('purchasing-demand')) {
    state.purchasingDemand = data.purchasingDemand
  }

  if (loaded.has('products')) {
    state.normalizedProductMaster = data.productMaster
  }

  if (loaded.has('inventory')) {
    state.normalizedInventory = data.inventory
  }

  if (loaded.has('purchases')) {
    state.normalizedPurchaseOrders = data.purchaseOrders
  }

  if (loaded.has('purchase-requests')) {
    state.normalizedPurchaseRequests = data.purchaseRequests
  }

  if (loaded.has('projects')) {
    state.normalizedProjects = data.projects
  }

  if (loaded.has('project-billings')) {
    state.normalizedProjectBillings = data.projectBillings
  }

  if (loaded.has('exchange-rates')) {
    state.normalizedExchangeRates = data.exchangeRates
  }

  if (loaded.has('pricing')) {
    // The loader builds the inputs against the product master it already has.
    state.normalizedPricing = data.pricingInputsFor(
      loaded.has('products') ? data.productMaster : [],
    ).inputs
  }

  if (loaded.has('customers')) {
    state.normalizedCustomerMaster = data.customers
  }

  return state
}

interface Screen {
  name: string
  /** The path of the registry (routeDatasets.ts). */
  route: string
  pattern: string
  url: string
  element: () => ReactElement
}

const SCREENS: Screen[] = [
  { name: 'Clientes · directorio', route: 'customers', pattern: '/customers', url: '/customers', element: () => <CustomerDirectoryPage /> },
  { name: 'Clientes · ficha C-1', route: 'customers/:customerId', pattern: '/customers/:customerId', url: '/customers/C-1', element: () => <CustomerIntelligencePage /> },
  { name: 'Clientes · ficha C-2', route: 'customers/:customerId', pattern: '/customers/:customerId', url: '/customers/C-2', element: () => <CustomerIntelligencePage /> },
  { name: 'Productos · directorio', route: 'products', pattern: '/products', url: '/products', element: () => <ProductDirectoryPage /> },
  { name: 'Productos · ficha P-1', route: 'products/:productId', pattern: '/products/:productId', url: '/products/P-1', element: () => <ProductIntelligencePage /> },
  { name: 'Productos · ficha P-OLD', route: 'products/:productId', pattern: '/products/:productId', url: '/products/P-OLD', element: () => <ProductIntelligencePage /> },
  { name: 'Productos · ficha S-ONLY', route: 'products/:productId', pattern: '/products/:productId', url: '/products/S-ONLY', element: () => <ProductIntelligencePage /> },
  { name: 'Laboratorio de precios', route: 'pricing', pattern: '/pricing', url: '/pricing', element: () => <PricingLaboratoryPage /> },
  { name: 'Inventario', route: 'inventory', pattern: '/inventory', url: '/inventory', element: () => <InventoryWorkspacePage /> },
  { name: 'Compras', route: 'purchasing', pattern: '/purchasing', url: '/purchasing', element: () => <PurchasingWorkspacePage /> },
  { name: 'Calidad de producto', route: 'data-quality/products', pattern: '/data-quality/products', url: '/data-quality/products', element: () => <ProductIdentityQualityPage /> },
]

// An administrator with cost access: the screens show everything they can.
const USER: AuthenticatedUser = {
  id: 1,
  email: 'admin@example.com',
  name: 'Admin',
  role: 'admin',
  roleName: 'Administrador',
  scope: 'all',
  writeAccess: true,
  costAccess: true,
  brandIds: [],
}

function render(screen: Screen, ids: readonly HydratedDatasetId[]): string {
  useDataCenterStore.setState(storeFor(ids) as never)

  return renderToStaticMarkup(
    <AuthProvider user={USER}>
      <MemoryRouter initialEntries={[screen.url]}>
        <Routes>
          <Route path={screen.pattern} element={screen.element()} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  )
}

/** What the screen showed before C-001A: every dataset in the store and in its context. */
function renderBefore(screen: Screen): string {
  flags.unmasked = true

  try {
    return render(screen, BEFORE_DATASETS)
  } finally {
    flags.unmasked = false
  }
}

// buildWorkspaceContext asks the repository for its periods to resolve context.currentPeriodId, for
// every screen. Only the two fichas that have sales read that id (checked below), so the call is
// not part of what a screen computes.
const CONTEXT_CALLS = ['repository.getPeriods(']

// Known engine differences of the Laboratorio de precios (documented in C-001A): it asks the
// repository for the product and the brand of each price. Without sales,
// - the product comes from the master alone, so its commercial status is the master's (sales used to
//   override it); the screen reads the identity fields only (id, name, code, model, sku, brand);
// - the brand does not exist (brands are born from sales), so the screen shows the brand key of the
//   price as the name (same text unless the sales name differs from the key; the HTML parity above
//   is what checks the visible name).
const PRICING_PRODUCT_FIELDS = ['id', 'name', 'code', 'model', 'sku', 'brandId', 'brand']
const KNOWN_ENGINE_DIFFERENCES: Record<string, { ignore: string[], project: Record<string, string[]> }> = {
  pricing: {
    ignore: ['repository.brand.findById('],
    project: { 'repository.product.findById(': PRICING_PRODUCT_FIELDS },
  },
}

function projectLine(line: string, fields: readonly string[]): string {
  const split = line.indexOf(') => ')

  if (split < 0) {
    return line
  }

  const result = JSON.parse(line.slice(split + 5)) as Record<string, unknown> | null

  if (result === null || typeof result !== 'object') {
    return line
  }

  return line.slice(0, split + 5) + JSON.stringify(Object.fromEntries(fields.map((field) => [field, result[field]])))
}

/** Every call the screen makes to the repository, with its result: the engine it really uses. */
function engineCalls(screen: Screen, ids: readonly HydratedDatasetId[], before = false): string[] {
  recorder.log = []

  try {
    if (before) {
      renderBefore(screen)
    } else {
      render(screen, ids)
    }

    const known = KNOWN_ENGINE_DIFFERENCES[screen.route]

    return recorder.log
      .filter((line) => !CONTEXT_CALLS.some((call) => line.startsWith(call)))
      .filter((line) => !known?.ignore.some((call) => line.startsWith(call)))
      .map((line) => {
        const call = Object.keys(known?.project ?? {}).find((prefix) => line.startsWith(prefix))

        return call ? projectLine(line, known!.project[call]!) : line
      })
  } finally {
    recorder.log = null
  }
}

/** What the screen shows plus what the engine it calls computes. */
function fingerprint(screen: Screen, ids: readonly HydratedDatasetId[]): string {
  return render(screen, ids) + '\n' + engineCalls(screen, ids).join('\n')
}

/** The first call whose result differs (or a missing one), to say WHICH engine result moved. */
function firstEngineDifference(actual: readonly string[], expected: readonly string[]): string | undefined {
  const length = Math.max(actual.length, expected.length)

  for (let index = 0; index < length; index += 1) {
    if (actual[index] !== expected[index]) {
      return '#' + index + '\n  now:    ' + (actual[index] ?? '(no call)').slice(0, 300) + '\n  before: ' + (expected[index] ?? '(no call)').slice(0, 300)
    }
  }

  return undefined
}

beforeEach(() => {
  flags.unmasked = false
  useDataCenterStore.setState(EMPTY as never)
})

// Inventario (C-001A) and Compras (C-001B) are the screens that change by design: each has its own
// test. Compras reads the demand the server aggregates instead of the sales, and the subtitle of its
// forecast counts the products with sales in the window.
const SAME_AS_BEFORE = SCREENS.filter((screen) => screen.route !== 'inventory' && screen.route !== 'purchasing')

describe('C-001A every screen is the same with only the datasets of its route', () => {
  it.each(SAME_AS_BEFORE)('$name: only its datasets give what it showed with all of them', (screen) => {
    const withDeclared = render(screen, datasetsForRoute(screen.route))

    expect(withDeclared.length).toBeGreaterThan(200)
    expect(withDeclared).toBe(renderBefore(screen))
  })

  it.each(SCREENS)('$name: what other screens loaded never changes it', (screen) => {
    const declared = datasetsForRoute(screen.route)

    // Every dataset in the store, only the declared ones in its context.
    expect(render(screen, SAMPLE_DATASETS)).toBe(render(screen, declared))
  })

  it('Inventario: it reads the catalog (the product master), no longer the status that sales gave', () => {
    const inventory = SCREENS.find((screen) => screen.route === 'inventory')!
    const now = render(inventory, datasetsForRoute('inventory'))
    const before = renderBefore(inventory)
    const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

    // Before, sales gave a status to a product that is not in the master (S-ONLY) and replaced the
    // master status of P-1: the screen counted one more classified product and listed an extra
    // category. Now the classification is the master's alone.
    expect(now).not.toBe(before)
    expect(text(before)).toContain('7 productos cuentan con clasificación A, B, C, D o E.')
    expect(text(now)).toContain('6 productos cuentan con clasificación A, B, C, D o E.')
    expect(datasetsForRoute('inventory')).not.toContain('sales')
  })
})

// A dataset is needed by a ROUTE when leaving it out changes at least one of its screens (the
// sample urls of a route are different records: a customer, a product that was superseded, ...).
const ROUTES = [...new Set(SCREENS.map((screen) => screen.route))]

describe('C-001A every dataset of a route is needed by it', () => {
  it.each(ROUTES)('%s', (route) => {
    const screens = SCREENS.filter((screen) => screen.route === route)
    const declared = datasetsForRoute(route)
    const unneeded = declared.filter((id) => {
      const without = withDatasetDependencies(declared.filter((other) => other !== id))

      // A dataset another one of the route depends on (products for pricing) cannot be left out.
      if (without.includes(id)) {
        return false
      }

      // The page AND the engine it calls: a dataset can feed a calculation that the page does not show.
      return screens.every((screen) => fingerprint(screen, without) === fingerprint(screen, declared))
    })

    expect(unneeded).toEqual([])
  })
})

describe('C-001A-HOTFIX1 the engine of every screen gives the same with only the datasets of its route', () => {
  it.each(SAME_AS_BEFORE)('$name: every repository call returns what it returned with all the datasets', (screen) => {
    const withDeclared = engineCalls(screen, datasetsForRoute(screen.route))
    const before = engineCalls(screen, [], true)

    // The screen does call the engine (the test would be empty otherwise).
    expect(withDeclared.length).toBeGreaterThan(0)
    expect(firstEngineDifference(withDeclared, before)).toBeUndefined()
  })

  it.each(SCREENS)('$name: what other screens loaded never changes what the engine gives it', (screen) => {
    const declared = datasetsForRoute(screen.route)

    expect(firstEngineDifference(engineCalls(screen, declared), engineCalls(screen, SAMPLE_DATASETS))).toBeUndefined()
  })

  it('the audit sees the defect it was written for: Compras without targets computes another forecast', () => {
    const purchasing = SCREENS.find((screen) => screen.route === 'purchasing')!
    const declared = datasetsForRoute('purchasing')
    const withoutTargets = declared.filter((id) => id !== 'targets')

    expect(declared).toContain('targets')
    expect(firstEngineDifference(engineCalls(purchasing, withoutTargets), engineCalls(purchasing, declared))).toContain('purchasingForecast')
    expect(render(purchasing, withoutTargets)).not.toBe(render(purchasing, declared))
  })
})

describe('C-001A-HOTFIX1 Compras: demand, coverage and potential overbuy with an open purchase order', () => {
  const purchasing = SCREENS.find((screen) => screen.route === 'purchasing')!
  const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

  it('E-1 (2 units a month, 120 available, open purchase order) is a potential overbuy review', () => {
    const html = text(render(purchasing, datasetsForRoute('purchasing')))

    expect(html).toContain('1 artículos requieren revisión de posible sobreabastecimiento')
    expect(html).toContain('E-1')
  })

  it('it asks for no sales: the route has the demand and the targets, not the sales', () => {
    expect(datasetsForRoute('purchasing')).not.toContain('sales')
    expect(datasetsForRoute('purchasing')).toEqual(expect.arrayContaining(['purchasing-demand', 'targets']))
  })

  // The only text that changes by decision (C-001B): the subtitle of the forecast KPI.
  const withoutSubtitle = (html: string) =>
    html.replace(/\d+ productos (?:disponibles en Forecast|con venta en la ventana de demanda(?: \([^)]*\))?)/, 'N productos')

  it('the forecast, the coverage and the overbuy count are the same with the demand of the server as with all the sales (but the subtitle)', () => {
    const withRoute = text(render(purchasing, datasetsForRoute('purchasing')))
    const withAll = text(renderBefore(purchasing))

    expect(withoutSubtitle(withRoute)).toBe(withoutSubtitle(withAll))
    expect(withRoute).toContain('1 artículos requieren revisión')
    expect(withRoute).toContain('productos con venta en la ventana de demanda (ene–mar 2026)')
    expect(withRoute).not.toContain('productos disponibles en Forecast')
  })

  it('without the targets the same item shows another demand and coverage (the production defect)', () => {
    const withTargets = text(render(purchasing, datasetsForRoute('purchasing')))
    const withoutTargets = text(render(purchasing, datasetsForRoute('purchasing').filter((id) => id !== 'targets')))

    expect(withoutTargets).not.toBe(withTargets)
  })
})

describe('C-001A-HOTFIX1 the only screens that read the current period of the context have sales', () => {
  it('context.currentPeriodId (the latest sales period) is read by the customer and product fichas only', () => {
    const features = join(process.cwd(), 'src', 'features')
    const readers: string[] = []

    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name)

        if (entry.isDirectory()) {
          walk(path)
        } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) && !path.includes('data-center') && !path.includes(join('workspaces', 'shared'))) {
          if (/context\.currentPeriodId|workspace\.currentPeriodId/.test(readFileSync(path, 'utf8'))) {
            readers.push(entry.name)
          }
        }
      }
    }

    walk(features)

    expect(readers.sort()).toEqual(['useCustomerIntelligenceWorkspace.ts', 'useProductIntelligenceWorkspace.ts'])
    expect(datasetsForRoute('customers/:customerId')).toContain('sales')
    expect(datasetsForRoute('products/:productId')).toContain('sales')
  })
})
