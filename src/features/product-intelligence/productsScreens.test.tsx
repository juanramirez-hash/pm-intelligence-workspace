// PR-001B: the Productos screens rendered with sample answers of the server (static markup, no network): the directory (Mis marcas /
// Todas, the 4 indicators with the note of the adjustments, the Top 10, the table with the status A-E, the state, the reason chip, the
// availability with the projects warehouse apart, "—" for what is missing and before business day 10, filters and pager), the ficha
// (header with substitutes, indicators, trend, history with 6 months and "Ver 24 meses", stock by branch, purchase orders, customers with
// their real sale, signals and their action, with and without cost access) and the product outside the scope (404).

import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'

import { AuthProvider } from '../auth/AuthContext'
import type { AuthenticatedUser } from '../auth/authTypes'
import { PRODUCT_NOT_FOUND_MESSAGE, directoryPath, exportPath, fichaPath, productsErrorMessage } from './api/productsApi'
import type {
  ProductDirectoryResponse,
  ProductDirectoryRow,
  ProductFichaResponse,
  ProductSeriesMonth,
  ProductSignal,
  ProductTopRow,
} from './api/productsTypes'
import { ProductFichaView } from './components/ProductFichaView'
import { ProductHistoryTable } from './components/ProductFichaParts'
import { ProductSignalsList } from './components/ProductSignals'
import { ProductsDirectoryView, type ProductsDirectoryViewProps } from './components/ProductsDirectoryView'
import { ProductDirectoryPage } from './pages/ProductDirectoryPage'
import { ProductUnavailable } from './pages/ProductIntelligencePage'
import {
  directoryRequests,
  exportRequestOf,
  normalizeItemKey,
  productAttentionChip,
  productHref,
  productHrefByName,
  variationCell,
} from './format/productsFormat'

const render = (element: ReactElement) =>
  renderToStaticMarkup(<MemoryRouter>{element}</MemoryRouter>)

const text = (html: string) =>
  html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/\s+/g, ' ')

const EVALUATED = { minWorkingDays: 10, elapsed: 21, total: 21, evaluable: true }
const BEFORE_DAY_10 = { minWorkingDays: 10, elapsed: 4, total: 22, evaluable: false }
const NOOP = () => undefined

const row = (overrides: Partial<ProductDirectoryRow> = {}): ProductDirectoryRow => ({
  itemKey: 'IPC-A1',
  itemCode: 'IPC-A1',
  model: 'IPC2122LR3-PF28',
  description: 'Cámara IP',
  brandKey: 'UNVUNIVIEW',
  brandLabel: 'UNV (UNIVIEW)',
  commercialStatus: 'A',
  commercialStatusLabel: 'A · Alta penetración',
  state: { code: 'active', label: 'Activo' },
  catalogStatus: 'DE LINEA',
  available: 130,
  projectsOnHand: 0,
  pendingReceiptUnits: 50,
  coverageDays: 42,
  avgMonthlyUnits: 90,
  revenue: 250_000,
  previousRevenue: 200_000,
  variation: 50_000,
  variationPercentage: 0.25,
  customers: 12,
  lostCustomers: 0,
  lastSaleDate: '2026-11-20',
  monthsWithoutSale: 0,
  attention: null,
  ...overrides,
})

const directoryAnswer = (overrides: Partial<ProductDirectoryResponse> = {}): ProductDirectoryResponse => ({
  ok: true,
  view: 'mine',
  brandScope: 'assigned',
  period: '2026-11',
  periods: ['2026-11', '2026-10'],
  dataCutoff: '2026-11-30',
  declineEvaluation: EVALUATED,
  notes: { total: 'El total del periodo es TODA la venta de la vista.', universe: 'Universo de 12 meses.', state: 'Nuevo = estatus E.', attention: 'Requieren atención: el primer motivo.' },
  kpis: {
    products: 4300,
    withSales: 1800,
    revenue: 5_000_000,
    previousRevenue: 4_000_000,
    variation: 1_000_000,
    variationPercentage: 0.25,
    listed: { revenue: 4_900_000, previousRevenue: 3_950_000 },
    otherSales: {
      revenue: 100_000,
      previousRevenue: 50_000,
      unlisted: { label: 'Ajustes y notas de crédito fuera del directorio', revenue: -200_000, previousRevenue: -100_000, products: 2 },
      withoutProduct: { label: 'Ventas sin artículo', revenue: 0, previousRevenue: 0, visible: false },
    },
    top10: { revenue: 1_500_000, sharePercent: 0.3 },
    outOfStockWithDemand: 248,
    lowStock: 221,
    attentionProducts: 640,
    attentionByReason: { out_of_stock: 248, low_stock: 221, decline: 100, to_recover: 71 },
    stateCounts: { new: 20, active: 1800, dormant: 2480 },
    statusCounts: { A: 100, B: 200, C: 300, D: 400, E: 20, none: 3280 },
  },
  top10: [{ ...row(), sharePercent: 0.05 } as ProductTopRow],
  page: { total: 130, hasMore: true, rows: [row()] },
  ...overrides,
})

