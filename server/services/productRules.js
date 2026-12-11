// PR-001A: the rules of "Productos" in ONE place (the server). Pure functions, no database.
//
// Nothing is written twice: the availability of Mi día (de línea, existencia 0 with demand in the last 3 months,
// coverage of 30 days or less: myDayAvailabilityRules.buildStockAlerts / itemSales), the decline of the brand pages
// (-15 %, from business day 10 of an open month), "por recuperar" (bought in the base month and nothing in the 2
// complete months after it), the exclusions 044/045, the comparable window with the calendar (CAL-001), the
// minimum listed amount, the page size and the Excel limit are the ones that already exist.
//
// Decided for Productos (PR-001, Juan, dec 2026):
//   - the state of a product: Nuevo = commercial status E of the Product Master; Activo = a sale in the last 2
//     months (the period and the one before); Dormido = 2 months or more without a sale. The A-E status is shown
//     apart, as it comes from the master;
//   - the universe of the directory: the products with a sale in the last 12 months (in the brands of the view) plus
//     every article with stock in the last inventory load, even if it did not sell;
//   - the concentration in a customer uses the REAL sale of each customer: one alert when a customer weighs 50 % or more
//     of the 12-month sale of the product (PRODUCT_RULES.concentrationShare);
//   - the warehouse "002 CDMX : PROYECTOS" is shown apart: the commercial stock and the coverage do not count it. It is ONE
//     rule for Mi día, the brand pages and Productos (myDayAvailabilityService reads the stock);
//   - the status E of the master is Nuevo ALWAYS, even without a sale in the last 2 months (PR-001A-HOTFIX1);
//   - the decline needs a fall of at least the minimum listed amount ($1,000), as in Clientes (PR-001A-HOTFIX1).
//
// The identity of the product (which sales lines are ONE product) is the cascade of the browser (Name -> code -> brand +
// model against the master, with the master brand; unlisted names stay per brand) that salesAnalyticsService already has in
// SQL (migration 035): productsService reads through it, there is no other copy.
//
// The salud 0-100, the fixed probabilities, the BCG, the adoption and the Product Radar of the browser are retired:
// they are not rules here.
//
// The profit does not appear in the directory. The ficha carries it only when the user has cost access to every
// brand of the month (SEC-003D); that rule is applied where the profit is read (productsService.js).

import {
  BRAND_RULES,
} from './brandRules.js'

import {
  BRAND_INTELLIGENCE_RULES,
} from './brandIntelligenceRules.js'

import {
  MY_DAY_AVAILABILITY_RULES,
  buildStockAlerts,
  isProjectsWarehouse,
  itemSales,
  projectsWarehouseKeys,
  resolveSalesWindow,
} from './myDayAvailabilityRules.js'

import {
  MY_DAY_RULES,
} from './myDayRules.js'

import {
  customerWindows,
  daysBetween,
  pmAssignment,
  shownVariation,
  variationOf,
} from './customerRules.js'

import {
  shiftMonth,
} from './metricPeriods.js'

import {
  normalizeSearchValue,
} from './globalSearchService.js'

