// C-001A: loads the /api/data/* datasets of the store ON DEMAND, one by one.
//
// - Only the datasets that are not loaded yet are requested; one already loaded is reused for the
//   rest of the session (navigating Clientes -> Productos does not ask for sales again).
// - A request in flight is shared (two gates, React StrictMode) and never repeated.
// - The browser keeps handling the ETag of each GET (Cache-Control: private, no-cache): this code
//   sets no cache mode, so a dataset that did not change comes back as a 304.
// - A dataset that depends on another one (pricing needs the product master) waits for it.
// - A failure leaves that dataset as 'error' (the next visit tries again) and the screen renders
//   with what it has, with the message in persistenceError (as the old global hydration did).

import {
  buildPricingBusinessModel,
} from '../importers/pricing/pricingBusinessModel'

import {
  DATASET_DEPENDENCIES,
  HYDRATED_DATASET_IDS,
  withDatasetDependencies,
  type HydratedDatasetId,
} from '../datasets/routeDatasets'

import {
  apiDataRepository,
} from '../repositories/apiDataRepository'

import {
  loadPurchasingDemand,
} from '../../purchasing-workspace/api/purchasingDemandApi'

import type {
  DataCenterState,
} from './dataCenterStore'

export type DatasetLoadStatus =
  | 'idle'
  | 'loading'
  | 'loaded'
  | 'error'

export function initialDatasetStatus(): Record<HydratedDatasetId, DatasetLoadStatus> {
  return Object.fromEntries(
    HYDRATED_DATASET_IDS.map((id) => [id, 'idle']),
  ) as Record<HydratedDatasetId, DatasetLoadStatus>
}

type StoreSet = (
  partial:
    | Partial<DataCenterState>
    | ((state: DataCenterState) => Partial<DataCenterState>),
) => void

type StoreGet = () => DataCenterState

interface Loader {
  (set: StoreSet, get: StoreGet): Promise<void>
}

// Imported data is "completed" as soon as one dataset is on screen (the old global hydration did it).
function markCompleted(get: StoreGet): Partial<DataCenterState> {
  return get().importStatus === 'idle'
    ? { importStatus: 'completed' }
    : {}
}

const LOADERS: Record<HydratedDatasetId, Loader> = {
  sales: async (set, get) => {
    const persisted = await apiDataRepository.loadSalesDataset()

    set({
      salesSummary: persisted?.summary ?? null,
      normalizedSales: persisted?.normalizedRows ?? [],
      salesCostHidden: persisted?.costHidden === true,
      lastImportedFile: persisted?.lastImportedFile ?? null,
      lastImportedAt: persisted?.lastImportedAt ?? null,
      ...(persisted ? markCompleted(get) : {}),
    })
  },

  targets: async (set, get) => {
    const persisted = await apiDataRepository.loadTargetDataset()

    set({
      targetSummary: persisted?.summary ?? null,
      normalizedTargets: persisted?.normalizedRows ?? [],
      targetsLastImportedFile: persisted?.lastImportedFile ?? null,
      targetsLastImportedAt: persisted?.lastImportedAt ?? null,
      ...(persisted ? markCompleted(get) : {}),
    })
  },

  products: async (set, get) => {
    const persisted = await apiDataRepository.loadProductMasterDataset()

    set({
      productMasterSummary: persisted?.summary ?? null,
      normalizedProductMaster: persisted?.normalizedRows ?? [],
      productMasterLastImportedFile: persisted?.lastImportedFile ?? null,
      productMasterLastImportedAt: persisted?.lastImportedAt ?? null,
      ...(persisted ? markCompleted(get) : {}),
    })
  },

  inventory: async (set, get) => {
    const persisted = await apiDataRepository.loadInventoryDataset()

    set({
      inventorySummary: persisted?.summary ?? null,
      normalizedInventory: persisted?.normalizedRows ?? [],
      inventoryLastImportedFile: persisted?.lastImportedFile ?? null,
      inventoryLastImportedAt: persisted?.lastImportedAt ?? null,
      ...(persisted ? markCompleted(get) : {}),
    })
  },

  purchases: async (set, get) => {
    const persisted = await apiDataRepository.loadPurchaseOrderDataset()

    set({
      purchaseOrderSummary: persisted?.summary ?? null,
      normalizedPurchaseOrders: persisted?.normalizedRows ?? [],
      purchaseOrderLastImportedFile: persisted?.lastImportedFile ?? null,
      purchaseOrderLastImportedAt: persisted?.lastImportedAt ?? null,
      ...(persisted ? markCompleted(get) : {}),
    })
  },

  'purchase-requests': async (set, get) => {
    const persisted = await apiDataRepository.loadPurchaseRequestDataset()

    set({
      purchaseRequestSummary: persisted?.summary ?? null,
      normalizedPurchaseRequests: persisted?.normalizedRows ?? [],
      purchaseRequestLastImportedFile: persisted?.lastImportedFile ?? null,
      purchaseRequestLastImportedAt: persisted?.lastImportedAt ?? null,
      ...(persisted ? markCompleted(get) : {}),
    })
  },

  projects: async (set, get) => {
    const persisted = await apiDataRepository.loadProjectDataset()

    set({
      projectsSummary: persisted?.summary ?? null,
      normalizedProjects: persisted?.normalizedRows ?? [],
      projectsLastImportedFile: persisted?.lastImportedFile ?? null,
      projectsLastImportedAt: persisted?.lastImportedAt ?? null,
      ...(persisted ? markCompleted(get) : {}),
    })
  },

  'project-billings': async (set, get) => {
    const persisted = await apiDataRepository.loadProjectBillingSummary()

    set({
      projectBillingSummary: persisted?.summary ?? null,
      normalizedProjectBillings: [],
      projectBillingLastImportedFile: persisted?.lastImportedFile ?? null,
      projectBillingLastImportedAt: persisted?.lastImportedAt ?? null,
      ...(persisted ? markCompleted(get) : {}),
    })
  },

  'exchange-rates': async (set, get) => {
    const persisted = await apiDataRepository.loadExchangeRateDataset()

    set({
      exchangeRateSummary: persisted?.summary ?? null,
      normalizedExchangeRates: persisted?.normalizedRows ?? [],
      exchangeRateLastImportedFile: persisted?.lastImportedFile ?? null,
      exchangeRateLastImportedAt: persisted?.lastImportedAt ?? null,
      ...(persisted ? markCompleted(get) : {}),
    })
  },

  pricing: async (set, get) => {
    const persisted = await apiDataRepository.loadPricingDataset()

    // The pricing inputs are built against the product master, which is loaded first
    // (DATASET_DEPENDENCIES).
    const built = persisted
      ? buildPricingBusinessModel(
          persisted.normalizedRows,
          persisted.summary.ignoredRows,
          get().normalizedProductMaster,
        )
      : null

    set({
      pricingSummary: built?.summary ?? null,
      normalizedPricing: built?.inputs ?? [],
      pricingLastImportedFile: persisted?.lastImportedFile ?? null,
      pricingLastImportedAt: persisted?.lastImportedAt ?? null,
      ...(persisted ? markCompleted(get) : {}),
    })
  },

  // C-001B: not a dataset of the Data Center: the demand per item that the server aggregates.
  'purchasing-demand': async (set) => {
    set({
      purchasingDemand: await loadPurchasingDemand(),
    })
  },

  customers: async (set, get) => {
    const persisted = await apiDataRepository.loadCustomerMasterDataset()

    set({
      customerMasterSummary: persisted?.summary ?? null,
      normalizedCustomerMaster: persisted?.normalizedRows ?? [],
      customerMasterLastImportedFile: persisted?.lastImportedFile ?? null,
      customerMasterLastImportedAt: persisted?.lastImportedAt ?? null,
      ...(persisted ? markCompleted(get) : {}),
    })
  },
}

