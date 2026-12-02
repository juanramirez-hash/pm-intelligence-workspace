// MB-004: "Descargar Excel" of the customers that drive the sales. Every page of
// /api/brands/:brand/customers?filter=impulsan is read (the server pages by 500)
// and written with SheetJS, loaded only when the user downloads. When the
// products of the block are at hand (Inteligencia) they go in a second sheet.

import type {
  BrandCustomerRow,
  BrandCustomersResponse,
} from '../api/brandsTypes'

import type {
  DriverProduct,
} from '../../brand-insights/api/insightsTypes'

import {
  productLabel,
} from '../../brand-insights/format/insightsFormat'

type Cell = string | number | null

export const DRIVER_EXPORT_PAGE = 500
// A guard against an endless loop: 100 pages of 500 customers.
export const DRIVER_EXPORT_MAX_PAGES = 100

const PRODUCTS_PER_CUSTOMER = 3

export const DRIVER_CUSTOMER_COLUMNS = [
  'Clave',
  'Cliente',
  'Crecimiento',
  'Venta del periodo',
  'Periodo anterior',
  'Perfil',
  'Motivo',
  'Meses con compra (de 6 previos)',
  'Última compra previa',
  'Primera compra',
  'Tipo de venta',
  'Facturas',
  'Proyectos',
  'Acción',
  ...Array.from({ length: PRODUCTS_PER_CUSTOMER }, (_, index) => [`Producto ${index + 1}`, `Crecimiento producto ${index + 1}`]).flat(),
] as const

export const DRIVER_PRODUCT_COLUMNS = [
  'Producto',
  'Crecimiento',
  'Venta del periodo',
  'Periodo anterior',
  'Crecimiento %',
  'Clientes que lo suben',
  'Nuevos',
  'Recuperados',
  'Recurrentes',
  'Ocasionales',
  'Clientes con proyecto',
  'Peso del cliente #1',
  'Lectura',
  'Clientes principales',
] as const

/** One row per customer, in the order of the columns. Missing values stay empty, never 0. */
export function driverCustomerRow(row: BrandCustomerRow): Cell[] {
  const growth = row.growth ?? (typeof row.revenue === 'number' && typeof row.previousRevenue === 'number'
    ? row.revenue - row.previousRevenue
    : null)
  const products = Array.from({ length: PRODUCTS_PER_CUSTOMER }, (_, index) => {
    const product = row.products?.[index]

    return product ? [productLabel(product.itemCode, product.model), product.growth] : [null, null]
  }).flat()

  return [
    row.customerId,
    row.customerName,
    growth,
    row.revenue ?? null,
    row.previousRevenue ?? null,
    row.profileLabel ?? null,
    row.reason ?? null,
    row.activeMonths ?? null,
    row.lastPreviousSale ?? null,
    row.firstSale ?? null,
    row.saleTypeLabel ?? null,
    row.documents ?? null,
    row.projects && row.projects.length > 0 ? row.projects.join(', ') : null,
    row.actionLabel ?? null,
    ...products,
  ]
}

export function driverProductRow(product: DriverProduct): Cell[] {
  return [
    productLabel(product.itemCode, product.model),
    product.growth,
    product.revenue,
    product.previousRevenue,
    product.growthPercentage,
    product.customersUp,
    product.profiles.new,
    product.profiles.recovered,
    product.profiles.recurrent,
    product.profiles.occasional,
    product.projectCustomers,
    product.topCustomerShare,
    product.readingLabel,
    product.topCustomers.map((item) => item.customerName ?? item.customerId).join(', ') || null,
  ]
}

export function buildDriverSheets(
  customers: BrandCustomerRow[],
  products: DriverProduct[] = [],
): { customers: Cell[][], products: Cell[][] | null } {
  return {
    customers: [[...DRIVER_CUSTOMER_COLUMNS], ...customers.map(driverCustomerRow)],
    products: products.length > 0 ? [[...DRIVER_PRODUCT_COLUMNS], ...products.map(driverProductRow)] : null,
  }
}

export function driverExportFileName(brandKey: string, period: string | null): string {
  const safeBrand = brandKey.replace(/[^A-Za-z0-9_-]+/g, '_')

  return `clientes-que-impulsan-${safeBrand}-${period ?? 'sin-periodo'}.xlsx`
}

type PageLoader = (offset: number, limit: number) => Promise<Pick<BrandCustomersResponse, 'rows' | 'hasMore' | 'reason'>>

/** Every customer of the filter "impulsan", page after page. */
export async function loadAllDriverCustomers(loadPage: PageLoader): Promise<BrandCustomerRow[]> {
  const rows: BrandCustomerRow[] = []

  for (let page = 0; page < DRIVER_EXPORT_MAX_PAGES; page += 1) {
    const response = await loadPage(page * DRIVER_EXPORT_PAGE, DRIVER_EXPORT_PAGE)

    rows.push(...response.rows)

    if (!response.hasMore) {
      break
    }
  }

  return rows
}

/** Writes the Excel file in the browser; answers the file name and the customers written. */
export async function downloadDriverCustomers({
  brandKey,
  period,
  loadPage,
  products = [],
}: {
  brandKey: string
  period: string | null
  loadPage: PageLoader
  products?: DriverProduct[]
}): Promise<{ fileName: string, rows: number }> {
  const customers = await loadAllDriverCustomers(loadPage)
  const sheets = buildDriverSheets(customers, products)
  const XLSX = await import('xlsx')
  const workbook = XLSX.utils.book_new()
  const fileName = driverExportFileName(brandKey, period)

  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(sheets.customers), 'Clientes')

  if (sheets.products) {
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(sheets.products), 'Productos')
  }

  XLSX.writeFile(workbook, fileName)

  return { fileName, rows: customers.length }
}
