// PR-001B: the shapes of GET /api/products (directory), GET /api/products/:itemKey (ficha) and GET /api/products/export, as the
// server of PR-001A sends them (server/routes/productIntelligence.js, rules in services/productRules.js). Nothing here is calculated
// in the browser: the state, the attention reason, the availability, the coverage, the variation, the Top 10, the concentration and the
// signals come ready.

import type {
  CreateActionBody,
} from '../../brand-insights/api/insightsTypes'

import type {
  DeclineEvaluation,
} from '../../../shared/calendar/calendarText'

export type ProductsView = 'mine' | 'all'

export type ProductStateCode = 'new' | 'active' | 'dormant'

// The A-E status of the Product Master, as it comes.
export type ProductCommercialStatus = 'A' | 'B' | 'C' | 'D' | 'E'

export type ProductAttentionCode = 'out_of_stock' | 'low_stock' | 'decline' | 'to_recover'

export type ProductSort = 'revenue' | 'growth' | 'decline' | 'coverage' | 'last-sale' | 'name'

export type ProductFilter = 'all' | 'attention'

export interface ProductState {
  code: ProductStateCode
  label: string
}

export interface ProductAttention {
  code: ProductAttentionCode
  label: string
  detail: string | null
}

/** The named constants of the rules: the screen never repeats a number. */
export interface ProductRulesConstants {
  dormantMonths: number
  concentrationShare: number
  lowStockCoverageDays: number
  demandWindowMonths: number
  minimumListedAmount: number
  declineThreshold: number
  topProducts: number
  topCustomers: number
  projectsWarehouse: readonly string[]
  catalogStatus: string
}

export interface ProductsPeriodComparison {
  currentFrom: string
  currentTo: string
  previousFrom: string
  previousTo: string
}

interface ProductsBase {
  ok: true
  view: ProductsView
  brandScope: string
  period: string | null
  periods: string[]
  dataCutoff: string | null
  rulesVersion?: string
  rules?: ProductRulesConstants
  notes?: Record<string, string>
  // 'no-sales-data' | 'no-comparison-window': the screen explains it, never invents numbers.
  reason?: string
}

// -- Directory ---------------------------------------------------------------------------

export interface ProductDirectoryRow {
  itemKey: string
  itemCode: string
  model: string | null
  description: string | null
  brandKey: string | null
  brandLabel: string | null
  commercialStatus: ProductCommercialStatus | null
  commercialStatusLabel: string | null
  state: ProductState
  catalogStatus: string | null
  // Missing is null ("—"), never 0: an article that is not in the latest inventory has no stock figure.
  available: number | null
  projectsOnHand: number | null
  pendingReceiptUnits: number | null
  coverageDays: number | null
  avgMonthlyUnits: number | null
  revenue: number
  previousRevenue: number
  // null ("—") before business day 10 of an open month.
  variation: number | null
  variationPercentage: number | null
  customers: number
  lostCustomers: number
  lastSaleDate: string | null
  monthsWithoutSale: number | null
  attention: ProductAttention | null
}

export interface ProductTopRow extends ProductDirectoryRow {
  sharePercent: number | null
}

export interface ProductOtherSales {
  revenue: number
  previousRevenue: number
  // "Ajustes y notas de crédito fuera del directorio".
  unlisted: { label: string, revenue: number, previousRevenue: number, products: number }
  // "Ventas sin artículo": shown only when `visible` (not $0).
  withoutProduct: { label: string, revenue: number, previousRevenue: number, visible: boolean }
}

export interface ProductDirectoryKpis {
  // The universe: the products with a sale in 12 months plus every article with stock.
  products: number
  withSales: number
  revenue: number
  previousRevenue: number
  variation: number | null
  variationPercentage: number | null
  listed: { revenue: number, previousRevenue: number }
  otherSales: ProductOtherSales | null
  top10: { revenue: number, sharePercent: number | null }
  outOfStockWithDemand: number
  lowStock: number
  attentionProducts: number
  attentionByReason: Record<ProductAttentionCode, number>
  stateCounts: Record<ProductStateCode, number>
  statusCounts: Record<ProductCommercialStatus | 'none', number>
}

export interface ProductDirectoryRequest {
  view: ProductsView
  period?: string | null
  sections: readonly ('summary' | 'top' | 'table')[]
  q?: string
  status?: ProductCommercialStatus | ''
  filter?: ProductFilter
  sort?: ProductSort
  dir?: 'asc' | 'desc'
  limit?: number
  offset?: number
}

export interface ProductInventoryHead {
  coverage: { complete: boolean, source: string } & Record<string, unknown>
  hasCatalogStatus: boolean
  freshness: Record<string, unknown>
}

export interface ProductDirectoryResponse extends ProductsBase {
  comparison?: ProductsPeriodComparison
  demandWindow?: { from: string, to: string, months: number }
  declineEvaluation?: DeclineEvaluation
  filter?: ProductFilter
  status?: ProductCommercialStatus | ''
  sort?: ProductSort
  dir?: 'asc' | 'desc'
  limit?: number
  offset?: number
  inventory?: ProductInventoryHead | null
  kpis: ProductDirectoryKpis | null
  top10: ProductTopRow[] | null
  page: { total: number, hasMore: boolean, rows: ProductDirectoryRow[] } | null
}

