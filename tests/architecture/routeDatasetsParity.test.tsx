// C-001A: each screen shows THE SAME with only the datasets of its route as with every dataset
// loaded (what it showed before), and every dataset of its route is needed by it.
//
// The real screens are rendered (static markup) against the real store, with sample data built so
// that every dependency between datasets shows (tests/architecture/fixtures/routeDatasetsData.ts).
// routeDatasets.ts is the registry under test: if a screen starts to use another dataset, or stops
// using one, this test fails and says which.
//
// Known difference (Inventario): the catalog of the inventory is the product master; before, sales
// also marked products with a status and created products that exist only in sales, and the
// inventory read them. Inventario no longer reads sales (the registry says so) and the test below
// ("Inventario") states exactly what changes.

import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// "Before C-001A" = a screen whose context is NOT limited to the datasets of its route.
const flags = vi.hoisted(() => ({ unmasked: false }))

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

// The datasets that have sample data. projects and project-billings have none: no screen reads
// them (checked in routeDatasets.test.ts).
const SAMPLE_DATASETS: HydratedDatasetId[] = [
  'sales',
  'targets',
  'products',
  'inventory',
  'purchases',
  'purchase-requests',
  'exchange-rates',
  'pricing',
  'customers',
]

const EMPTY = {
  salesSummary: null,
  normalizedSales: [],
  salesCostHidden: false,
  lastImportedFile: null,
  lastImportedAt: null,
  targetSummary: null,
  normalizedTargets: [],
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
    return render(screen, SAMPLE_DATASETS)
  } finally {
    flags.unmasked = false
  }
}

beforeEach(() => {
  flags.unmasked = false
  useDataCenterStore.setState(EMPTY as never)
})

// Inventario is the one screen that changes (see the header): it is checked by its own test.
const SAME_AS_BEFORE = SCREENS.filter((screen) => screen.route !== 'inventory')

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

      return screens.every((screen) => render(screen, without) === render(screen, declared))
    })

    expect(unneeded).toEqual([])
  })
})
