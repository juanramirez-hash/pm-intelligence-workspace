import {
  createBrowserRouter,
  type RouteObject,
} from 'react-router-dom'

import {
  WorkspaceRouteGuard,
} from '../features/auth/WorkspaceRouteGuard'

import {
  AppShell,
} from '../layouts/AppShell'

import {
  DataHydrationGate,
} from './DataHydrationGate'

import {
  datasetsForRoute,
} from '../features/data-center/datasets/routeDatasets'

import {
  BrandIndexRedirect,
  RetiredExecutiveRedirect,
  MyDayRedirect,
  SalesRedirect,
} from './legacyRedirects'

const loadMyDay = async () => {
  const module =
    await import(
      '../features/my-day/pages/MyDayPage'
    )

  return {
    Component:
      module.MyDayPage,
  }
}

// MB-001: the brand page. Directory and the Ventas, Clientes and Productos
// tabs read only /api/brands/* and stay outside DataHydrationGate.
const loadBrandsDirectory = async () => {
  const module =
    await import(
      '../features/brands/pages/BrandsDirectoryPage'
    )

  return {
    Component:
      module.BrandsDirectoryPage,
  }
}

const loadBrandTabsLayout = async () => {
  const module =
    await import(
      '../features/brands/pages/BrandPages'
    )

  return {
    Component:
      module.BrandTabsLayout,
  }
}

const loadBrandSales = async () => {
  const module =
    await import(
      '../features/brands/pages/BrandPages'
    )

  return {
    Component:
      module.BrandSalesPage,
  }
}

const loadBrandCustomers = async () => {
  const module =
    await import(
      '../features/brands/pages/BrandPages'
    )

  return {
    Component:
      module.BrandCustomersPage,
  }
}

const loadBrandProducts = async () => {
  const module =
    await import(
      '../features/brands/pages/BrandPages'
    )

  return {
    Component:
      module.BrandProductsPage,
  }
}

const loadBrandForecastTab = async () => {
  const module =
    await import(
      '../features/brands/pages/BrandPages'
    )

  return {
    Component:
      module.BrandForecastPage,
  }
}

// MB-003: Inteligencia is served by /api/brands/:brand/intelligence, so it is
// outside DataHydrationGate like the other tabs. The old browser calculation was
// deleted in MB-003C.
const loadBrandIntelligenceTab = async () => {
  const module =
    await import(
      '../features/brands/pages/BrandPages'
    )

  return {
    Component:
      module.BrandIntelligencePage,
  }
}

const loadCustomerDirectory = async () => {
  const module =
    await import(
      '../features/customer-intelligence/pages/CustomerDirectoryPage'
    )

  return {
    Component:
      module.CustomerDirectoryPage,
  }
}

const loadCustomerIntelligence = async () => {
  const module =
    await import(
      '../features/customer-intelligence/pages/CustomerIntelligencePage'
    )

  return {
    Component:
      module.CustomerIntelligencePage,
  }
}

const loadProductDirectory = async () => {
  const module =
    await import(
      '../features/product-intelligence/pages/ProductDirectoryPage'
    )

  return {
    Component:
      module.ProductDirectoryPage,
  }
}

const loadProductIntelligence = async () => {
  const module =
    await import(
      '../features/product-intelligence/pages/ProductIntelligencePage'
    )

  return {
    Component:
      module.ProductIntelligencePage,
  }
}

const loadProductIdentityQuality = async () => {
  const module =
    await import(
      '../features/product-identity-quality/pages/ProductIdentityQualityPage'
    )

  return {
    Component:
      module.ProductIdentityQualityPage,
  }
}

const loadPricingLaboratory = async () => {
  const module =
    await import(
      '../features/pricing-laboratory/pages/PricingLaboratoryPage'
    )

  return {
    Component:
      module.PricingLaboratoryPage,
  }
}