export const PRODUCT_RULES = Object.freeze({
  version: 'productos-v1',
  // Dormido = this many months or more without a sale (the period counts as the first month).
  dormantMonths: 2,
  // Nuevo = this status of the Product Master.
  newCommercialStatus: 'E',
  commercialStatuses: Object.freeze(['A', 'B', 'C', 'D', 'E']),
  topProducts: 10,
  topCustomers: 10,
  lostCustomersListed: 10,
  universeMonths: 12,
  yearMonths: 12,
  seriesMonths: 24,
  // One customer weighing this share of the 12-month sale of the product is a concentration.
  concentrationShare: 0.5,
  // The warehouse apart (the importer's alias is PROYECTOS; the NetSuite name is kept as well): the rule of Mi día.
  projectsWarehouse: MY_DAY_AVAILABILITY_RULES.projectsWarehouse,
  // Reused.
  declineThreshold: MY_DAY_RULES.attentionDeclineThreshold,
  growthThreshold: Math.abs(MY_DAY_RULES.attentionDeclineThreshold),
  minimumListedAmount: BRAND_INTELLIGENCE_RULES.minimumListedAmount,
  lowStockCoverageDays: MY_DAY_AVAILABILITY_RULES.lowStockCoverageDays,
  demandWindowMonths: MY_DAY_AVAILABILITY_RULES.salesWindowMonths,
  catalogStatus: MY_DAY_AVAILABILITY_RULES.catalogStatus,
  lostCustomers: MY_DAY_RULES.lostCustomers,
  minBusinessDaysForDecline: BRAND_RULES.minBusinessDaysForDecline,
  pageLimit: BRAND_RULES.pageLimit,
  exportMaxRows: BRAND_RULES.exportMaxRows,
  // The first reason that applies is the "motivo" of the row.
  attentionPrecedence: Object.freeze(['out_of_stock', 'low_stock', 'decline', 'to_recover']),
  sorts: Object.freeze(['revenue', 'growth', 'decline', 'coverage', 'last-sale', 'name']),
  filters: Object.freeze(['all', 'attention']),
  ruleCodes: Object.freeze({
    outOfStock: 'product.out-of-stock',
    lowStock: 'product.low-stock',
    decline: 'product.decline',
    lostCustomers: 'product.lost-customers',
    concentration: 'product.concentration',
    growth: 'product.growth',
  }),
  // The horizon of the action that "Crear acción" sends to the PM of the brand.
  horizons: Object.freeze({
    outOfStock: 'immediate',
    lowStock: 'short',
    decline: 'immediate',
    lostCustomers: 'short',
    concentration: 'medium',
    growth: 'medium',
  }),
  notes: Object.freeze({
    identity:
      'Producto = la conciliación de las ventas con el Product Master: Name, luego código, luego marca + modelo (la misma regla que el modelo del navegador y Sales Analytics). Lo que coincide toma la marca, el modelo y el estatus del maestro; lo que no está en el maestro se agrupa por Name + la marca de la línea y nunca junta marcas distintas (clave SALES::marca::nombre); lo ambiguo queda aparte (AMBIGUOUS::).',
    total:
      'El total del periodo es TODA la venta de la vista, la misma que Marcas (Mes equivalente, Todas o Mis marcas), no solo la de los productos de la tabla. Se reparte en: productos de la tabla, "Ajustes y notas de crédito fuera del directorio" (artículos sin venta positiva en 12 meses ni existencia) y "Ventas sin artículo" (líneas sin nombre, código ni modelo, o sin marca; solo se muestra si es distinta de $0). Nada se pierde.',
    state:
      'Estado: Nuevo = estatus comercial E del Product Master, siempre (aunque no tenga venta en 2 meses); Activo = venta en los últimos 2 meses (el periodo y el anterior); Dormido = 2 meses o más sin venta. El estatus A–E se muestra aparte, como viene del maestro.',
    universe:
      'Productos con venta (una línea de factura con importe positivo) en los últimos 12 meses, el periodo incluido, en las marcas de la vista, más todo artículo con existencia en la última carga de inventario, aunque no haya vendido.',
    available:
      'Disponible = existencia EN MANO de todas las sucursales de la última carga de inventario MENOS el almacén de PROYECTOS, que se muestra aparte. Es la cantidad con la que se juzga agotado y por agotarse. "Sin disponible para vender" es otra cosa: con existencia en mano y disponible (en mano menos comprometido) de 0 o menos. Sin registro del artículo en el inventario es "—", nunca 0.',
    coverage:
      'Cobertura (días) = disponible comercial ÷ venta diaria de los últimos 3 meses al corte (la regla de Mi día). Sin venta o sin existencia es "—".',
    attention:
      'Requieren atención (el primer motivo que aplique): agotado con demanda (de línea clase A–D, con registro en el maestro, sin inactivos para compras ni bloqueados para solicitudes de compra, existencia en mano comercial 0 y venta en los últimos 3 meses), por agotarse (de línea, cobertura de 30 días o menos), caída (−15 % o peor contra la ventana comparable y una caída de al menos $1,000, desde el día hábil 10 de un mes abierto) o clientes por recuperar (compraban el producto en el mes base y no en los 2 meses completos siguientes, con una venta base de al menos $1,000 por cliente; sin fabricantes ni cuentas genéricas).',
    concentration:
      'Concentración Top 10 = venta de los 10 productos con más venta del periodo entre la venta de todos los productos del periodo. La alerta de concentración en un cliente es otra cosa: un cliente con 50 % o más de la venta de 12 meses del producto.',
    year:
      '12 meses cerrados, para los principales clientes y la concentración en un cliente; la serie de 24 meses sí incluye el mes abierto.',
  }),
})

export const PRODUCT_STATE_LABELS = Object.freeze({
  new: 'Nuevo',
  active: 'Activo',
  dormant: 'Dormido',
})

/**
 * The labels of what the total has besides the products of the table (PR-001A-HOTFIX2, Juan): the articles that are not in the directory
 * (no positive sale in 12 months and no stock) are "adjustments and credit notes"; the lines that cannot be an article are "sales without
 * article", shown only when it is not $0. Both are part of the total, never lost.
 */
export const ADJUSTMENTS_LABEL = 'Ajustes y notas de crédito fuera del directorio'
export const WITHOUT_PRODUCT_LABEL = 'Ventas sin artículo'

export const ATTENTION_LABELS = Object.freeze({
  out_of_stock: 'Agotado con demanda',
  low_stock: 'Por agotarse',
  decline: 'Caída',
  to_recover: 'Clientes por recuperar',
})

