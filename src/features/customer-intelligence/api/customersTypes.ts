// CU-001B: the shapes of GET /api/customers (directory) and GET /api/customers/:id (ficha), as the
// server of CU-001A sends them (server/routes/customerIntelligence.js). Nothing here is calculated in the
// browser: the lifecycle, the attention reason, the variation, the Top 10 and the signals come ready.

import type {
  CreateActionBody,
} from '../../brand-insights/api/insightsTypes'

import type {
  DeclineEvaluation,
} from '../../../shared/calendar/calendarText'

export type CustomersView = 'mine' | 'all'

export type CustomerStatusCode = 'new' | 'recovered' | 'active' | 'inactive' | 'lost'

// CU-001B-HOTFIX2: "requieren atención" is only "por recuperar" and "caída"; Inactivo and Perdido are the status.
export type CustomerAttentionCode = 'to_recover' | 'decline'

export type CustomerSort = 'revenue' | 'growth' | 'decline' | 'last-purchase'

// 'idle' = "Inactivos y perdidos" (the status, not the attention).
export type CustomerFilter = 'all' | 'attention' | 'idle'

export interface CustomerStatus {
  code: CustomerStatusCode
  label: string
}

export interface CustomerAttention {
  code: CustomerAttentionCode
  label: string
}

export interface CustomersPeriodComparison {
  currentFrom: string
  currentTo: string
  previousFrom: string
  previousTo: string
}

interface CustomersBase {
  ok: true
  view: CustomersView
  brandScope: string
  period: string | null
  periods: string[]
  dataCutoff: string | null
  rulesVersion?: string
  // 'no-sales-data' | 'no-comparison-window': the screen explains it, never invents numbers.
  reason?: string
}

// -- Directory ---------------------------------------------------------------------------

export interface CustomerBrandsCell {
  count: number
  labels: string[]
}

export interface CustomerDirectoryRow {
  customerId: string
  customerName: string
  // A generic account (044/045): listed with the tag "Excluida", never in rankings or signals.
  excluded: boolean
  status: CustomerStatus
  attention: CustomerAttention | null
  revenue: number
  previousRevenue: number
  // null ("—") before business day 10 of an open month.
  variation: number | null
  variationPercentage: number | null
  lastPurchaseDate: string | null
  daysSinceLastPurchase: number | null
  // Only when the section was asked with brands (the table and the Top 10).
  brands?: CustomerBrandsCell
}

export interface CustomerTopRow extends CustomerDirectoryRow {
  sharePercent: number | null
}

export interface CustomerDirectoryKpis {
  // CU-001B-HOTFIX1: the universe: the customers with a sale in the last 12 months (the excluded accounts included).
  customers: number
  activeCustomers: number
  revenue: number
  previousRevenue: number
  variation: number | null
  variationPercentage: number | null
  top10: { revenue: number, sharePercent: number | null }
  newCustomers: number
  recoveredCustomers: number
  attentionCustomers: number
  // CU-001B-HOTFIX2: Inactivo + Perdido, counted apart from the attention.
  idleCustomers?: number
  // The ones the minimum amount leaves out of "requieren atención".
  belowMinimum?: Record<CustomerAttentionCode, number>
  // The same populations by lifecycle status and by attention reason (to read the rules on real data).
  statusCounts?: Record<CustomerStatusCode, number>
  attentionByReason?: Record<CustomerAttentionCode, number>
  excluded: { customers: number, revenue: number }
}

export interface CustomerDirectoryRequest {
  view: CustomersView
  period?: string | null
  sections: readonly ('summary' | 'top' | 'table')[]
  q?: string
  filter?: CustomerFilter
  sort?: CustomerSort
  dir?: 'asc' | 'desc'
  limit?: number
  offset?: number
}

export interface CustomerDirectoryResponse extends CustomersBase {
  comparison?: CustomersPeriodComparison
  declineEvaluation?: DeclineEvaluation
  filter?: CustomerFilter
  sort?: CustomerSort
  dir?: 'asc' | 'desc'
  limit?: number
  offset?: number
  kpis: CustomerDirectoryKpis | null
  top10: CustomerTopRow[] | null
  page: { total: number, hasMore: boolean, rows: CustomerDirectoryRow[] } | null
}

// -- Ficha -------------------------------------------------------------------------------

export interface CustomerBrandOption {
  id: string
  label: string
}

export interface CustomerFichaHeader {
  customerId: string
  customerName: string
  excluded: boolean
  status: CustomerStatus
  kam: string | null
  salesRep: string | null
  brandOptions: CustomerBrandOption[]
}

export interface CustomerVariation {
  revenue: number
  previousRevenue: number
  variation: number | null
  variationPercentage: number | null
}

export interface CustomerFichaKpis {
  period: CustomerVariation
  year: CustomerVariation & { from: string, to: string }
  lastPurchase: { date: string | null, days: number | null }
  active: { brands: number, products: number }
}

export interface CustomerSeriesMonth {
  period: string
  hasSales: boolean
  revenue: number | null
  // null with costHidden: the user has no cost access to every brand of that month (SEC-003D).
  grossProfit: number | null
  margin: number | null
  costHidden: boolean
  documents: number | null
  products: number | null
  brands: number | null
}

export interface CustomerBrandMixRow {
  brandKey: string
  brandLabel: string
  revenue12: number
  positiveMonths12: number
  active12: boolean
  previousRevenue12: number
  variation: number
  variationPercentage: number | null
  lastPurchaseDate: string | null
  pms: Array<{ id: number, name: string }>
  // "—" without an active PM (or the names when there are several).
  pmLabel: string
  canCreateAction: boolean
  createActionDisabledReason: string | null
  excluded: boolean
}

export interface CustomerTopProduct {
  itemKey: string
  itemCode: string | null
  model: string | null
  revenue: number
  quantity: number
  lastPurchaseDate: string | null
}

export interface CustomerLeftProduct {
  itemKey: string
  itemCode: string | null
  model: string | null
  brandKey: string
  brandLabel: string
  baseRevenue: number
}

export type CustomerSignalKind = 'left_brand' | 'decline' | 'left_products' | 'grows_in_brand'

/** The body that POST /api/actions takes (the server builds it, the screen only sends it). */
export type CustomerSignalCreateBody = CreateActionBody

export interface CustomerSignal {
  id: string
  kind: CustomerSignalKind
  category: 'risk' | 'opportunity'
  brandKey: string
  brandLabel: string
  // In $ of revenue.
  impact: number
  title: string
  detail: string
  evidence: Record<string, unknown>
  ruleCode: string
  profile?: { code: string, label: string, actionLabel: string | null, saleTypeLabel: string | null }
  create: CustomerSignalCreateBody
  existingAction: { id: string, status: string } | null
  canCreate: boolean
  createDisabledReason: string | null
}

export interface CustomerFichaResponse extends CustomersBase {
  comparison?: CustomersPeriodComparison
  declineEvaluation?: DeclineEvaluation
  brand: string | null
  costHidden: boolean
  visibleMonths: number
  header: CustomerFichaHeader
  kpis: CustomerFichaKpis
  series: CustomerSeriesMonth[]
  brandMix: CustomerBrandMixRow[]
  products: { top: CustomerTopProduct[], left: CustomerLeftProduct[] }
  signals: CustomerSignal[]
}
