// EX-001: read-only timing of the first screens a manager lands on, to measure in
// production BEFORE the change goes live:
//
//   - Mi día in the view "Todas" with ALL its blocks (what the page asks for when
//     a user with scope 'all' opens it, which EX-001 makes the default view):
//       GET /api/my-day                  (summary: brands, quotas, month close)
//       GET /api/my-day/lost-customers   (clientes por recuperar)
//       GET /api/my-day/stock-alerts     (agotados y por agotarse, with the models)
//       GET /api/my-day/arrivals         (llegadas de compras)
//       GET /api/actions                 (acciones abiertas)
//   - the same in "Mis marcas" of a PM (--mine=...), to compare;
//   - the Marcas page: GET /api/brand-portfolio/series (the new trend), the year over
//     year of the portfolio and the directory.
//
// It runs the REAL routers of the server in this process (no code is copied), on an
// ephemeral port, with a fake authenticated user. EVERY query of the pool is timed and
// attributed to the endpoint that ran it. It writes nothing: every connection of the
// pool starts in read-only mode (the startup parameter default_transaction_read_only=on,
// through PGOPTIONS) and the script checks it before it starts.
//
// Usage (from server/, as the application user):
//   node scripts/simulateMyDayViews.js
//   node scripts/simulateMyDayViews.js --mine=BELDEN,UNVUNIVIEW,ZKTECO --period=2026-11 --repeat=2
//   # A whole (closed) month: its last day is before the data cutoff, so the month is complete.
//   node scripts/simulateMyDayViews.js --mine=BELDEN,UNVUNIVIEW,ZKTECO --period=2026-10 --repeat=2
//
// --mine=A,B,C   the brand keys of a PM: runs "Mis marcas" next to "Todas"
// --period=YYYY-MM  period of the screens (default: the month of the data cutoff)
// --repeat=N     runs each scenario N times (default 2: the first is cold, the rest warm)
// --slow=MS      prints the SQL of the queries slower than MS (default 150)
// --no-brands    skips the Marcas page
//
// It also checks that the series of a portfolio of ONE brand (the first of --mine) is the
// series of that brand's page, month by month.
//
// The queries are attributed to an endpoint because the endpoints run one at a time in
// the first pass. The second pass fires the five blocks of Mi día at once, as the
// browser does, and reports the wall time of the whole page.

const NON_ADDITIVE = ['customers', 'products', 'documents']

// Parity tolerance: ratios (margin, attainment) 1e-9 (SQL NUMERIC against a JS float
// differ by ~1e-17); amounts and quantities to the cent.
export const RATIO_TOLERANCE = 1e-9
export const MONEY_TOLERANCE = 0.005
const RATIO_FIELDS = ['grossMargin', 'attainment']

/** { 'target.grossMargin': 0.2, ... }: the fields of a month, flat. */
function flatten(value, prefix = '') {
  return Object.entries(value ?? {}).flatMap(([key, item]) =>
    item !== null && typeof item === 'object' && !Array.isArray(item)
      ? flatten(item, `${prefix}${key}.`)
      : [[`${prefix}${key}`, item]])
}

/** The same number: ratios within 1e-9, amounts to the cent; anything else must be equal. */
export function sameValue(path, left, right) {
  if (typeof left === 'number' && typeof right === 'number') {
    const tolerance = RATIO_FIELDS.includes(path.split('.').at(-1)) ? RATIO_TOLERANCE : MONEY_TOLERANCE

    return Math.abs(left - right) <= tolerance
  }

  return left === right
}

