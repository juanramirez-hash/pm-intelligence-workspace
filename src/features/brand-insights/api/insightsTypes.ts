// MB-003: response of GET /api/brands/:brand/intelligence and the body of
// "Crear acción" (POST /api/actions). Every value the server sends as null stays
// null here and is shown as "—", never as 0. Gross profit and margin are hidden
// (costHidden) without cost access.

import type {
  SalesBreakdown,
} from '../../my-day/format/salesBreakdownText'

import type {
  MyDayPeriodStatus,
  MyDayWorkingDays,
} from '../../my-day/api/myDayTypes'

import type {
  BrandTabId,
} from '../../brands/api/brandsTypes'

import type {
  DeclineEvaluation,
} from '../../../shared/calendar/calendarText'

export type HealthBand = 'green' | 'amber' | 'red'
export type HealthState = 'stable' | 'attention' | 'risk'
export type Outlook = 'alta' | 'posible' | 'improbable'

export interface HealthWindow {
  from: string
  to: string
}

export interface HealthComponent {
  key: 'revenue' | 'customers' | 'products' | 'margin'
  label: string
  basis: string
  current: number | null
  comparison: number | null
  // Relative variation (0.05 = +5 %); null without a comparison.
  variation: number | null
  band: HealthBand | null
  // Margin only: difference in percentage points.
  points?: number | null
  costHidden?: boolean
  windows?: { current: HealthWindow, comparison: HealthWindow }
}

export interface BrandHealth {
  last: string
  components: HealthComponent[]
  state: HealthState | null
  stateLabel: string | null
  evaluated: number
}

export interface MonthStatus {
  state: 'open' | 'closed' | 'after-cutoff'
  text: string
  revenue?: number | null
  // MB-002-HOTFIX2: day a day + projects = revenue (the line exists only with project invoices).
  salesBreakdown?: SalesBreakdown | null
  target?: number | null
  attainment?: number | null
  close?: number | null
  closeAttainment?: number | null
  gap?: number | null
  neededDaily?: number | null
  neededDailyStatus?: 'needed' | 'reached' | 'closed' | 'no-target' | 'no-days' | null
  outlook?: Outlook | null
  outlookLabel?: string | null
}

export interface SummaryLine {
  text: string
  signal?: string
  action?: string
  amount?: number
}

export interface IntelligenceSummary {
  happens: SummaryLine | null
  matters: SummaryLine | null
  today: SummaryLine | null
}

/** A row listed under a signal (customer, product, project or item). */
export interface SignalRow {
  customerId?: string | null
  customerName?: string | null
  itemKey?: string
  itemCode?: string
  model?: string | null
  projectId?: string
  name?: string | null
  // The amount of the row, by signal: base revenue, decline, monthly revenue or amount.
  baseRevenue?: number
  decline?: number
  monthlyRevenue?: number
  amount?: number
  closingProbability?: number | null
  // The server says the name (a product is "KEY · MODEL") and the amount of each row.
  label?: string
  value?: number | null
}

export interface InsightSignal {
  code: string
  type: 'risk' | 'opportunity'
  title: string
  data: string
  amount: number
  count?: number | null
  link: { tab: BrandTabId, filter: string | null }
  horizon: 'immediate' | 'short' | 'medium'
  rows: SignalRow[]
  // "y N más menores a $1,000"
  moreNote: string | null
}

export type ActionProbability =
  | { kind: 'historical', rate: number, observations: number }
  | { kind: 'outlook', state: Outlook }

/** The body "Crear acción" sends to POST /api/actions. */
export interface CreateActionBody {
  brandId: string
  periodId: string
  title: string
  description: string
  horizon: 'immediate' | 'short' | 'medium'
  origin: 'rule'
  originRuleCode: string
  // CU-001B: Clientes also sends actions (the customer is the origin entity, the action goes to the PM of the brand).
  // PR-001B: so does the product ficha (the product is the origin entity; the stock signals are measured in units).
  originEntityType: 'brand' | 'customer' | 'product'
  originEntityId: string
  metricKind: 'revenue' | 'units'
  evidence: Record<string, unknown>
}

