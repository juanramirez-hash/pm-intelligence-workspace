// PR-001A: simulation that compares, over the REAL data, what "Productos" shows today (the model that the browser
// builds from ALL the sales and the Product Master) with what the server computes (productsService.js), for a sample
// of products: the 200 with the most revenue, 100 at random and, optionally, the scope of a PM.
//
// The "today" side is the real code of the browser: apiDataRepository loads the datasets through fetch,
// buildBusinessIntelligence builds the repository and ProductDecisionEngine gives the state, the concentration and the
// customers to recover that the screen shows today. The server side is injected (ServerProductsApi): in production the
// entry wires it to the services of the server, so nothing goes through HTTP nor needs a session. It writes nothing.
//
// Differences are reported BY TYPE. The facts must agree: the revenue, the profit, the pieces and the customers of the
// period and of every month of the 24 (zero differences). Three types have NEW RULES and are reported, never hidden, but
// do not fail the run: the state (Nuevo / Activo / Dormido against the lifecycle of the browser), the concentration (the
// real sale of each customer against the sale split evenly) and the customers to recover (the rule of the server, with
// no manufacturers and a base of $1,000, against every customer of the base month). A fourth, the identity, tells the
// products that the browser has but that the server cannot find by the item key (the ambiguous and the ones built from
// a code or a model): they are not compared.
//
// The TOTAL of the period (PR-001A-HOTFIX2): the server total is ALL the sales of the view, as Marcas has it. It is made of the products
// of the table, the articles outside the directory (no positive sale in 12 months and no stock: credit notes, discounts) and "Otras
// ventas sin artículo" (lines that are not a product: no name, code nor model, or no brand), which the browser never assigns to a
// product. The comparison is on what is a product: the browser total of every product must be the table plus the articles outside it.
// The products of the browser that the directory does not list are reported apart, with their revenue, so the difference is never a
// mystery.

import {
  buildBusinessIntelligence,
} from '../../../core/business/buildBusinessIntelligence'

import {
  ProductDecisionEngine,
} from '../../../core/decision/products/productDecisionEngine'

import {
  apiDataRepository,
} from '../../data-center/repositories/apiDataRepository'

/** The item key of Mi día: capitals, no spaces at the ends and one space between words. */
export function normalizeItemKey(value: string | null | undefined): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim().toUpperCase()
}

/** What the simulation reads of the server (the entry fills it with the services). */
export interface ServerProductFicha {
  header: { itemKey: string, state: { code: string } }
  kpis: {
    period: { revenue: number, quantity: number, customers: number }
    customers: { concentration: { alert: boolean, topCustomer: { sharePercent: number | null } | null } }
  }
  series: Array<{
    period: string
    hasSales: boolean
    revenue: number | null
    grossProfit: number | null
    costHidden: boolean
    quantity: number | null
    customers: number | null
  }>
  customers: { lost: { count: number } }
}

export interface ServerProductRow {
  itemKey: string
  revenue: number
  state: { code: string }
}

/** The total of the period of the directory (all the sales) and its parts (kpis.revenue, kpis.listed, kpis.otherSales). */
export interface ServerProductsTotals {
  revenue: number
  listedRevenue: number
  unlistedRevenue: number
  withoutProductRevenue: number
}

export interface ServerProductsApi {
  period: string
  cutoff: string
  /** True when the comparable window of the period is the whole month (the revenue of the directory is the month's). */
  wholeMonthWindow: boolean
  directory(): Promise<{ rows: ServerProductRow[], totals?: ServerProductsTotals }>
  ficha(itemKey: string): Promise<ServerProductFicha | null>
}

export type DifferenceKind =
  | 'directory-revenue'
  | 'directory-total'
  | 'not-listed'
  | 'period-revenue'
  | 'period-quantity'
  | 'history-revenue'
  | 'history-gross-profit'
  | 'history-quantity'
  | 'history-customers'
  | 'identity'
  | 'state'
  | 'concentration'
  | 'lost-customers'

/** Reported, never hidden, but they do not fail the run: they differ by design (see the header). */
export const KNOWN_KINDS: readonly DifferenceKind[] = ['identity', 'not-listed', 'state', 'concentration', 'lost-customers']

export interface KindReport {
  compared: number
  different: number
  samples: string[]
}

