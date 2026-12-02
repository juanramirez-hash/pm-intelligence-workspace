// C-001B: simulation that compares, over the REAL data, the forecast of Compras computed with the
// demand the server aggregates (GET /api/purchasing/item-demand) against the one computed with ALL
// the sales (what Compras computed before C-001B). It reports every difference.
//
// It runs the same code the browser runs: apiDataRepository loads each dataset through fetch and
// builds the normalized rows, buildBusinessIntelligence builds the repository exactly as
// buildWorkspaceContext does, and comparePurchasingForecast compares what Compras shows and uses.
// The only thing that changes is the fetch: in production it is wired to the read services of the
// server (server/scripts/simulatePurchasingDemand.entry.ts), so nothing goes through HTTP nor needs a
// session. It writes nothing.

import {
  buildBusinessIntelligence,
} from '../../../core/business/buildBusinessIntelligence'

import {
  comparePurchasingForecast,
  type ForecastDifference,
} from '../../../core/business/purchasingDemand/comparePurchasingForecast'

import {
  purchasingDemandToSalesRows,
} from '../../../core/business/purchasingDemand/purchasingDemand'

import {
  apiDataRepository,
} from '../../data-center/repositories/apiDataRepository'

import {
  loadPurchasingDemand,
} from '../api/purchasingDemandApi'

export interface SimulationReport {
  salesRows: number
  demandRows: number
  demandMegabytes: number
  currentPeriodId: string | null
  dataCutoff: string | null
  periodsWithSales: number
  windowPeriodIds: string[]
  itemsCompared: number
  itemsWithoutSalesInWindow: number
  overbuyReviewsBefore: number
  overbuyReviewsAfter: number
  matchedProducts: number
  differenceCount: number
  differencesByField: Record<string, number>
  differences: ForecastDifference[]
  seconds: { loading: number, before: number, after: number }
}

/** A fetch that answers the paths of the routes with the given handlers (no network, no session). */
export function createDirectFetch(
  routes: Record<string, () => Promise<unknown>>,
): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const path = String(input).split('?')[0]!
    const handler = routes[path]

    if (!handler) {
      return new Response(JSON.stringify({ ok: false, error: `Unexpected request: ${path}` }), { status: 404 })
    }

    return new Response(JSON.stringify(await handler()), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }) as typeof fetch
}

export async function simulatePurchasingDemand(
  options: { maxDifferences?: number } = {},
): Promise<SimulationReport> {
  const startedAt = Date.now()

  const [sales, targets, products, inventory, purchases, requests, demand] = await Promise.all([
    apiDataRepository.loadSalesDataset(),
    apiDataRepository.loadTargetDataset(),
    apiDataRepository.loadProductMasterDataset(),
    apiDataRepository.loadInventoryDataset(),
    apiDataRepository.loadPurchaseOrderDataset(),
    apiDataRepository.loadPurchaseRequestDataset(),
    loadPurchasingDemand(),
  ])

  const loaded = Date.now()

  // What buildWorkspaceContext passes to the repository of Compras.
  const shared = {
    brandTargets: targets?.normalizedRows ?? [],
    productMaster: products?.normalizedRows ?? [],
    inventory: inventory?.normalizedRows ?? [],
    purchaseOrders: purchases?.normalizedRows ?? [],
    purchaseRequests: requests?.normalizedRows ?? [],
  }

  const salesRows = sales?.normalizedRows ?? []

  const before = buildBusinessIntelligence(salesRows, {
    ...shared,
    salesCostHidden: sales?.costHidden === true,
  }).repository

  const beforeAt = Date.now()

  const after = buildBusinessIntelligence(purchasingDemandToSalesRows(demand), {
    ...shared,
    salesCostHidden: true,
    knownPeriodIds: demand.periodIds,
  }).repository

  const afterAt = Date.now()

  const comparison = comparePurchasingForecast(
    {
      forecast: before.purchasingForecast.getReport(),
      inventory: before.purchasingInventory.getReport(),
    },
    {
      forecast: after.purchasingForecast.getReport(),
      inventory: after.purchasingInventory.getReport(),
    },
  )

  const differencesByField: Record<string, number> = {}

  for (const difference of comparison.differences) {
    differencesByField[difference.field] = (differencesByField[difference.field] ?? 0) + 1
  }

  return {
    salesRows: salesRows.length,
    demandRows: demand.rows.length,
    demandMegabytes: Number((JSON.stringify(demand).length / 1048576).toFixed(2)),
    currentPeriodId: demand.currentPeriodId,
    dataCutoff: demand.dataCutoff,
    periodsWithSales: demand.periodIds.length,
    windowPeriodIds: demand.windowPeriodIds,
    itemsCompared: comparison.itemsCompared,
    itemsWithoutSalesInWindow: comparison.itemsWithoutSalesInWindow,
    overbuyReviewsBefore: before.purchasingForecast.getReport().summary.potentialOverbuyReviews,
    overbuyReviewsAfter: after.purchasingForecast.getReport().summary.potentialOverbuyReviews,
    matchedProducts: after.purchasingForecast.getReport().summary.matchedProducts,
    differenceCount: comparison.differences.length,
    differencesByField,
    differences: comparison.differences.slice(0, options.maxDifferences ?? 50),
    seconds: {
      loading: (loaded - startedAt) / 1000,
      before: (beforeAt - loaded) / 1000,
      after: (afterAt - beforeAt) / 1000,
    },
  }
}