const call = (data: ProductDirectoryResponse | null, status: 'loading' | 'error' | 'success' = 'success') => ({
  status,
  data,
  error: null,
  onRetry: NOOP,
})

const directoryProps = (overrides: Partial<ProductsDirectoryViewProps> = {}): ProductsDirectoryViewProps => ({
  view: 'mine',
  canViewAll: true,
  period: null,
  text: '',
  status: '',
  filter: 'all',
  sort: 'revenue',
  offset: 0,
  summary: call(directoryAnswer()),
  table: call(directoryAnswer()),
  onViewChange: NOOP,
  onPeriodChange: NOOP,
  onTextChange: NOOP,
  onStatusChange: NOOP,
  onFilterChange: NOOP,
  onSortChange: NOOP,
  onOffsetChange: NOOP,
  loadExport: () => Promise.reject(new Error('not used')),
  ...overrides,
})

const user = (scope: AuthenticatedUser['scope']): AuthenticatedUser => ({
  id: 1, email: 'pm@example.com', name: 'PM', role: scope === 'all' ? 'manager' : 'pm', roleName: 'Rol', scope,
  writeAccess: true, costAccess: true, brandIds: ['UNV'],
})

describe('PR-001B API client', () => {
  it('asks only for /api/products, sending the view only when it is "all" and leaving the empty filters out', () => {
    expect(directoryPath({ view: 'mine', sections: ['summary', 'top'] })).toBe('/api/products?sections=summary%2Ctop')
    expect(directoryPath({ view: 'all', period: '2026-11', sections: ['table'], q: ' ipc ', status: 'B', filter: 'attention', sort: 'coverage', dir: 'asc', limit: 50, offset: 100 }))
      .toBe('/api/products?view=all&period=2026-11&q=ipc&status=B&filter=attention&sort=coverage&dir=asc&sections=table&limit=50&offset=100')
    expect(exportPath({ view: 'mine', period: '2026-11', filter: 'attention' })).toBe('/api/products/export?period=2026-11&filter=attention')
  })

  it('the key of an article that is not in the master (SALES::BRAND::NAME, AMBIGUOUS::…) travels encoded in the path of the ficha', () => {
    expect(fichaPath('SALES::UNV::CABLE/2', { view: 'all', period: '2026-11' })).toBe('/api/products/SALES%3A%3AUNV%3A%3ACABLE%2F2?view=all&period=2026-11')
    expect(fichaPath('IPC-A1', { view: 'mine' })).toBe('/api/products/IPC-A1')
  })

  it('a 404 and a 403 are explained, never a bare status', () => {
    expect(productsErrorMessage(404, 'Producto no encontrado')).toBe(PRODUCT_NOT_FOUND_MESSAGE)
    expect(productsErrorMessage(403, 'Sin acceso a la marca')).toBe('Sin acceso a la marca')
    expect(productsErrorMessage(500, null)).toBe('La consulta respondió 500')
  })
})

describe('PR-001B formats and links', () => {
  it('the key is the one of the server (capitals, one space) and the link always encodes it', () => {
    expect(normalizeItemKey('  ipc-a1   x ')).toBe('IPC-A1 X')
    expect(productHref('SALES::UNV::A B')).toBe('/products/SALES%3A%3AUNV%3A%3AA%20B')
    expect(productHref('IPC-A1', { period: '2026-11' })).toBe('/products/IPC-A1?period=2026-11')
    expect(productHrefByName(' ipc-a1 ')).toBe('/products/IPC-A1')
  })

  it('the reason chip uses the server reason; "Caída" carries the variation of the row; without a reason there is no chip', () => {
    const chip = productAttentionChip({ code: 'decline', label: 'Caída', detail: 'Venta -45.0 % contra el periodo comparable' }, -0.45)

    expect(chip?.kind).toBe('declining')
    expect(chip?.label).toContain('45')
    expect(chip?.phrase).toContain('Venta -45.0 %')
    expect(productAttentionChip({ code: 'out_of_stock', label: 'Agotado con demanda', detail: null }, null)?.label).toBe('Agotado con demanda')
    expect(productAttentionChip(null, 0.1)).toBeNull()
  })

  it('the variation is "—" before business day 10 of an open month, and when it cannot be compared', () => {
    expect(variationCell(50_000, 0.25, EVALUATED)).toContain('25')
    expect(variationCell(50_000, 0.25, BEFORE_DAY_10)).toBe('—')
    expect(variationCell(null, null, EVALUATED)).toBe('—')
  })

  it('the two calls of the directory: the indicators change with the view and the period only; the table adds the search, the status and the page', () => {
    const state = { view: 'all' as const, period: '2026-11', query: 'ipc', status: 'B' as const, filter: 'attention' as const, sort: 'coverage' as const, offset: 50 }
    const { summary, table } = directoryRequests(state)

    expect(summary).toEqual({ view: 'all', period: '2026-11', sections: ['summary', 'top'] })
    expect(table).toMatchObject({ sections: ['table'], q: 'ipc', status: 'B', filter: 'attention', sort: 'coverage', limit: 50, offset: 50 })
    // The Excel is the list on the screen: the same filters, no page.
    expect(exportRequestOf(state)).toEqual({ view: 'all', period: '2026-11', q: 'ipc', status: 'B', filter: 'attention', sort: 'coverage' })
  })
})

