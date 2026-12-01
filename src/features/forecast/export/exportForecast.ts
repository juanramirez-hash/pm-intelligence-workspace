// MB-002: the single "Exportar" of /forecast: an Excel file with two sheets,
// "Por marca" and "Proyectos". It is built from the response already on the
// screen (no extra call). Cost rules: gross profit is exported only for the
// brands the user may see; a hidden one is an empty cell (never 0), and without
// any visible brand the columns are left out. SheetJS loads only on export.

import type {
  ForecastBrand,
  ForecastProject,
  ForecastResponse,
} from '../api/forecastTypes'

import {
  CLOSE_LABEL,
  COST_HIDDEN_PORTFOLIO_NOTE,
  confidenceLabel,
  contributionLabel,
  exportFileName,
} from '../format/forecastFormat'

type Cell = string | number | null

const money = (value: number | null | undefined): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : null

const ratio = (value: number | null | undefined): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 10_000) / 10_000 : null

export const EXPORT_COST_NOTE = COST_HIDDEN_PORTFOLIO_NOTE

/** Sheet "Por marca": one row per brand, in the order of the screen. */
export function buildBrandsSheet(brands: readonly ForecastBrand[]): Cell[][] {
  const withCosts = brands.some((brand) => !brand.costHidden)
  const header: Cell[] = [
    'Marca',
    'Cuota',
    'Venta real',
    'Venta sin proyectos',
    'Proyectos facturados',
    'Ritmo diario sin proyectos',
    'Ritmo restante',
    'Proyectos 05–06 ponderados',
    CLOSE_LABEL,
    'Escenario conservador',
    'Escenario acelerado',
    'Cumplimiento',
    'Brecha',
    'Venta diaria necesaria',
    'Confianza',
    'Agotados con demanda',
    ...(withCosts ? ['Utilidad bruta real', 'Utilidad bruta proyectada'] : []),
  ]
  const rows = brands.map((brand): Cell[] => [
    brand.brandLabel,
    money(brand.target),
    money(brand.revenue),
    money(brand.transactional),
    money(brand.project),
    money(brand.dailyPace),
    money(brand.paceRemaining),
    money(brand.pipelineWeighted),
    money(brand.close),
    money(brand.scenarios.conservative.revenue),
    money(brand.scenarios.accelerated.revenue),
    ratio(brand.attainment),
    money(brand.gap),
    money(brand.neededDaily),
    confidenceLabel(brand.confidence.level),
    brand.outOfStockWithDemand,
    ...(withCosts
      ? [
        brand.costHidden ? null : money(brand.grossProfit?.actual),
        brand.costHidden ? null : money(brand.grossProfit?.projected),
      ]
      : []),
  ])
  const notes: Cell[][] = brands.some((brand) => brand.costHidden)
    ? [[], [EXPORT_COST_NOTE]]
    : []

  return [header, ...rows, ...notes]
}

/** Sheet "Proyectos": the 05–06 that enter the close and the 03–04 opportunity. */
export function buildProjectsSheet(
  projects: { included: readonly ForecastProject[], opportunity: readonly ForecastProject[] },
): Cell[][] {
  const header: Cell[] = [
    'Grupo',
    'Proyecto',
    'Nombre',
    'Marca',
    'Cliente',
    'Etapa',
    'Fecha estimada',
    'Moneda',
    'Monto por cerrar',
    'Tipo de cambio',
    'Monto por cerrar (MXN)',
    'Facturado después de la carga (MXN)',
    'Por facturar (MXN)',
    'Probabilidad de la etapa',
    'Probabilidad de cierre del archivo',
    'Ponderado (MXN)',
    'Estado',
  ]
  const row = (group: string, project: ForecastProject): Cell[] => [
    group,
    project.projectId,
    project.name,
    project.brandLabel ?? 'Sin marca',
    project.customerName,
    project.statusLabel ?? project.statusCode,
    project.estimatedBillingDate,
    project.currency,
    money(project.amountToClose),
    project.exchangeRate,
    money(project.amountMxn),
    money(project.billedAfterImportMxn),
    money(project.netMxn),
    ratio(project.stageProbability),
    ratio(project.closingProbability),
    money(project.weightedMxn),
    contributionLabel(project.contribution),
  ]

  return [
    header,
    ...projects.included.map((project) => row('Entra al cierre (05–06)', project)),
    ...projects.opportunity.map((project) => row('Oportunidad (03–04)', project)),
  ]
}

/** Both sheets, named as the file shows them. */
export function buildForecastWorkbook(response: ForecastResponse): Array<{ name: string, rows: Cell[][] }> {
  return [
    { name: 'Por marca', rows: buildBrandsSheet(response.brands) },
    {
      name: 'Proyectos',
      rows: buildProjectsSheet(response.projects ?? { included: [], opportunity: [] }),
    },
  ]
}

/** Writes the Excel file in the browser. */
export async function downloadForecast(response: ForecastResponse): Promise<string> {
  const XLSX = await import('xlsx')
  const workbook = XLSX.utils.book_new()
  const fileName = exportFileName(response.view, response.period)

  for (const sheet of buildForecastWorkbook(response)) {
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(sheet.rows), sheet.name)
  }

  XLSX.writeFile(workbook, fileName)

  return fileName
}