export const COMMERCIAL_STATUS_LABELS = Object.freeze({
  A: 'A · Alta penetración',
  B: 'B · Buena penetración',
  C: 'C · Baja penetración',
  D: 'D · Muy baja penetración',
  E: 'E · Producto nuevo',
})

// -- Windows --------------------------------------------------------------------------------

/**
 * Every window of a period for the directory and the ficha: the ones of Clientes (the period and its comparable
 * window with the calendar, "por recuperar", the 12-month universe, 12 closed months against the 12 before and the
 * 24-month series) and the 3 months of demand that Mi día uses (from the cutoff, not from the period: the stock is
 * the latest load).
 */
export function productWindows(period, cutoff, calendar) {
  return {
    ...customerWindows(period, cutoff, calendar),
    demand: resolveSalesWindow(cutoff),
  }
}

/** Whole months from one YYYY-MM to another (negative when the second is earlier). */
export function monthsBetween(from, to) {
  const [fromYear, fromMonth] = from.split('-').map(Number)
  const [toYear, toMonth] = to.split('-').map(Number)

  return (toYear * 12 + toMonth) - (fromYear * 12 + fromMonth)
}

/** The 24 months of the series, oldest first. */
export function seriesPeriods(period) {
  return Array.from(
    { length: PRODUCT_RULES.seriesMonths },
    (_, index) => shiftMonth(period, index - (PRODUCT_RULES.seriesMonths - 1)),
  )
}

// -- State, availability and attention ------------------------------------------------------------

/**
 * Nuevo, Activo or Dormido, in that order of precedence. lastSaleDate: the last sale up to the end of the period
 * (a line with a positive amount). Without a sale it is Dormido (unless it is Nuevo: the status E is Nuevo ALWAYS).
 */
export function productState({ commercialStatus, lastSaleDate, period }) {
  if (commercialStatus === PRODUCT_RULES.newCommercialStatus) {
    return 'new'
  }

  if (!lastSaleDate) {
    return 'dormant'
  }

  return monthsBetween(lastSaleDate.slice(0, 7), period) < PRODUCT_RULES.dormantMonths ? 'active' : 'dormant'
}

const round = (value, decimals) => {
  const factor = 10 ** decimals

  return Math.round(value * factor) / factor
}

/**
 * The availability of every article of the latest inventory, with the rules of Mi día (buildStockAlerts and
 * itemSales are the ones of the stock alerts: only DE LINEA articles, out of stock = existence 0, low stock =
 * coverage of 30 days or less, net units <= 0 is no sale). The existence is the COMMERCIAL one (the warehouse of the
 * projects is not counted).
 *
 * @param {Array<{ itemKey: string, itemCode: string, brandKey: string | null, inventory: object | null,
 *   demandUnits: number, lastSaleDate: string | null }>} facts
 * @returns {Map<string, { kind: 'out-of-stock' | 'low-stock' | null, hasDemand: boolean, coverageDays: number | null,
 *   avgDailyUnits: number, avgMonthlyUnits: number, netUnits: number }>}
 */
export function availabilityByItem(facts, window, cutoff) {
  const stocked = facts.filter((fact) => fact.inventory)
  const { outOfStock, lowStock, noAvailable } = buildStockAlerts({
    items: stocked.map((fact) => ({
      itemKey: fact.itemKey,
      itemCode: fact.itemCode,
      brand: fact.brandLabel ?? null,
      brandKey: fact.brandKey,
      catalogStatus: fact.inventory.catalogStatus,
      onHand: fact.inventory.onHand,
      pendingReceiptUnits: fact.inventory.pendingReceiptUnits,
      lastSaleDate: fact.lastSaleDate,
      positions: fact.inventory.positions ?? null,
      availableOnHand: fact.inventory.availableOnHand ?? null,
      stockRule: fact.inventory.stockRule,
    })),
    salesByItem: new Map(stocked.map((fact) => [fact.itemKey, fact.demandUnits ?? 0])),
    linesByItem: new Map(),
    window,
    cutoff,
  })
  const outOfStockKeys = new Set(outOfStock.map((row) => row.itemKey))
  const lowStockKeys = new Set(lowStock.map((row) => row.itemKey))
  const noAvailableKeys = new Set(noAvailable.map((row) => row.itemKey))
  const result = new Map()

  for (const fact of stocked) {
    const sales = itemSales(fact.demandUnits ?? 0, window)
    const onHand = fact.inventory.onHand
    const kind = outOfStockKeys.has(fact.itemKey)
      ? 'out-of-stock'
      : lowStockKeys.has(fact.itemKey) ? 'low-stock' : null

    result.set(fact.itemKey, {
      kind,
      // IC-001A: on hand > 0 and available <= 0 (all committed). Apart from "agotado"; it does not change the kind.
      noAvailable: noAvailableKeys.has(fact.itemKey),
      hasDemand: sales.hasSales,
      coverageDays: sales.hasSales && onHand > 0 ? round(onHand / sales.avgDailyUnits, 1) : null,
      avgDailyUnits: round(sales.avgDailyUnits, 4),
      avgMonthlyUnits: sales.avgMonthlyUnits,
      netUnits: sales.netUnits,
    })
  }

  return result
}

