// PRJ-001B: "Descargar Excel" of the project analysis. The server sends the columns and EVERY row of the filters
// (GET /api/projects/export, up to the maximum of an Excel); this only names the file and writes it with SheetJS,
// loaded only when the user downloads. The button and its flow are the ones of the brand lists (ListExportButton).

import type {
  ProjectsExportResponse,
} from '../api/projectsTypes'

import {
  SHEET_NAMES,
  type ListExportKind,
} from '../../brands/export/exportBrandList'

import {
  buildExportSheet,
} from '../../brands/export/exportBrandDetail'

/** "proyectos-2026-12-corte-2026-12-03.xlsx", "proyectos-todos-los-meses-corte-2026-12-03.xlsx". */
export function projectsFileName(month: string, dataCutoff: string | null): string {
  const part = month === 'all' ? 'todos-los-meses' : month.replace(/[^0-9-]+/g, '') || 'mes'

  return `proyectos-${part}${dataCutoff ? `-corte-${dataCutoff.replace(/[^0-9-]+/g, '')}` : ''}.xlsx`
}

/** Header row plus one row per project, in the order of the columns of the server. */
export const buildProjectsSheet = (response: Pick<ProjectsExportResponse, 'columns' | 'rows'>) => buildExportSheet(response)

/** Writes the Excel file in the browser; answers the file name and the rows written. */
export async function downloadProjects(
  _kind: ListExportKind,
  response: ProjectsExportResponse,
): Promise<{ fileName: string, rows: number }> {
  const XLSX = await import('xlsx')
  const workbook = XLSX.utils.book_new()
  const fileName = projectsFileName(response.month, response.dataCutoff)

  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(buildProjectsSheet(response)), SHEET_NAMES.proyectos)
  XLSX.writeFile(workbook, fileName)

  return { fileName, rows: response.rows.length }
}
