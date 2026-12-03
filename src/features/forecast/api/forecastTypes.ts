// MB-002: responses of GET /api/forecast and GET /api/brands/:brand/forecast.
// Every value the server sends as null stays null here and is shown as "—",
// never as 0. Gross profit is null when costHidden is true.

import type {
  MyDayPeriodStatus,
  MyDayView,
  MyDayWorkingDays,
} from '../../my-day/api/myDayTypes'

export type { MyDayView as ForecastView }

export type ForecastPeriodStatus = MyDayPeriodStatus

export type ForecastConfidenceLevel = 'high' | 'medium' | 'low'

export interface ForecastScenarioValue {
  revenue: number | null
  attainment: number | null
}

export interface ForecastScenarios {
  conservative: ForecastScenarioValue
  expected: ForecastScenarioValue
  accelerated: ForecastScenarioValue
}

export interface ForecastGrossProfit {
  actual: number
  projected: number | null
}

/** The close of a brand or of the portfolio: its composition and scenarios. */
export interface ForecastClose {
  // Real sales of the month: revenue = transactional + project.
  revenue: number
  transactional: number
  project: number
  // Transactional sales per business day elapsed; null without a pace.
  dailyPace: number | null
  // dailyPace × remaining business days.
  paceRemaining: number
  // Projects 05–06 still to bill: net amount and weighted by stage.
  pipelineRaw: number
  pipelineWeighted: number
  // null when there is no pace to project.
  close: number | null
  attainment: number | null
  // Quota − close, never negative.
  gap: number | null
  // Daily sales needed to reach 100 % of the quota: (quota − real sales) ÷ business days remaining
  // (the weighted projects are not subtracted). null without a quota or in a closed month.
  neededDaily: number | null
  neededDailyStatus?: 'needed' | 'reached' | 'closed' | 'no-target' | 'no-days'
  spread: number
  scenarios: ForecastScenarios
  target: number | null
  confidence: {
    score: number
    level: ForecastConfidenceLevel
  }
  grossProfit: ForecastGrossProfit | null
  costHidden: boolean
  // Out of stock with demand (Mi día definition); null without inventory.
  outOfStockWithDemand: number | null
}

export interface ForecastBrand extends ForecastClose {
  brandKey: string
  brandLabel: string
  hasActivity: boolean
}

export interface ForecastPortfolio extends ForecastClose {
  brands: number
}

export type ForecastContribution =
  | 'included'
  | 'opportunity'
  | 'no-projects-import'
  | 'no-remaining-days'
  | 'invalid-amount'
  | 'missing-rate'
  | 'missing-currency'
  | 'no-probability'

export interface ForecastProject {
  projectId: string
  name: string | null
  brandKey: string | null
  brandLabel: string | null
  statusCode: string
  statusLabel: string | null
  stage: string
  customerName: string | null
  estimatedBillingDate: string | null
  currency: string | null
  amountToClose: number | null
  exchangeRate: number | null
  // Informative: the close uses the probability of the stage.
  closingProbability: number | null
  entersClose: boolean
  contribution: ForecastContribution
  amountMxn: number | null
  stageProbability: number | null
  billedAfterImportMxn: number | null
  netMxn: number | null
  weightedMxn: number | null
}

export interface ForecastProjects {
  included: ForecastProject[]
  opportunity: ForecastProject[]
  totals: {
    included: number
    rawMxn: number
    weightedMxn: number
    opportunityProjects: number
    opportunityMxn: number
  }
}

export interface ForecastQualityItem {
  code: string
  count: number | null
  message: string
}

export interface ForecastQuality {
  affectsClose: boolean
  items: ForecastQualityItem[]
  link: {
    label: string
    path: string
  }
}

export interface ForecastRulesInfo {
  version: string
  stageProbabilities: Record<string, number>
  projectsStaleAfterDays: number
}

interface ForecastShared {
  ok: true
  period: string | null
  periods: string[]
  dataCutoff: string | null
  reason?: string
  periodStatus?: ForecastPeriodStatus
  workingDays?: MyDayWorkingDays
  calendarMissingYears?: number[]
  methodology?: string
  projects?: ForecastProjects
  outOfStock?: { reason?: string }
  quality?: ForecastQuality
  rules?: ForecastRulesInfo
  costHidden?: boolean
}

/** GET /api/forecast */
export interface ForecastResponse extends ForecastShared {
  view: MyDayView
  brandSource: string
  portfolio: ForecastPortfolio | null
  brands: ForecastBrand[]
}

/** GET /api/brands/:brand/forecast */
export interface BrandForecastResponse extends ForecastShared {
  brandKey: string
  brandLabel: string
  forecast: ForecastBrand | null
}