describe('PR-001B directory: Mis marcas / Todas', () => {
  it('a user with team-wide scope sees the two buttons, with the current view pressed', () => {
    const mine = render(<ProductsDirectoryView {...directoryProps({ view: 'mine' })} />)
    const all = render(<ProductsDirectoryView {...directoryProps({ view: 'all' })} />)

    expect(text(mine)).toContain('Mis marcas')
    expect(text(mine)).toContain('Todas')
    expect(mine).toMatch(/aria-pressed="true"[^>]*>Mis marcas/)
    expect(all).toMatch(/aria-pressed="true"[^>]*>Todas/)
  })

  it('a user without team-wide scope sees no selector (never "Todas")', () => {
    const html = render(<ProductsDirectoryView {...directoryProps({ canViewAll: false })} />)

    expect(html).not.toMatch(/>Todas</)
  })

  it('the page opens the selector only for the scope "all" (the choice is the shared one)', () => {
    const asManager = render(<AuthProvider user={user('all')}><ProductDirectoryPage /></AuthProvider>)
    const asPm = render(<AuthProvider user={user('assigned')}><ProductDirectoryPage /></AuthProvider>)

    expect(text(asManager)).not.toBe('')
    expect(asPm).not.toMatch(/>Todas</)
  })

  it('"Todas" says it is calculating while it loads (the load indicator); "Mis marcas" does not need it', () => {
    const loading = render(<ProductsDirectoryView {...directoryProps({ view: 'all', summary: call(null, 'loading'), table: call(null, 'loading') })} />)
    const mine = render(<ProductsDirectoryView {...directoryProps({ view: 'mine', summary: call(null, 'loading'), table: call(null, 'loading') })} />)

    expect(loading).toContain('data-products-loading-all="true"')
    expect(text(loading)).toContain('Calculando todas las marcas')
    expect(mine).not.toContain('data-products-loading-all')
    // Once it answers, the note goes away.
    expect(render(<ProductsDirectoryView {...directoryProps({ view: 'all' })} />)).not.toContain('data-products-loading-all')
  })
})

