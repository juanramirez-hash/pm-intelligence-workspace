// C-001A: sample data of every dataset the screens read, for the route parity test
// (tests/architecture/routeDatasetsParity.test.tsx). It is built so that EVERY dependency between
// the datasets that exists in the code shows up in a screen:
// - a sales product whose name is not the master name but whose code is (the master renames it);
// - a product that only exists in sales, with a status that differs from the master, and that also
//   has inventory;
// - a customer whose name in the master differs from the one in sales, and one only in the master;
// - inventory, purchase orders and requests of products that sell and products that do not;
// - prices of products of the master;
// - C-001A-HOTFIX1: a product with little demand, a lot of stock and an open purchase order (E-1):
//   the coverage is in excess, and its demand depends on the working days of the quota template
//   (targets), which no screen reads but the forecast engine of Compras does.

import {
  buildPricingBusinessModel,
} from '../../../src/features/data-center/importers/pricing/pricingBusinessModel'

import type {
  NormalizedCustomerMasterRow,
} from '../../../src/features/data-center/importers/customers/customerMasterTypes'
import type {
  NormalizedExchangeRateRow,
} from '../../../src/features/data-center/importers/exchange-rates/exchangeRateTypes'
import type {
  NormalizedInventoryRow,
} from '../../../src/features/data-center/importers/inventory/inventoryTypes'
import type {
  NormalizedPricingRow,
} from '../../../src/features/data-center/importers/pricing/pricingTypes'
import type {
  NormalizedProductMasterRow,
} from '../../../src/features/data-center/importers/products/productMasterTypes'
import type {
  NormalizedProjectBillingRow,
} from '../../../src/features/data-center/importers/project-billings/projectBillingTypes'
import type {
  NormalizedProjectRow,
} from '../../../src/features/data-center/importers/projects/projectTypes'
import type {
  NormalizedPurchaseOrderRow,
} from '../../../src/features/data-center/importers/purchases/purchaseOrderTypes'
import type {
  NormalizedPurchaseRequestRow,
} from '../../../src/features/data-center/importers/purchase-requests/purchaseRequestTypes'
import type {
  NormalizedSalesRow,
} from '../../../src/features/data-center/importers/sales/salesTypes'
import type {
  NormalizedTargetRow,
} from '../../../src/features/data-center/importers/targets/targetTypes'

import type {
  PurchasingDemand,
} from '../../../src/core/business/purchasingDemand/purchasingDemand'
import {
  loadPurchasingDemand,
} from '../../../server/services/purchasingDemandService.js'
import {
  fakeSalesPool,
} from '../../services/fixtures/salesDemandFakePool'

import {
  completeInventory,
  completeProductMaster,
  completePurchaseOrders,
} from '../../services/fixtures/sec003cCompleteData'

const SNAPSHOT = '2026-03-13'

function sale(
  date: string,
  brand: string,
  productName: string | null,
  productCode: string | null,
  revenue: number,
  quantity: number,
  customerId: string,
  customerName: string,
  productStatus: NormalizedSalesRow['productStatus'] = null,
): NormalizedSalesRow {
  return {
    date,
    brand,
    revenue,
    grossProfit: revenue * 0.25,
    customerId,
    customerName,
    productName,
    productCode,
    model: productName ?? productCode,
    productStatus,
    quantity,
    documentNumber: `${customerId}-${date}-${productName ?? productCode}`,
    location: 'CDMX',
    salesRep: 'Ana',
    currency: 'MXN',
  }
}

export const sales: NormalizedSalesRow[] = [
  sale('2026-01-30', 'UNV', 'P-1', 'P-1', 100, 10, 'C-1', 'Cliente Uno'),
  sale('2026-02-27', 'UNV', 'P-1', 'P-1', 120, 12, 'C-1', 'Cliente Uno', 'C'),
  sale('2026-03-13', 'UNV', 'P-1', 'P-1', 100, 10, 'C-2', 'Cliente Dos'),
  // The master knows this code under another name: it merges into P-1 only with the master.
  sale('2026-03-05', 'UNV', 'P-1 NOMBRE VIEJO', 'P-1', 40, 4, 'C-2', 'Cliente Dos'),
  sale('2026-01-30', 'UNV', 'P-OLD', 'P-OLD', 100, 10, 'C-1', 'Cliente Uno'),
  sale('2026-02-27', 'UNV', 'P-OLD', 'P-OLD', 100, 10, 'C-3', 'Cliente Tres'),
  sale('2026-03-13', 'UNV', 'P-OLD', 'P-OLD', 20, 2, 'C-3', 'Cliente Tres'),
  sale('2026-01-30', 'HIKVISION', 'H-1', 'H-1', 300, 30, 'C-2', 'Cliente Dos'),
  sale('2026-02-27', 'HIKVISION', 'H-1', 'H-1', 280, 28, 'C-3', 'Cliente Tres'),
  sale('2026-03-13', 'HIKVISION', 'H-1', 'H-1', 320, 32, 'C-1', 'Cliente Uno'),
  sale('2026-02-27', 'HIKVISION', 'H-2', 'H-2', 50, 5, 'C-1', 'Cliente Uno'),
  // Only in sales (not in the master), with a status; it also has inventory.
  sale('2026-02-20', 'HIKVISION', 'S-ONLY', 'S-ONLY', 70, 7, 'C-3', 'Cliente Tres', 'B'),
  sale('2026-03-10', 'HIKVISION', 'S-ONLY', 'S-ONLY', 80, 8, 'C-2', 'Cliente Dos', 'B'),
  // Little demand: 2 units a month.
  sale('2026-01-30', 'UNV', 'E-1', 'E-1', 20, 2, 'C-1', 'Cliente Uno'),
  sale('2026-02-27', 'UNV', 'E-1', 'E-1', 20, 2, 'C-1', 'Cliente Uno'),
  sale('2026-03-13', 'UNV', 'E-1', 'E-1', 20, 2, 'C-2', 'Cliente Dos'),
]

