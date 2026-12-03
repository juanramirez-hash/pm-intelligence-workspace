// MB-001: responses of /api/brands/* (delivery 2A). Every value the server
// sends as null stays null here and is shown as "—", never as 0. Gross
// profit and margin are null when costHidden is true.

import type {
  MyDayBrand,
  MyDayBrandSource,
  MyDayLifecycleStatus,
  MyDayPeriodStatus,
  MyDayTrendStatus,
  MyDayView,
  MyDayWorkingDays,
} from '../../my-day/api/myDayTypes'

import type {
  DeclineEvaluation,
} from '../../../shared/calendar/calendarText'

import type {
  DriverAction,
  DriverCustomerProduct,
  DriverProfile,
  DriverSaleType,
} from '../../brand-insights/api/insightsTypes'

export type {
  MyDayLifecycleStatus,
  MyDayTrendStatus,
  MyDayView,
}

export type BrandTabId = 'ventas' | 'clientes' | 'productos' | 'inteligencia' | 'pronostico'

export interface BrandBase {
  ok: true
  brandKey: string
  brandLabel: string
  period: string | null
  periods: string[]
  dataCutoff: string | null
  costHidden: boolean
  reason?: string
}

export interface BrandComparisonDates {
  basis?: string
  currentFrom: string
  currentTo: string
  previousFrom: string
  previousTo: string
}

// -- Directory ------------------------------------------------------------------

export interface BrandDirectoryRow extends Omit<MyDayBrand, 'participation'> {
  hasSalesInPeriod: boolean
  firstSaleDate: string | null
  lastSaleDate: string | null
}

export interface BrandDirectoryResponse {
  ok: true
  view: MyDayView
  brandSource: MyDayBrandSource
  period: string | null
  periods: string[]
  dataCutoff: string | null
  limit: number
  offset: number
  reason?: string
  periodStatus?: MyDayPeriodStatus
  workingDays?: MyDayWorkingDays
  calendarMissingYears?: number[]
  // EX-001-HOTFIX2: in an open month the "en caída" attention counts from the business day
  // minWorkingDays; `evaluable` false = it cannot be judged yet (elapsed of total business days).
  declineEvaluation?: DeclineEvaluation
  summary: {
    brands: number
    withSales: number
    withoutSales: number
    requiringAttention: number
    byLifecycle: Partial<Record<MyDayLifecycleStatus, number>>
  } | null
  total: number
  hasMore: boolean
  rows: BrandDirectoryRow[]
}

// EX-001: the variation sorts go both ways (dir); "Requieren atención" is attention=true.
export type BrandDirectorySort = 'revenue' | 'name' | 'variation' | 'variationAmount'

export interface BrandDirectoryRequest {
  view: MyDayView
  period?: string | null
  q?: string
  status?: string
  sales?: 'with' | 'without' | ''
  attention?: boolean
  sort?: BrandDirectorySort
  dir?: 'asc' | 'desc'
  limit: number
  offset: number
}

// -- Header -----------------------------------------------------------------------

export interface BrandTeamMember {
  id: number
  name: string
}

export interface BrandOpenAction {
  id: number
  title: string
  priority: string
  status: string
  horizon: string | null
  dueDate: string | null
  ownerName: string | null
  daysOverdue: number
}

export interface BrandHeaderResponse extends BrandBase {
  periodStatus?: MyDayPeriodStatus
  workingDays?: MyDayWorkingDays
  calendarMissingYears?: number[]
  comparison?: BrandComparisonDates | null
  // MB-002-HOTFIX2: the variation and Crece/Cae are "—" before business day 10 of an open month.
  declineEvaluation?: DeclineEvaluation
  hasSalesInPeriod?: boolean
  firstSaleDate?: string | null
  lastSaleDate?: string | null
  brand: Omit<MyDayBrand, 'participation'> | null
  team?: { pms: BrandTeamMember[], assistants: BrandTeamMember[] }
  actions?: {
    total: number
    overdue: number
    immediateOpen: number
    rows: BrandOpenAction[]
  }
}

// -- Sales ------------------------------------------------------------------------

export interface BrandVariation {
  amount: number | null
  percentage: number | null
}

export interface BrandMonthSide {
  dateFrom: string
  dateTo: string
  workingDays: number
  revenue: number
  grossProfit: number | null
  grossMargin: number | null
  quantity: number
  documents: number
  customers: number
  products: number
}