/**
 * The reason of attention, or null. The first that applies: agotado con demanda, por agotarse, caída (-15 % or worse
 * against the comparable window AND a fall of at least the minimum listed amount, once it can be judged: business day 10
 * of an open month) or clientes por recuperar
 * (at least one customer with a base sale of the minimum amount, computed by the read).
 */
export function attentionOf({
  availabilityKind = null,
  hasDemand = false,
  revenue,
  previousRevenue,
  declineEvaluable,
  lostCustomers = 0,
}) {
  if (availabilityKind === 'out-of-stock' && hasDemand) {
    return 'out_of_stock'
  }

  if (availabilityKind === 'low-stock') {
    return 'low_stock'
  }

  if (
    declineEvaluable &&
    previousRevenue > 0 &&
    revenue - previousRevenue <= PRODUCT_RULES.declineThreshold * previousRevenue &&
    previousRevenue - revenue >= PRODUCT_RULES.minimumListedAmount
  ) {
    return 'decline'
  }

  if (lostCustomers > 0) {
    return 'to_recover'
  }

  return null
}

/** The short text that explains the reason in the table (the figures are in their own columns). */
export function attentionDetail(code, row) {
  if (code === 'out_of_stock') {
    return `Vende ${row.avgMonthlyUnits} pzas al mes y no hay existencia comercial`
  }

  if (code === 'low_stock') {
    return `Cobertura de ${row.coverageDays} días`
  }

  if (code === 'decline') {
    return `Venta ${(row.variationPercentage * 100).toFixed(1)} % contra el periodo comparable`
  }

  if (code === 'to_recover') {
    return `${row.lostCustomers} ${row.lostCustomers === 1 ? 'cliente dejó' : 'clientes dejaron'} de comprarlo`
  }

  return null
}

// -- Total of the period ---------------------------------------------------------------------

/** Two decimals, and no "-0": the amounts of the total are money. */
const money = (value) => {
  const rounded = Math.round(value * 100) / 100

  return Object.is(rounded, -0) || Math.abs(rounded) < 0.005 ? 0 : rounded
}

/**
 * The total of the period is ALL the sales of the view (the rule of Marcas: the revenue of every line of the window, with or
 * without product). It is split into what the directory shows and what it does not, so the figures add up and nothing is
 * lost (PR-001A-HOTFIX2, Juan):
 *   - listed: the products of the directory (the universe of the table);
 *   - unlisted: "Ajustes y notas de crédito fuera del directorio": articles that are not in the directory (no positive sale in 12
 *     months and no stock);
 *   - withoutProduct: "Ventas sin artículo": lines that cannot be a product (no name, code nor model, or no brand); `visible` only
 *     when it is not $0.
 * otherSales.revenue = unlisted + withoutProduct (everything the table does not show).
 *
 * @param {{ total: number, previousTotal: number, listed: number, previousListed: number,
 *   unlisted: number, previousUnlisted: number, unlistedProducts?: number }} input
 */
export function buildSalesTotals({ total, previousTotal, listed, previousListed, unlisted, previousUnlisted, unlistedProducts = 0 }) {
  const withoutProduct = total - listed - unlisted
  const previousWithoutProduct = previousTotal - previousListed - previousUnlisted

  return {
    revenue: money(total),
    previousRevenue: money(previousTotal),
    listed: { revenue: money(listed), previousRevenue: money(previousListed) },
    otherSales: {
      revenue: money(unlisted + withoutProduct),
      previousRevenue: money(previousUnlisted + previousWithoutProduct),
      unlisted: { label: ADJUSTMENTS_LABEL, revenue: money(unlisted), previousRevenue: money(previousUnlisted), products: unlistedProducts },
      withoutProduct: {
        label: WITHOUT_PRODUCT_LABEL,
        revenue: money(withoutProduct),
        previousRevenue: money(previousWithoutProduct),
        // The label is only shown when there is something: $0 in both windows is nothing to tell.
        visible: money(withoutProduct) !== 0 || money(previousWithoutProduct) !== 0,
      },
    },
  }
}

// -- Directory ------------------------------------------------------------------------------

const comparators = {
  revenue: (a, b) => b.revenue - a.revenue,
  // The order uses the real difference (rawVariation) even when the variation shown is "—".
  growth: (a, b) => b.rawVariation - a.rawVariation,
  decline: (a, b) => a.rawVariation - b.rawVariation,
  // Lowest coverage first.
  coverage: (a, b) => (a.coverageDays ?? Infinity) - (b.coverageDays ?? Infinity),
  'last-sale': (a, b) => (b.lastSaleDate ?? '').localeCompare(a.lastSaleDate ?? ''),
  name: (a, b) => a.itemCode.localeCompare(b.itemCode),
}

