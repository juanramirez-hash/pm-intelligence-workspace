// PRJ-001B: the shapes of GET /api/projects and GET /api/projects/export, as the server of PRJ-001A sends them
// (server/routes/projectAnalysis.js, services/projectsService.js). Nothing here is calculated in the browser: the
// % facturado, the weighted amount, the concentration, the moved dates and the scope by brand come ready.

export type ProjectsView = 'mine' | 'all'

export type ProjectsSort = 'weighted' | 'amount' | 'billing-date' | 'billed' | 'moved' | 'name'

export type ProjectsDirection = 'asc' | 'desc'

/** The filters of the screen (the URL carries them). Empty = no filter. */
export interface ProjectsFilters {
  brand: string
  pm: string
  bd: string
  executive: string
  branch: string
  stage: string
  q: string
}

export interface ProjectsRequest extends ProjectsFilters {
  view: ProjectsView
  // YYYY-MM, 'all' ("Todos los meses") or empty (the server uses the month of the data cutoff).
  month: string
  sort: ProjectsSort
  dir: ProjectsDirection
  limit?: number
  offset?: number
}

export interface ProjectBrandRef {
  key: string
  label: string | null
}

export interface ProjectHistory {
  snapshots: number
  firstBillingDate: string | null
  movedDays: number | null
  movedDate: boolean
  dateChanges: number
  amountChanges: number
}

export interface ProjectRow {
  projectId: string
  internalId: string
  name: string | null
  customerName: string | null
  primaryBrand: ProjectBrandRef | null
  billedBrands: ProjectBrandRef[]
  // 'primary' counts in the amounts to close and the weighted; 'billed' only enters through a billed brand.
  entry: 'primary' | 'billed'
  contributes: boolean
  statusCode: string
  statusLabel: string | null
  stage: string
  pm: string | null
  bd: string | null
  executive: string | null
  branch: string | null
  estimatedBillingDate: string | null
  estimatedCloseDate: string | null
  currency: string | null
  amountToClose: number | null
  exchangeRate: number | null
  amountToCloseMxn: number | null
  invoicedAmount: number | null
  // null ("—") when the report does not bring a figure.
  billedPercentage: number | null
  lowBilled: boolean
  closingProbability: number | null
  stageProbability: number | null
  contribution: string | null
  netMxn: number
  weightedMxn: number
  entersClose: boolean
  billedMonthMxn: number | null
  overdue: boolean
  history: ProjectHistory
  concentrationShare: number | null
  concentrationAlert: boolean
}

export interface ProjectsAmountGroup {
  count: number
  usd: number
  mxn: number
  withoutRate: number
  otherCurrency: number
}

export interface ProjectsIndicators {
  toClose: {
    all: ProjectsAmountGroup
    mature: ProjectsAmountGroup & { netMxn: number, weightedMxn: number }
  }
  overdue: { count: number, usd: number }
  lowBilled: { threshold: number, count: number, usd: number, withoutData: number }
  movedDates: { minimumDays: number, count: number, hasHistory: boolean }
  // null when the month is "Todos los meses".
  billedMonth: { mxn: number, projects: number } | null
}

export interface ProjectsConcentrationItem {
  projectId: string
  name: string | null
  brandKey: string | null
  brandLabel: string | null
  statusCode: string
  weightedMxn: number
  share: number | null
  alert: boolean
}

export interface ProjectsConcentration {
  threshold: number
  totalWeightedMxn: number
  projects: number
  top: ProjectsConcentrationItem[]
  topShare: number | null
  alert: boolean
}

export interface ProjectsPipelineMonth {
  // null = the projects without a billing date.
  month: string | null
  stages: Record<string, { count: number, usd: number, mxn: number }>
  count: number
  usd: number
  mxn: number
  weightedMxn: number
}

export interface ProjectsOption {
  value: string
  label?: string | null
  count: number
}

export interface ProjectsOptions {
  months: ProjectsOption[]
  brands: ProjectsOption[]
  stages: ProjectsOption[]
  pm: ProjectsOption[]
  bd: ProjectsOption[]
  executive: ProjectsOption[]
  branch: ProjectsOption[]
}

export interface ProjectsResponse {
  ok: true
  view: ProjectsView
  brandScope: string
  dataCutoff: string | null
  rulesVersion: string
  rules: { lowBilledRatio: number, movedDateDays: number, concentrationShare: number, noValue: string }
  notes: Record<string, string>
  brand: string | null
  month: string
  window: { periodStatus: string, workingDays: { elapsed: number, total: number, remaining: number } } | null
  projectsImport: { importId: number, uploadedAt: string, date: string | null } | null
  history: { since: string | null, snapshots: number, projects: number, hasHistory: boolean }
  indicators: ProjectsIndicators
  concentration: ProjectsConcentration
  pipeline: ProjectsPipelineMonth[]
  options: ProjectsOptions
  sort: ProjectsSort
  dir: ProjectsDirection
  limit: number
  offset: number
  total: number
  hasMore: boolean
  rows: ProjectRow[]
}

export interface ProjectsExportResponse {
  ok: true
  month: string
  dataCutoff: string | null
  maxRows: number
  truncated: boolean
  total: number
  columns: Array<{ key: string, label: string }>
  rows: Array<Record<string, string | number | null>>
}

// -- PRJ-001C: year over year of the project invoicing ---------------------------------------------------

/** One window (month equivalent, year to date or a whole year) of the project invoices. */
export interface ProjectYearWindow {
  year: number
  periodId: string
  dateFrom: string
  dateTo: string
  workingDays: number
  revenue: number
  // The sales of ALL the documents of the scope in the same window (the denominator of the share).
  totalRevenue: number | null
  share: number | null
  grossProfit: number | null
  grossMargin: number | null
  projects: number
  clients: number
}

export interface ProjectYearVariationSet {
  revenue: { amount: number | null, percentage: number | null }
  grossProfit: { amount: number | null, percentage: number | null }
  grossMarginPoints: number | null
  projects: { amount: number | null, percentage: number | null }
  clients: { amount: number | null, percentage: number | null }
  sharePoints: number | null
}

export interface ProjectYearSlots {
  current: ProjectYearWindow | null
  previousYear: ProjectYearWindow | null
  twoYearsBack: ProjectYearWindow | null
  // True when the project invoices on record do not cover the window: its column is "—", never 0.
  incomplete: { previousYear: boolean, twoYearsBack: boolean }
  variations: {
    vsPreviousYear: ProjectYearVariationSet | null
    vsTwoYearsBack: ProjectYearVariationSet | null
  }
}

export interface ProjectYearDecline {
  minWorkingDays: number
  elapsed: number
  total: number
  evaluable: boolean
}

export interface ProjectYearOverYear {
  available: boolean
  currentYear: number
  closed?: boolean
  description?: string
  calendarMissingYears?: number[]
  holidaysExcluded?: boolean
  costHidden: boolean
  realizedOnly?: boolean
  declineEvaluation: ProjectYearDecline | null
  // The first and the last project invoice on record, and the windows (keys of the plan) it does not cover.
  coverage: { from: string | null, to: string | null, incomplete: string[] }
  monthly?: ProjectYearSlots
  ytd?: ProjectYearSlots
  annual?: ProjectYearSlots
}

export interface ProjectsYearResponse {
  ok: true
  view: ProjectsView
  brandScope: string
  dataCutoff: string | null
  brand?: string | null
  period?: string
  costHidden?: boolean
  reason?: string
  yearOverYear: ProjectYearOverYear | null
}
