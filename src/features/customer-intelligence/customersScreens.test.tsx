// CU-001B: the Clientes screens rendered with sample answers of the server (static markup, no network):
// the directory (Mis clientes / Todos, filter, order, pager, "—" before business day 10, "Excluida"), the
// ficha (with and without cost access, brand without PM, signals and their action, 6 months and "Ver 24
// meses"), the customer outside the scope (404) and the Top 10 of the brand page.

import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'

import { AuthProvider } from '../auth/AuthContext'
import type { AuthenticatedUser } from '../auth/authTypes'
import { BrandTopCustomersBlock } from '../brands/components/BrandListTabs'
import type { BrandCustomersResponse } from '../brands/api/brandsTypes'
import { CustomerDirectoryPage } from './pages/CustomerDirectoryPage'
import { CustomerUnavailable } from './pages/CustomerIntelligencePage'
import type {
  CustomerDirectoryResponse,
  CustomerDirectoryRow,
  CustomerFichaResponse,
  CustomerSeriesMonth,
  CustomerSignal,
  CustomerTopRow,
} from './api/customersTypes'
import { CUSTOMER_NOT_FOUND_MESSAGE } from './api/customersApi'
import { CustomerFichaView } from './components/CustomerFichaView'
import { CustomerHistoryTable } from './components/CustomerFichaParts'
import { CustomerSignalsList } from './components/CustomerSignals'
import {
  CustomersDirectoryView,
  type CustomersDirectoryViewProps,
} from './components/CustomersDirectoryView'

const render = (element: ReactElement) =>
  renderToStaticMarkup(<MemoryRouter>{element}</MemoryRouter>)

const text = (html: string) =>
  html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ')

const EVALUATED = { minWorkingDays: 10, elapsed: 21, total: 21, evaluable: true }
const BEFORE_DAY_10 = { minWorkingDays: 10, elapsed: 4, total: 22, evaluable: false }

const row = (overrides: Partial<CustomerDirectoryRow> = {}): CustomerDirectoryRow => ({
  customerId: 'C-100',
  customerName: 'Comercializadora Norte',
  excluded: false,
  status: { code: 'active', label: 'Activo' },
  attention: null,
  revenue: 250_000,
  previousRevenue: 200_000,
  variation: 50_000,
  variationPercentage: 0.25,
  lastPurchaseDate: '2026-11-20',
  daysSinceLastPurchase: 10,
  brands: { count: 4, labels: ['UNV', 'ZKTECO', 'HIKVISION'] },
  ...overrides,
})

const directoryAnswer = (overrides: Partial<CustomerDirectoryResponse> = {}): CustomerDirectoryResponse => ({
  ok: true,
  view: 'mine',
  brandScope: 'assigned',
  period: '2026-11',
  periods: ['2026-11', '2026-10'],
  dataCutoff: '2026-11-30',
  declineEvaluation: EVALUATED,
  kpis: {
    customers: 8251,
    activeCustomers: 120,
    revenue: 5_000_000,
    previousRevenue: 4_000_000,
    variation: 1_000_000,
    variationPercentage: 0.25,
    top10: { revenue: 1_500_000, sharePercent: 0.3 },
    newCustomers: 7,
    recoveredCustomers: 3,
    attentionCustomers: 15,
    excluded: { customers: 2, revenue: 80_000 },
  },
  top10: [{ ...row(), sharePercent: 0.05 } as CustomerTopRow],
  page: { total: 130, hasMore: true, rows: [row()] },
  ...overrides,
})

const call = (data: CustomerDirectoryResponse | null, status: 'loading' | 'error' | 'success' = 'success') => ({
  status,
  data,
  error: null,
  onRetry: () => undefined,
})

const NOOP = () => undefined

const directoryProps = (overrides: Partial<CustomersDirectoryViewProps> = {}): CustomersDirectoryViewProps => ({
  view: 'mine',
  canViewAll: true,
  period: null,
  text: '',
  filter: 'all',
  sort: 'revenue',
  offset: 0,
  summary: call(directoryAnswer()),
  table: call(directoryAnswer()),
  onViewChange: NOOP,
  onPeriodChange: NOOP,
  onTextChange: NOOP,
  onFilterChange: NOOP,
  onSortChange: NOOP,
  onOffsetChange: NOOP,
  ...overrides,
})

