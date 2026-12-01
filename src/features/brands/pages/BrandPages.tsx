// MB-001: route elements of the brand page. Every tab (Ventas, Clientes,
// Productos, Pronóstico and, since MB-003, Inteligencia) lives under one
// BrandFrame (an Outlet) outside DataHydrationGate: the whole brand page reads
// only /api/brands/*.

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

import {
  BrandIntelligenceTab,
} from '../../brand-insights/pages/BrandIntelligenceTab'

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

// MB-003: the intelligence of the brand (reads /api/brands/:brand/intelligence).
export function BrandIntelligencePage() {
  return <BrandIntelligenceTab />
}