// MB-002: Pronóstico (the month close) reads only /api/forecast, so it is
// outside DataHydrationGate. The old workspace (forecast-workspace) has no route
// any more; its code stays until MB-002B.
// PRJ-001B: Proyectos (the project analysis) reads only /api/projects: outside DataHydrationGate.
const loadProjectsPage = async () => {
  const module =
    await import(
      '../features/projects/pages/ProjectsPage'
    )

  return {
    Component:
      module.ProjectsPage,
  }
}

const loadForecastPage = async () => {
  const module =
    await import(
      '../features/forecast/pages/ForecastPage'
    )

  return {
    Component:
      module.ForecastPage,
  }
}

const loadInventoryWorkspace = async () => {
  const module =
    await import(
      '../features/inventory-workspace/pages/InventoryWorkspacePage'
    )

  return {
    Component:
      module.InventoryWorkspacePage,
  }
}

const loadPurchasingWorkspace = async () => {
  const module =
    await import(
      '../features/purchasing-workspace/pages/PurchasingWorkspacePage'
    )

  return {
    Component:
      module.PurchasingWorkspacePage,
  }
}

const loadActionsWorkspace = async () => {
  const module =
    await import(
      '../features/actions/pages/ActionsWorkspacePage'
    )

  return {
    Component:
      module.ActionsWorkspacePage,
  }
}

const loadDataCenter = async () => {
  const module =
    await import(
      '../features/data-center/DataCenterPage'
    )

  return {
    Component:
      module.DataCenterPage,
  }
}

const loadSettings = async () => {
  const module =
    await import(
      '../features/settings/SettingsPage'
    )

  return {
    Component:
      module.SettingsPage,
  }
}

// C-001A: each route downloads ONLY the datasets listed for it in routeDatasets.ts (the one
// registry). A route with datasets is wrapped in its own DataHydrationGate; one without them is
// not wrapped and never shows the loading indicator.
function dataRoute(
  path: string,
  lazy: RouteObject['lazy'],
): RouteObject {
  const datasets =
    datasetsForRoute(path)

  const leaf: RouteObject = {
    path,
    lazy,
  }

  if (datasets.length === 0) {
    return leaf
  }

  return {
    element: (
      <DataHydrationGate
        datasets={datasets}
      />
    ),
    children: [leaf],
  }
}

// Workspace routes (guarded by role). Their datasets come from dataRoute().
const workspaceRoutes: RouteObject[] =
  [
    {
      path: '/',
      element: <AppShell />,
      children: [
        {
          element: (
            <WorkspaceRouteGuard
              workspaceId="customers"
            />
          ),
          children: [
            dataRoute(
              'customers',
              loadCustomerDirectory,
            ),
            dataRoute(
              'customers/:customerId',
              loadCustomerIntelligence,
            ),
          ],
        },

        {
          element: (
            <WorkspaceRouteGuard
              workspaceId="products"
            />
          ),
          children: [
            dataRoute(
              'products',
              loadProductDirectory,
            ),
            dataRoute(
              'products/:productId',
              loadProductIntelligence,
            ),
          ],
        },

        {
          element: (
            <WorkspaceRouteGuard
              workspaceId="pricing"
            />
          ),
          children: [
            dataRoute(
              'pricing',
              loadPricingLaboratory,
            ),
          ],
        },

        {
          element: (
            <WorkspaceRouteGuard
              workspaceId="inventory"
            />
          ),
          children: [
            dataRoute(
              'inventory',
              loadInventoryWorkspace,
            ),
          ],
        },

        {
          element: (
            <WorkspaceRouteGuard
              workspaceId="purchasing"
            />
          ),
          children: [
            dataRoute(
              'purchasing',
              loadPurchasingWorkspace,
            ),
          ],
        },

        {
          element: (
            <WorkspaceRouteGuard
              workspaceId="actions"
            />
          ),
          children: [
            dataRoute(
              'actions',
              loadActionsWorkspace,
            ),
          ],
        },

        {
          element: (
            <WorkspaceRouteGuard
              workspaceId="data-center"
            />
          ),
          children: [
            dataRoute(
              'data-center',
              loadDataCenter,
            ),
          ],
        },

        {
          element: (
            <WorkspaceRouteGuard
              workspaceId="product-quality"
            />
          ),
          children: [
            dataRoute(
              'data-quality/products',
              loadProductIdentityQuality,
            ),
          ],
        },

        {
          element: (
            <WorkspaceRouteGuard
              workspaceId="settings"
            />
          ),
          children: [
            dataRoute(
              'settings',
              loadSettings,
            ),
          ],
        },
      ],
    },
  ]

