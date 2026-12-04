// CU-001B-HOTFIX1: "Descargar Excel" of the tabs Clientes and Productos of the brand page. The server sends the
// columns and EVERY row of the active filter (brandListExport.js; the cost columns are not even sent without cost
// access); this only names the file and writes it with SheetJS, loaded only when the user downloads. The same
// writer serves both tabs.

import type {
  BrandListExportResponse,
} from '../api/brandsTypes'

import {
  buildExportSheet,
} from './exportBrandDetail'

// PRJ-001B: the project analysis (Análisis > Proyectos) downloads its list with this same button and flow.
// PR-001C: Calidad de producto downloads its exceptions with this same button and flow.
export type ListExportKind = 'clientes' | 'productos' | 'proyectos' | 'excepciones'

export const SHEET_NAMES: Record<ListExportKind, string> = {
  clientes: 'Clientes',
  productos: 'Productos',
  proyectos: 'Proyectos',
  excepciones: 'Excepciones',
}

/** What every list export answers: the columns and the rows the server decided, and whether it was cut. */
export interface ListExportPayload {
  columns: BrandListExportResponse['columns']
  rows: BrandListExportResponse['rows']
  truncated?: boolean
  maxRows?: number
}

export const LIST_EXPORT_COST_NOTE =
  'Sin acceso a costos: el archivo no incluye utilidad bruta.'

/** The list was cut at the maximum of rows of the server (the same one as "Exportar detalle"). */
export function listTruncatedNotice(maxRows: number | undefined): string {
  return `La lista superó el máximo de ${maxRows ? maxRows.toLocaleString('es-MX') : 'filas'} filas y se descargó incompleta. Elige un periodo o un filtro más acotado.`
}

/** "clientes-impulsan-UNV-2026-11.xlsx", "productos-por-recuperar-UNV-2026-11.xlsx". */
export function listExportFileName(
  kind: ListExportKind,
  filter: string,
  brandKey: string,
  period: string | null,
): string {
  const safe = (value: string) => value.replace(/[^A-Za-z0-9_-]+/g, '_')

  return `${kind}-${safe(filter)}-${safe(brandKey)}-${period ?? 'sin-periodo'}.xlsx`
}

/** Header row plus one row per customer or product, in the order of the columns the server sent. */
export function buildListSheet(response: Pick<BrandListExportResponse, 'columns' | 'rows'>) {
  return buildExportSheet(response)
}

/** Writes the Excel file in the browser; answers the file name and the rows written. */
export async function downloadBrandList(
  kind: ListExportKind,
  response: BrandListExportResponse,
): Promise<{ fileName: string, rows: number }> {
  const XLSX = await import('xlsx')
  const workbook = XLSX.utils.book_new()
  const fileName = listExportFileName(kind, response.filter, response.brandKey, response.period)

  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(buildListSheet(response)), SHEET_NAMES[kind])
  XLSX.writeFile(workbook, fileName)

  return { fileName, rows: response.rows.length }
}

/** What the button shows after a click. */
export type ListExportOutcome =
  | { status: 'done', fileName: string, rows: number, truncated: boolean, maxRows: number | undefined }
  | { status: 'error', message: string }

/**
 * What the button does: asks the server for the WHOLE list of the active filter, writes the file and tells how many rows
 * it wrote and whether the list was cut at the maximum. A failure is a message, never an exception.
 */
export async function runListExport<T extends ListExportPayload = BrandListExportResponse>(
  kind: ListExportKind,
  load: () => Promise<T>,
  // The default writer is the one of the brand lists (BrandListExportResponse); another list passes its own.
  write: (kind: ListExportKind, response: T) => Promise<{ fileName: string, rows: number }> = downloadBrandList as unknown as (kind: ListExportKind, response: T) => Promise<{ fileName: string, rows: number }>,
): Promise<ListExportOutcome> {
  try {
    const response = await load()
    const written = await write(kind, response)

    return { status: 'done', ...written, truncated: response.truncated === true, maxRows: response.maxRows }
  } catch (error) {
    return { status: 'error', message: error instanceof Error ? error.message : 'No se pudo descargar el Excel.' }
  }
}