const matches = (row, normalizedQuery) =>
  normalizedQuery === '' ||
  normalizeSearchValue(row.itemCode).includes(normalizedQuery) ||
  normalizeSearchValue(row.model).includes(normalizedQuery) ||
  normalizeSearchValue(row.description).includes(normalizedQuery)

const countBy = (list, pick, keys) =>
  Object.fromEntries(keys.map((key) => [key, list.filter((item) => pick(item) === key).length]))

/**
 * The rows of the directory from the facts of every article of the universe (one row each).
 *
 * @param {Array<{ itemKey: string, itemCode: string, model: string | null, description: string | null,
 *   brandKey: string | null, brandLabel?: string | null, commercialStatus: string | null,
 *   revenue: number, previousRevenue: number, currentRows: number, previousRows: number, customers: number,
 *   quantity: number, lastSaleDate: string | null, demandUnits: number, lostCustomers: number,
 *   inventory: null | { catalogStatus: string | null, onHand: number, projectsOnHand: number,
 *     pendingReceiptUnits: number, positions?: number | null } }>} facts
 */
export function buildDirectoryRows(facts, { windows, declineEvaluable }) {
  const availability = availabilityByItem(facts, windows.demand, windows.demand?.to ?? windows.referenceDate)

  return facts.map((fact) => {
    const stock = availability.get(fact.itemKey) ?? null
    const state = productState({
      commercialStatus: fact.commercialStatus,
      lastSaleDate: fact.lastSaleDate,
      period: windows.period,
    })
    const attention = attentionOf({
      availabilityKind: stock?.kind ?? null,
      hasDemand: stock?.hasDemand ?? false,
      revenue: fact.revenue,
      previousRevenue: fact.previousRevenue,
      declineEvaluable,
      lostCustomers: fact.lostCustomers,
    })
    const { variation, variationPercentage: percentage } = shownVariation(fact.revenue, fact.previousRevenue, declineEvaluable)
    const row = {
      itemKey: fact.itemKey,
      itemCode: fact.itemCode,
      model: fact.model ?? null,
      description: fact.description ?? null,
      brandKey: fact.brandKey,
      brandLabel: fact.brandLabel ?? fact.brandKey,
      commercialStatus: fact.commercialStatus,
      commercialStatusLabel: fact.commercialStatus ? COMMERCIAL_STATUS_LABELS[fact.commercialStatus] ?? fact.commercialStatus : null,
      state: { code: state, label: PRODUCT_STATE_LABELS[state] },
      catalogStatus: fact.inventory?.catalogStatus ?? null,
      // Missing is "—" (null), never 0: an article that is not in the latest inventory has no stock figure.
      available: fact.inventory ? fact.inventory.onHand : null,
      projectsOnHand: fact.inventory ? fact.inventory.projectsOnHand : null,
      pendingReceiptUnits: fact.inventory ? fact.inventory.pendingReceiptUnits : null,
      coverageDays: stock?.coverageDays ?? null,
      avgMonthlyUnits: stock?.avgMonthlyUnits ?? null,
      revenue: fact.revenue,
      previousRevenue: fact.previousRevenue,
      variation,
      variationPercentage: percentage,
      rawVariation: fact.revenue - fact.previousRevenue,
      customers: fact.customers,
      lostCustomers: fact.lostCustomers,
      lastSaleDate: fact.lastSaleDate,
      monthsWithoutSale: fact.lastSaleDate ? Math.max(0, monthsBetween(fact.lastSaleDate.slice(0, 7), windows.period)) : null,
      currentRows: fact.currentRows,
      attention: null,
    }

    if (attention) {
      row.attention = {
        code: attention,
        label: ATTENTION_LABELS[attention],
        detail: attentionDetail(attention, row),
      }
    }

    return row
  })
}

/**
 * The directory from the rows (buildDirectoryRows): indicators, Top 10 and a page of the table.
 *
 * @param {ReturnType<typeof buildDirectoryRows>} products
 * @param {{ declineEvaluable: boolean, q?: string, status?: string, filter?: string, sort?: string,
 *   direction?: string, limit?: number, offset?: number, totals?: ReturnType<typeof buildSalesTotals> }} options
 *   totals: the total of the period with ALL the sales (buildSalesTotals); without it the total is the sum of the rows.
 */