export const productMaster: NormalizedProductMasterRow[] = [
  ...completeProductMaster,
  // No commercial status: the classification counts of Inventario do not move.
  {
    ...completeProductMaster[0]!,
    erpInternalId: 'E-1',
    name: 'E-1',
    code: 'E-1',
    model: 'E-1',
    brand: 'UNV',
    commercialStatus: null,
  },
]

export const customers: NormalizedCustomerMasterRow[] = [
  customerRow('C-1', 'CLIENTE UNO SA DE CV'),
  customerRow('C-2', 'CLIENTE DOS SA DE CV'),
  customerRow('C-9', 'CLIENTE SIN COMPRAS SA DE CV'),
]

function customerRow(customerId: string, name: string): NormalizedCustomerMasterRow {
  return {
    internalId: customerId,
    customerId,
    name,
    isDuplicate: false,
    primaryContact: null,
    category: null,
    salesRep: null,
    salesRepLocation: null,
    assignedKam: null,
    lastSaleDate: null,
    inactiveDate: null,
    phone: null,
    email: null,
    location: null,
    hasPhysicalLocation: false,
    department: null,
    specialtyBrands: null,
    previousSalesRep: null,
    customerRegistrationForm: null,
    priceLevel: null,
    whatsapp: null,
    serviceSegment: null,
    taxId: null,
    catalogDelivered: false,
    registrationDate: null,
    portalAccessBlocked: false,
    contactLetter: null,
    billingVersion: null,
    salesClassification: null,
    frequencyClassification: null,
    purchaseAmountClassification: null,
    permanentFreeLocalShipping: false,
  }
}

export const inventory: NormalizedInventoryRow[] = [
  ...completeInventory,
  {
    snapshotDate: SNAPSHOT,
    productName: 'S-ONLY',
    productCode: 'S-ONLY',
    brand: 'HIKVISION',
    model: 'S-ONLY',
    location: 'CDMX',
    onHand: 6,
    available: 6,
    committed: 0,
    inTransit: 0,
    onOrder: 0,
    unitCost: 50,
    inventoryValue: 300,
    currency: 'MXN',
  },
  // 120 units available against 2 a month: excess coverage (E-1 has an open purchase order below).
  {
    ...completeInventory[0]!,
    productName: 'E-1',
    productCode: 'E-1',
    model: 'E-1',
    location: 'CDMX',
    onHand: 120,
    available: 120,
    committed: 0,
    inTransit: 0,
    onOrder: 0,
    unitCost: 10,
    inventoryValue: 1200,
  },
]

export const purchaseOrders: NormalizedPurchaseOrderRow[] = [
  ...completePurchaseOrders,
  {
    ...completePurchaseOrders[0]!,
    lineKey: 'PO-9:1',
    purchaseOrderNumber: 'PO-9',
    sourceInternalId: 'PO-9',
    itemCode: 'E-1',
    brand: 'UNV',
    quantity: 50,
    amountForeignCurrency: 500,
    status: 'Pending Receipt',
    expectedReceiptDate: '2026-04-15',
  },
]

export const purchaseRequests: NormalizedPurchaseRequestRow[] = [
  purchaseRequest('PR-1', 'P-NEW', 'UNV', 20),
  purchaseRequest('PR-2', 'H-1', 'HIKVISION', 50),
  purchaseRequest('PR-3', 'P-IDLE', 'UNV', 5),
]

function purchaseRequest(
  number: string,
  itemCode: string,
  brand: string,
  quantity: number,
): NormalizedPurchaseRequestRow {
  return {
    requestKey: number,
    sourceRowNumber: 1,
    duplicateOccurrences: 0,
    purchaseRequestNumber: number,
    sourceInternalId: number,
    requestDate: '2026-03-02',
    periodId: '2026-03',
    salesOrderNumber: null,
    relatedPurchaseOrderNumber: null,
    requestStatus: 'Pending',
    sourceItemStatus: null,
    orderStatus: null,
    itemCode,
    brand,
    model: itemCode,
    description: null,
    quantity,
    cashAuthorizationStatus: null,
    advancePaymentNote: null,
    alreadyOrderedStatus: null,
    executiveName: 'Comprador Uno',
    stockQuantity: null,
    availableForSaleQuantity: null,
    cashReleaseDate: null,
    requestExpirationDate: null,
    expectedPurchaseOrderArrivalDate: '2026-04-20',
    preferredSupplierName: null,
    actualSupplierName: null,
    branch: null,
    itemBlockedForRequestStatus: null,
    rmaOrderStatus: null,
    purchasingTrafficComments: null,
    projectId: null,
    projectEstimatedDeliveryDate: null,
    requestEstimatedDeliveryDate: null,
    createdBy: null,
    sourceElapsedDays: null,
    expressShippingPaidStatus: null,
    projectWarehouseOrderStatus: null,
    assignedBuyer: null,
    processDate: null,
  }
}