describe('CU-001B directory: Mis clientes / Todos', () => {
  it('a user with team-wide scope sees the two buttons, with the current view pressed', () => {
    const mine = render(<CustomersDirectoryView {...directoryProps({ view: 'mine' })} />)
    const all = render(<CustomersDirectoryView {...directoryProps({ view: 'all' })} />)

    expect(text(mine)).toContain('Mis clientes')
    expect(text(mine)).toContain('Todos')
    expect(mine).toMatch(/aria-pressed="true"[^>]*>Mis clientes/)
    expect(mine).toMatch(/aria-pressed="false"[^>]*>Todos/)
    expect(all).toMatch(/aria-pressed="true"[^>]*>Todos/)
    expect(text(all)).toContain('Todos los clientes')
    expect(text(mine)).toContain('Mis clientes (venta en mis marcas)')
  })

  it('a user without team-wide scope sees no selector (never "Todos")', () => {
    const html = render(<CustomersDirectoryView {...directoryProps({ canViewAll: false })} />)

    expect(html).not.toContain('aria-label="Clientes" class')
    expect(html).not.toMatch(/>Todos</)
    expect(html).not.toMatch(/>Mis clientes</)
  })

  const user = (scope: AuthenticatedUser['scope']): AuthenticatedUser => ({
    id: 1, email: 'pm@example.com', name: 'PM', role: scope === 'all' ? 'manager' : 'pm', roleName: 'Rol', scope,
    writeAccess: true, costAccess: true, brandIds: ['UNV'],
  })

  it('the page opens the selector only for the scope "all" (the choice is the shared one)', () => {
    const asManager = render(<AuthProvider user={user('all')}><CustomerDirectoryPage /></AuthProvider>)
    const asPm = render(<AuthProvider user={user('assigned')}><CustomerDirectoryPage /></AuthProvider>)

    expect(text(asManager)).toContain('Mis clientes')
    expect(text(asManager)).toContain('Todos')
    expect(asManager).toContain('aria-label="Clientes"')
    expect(asPm).not.toContain('aria-label="Clientes"')
    expect(asPm).not.toMatch(/>Todos</)
    // Its own calls: while they load, the blocks say so (no data yet).
    expect(text(asPm)).toContain('Cargando')
  })
})

describe('CU-001B directory: indicators, Top 10 and table', () => {
  const html = render(<CustomersDirectoryView {...directoryProps()} />)

  it('shows the 4 indicators and the Top 10 of the period', () => {
    const plain = text(html)

    for (const label of ['Clientes activos', 'Venta del periodo', 'Concentración Top 10', 'Nuevos y recuperados']) {
      expect(plain).toContain(label)
    }

    expect(plain).toContain('15 requieren atención')
    expect(plain).toContain('30.0%')
    expect(plain).toContain('7 nuevos · 3 recuperados')
    expect(html).toContain('data-customers-top10="true"')
    expect(html).toContain('data-top-customer="C-100"')
    expect(plain).toContain('2 cuentas excluidas')
  })

  it('the table has the status, the reason chip, the brands, the sale, the variation and the last purchase', () => {
    const lost = row({
      customerId: 'C-200',
      customerName: 'Perdido SA',
      // CU-001B-HOTFIX2: lost is the STATUS; it has no reason of attention of its own.
      status: { code: 'lost', label: 'Perdido' },
      attention: null,
      variation: -100,
      variationPercentage: -1,
    })
    const decline = row({
      customerId: 'C-300',
      customerName: 'Cae SA',
      attention: { code: 'decline', label: 'Caída' },
      variation: -90_000,
      variationPercentage: -0.45,
    })
    const page = directoryAnswer({ page: { total: 3, hasMore: false, rows: [row(), lost, decline] } })
    const out = render(<CustomersDirectoryView {...directoryProps({ table: call(page) })} />)
    const plain = text(out)

    for (const header of ['Cliente', 'Estado', 'Motivo de atención', 'Marcas', 'Venta', 'Variación', 'Última compra']) {
      expect(plain).toContain(header)
    }

    const lostRow = out.split('data-customer-row="C-200"')[1]?.split('</tr>')[0] ?? ''
    const declineRow = out.split('data-customer-row="C-300"')[1]?.split('</tr>')[0] ?? ''
    const healthyRow = out.split('data-customer-row="C-100"')[1]?.split('</tr>')[0] ?? ''

    expect(lostRow).toContain('data-customer-status="lost"')
    expect(lostRow).not.toContain('data-attention-reason')
    expect(declineRow).toContain('data-attention-kind="declining"')
    expect(text(declineRow)).toContain('Caída −45 %')
    // No reason: "—", and no chip.
    expect(healthyRow).not.toContain('data-attention-reason')
    expect(text(healthyRow)).toContain('4 · UNV, ZKTECO, HIKVISION y 1 más')
    expect(text(healthyRow)).toContain('+25.0%')
    expect(out).toContain('href="/customers/C-100"')
  })

  it('an excluded account is listed with the tag "Excluida"', () => {
    const excluded = row({ customerId: 'C-900', customerName: 'Cuenta genérica', excluded: true })
    const out = render(<CustomersDirectoryView {...directoryProps({ table: call(directoryAnswer({ page: { total: 1, hasMore: false, rows: [excluded] } })) })} />)
    const excludedRow = out.split('data-customer-row="C-900"')[1]?.split('</tr>')[0] ?? ''

    expect(excludedRow).toContain('data-customer-excluded="true"')
    expect(text(excludedRow)).toContain('Excluida')
    expect(text(out)).toContain('Cuenta genérica o del fabricante')
  })
})

