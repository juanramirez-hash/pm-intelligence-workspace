// CU-001A: simulation that compares, over the REAL data, what "Clientes" shows today (the model that
// the browser builds from ALL the sales) with what the server computes (customersService.js), for a
// sample of customers: the 200 with the most revenue, 100 at random and, optionally, the scope of a PM.
//
// The "today" side is the real code of the browser: apiDataRepository loads the datasets through fetch,
// buildBusinessIntelligence builds the repository and buildCustomerIntelligence gives the lifecycle that
// core/analytics/customers had. The server side is injected (ServerCustomersApi): in production the
// entry wires it to the services of the server, so nothing goes through HTTP nor needs a session.
// It writes nothing.
//
// Differences are reported BY TYPE. Some types are known and are reported, never hidden: the invoices
// (documents) and the distinct products of a month (the server counts the ERP key; the browser
// reconciles with the product master) and the status (the new rule uses the comparable window, the old
// one the whole previous month). The other types must be zero.

import {
  buildBusinessIntelligence,
} from '../../../core/business/buildBusinessIntelligence'

import {
  buildCustomerIntelligence,
} from '../../../core/analytics/customers'

import {
  apiDataRepository,
} from '../../data-center/repositories/apiDataRepository'

/** What the simulation reads of the server (the entry fills it with the services). */
export interface ServerFicha {
  header: { customerName: string, excluded: boolean, status: { code: string } }
  kpis: { period: { revenue: number }, active: { brands: number, products: number } }
  series: Array<{
    period: string
    hasSales: boolean
    revenue: number | null
    grossProfit: number | null
    costHidden: boolean
    documents: number | null
    products: number | null
    brands: number | null
  }>
  brandMix: Array<{ brandKey: string, revenue12: number, positiveMonths12: number, active12: boolean }>
}

export interface ServerDirectoryRow {
  customerId: string
  customerName: string
  excluded: boolean
  status: { code: string }
  revenue: number
}

export interface ServerConsistency {
  factRows: number
  viewRows: number
  differentRows: number
  samples: Array<Record<string, unknown>>
}

export interface ServerCustomersApi {
  period: string
  cutoff: string
  /** The 12 closed months the brand mix uses: [from, to]. */
  yearWindow: [string, string]
  brandKey(brand: string): string
  directory(): Promise<{ rows: ServerDirectoryRow[], revenue: number, excludedRevenue: number }>
  ficha(customerId: string): Promise<ServerFicha | null>
  consistency(): Promise<ServerConsistency>
}

export type DifferenceKind =
  | 'period-revenue'
  | 'directory-revenue'
  | 'history-revenue'
  | 'history-gross-profit'
  | 'history-brands'
  | 'history-documents'
  | 'history-products'
  | 'brands-12m'
  | 'name'
  | 'status'
  | 'view-consistency'
  | 'directory-total'

/** Reported, never hidden, but they do not fail the run: they differ by design (see the header). */
export const KNOWN_KINDS: readonly DifferenceKind[] = ['history-documents', 'history-products', 'status']

export interface KindReport {
  compared: number
  different: number
  samples: string[]
}

export interface CustomerSimulationReport {
  scope: string
  period: string
  cutoff: string
  customersWithSales: number
  sampled: { top: number, random: number, total: number }
  kinds: Record<DifferenceKind, KindReport>
  statusTransitions: Array<{ from: string, to: string, count: number }>
  consistency: ServerConsistency
  directory: { serverCustomers: number, clientCustomers: number, serverRevenue: number, excludedRevenue: number, clientRevenue: number, manufacturerRevenue: number }
  failingKinds: DifferenceKind[]
  seconds: { loading: number, model: number, comparing: number }
}

const TOLERANCE = 0.005
const ALL_KINDS: DifferenceKind[] = [
  'period-revenue',
  'directory-revenue',
  'history-revenue',
  'history-gross-profit',
  'history-brands',
  'history-documents',
  'history-products',
  'brands-12m',
  'name',
  'status',
  'view-consistency',
  'directory-total',
]

function emptyKinds(): Record<DifferenceKind, KindReport> {
  return Object.fromEntries(
    ALL_KINDS.map((kind) => [kind, { compared: 0, different: 0, samples: [] as string[] }]),
  ) as unknown as Record<DifferenceKind, KindReport>
}