export interface PlanAction {
  rank: number
  code: string
  title: string
  // ONE short line: the main sentence.
  detail: string
  // The main rows (customers: key and name; products: key and model) and their amount.
  featured: Array<{ name: string, amount: number | null }>
  featuredLabel: string
  featuredNote: string | null
  amount: number
  expectedAmount: number | null
  probability: ActionProbability | null
  link: { tab: BrandTabId, filter: string | null }
  horizon: 'immediate' | 'short' | 'medium'
  create: CreateActionBody
  // An open action already exists for this rule and brand.
  existingAction: { id: string, status: string } | null
}

// -- MB-004: customers that drive the sales -----------------------------------------

export type DriverProfile = 'new' | 'recovered' | 'recurrent' | 'occasional'
export type DriverSaleType = 'project' | 'single' | 'multiple'
export type DriverAction = 'follow_up' | 'care' | 'one_off'
export type DriverReading = 'single_customer' | 'trend' | 'few_customers'

/** A product that grew for one customer (its top 3). */
export interface DriverCustomerProduct {
  itemKey: string
  itemCode: string | null
  model: string | null
  revenue: number
  previousRevenue: number
  growth: number
}

/** A customer that grew, with the facts of its profile and its action. */
export interface DriverCustomer {
  customerId: string
  customerName: string | null
  growth: number
  revenue: number
  previousRevenue: number
  documents: number
  projects: string[]
  activeMonths: number
  lastPreviousSale: string | null
  firstSale: string | null
  profile: DriverProfile
  profileLabel: string
  saleType: DriverSaleType
  saleTypeLabel: string
  action: DriverAction
  actionLabel: string
  reason: string
  products: DriverCustomerProduct[]
}

export interface DriverProduct {
  itemKey: string
  itemCode: string | null
  model: string | null
  revenue: number
  previousRevenue: number
  growth: number
  // null without sales in the comparable period (never 0 % or infinite).
  growthPercentage: number | null
  customersUp: number
  profiles: Record<DriverProfile | 'unknown', number>
  projectCustomers: number
  topCustomerShare: number | null
  reading: DriverReading | null
  readingLabel: string | null
  topCustomers: Array<{
    customerId: string
    customerName: string | null
    growth: number
    share: number | null
    profile: DriverProfile | null
    action: DriverAction | null
  }>
}

/** The block "Clientes que impulsan la venta"; null parts while it cannot be judged. */
export interface DriversBlockData {
  version: string
  evaluable: boolean
  customers: {
    count: number
    amount: number
    belowMinimum: number
    byAction: Record<DriverAction, { count: number, amount: number }>
    rows: DriverCustomer[]
  } | null
  products: {
    count: number
    rows: DriverProduct[]
  } | null
}

export interface BrandIntelligenceResponse {
  ok: true
  brandKey: string
  brandLabel: string
  period: string | null
  periods: string[]
  dataCutoff: string | null
  costHidden: boolean
  canCreateActions: boolean
  reason?: string
  version?: string
  periodStatus?: MyDayPeriodStatus
  workingDays?: MyDayWorkingDays
  calendarMissingYears?: number[]
  // EX-001-HOTFIX2: the "Caída de venta" signal of an open month waits for business day 10.
  declineEvaluation?: DeclineEvaluation
  last?: string
  month?: MonthStatus
  health?: BrandHealth | null
  summary?: IntelligenceSummary
  signals?: InsightSignal[]
  plan?: PlanAction[]
  recovery?: {
    customers: { rate: number, observations: number } | null
    products: { rate: number, observations: number } | null
    observed: {
      customers: { observations: number }
      products: { observations: number }
    }
  }
  manufacturersExcluded?: number
  genericExcluded?: number
  outOfStockReason?: string | null
  // MB-004: null for a month after the data cutoff.
  drivers?: DriversBlockData | null
}

export type CreateActionResult =
  | { kind: 'created', actionId: string }
  | { kind: 'exists', actionId: string }