describe('CU-001B-HOTFIX1 directory: the universe of 12 months', () => {
  it('the header says how many customers have a sale in the last 12 months (the universe, not the filter)', () => {
    const out = render(<CustomersDirectoryView {...directoryProps()} />)

    expect(text(out)).toContain('8,251 clientes con venta en los últimos 12 meses')
    // Without a filter or a search the number of the filter is not repeated.
    expect(text(out)).not.toContain('en este filtro')
  })

  it('with a filter on, it also says how many are in the filter', () => {
    const out = render(<CustomersDirectoryView {...directoryProps({ filter: 'attention', table: call(directoryAnswer({ page: { total: 6197, hasMore: true, rows: [row()] } })) })} />)

    expect(text(out)).toContain('8,251 clientes con venta en los últimos 12 meses · 6,197 en este filtro')
  })

  it('the table explains the universe and where a customer outside of it can still be opened', () => {
    expect(text(render(<CustomersDirectoryView {...directoryProps()} />))).toContain('Los de más de 12 meses no se listan ni cuentan; su ficha se abre por el buscador o por un enlace')
  })
})

describe('CU-001B-HOTFIX2 "requieren atención" is por recuperar and caída only', () => {
  it('the indicator says how many require attention and, apart, how many are inactive or lost (the status)', () => {
    const answer = directoryAnswer({
      kpis: { ...directoryAnswer().kpis!, attentionCustomers: 2219, idleCustomers: 2280, belowMinimum: { to_recover: 10, decline: 20 } },
    })
    const out = text(render(<CustomersDirectoryView {...directoryProps({ summary: call(answer) })} />))

    expect(out).toContain('2,219 requieren atención')
    expect(out).toContain('2,280 inactivos y perdidos (estado del cliente): no cuentan en &quot;requieren atención&quot;')
  })

  it('the table explains what "requieren atención" is, with the minimum, and that Inactivo / Perdido are the status', () => {
    const out = text(render(<CustomersDirectoryView {...directoryProps()} />))

    expect(out).toContain('Requieren atención: por recuperar')
    expect(out).toContain('al menos $1,000')
    expect(out).toContain('Inactivo y Perdido son el estado del cliente')
  })

  it('a lost or inactive customer shows its status chip and NO reason chip; por recuperar and caída do', () => {
    const idle = row({ customerId: 'I-1', status: { code: 'inactive', label: 'Inactivo' }, attention: null })
    const recover = row({ customerId: 'R-1', attention: { code: 'to_recover', label: 'Por recuperar' } })
    const out = render(<CustomersDirectoryView {...directoryProps({ table: call(directoryAnswer({ page: { total: 2, hasMore: false, rows: [idle, recover] } })) })} />)
    const idleRow = out.split('data-customer-row="I-1"')[1]?.split('</tr>')[0] ?? ''
    const recoverRow = out.split('data-customer-row="R-1"')[1]?.split('</tr>')[0] ?? ''

    expect(idleRow).toContain('data-customer-status="inactive"')
    expect(idleRow).not.toContain('data-attention-reason')
    expect(recoverRow).toContain('data-attention-reason="true"')
    expect(text(recoverRow)).toContain('Por recuperar')
  })
})