export interface ProductSimulationReport {
  scope: string
  period: string
  cutoff: string
  productsWithSales: number
  sampled: { top: number, random: number, total: number }
  kinds: Record<DifferenceKind, KindReport>
  stateTransitions: Array<{ from: string, to: string, count: number }>
  directory: {
    serverProducts: number
    clientProducts: number
    // What the server says the products are (the table plus the articles outside it) and what the browser says.
    serverRevenue: number
    clientRevenue: number
    comparedWholeMonth: boolean
    // ALL the sales of the view (Marcas) and the lines that are not a product ("Ventas sin artículo"), when the server says them.
    totalRevenue: number | null
    otherSalesRevenue: number | null
    // The products of the browser with a revenue in the period that the directory does not list.
    notListed: { products: number, revenue: number }
  }
  failingKinds: DifferenceKind[]
  seconds: { loading: number, model: number, comparing: number }
}

const TOLERANCE = 0.005

// The lifecycle of today in the words of the new state: launch is Nuevo, dormant is Dormido, the rest is Activo.
const EQUIVALENT_STATE: Record<string, string> = { launch: 'new', dormant: 'dormant', growth: 'active', mature: 'active', declining: 'active' }
const ALL_KINDS: DifferenceKind[] = [
  'directory-revenue',
  'directory-total',
  'not-listed',
  'period-revenue',
  'period-quantity',
  'history-revenue',
  'history-gross-profit',
  'history-quantity',
  'history-customers',
  'identity',
  'state',
  'concentration',
  'lost-customers',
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
  products: readonly T[],
  top = 200,
  random = 100,
  seed = 20261203,
): { top: T[], random: T[] } {
  const sorted = [...products].sort((a, b) => b.revenue - a.revenue || a.id.localeCompare(b.id))
  const head = sorted.slice(0, top)
  const rest = sorted.slice(top)
  const next = seededRandom(seed)
  const picked: T[] = []

  while (picked.length < random && rest.length > 0) {
    picked.push(rest.splice(Math.floor(next() * rest.length), 1)[0]!)
  }

  return { top: head, random: picked }
}