export interface BrandMonthOverMonth {
  available: boolean
  basis?: string
  periodStatus?: MyDayPeriodStatus
  holidaysExcluded?: boolean
  calendarMissingYears?: number[]
  costHidden: boolean
  // MB-002-HOTFIX2: every variation of the table is null ("—") when evaluable is false.
  declineEvaluation?: DeclineEvaluation
  current?: BrandMonthSide
  previous?: BrandMonthSide
  variations?: {
    revenue: BrandVariation
    grossProfit: BrandVariation
    grossMarginPoints: number | null
    customers: BrandVariation
    products: BrandVariation
    documents: BrandVariation
  }
}

export interface BrandYearWindow {
  year: number
  periodId: string
  dateFrom: string
  dateTo: string
  workingDays: number
  revenue: number
  grossProfit: number | null
  grossMargin: number | null
  quantity: number
  documents: number
  customers: number
  products: number
  rowCount: number
}

export interface BrandYearVariationSet {
  revenue: BrandVariation
  grossProfit: BrandVariation
  grossMarginPoints: number | null
  customers: BrandVariation
  products: BrandVariation
}

export interface BrandYearSlots {
  current: BrandYearWindow | null
  previousYear: BrandYearWindow | null
  twoYearsBack: BrandYearWindow | null
  variations: {
    vsPreviousYear: BrandYearVariationSet | null
    vsTwoYearsBack: BrandYearVariationSet | null
  }
}

export interface BrandAnnualProjection {
  year: number
  revenue: number
  grossProfit: number | null
  grossMargin: number | null
  historicalRevenueCompletionRatio: number | null
  historicalGrossProfitCompletionRatio: number | null
  historicalYearsUsed: number[]
}

export interface BrandAnnualTarget {
  revenue: number
  monthsWithTarget: number
  monthsInYear: number
  complete: boolean
  projectedAttainment: number | null
  ytdAttainment: number | null
}

export interface BrandYearOverYear {
  available: boolean
  currentYear: number
  closed?: boolean
  description?: string
  // CAL-001: years of the windows without a calendar (counted Monday to Friday).
  calendarMissingYears?: number[]
  holidaysExcluded?: boolean
  costHidden: boolean
  monthly?: BrandYearSlots
  ytd?: BrandYearSlots
  annual?: {
    projection: BrandAnnualProjection | null
    previousYear: BrandYearWindow | null
    twoYearsBack: BrandYearWindow | null
    target: BrandAnnualTarget | null
    projectionVariations: {
      vsPreviousYear: BrandYearVariationSet | null
      vsTwoYearsBack: BrandYearVariationSet | null
    }
  }
}

// MB-001C: year over year of a portfolio (Mis marcas / Todas), for the directory.
export interface BrandPortfolioYearResponse {
  ok: true
  view: MyDayView
  brandSource: 'assigned' | 'all-brands' | 'none'
  // Number of brands of "Mis marcas"; null for Todas (no brand filter).
  brandCount: number | null
  period: string | null
  periods: string[]
  dataCutoff: string | null
  costHidden: boolean
  reason?: string
  yearOverYear: BrandYearOverYear | null
}

// EX-001: monthly trend of a portfolio (Mis marcas / Todas); customers, products and
// documents are null (they cannot be added across brands).
export interface BrandPortfolioSeriesResponse {
  ok: true
  view: MyDayView
  brandSource: 'assigned' | 'all-brands' | 'none'
  brandCount: number | null
  period: string | null
  dataCutoff: string | null
  costHidden: boolean
  reason?: string
  series: BrandSeriesMonth[] | null
}

export interface BrandSeriesMonth {
  periodId: string
  hasSales: boolean
  partial: boolean
  revenue: number | null
  grossProfit: number | null
  grossMargin: number | null
  customers: number | null
  products: number | null
  documents: number | null
  quantity: number | null
  target: {
    revenue: number | null
    grossProfit: number | null
    grossMargin: number | null
  } | null
  attainment: number | null
}

export interface BrandDocumentRow {
  documentNumber: string | null
  saleDate: string
  customerId: string | null
  customerName: string | null
  salesRep: string | null
  location: string | null
  lines: number
  quantity: number
  revenue: number
  grossProfit: number | null
}

export interface BrandDocuments {
  total: number
  lines: number
  revenue: number
  grossProfit: number | null
  hasMore: boolean
  rows: BrandDocumentRow[]
}

export type BrandSalesSection = 'comparison' | 'yoy' | 'series' | 'documents'

export interface BrandSalesResponse extends BrandBase {
  sections: BrandSalesSection[]
  limit: number
  offset: number
  monthOverMonth?: BrandMonthOverMonth
  yearOverYear?: BrandYearOverYear
  series?: BrandSeriesMonth[]
  documents?: BrandDocuments
}

export interface BrandExportColumn {
  key: string
  label: string
}

