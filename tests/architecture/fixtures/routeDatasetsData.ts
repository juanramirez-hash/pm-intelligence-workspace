// C-001A: sample data of every dataset the screens read, for the route parity test
// (tests/architecture/routeDatasetsParity.test.tsx). It is built so that EVERY dependency between
// the datasets that exists in the code shows up in a screen:
// - a sales product whose name is not the master name but whose code is (the master renames it);
// - a product that only exists in sales, with a status that differs from the master, and that also
//   has inventory;
// - a customer whose name in the master differs from the one in sales, and one only in the master;
// - inventory, purchase orders and requests of products that sell and products that do not;
// - prices of products of the master.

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
]

export const productMaster: NormalizedProductMasterRow[] = completeProductMaster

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
]

export const purchaseOrders: NormalizedPurchaseOrderRow[] = completePurchaseOrders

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