// One request per dataset at a time, shared by every caller.
const inFlight = new Map<HydratedDatasetId, Promise<void>>()

function errorMessage(caught: unknown): string {
  return caught instanceof Error
    ? caught.message
    : 'No fue posible recuperar la información almacenada.'
}

function setStatus(
  set: StoreSet,
  id: HydratedDatasetId,
  status: DatasetLoadStatus,
  extra: Partial<DataCenterState> = {},
) {
  set((state) => ({
    datasetStatus: {
      ...state.datasetStatus,
      [id]: status,
    },
    ...extra,
  }))
}

function loadDataset(
  set: StoreSet,
  get: StoreGet,
  id: HydratedDatasetId,
): Promise<void> {
  if (get().datasetStatus[id] === 'loaded') {
    return Promise.resolve()
  }

  const running = inFlight.get(id)

  if (running) {
    return running
  }

  const request = (async () => {
    setStatus(set, id, 'loading', { persistenceError: null })

    try {
      await Promise.all(
        (DATASET_DEPENDENCIES[id] ?? []).map(
          (dependency) => loadDataset(set, get, dependency),
        ),
      )

      await LOADERS[id](set, get)

      setStatus(set, id, 'loaded')
    } catch (caught) {
      setStatus(set, id, 'error', {
        persistenceError: errorMessage(caught),
      })
    }
  })().finally(() => {
    inFlight.delete(id)
  })

  inFlight.set(id, request)

  return request
}

/**
 * Loads the datasets that are missing (and the ones they depend on). Resolves when every one is
 * loaded or has failed.
 */
export function ensureDatasets(
  set: StoreSet,
  get: StoreGet,
  ids: readonly HydratedDatasetId[],
): Promise<void> {
  return Promise.all(
    withDatasetDependencies(ids).map((id) => loadDataset(set, get, id)),
  ).then(() => undefined)
}

/** True when every dataset of the list is loaded or has already failed (the screen renders). */
export function datasetsSettled(
  status: Record<HydratedDatasetId, DatasetLoadStatus>,
  ids: readonly HydratedDatasetId[],
): boolean {
  return withDatasetDependencies(ids).every(
    (id) => status[id] === 'loaded' || status[id] === 'error',
  )
}
