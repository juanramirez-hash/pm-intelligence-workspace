import type {
  BusinessDataModel,
} from '../models'

// MB-002B: only the inventory intelligence is left here (Compras reads it
// through BusinessRepository.purchasingForecast). The report needs the
// baseline projection of the PRODUCT series, so the foundation, the product
// series and the baseline engine stay; the portfolio, brand and customer
// series and the project-aware forecast were removed with the old Pronóstico
// (the month close now lives on the server: forecastService.js).

import {
  buildForecastDataFoundation,
  buildForecastSeries,
  ForecastBaselineEngine,
  ForecastInventoryIntelligenceEngine,
} from '../forecast'

import type {
  ForecastBaselineProjection,
  ForecastCoverageStatus,
  ForecastInventoryIntelligenceReport,
  ForecastProductInventoryInsight,
  ForecastSeries,
} from '../forecast'

function cloneProjection(
  projection: ForecastBaselineProjection,
): ForecastBaselineProjection {
  return {
    ...projection,
    metrics: [...projection.metrics],
    actual: { ...projection.actual },
    timing: { ...projection.timing },
    historical: {
      ...projection.historical,
      periodIds: [...projection.historical.periodIds],
      lookbackPeriodIds: [...projection.historical.lookbackPeriodIds],
      average: projection.historical.average
        ? { ...projection.historical.average }
        : null,
      seasonalReference: projection.historical.seasonalReference
        ? { ...projection.historical.seasonalReference }
        : null,
    },
    methods: projection.methods.map((method) => ({
      ...method,
      values: method.values
        ? { ...method.values }
        : null,
    })),
    expected: { ...projection.expected },
    scenarios: projection.scenarios.map((scenario) => ({
      ...scenario,
      values: { ...scenario.values },
    })),
    target: { ...projection.target },
    confidence: {
      ...projection.confidence,
      signals: [...projection.confidence.signals],
      limitations: [...projection.confidence.limitations],
    },
    explainability: [...projection.explainability],
  }
}

function cloneInventoryInsight(
  insight: ForecastProductInventoryInsight,
): ForecastProductInventoryInsight {
  return {
    ...insight,
    demand: { ...insight.demand },
    inventory: { ...insight.inventory },
    coverage: { ...insight.coverage },
    catalog: { ...insight.catalog },
    replacement: insight.replacement
      ? { ...insight.replacement }
      : null,
    signals: insight.signals.map((signal) => ({
      ...signal,
      evidence: { ...signal.evidence },
    })),
    explainability: [...insight.explainability],
    limitations: [...insight.limitations],
  }
}

function cloneInventoryIntelligenceReport(
  report: ForecastInventoryIntelligenceReport,
): ForecastInventoryIntelligenceReport {
  return {
    ...report,
    thresholds: { ...report.thresholds },
    summary: { ...report.summary },
    quality: {
      ...report.quality,
      notes: [...report.quality.notes],
    },
    items: report.items.map(cloneInventoryInsight),
  }
}

function normalizeLimit(
  limit: number,
): number {
  if (!Number.isFinite(limit) || limit <= 0) {
    return 0
  }

  return Math.floor(limit)
}

export class ForecastDataQueries {
  private readonly productSeries: ForecastSeries[]

  private readonly baselineEngine: ForecastBaselineEngine

  private readonly inventoryIntelligenceEngine:
    ForecastInventoryIntelligenceEngine

  private inventoryIntelligenceCache:
    ForecastInventoryIntelligenceReport | null

  private readonly projectionCache:
    Map<string, ForecastBaselineProjection>

  constructor(
    model: BusinessDataModel,
  ) {
    const foundation = buildForecastDataFoundation(model)

    this.productSeries = buildForecastSeries(model, 'product')
    this.baselineEngine = new ForecastBaselineEngine(
      model,
      foundation,
    )
    this.inventoryIntelligenceEngine =
      new ForecastInventoryIntelligenceEngine(model)
    this.inventoryIntelligenceCache = null
    this.projectionCache = new Map()
  }

  private projectSeries(
    series: ForecastSeries,
  ): ForecastBaselineProjection | undefined {
    const cached = this.projectionCache.get(series.id)

    if (cached) {
      return cloneProjection(cached)
    }

    const projection = this.baselineEngine.project(series)

    if (!projection) {
      return undefined
    }

    this.projectionCache.set(series.id, projection)

    return cloneProjection(projection)
  }

  private getProductBaselineProjections(): ForecastBaselineProjection[] {
    return this.productSeries
      .map((series) => this.projectSeries(series))
      .filter(
        (projection): projection is ForecastBaselineProjection =>
          projection !== undefined,
      )
  }

  getInventoryIntelligenceReport():
    ForecastInventoryIntelligenceReport {
    if (!this.inventoryIntelligenceCache) {
      this.inventoryIntelligenceCache =
        this.inventoryIntelligenceEngine.build(
          this.getProductBaselineProjections(),
        )
    }

    return cloneInventoryIntelligenceReport(
      this.inventoryIntelligenceCache,
    )
  }

  getProductInventoryInsights():
    ForecastProductInventoryInsight[] {
    return this.getInventoryIntelligenceReport().items
  }

  findProductInventoryInsight(
    productId: string,
  ): ForecastProductInventoryInsight | undefined {
    const normalizedProductId = productId
      .trim()
      .toLocaleUpperCase('es-MX')
      .replace(/\s+/g, ' ')

    const insight = this.inventoryIntelligenceCache
      ? this.inventoryIntelligenceCache.items.find(
          (candidate) => candidate.productId === normalizedProductId,
        )
      : this.getInventoryIntelligenceReport().items.find(
          (candidate) => candidate.productId === normalizedProductId,
        )

    return insight
      ? cloneInventoryInsight(insight)
      : undefined
  }

  getTopInventoryIntelligence(
    limit = 10,
  ): ForecastProductInventoryInsight[] {
    return this.getInventoryIntelligenceReport()
      .items
      .filter((item) => item.priority !== 'none')
      .slice(0, normalizeLimit(limit))
  }

  findInventoryInsightsByCoverage(
    status: ForecastCoverageStatus,
  ): ForecastProductInventoryInsight[] {
    return this.getInventoryIntelligenceReport()
      .items
      .filter(
        (item) =>
          item.coverage.availableStatus === status ||
          item.coverage.supplyStatus === status,
      )
  }
}
