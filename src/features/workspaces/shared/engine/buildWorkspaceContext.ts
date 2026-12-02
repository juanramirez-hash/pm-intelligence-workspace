import {
  buildBusinessIntelligence,
} from '../../../../core/business/buildBusinessIntelligence'

import {
  buildDatasetRegistry,
} from '../../../../core/registry/buildDatasetRegistry'

import {
  purchasingDemandToSalesRows,
} from '../../../../core/business/purchasingDemand/purchasingDemand'

import type {
  DataCenterState,
} from '../../../data-center/store/dataCenterStore'

import type {
  WorkspaceContextModel,
} from '../types/workspaceContextTypes'

type WorkspaceContextState =
  Pick<
    DataCenterState,
    | 'salesSummary'
    | 'normalizedSales'
    | 'salesCostHidden'
    | 'normalizedTargets'
    | 'normalizedProductMaster'
    | 'productMasterSummary'
    | 'productMasterLastImportedAt'
    | 'productMasterLastImportedFile'
    | 'inventorySummary'
    | 'normalizedInventory'
    | 'inventoryLastImportedAt'
    | 'inventoryLastImportedFile'
    | 'targetSummary'
    | 'targetsLastImportedAt'
    | 'targetsLastImportedFile'
    | 'lastImportedAt'
    | 'lastImportedFile'
    | 'importStatus'
  > &
  Partial<
    Pick<
      DataCenterState,
      | 'purchasingDemand'
      | 'purchaseOrderSummary'
      | 'normalizedPurchaseOrders'
      | 'purchaseOrderLastImportedAt'
      | 'purchaseOrderLastImportedFile'
      | 'purchaseRequestSummary'
      | 'normalizedPurchaseRequests'
      | 'purchaseRequestLastImportedAt'
      | 'purchaseRequestLastImportedFile'
      | 'projectsSummary'
      | 'normalizedProjects'
      | 'projectsLastImportedAt'
      | 'projectsLastImportedFile'
      | 'projectBillingSummary'
      | 'normalizedProjectBillings'
      | 'projectBillingLastImportedAt'
      | 'projectBillingLastImportedFile'
      | 'exchangeRateSummary'
      | 'normalizedExchangeRates'
      | 'exchangeRateLastImportedAt'
      | 'exchangeRateLastImportedFile'
      | 'pricingSummary'
      | 'normalizedPricing'
      | 'pricingLastImportedAt'
      | 'pricingLastImportedFile'
      | 'customerMasterSummary'
      | 'normalizedCustomerMaster'
      | 'customerMasterLastImportedAt'
      | 'customerMasterLastImportedFile'
    >
  >

function resolveCurrentPeriodId(
  business:
    | ReturnType<
        typeof buildBusinessIntelligence
      >
    | null,
): string | null {
  if (!business) {
    return null
  }

  return business.repository
    .getPeriods()
    .sort(
      (periodA, periodB) =>
        periodA.year - periodB.year ||
        periodA.month - periodB.month,
    )
    .at(-1)?.id ?? null
}

