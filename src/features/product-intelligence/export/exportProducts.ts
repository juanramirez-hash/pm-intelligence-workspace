// PR-001B: "Descargar Excel" of the Productos directory. The server sends the columns and EVERY row of the active filters
// (GET /api/products/export, up to the maximum of an Excel); this only names the file and writes it with SheetJS, loaded only when
// the user downloads. The button and its flow are the ones of the brand lists (ListExportButton).

import type {
  ProductsExportResponse,
} from '../api/productsTypes'

import {
  SHEET_NAMES,
  type ListExportKind,
} from '../../brands/export/exportBrandList'

import {
  buildExportSheet,
} from '../../brands/export/exportBrandDetail'

/** "productos-2026-12-corte-2026-12-03.xlsx". */
export function productsFileName(period: string | null, dataCutoff: string | null): string {
  const part = period ? period.replace(/[^0-9-]+/g, '') || 'periodo' : 'sin-periodo'

  return `productos-${part}${dataCutoff ? `-corte-${dataCutoff.replace(/[^0-9-]+/g, '')}` : ''}.xlsx`
}

/** Header row plus one row per product, in the order of the columns of the server. */
export const buildProductsSheet = (response: Pick<ProductsExportResponse, 'columns' | 'rows'>) =>
  buildExportSheet(response as Parameters<typeof buildExportSheet>[0])

/** Writes the Excel file in the browser; answers the file name and the rows written. */
export async function downloadProducts(
  _kind: ListExportKind,
  response: ProductsExportResponse,
): Promise<{ fileName: string, rows: number }> {
  const XLSX = await import('xlsx')
  const workbook = XLSX.utils.book_new()
  const fileName = productsFileName(response.period, response.dataCutoff)

  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(buildProductsSheet(response)), SHEET_NAMES.productos)
  XLSX.writeFile(workbook, fileName)

  return { fileName, rows: response.rows.length }
}