export function assembleProductDirectory(products, options) {
  const {
    declineEvaluable,
    q = '',
    status = '',
    filter = 'all',
    sort = 'revenue',
    direction = 'desc',
    limit = PRODUCT_RULES.pageLimit.default,
    offset = 0,
  } = options

  const sold = products.filter((product) => product.currentRows > 0)
  const listedRevenue = products.reduce((total, product) => total + product.revenue, 0)
  const listedPreviousRevenue = products.reduce((total, product) => total + product.previousRevenue, 0)
  // The total is ALL the sales of the view (Marcas); the Top 10 share is over it.
  const revenue = options.totals?.revenue ?? listedRevenue
  const previousRevenue = options.totals?.previousRevenue ?? listedPreviousRevenue
  const top10 = [...sold]
    .filter((product) => product.revenue > 0)
    .sort((a, b) => b.revenue - a.revenue || a.itemKey.localeCompare(b.itemKey))
    .slice(0, PRODUCT_RULES.topProducts)
  const top10Revenue = top10.reduce((total, product) => total + product.revenue, 0)
  const normalizedQuery = normalizeSearchValue(q)
  const filtered = products
    .filter((product) => matches(product, normalizedQuery))
    .filter((product) => status === '' || product.commercialStatus === status)
    .filter((product) => filter !== 'attention' || product.attention !== null)
  const sorter = comparators[sort] ?? comparators.revenue
  // Each order has its natural direction (the largest sale first, the lowest coverage first, A first); "asc" reverses it.
  const sign = direction === 'asc' ? -1 : 1
  const ordered = [...filtered].sort((a, b) => {
    // Whatever the direction, an article without coverage ("—") never leads the coverage order.
    if (sort === 'coverage' && a.coverageDays !== b.coverageDays && (a.coverageDays === null || b.coverageDays === null)) {
      return a.coverageDays === null ? 1 : -1
    }

    return sign * sorter(a, b) || a.itemKey.localeCompare(b.itemKey)
  })
  const strip = ({ currentRows: _rows, rawVariation: _raw, ...row }) => row

  return {
    kpis: {
      // The universe: the products of the directory without any filter.
      products: products.length,
      withSales: sold.length,
      revenue,
      previousRevenue,
      ...shownVariation(revenue, previousRevenue, declineEvaluable),
      // What the products of the table add up to, and the rest of the total (adjustments and sales without article).
      listed: options.totals?.listed ?? { revenue: listedRevenue, previousRevenue: listedPreviousRevenue },
      otherSales: options.totals?.otherSales ?? null,
      top10: {
        revenue: top10Revenue,
        sharePercent: revenue > 0 ? top10Revenue / revenue : null,
      },
      outOfStockWithDemand: products.filter((product) => product.attention?.code === 'out_of_stock').length,
      lowStock: products.filter((product) => product.attention?.code === 'low_stock').length,
      attentionProducts: products.filter((product) => product.attention !== null).length,
      attentionByReason: countBy(products, (product) => product.attention?.code ?? null, PRODUCT_RULES.attentionPrecedence),
      stateCounts: countBy(products, (product) => product.state.code, Object.keys(PRODUCT_STATE_LABELS)),
      // By commercial status as the master has it; "none" = not in the master or without status.
      statusCounts: {
        ...countBy(products, (product) => product.commercialStatus, PRODUCT_RULES.commercialStatuses),
        none: products.filter((product) => product.commercialStatus === null).length,
      },
    },
    top10: top10.map((product) => ({
      ...strip(product),
      sharePercent: revenue > 0 ? product.revenue / revenue : null,
    })),
    page: {
      total: ordered.length,
      hasMore: offset + limit < ordered.length,
      rows: ordered.slice(offset, offset + limit).map(strip),
    },
  }
}

// -- Series of the ficha -------------------------------------------------------------------

/**
 * 24 months, oldest first. A month without sales is missing data: hasSales false and null values, never 0.
 * The profit is null (and costHidden true) when the user has no cost access to ANY brand of that month.
 */
export function buildProductSeries(period, rows) {
  const byPeriod = new Map(rows.map((row) => [row.period, row]))

  return seriesPeriods(period).map((id) => {
    const row = byPeriod.get(id)

    if (!row) {
      return {
        period: id,
        hasSales: false,
        revenue: null,
        grossProfit: null,
        margin: null,
        costHidden: false,
        quantity: null,
        customers: null,
      }
    }

    const grossProfit = row.costHidden ? null : row.grossProfit

    return {
      period: id,
      hasSales: true,
      revenue: row.revenue,
      grossProfit,
      margin: grossProfit !== null && row.revenue > 0 ? grossProfit / row.revenue : null,
      costHidden: row.costHidden,
      quantity: row.quantity,
      customers: row.customers,
    }
  })
}

// -- Customers of the ficha ----------------------------------------------------------------