export interface BrandExportResponse extends BrandBase {
  dateFrom?: string
  dateTo?: string
  maxRows?: number
  truncated?: boolean
  total?: number
  columns: BrandExportColumn[]
  rows: Array<Record<string, string | number | null>>
}

/**
 * CU-001B-HOTFIX1: "Descargar Excel" of the tabs Clientes and Productos: every row of the filter, with the columns of
 * the screen plus the key, the brand, the period and the cutoff date (the server decides them; the cost columns are not
 * even sent without cost access).
 */
export interface BrandListExportResponse extends BrandExportResponse {
  filter: string
  reason?: string
}

// -- Customers --------------------------------------------------------------------

// MB-004: "impulsan" = the customers that drive the sales (profile and action).
export type BrandCustomerFilter = 'activos' | 'por-recuperar' | 'suben' | 'bajan' | 'impulsan'

export interface BrandCustomerRow {
  customerId: string | null
  customerName: string | null
  revenue?: number
  previousRevenue?: number
  variation?: number
  variationPercentage?: number | null
  grossProfit?: number | null
  previousGrossProfit?: number | null
  documents?: number
  lastSaleDate: string | null
  // Customers to recover.
  baseRevenue?: number
  baseGrossProfit?: number | null
  activeMonths?: number | null
  avgMonthlyRevenue?: number | null
  // MB-004 "impulsan": the growth, the facts of the profile and the action.
  growth?: number
  projectDocuments?: number
  projects?: string[]
  lastPreviousSale?: string | null
  firstSale?: string | null
  profile?: DriverProfile
  profileLabel?: string
  saleType?: DriverSaleType
  saleTypeLabel?: string
  action?: DriverAction
  actionLabel?: string
  reason?: string
  products?: DriverCustomerProduct[]
}

/** The months of "por recuperar": bought in the base months, did not buy in the inactive ones (periods YYYY-MM, not dates). */
export interface BrandLossWindow {
  baseFrom: string
  baseTo: string
  inactiveFrom: string
  inactiveTo: string
}

export interface BrandCustomersResponse extends BrandBase {
  filter: BrandCustomerFilter
  limit: number
  offset: number
  comparison?: BrandComparisonDates
  lossWindow?: BrandLossWindow | null
  // "impulsan" is null while an open month has not reached business day 10.
  counts: Partial<Record<BrandCustomerFilter, number | null>> | null
  hasMore: boolean
  rows: BrandCustomerRow[]
  // MB-004 "impulsan".
  declineEvaluation?: DeclineEvaluation
  rulesVersion?: string
  // CU-001: the 10 customers with the most revenue of the period and how much of the brand they are (with every
  // filter of the tab; no manufacturer, generic account or sale without a customer code).
  top10?: BrandTopCustomer[]
  concentration?: BrandCustomerConcentration | null
}

export interface BrandTopCustomer {
  customerId: string
  customerName: string | null
  revenue: number
  previousRevenue: number
  variationPercentage: number | null
  sharePercent: number | null
  lastSaleDate: string | null
}

export interface BrandCustomerConcentration {
  top10Revenue: number
  totalRevenue: number
  sharePercent: number | null
}

// -- Products ---------------------------------------------------------------------

export type BrandProductFilter = 'vendidos' | 'por-recuperar' | 'agotados'

export interface BrandProductRow {
  itemKey: string
  itemCode: string | null
  model: string | null
  quantity?: number
  previousQuantity?: number
  revenue?: number
  previousRevenue?: number
  variation?: number
  variationPercentage?: number | null
  grossProfit?: number | null
  previousGrossProfit?: number | null
  baseRevenue?: number
  baseQuantity?: number
  baseGrossProfit?: number | null
  // Missing inventory data stays null.
  onHand?: number | null
  pendingReceiptUnits?: number | null
  catalogStatus?: string | null
  lastSaleDate?: string | null
  // Out of stock (MD-002 rules).
  avgMonthlyUnits?: number
  arrivalStatus?: string
}

export interface BrandProductsResponse extends BrandBase {
  sources?: { inventory?: { status?: 'up-to-date' | 'stale' | 'no-data' } }
  filter: BrandProductFilter
  limit: number
  offset: number
  comparison?: BrandComparisonDates
  // MB-002-HOTFIX2: the variation of the "vendidos" rows is null ("—") before business day 10 of an open month.
  declineEvaluation?: DeclineEvaluation
  // CU-001B-HOTFIX1: the months of "por recuperar" (periods YYYY-MM), as in the customers response.
  lossWindow?: BrandLossWindow | null
  total: number
  hasMore: boolean
  rows: BrandProductRow[]
}
