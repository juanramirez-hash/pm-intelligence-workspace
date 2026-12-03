// CU-001B-HOTFIX1: the columns and the rows of "Descargar Excel" of the tabs Clientes and Productos of a brand.
// Pure functions, no database. The server decides what the file has; the browser only writes it.
//
// The rows are the very ones that the page answers (routes/brands.js: loadCustomerTabPage / loadProductTabPage),
// so the file has the columns of the screen and the same figures: the variation is empty before business day 10 of an
// open month (null), a missing stock stays empty (never 0), and without cost access the profit column is not even
// sent (SEC-003D). To the screen columns it adds the key of the customer or the product, the brand, the period and
// the cutoff date, on every row.
//
// Percentages travel as ratios (0.25 = 25 %), like the margin of "Exportar detalle" and the "Crecimiento %" of the
// drivers file.

/** Every row repeats these three: the brand, the period and the date of the data. */
const CONTEXT_COLUMNS = Object.freeze([
  { key: 'brand', label: 'Marca' },
  { key: 'period', label: 'Periodo' },
  { key: 'cutoff', label: 'Fecha de corte' },
])

/** Without cost access the profit is not in the row at all (the column is not sent either): SEC-003D. */
const costVisibleIn = (context) => context.costVisible !== false

const contextCells = (context) => ({
  brand: context.brand ?? null,
  period: context.period ?? null,
  cutoff: context.cutoff ?? null,
})

const orNull = (value) => (value === undefined ? null : value)

/** "IPC-A1 · Cámara bala" (the key alone when the model is the same or missing). */
export function productLabel(code, model) {
  const key = String(code ?? '').trim()
  const name = String(model ?? '').trim()

  if (key && name && name.toUpperCase() !== key.toUpperCase()) {
    return `${key} · ${name}`
  }

  return key || name || null
}

// -- Customers ----------------------------------------------------------------------------

const DRIVER_PRODUCTS = 3

/** The columns of the screen for the filter (+ key, brand, period and cutoff). */
export function customerListColumns(filter, costVisible) {
  let columns

  if (filter === 'por-recuperar') {
    columns = [
      { key: 'customerId', label: 'Clave' },
      { key: 'customerName', label: 'Cliente' },
      { key: 'baseRevenue', label: 'Venta del mes base' },
      { key: 'avgMonthlyRevenue', label: 'Promedio mensual' },
      { key: 'activeMonths', label: 'Meses con venta' },
      { key: 'lastSaleDate', label: 'Última compra' },
    ]
  } else if (filter === 'impulsan') {
    // The columns of the file of "Clientes que impulsan la venta" (MB-004).
    columns = [
      { key: 'customerId', label: 'Clave' },
      { key: 'customerName', label: 'Cliente' },
      { key: 'growth', label: 'Crecimiento' },
      { key: 'revenue', label: 'Venta del periodo' },
      { key: 'previousRevenue', label: 'Periodo anterior' },
      { key: 'profileLabel', label: 'Perfil' },
      { key: 'reason', label: 'Motivo' },
      { key: 'activeMonths', label: 'Meses con compra (de 6 previos)' },
      { key: 'lastPreviousSale', label: 'Última compra previa' },
      { key: 'firstSale', label: 'Primera compra' },
      { key: 'saleTypeLabel', label: 'Tipo de venta' },
      { key: 'documents', label: 'Facturas' },
      { key: 'projects', label: 'Proyectos' },
      { key: 'actionLabel', label: 'Acción' },
      ...Array.from({ length: DRIVER_PRODUCTS }, (_, index) => [
        { key: `product${index + 1}`, label: `Producto ${index + 1}` },
        { key: `productGrowth${index + 1}`, label: `Crecimiento producto ${index + 1}` },
      ]).flat(),
    ]
  } else {
    // activos, suben, bajan.
    columns = [
      { key: 'customerId', label: 'Clave' },
      { key: 'customerName', label: 'Cliente' },
      { key: 'revenue', label: 'Venta' },
      { key: 'previousRevenue', label: 'Periodo anterior' },
      { key: 'variation', label: 'Variación' },
      { key: 'variationPercentage', label: 'Variación %' },
      ...(costVisible ? [{ key: 'grossProfit', label: 'Utilidad bruta' }] : []),
      { key: 'documents', label: 'Documentos' },
      { key: 'lastSaleDate', label: 'Última compra' },
    ]
  }

  return [...columns, ...CONTEXT_COLUMNS]
}

/**
 * One row of the file, keyed like customerListColumns. Missing values stay null (empty cell), never 0.
 * context = { brand, period, cutoff, costVisible }.
 */