export function buildWorkspaceContext(
  state: WorkspaceContextState,
): WorkspaceContextModel {
  const datasets =
    buildDatasetRegistry({
      salesSummary:
        state.salesSummary,
      salesLastImportedAt:
        state.lastImportedAt,
      salesLastImportedFile:
        state.lastImportedFile,
      targetSummary:
        state.targetSummary,
      targetsLastImportedAt:
        state.targetsLastImportedAt,
      targetsLastImportedFile:
        state.targetsLastImportedFile,
      productMasterSummary:
        state.productMasterSummary,
      productMasterLastImportedAt:
        state.productMasterLastImportedAt,
      productMasterLastImportedFile:
        state.productMasterLastImportedFile,
      inventorySummary:
        state.inventorySummary,
      inventoryLastImportedAt:
        state.inventoryLastImportedAt,
      inventoryLastImportedFile:
        state.inventoryLastImportedFile,
      purchaseOrderSummary:
        state.purchaseOrderSummary ?? null,
      purchaseOrderLastImportedAt:
        state.purchaseOrderLastImportedAt ?? null,
      purchaseOrderLastImportedFile:
        state.purchaseOrderLastImportedFile ?? null,
      purchaseRequestSummary:
        state.purchaseRequestSummary ?? null,
      purchaseRequestLastImportedAt:
        state.purchaseRequestLastImportedAt ?? null,
      purchaseRequestLastImportedFile:
        state.purchaseRequestLastImportedFile ?? null,
      projectsSummary:
        state.projectsSummary ?? null,
      projectsLastImportedAt:
        state.projectsLastImportedAt ?? null,
      projectsLastImportedFile:
        state.projectsLastImportedFile ?? null,
      projectBillingSummary:
        state.projectBillingSummary ?? null,
      projectBillingLastImportedAt:
        state.projectBillingLastImportedAt ?? null,
      projectBillingLastImportedFile:
        state.projectBillingLastImportedFile ?? null,
      exchangeRateSummary:
        state.exchangeRateSummary ?? null,
      exchangeRateLastImportedAt:
        state.exchangeRateLastImportedAt ?? null,
      exchangeRateLastImportedFile:
        state.exchangeRateLastImportedFile ?? null,
      pricingSummary:
        state.pricingSummary ?? null,
      pricingLastImportedAt:
        state.pricingLastImportedAt ?? null,
      pricingLastImportedFile:
        state.pricingLastImportedFile ?? null,
      customerMasterSummary:
        state.customerMasterSummary ?? null,

      customerMasterLastImportedAt:
        state.customerMasterLastImportedAt ?? null,

      customerMasterLastImportedFile:
        state.customerMasterLastImportedFile ?? null,
    })

  // C-001A: a route loads only its datasets, so a screen that uses no sales (Inventario, Laboratorio
  // de precios) must still get its repository: any loaded dataset counts.
  // C-001B: Compras does not download the sales: its forecast is fed by the demand per item that
  // the server aggregates (a window of periods, quantity and revenue). A screen that has the
  // demand has no sales (the route decides, maskWorkspaceState), so the demand takes the place of
  // the sales rows. It carries no gross profit: the repository is built as "cost hidden" so no
  // screen shows a 0 profit (SEC-003D), and the periods outside the window are registered as empty
  // so the engine reads the same history it read with all the sales.
  const demand = state.purchasingDemand ?? null
  const salesRows =
    demand
      ? purchasingDemandToSalesRows(demand)
      : state.normalizedSales

  const hasBusinessData =
    demand !== null ||
    state.normalizedSales.length > 0 ||
    state.normalizedProductMaster.length > 0 ||
    state.normalizedInventory.length > 0 ||
    state.normalizedTargets.length > 0 ||
    (state.normalizedCustomerMaster?.length ?? 0) > 0 ||
    (state.normalizedPurchaseOrders?.length ?? 0) > 0 ||
    (state.normalizedPurchaseRequests?.length ?? 0) > 0 ||
    (state.normalizedProjects?.length ?? 0) > 0 ||
    (state.normalizedProjectBillings?.length ?? 0) > 0 ||
    (state.normalizedExchangeRates?.length ?? 0) > 0 ||
    (state.normalizedPricing?.length ?? 0) > 0

  const business =
    hasBusinessData
      ? buildBusinessIntelligence(
          salesRows,
          {
            brandTargets:
              state.normalizedTargets,
            productMaster:
              state.normalizedProductMaster,
            customerMaster:
              state.normalizedCustomerMaster ?? [],
            inventory:
              state.normalizedInventory,
            purchaseOrders:
              state.normalizedPurchaseOrders ?? [],
            purchaseRequests:
              state.normalizedPurchaseRequests ?? [],
            projects:
              state.normalizedProjects ?? [],
            projectBillings:
              state.normalizedProjectBillings ?? [],
            exchangeRates:
              state.normalizedExchangeRates ?? [],
            prices:
              state.normalizedPricing ?? [],
            salesCostHidden:
              demand
                ? true
                : state.salesCostHidden,
            knownPeriodIds:
              demand?.periodIds,
          },
        )
      : null

  const currentPeriodId =
    resolveCurrentPeriodId(
      business,
    )

  const readyDatasets =
    datasets.filter(
      (dataset) =>
        dataset.status ===
        'active',
    ).length

  const totalDatasets =
    datasets.length

  const coveragePercentage =
    totalDatasets > 0
      ? Math.round(
          (
            readyDatasets /
            totalDatasets
          ) * 100,
        )
      : 0

  const systemReady =
    state.importStatus ===
      'completed' &&
    state.salesSummary !== null

  return {
    sales:
      state.salesSummary,

    repository:
      business?.repository ?? null,

    currentPeriodId,

    datasets,

    health: {
      readyDatasets,

      totalDatasets,

      coveragePercentage,

      systemReady,

      importStatus:
        state.importStatus,

      lastImportedAt:
        state.lastImportedAt,
    },
  }
}