describe('CU-001B directory: filter, order and pager', () => {
  it('the filter "Requieren atención" and the 4 orders are options of the screen, with the chosen ones selected', () => {
    const out = render(<CustomersDirectoryView {...directoryProps({ filter: 'attention', sort: 'decline' })} />)

    expect(out).toMatch(/<option value="attention" selected/)
    expect(out).toMatch(/<option value="decline" selected/)

    for (const label of ['Venta', 'Mayor crecimiento ($)', 'Mayor caída ($)', 'Última compra', 'Requieren atención', 'Todos los clientes']) {
      expect(text(out)).toContain(label)
    }
  })

  it('CU-001B-HOTFIX2: "Inactivos y perdidos" is its own filter, next to "Requieren atención"', () => {
    const out = render(<CustomersDirectoryView {...directoryProps({ filter: 'idle' })} />)

    expect(out).toMatch(/<option value="idle" selected/)
    expect(text(out)).toContain('Inactivos y perdidos')
    expect(text(out)).toContain('Requieren atención')
  })

  it('the pager shows the range of the page of 50 and enables Siguiente / Anterior as the server says', () => {
    const first = render(<CustomersDirectoryView {...directoryProps({ offset: 0 })} />)
    const middle = render(<CustomersDirectoryView {...directoryProps({ offset: 50, table: call(directoryAnswer({ page: { total: 130, hasMore: true, rows: [row()] } })) })} />)
    const last = render(<CustomersDirectoryView {...directoryProps({ offset: 100, table: call(directoryAnswer({ page: { total: 130, hasMore: false, rows: [row()] } })) })} />)

    expect(text(first)).toContain('1–50 de 130')
    expect(text(middle)).toContain('51–100 de 130')
    expect(text(last)).toContain('101–130 de 130')
    expect(first).toMatch(/disabled=""[^>]*>Anterior/)
    expect(first).not.toMatch(/disabled=""[^>]*>Siguiente/)
    expect(last).toMatch(/disabled=""[^>]*>Siguiente/)
    expect(last).not.toMatch(/disabled=""[^>]*>Anterior/)
  })

  it('without more pages there is no pager', () => {
    const out = render(<CustomersDirectoryView {...directoryProps({ table: call(directoryAnswer({ page: { total: 1, hasMore: false, rows: [row()] } })) })} />)

    expect(text(out)).not.toContain('Siguiente')
  })

  it('no rows: the empty message (a filter without customers)', () => {
    const out = render(<CustomersDirectoryView {...directoryProps({ table: call(directoryAnswer({ page: { total: 0, hasMore: false, rows: [] } })) })} />)

    expect(text(out)).toContain('No hay clientes que coincidan con el filtro.')
  })

  it('a call that failed says so and offers to retry, without hiding the other block', () => {
    const failed = { status: 'error' as const, data: null, error: new Error('La consulta respondió 500'), onRetry: NOOP }
    const out = render(<CustomersDirectoryView {...directoryProps({ table: failed })} />)

    expect(text(out)).toContain('La consulta respondió 500')
    expect(text(out)).toContain('Reintentar')
    expect(text(out)).toContain('Clientes activos')
  })
})

describe('CU-001B directory: the variation before business day 10 of an open month', () => {
  it('is "—" in the table, the indicator and the Top 10, with the note', () => {
    const early = directoryAnswer({
      declineEvaluation: BEFORE_DAY_10,
      kpis: { ...directoryAnswer().kpis!, variation: null, variationPercentage: null },
      top10: [{ ...row({ variation: null, variationPercentage: null }), sharePercent: 0.05 }],
      page: { total: 1, hasMore: false, rows: [row({ variation: null, variationPercentage: null })] },
    })
    const out = render(<CustomersDirectoryView {...directoryProps({ summary: call(early), table: call(early) })} />)
    const tableRow = out.split('data-customer-row="C-100"')[1]?.split('</tr>')[0] ?? ''
    const topRow = out.split('data-top-customer="C-100"')[1]?.split('</tr>')[0] ?? ''

    expect(text(tableRow)).not.toMatch(/[+−-]\d+\.\d%/)
    expect(text(tableRow)).toContain('—')
    expect(text(topRow)).not.toMatch(/[+−-]\d+\.\d%/)
    expect(text(out)).toContain('Variación: —')
    expect(text(out)).toContain('Se compara a partir del día hábil 10')
  })

  it('from day 10 (and in a closed month) the variation is visible and there is no note', () => {
    const out = render(<CustomersDirectoryView {...directoryProps()} />)

    expect(text(out)).toContain('+25.0%')
    expect(text(out)).not.toContain('Se compara a partir del día hábil')
  })
})

// -- Ficha --------------------------------------------------------------------------------

const month = (period: string, revenue: number | null, overrides: Partial<CustomerSeriesMonth> = {}): CustomerSeriesMonth => ({
  period,
  hasSales: revenue !== null,
  revenue,
  grossProfit: revenue === null ? null : revenue * 0.2,
  margin: revenue === null ? null : 0.2,
  costHidden: false,
  documents: revenue === null ? null : 3,
  products: revenue === null ? null : 5,
  brands: revenue === null ? null : 2,
  ...overrides,
})