/** Plain text of a query for the report: one line, cut. */
export function sqlPreview(sql, max = 150) {
  const text = String(sql).replace(/\s+/g, ' ').trim()

  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

/** One row of the report per endpoint: time, size, queries and the slowest one. */
export function summarizeEndpoint(label, wallMs, bytes, queries) {
  const slowest = queries.reduce((best, query) => (query.ms > (best?.ms ?? -1) ? query : best), null)

  return {
    label,
    wallMs,
    bytes,
    queryCount: queries.length,
    queryMs: queries.reduce((total, query) => total + query.ms, 0),
    slowestMs: slowest?.ms ?? 0,
    slowestSql: slowest ? sqlPreview(slowest.sql) : '',
  }
}

/**
 * The fields of two series that differ, ignoring what a portfolio cannot add
 * (customers, products, documents). Ratios (margin, attainment) use a 1e-9 tolerance and
 * amounts the cent. Each line names the side: ficha = the brand page, cartera = the portfolio.
 */
export function seriesDifferences(brandSeries, portfolioSeries) {
  const differences = []

  if (!Array.isArray(brandSeries) || !Array.isArray(portfolioSeries)) {
    return ['series missing']
  }

  if (brandSeries.length !== portfolioSeries.length) {
    differences.push(`months: ficha ${brandSeries.length} vs cartera ${portfolioSeries.length}`)
  }

  brandSeries.forEach((month, index) => {
    const ficha = new Map(flatten(month).filter(([path]) => !NON_ADDITIVE.includes(path)))
    const cartera = new Map(flatten(portfolioSeries[index] ?? {}).filter(([path]) => !NON_ADDITIVE.includes(path)))

    for (const path of new Set([...ficha.keys(), ...cartera.keys()])) {
      if (!sameValue(path, ficha.get(path), cartera.get(path))) {
        differences.push(`${month.periodId} ${path}: ficha ${JSON.stringify(ficha.get(path) ?? null)} vs cartera ${JSON.stringify(cartera.get(path) ?? null)}`)
      }
    }
  })

  return differences
}

const pad = (value, width) => String(value).padEnd(width)
const padStart = (value, width) => String(value).padStart(width)
const kb = (bytes) => `${(bytes / 1024).toFixed(1)} kB`

function printReport(title, rows, wallAtOnce) {
  console.log(`\n== ${title} ==`)
  console.log(`${pad('endpoint', 46)}${padStart('ms', 8)}${padStart('tamaño', 11)}${padStart('consultas', 11)}${padStart('suma SQL', 10)}${padStart('la más lenta', 14)}`)

  for (const row of rows) {
    console.log(`${pad(row.label, 46)}${padStart(Math.round(row.wallMs), 8)}${padStart(kb(row.bytes), 11)}${padStart(row.queryCount, 11)}${padStart(`${Math.round(row.queryMs)} ms`, 10)}${padStart(`${Math.round(row.slowestMs)} ms`, 14)}`)
  }

  console.log(`${pad('suma de los endpoints (uno tras otro)', 46)}${padStart(Math.round(rows.reduce((total, row) => total + row.wallMs, 0)), 8)}`)

  if (wallAtOnce !== null) {
    console.log(`${pad('la página completa (todos a la vez, como el navegador)', 46)}${padStart(Math.round(wallAtOnce), 8)}`)
  }
}

export async function main(args = process.argv.slice(2)) {
  const option = (name, fallback) => args.find((arg) => arg.startsWith(`--${name}=`))?.split('=')[1] ?? fallback
  const period = option('period', null)
  const repeat = Math.max(1, Number(option('repeat', '2')) || 2)
  const slow = Number(option('slow', '150')) || 150
  const withBrands = !args.includes('--no-brands')

  if (period !== null && !/^\d{4}-\d{2}$/.test(period)) {
    console.error('Uso: node scripts/simulateMyDayViews.js [--mine=A,B,C] [--period=YYYY-MM] [--repeat=N] [--slow=MS] [--no-brands]')
    process.exit(1)
  }

  await import('dotenv/config')

  // Read only from the start of every connection: a startup parameter (PGOPTIONS is read by
  // pg), not a query on the pool 'connect' event. That event does not wait for the query, so
  // the first real query went to the client while it was still running the SET and pg warned
  // "Calling client.query() when the client is already executing a query".
  process.env.PGOPTIONS = [process.env.PGOPTIONS, '-c default_transaction_read_only=on'].filter(Boolean).join(' ')

  const { default: express } = await import('express')
  const { pool } = await import('../db/pool.js')
  const { normalizeBrandKeys } = await import('../middleware/requireBrandScope.js')
  const { createMyDayRouter } = await import('../routes/myDay.js')
  const { createBrandsRouter } = await import('../routes/brands.js')
  const { createBrandPortfolioRouter } = await import('../routes/brandPortfolio.js')
  const { createActionsRouter } = await import('../routes/actions.js')

  const mine = normalizeBrandKeys((option('mine', '') ?? '').split(',').filter(Boolean))

  // Every connection of the pool is read only; checked below.

  const readOnly = (await pool.query('SHOW transaction_read_only')).rows[0]?.transaction_read_only

  if (readOnly !== 'on') {
    console.error('La conexión no quedó en solo lectura: el script se detiene.')
    await pool.end()
    process.exit(1)
  }

  // Every query of the pool, timed and attributed to the endpoint running it.
  const recorded = []
  let current = null
  const originalQuery = pool.query.bind(pool)

  pool.query = async (...queryArgs) => {
    const started = performance.now()

    try {
      return await originalQuery(...queryArgs)
    } finally {
      const first = queryArgs[0]

      recorded.push({
        endpoint: current,
        ms: performance.now() - started,
        sql: typeof first === 'string' ? first : first?.text ?? '',
      })
    }
  }

  const users = {
    all: { id: 0, role: 'admin', scope: 'all', brandIds: [], costAccess: true },
    mine: { id: 0, role: 'pm', scope: 'assigned', brandIds: mine, costAccess: true },
  }
  const app = express()

  app.use((req, _res, next) => {
    req.authUser = users[req.get('x-sim-user') ?? 'all']
    next()
  })
  app.use('/api/my-day', createMyDayRouter(pool))
  app.use('/api/brands', createBrandsRouter(pool))
  app.use('/api/brand-portfolio', createBrandPortfolioRouter(pool))
  app.use('/api/actions', createActionsRouter(pool))

  const server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening))
  })
  const base = `http://127.0.0.1:${server.address().port}`

  async function get(path, user) {
    const response = await fetch(`${base}${path}`, { headers: { 'x-sim-user': user } })
    const text = await response.text()

    if (!response.ok) {
      throw new Error(`${path} respondió ${response.status}: ${text.slice(0, 200)}`)
    }

    return { bytes: Buffer.byteLength(text), json: JSON.parse(text) }
  }

  /** Path plus query string; empty values are left out. */
  const url = (path, params) => {
    const query = new URLSearchParams()

    for (const [key, value] of Object.entries(params)) {
      if (value !== null && value !== undefined && value !== '') {
        query.set(key, String(value))
      }
    }

    return query.size > 0 ? `${path}?${query}` : path
  }
  const myDayEndpoints = (view) => {
    const v = view === 'all' ? 'all' : undefined
    const name = view === 'all' ? 'Todas' : 'Mis marcas'

    return [
      [`GET /api/my-day (${name})`, url('/api/my-day', { view: v, period })],
      [`GET /api/my-day/lost-customers (${name}, limit 5)`, url('/api/my-day/lost-customers', { view: v, period, limit: 5 })],
      [`GET /api/my-day/stock-alerts (${name}, limit 10)`, url('/api/my-day/stock-alerts', { view: v, limit: 10 })],
      [`GET /api/my-day/arrivals (${name}, upcoming, 20)`, url('/api/my-day/arrivals', { view: v, status: 'upcoming', limit: 20 })],
      ['GET /api/actions (abiertas, 500)', url('/api/actions', { status: 'open,in_progress,blocked', limit: 500 })],
    ]
  }
  const brandsEndpoints = (view) => {
    const v = view === 'all' ? 'all' : undefined
    const name = view === 'all' ? 'Todas' : 'Mis marcas'

    return [
      [`GET /api/brand-portfolio/series (${name})`, url('/api/brand-portfolio/series', { view: v, period })],
      [`GET /api/brand-portfolio/year-over-year (${name})`, url('/api/brand-portfolio/year-over-year', { view: v, period })],
      [`GET /api/brands (directorio, ${name})`, url('/api/brands', { view: v, period, limit: 50 })],
    ]
  }

  async function runScenario(title, user, endpoints, withAtOnce) {
    for (let pass = 1; pass <= repeat; pass += 1) {
      const rows = []

      for (const [label, path] of endpoints) {
        recorded.length = 0
        current = label

        const started = performance.now()
        const { bytes } = await get(path, user)
        const wallMs = performance.now() - started

        rows.push(summarizeEndpoint(label, wallMs, bytes, recorded.filter((query) => query.endpoint === label)))

        for (const query of recorded.filter((item) => item.ms >= slow)) {
          console.log(`  [lenta ${Math.round(query.ms)} ms] ${label}: ${sqlPreview(query.sql, 220)}`)
        }
      }

      let wallAtOnce = null

      if (withAtOnce) {
        current = 'a la vez'

        const started = performance.now()

        await Promise.all(endpoints.map(([, path]) => get(path, user)))
        wallAtOnce = performance.now() - started
      }

      printReport(`${title} · pasada ${pass} de ${repeat}${pass === 1 ? ' (fría)' : ''}`, rows, wallAtOnce)
    }
  }

  try {
    const cutoff = (await pool.query("SELECT MAX(sale_date)::TEXT AS cutoff FROM sales_facts")).rows[0]?.cutoff
    console.log(`Corte de datos: ${cutoff} · periodo: ${period ?? '(el del corte)'} · solo lectura: ${readOnly}`)

    await runScenario('Mi día · Todas (view=all), todos los bloques', 'all', myDayEndpoints('all'), true)

    if (mine.length > 0) {
      await runScenario(`Mi día · Mis marcas de un PM (${mine.length} marcas), todos los bloques`, 'mine', myDayEndpoints('mine'), true)
    }

    if (withBrands) {
      await runScenario('Marcas · Todas: tendencia, año contra año y directorio', 'all', brandsEndpoints('all'), false)

      if (mine.length > 0) {
        await runScenario(`Marcas · Mis marcas de un PM (${mine.length} marcas)`, 'mine', brandsEndpoints('mine'), false)
      }
    }

    if (mine.length > 0) {
      // Parity: a portfolio of one brand is the series of the brand page.
      const one = mine[0]
      const single = { id: 0, role: 'pm', scope: 'assigned', brandIds: [one], costAccess: true }

      users.single = single

      const fromBrand = (await get(url(`/api/brands/${encodeURIComponent(one)}/sales`, { sections: 'series', period }), 'single')).json.series
      const fromPortfolio = (await get(url('/api/brand-portfolio/series', { period }), 'single')).json.series
      const differences = seriesDifferences(fromBrand, fromPortfolio)

      console.log(`\n== Paridad: cartera de una marca (${one}) contra la serie de su ficha ==`)
      console.log(differences.length === 0
        ? `IGUALES: ${fromPortfolio.length} meses (venta, utilidad, margen, cantidad, cuota y avance).`
        : `DIFERENCIAS (${differences.length}):\n${differences.slice(0, 10).join('\n')}`)
    }
  } finally {
    await new Promise((resolve) => server.close(resolve))
    await pool.end()
  }
}

// Only when it is run as a script (the tests import the helpers).
if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/simulateMyDayViews.js')) {
  main().catch((error) => {
    console.error(error)
    process.exit(1)
  })
}
