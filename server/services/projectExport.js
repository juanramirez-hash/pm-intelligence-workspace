// PRJ-001: the columns and the rows of "Descargar Excel" of the project analysis module (GET /api/projects/export).
// Pure functions. The rows are the very ones of the table (projectsService.js: loadProjectsModule): the same
// filters, scope and figures, the WHOLE list (not the visible page) up to the maximum of an Excel.
//
// There is no gross profit or cost in a project: every figure is an amount to close or an invoice. Percentages
// travel as ratios (0.25 = 25 %), like the other exports. A missing figure is an empty cell, never 0.

const yes = (flag) => (flag ? 'Sí' : null)
const orNull = (value) => (value === undefined ? null : value)

export const PROJECT_EXPORT_COLUMNS = Object.freeze([
  { key: 'projectId', label: 'Proyecto' },
  { key: 'name', label: 'Nombre' },
  { key: 'customerName', label: 'Cliente' },
  { key: 'primaryBrand', label: 'Marca principal' },
  { key: 'billedBrands', label: 'Marcas facturadas' },
  { key: 'stage', label: 'Etapa' },
  { key: 'bd', label: 'BD' },
  { key: 'pm', label: 'PM' },
  { key: 'executive', label: 'Ejecutivo comercial' },
  { key: 'branch', label: 'Sucursal' },
  { key: 'estimatedBillingDate', label: 'Fecha por facturar' },
  { key: 'estimatedCloseDate', label: 'Fecha de cierre' },
  { key: 'currency', label: 'Moneda' },
  { key: 'amountToClose', label: 'Monto por cerrar' },
  { key: 'exchangeRate', label: 'Tipo de cambio del mes' },
  { key: 'amountToCloseMxn', label: 'Monto por cerrar MXN' },
  { key: 'invoicedAmount', label: 'Monto facturado (reporte)' },
  { key: 'billedPercentage', label: '% facturado' },
  { key: 'stageProbability', label: 'Probabilidad de la etapa' },
  { key: 'weightedMxn', label: 'Ponderado MXN' },
  { key: 'concentrationShare', label: '% del ponderado del mes' },
  { key: 'billedMonthMxn', label: 'Facturado del mes MXN' },
  { key: 'firstBillingDate', label: 'Primera fecha registrada' },
  { key: 'movedDays', label: 'Días recorridos' },
  { key: 'dateChanges', label: 'Cambios de fecha' },
  { key: 'amountChanges', label: 'Cambios de monto' },
  { key: 'overdue', label: 'Fecha vencida' },
  { key: 'movedDate', label: 'Fecha recorrida' },
  { key: 'lowBilled', label: 'Muy poco facturado' },
  { key: 'concentrationAlert', label: 'Alerta de concentración' },
  { key: 'entry', label: 'Entra por' },
  { key: 'month', label: 'Mes' },
  { key: 'cutoff', label: 'Fecha de corte' },
])

/** One row of the file, keyed like PROJECT_EXPORT_COLUMNS. context = { month, cutoff }. */
export function projectExportRow(row, context) {
  return {
    projectId: row.projectId,
    name: orNull(row.name),
    customerName: orNull(row.customerName),
    primaryBrand: row.primaryBrand?.label ?? null,
    billedBrands: row.billedBrands.length > 0 ? row.billedBrands.map((brand) => brand.label).join(', ') : null,
    stage: row.statusLabel ?? row.statusCode,
    bd: orNull(row.bd),
    pm: orNull(row.pm),
    executive: orNull(row.executive),
    branch: orNull(row.branch),
    estimatedBillingDate: orNull(row.estimatedBillingDate),
    estimatedCloseDate: orNull(row.estimatedCloseDate),
    currency: orNull(row.currency),
    amountToClose: orNull(row.amountToClose),
    exchangeRate: orNull(row.exchangeRate),
    amountToCloseMxn: orNull(row.amountToCloseMxn),
    invoicedAmount: orNull(row.invoicedAmount),
    billedPercentage: orNull(row.billedPercentage),
    stageProbability: orNull(row.stageProbability),
    weightedMxn: row.contributes ? orNull(row.weightedMxn) : null,
    concentrationShare: orNull(row.concentrationShare),
    billedMonthMxn: orNull(row.billedMonthMxn),
    firstBillingDate: orNull(row.history?.firstBillingDate),
    movedDays: orNull(row.history?.movedDays),
    dateChanges: row.history?.snapshots > 0 ? row.history.dateChanges : null,
    amountChanges: row.history?.snapshots > 0 ? row.history.amountChanges : null,
    overdue: yes(row.overdue),
    movedDate: yes(row.history?.movedDate),
    lowBilled: yes(row.lowBilled),
    concentrationAlert: yes(row.concentrationAlert),
    entry: row.entry === 'billed' ? 'Marca facturada' : 'Marca principal',
    month: context.month === 'all' ? 'Todos' : context.month,
    cutoff: context.cutoff ?? null,
  }
}
