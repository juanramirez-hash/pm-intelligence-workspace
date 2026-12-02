// C-001B: compares what the forecast of Compras computes with ALL the sales (what it computed before)
// against what it computes with the demand the server aggregates. Used by the parity test and by
// the production simulation (server/scripts/simulatePurchasingDemand.js).
//
// What is compared (it is what Compras shows and uses): for every item the demand (actual, expected,
// scenarios, remaining, daily), the coverage (statuses, months, working days), the inventory
// profile, the signals (type, category, priority, score, evidence), the catalog and replacement
// context, the priority, the recommended action, the confidence, the limitations and the
// explanation; and the purchasing + inventory report in full.
//
// The one documented equivalence: a product with NO sales in the demand window has no projection with
// the demand (expected null), while with all the sales it had one made of zeros (expected 0). Both
// mean "sin demanda": for them the comparison skips the fields that only differ in null versus 0
// (the demand profile, the working-day coverage, the inventory after the remaining demand, the
// evidence of the signals, the confidence, the limitations and the explanation) and compares the
// rest.
//
// Not compared on purpose (they change by decision): summary.forecastProducts (it counts every
// product that ever sold; the screen now says "productos con venta en la ventana") and
// summary.productsWithSales.
//
// Not compared on purpose (a known difference, found by this very comparison): the commercial status
// of the product in the catalog context of each item (catalog.commercialStatus). The sales rows
// carry the status of the product (the "Estatus" column) and the model builder lets it override the
// one of the product master; the demand carries no status, so the context now shows the master's.
// Nothing in Compras reads it (no screen, no signal: a test checks it), only isSuperseded and the
// direct substitute (both from the master) feed the signals.

import type {
  PurchasingForecastAnalyticsReport,
  PurchasingForecastItem,
} from '../analytics/purchasingForecast'

import type {
  PurchasingInventoryAnalyticsReport,
} from '../analytics/purchasingInventory'

export interface PurchasingReports {
  forecast: PurchasingForecastAnalyticsReport
  inventory: PurchasingInventoryAnalyticsReport
}

export interface ForecastDifference {
  productId: string | null
  field: string
  before: unknown
  after: unknown
}

export interface ForecastComparison {
  itemsCompared: number
  /** Items with no sales in the window (compared with the null versus 0 equivalence). */
  itemsWithoutSalesInWindow: number
  /** Items whose forecast says "excedente" with an open purchase order (the overbuy review). */
  overbuyReviews: number
  differences: ForecastDifference[]
}

const VOLATILE = new Set(['generatedAt', 'forecastGeneratedAt', 'purchasingGeneratedAt'])

function normalized(value: unknown): string {
  return JSON.stringify(value, (key, item) => (VOLATILE.has(key) ? undefined : item)) ?? 'undefined'
}

function pick<T extends object>(value: T, keys: readonly (keyof T)[]): Partial<T> {
  return Object.fromEntries(keys.map((key) => [key, value[key]])) as Partial<T>
}

function omit<T extends object>(value: T, keys: readonly string[]): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => !keys.includes(key)),
  ) as Partial<T>
}

/** The catalog context without the status that the sales used to override. */
function catalogShape(item: PurchasingForecastItem) {
  return omit(item.forecast.catalog, ['commercialStatus'])
}

function signalShape(item: PurchasingForecastItem) {
  return item.signals.map((signal) => pick(signal, ['type', 'priority', 'score']))
}

/** The projection of the demand does not exist (expected null) after; with all the sales it was zeros. */
function hasNoSalesInWindow(item: PurchasingForecastItem): boolean {
  return item.forecast.demand.expectedQuantity === null &&
    item.forecast.baselineConfidence === null
}

export function comparePurchasingForecast(
  before: PurchasingReports,
  after: PurchasingReports,
): ForecastComparison {
  const differences: ForecastDifference[] = []

  const compare = (productId: string | null, field: string, left: unknown, right: unknown) => {
    if (normalized(left) !== normalized(right)) {
      differences.push({ productId, field, before: left, after: right })
    }
  }

  // What does not depend on the sales at all.
  compare(null, 'purchasingInventory', before.inventory, after.inventory)
  compare(null, 'summary.matchedProducts', before.forecast.summary.matchedProducts, after.forecast.summary.matchedProducts)
  compare(null, 'summary.potentialOverbuyReviews', before.forecast.summary.potentialOverbuyReviews, after.forecast.summary.potentialOverbuyReviews)
  compare(null, 'summary.purchasingItems', before.forecast.summary.purchasingItems, after.forecast.summary.purchasingItems)
  compare(null, 'quality', before.forecast.quality, after.forecast.quality)

  const beforeItems = new Map(before.forecast.items.map((item) => [item.productId, item]))
  const afterItems = new Map(after.forecast.items.map((item) => [item.productId, item]))

  for (const productId of new Set([...beforeItems.keys(), ...afterItems.keys()])) {
    const left = beforeItems.get(productId)
    const right = afterItems.get(productId)

    if (!left || !right) {
      differences.push({
        productId,
        field: 'item',
        before: left ? 'present' : 'missing',
        after: right ? 'present' : 'missing',
      })
      continue
    }

    compare(productId, 'identity', pick(left, ['itemCode', 'productName', 'brandId']), pick(right, ['itemCode', 'productName', 'brandId']))
    compare(productId, 'purchasing', left.purchasing, right.purchasing)

    const a = left.forecast
    const b = right.forecast

    compare(productId, 'forecast.context', { ...pick(a, ['currentPeriodId', 'dataCutoff', 'snapshotDate', 'replacement', 'priority', 'score', 'recommendedAction']), catalog: catalogShape(left) }, { ...pick(b, ['currentPeriodId', 'dataCutoff', 'snapshotDate', 'replacement', 'priority', 'score', 'recommendedAction']), catalog: catalogShape(right) })
    compare(productId, 'coverage.status', pick(a.coverage, ['availableStatus', 'supplyStatus', 'availableMonths', 'supplyMonths']), pick(b.coverage, ['availableStatus', 'supplyStatus', 'availableMonths', 'supplyMonths']))
    compare(productId, 'signals.shape', signalShape(left), signalShape(right))

    if (hasNoSalesInWindow(right)) {
      const noDemandBefore = (a.demand.expectedQuantity ?? 0) === 0 && a.demand.actualQuantity === 0

      compare(productId, 'demand.noSalesInWindow', true, noDemandBefore)
      compare(productId, 'inventory', omit(a.inventory, ['availableAfterRemainingDemand', 'supplyAfterRemainingDemand']), omit(b.inventory, ['availableAfterRemainingDemand', 'supplyAfterRemainingDemand']))
      continue
    }

    compare(productId, 'demand', a.demand, b.demand)
    compare(productId, 'coverage', a.coverage, b.coverage)
    compare(productId, 'inventory', a.inventory, b.inventory)
    compare(productId, 'signals', left.signals, right.signals)
    compare(productId, 'forecast.confidence', pick(a, ['baselineConfidence', 'status', 'limitations', 'explainability']), pick(b, ['baselineConfidence', 'status', 'limitations', 'explainability']))
  }

  return {
    itemsCompared: new Set([...beforeItems.keys(), ...afterItems.keys()]).size,
    itemsWithoutSalesInWindow: after.forecast.items.filter(hasNoSalesInWindow).length,
    overbuyReviews: after.forecast.items.filter((item) =>
      item.signals.some((signal) => signal.type === 'potential-overbuy-review')).length,
    differences,
  }
}
