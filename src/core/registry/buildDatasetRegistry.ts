import type {
  SalesDatasetSummary,
  TargetDatasetSummary,
} from '../../features/data-center/types/reportTypes'

import type {
  ProductMasterDatasetSummary,
} from '../../features/data-center/importers/products/productMasterTypes'

import type {
  InventoryDatasetSummary,
} from '../../features/data-center/importers/inventory/inventoryTypes'

import type {
  PurchaseOrderDatasetSummary,
} from '../../features/data-center/importers/purchases/purchaseOrderTypes'

import type {
  PurchaseRequestDatasetSummary,
} from '../../features/data-center/importers/purchase-requests/purchaseRequestTypes'

import type {
  ProjectDatasetSummary,
} from '../../features/data-center/importers/projects/projectTypes'

import type {
  ProjectBillingDatasetSummary,
} from '../../features/data-center/importers/project-billings/projectBillingTypes'

import type {
  ExchangeRateDatasetSummary,
} from '../../features/data-center/importers/exchange-rates/exchangeRateTypes'

import type {
  PricingDatasetSummary,
} from '../../features/data-center/importers/pricing/pricingTypes'

import type {
  CustomerMasterDatasetSummary,
} from '../../features/data-center/importers/customers/customerMasterTypes'

import {
  DATASET_DEFINITIONS,
} from '../datasets/datasetDefinitions'

import type {
  DatasetRegistryItem,
  DatasetStorage,
  DatasetType,
} from '../datasets/datasetTypes'

export interface BuildDatasetRegistryInput {
  salesSummary: SalesDatasetSummary | null
  salesLastImportedFile: string | null
  salesLastImportedAt: string | null

  targetSummary: TargetDatasetSummary | null
  targetsLastImportedFile: string | null
  targetsLastImportedAt: string | null

  productMasterSummary: ProductMasterDatasetSummary | null
  productMasterLastImportedFile: string | null
  productMasterLastImportedAt: string | null

  inventorySummary: InventoryDatasetSummary | null
  inventoryLastImportedFile: string | null
  inventoryLastImportedAt: string | null

  purchaseOrderSummary?: PurchaseOrderDatasetSummary | null
  purchaseOrderLastImportedFile?: string | null
  purchaseOrderLastImportedAt?: string | null

  purchaseRequestSummary?: PurchaseRequestDatasetSummary | null
  purchaseRequestLastImportedFile?: string | null
  purchaseRequestLastImportedAt?: string | null

  projectsSummary?: ProjectDatasetSummary | null
  projectsLastImportedFile?: string | null
  projectsLastImportedAt?: string | null

  projectBillingSummary?: ProjectBillingDatasetSummary | null
  projectBillingLastImportedFile?: string | null
  projectBillingLastImportedAt?: string | null

  exchangeRateSummary?: ExchangeRateDatasetSummary | null
  exchangeRateLastImportedFile?: string | null
  exchangeRateLastImportedAt?: string | null

  pricingSummary?: PricingDatasetSummary | null
  pricingLastImportedFile?: string | null
  pricingLastImportedAt?: string | null

    customerMasterSummary?:
    CustomerMasterDatasetSummary | null

  customerMasterLastImportedFile?:
    string | null

  customerMasterLastImportedAt?:
    string | null
}

function createEmptyRegistryItem(
  definition: (typeof DATASET_DEFINITIONS)[number],
): DatasetRegistryItem {
  return {
    type: definition.type,
    label: definition.label,
    description: definition.description,
    status: 'not_loaded',
    storage: 'not_configured',
    totalRows: 0,
    ignoredRows: 0,
    periodStart: null,
    periodEnd: null,
    lastImportedFile: null,
    lastImportedAt: null,
    version: 0,
    updateFrequency: definition.updateFrequency,
    displayOrder: definition.displayOrder,
  }
}