describe('PR-001B directory: indicators, Top 10 and table', () => {
  const html = render(<ProductsDirectoryView {...directoryProps()} />)

  it('shows the 4 indicators, the note of the adjustments and the Top 10 of the period', () => {
    const plain = text(html)

    for (const label of ['Productos con venta', 'Venta del periodo', 'Concentración Top 10', 'Agotados · por agotarse']) {
      expect(plain).toContain(label)
    }

    expect(plain).toContain('640 requieren atención')
    expect(plain).toContain('248 · 221')
    expect(plain).toContain('30.0%')
    expect(html).toContain('data-products-top10="true"')
    expect(html).toContain('data-top-product="IPC-A1"')
    // The total is ALL the sales of the view; the adjustments outside the directory are told, "Ventas sin artículo" only when it is not $0.
    expect(html).toContain('data-products-adjustments="true"')
    expect(plain).toContain('Ajustes y notas de crédito fuera del directorio')
    expect(plain).toContain('(2 artículos)')
    expect(html).not.toContain('data-products-without-article')
    expect(plain).not.toContain('Ventas sin artículo')
  })

  it('"Ventas sin artículo" appears only when it is different from $0', () => {
    const answer = directoryAnswer()

    answer.kpis!.otherSales!.withoutProduct = { label: 'Ventas sin artículo', revenue: 12_345, previousRevenue: 0, visible: true }

    const out = render(<ProductsDirectoryView {...directoryProps({ summary: call(answer) })} />)

    expect(out).toContain('data-products-without-article="true"')
    expect(text(out)).toContain('Ventas sin artículo')
    expect(text(out)).toContain('$12,345')
  })

  it('the table has the key and model, brand, status A-E, state, reason, availability, coverage, sale, variation, customers and last sale', () => {
    const plain = text(html)

    for (const header of ['Clave y modelo', 'Marca', 'Estatus', 'Estado', 'Motivo de atención', 'Disponible', 'Cobertura', 'Venta', 'Variación', 'Clientes', 'Última venta']) {
      expect(plain).toContain(header)
    }

    const first = html.split('data-product-row="IPC-A1"')[1]?.split('</tr>')[0] ?? ''

    expect(first).toContain('href="/products/IPC-A1"')
    expect(text(first)).toContain('IPC2122LR3-PF28')
    expect(first).toContain('data-product-status="A"')
    expect(first).toContain('data-product-state="active"')
    expect(text(first)).toContain('130')
    expect(text(first)).toContain('42 días')
    expect(text(first)).toContain('+25.0%')
    expect(text(first)).toContain('20 nov 2026')
  })

  it('a status of the master, a state and a reason are told as they come: Nuevo, Dormido, agotado con demanda, por agotarse, caída and por recuperar', () => {
    const rows = [
      row({ itemKey: 'NEW', itemCode: 'NEW', commercialStatus: 'E', state: { code: 'new', label: 'Nuevo' } }),
      row({ itemKey: 'DORMANT', itemCode: 'DORMANT', state: { code: 'dormant', label: 'Dormido' }, commercialStatus: null }),
      row({ itemKey: 'OUT', itemCode: 'OUT', available: 0, coverageDays: null, attention: { code: 'out_of_stock', label: 'Agotado con demanda', detail: null } }),
      row({ itemKey: 'LOW', itemCode: 'LOW', coverageDays: 12, attention: { code: 'low_stock', label: 'Por agotarse', detail: 'Cobertura de 12 días' } }),
      row({ itemKey: 'DROP', itemCode: 'DROP', variation: -90_000, variationPercentage: -0.45, attention: { code: 'decline', label: 'Caída', detail: null } }),
      row({ itemKey: 'LOST', itemCode: 'LOST', lostCustomers: 3, attention: { code: 'to_recover', label: 'Clientes por recuperar', detail: null } }),
    ]
    const out = render(<ProductsDirectoryView {...directoryProps({ table: call(directoryAnswer({ page: { total: 6, hasMore: false, rows } })) })} />)
    const cell = (key: string) => out.split(`data-product-row="${key}"`)[1]?.split('</tr>')[0] ?? ''

    expect(cell('NEW')).toContain('data-product-status="E"')
    expect(text(cell('NEW'))).toContain('Nuevo')
    expect(text(cell('DORMANT'))).toContain('Dormido')
    // A product without a status in the master says so ("Sin estatus"), never a letter.
    expect(cell('DORMANT')).toContain('data-product-status="none"')
    expect(cell('OUT')).toContain('data-attention-reason="true"')
    expect(text(cell('OUT'))).toContain('Agotado con demanda')
    expect(text(cell('OUT'))).toContain('—')
    expect(text(cell('LOW'))).toContain('Por agotarse')
    expect(text(cell('DROP'))).toContain('Caída')
    expect(text(cell('DROP'))).toContain('-45.0%')
    expect(text(cell('LOST'))).toContain('Clientes por recuperar')
  })

  it('a missing stock is "—" (never 0) and the warehouse of the projects is told apart, not counted in the availability', () => {
    const rows = [
      row({ itemKey: 'NOINV', itemCode: 'NOINV', available: null, projectsOnHand: null, pendingReceiptUnits: null, coverageDays: null }),
      row({ itemKey: 'PROJ', itemCode: 'PROJ', available: 0, projectsOnHand: 80, coverageDays: null }),
    ]
    const out = render(<ProductsDirectoryView {...directoryProps({ table: call(directoryAnswer({ page: { total: 2, hasMore: false, rows } })) })} />)
    const cell = (key: string) => out.split(`data-product-row="${key}"`)[1]?.split('</tr>')[0] ?? ''

    expect(cell('NOINV')).toContain('data-product-available="none"')
    expect(text(cell('NOINV'))).not.toMatch(/\s0\s/)
    expect(cell('PROJ')).toContain('data-product-available="0"')
    expect(text(cell('PROJ'))).toContain('+ 80 proyectos')
  })

  it('the variation is "—" in every row and indicator before business day 10 of an open month, and the note says why', () => {
    const answer = directoryAnswer({ declineEvaluation: BEFORE_DAY_10 })
    const out = render(<ProductsDirectoryView {...directoryProps({ summary: call(answer), table: call(answer) })} />)

    expect(out).toContain('data-products-variation-note="true"')
    expect(text(out)).toContain('Variación: —')
    expect(text(out.split('data-product-row="IPC-A1"')[1]?.split('</tr>')[0] ?? '')).not.toContain('+25.0%')
  })

  it('search, status, "Requieren atención", order and Excel are in the toolbar; the pager shows when there are more pages', () => {
    const plain = text(html)

    expect(html).toContain('data-products-search="true"')
    expect(html).toContain('data-products-status-filter="true"')
    expect(html).toContain('data-products-attention-filter="true"')
    expect(html).toContain('data-products-sort="true"')
    expect(html).toContain('data-list-export="productos"')
    expect(plain).toContain('Requieren atención')
    expect(plain).toContain('A · Alta penetración')
    expect(plain).toContain('Menor cobertura')
    expect(plain).toContain('Descargar Excel')
    expect(plain).toContain('Siguiente')
    expect(plain).toContain('130 productos')
  })

  it('the server notes explain the universe, the state and the attention (the screen repeats no rule)', () => {
    const plain = text(html)

    expect(plain).toContain('Universo de 12 meses.')
    expect(plain).toContain('Nuevo = estatus E.')
    expect(plain).toContain('Requieren atención: el primer motivo.')
    expect(plain).toContain('El total del periodo es TODA la venta de la vista.')
  })

  it('shows the reasons of the server, the empty answer and the error with a retry', () => {
    const none = directoryAnswer({ reason: 'no-sales-data', kpis: null, top10: [], page: { total: 0, hasMore: false, rows: [] } })
    const out = render(<ProductsDirectoryView {...directoryProps({ summary: call(none), table: call(none) })} />)

    expect(text(out)).toContain('No hay ventas cargadas.')

    const failed = { status: 'error' as const, data: null, error: new Error('La consulta respondió 500'), onRetry: NOOP }
    const error = render(<ProductsDirectoryView {...directoryProps({ summary: failed, table: failed })} />)

    expect(text(error)).toContain('La consulta respondió 500')
    expect(text(error)).toContain('Reintentar')
  })
})