export const targets: NormalizedTargetRow[] = [
  { brandId: 'UNV', periodId: '2026-03', targetRevenue: 1000, targetGrossProfit: 250, targetGrossMargin: 0.25, workingDays: 21 },
  { brandId: 'HIKVISION', periodId: '2026-03', targetRevenue: 2000, targetGrossProfit: 500, targetGrossMargin: 0.25, workingDays: 21 },
]

export const exchangeRates: NormalizedExchangeRateRow[] = [
  { periodId: '2026-03', sourceCurrency: 'USD', targetCurrency: 'MXN', rate: 18.5, sourceReference: null, effectiveDate: null, recordedAt: '2026-03-01T00:00:00Z' },
]

export const pricingRows: NormalizedPricingRow[] = [
  pricingRow('P-1', 'UNV', 100, 160, 1),
  pricingRow('H-1', 'HIKVISION', 200, 320, 2),
  pricingRow('P-NEW', 'UNV', 90, 150, 3),
]

function pricingRow(
  productId: string,
  brandId: string,
  cost: number,
  listPrice: number,
  sourceRowNumber: number,
): NormalizedPricingRow {
  return {
    id: `price-${productId}`,
    productId,
    brandId,
    currency: 'MXN',
    cost,
    listPrice,
    sellingPrice: listPrice * 0.9,
    pricingGroupId: null,
    effectiveDate: '2026-03-01',
    source: 'import',
    sourceReference: null,
    sourceRowNumber,
    sourceChannel: 'mxn',
    model: productId,
    purchaseCurrency: null,
    quantityPricingSchedule: null,
    usdChannelSkippedForCurrencyMismatch: false,
  } as NormalizedPricingRow
}

/** The pricing inputs the store keeps: built against the product master, as the loader does. */
export function pricingInputsFor(master: NormalizedProductMasterRow[]) {
  return buildPricingBusinessModel(pricingRows, 0, master)
}

// C-001A-HOTFIX1: projects and their billing documents (no screen reads them; the engine audit
// loads them to prove that leaving them out changes nothing a screen computes).
export const projects: NormalizedProjectRow[] = [
  {
    internalId: '3807',
    projectId: 'PROY3807',
    name: 'Proyecto de prueba',
    endUser: 'Cliente Uno',
    customerId: 'C-1',
    customerName: 'Cliente Uno',
    salesExecutive: 'Ana',
    location: '002 CDMX',
    assignedBusinessDeveloper: null,
    assignedProductManager: 'PM',
    group: 'Grupo 1',
    primaryBrand: 'UNV',
    createdAt: '2026-01-05',
    elapsedDays: 60,
    currency: 'USD',
    statusCode: '06',
    statusLabel: '06 Surtido parcialmente',
    forecastStage: 'mature',
    closingProbability: 1,
    estimatedCloseDate: '2026-03-15',
    estimatedBillingDate: '2026-03-31',
    amountToClose: 1000,
    observations: null,
    assignedEngineer: null,
    approximateAmount: 5000,
    invoicedAmount: 4000,
    reportAmountToInvoice: 1000,
    amountToInvoice: 1000,
    isDuplicate: false,
  },
]

export const projectBillings: NormalizedProjectBillingRow[] = [
  {
    lineKey: 'line-1',
    duplicateOccurrences: 0,
    internalId: '701105',
    projectId: 'PROY3807',
    projectDescription: 'Proyecto de prueba',
    endUser: 'Cliente Uno',
    customerId: 'C-1',
    customerName: 'Cliente Uno',
    primaryBrand: 'UNV',
    itemCode: 'P-1',
    model: 'P-1',
    brand: 'UNV',
    quantity: 2,
    amount: 10000,
    date: '2026-03-10',
    periodId: '2026-03',
    documentNumber: 'C-1-2026-03-13-P-1',
    documentType: 'invoice',
    documentStatus: 'Open',
    createdFrom: null,
    relatedDocumentStatus: null,
    currency: 'MXN',
    isVoided: false,
    estimatedCloseDate: null,
    estimatedBillingDate: null,
    estimatedDeliveryDate: null,
    salesRepresentative: 'Ana',
    salesLocation: '002 CDMX',
    assignedBusinessDeveloper: null,
    purchaseDescription: null,
  },
]

// C-001B: the sales demand per item as the server aggregates it (the real service, over the sales
// above): Compras is fed by it instead of the sales.
export const purchasingDemand = await loadPurchasingDemand(
  fakeSalesPool(sales),
  { scope: 'all', brandIds: [] },
) as PurchasingDemand