/** Deterministic pseudo-random numbers (mulberry32): the same sample in every run. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0

  return () => {
    state = (state + 0x6D2B79F5) >>> 0

    let value = state

    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)

    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

/** The 200 with the most revenue and 100 at random among the rest, deterministic. */
export function pickSample<T extends { id: string, revenue: number }>(
  customers: readonly T[],
  top = 200,
  random = 100,
  seed = 20261202,
): { top: T[], random: T[] } {
  const sorted = [...customers].sort((a, b) => b.revenue - a.revenue || a.id.localeCompare(b.id))
  const head = sorted.slice(0, top)
  const rest = sorted.slice(top)
  const next = seededRandom(seed)
  const picked: T[] = []

  while (picked.length < random && rest.length > 0) {
    picked.push(rest.splice(Math.floor(next() * rest.length), 1)[0]!)
  }

  return { top: head, random: picked }
}

export async function simulateCustomers(
  api: ServerCustomersApi,
  options: { maxSamples?: number, top?: number, random?: number, scope?: string } = {},
): Promise<CustomerSimulationReport> {
  const startedAt = Date.now()

  const [sales, customerMaster, productMaster] = await Promise.all([
    apiDataRepository.loadSalesDataset(),
    apiDataRepository.loadCustomerMasterDataset(),
    apiDataRepository.loadProductMasterDataset(),
  ])

  const loaded = Date.now()

  // What the screens of Clientes built before CU-001: the repository of sales + customers + products.
  const { repository } = buildBusinessIntelligence(sales?.normalizedRows ?? [], {
    customerMaster: customerMaster?.normalizedRows ?? [],
    productMaster: productMaster?.normalizedRows ?? [],
    salesCostHidden: sales?.costHidden === true,
  })

  const modelled = Date.now()
  const kinds = emptyKinds()
  const record = (kind: DifferenceKind, same: boolean, detail: string, max = options.maxSamples ?? 10) => {
    const report = kinds[kind]

    report.compared += 1

    if (!same) {
      report.different += 1

      if (report.samples.length < max) {
        report.samples.push(detail)
      }
    }
  }
  const close = (a: number | null, b: number | null) => Math.abs((a ?? 0) - (b ?? 0)) <= TOLERANCE

  const currentPeriod = api.period
  const [yearFrom, yearTo] = api.yearWindow
  const customers = repository.getCustomers().filter((customer) => customer.revenue !== 0)
  const sample = pickSample(
    customers.map((customer) => ({ id: customer.id, revenue: customer.revenue })),
    options.top ?? 200,
    options.random ?? 100,
  )
  const sampled = [...sample.top, ...sample.random]

  // The directory and the lifecycle of the old rule, for every customer.
  const directory = await api.directory()
  const serverRows = new Map(directory.rows.map((row) => [row.customerId, row]))
  const lifecycle = new Map(
    (buildCustomerIntelligence(repository, api.cutoff)?.customers ?? []).map((item) => [item.customerId, item.lifecycleStatus]),
  )

  let clientRevenue = 0
  let manufacturerRevenue = 0

  for (const customer of customers) {
    const revenue = repository.customer.findPeriod(customer.id, currentPeriod)?.revenue ?? 0

    clientRevenue += revenue

    if (!serverRows.has(customer.id)) {
      manufacturerRevenue += revenue
    }
  }

  const transitions = new Map<string, number>()

  for (const row of directory.rows) {
    const client = repository.findCustomer(row.customerId)

    if (!client) {
      continue
    }

    const clientPeriodRevenue = repository.customer.findPeriod(row.customerId, currentPeriod)?.revenue ?? 0

    record(
      'directory-revenue',
      close(row.revenue, clientPeriodRevenue),
      `${row.customerId}: servidor ${row.revenue} · hoy ${clientPeriodRevenue}`,
    )

    const old = lifecycle.get(row.customerId)

    if (old && !row.excluded) {
      record('status', old === row.status.code, `${row.customerId}: hoy ${old} · servidor ${row.status.code}`)

      const key = `${old}|${row.status.code}`

      transitions.set(key, (transitions.get(key) ?? 0) + (old === row.status.code ? 0 : 1))
    }
  }

  for (const entry of sampled) {
    const id = entry.id
    const client = repository.findCustomer(id)
    const ficha = await api.ficha(id)

    if (!client || !ficha) {
      record('name', false, `${id}: ${ficha ? 'no existe hoy' : 'sin ficha en el servidor'}`)
      continue
    }

    record('name', ficha.header.customerName === client.name, `${id}: servidor "${ficha.header.customerName}" · hoy "${client.name}"`)

    const clientPeriods = new Map(repository.customer.findPeriodsByCustomerId(id).map((period) => [period.periodId, period]))
    const current = clientPeriods.get(currentPeriod)?.revenue ?? 0

    record('period-revenue', close(ficha.kpis.period.revenue, current), `${id}: servidor ${ficha.kpis.period.revenue} · hoy ${current}`)

    for (const month of ficha.series) {
      const clientMonth = clientPeriods.get(month.period)

      record(
        'history-revenue',
        close(month.revenue, clientMonth?.revenue ?? 0),
        `${id} ${month.period}: servidor ${month.revenue} · hoy ${clientMonth?.revenue ?? 0}`,
      )

      if (month.hasSales && !month.costHidden) {
        record(
          'history-gross-profit',
          close(month.grossProfit, clientMonth?.grossProfit ?? 0),
          `${id} ${month.period}: servidor ${month.grossProfit} · hoy ${clientMonth?.grossProfit ?? 0}`,
        )
      }

      if (month.hasSales) {
        record(
          'history-brands',
          month.brands === (clientMonth?.brands.size ?? 0),
          `${id} ${month.period}: servidor ${month.brands} marcas · hoy ${clientMonth?.brands.size ?? 0}`,
        )
        record(
          'history-documents',
          month.documents === (clientMonth?.documents ?? 0),
          `${id} ${month.period}: servidor ${month.documents} · hoy ${clientMonth?.documents ?? 0}`,
        )
        record(
          'history-products',
          month.products === (clientMonth?.products.size ?? 0),
          `${id} ${month.period}: servidor ${month.products} · hoy ${clientMonth?.products.size ?? 0}`,
        )
      }
    }

    // The brands bought in the 12 closed months.
    const clientBrands = new Set(
      repository.customerBrand
        .findPeriodsByCustomerId(id)
        .filter((period) => period.periodId >= yearFrom && period.periodId <= yearTo && period.revenue > 0)
        .map((period) => api.brandKey(period.brandId)),
    )
    // A brand is active when the customer bought it in some month of the 12 closed months (not by the net of the 12).
    const serverBrands = new Set(ficha.brandMix.filter((brand) => brand.active12).map((brand) => brand.brandKey))
    const same =
      clientBrands.size === serverBrands.size && [...clientBrands].every((brand) => serverBrands.has(brand))
    const differing = [...new Set([...clientBrands, ...serverBrands])].filter(
      (brand) => clientBrands.has(brand) !== serverBrands.has(brand),
    )
    // For each brand that differs: what each side has, so the cause is visible in the report itself.
    const explain = (brand: string) => {
      const server = ficha.brandMix.find((item) => item.brandKey === brand)
      const months = repository.customerBrand
        .findPeriodsByCustomerId(id)
        .filter((period) => api.brandKey(period.brandId) === brand && period.periodId >= yearFrom && period.periodId <= yearTo)
        .map((period) => `${period.periodId}=${Math.round(period.revenue)}`)
        .join(' ')

      return `${brand}: servidor ${server ? `suma 12 m ${Math.round(server.revenue12)}, ${server.positiveMonths12} meses con compra` : 'sin filas en la vista'} · hoy [${months || 'sin meses'}]`
    }

    record(
      'brands-12m',
      same,
      `${id}: servidor [${[...serverBrands].sort().join(', ')}] · hoy [${[...clientBrands].sort().join(', ')}] · ${differing.map(explain).join(' | ')}`,
    )
  }

  const consistency = await api.consistency()

  record(
    'view-consistency',
    consistency.differentRows === 0,
    `${consistency.differentRows} filas de la vista distintas de sales_facts (de ${consistency.viewRows})`,
  )

  // The total of the period: the server leaves out the manufacturers of the view and excludes generic accounts from the indicators.
  const serverTotal = directory.revenue + directory.excludedRevenue
  const expectedTotal = clientRevenue - manufacturerRevenue

  record(
    'directory-total',
    close(serverTotal, expectedTotal),
    `servidor ${serverTotal} (sin excluidas ${directory.revenue} + excluidas ${directory.excludedRevenue}) · hoy ${clientRevenue} menos fabricantes ${manufacturerRevenue}`,
  )

  const failingKinds = ALL_KINDS.filter(
    (kind) => kinds[kind].different > 0 && !KNOWN_KINDS.includes(kind),
  )

  return {
    scope: options.scope ?? 'todas las marcas',
    period: currentPeriod,
    cutoff: api.cutoff,
    customersWithSales: customers.length,
    sampled: { top: sample.top.length, random: sample.random.length, total: sampled.length },
    kinds,
    statusTransitions: [...transitions.entries()]
      .filter(([, count]) => count > 0)
      .map(([key, count]) => ({ from: key.split('|')[0]!, to: key.split('|')[1]!, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 12),
    consistency,
    directory: {
      serverCustomers: directory.rows.length,
      clientCustomers: customers.length,
      serverRevenue: directory.revenue,
      excludedRevenue: directory.excludedRevenue,
      clientRevenue,
      manufacturerRevenue,
    },
    failingKinds,
    seconds: {
      loading: (loaded - startedAt) / 1000,
      model: (modelled - loaded) / 1000,
      comparing: (Date.now() - modelled) / 1000,
    },
  }
}

const KIND_LABELS: Record<DifferenceKind, string> = {
  'period-revenue': 'Venta del periodo (ficha)',
  'directory-revenue': 'Venta del periodo (directorio, todos los clientes)',
  'history-revenue': 'Historial 24 meses · venta',
  'history-gross-profit': 'Historial 24 meses · utilidad',
  'history-brands': 'Historial 24 meses · marcas del mes',
  'history-documents': 'Historial 24 meses · documentos (conocida)',
  'history-products': 'Historial 24 meses · productos distintos (conocida)',
  'brands-12m': 'Marcas del cliente (12 meses cerrados)',
  name: 'Nombre',
  status: 'Estado vs ciclo de vida actual (conocida)',
  'view-consistency': 'Vista vs sales_facts por cliente, marca y periodo',
  'directory-total': 'Venta total del periodo',
}

export function formatCustomerSimulationReport(report: CustomerSimulationReport): string {
  const lines = [
    `Simulación CU-001A · Clientes del servidor contra el modelo actual · ${report.scope}`,
    '',
    `Periodo ${report.period} · corte ${report.cutoff} · ${report.customersWithSales.toLocaleString('es-MX')} clientes con venta`,
    `Muestra: ${report.sampled.top} con más venta + ${report.sampled.random} al azar = ${report.sampled.total}`,
    `Directorio: servidor ${report.directory.serverCustomers.toLocaleString('es-MX')} clientes · hoy ${report.directory.clientCustomers.toLocaleString('es-MX')} (la diferencia son fabricantes de las marcas de la vista)`,
    `Tiempos: carga ${report.seconds.loading.toFixed(1)} s · modelo ${report.seconds.model.toFixed(1)} s · comparación ${report.seconds.comparing.toFixed(1)} s`,
    '',
    'Diferencias por tipo (comparadas · distintas):',
  ]

  for (const kind of ALL_KINDS) {
    const item = report.kinds[kind]

    lines.push(`  ${item.different === 0 ? 'OK ' : KNOWN_KINDS.includes(kind) ? 'INF' : 'ERR'} ${KIND_LABELS[kind]}: ${item.compared.toLocaleString('es-MX')} · ${item.different.toLocaleString('es-MX')}`)
  }

  if (report.statusTransitions.length > 0) {
    lines.push('', 'Cambios de estado (hoy → servidor):')

    for (const transition of report.statusTransitions) {
      lines.push(`  ${transition.from} → ${transition.to}: ${transition.count.toLocaleString('es-MX')}`)
    }
  }

  lines.push('', `Consistencia vista vs sales_facts: ${report.consistency.viewRows.toLocaleString('es-MX')} filas de la vista, ${report.consistency.factRows.toLocaleString('es-MX')} de ventas, ${report.consistency.differentRows.toLocaleString('es-MX')} distintas`)

  for (const sample of report.consistency.samples.slice(0, 10)) {
    lines.push(`  ${JSON.stringify(sample)}`)
  }

  for (const kind of ALL_KINDS) {
    const item = report.kinds[kind]

    if (item.different > 0) {
      lines.push('', `${KIND_LABELS[kind]} · ejemplos:`)

      for (const sample of item.samples) {
        lines.push(`  ${sample}`)
      }
    }
  }

  lines.push(
    '',
    report.failingKinds.length === 0
      ? 'SIN DIFERENCIAS EN LOS TIPOS QUE DEBEN SER CERO (las conocidas se reportan arriba).'
      : `DIFERENCIAS A REVISAR: ${report.failingKinds.map((kind) => KIND_LABELS[kind]).join('; ')}`,
  )

  return lines.join('\n')
}