/** 24 months ending at 2026-11. */
const series24 = (overrides: (period: string, index: number) => Partial<CustomerSeriesMonth> = () => ({})): CustomerSeriesMonth[] =>
  Array.from({ length: 24 }, (_, index) => {
    const total = 2024 * 12 + 11 + index
    const period = `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`

    return month(period, index === 3 ? null : 1000 + index * 100, overrides(period, index))
  })

const signal = (overrides: Partial<CustomerSignal> = {}): CustomerSignal => ({
  id: 'left-brand:UNV',
  kind: 'left_brand',
  category: 'risk',
  brandKey: 'UNV',
  brandLabel: 'UNV',
  impact: 120_000,
  title: 'Dejó de comprar UNV',
  detail: 'Compró UNV en septiembre de 2026 y no compró en los 2 meses completos siguientes.',
  evidence: {},
  ruleCode: 'customer.left-brand',
  create: {
    brandId: 'UNV',
    periodId: '2026-11',
    title: 'Dejó de comprar UNV',
    description: 'detalle',
    horizon: 'short',
    origin: 'rule',
    originRuleCode: 'customer.left-brand',
    originEntityType: 'customer',
    originEntityId: 'C-100',
    metricKind: 'revenue',
    evidence: {},
  },
  existingAction: null,
  canCreate: true,
  createDisabledReason: null,
  ...overrides,
})

const ficha = (overrides: Partial<CustomerFichaResponse> = {}): CustomerFichaResponse => ({
  ok: true,
  view: 'mine',
  brandScope: 'assigned',
  period: '2026-11',
  periods: ['2026-11', '2026-10'],
  dataCutoff: '2026-11-30',
  comparison: { currentFrom: '2026-11-01', currentTo: '2026-11-30', previousFrom: '2026-10-01', previousTo: '2026-10-30' },
  declineEvaluation: EVALUATED,
  brand: null,
  costHidden: false,
  visibleMonths: 6,
  header: {
    customerId: 'C-100',
    customerName: 'Comercializadora Norte',
    excluded: false,
    status: { code: 'active', label: 'Activo' },
    kam: 'Laura Pérez',
    salesRep: null,
    brandOptions: [{ id: '', label: 'Todas las marcas' }, { id: 'UNV', label: 'UNV' }, { id: 'ZKTECO', label: 'ZKTECO' }],
  },
  kpis: {
    period: { revenue: 250_000, previousRevenue: 200_000, variation: 50_000, variationPercentage: 0.25 },
    year: { revenue: 2_400_000, previousRevenue: 2_000_000, variation: 400_000, variationPercentage: 0.2, from: '2025-11', to: '2026-10' },
    lastPurchase: { date: '2026-11-20', days: 10 },
    active: { brands: 2, products: 37 },
  },
  series: series24(),
  brandMix: [
    {
      brandKey: 'UNV', brandLabel: 'UNV', revenue12: 1_800_000, positiveMonths12: 12, active12: true, previousRevenue12: 1_500_000,
      variation: 300_000, variationPercentage: 0.2, lastPurchaseDate: '2026-11-20',
      pms: [{ id: 7, name: 'Ana Gómez' }], pmLabel: 'Ana Gómez', canCreateAction: true, createActionDisabledReason: null, excluded: false,
    },
    {
      brandKey: 'ZKTECO', brandLabel: 'ZKTECO', revenue12: 600_000, positiveMonths12: 9, active12: true, previousRevenue12: 500_000,
      variation: 100_000, variationPercentage: 0.2, lastPurchaseDate: '2026-10-02',
      pms: [], pmLabel: '—', canCreateAction: false, createActionDisabledReason: 'La marca no tiene un PM activo asignado.', excluded: false,
    },
  ],
  products: {
    top: [{ itemKey: 'IPC-A', itemCode: 'IPC-A1', model: 'Cámara bala 2MP', revenue: 90_000, quantity: 30, lastPurchaseDate: '2026-11-20' }],
    left: [{ itemKey: 'NVR-8', itemCode: 'NVR-8', model: 'NVR 8 canales', brandKey: 'UNV', brandLabel: 'UNV', baseRevenue: 45_000 }],
  },
  signals: [signal()],
  ...overrides,
})

const fichaProps = {
  view: 'mine' as const,
  canViewAll: true,
  canWrite: true,
  onViewChange: NOOP,
  onBrandChange: NOOP,
  onPeriodChange: NOOP,
}