/**
 * The concentration in ONE customer, with the real 12-month sale of each customer. `customers` = every customer with its
 * revenue (the sales with no customer code are part of the total but are nobody). The alert needs a customer that is
 * not an excluded account (a manufacturer or a generic account is not a customer to depend on): the first one of the
 * list that is not excluded.
 *
 * @param {Array<{ customerId: string, customerName: string, revenue: number, excluded: boolean }>} customers
 * @param {number} totalRevenue the whole 12-month sale of the product
 */
export function concentrationOf(customers, totalRevenue) {
  const ranked = [...customers]
    .filter((customer) => customer.revenue > 0)
    .sort((a, b) => b.revenue - a.revenue || a.customerId.localeCompare(b.customerId))
  const top = ranked.find((customer) => !customer.excluded) ?? null
  const share = top && totalRevenue > 0 ? top.revenue / totalRevenue : null

  return {
    threshold: PRODUCT_RULES.concentrationShare,
    topCustomer: top
      ? { customerId: top.customerId, customerName: top.customerName, revenue: top.revenue, sharePercent: share }
      : null,
    alert: share !== null && share >= PRODUCT_RULES.concentrationShare,
  }
}

// -- Signals of the ficha ------------------------------------------------------------------

const moneyRounded = (value) => Math.round(value)

function createBody({ itemKey, period, brandLabel, title, detail, ruleCode, horizon, metricKind, evidence }) {
  return {
    brandId: brandLabel,
    periodId: period,
    title,
    description: detail,
    horizon,
    origin: 'rule',
    originRuleCode: ruleCode,
    originEntityType: 'product',
    originEntityId: itemKey,
    metricKind,
    evidence,
  }
}

/**
 * The signals of ONE product, for the brand of the product (the action goes to the PM of that brand). Impact in $ of
 * revenue (the stock signals in $ of the monthly demand). Risks first (the largest impact), then the opportunities.
 *
 * @param {object} input
 * @param {{ itemKey: string, itemCode: string, model: string | null }} input.product
 * @param {string} input.period
 * @param {string} input.brandLabel
 * @param {boolean} input.declineEvaluable
 * @param {object | null} input.stock availabilityByItem of the product (null without a record in the inventory)
 * @param {{ onHand: number } | null} input.inventory
 * @param {number} input.monthlyDemandRevenue the revenue of the 3 months of demand ÷ 3
 * @param {{ revenue: number, previousRevenue: number }} input.period12 the revenue of the period and of the comparable one
 * @param {ReturnType<typeof concentrationOf>} input.concentration
 * @param {{ count: number, baseRevenue: number, top: Array<{ customerId: string, customerName: string, baseRevenue: number }> }} input.lost
 */