// -- Excel (GET /api/products/export) ---------------------------------------------------

export interface ProductsExportResponse extends ProductsBase {
  maxRows: number
  truncated: boolean
  total: number
  columns: Array<{ key: string, label: string }>
  rows: Array<Record<string, string | number | null>>
}

// -- Ficha -------------------------------------------------------------------------------

/** "Superseded By" / "Sustituto directo": the article of the master with its commercial stock. */
export interface ProductReference {
  reference: string
  itemKey: string
  // false = the reference is not in the master.
  resolved: boolean
  model: string | null
  available: number | null
  projectsOnHand: number | null
}

export interface ProductPmAssignment {
  label: string
  pms: Array<{ id: number, name: string }>
  canCreate: boolean
  reason: string | null
}

export interface ProductFichaHeader {
  itemKey: string
  itemCode: string
  model: string | null
  description: string | null
  brandKey: string | null
  brandLabel: string | null
  commercialStatus: ProductCommercialStatus | null
  commercialStatusLabel: string | null
  inMaster: boolean
  state: ProductState
  catalogStatus: string | null
  lastSaleDate: string | null
  pm: ProductPmAssignment
  supersededBy: ProductReference | null
  directSubstitute: ProductReference | null
}

export interface ProductVariation {
  revenue: number
  previousRevenue: number
  variation: number | null
  variationPercentage: number | null
}

export interface ProductConcentration {
  threshold: number
  topCustomer: { customerId: string, customerName: string, revenue: number, sharePercent: number | null } | null
  alert: boolean
}

export interface ProductFichaKpis {
  period: ProductVariation & { quantity: number, customers: number }
  year: ProductVariation & { customers: number, from: string, to: string }
  availability: {
    available: number | null
    projectsOnHand: number | null
    pendingReceiptUnits: number | null
    coverageDays: number | null
    avgMonthlyUnits: number | null
    kind: 'out-of-stock' | 'low-stock' | null
    nextArrival: string | null
  }
  customers: { period: number, year: number, concentration: ProductConcentration }
}

export interface ProductSeriesMonth {
  period: string
  hasSales: boolean
  revenue: number | null
  // null with costHidden: the user has no cost access to every brand of that month (SEC-003D).
  grossProfit: number | null
  margin: number | null
  costHidden: boolean
  quantity: number | null
  customers: number | null
}

export interface ProductBranchStock {
  location: string
  // The warehouse apart ("002 CDMX : PROYECTOS"): shown, but not counted in the commercial availability.
  projects: boolean
  onHand: number
  available: number
  committed: number
  inTransit: number
  onOrder: number
}

export interface ProductStockTotals {
  onHand: number
  available: number
  committed: number
  inTransit: number
  onOrder: number
}

export interface ProductPurchaseOrder {
  purchaseOrderNumber: string
  supplierName: string | null
  status: string
  shipmentStatus: string | null
  expectedReceiptDate: string | null
  quantity: number | null
  overdue: boolean
}

export interface ProductInventoryBlock {
  importId: number
  freshness: Record<string, unknown>
  branches: ProductBranchStock[]
  commercial: ProductStockTotals
  projects: ProductStockTotals
  purchaseOrders: ProductPurchaseOrder[]
}

export interface ProductTopCustomer {
  customerId: string
  customerName: string
  revenue: number
  lastPurchaseDate: string | null
  // A manufacturer or a generic account (044/045).
  excluded: boolean
  sharePercent: number | null
}

export interface ProductLostCustomer {
  customerId: string
  customerName: string
  baseRevenue: number
  lastPurchaseDate: string | null
}

export interface ProductFichaCustomers {
  top: ProductTopCustomer[]
  yearRevenue: number
  from: string
  to: string
  concentration: ProductConcentration
  lost: { count: number, baseRevenue: number, minimum: number, rows: ProductLostCustomer[] }
}

export type ProductSignalKind =
  | 'out_of_stock'
  | 'low_stock'
  | 'decline'
  | 'lost_customers'
  | 'concentration'
  | 'growth'

/** The body that POST /api/actions takes (the server builds it, the screen only sends it). */
export type ProductSignalCreateBody = CreateActionBody

export interface ProductSignal {
  id: string
  kind: ProductSignalKind
  category: 'risk' | 'opportunity'
  brandKey: string | null
  brandLabel: string | null
  // In $ of revenue (the stock signals in $ of the monthly demand).
  impact: number
  title: string
  detail: string
  evidence: Record<string, unknown>
  ruleCode: string
  create: ProductSignalCreateBody
  existingAction: { id: string, status: string } | null
  canCreate: boolean
  createDisabledReason: string | null
}

export interface ProductFichaResponse extends ProductsBase {
  comparison?: ProductsPeriodComparison
  demandWindow?: { from: string, to: string, months: number }
  declineEvaluation?: DeclineEvaluation
  costHidden: boolean
  header: ProductFichaHeader
  kpis: ProductFichaKpis
  series: ProductSeriesMonth[]
  inventory: ProductInventoryBlock | null
  customers: ProductFichaCustomers
  signals: ProductSignal[]
}