describe('CU-001B ficha: the order of the sketch', () => {
  const out = render(<CustomerFichaView data={ficha()} {...fichaProps} />)
  const plain = text(out)

  it('header: name, code, status, KAM, representative, brand and period', () => {
    expect(plain).toContain('Comercializadora Norte')
    expect(out).toContain('data-customer-code="true"')
    expect(out).toContain('data-customer-status="active"')
    expect(plain).toContain('KAM: Laura Pérez')
    // The representative that the master does not have is "—", never invented.
    expect(plain).toContain('Representante: —')
    expect(out).toContain('data-customer-brand-select="true"')
    expect(plain).toContain('Todas las marcas')
    expect(out).toContain('data-customer-period-select="true"')
    expect(plain).toContain('Noviembre de 2026')
  })

  it('has the 7 sections in the order of the sketch', () => {
    const markers = [
      'data-customer-kpis',
      'Tendencia de 24 meses',
      'Historial mensual',
      'Mezcla por marca',
      'Productos que más compra',
      'Dejó de comprar',
      'Señales',
    ].map((marker) => out.indexOf(marker))

    expect(markers.every((index) => index >= 0)).toBe(true)
    expect([...markers].sort((a, b) => a - b)).toEqual(markers)
  })

  it('the 4 indicators', () => {
    for (const label of ['Periodo contra equivalente', '12 meses contra 12 previos', 'Última compra', 'Marcas · productos activos']) {
      expect(plain).toContain(label)
    }

    expect(plain).toContain('2 · 37')
    expect(plain).toContain('+25.0%')
  })

  it('does not have the retired figures: health 0–100, probabilities, active frequency', () => {
    for (const retired of ['Salud', 'Probabilidad', 'Frecuencia activa', 'Customer Decision', 'Riesgo de abandono']) {
      expect(plain).not.toContain(retired)
    }
  })

  it('products: key and model of the top and of what it stopped buying', () => {
    expect(plain).toContain('IPC-A1')
    expect(plain).toContain('Cámara bala 2MP')
    expect(plain).toContain('NVR-8')
    expect(plain).toContain('NVR 8 canales')
  })
})

describe('CU-001B ficha: monthly history (6 visible, "Ver 24 meses")', () => {
  const rowsOf = (html: string) => (html.match(/data-history-month=/g) ?? []).length

  it('shows 6 months and the button to see the 24', () => {
    const out = render(<CustomerFichaView data={ficha()} {...fichaProps} />)

    expect(rowsOf(out)).toBe(6)
    expect(out).toContain('data-history-toggle="true"')
    expect(text(out)).toContain('Ver 24 meses')
    // The newest first.
    expect(out.indexOf('data-history-month="2026-11"')).toBeLessThan(out.indexOf('data-history-month="2026-10"'))
  })

  it('expanded: the 24 months; a month without sales is "—" (never $0)', () => {
    const html = render(<CustomerHistoryTable series={ficha().series} visible={6} expanded />)
    const withoutSales = html.split('data-history-month="2025-03"')[1]?.split('</tr>')[0] ?? ''

    expect(rowsOf(html)).toBe(24)
    expect(text(withoutSales)).not.toContain('$0')
    expect((text(withoutSales).match(/—/g) ?? []).length).toBeGreaterThanOrEqual(6)
  })
})

describe('CU-001B ficha: cost access (SEC-003D)', () => {
  it('with cost access: the profit and the margin of the months', () => {
    const out = render(<CustomerFichaView data={ficha()} {...fichaProps} />)
    const latest = out.split('data-history-month="2026-11"')[1]?.split('</tr>')[0] ?? ''

    expect(text(latest)).toContain('$660')
    expect(text(latest)).toContain('20.0%')
    expect(text(out)).not.toContain('No tienes acceso a costos')
  })

  it('without it: the profit and the margin are "—" in the months that the server hid, with the note', () => {
    const hidden = ficha({
      costHidden: true,
      series: series24((_period, index) => (index >= 18 ? { grossProfit: null, margin: null, costHidden: true } : {})),
    })
    const out = render(<CustomerFichaView data={hidden} {...fichaProps} />)
    const latest = out.split('data-history-month="2026-11"')[1]?.split('</tr>')[0] ?? ''
    const cells = (latest.match(/<td[^>]*>.*?<\/td>/g) ?? []).map((cell) => text(cell).trim())

    expect(text(out)).toContain('No tienes acceso a costos')
    // Mes, Venta, Utilidad, Margen: the profit and the margin are "—", the sale stays.
    expect(cells[1]).toBe('$3,300')
    expect(cells[2]).toBe('—')
    expect(cells[3]).toBe('—')
    expect(latest).not.toMatch(/\$0(?![\d,])|0\.0%/)
  })
})