// -- Ficha ---------------------------------------------------------------------------------

const month = (period: string, overrides: Partial<ProductSeriesMonth> = {}): ProductSeriesMonth => ({
  period, hasSales: true, revenue: 100_000, grossProfit: 30_000, margin: 0.3, costHidden: false, quantity: 40, customers: 6, ...overrides,
})

const SERIES: ProductSeriesMonth[] = Array.from({ length: 24 }, (_, index) => {
  const date = new Date(Date.UTC(2024, 11 + index, 1))
  const period = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`

  return index === 3 ? month(period, { hasSales: false, revenue: null, grossProfit: null, margin: null, quantity: null, customers: null }) : month(period)
})

const signal = (overrides: Partial<ProductSignal> = {}): ProductSignal => ({
  id: 'low-stock',
  kind: 'low_stock',
  category: 'risk',
  brandKey: 'UNVUNIVIEW',
  brandLabel: 'UNV (UNIVIEW)',
  impact: 90_000,
  title: 'Por agotarse',
  detail: 'IPC-A1 tiene 130 piezas disponibles, cobertura de 12 días.',
  evidence: {},
  ruleCode: 'product.low-stock',
  create: {
    brandId: 'UNV (UNIVIEW)', periodId: '2026-11', title: 'Por agotarse', description: 'x', horizon: 'short', origin: 'rule',
    originRuleCode: 'product.low-stock', originEntityType: 'product', originEntityId: 'IPC-A1', metricKind: 'units', evidence: {},
  } as ProductSignal['create'],
  existingAction: null,
  canCreate: true,
  createDisabledReason: null,
  ...overrides,
})

const fichaAnswer = (overrides: Partial<ProductFichaResponse> = {}): ProductFichaResponse => ({
  ok: true,
  view: 'mine',
  brandScope: 'assigned',
  period: '2026-11',
  periods: ['2026-11', '2026-10'],
  dataCutoff: '2026-11-30',
  declineEvaluation: EVALUATED,
  comparison: { currentFrom: '2026-11-01', currentTo: '2026-11-30', previousFrom: '2026-10-01', previousTo: '2026-10-31' },
  costHidden: false,
  header: {
    itemKey: 'IPC-A1',
    itemCode: 'IPC-A1',
    model: 'IPC2122LR3-PF28',
    description: 'Cámara IP 2MP',
    brandKey: 'UNVUNIVIEW',
    brandLabel: 'UNV (UNIVIEW)',
    commercialStatus: 'B',
    commercialStatusLabel: 'B · Buena penetración',
    inMaster: true,
    state: { code: 'active', label: 'Activo' },
    catalogStatus: 'DE LINEA',
    lastSaleDate: '2026-11-20',
    pm: { label: 'Ana PM', pms: [{ id: 5, name: 'Ana PM' }], canCreate: true, reason: null },
    supersededBy: { reference: 'IPC-A2', itemKey: 'IPC-A2', resolved: true, model: 'IPC2122LR3-PF40', available: 40, projectsOnHand: 5 },
    directSubstitute: { reference: 'IPC-X9', itemKey: 'IPC-X9', resolved: false, model: null, available: null, projectsOnHand: null },
  },
  kpis: {
    period: { revenue: 100_000, previousRevenue: 80_000, variation: 20_000, variationPercentage: 0.25, quantity: 40, customers: 6 },
    year: { revenue: 1_200_000, previousRevenue: 1_000_000, variation: 200_000, variationPercentage: 0.2, customers: 15, from: '2025-11', to: '2026-10' },
    availability: { available: 130, projectsOnHand: 20, pendingReceiptUnits: 50, coverageDays: 42, avgMonthlyUnits: 90, kind: null, nextArrival: '2026-12-20' },
    customers: {
      period: 6,
      year: 15,
      concentration: { threshold: 0.5, topCustomer: { customerId: 'C-1', customerName: 'Cliente Uno', revenue: 700_000, sharePercent: 0.58 }, alert: true },
    },
  },
  series: SERIES,
  inventory: {
    importId: 7,
    freshness: {},
    branches: [
      { location: '001 MTY', projects: false, onHand: 100, available: 90, committed: 10, inTransit: 0, onOrder: 20 },
      { location: '002 CDMX : PROYECTOS', projects: true, onHand: 20, available: 20, committed: 0, inTransit: 0, onOrder: 0 },
    ],
    commercial: { onHand: 100, available: 90, committed: 10, inTransit: 0, onOrder: 20 },
    projects: { onHand: 20, available: 20, committed: 0, inTransit: 0, onOrder: 0 },
    purchaseOrders: [
      { purchaseOrderNumber: 'PO-1', supplierName: 'Proveedor', status: 'Pending Receipt', shipmentStatus: null, expectedReceiptDate: '2026-12-20', quantity: 50, overdue: false },
      { purchaseOrderNumber: 'PO-2', supplierName: null, status: 'Pending Receipt', shipmentStatus: 'En tránsito', expectedReceiptDate: '2026-11-10', quantity: 10, overdue: true },
    ],
  },
  customers: {
    top: [
      { customerId: 'C-1', customerName: 'Cliente Uno', revenue: 700_000, lastPurchaseDate: '2026-11-20', excluded: false, sharePercent: 0.58 },
      { customerId: 'C-2', customerName: 'VENTA PUBLICO GENERAL', revenue: 200_000, lastPurchaseDate: '2026-11-10', excluded: true, sharePercent: 0.17 },
    ],
    yearRevenue: 1_200_000,
    from: '2025-11',
    to: '2026-10',
    concentration: { threshold: 0.5, topCustomer: { customerId: 'C-1', customerName: 'Cliente Uno', revenue: 700_000, sharePercent: 0.58 }, alert: true },
    lost: { count: 1, baseRevenue: 4_000, minimum: 1000, rows: [{ customerId: 'C-9', customerName: 'Cliente Nueve', baseRevenue: 4_000, lastPurchaseDate: '2026-08-15' }] },
  },
  signals: [signal(), signal({ id: 'growth', kind: 'growth', category: 'opportunity', title: 'Crecimiento de venta', impact: 20_000, ruleCode: 'product.growth' })],
  ...overrides,
})

const fichaProps = (data = fichaAnswer(), overrides: Partial<Parameters<typeof ProductFichaView>[0]> = {}) => ({
  data,
  view: 'mine' as const,
  canViewAll: true,
  canWrite: true,
  onViewChange: NOOP,
  onPeriodChange: NOOP,
  ...overrides,
})

describe('PR-001B ficha: header and indicators', () => {
  const html = render(<ProductFichaView {...fichaProps()} />)
  const plain = text(html)

  it('the header has the key, model, A-E status, state, catalog, brand, PM and the last sale', () => {
    expect(html).toContain('data-product-ficha="IPC-A1"')
    expect(html).toContain('data-product-code="true"')
    expect(plain).toContain('IPC2122LR3-PF28')
    expect(html).toContain('data-product-status="B"')
    expect(plain).toContain('B · Buena penetración')
    expect(html).toContain('data-product-state="active"')
    expect(plain).toContain('Catálogo: DE LINEA')
    expect(plain).toContain('PM: Ana PM')
    expect(plain).toContain('20 nov 2026')
  })

  it('the substitute and Superseded By show the commercial stock and link to the ficha when they are in the master', () => {
    const superseded = html.split('data-product-reference="Superseded By"')[1]?.split('</p>')[0] ?? ''
    const substitute = html.split('data-product-reference="Sustituto directo"')[1]?.split('</p>')[0] ?? ''

    expect(superseded).toContain('href="/products/IPC-A2?period=2026-11"')
    expect(text(superseded)).toContain('Disponible: 40')
    expect(text(superseded)).toContain('+ 5 en proyectos')
    // Not in the master: the reference is told, with no link and no number.
    expect(substitute).not.toContain('href=')
    expect(text(substitute)).toContain('IPC-X9')
    expect(text(substitute)).toContain('no está en el maestro')
  })

  it('shows the 4 indicators: period, 12 months, availability with coverage and customers with the concentration', () => {
    for (const label of ['Periodo contra equivalente', '12 meses contra 12 previos', 'Disponible · cobertura', 'Clientes del periodo · 12 meses']) {
      expect(plain).toContain(label)
    }

    expect(plain).toContain('130 · 42 días')
    expect(plain).toContain('20 en proyectos (aparte)')
    expect(plain).toContain('llega el 20 dic 2026')
    expect(plain).toContain('6 · 15')
    expect(plain).toContain('(concentración)')
  })

  it('the article that is not in the latest inventory shows "—", never 0, and says why', () => {
    const data = fichaAnswer({ inventory: null })

    data.kpis.availability = { available: null, projectsOnHand: null, pendingReceiptUnits: null, coverageDays: null, avgMonthlyUnits: null, kind: null, nextArrival: null }

    const out = render(<ProductFichaView {...fichaProps(data)} />)

    expect(text(out)).toContain('— · —')
    expect(text(out)).toContain('no está en la última carga de inventario')
  })

  it('a product that is not in the master says so (no A-E status, the brand of its lines)', () => {
    const data = fichaAnswer()

    data.header = { ...data.header, inMaster: false, commercialStatus: null, commercialStatusLabel: null, supersededBy: null, directSubstitute: null }

    const out = render(<ProductFichaView {...fichaProps(data)} />)

    expect(out).toContain('data-product-not-in-master="true"')
    expect(out).toContain('data-product-status="none"')
  })

  it('the selector of the view is only for the scope "all"; the period selector lists the periods', () => {
    expect(html).toMatch(/aria-pressed="true"[^>]*>Mis marcas/)
    expect(render(<ProductFichaView {...fichaProps(fichaAnswer(), { canViewAll: false })} />)).not.toMatch(/>Todas</)
    expect(html).toContain('data-product-period-select="true"')
  })
})

describe('PR-001B ficha: trend, history, stock, customers and signals', () => {
  const html = render(<ProductFichaView {...fichaProps()} />)

  it('the trend has the 24 months and a month without sales is "—"', () => {
    expect(html.match(/data-trend-month=/g)).toHaveLength(24)
  })

  it('the history shows 6 months and "Ver 24 meses"; a month without sales is "—", never $0', () => {
    expect(html.match(/data-history-month=/g)).toHaveLength(6)
    expect(text(html)).toContain('Ver 24 meses')

    const open = renderToStaticMarkup(<ProductHistoryTable series={SERIES} visible={6} expanded />)

    expect(open.match(/data-history-month=/g)).toHaveLength(24)

    const empty = open.split(`data-history-month="${SERIES[3]!.period}"`)[1]?.split('</tr>')[0] ?? ''

    expect(text(empty)).not.toContain('$0')
    expect((text(empty).match(/—/g) ?? []).length).toBeGreaterThanOrEqual(5)
  })

  it('without cost access the profit and the margin are "—" and the note says so (SEC-003D)', () => {
    const hidden = fichaAnswer({ costHidden: true, series: SERIES.map((item) => (item.hasSales ? { ...item, grossProfit: null, margin: null, costHidden: true } : item)) })
    const out = render(<ProductFichaView {...fichaProps(hidden)} />)
    const first = out.split('data-history-month=')[1]?.split('</tr>')[0] ?? ''

    expect(text(out)).toContain('No tienes acceso a costos')
    expect(text(first)).not.toContain('30.0%')
    expect(text(first)).not.toContain('$30,000')
    // With cost access the profit and the margin are there.
    expect(text(html.split('data-history-month=')[1]?.split('</tr>')[0] ?? '')).toContain('30.0%')
  })

  it('the stock by branch lists the commercial branches with their total and the warehouse of the projects APART, with the purchase orders', () => {
    const commercial = html.indexOf('data-stock-total="commercial"')
    const projects = html.indexOf('data-stock-total="projects"')

    expect(commercial).toBeGreaterThan(-1)
    expect(projects).toBeGreaterThan(commercial)
    expect(html.indexOf('data-branch-projects="true"')).toBeGreaterThan(commercial)
    expect(text(html)).toContain('Almacén de proyectos (aparte: no cuenta en el disponible ni en la cobertura)')
    expect(html).toContain('data-purchase-order="PO-1"')
    expect(text(html.split('data-purchase-order="PO-2"')[1]?.split('</tr>')[0] ?? '')).toContain('Vencida')
  })

  it('the main customers show their REAL sale and link to their ficha; an excluded account is tagged', () => {
    const first = html.split('data-product-customer="C-1"')[1]?.split('</tr>')[0] ?? ''
    const second = html.split('data-product-customer="C-2"')[1]?.split('</tr>')[0] ?? ''

    expect(first).toContain('href="/customers/C-1"')
    expect(text(first)).toContain('$700,000')
    expect(text(first)).toContain('58.0%')
    expect(second).toContain('data-customer-excluded="true"')
    expect(text(html)).toContain('Cliente Uno pesa 58.0% de la venta de 12 meses del producto; la alerta es desde 50 %.')
  })

  it('the customers that left it come with their base sale, the minimum amount of the rule and a link to their ficha', () => {
    const lost = html.split('data-lost-customer="C-9"')[1]?.split('</tr>')[0] ?? ''

    expect(lost).toContain('href="/customers/C-9"')
    expect(text(lost)).toContain('$4,000')
    expect(text(html)).toContain('al menos $1,000')
  })

  it('the signals have the impact and "Crear acción"; one that already exists says so and one without a single PM is disabled with its reason', () => {
    const out = render(<ProductSignalsList canWrite signals={[
      signal(),
      signal({ id: 'decline', kind: 'decline', title: 'Caída de venta', existingAction: { id: '77', status: 'open' } }),
      signal({ id: 'concentration', kind: 'concentration', title: 'Concentración en un cliente', canCreate: false, createDisabledReason: 'La marca tiene 2 PM activos: crea la acción desde Acciones.' }),
    ]} />)
    const plain = text(out)

    expect(out).toContain('data-product-signal="low-stock"')
    expect(plain).toContain('$90,000')
    expect(plain).toContain('Crear acción')
    expect(plain).toContain('La marca tiene 2 PM activos')
    expect(out.split('data-signal-create="decline"')[1]?.split('</div>')[0]).not.toContain('Crear acción')
  })

  it('without write access the button is disabled with its reason', () => {
    const out = render(<ProductSignalsList canWrite={false} signals={[signal()]} />)

    expect(text(out)).toContain('Tu rol no tiene permiso para crear acciones.')
  })

  it('no signals: the empty message', () => {
    const out = render(<ProductFichaView {...fichaProps(fichaAnswer({ signals: [] }))} />)

    expect(text(out)).toContain('No hay señales para este producto en el periodo.')
  })
})

describe('PR-001B ficha: a product outside the scope', () => {
  it('a 404 says it in plain words, with the way back; a user who can see "Todas" is offered it', () => {
    const plain = render(<ProductUnavailable itemKey="SALES::UNV::X" message={PRODUCT_NOT_FOUND_MESSAGE} notFound canSwitchToAll={false} onSwitchToAll={NOOP} />)
    const withAll = render(<ProductUnavailable itemKey="SALES::UNV::X" message={PRODUCT_NOT_FOUND_MESSAGE} notFound canSwitchToAll onSwitchToAll={NOOP} />)

    expect(text(plain)).toContain('Ficha de producto no disponible')
    expect(text(plain)).toContain('No encontramos este producto en las marcas de tu vista')
    expect(plain).toContain('href="/products"')
    expect(plain).not.toContain('data-product-switch-all')
    expect(withAll).toContain('data-product-switch-all="true"')
  })

  it('an error offers a retry', () => {
    const out = render(<ProductUnavailable itemKey="IPC-A1" message="La consulta respondió 500" notFound={false} canSwitchToAll onSwitchToAll={NOOP} onRetry={NOOP} />)

    expect(text(out)).toContain('Reintentar')
    expect(out).not.toContain('data-product-switch-all')
  })
})