function activateDataset(
  registry: DatasetRegistryItem[],
  type: DatasetType,
  input: {
    totalRows: number
    ignoredRows: number
    periodStart: string | null
    periodEnd: string | null
    lastImportedFile: string | null
    lastImportedAt: string | null
  },
  storage: DatasetStorage = 'indexeddb',
): void {
  const index = registry.findIndex(
    (dataset) => dataset.type === type,
  )

  if (index < 0) {
    return
  }

  registry[index] = {
    ...registry[index],
    status: 'active',
    storage,
    totalRows: input.totalRows,
    ignoredRows: input.ignoredRows,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    lastImportedFile: input.lastImportedFile,
    lastImportedAt: input.lastImportedAt,
    version: 1,
  }
}

// C-001A: the catalog built from GET /api/data/summary (no rows downloaded). The server dataset id
// goes to the registry type; a dataset without summary stays "Sin cargar".
export interface ServerDatasetSummaryInput {
  processedRows: number
  ignoredRows: number
  periodStart: string | null
  periodEnd: string | null
  lastImportedFile: string | null
  lastImportedAt: string | null
}

const SERVER_DATASET_TYPES: Record<string, DatasetType> = {
  sales: 'sales',
  targets: 'salesTargets',
  products: 'products',
  inventory: 'inventory',
  purchases: 'purchases',
  'purchase-requests': 'purchaseRequests',
  projects: 'projects',
  'project-billings': 'projectBillings',
  'exchange-rates': 'exchangeRates',
  pricing: 'pricing',
  customers: 'customers',
}

export function buildDatasetRegistryFromServerSummary(
  summary: Readonly<Record<string, ServerDatasetSummaryInput | null>> | null,
): DatasetRegistryItem[] {
  const registry = DATASET_DEFINITIONS.map(
    createEmptyRegistryItem,
  )

  for (const [id, type] of Object.entries(SERVER_DATASET_TYPES)) {
    const dataset = summary?.[id]

    if (!dataset) {
      continue
    }

    activateDataset(
      registry,
      type,
      {
        totalRows: dataset.processedRows,
        ignoredRows: dataset.ignoredRows,
        periodStart: dataset.periodStart,
        periodEnd: dataset.periodEnd,
        lastImportedFile: dataset.lastImportedFile,
        lastImportedAt: dataset.lastImportedAt,
      },
      'postgresql',
    )
  }

  return registry.sort(
    (left, right) => left.displayOrder - right.displayOrder,
  )
}