const shortValue = (value: unknown) => {
  const text = JSON.stringify(value) ?? 'undefined'

  return text.length > 160 ? `${text.slice(0, 157)}...` : text
}

export function formatSimulationReport(report: SimulationReport, scope: string): string {
  const lines = [
    `Simulación C-001B · demanda del servidor contra todas las ventas · ${scope}`,
    '',
    `Ventas (cálculo de antes): ${report.salesRows.toLocaleString('es-MX')} filas`,
    `Demanda del servidor: ${report.demandRows.toLocaleString('es-MX')} filas · ${report.demandMegabytes} MB de JSON`,
    `Periodo en curso: ${report.currentPeriodId ?? '—'} · corte ${report.dataCutoff ?? '—'} · ${report.periodsWithSales} periodos con venta`,
    `Ventana: ${report.windowPeriodIds.join(', ') || '—'}`,
    '',
    `Artículos comparados: ${report.itemsCompared.toLocaleString('es-MX')} (${report.itemsWithoutSalesInWindow.toLocaleString('es-MX')} sin venta en la ventana: demanda nula contra cero, equivalentes)`,
    `Productos conciliados: ${report.matchedProducts.toLocaleString('es-MX')}`,
    `Revisar posible sobrecompra: antes ${report.overbuyReviewsBefore} · después ${report.overbuyReviewsAfter}`,
    `Tiempos: carga ${report.seconds.loading.toFixed(1)} s · cálculo antes ${report.seconds.before.toFixed(1)} s · después ${report.seconds.after.toFixed(1)} s`,
    '',
  ]

  if (report.differenceCount === 0) {
    lines.push('SIN DIFERENCIAS: demanda esperada, cobertura, estatus y señales son iguales.')

    return lines.join('\n')
  }

  lines.push(`DIFERENCIAS: ${report.differenceCount}`)

  for (const [field, count] of Object.entries(report.differencesByField).sort((a, b) => b[1] - a[1])) {
    lines.push(`  ${field}: ${count}`)
  }

  lines.push('', `Primeras ${report.differences.length}:`)

  for (const difference of report.differences) {
    lines.push(`  ${difference.productId ?? '(reporte)'} · ${difference.field}`)
    lines.push(`    antes:   ${shortValue(difference.before)}`)
    lines.push(`    después: ${shortValue(difference.after)}`)
  }

  return lines.join('\n')
}