export async function simulateProducts(
  api: ServerProductsApi,
  options: { maxSamples?: number, top?: number, random?: number, scope?: string } = {},
): Promise<ProductSimulationReport> {
  const startedAt = Date.now()

  const [sales, productMaster] = await Promise.all([
    apiDataRepository.loadSalesDataset(),
    apiDataRepository.loadProductMasterDataset(),
  ])

  const loaded = Date.now()

  // What the screens of Productos build today: the repository of sales + product master.
  const { repository } = buildBusinessIntelligence(sales?.normalizedRows ?? [], {
    productMaster: productMaster?.normalizedRows ?? [],
    salesCostHidden: sales?.costHidden === true,
  })
  const engine = new ProductDecisionEngine(repository)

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

  const period = api.period
  const products = repository.getProducts().filter((product) => product.revenue !== 0)
  const sample = pickSample(
    products.map((product) => ({ id: product.id, revenue: product.revenue })),
    options.top ?? 200,
    options.random ?? 100,
  )
  const sampled = [...sample.top, ...sample.random]

  // The directory: the revenue of the period of every product the server lists (only when its window is the whole month).
  const directory = await api.directory()
  let clientRevenue = 0
  let serverRevenue = 0
  const notListed: Array<{ id: string, revenue: number }> = []

  if (api.wholeMonthWindow) {
    const serverRows = new Map(directory.rows.map((row) => [row.itemKey, row]))

    // EVERY product of the browser (not only the ones with a revenue of their life): the total is all of them.
    for (const product of repository.getProducts()) {
      const revenue = repository.product.findPeriod(product.id, period)?.revenue ?? 0

      clientRevenue += revenue

      const server = serverRows.get(normalizeItemKey(product.id))

      if (server) {
        serverRevenue += server.revenue
        record('directory-revenue', close(server.revenue, revenue), `${product.id}: servidor ${server.revenue} · hoy ${revenue}`)
      } else if (Math.abs(revenue) > TOLERANCE) {
        notListed.push({ id: product.id, revenue })
      }
    }

    // The products the directory does not list: the largest first. They are part of the total of the server (as "articles outside
    // the directory"), so they are reported, not failed.
    for (const item of notListed.sort((x, y) => Math.abs(y.revenue) - Math.abs(x.revenue) || x.id.localeCompare(y.id))) {
      record('not-listed', false, `${item.id}: hoy ${item.revenue.toFixed(2)} · no está en el directorio del servidor`)
    }

    // The server side of "what the products add up to": the table plus the articles outside it (the lines that are not a product are
    // apart). Without the totals of the server, only the products it listed.
    const totals = directory.totals
    const serverProducts = totals ? totals.listedRevenue + totals.unlistedRevenue : serverRevenue

    serverRevenue = serverProducts

    record(
      'directory-total',
      close(serverProducts, clientRevenue),
      totals
        ? `servidor ${serverProducts.toFixed(2)} (tabla ${totals.listedRevenue.toFixed(2)} + fuera del directorio ${totals.unlistedRevenue.toFixed(2)}) · hoy ${clientRevenue.toFixed(2)}`
        : `servidor ${serverProducts.toFixed(2)} · hoy ${clientRevenue.toFixed(2)}`,
    )
  }

  const transitions = new Map<string, number>()

  for (const entry of sampled) {
    const id = entry.id
    const product = repository.findProduct(id)
    const itemKey = normalizeItemKey(id)
    const ficha = await api.ficha(itemKey)

    if (!product || !ficha) {
      // The browser has a product the server cannot find by the item key (ambiguous, or built from a code or a model).
      record('identity', false, `${id}: ${ficha ? 'no existe hoy' : 'sin ficha en el servidor'} (${product?.identitySource ?? '—'})`)
      continue
    }

    record('identity', true, id)

    const clientPeriods = new Map(repository.product.findTimeline(id).map((item) => [item.periodId, item]))
    const current = clientPeriods.get(period)

    if (api.wholeMonthWindow) {
      record('period-revenue', close(ficha.kpis.period.revenue, current?.revenue ?? 0), `${id}: servidor ${ficha.kpis.period.revenue} · hoy ${current?.revenue ?? 0}`)
      record('period-quantity', close(ficha.kpis.period.quantity, current?.quantity ?? 0), `${id}: servidor ${ficha.kpis.period.quantity} · hoy ${current?.quantity ?? 0}`)
    }

    for (const month of ficha.series) {
      const clientMonth = clientPeriods.get(month.period)

      record(
        'history-revenue',
        close(month.revenue, clientMonth?.revenue ?? 0),
        `${id} ${month.period}: servidor ${month.revenue} · hoy ${clientMonth?.revenue ?? 0}`,
      )

      if (month.hasSales) {
        if (!month.costHidden) {
          record(
            'history-gross-profit',
            close(month.grossProfit, clientMonth?.grossProfit ?? 0),
            `${id} ${month.period}: servidor ${month.grossProfit} · hoy ${clientMonth?.grossProfit ?? 0}`,
          )
        }

        record(
          'history-quantity',
          close(month.quantity, clientMonth?.quantity ?? 0),
          `${id} ${month.period}: servidor ${month.quantity} · hoy ${clientMonth?.quantity ?? 0}`,
        )
        record(
          'history-customers',
          month.customers === (clientMonth?.customers.size ?? 0),
          `${id} ${month.period}: servidor ${month.customers} clientes · hoy ${clientMonth?.customers.size ?? 0}`,
        )
      }
    }

    // The new rules, against what the screen shows today.
    const decision = engine.evaluate(id, period)

    if (decision) {
      const old = decision.lifecycleStage
      const equivalent = EQUIVALENT_STATE[old] ?? old
      const same = equivalent === ficha.header.state.code

      record('state', same, `${id}: hoy ${old} · servidor ${ficha.header.state.code} (estatus ${decision.commercialStatus})`)

      if (!same) {
        const key = `${old}|${ficha.header.state.code}`

        transitions.set(key, (transitions.get(key) ?? 0) + 1)
      }

      const oldShare = decision.dna.concentration.topCustomerShare
      const newShare = ficha.kpis.customers.concentration.topCustomer?.sharePercent ?? null
      const oldAlert = oldShare !== null && oldShare >= 0.5
      const newAlert = ficha.kpis.customers.concentration.alert

      record(
        'concentration',
        oldAlert === newAlert,
        `${id}: hoy ${oldShare === null ? '—' : `${(oldShare * 100).toFixed(1)} %`} (venta repartida) · servidor ${newShare === null ? '—' : `${(newShare * 100).toFixed(1)} %`} (venta real)`,
      )
      record(
        'lost-customers',
        decision.lostCustomers.length === ficha.customers.lost.count,
        `${id}: hoy ${decision.lostCustomers.length} · servidor ${ficha.customers.lost.count}`,
      )
    }
  }

  const failingKinds = ALL_KINDS.filter(
    (kind) => kinds[kind].different > 0 && !KNOWN_KINDS.includes(kind),
  )

  return {
    scope: options.scope ?? 'todas las marcas',
    period,
    cutoff: api.cutoff,
    productsWithSales: products.length,
    sampled: { top: sample.top.length, random: sample.random.length, total: sampled.length },
    kinds,
    stateTransitions: [...transitions.entries()]
      .map(([key, count]) => ({ from: key.split('|')[0]!, to: key.split('|')[1]!, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 15),
    directory: {
      serverProducts: directory.rows.length,
      clientProducts: products.length,
      serverRevenue,
      clientRevenue,
      comparedWholeMonth: api.wholeMonthWindow,
      totalRevenue: directory.totals?.revenue ?? null,
      otherSalesRevenue: directory.totals?.withoutProductRevenue ?? null,
      notListed: { products: notListed.length, revenue: notListed.reduce((total, item) => total + item.revenue, 0) },
    },
    failingKinds,
    seconds: {
      loading: (loaded - startedAt) / 1000,
      model: (modelled - loaded) / 1000,
      comparing: (Date.now() - modelled) / 1000,
    },
  }
}

const money = (value: number): string => `$${value.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const KIND_LABELS: Record<DifferenceKind, string> = {
  'directory-revenue': 'Venta del periodo por producto (directorio)',
  'directory-total': 'Venta de todos los productos (tabla + fuera del directorio)',
  'not-listed': 'Productos de hoy que el directorio no lista: notas de crédito o descuentos (informativa)',
  'period-revenue': 'Venta del periodo (ficha)',
  'period-quantity': 'Piezas del periodo (ficha)',
  'history-revenue': 'Historial 24 meses · venta',
  'history-gross-profit': 'Historial 24 meses · utilidad',
  'history-quantity': 'Historial 24 meses · piezas',
  'history-customers': 'Historial 24 meses · clientes del mes',
  identity: 'Producto que el servidor no encuentra por clave (informativa)',
  state: 'Estado nuevo contra el ciclo de vida de hoy (regla nueva)',
  concentration: 'Alerta de concentración, venta real contra repartida (regla nueva)',
  'lost-customers': 'Clientes por recuperar, regla del servidor contra la de hoy (regla nueva)',
}

export function formatProductSimulationReport(report: ProductSimulationReport): string {
  const lines = [
    `Simulación PR-001A · Productos del servidor contra el modelo actual · ${report.scope}`,
    '',
    `Periodo ${report.period} · corte ${report.cutoff} · ${report.productsWithSales.toLocaleString('es-MX')} productos con venta en el modelo de hoy`,
    `Muestra: ${report.sampled.top} con más venta + ${report.sampled.random} al azar = ${report.sampled.total}`,
    report.directory.comparedWholeMonth
      ? `Directorio: servidor ${report.directory.serverProducts.toLocaleString('es-MX')} productos en la tabla · venta de todos los productos: servidor ${money(report.directory.serverRevenue)} · hoy ${money(report.directory.clientRevenue)} (${report.directory.clientProducts.toLocaleString('es-MX')} productos)`
      : `Directorio: servidor ${report.directory.serverProducts.toLocaleString('es-MX')} productos · la ventana del periodo no es el mes completo (mes abierto): la venta del directorio no se compara; el historial de 24 meses sí`,
    ...(report.directory.comparedWholeMonth && report.directory.totalRevenue !== null
      ? [
        `Total del periodo del servidor (todas las ventas, como Marcas): ${money(report.directory.totalRevenue)} · Ventas sin artículo (el navegador no las asigna a ningún producto): ${money(report.directory.otherSalesRevenue ?? 0)}`,
        `Productos de hoy que el directorio no lista: ${report.directory.notListed.products.toLocaleString('es-MX')} con una venta neta de ${money(report.directory.notListed.revenue)} (están en el total del servidor como ajustes y notas de crédito fuera del directorio)`,
      ]
      : []),
    `Tiempos: carga ${report.seconds.loading.toFixed(1)} s · modelo ${report.seconds.model.toFixed(1)} s · comparación ${report.seconds.comparing.toFixed(1)} s`,
    '',
    'Diferencias por tipo (comparadas · distintas):',
  ]

  for (const kind of ALL_KINDS) {
    const item = report.kinds[kind]

    lines.push(`  ${item.different === 0 ? 'OK ' : KNOWN_KINDS.includes(kind) ? 'INF' : 'ERR'} ${KIND_LABELS[kind]}: ${item.compared.toLocaleString('es-MX')} · ${item.different.toLocaleString('es-MX')}`)
  }

  if (report.stateTransitions.length > 0) {
    lines.push('', 'Estado: donde las dos reglas no coinciden (ciclo de vida de hoy → estado del servidor):')

    for (const transition of report.stateTransitions) {
      lines.push(`  ${transition.from} → ${transition.to}: ${transition.count.toLocaleString('es-MX')}`)
    }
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
      ? 'SIN DIFERENCIAS EN LOS TIPOS QUE DEBEN SER CERO (las reglas nuevas se reportan arriba).'
      : `DIFERENCIAS A REVISAR: ${report.failingKinds.map((kind) => KIND_LABELS[kind]).join('; ')}`,
  )

  return lines.join('\n')
}