export function buildDatasetRegistry(
  input: BuildDatasetRegistryInput,
): DatasetRegistryItem[] {
  const registry = DATASET_DEFINITIONS.map(
    createEmptyRegistryItem,
  )

  if (input.salesSummary) {
  activateDataset(
    registry,
    'sales',
    {
      totalRows: input.salesSummary.processedRows,
      ignoredRows: input.salesSummary.ignoredRows,
      periodStart: input.salesSummary.periodStart,
      periodEnd: input.salesSummary.periodEnd,
      lastImportedFile: input.salesLastImportedFile,
      lastImportedAt: input.salesLastImportedAt,
    },
    'postgresql',
  )
  }

  if (input.targetSummary) {
  activateDataset(
    registry,
    'salesTargets',
    {
      totalRows: input.targetSummary.processedRows,
      ignoredRows: input.targetSummary.ignoredRows,
      periodStart: input.targetSummary.periodStart,
      periodEnd: input.targetSummary.periodEnd,
      lastImportedFile: input.targetsLastImportedFile,
      lastImportedAt: input.targetsLastImportedAt,
    },
    'postgresql',
  )
}

  if (input.inventorySummary) {
  activateDataset(
    registry,
    'inventory',
    {
      totalRows: input.inventorySummary.processedRows,
      ignoredRows: input.inventorySummary.ignoredRows,
      periodStart: input.inventorySummary.periodStart,
      periodEnd: input.inventorySummary.periodEnd,
      lastImportedFile: input.inventoryLastImportedFile,
      lastImportedAt: input.inventoryLastImportedAt,
    },
    'postgresql',
  )
}

 if (input.productMasterSummary) {
  activateDataset(
    registry,
    'products',
    {
      totalRows: input.productMasterSummary.processedRows,
      ignoredRows: input.productMasterSummary.ignoredRows,
      periodStart: null,
      periodEnd: null,
      lastImportedFile: input.productMasterLastImportedFile,
      lastImportedAt: input.productMasterLastImportedAt,
    },
    'postgresql',
  )
}

 if (input.purchaseOrderSummary) {
  activateDataset(registry, 'purchases', {
    totalRows: input.purchaseOrderSummary.processedRows,
    ignoredRows: input.purchaseOrderSummary.ignoredRows,
    periodStart: input.purchaseOrderSummary.periodStart,
    periodEnd: input.purchaseOrderSummary.periodEnd,
    lastImportedFile: input.purchaseOrderLastImportedFile ?? null,
    lastImportedAt: input.purchaseOrderLastImportedAt ?? null,
  }, 'postgresql')
}

  if (input.purchaseRequestSummary) {
    activateDataset(registry, 'purchaseRequests', {
      totalRows: input.purchaseRequestSummary.processedRows,
      ignoredRows: input.purchaseRequestSummary.ignoredRows,
      periodStart: input.purchaseRequestSummary.periodStart,
      periodEnd: input.purchaseRequestSummary.periodEnd,
      lastImportedFile: input.purchaseRequestLastImportedFile ?? null,
      lastImportedAt: input.purchaseRequestLastImportedAt ?? null,
    }, 'postgresql')
  }

  if (input.projectsSummary) {
    activateDataset(registry, 'projects', {
      totalRows: input.projectsSummary.processedRows,
      ignoredRows: input.projectsSummary.ignoredRows,
      periodStart: input.projectsSummary.periodStart,
      periodEnd: input.projectsSummary.periodEnd,
      lastImportedFile: input.projectsLastImportedFile ?? null,
      lastImportedAt: input.projectsLastImportedAt ?? null,
    }, 'postgresql')
  }

  if (input.projectBillingSummary) {
    activateDataset(registry, 'projectBillings', {
      totalRows: input.projectBillingSummary.processedRows,
      ignoredRows: input.projectBillingSummary.ignoredRows,
      periodStart: input.projectBillingSummary.periodStart,
      periodEnd: input.projectBillingSummary.periodEnd,
      lastImportedFile: input.projectBillingLastImportedFile ?? null,
      lastImportedAt: input.projectBillingLastImportedAt ?? null,
    }, 'postgresql')
  }

  if (input.exchangeRateSummary) {
    activateDataset(registry, 'exchangeRates', {
      totalRows: input.exchangeRateSummary.processedRows,
      ignoredRows: input.exchangeRateSummary.ignoredRows,
      periodStart: input.exchangeRateSummary.periodStart,
      periodEnd: input.exchangeRateSummary.periodEnd,
      lastImportedFile: input.exchangeRateLastImportedFile ?? null,
      lastImportedAt: input.exchangeRateLastImportedAt ?? null,
    }, 'postgresql')
  }

  if (input.pricingSummary) {
    activateDataset(registry, 'pricing', {
      totalRows: input.pricingSummary.processedRows,
      ignoredRows: input.pricingSummary.ignoredRows,
      periodStart: input.pricingSummary.periodStart,
      periodEnd: input.pricingSummary.periodEnd,
      lastImportedFile: input.pricingLastImportedFile ?? null,
      lastImportedAt: input.pricingLastImportedAt ?? null,
    }, 'postgresql')
  }

    if (input.customerMasterSummary) {
    activateDataset(
      registry,
      'customers',
      {
        totalRows:
          input.customerMasterSummary.processedRows,

        ignoredRows:
          input.customerMasterSummary.ignoredRows,

        periodStart: null,

        periodEnd: null,

        lastImportedFile:
          input.customerMasterLastImportedFile ?? null,

        lastImportedAt:
          input.customerMasterLastImportedAt ?? null,
      },
      'postgresql',
    )
  }

  return registry.sort(
    (left, right) => left.displayOrder - right.displayOrder,
  )
}