describe('CU-001B ficha: brand mix and PM', () => {
  it('shows the PM of each brand and "—" for the brand without one', () => {
    const out = render(<CustomerFichaView data={ficha()} {...fichaProps} />)
    const unv = out.split('data-mix-brand="UNV"')[1]?.split('</tr>')[0] ?? ''
    const zk = out.split('data-mix-brand="ZKTECO"')[1]?.split('</tr>')[0] ?? ''

    expect(text(unv)).toContain('Ana Gómez')
    expect(zk).toContain('data-mix-pm="—"')
    expect(text(zk)).toContain('—')
    // The reason is the tooltip of the cell.
    expect(zk).toContain('title="La marca no tiene un PM activo asignado."')
  })
})

describe('CU-001B ficha: signals and "Crear acción"', () => {
  it('a signal with PM: the button is enabled', () => {
    const out = render(<CustomerSignalsList signals={[signal()]} canWrite />)
    const card = out.split('data-signal-create="left-brand:UNV"')[1] ?? ''

    expect(text(out)).toContain('Dejó de comprar UNV')
    expect(text(out)).toContain('$120,000')
    expect(card).toContain('Crear acción')
    expect(card).not.toContain('disabled=""')
  })

  it('a brand without PM: the button is disabled and says why (the server would answer 409)', () => {
    const reason = 'La marca no tiene un PM activo asignado.'
    const out = render(<CustomerSignalsList signals={[signal({ canCreate: false, createDisabledReason: reason })]} canWrite />)

    expect(out).toMatch(/<button[^>]*disabled=""[^>]*title="La marca no tiene un PM activo asignado\."[^>]*>Crear acción/)
    expect(out).toContain('data-signal-disabled-reason="true"')
    expect(text(out)).toContain(reason)
  })

  it('without write access: disabled with its reason', () => {
    const out = render(<CustomerSignalsList signals={[signal()]} canWrite={false} />)

    expect(out).toMatch(/<button[^>]*disabled=""/)
    expect(text(out)).toContain('Tu rol no tiene permiso para crear acciones.')
  })

  it('an action that already exists is shown, with its number and the link (no button)', () => {
    const out = render(<CustomerSignalsList signals={[signal({ existingAction: { id: '55', status: 'open' } })]} canWrite />)

    expect(out).toContain('data-create-outcome="exists"')
    expect(text(out)).toContain('Ya existe una acción abierta (#55)')
    expect(out).not.toContain('>Crear acción<')
    expect(out).toContain('href="/actions"')
  })

  it('risks first and then the opportunities; the opportunity "crece en una marca" is marked', () => {
    const opportunity = signal({
      id: 'grows-in-brand:ZKTECO',
      kind: 'grows_in_brand',
      category: 'opportunity',
      brandKey: 'ZKTECO',
      brandLabel: 'ZKTECO',
      title: 'Crece en ZKTECO',
      impact: 40_000,
      profile: { code: 'recurrent', label: 'Recurrente', actionLabel: null, saleTypeLabel: 'Venta múltiple' },
    })
    const out = render(<CustomerSignalsList signals={[signal(), opportunity]} canWrite />)

    expect(out.indexOf('Riesgos')).toBeLessThan(out.indexOf('Oportunidades'))
    expect(out).toContain('data-signal-category="opportunity"')
    expect(text(out)).toContain('Crece en una marca')
    expect(text(out)).toContain('+$40,000')
  })

  it('the ficha without signals says so; an excluded account says why', () => {
    const none = render(<CustomerFichaView data={ficha({ signals: [] })} {...fichaProps} />)
    const excluded = render(<CustomerFichaView data={ficha({ signals: [], header: { ...ficha().header, excluded: true } })} {...fichaProps} />)

    expect(text(none)).toContain('No hay señales para este cliente en el periodo.')
    expect(text(excluded)).toContain('Una cuenta excluida no genera señales.')
    expect(excluded).toContain('data-customer-excluded="true"')
  })
})

describe('CU-001B ficha: the variation before business day 10', () => {
  it('"—" in the period indicator, with the note; the 12 months keep their variation', () => {
    const early = ficha({
      declineEvaluation: BEFORE_DAY_10,
      kpis: { ...ficha().kpis, period: { revenue: 90_000, previousRevenue: 200_000, variation: null, variationPercentage: null } },
    })
    const out = render(<CustomerFichaView data={early} {...fichaProps} />)

    expect(text(out)).toContain('Variación — · equivalente $200,000')
    expect(text(out)).toContain('Se compara a partir del día hábil 10')
    expect(text(out)).toContain('Variación +20.0% · previos $2,000,000')
  })
})

