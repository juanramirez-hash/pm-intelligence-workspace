// PR-001A: the columns and the rows of "Descargar Excel" of the Productos directory. Pure functions, no database. The
// server decides what the file has; the browser only writes it (the mechanism of the brand tabs and of Proyectos).
//
// The rows are the very ones that the table answers (productsService.loadProductDirectory), so the file has the columns
// of the screen and the same figures: the variation is empty before business day 10 of an open month (null), a missing
// stock stays empty (never 0) and the directory has no profit at all (nothing to hide: SEC-003D does not apply). To the
// screen columns it adds the period and the cutoff date on every row. Percentages travel as ratios (0.25 = 25 %).

export const PRODUCT_EXPORT_COLUMNS = Object.freeze([
  { key: 'itemCode', label: 'Clave' },
  { key: 'model', label: 'Modelo' },
  { key: 'brand', label: 'Marca' },
  { key: 'commercialStatus', label: 'Estatus A–E' },
  { key: 'state', label: 'Estado' },
  { key: 'reason', label: 'Motivo' },
  { key: 'available', label: 'Disponible' },
  { key: 'projectsOnHand', label: 'Almacén de proyectos' },
  { key: 'pendingReceiptUnits', label: 'Por recibir' },
  { key: 'coverageDays', label: 'Cobertura (días)' },
  { key: 'revenue', label: 'Venta' },
  { key: 'previousRevenue', label: 'Periodo anterior' },
  { key: 'variationPercentage', label: 'Variación %' },
  { key: 'customers', label: 'Clientes' },
  { key: 'lastSaleDate', label: 'Última venta' },
  { key: 'period', label: 'Periodo' },
  { key: 'cutoff', label: 'Fecha de corte' },
])

const orNull = (value) => (value === undefined ? null : value)

/** One row of the file from one row of the table. `context` = { period, cutoff }. */
export function productExportRow(row, context) {
  return {
    itemCode: row.itemCode ?? row.itemKey ?? null,
    model: orNull(row.model),
    brand: row.brandLabel ?? row.brandKey ?? null,
    commercialStatus: orNull(row.commercialStatus),
    state: row.state?.label ?? null,
    reason: row.attention?.label ?? null,
    available: orNull(row.available),
    projectsOnHand: orNull(row.projectsOnHand),
    pendingReceiptUnits: orNull(row.pendingReceiptUnits),
    coverageDays: orNull(row.coverageDays),
    revenue: orNull(row.revenue),
    previousRevenue: orNull(row.previousRevenue),
    variationPercentage: orNull(row.variationPercentage),
    customers: orNull(row.customers),
    lastSaleDate: orNull(row.lastSaleDate),
    period: context.period ?? null,
    cutoff: context.cutoff ?? null,
  }
}
