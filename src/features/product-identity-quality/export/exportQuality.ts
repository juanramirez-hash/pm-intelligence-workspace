// PR-001C: "Descargar Excel" of the exceptions of Calidad de producto. The server sends the columns and EVERY exception of the active filter
// (GET /api/data-quality/products/export, up to the maximum of an Excel); "Gross Profit" is only in the columns with cost access (SEC-003D), so
// this never writes a 0 in its place. This only names the file and writes it with SheetJS, loaded only when the user downloads.

import type {
  QualityExportResponse,
} from '../api/qualityTypes'

import {
  SHEET_NAMES,
  type ListExportKind,
} from '../../brands/export/exportBrandList'

import {
  buildExportSheet,
} from '../../brands/export/exportBrandDetail'

/** "calidad-producto-excepciones-todas.xlsx", "calidad-producto-excepciones-ambiguous_name.xlsx". */
export function qualityFileName(reason: string): string {
  return `calidad-producto-excepciones-${reason ? reason.replace(/[^A-Za-z0-9_-]+/g, '_') : 'todas'}.xlsx`
}

/** Header row plus one row per exception, in the order of the columns of the server. */
export const buildQualitySheet = (response: Pick<QualityExportResponse, 'columns' | 'rows'>) =>
  buildExportSheet(response as Parameters<typeof buildExportSheet>[0])

/** Writes the Excel file in the browser; answers the file name and the rows written. */
export async function downloadQuality(
  _kind: ListExportKind,
  response: QualityExportResponse,
): Promise<{ fileName: string, rows: number }> {
  const XLSX = await import('xlsx')
  const workbook = XLSX.utils.book_new()
  const fileName = qualityFileName(response.reason)

  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(buildQualitySheet(response)), SHEET_NAMES.excepciones)
  XLSX.writeFile(workbook, fileName)

  return { fileName, rows: response.rows.length }
}