describe('CU-001B a customer outside the scope (404)', () => {
  it('says it in plain words, with the way back; no bare status', () => {
    const out = render(
      <CustomerUnavailable customerId="C-404" message={CUSTOMER_NOT_FOUND_MESSAGE} notFound canSwitchToAll={false} onSwitchToAll={NOOP} />,
    )

    expect(text(out)).toContain('Ficha de cliente no disponible')
    expect(text(out)).toContain('C-404')
    expect(text(out)).toContain('No encontramos este cliente en las marcas de tu vista')
    expect(out).toContain('href="/customers"')
    expect(out).not.toContain('data-customer-switch-all')
    expect(text(out)).not.toMatch(/\b404\b.*\b404\b/)
  })

  it('a user with team-wide scope who looks at "Mis clientes" can look in "Todos"', () => {
    const out = render(
      <CustomerUnavailable customerId="C-404" message={CUSTOMER_NOT_FOUND_MESSAGE} notFound canSwitchToAll onSwitchToAll={NOOP} />,
    )

    expect(out).toContain('data-customer-switch-all="true"')
    expect(text(out)).toContain('Buscar en Todos los clientes')
  })

  it('another error offers to retry instead', () => {
    const out = render(
      <CustomerUnavailable customerId="C-1" message="La consulta respondió 500" notFound={false} canSwitchToAll onSwitchToAll={NOOP} onRetry={NOOP} />,
    )

    expect(text(out)).toContain('Reintentar')
    expect(out).not.toContain('data-customer-switch-all')
  })
})

// -- Top 10 of the brand page --------------------------------------------------------------

describe('CU-001B brand page, Clientes tab: Top 10 and concentration of the period', () => {
  const brandAnswer = (overrides: Partial<BrandCustomersResponse> = {}): BrandCustomersResponse => ({
    ok: true,
    view: 'mine',
    brandKey: 'UNV',
    brandLabel: 'UNV',
    period: '2026-11',
    periods: ['2026-11'],
    dataCutoff: '2026-11-30',
    costHidden: false,
    filter: 'activos',
    limit: 50,
    offset: 0,
    counts: null,
    hasMore: false,
    rows: [],
    declineEvaluation: EVALUATED,
    top10: [
      { customerId: 'C-1', customerName: 'Uno SA', revenue: 600_000, previousRevenue: 500_000, variationPercentage: 0.2, sharePercent: 0.4, lastSaleDate: '2026-11-25' },
      { customerId: 'C-2', customerName: 'Dos SA', revenue: 300_000, previousRevenue: 400_000, variationPercentage: -0.25, sharePercent: 0.2, lastSaleDate: '2026-11-10' },
    ],
    concentration: { top10Revenue: 900_000, totalRevenue: 1_500_000, sharePercent: 0.6 },
    ...overrides,
  } as unknown as BrandCustomersResponse)

  it('shows the concentration and each customer with a link to its ficha with the brand', () => {
    const out = render(<BrandTopCustomersBlock data={brandAnswer()} status="success" period="2026-11" />)

    expect(text(out)).toContain('Top 10 del periodo')
    expect(text(out)).toContain('Concentración 60.0%')
    expect(text(out)).toContain('$900,000 de $1,500,000')
    expect(out).toContain('data-brand-top10="true"')
    expect(out).toContain('href="/customers/C-1?brand=UNV&amp;period=2026-11"')
    expect(text(out)).toContain('Uno SA')
    expect(text(out)).toContain('+20.0%')
  })

  it('before business day 10 the variation of the Top 10 is "—"', () => {
    const out = render(<BrandTopCustomersBlock data={brandAnswer({ declineEvaluation: BEFORE_DAY_10 })} status="success" period={null} />)

    // Neither the +20 % nor the -25 % of the sample, whatever the minus sign is.
    expect(text(out)).not.toMatch(/[+−-]\s?(20|25)\.0%/)
    // The share of the sale stays: only the comparison waits.
    expect(text(out)).toContain('40.0%')
  })

  it('without customers with sales: says so (no empty table)', () => {
    const out = render(<BrandTopCustomersBlock data={brandAnswer({ top10: [], concentration: null })} status="success" period={null} />)

    expect(text(out)).toContain('No hay clientes con venta en esta marca en el periodo.')
    expect(out).not.toContain('data-top-customer')
  })
})