// MD-003: "Mi día" reads only /api/my-day/* and /api/actions, so it stays
// outside DataHydrationGate and never downloads the datasets.
// NAV-001: it is the home page ("/"), where everyone lands after the login.
const myDayRoute: RouteObject = {
  element: (
    <WorkspaceRouteGuard
      workspaceId="my-day"
    />
  ),
  children: [
    {
      index: true,
      lazy:
        loadMyDay,
    },
  ],
}

// MB-001: /brands and the Ventas, Clientes and Productos tabs read only
// /api/brands/*: outside DataHydrationGate, so no dataset is downloaded.
const brandsRoute: RouteObject = {
  element: (
    <WorkspaceRouteGuard
      workspaceId="brands"
    />
  ),
  children: [
    {
      path: 'brands',
      lazy:
        loadBrandsDirectory,
    },
    {
      path: 'brands/:brandId',
      lazy:
        loadBrandTabsLayout,
      children: [
        {
          index: true,
          element: <BrandIndexRedirect />,
        },
        {
          path: 'ventas',
          lazy:
            loadBrandSales,
        },
        {
          path: 'clientes',
          lazy:
            loadBrandCustomers,
        },
        {
          path: 'productos',
          lazy:
            loadBrandProducts,
        },
        {
          // MB-002: the close of the month of the brand.
          path: 'pronostico',
          lazy:
            loadBrandForecastTab,
        },
        {
          // MB-003: the intelligence of the brand.
          path: 'inteligencia',
          lazy:
            loadBrandIntelligenceTab,
        },
      ],
    },
  ],
}

// PRJ-001B: /projects reads only /api/projects: outside DataHydrationGate, with the access of Pronóstico.
const projectsRoute: RouteObject = {
  element: (
    <WorkspaceRouteGuard
      workspaceId="projects"
    />
  ),
  children: [
    {
      path: 'projects',
      lazy:
        loadProjectsPage,
    },
  ],
}

// MB-002: /forecast reads only /api/forecast: outside DataHydrationGate.
const forecastRoute: RouteObject = {
  element: (
    <WorkspaceRouteGuard
      workspaceId="forecast"
    />
  ),
  children: [
    {
      path: 'forecast',
      lazy:
        loadForecastPage,
    },
  ],
}

// NAV-001: old addresses keep working (bookmarks). Outside the gate: a
// redirect never downloads the datasets.
const legacyRedirects: RouteObject[] = [
  {
    path: 'my-day',
    element: <MyDayRedirect />,
  },
  {
    // EX-001: the Panorama ejecutivo was retired (its code stays until EX-001B).
    path: 'attention/:domain',
    element: <RetiredExecutiveRedirect />,
  },
  {
    path: 'executive',
    element: <RetiredExecutiveRedirect />,
  },
  {
    path: 'executive/attention/:domain',
    element: <RetiredExecutiveRedirect />,
  },
  {
    // MB-001: the Ventas workspace is replaced by the brand page.
    path: 'sales',
    element: <SalesRedirect />,
  },
]

/**
 * Adds "Mi día", the brand page, Pronóstico and the redirects (they never use the datasets) to
 * the workspace routes. The gates are not added here any more: dataRoute() gives each workspace
 * route its own, with its own datasets (C-001A).
 */
export function withDataHydrationGate(
  routes: RouteObject[],
): RouteObject[] {
  return routes.map((root) => ({
    ...root,
    children: [
      myDayRoute,
      brandsRoute,
      forecastRoute,
      projectsRoute,
      ...legacyRedirects,
      ...(root.children ?? []),
    ],
  }) as RouteObject)
}

export const appRoutes =
  withDataHydrationGate(workspaceRoutes)

export const router =
  createBrowserRouter(appRoutes)