export function customerListRow(filter, row, context) {
  if (filter === 'por-recuperar') {
    return {
      customerId: orNull(row.customerId),
      customerName: orNull(row.customerName),
      baseRevenue: orNull(row.baseRevenue),
      avgMonthlyRevenue: orNull(row.avgMonthlyRevenue),
      activeMonths: orNull(row.activeMonths),
      lastSaleDate: orNull(row.lastSaleDate),
      ...contextCells(context),
    }
  }

  if (filter === 'impulsan') {
    const products = Object.fromEntries(
      Array.from({ length: DRIVER_PRODUCTS }, (_, index) => {
        const product = row.products?.[index]

        return [
          [`product${index + 1}`, product ? productLabel(product.itemCode, product.model) : null],
          [`productGrowth${index + 1}`, product ? orNull(product.growth) : null],
        ]
      }).flat(),
    )

    return {
      customerId: orNull(row.customerId),
      customerName: orNull(row.customerName),
      growth: row.growth ?? (typeof row.revenue === 'number' && typeof row.previousRevenue === 'number'
        ? row.revenue - row.previousRevenue
        : null),
      revenue: orNull(row.revenue),
      previousRevenue: orNull(row.previousRevenue),
      profileLabel: orNull(row.profileLabel),
      reason: orNull(row.reason),
      activeMonths: orNull(row.activeMonths),
      lastPreviousSale: orNull(row.lastPreviousSale),
      firstSale: orNull(row.firstSale),
      saleTypeLabel: orNull(row.saleTypeLabel),
      documents: orNull(row.documents),
      projects: Array.isArray(row.projects) && row.projects.length > 0 ? row.projects.join(', ') : null,
      actionLabel: orNull(row.actionLabel),
      ...products,
      ...contextCells(context),
    }
  }

  return {
    customerId: orNull(row.customerId),
    customerName: orNull(row.customerName),
    revenue: orNull(row.revenue),
    previousRevenue: orNull(row.previousRevenue),
    variation: orNull(row.variation),
    variationPercentage: orNull(row.variationPercentage),
    ...(costVisibleIn(context) ? { grossProfit: orNull(row.grossProfit) } : {}),
    documents: orNull(row.documents),
    lastSaleDate: orNull(row.lastSaleDate),
    ...contextCells(context),
  }
}

// -- Products -----------------------------------------------------------------------------

const STOCK_COLUMNS = Object.freeze([
  { key: 'onHand', label: 'Existencia' },
  { key: 'pendingReceiptUnits', label: 'Por recibir' },
  { key: 'catalogStatus', label: 'Estatus de catálogo' },
])

export function productListColumns(filter, costVisible) {
  const key = [
    { key: 'itemCode', label: 'Clave' },
    { key: 'model', label: 'Modelo' },
  ]
  let columns

  if (filter === 'por-recuperar') {
    columns = [
      ...key,
      { key: 'baseRevenue', label: 'Venta del mes base' },
      { key: 'baseQuantity', label: 'Unidades base' },
      ...STOCK_COLUMNS,
    ]
  } else if (filter === 'agotados') {
    columns = [
      ...key,
      ...STOCK_COLUMNS,
      { key: 'avgMonthlyUnits', label: 'Promedio mensual' },
      { key: 'lastSaleDate', label: 'Última venta' },
    ]
  } else {
    // vendidos.
    columns = [
      ...key,
      { key: 'quantity', label: 'Unidades' },
      { key: 'revenue', label: 'Venta' },
      { key: 'previousRevenue', label: 'Periodo anterior' },
      { key: 'variationPercentage', label: 'Variación %' },
      ...(costVisible ? [{ key: 'grossProfit', label: 'Utilidad bruta' }] : []),
      ...STOCK_COLUMNS,
    ]
  }

  return [...columns, ...CONTEXT_COLUMNS]
}

export function productListRow(filter, row, context) {
  const base = {
    itemCode: row.itemCode ?? row.itemKey ?? null,
    model: orNull(row.model),
  }
  const stock = {
    onHand: orNull(row.onHand),
    pendingReceiptUnits: orNull(row.pendingReceiptUnits),
    catalogStatus: orNull(row.catalogStatus),
  }

  if (filter === 'por-recuperar') {
    return {
      ...base,
      baseRevenue: orNull(row.baseRevenue),
      baseQuantity: orNull(row.baseQuantity),
      ...stock,
      ...contextCells(context),
    }
  }

  if (filter === 'agotados') {
    return {
      ...base,
      ...stock,
      avgMonthlyUnits: orNull(row.avgMonthlyUnits),
      lastSaleDate: orNull(row.lastSaleDate),
      ...contextCells(context),
    }
  }

  return {
    ...base,
    quantity: orNull(row.quantity),
    revenue: orNull(row.revenue),
    previousRevenue: orNull(row.previousRevenue),
    variationPercentage: orNull(row.variationPercentage),
    ...(costVisibleIn(context) ? { grossProfit: orNull(row.grossProfit) } : {}),
    ...stock,
    ...contextCells(context),
  }
}