export function buildProductSignals({
  product,
  period,
  brandLabel,
  declineEvaluable,
  stock,
  inventory,
  monthlyDemandRevenue,
  current,
  concentration,
  lost,
}) {
  const signals = []
  const name = product.model && product.model.toUpperCase() !== product.itemCode.toUpperCase()
    ? `${product.itemCode} · ${product.model}`
    : product.itemCode
  const push = (signal, create) => {
    signals.push({
      ...signal,
      brandLabel,
      create: createBody({ itemKey: product.itemKey, period, brandLabel, ...create }),
    })
  }

  if (stock?.kind === 'out-of-stock' && stock.hasDemand) {
    const title = 'Agotado con demanda'
    const detail = `${name} no tiene existencia comercial y vendió ${stock.netUnits} piezas en los últimos ${PRODUCT_RULES.demandWindowMonths} meses (${stock.avgMonthlyUnits} al mes).`
    const evidence = { avgMonthlyUnits: stock.avgMonthlyUnits, netUnits: stock.netUnits, monthlyDemandRevenue: moneyRounded(monthlyDemandRevenue) }

    push(
      { id: 'out-of-stock', kind: 'out_of_stock', category: 'risk', impact: monthlyDemandRevenue, title, detail, evidence, ruleCode: PRODUCT_RULES.ruleCodes.outOfStock },
      { title, detail, ruleCode: PRODUCT_RULES.ruleCodes.outOfStock, horizon: PRODUCT_RULES.horizons.outOfStock, metricKind: 'units', evidence },
    )
  }

  if (stock?.kind === 'low-stock' && inventory) {
    const title = 'Por agotarse'
    const detail = `${name} tiene ${inventory.onHand} piezas disponibles, cobertura de ${stock.coverageDays} días (el umbral es de ${PRODUCT_RULES.lowStockCoverageDays}).`
    const evidence = { onHand: inventory.onHand, coverageDays: stock.coverageDays, threshold: PRODUCT_RULES.lowStockCoverageDays, avgMonthlyUnits: stock.avgMonthlyUnits }

    push(
      { id: 'low-stock', kind: 'low_stock', category: 'risk', impact: monthlyDemandRevenue, title, detail, evidence, ruleCode: PRODUCT_RULES.ruleCodes.lowStock },
      { title, detail, ruleCode: PRODUCT_RULES.ruleCodes.lowStock, horizon: PRODUCT_RULES.horizons.lowStock, metricKind: 'units', evidence },
    )
  }

  const { variation, variationPercentage: percentage } = variationOf(current.revenue, current.previousRevenue)

  if (
    declineEvaluable &&
    current.previousRevenue > 0 &&
    current.revenue - current.previousRevenue <= PRODUCT_RULES.declineThreshold * current.previousRevenue &&
    current.previousRevenue - current.revenue >= PRODUCT_RULES.minimumListedAmount
  ) {
    const title = 'Caída de venta'
    const detail = `La venta de ${name} bajó ${(Math.abs(percentage) * 100).toFixed(1)} % contra el periodo comparable.`
    const evidence = { revenue: moneyRounded(current.revenue), previousRevenue: moneyRounded(current.previousRevenue), variationPercentage: percentage, threshold: PRODUCT_RULES.declineThreshold }

    push(
      { id: 'decline', kind: 'decline', category: 'risk', impact: -variation, title, detail, evidence, ruleCode: PRODUCT_RULES.ruleCodes.decline },
      { title, detail, ruleCode: PRODUCT_RULES.ruleCodes.decline, horizon: PRODUCT_RULES.horizons.decline, metricKind: 'revenue', evidence },
    )
  }

  if (lost.count > 0) {
    const title = `${lost.count} ${lost.count === 1 ? 'cliente dejó' : 'clientes dejaron'} de comprarlo`
    const detail = `Compraban ${name} en el mes base y no lo compraron en los 2 meses completos siguientes: ${lost.top.slice(0, 3).map((customer) => customer.customerName).join(', ')}${lost.count > 3 ? ' y otros' : ''}.`
    const evidence = {
      customers: lost.top.slice(0, 3).map((customer) => ({ customerId: customer.customerId, baseRevenue: moneyRounded(customer.baseRevenue) })),
      count: lost.count,
      minimum: PRODUCT_RULES.minimumListedAmount,
    }

    push(
      { id: 'lost-customers', kind: 'lost_customers', category: 'risk', impact: lost.baseRevenue, title, detail, evidence, ruleCode: PRODUCT_RULES.ruleCodes.lostCustomers },
      { title, detail, ruleCode: PRODUCT_RULES.ruleCodes.lostCustomers, horizon: PRODUCT_RULES.horizons.lostCustomers, metricKind: 'revenue', evidence },
    )
  }

  if (concentration.alert && concentration.topCustomer) {
    const share = concentration.topCustomer.sharePercent
    const title = 'Concentración en un cliente'
    const detail = `${concentration.topCustomer.customerName} pesa ${(share * 100).toFixed(1)} % de la venta de 12 meses de ${name} (la alerta es desde ${(PRODUCT_RULES.concentrationShare * 100).toFixed(0)} %).`
    const evidence = { customerId: concentration.topCustomer.customerId, revenue: moneyRounded(concentration.topCustomer.revenue), sharePercent: share, threshold: PRODUCT_RULES.concentrationShare }

    push(
      { id: 'concentration', kind: 'concentration', category: 'risk', impact: concentration.topCustomer.revenue, title, detail, evidence, ruleCode: PRODUCT_RULES.ruleCodes.concentration },
      { title, detail, ruleCode: PRODUCT_RULES.ruleCodes.concentration, horizon: PRODUCT_RULES.horizons.concentration, metricKind: 'revenue', evidence },
    )
  }

  if (
    declineEvaluable &&
    current.previousRevenue > 0 &&
    variation >= PRODUCT_RULES.minimumListedAmount &&
    percentage >= PRODUCT_RULES.growthThreshold
  ) {
    const title = 'Crecimiento de venta'
    const detail = `La venta de ${name} subió ${(percentage * 100).toFixed(1)} % contra el periodo comparable (${moneyRounded(variation).toLocaleString('es-MX')} más).`
    const evidence = { revenue: moneyRounded(current.revenue), previousRevenue: moneyRounded(current.previousRevenue), increment: moneyRounded(variation), variationPercentage: percentage, minimum: PRODUCT_RULES.minimumListedAmount }

    push(
      { id: 'growth', kind: 'growth', category: 'opportunity', impact: variation, title, detail, evidence, ruleCode: PRODUCT_RULES.ruleCodes.growth },
      { title, detail, ruleCode: PRODUCT_RULES.ruleCodes.growth, horizon: PRODUCT_RULES.horizons.growth, metricKind: 'revenue', evidence },
    )
  }

  return signals.sort(
    (a, b) =>
      Number(a.category === 'opportunity') - Number(b.category === 'opportunity') ||
      b.impact - a.impact ||
      a.id.localeCompare(b.id),
  )
}

// Re-exported so the callers read the shared rules from one place.
export { daysBetween, isProjectsWarehouse, pmAssignment, projectsWarehouseKeys }
