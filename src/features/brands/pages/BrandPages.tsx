// MB-001: route elements of the brand page. The tabs of Ventas, Clientes and
// Productos live under one BrandFrame (an Outlet) outside DataHydrationGate.
// Inteligencia is BrandIntelligenceRoute.tsx, its own chunk, so these tabs do
// not load the Decision Core code.

import {
  BrandFrame,
} from '../components/BrandFrame'

import {
  BrandCustomersTab,
  BrandProductsTab,
} from '../components/BrandListTabs'

import {
  BrandSalesTab,
} from '../components/BrandSalesTab'

import {
  BrandForecastTab,
} from '../../forecast/pages/BrandForecastTab'

export function BrandTabsLayout() {
  return <BrandFrame />
}

export function BrandSalesPage() {
  return <BrandSalesTab />
}

export function BrandCustomersPage() {
  return <BrandCustomersTab />
}

export function BrandProductsPage() {
  return <BrandProductsTab />
}

// MB-002: the close of the month of the brand (reads /api/brands/:brand/forecast).
export function BrandForecastPage() {
  return <BrandForecastTab />
}
