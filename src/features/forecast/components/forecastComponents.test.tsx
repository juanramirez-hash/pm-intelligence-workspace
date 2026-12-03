// MB-002: the Pronóstico views rendered with sample data (static markup, no
// network): the four blocks, the brand tab, texts in Spanish, amounts without
// cents, missing values as "—" and the cost rules.

import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'

import type {
  BrandForecastResponse,
  ForecastBrand,
  ForecastProject,
  ForecastResponse,
} from '../api/forecastTypes'
import { BrandForecastContent } from '../pages/BrandForecastTab'
import { ForecastContent, ForecastHeader } from '../pages/ForecastPage'

const render = (element: ReactElement) =>
  renderToStaticMarkup(<MemoryRouter>{element}</MemoryRouter>)

const text = (html: string) =>
  html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ')

const BANNED = /Project-Aware|Upside|Baseline|Pipeline|Superseded|MB-002/i

const SCENARIOS = {
  conservative: { revenue: 1_170_000.4, attainment: 0.9 },
  expected: { revenue: 1_300_000.6, attainment: 1 },
  accelerated: { revenue: 1_430_000, attainment: 1.1 },
}

const brand = (extra: Partial<ForecastBrand> = {}): ForecastBrand => ({
  brandKey: 'BELDEN',
  brandLabel: 'BELDEN',
  hasActivity: true,
  revenue: 900_000.49,
  transactional: 600_000,
  project: 300_000.49,
  dailyPace: 40_000,
  paceRemaining: 240_000,
  pipelineRaw: 150_000,
  pipelineWeighted: 120_000,
  close: 1_260_000,
  attainment: 0.9,
  gap: 140_000,
  neededDaily: 23_333.4,
  spread: 0.1,
  scenarios: SCENARIOS,
  target: 1_400_000,
  confidence: { score: 70, level: 'medium' },
  grossProfit: { actual: 180_000, projected: 250_000 },
  costHidden: false,
  outOfStockWithDemand: 4,
  ...extra,
})

const project = (extra: Partial<ForecastProject> = {}): ForecastProject => ({
  projectId: 'P-0601',
  name: 'Cableado Torre A',
  brandKey: 'BELDEN',
  brandLabel: 'BELDEN',
  statusCode: '06',
  statusLabel: '06 - Por facturar',
  stage: 'mature',
  customerName: 'Cliente Uno',
  estimatedBillingDate: '2026-11-30',
  currency: 'USD',
  amountToClose: 10_000,
  exchangeRate: 18,
  closingProbability: 0.5,
  entersClose: true,
  contribution: 'included',
  amountMxn: 180_000,
  stageProbability: 0.8,
  billedAfterImportMxn: 30_000,
  netMxn: 150_000,
  weightedMxn: 120_000,
  ...extra,
})

const OPPORTUNITY = project({
  projectId: 'P-0301',
  name: 'Oportunidad Sur',
  statusCode: '03',
  statusLabel: '03 - Propuesta',
  stage: 'potential',
  entersClose: false,
  contribution: 'opportunity',
  amountMxn: 900_000,
  stageProbability: null,
  billedAfterImportMxn: null,
  netMxn: null,
  weightedMxn: null,
  closingProbability: 0.3,
})

const QUALITY_OK = { affectsClose: false, items: [], link: { label: 'Centro de datos', path: '/data-center' } }

const response = (extra: Partial<ForecastResponse> = {}): ForecastResponse => ({
  ok: true,
  view: 'mine',
  brandSource: 'assigned',
  period: '2026-11',
  periods: ['2026-11', '2026-10'],
  dataCutoff: '2026-11-24',
  periodStatus: 'open',
  workingDays: { elapsed: 15, total: 21, remaining: 6, holidaysExcluded: true },
  calendarMissingYears: [],
  methodology: 'cierre-v1',
  portfolio: { ...brand(), brands: 2 },
  brands: [
    brand({ brandKey: 'ZKTECO', brandLabel: 'ZKTECO', gap: 400_000, outOfStockWithDemand: null }),
    brand(),
  ],
  projects: {
    included: [project(), project({ projectId: 'P-0502', statusCode: '05', statusLabel: '05 - Contrato', stageProbability: 0.6, amountMxn: 100_000, netMxn: 100_000, weightedMxn: 60_000, billedAfterImportMxn: 0 })],
    opportunity: [OPPORTUNITY],
    totals: { included: 2, rawMxn: 250_000, weightedMxn: 180_000, opportunityProjects: 1, opportunityMxn: 900_000 },
  },
  outOfStock: {},
  quality: QUALITY_OK,
  rules: { version: 'cierre-v1', stageProbabilities: { '05': 0.6, '06': 0.8 }, projectsStaleAfterDays: 7 },
  costHidden: false,
  ...extra,
})

describe('MB-002 /forecast: the four blocks', () => {
  const markup = render(<ForecastContent data={response()} view="mine" />)
  const html = text(markup)

  it('a) the close with composition, scenarios, attainment, gap and daily sales needed', () => {
    expect(html).toContain('Cierre del mes · Mis marcas')
    expect(html).toContain('noviembre de 2026 · mes abierto · 15 de 21 días hábiles')
    expect(html).toContain('Cierre del mes $1,260,000')
    expect(html).toContain('Cumplimiento 90.0%')
    expect(html).toContain('Cuota $1,400,000')
    expect(html).toContain('Brecha $140,000')
    expect(html).toContain('Venta diaria necesaria $23,333')
    expect(html).toContain('6 días hábiles restantes')
    expect(html).toContain('Composición del cierre')
    expect(html).toContain('Ritmo restante')
    expect(html).toContain('Proyectos 05–06 ponderados')
    expect(html).toContain('Conservador $1,170,000')
    expect(html).toContain('Esperado $1,300,001')
    expect(html).toContain('Acelerado $1,430,000')
    expect(html).toContain('Confianza media · rango ±10 %')
    expect(html).toContain('Ponderación por etapa: 06 = 80 %, 05 = 60 %.')
    expect(html).toContain('Cierre del mes = venta real + ritmo sin proyectos × días hábiles restantes + proyectos 05–06 ponderados por etapa.')
  })

  it('b) the brands by gap with "agotados con demanda"; a missing figure is "—"; the brand opens its tab', () => {
    expect(html).toContain('Agotados con demanda')
    expect(markup).toContain('href="/brands/ZKTECO/pronostico?period=2026-11"')
    expect(markup).toContain('href="/brands/BELDEN/pronostico?period=2026-11"')
    // Largest gap first (as the server sends them).
    expect(markup.indexOf('data-forecast-brand="ZKTECO"')).toBeLessThan(markup.indexOf('data-forecast-brand="BELDEN"'))

    const zkteco = markup.slice(markup.indexOf('data-forecast-brand="ZKTECO"'), markup.indexOf('data-forecast-brand="BELDEN"'))

    expect(text(zkteco)).toContain('$400,000')
    // Out of stock with demand unknown (no inventory): "—", never 0.
    expect(zkteco).toContain('>—</td></tr')
    expect(markup).toContain('title="Venta real $900,000 + ritmo restante $240,000 + proyectos 05–06 ponderados $120,000 = $1,260,000"')
  })

  it('c) the projects 05–06 that enter, and the 03–04 opportunity outside the close, with amounts', () => {
    expect(html).toContain('Proyectos 05–06 que entran al cierre')
    expect(html).toContain('2 proyectos suman · ponderado $180,000')
    expect(html).toContain('P-0601')
    expect(html).toContain('P-0502')
    expect(html).toContain('Oportunidad 03–04 (fuera del cierre)')
    expect(html).toContain('P-0301')
    expect(html).toContain('$900,000')
    expect(html).toContain('Probabilidad de cierre')
    expect(html).toContain('30 %')
    expect(html).toContain('no se suma al cierre del mes')
    // The opportunity has no weight: nothing is shown as a weighted 0.
    expect(markup.slice(markup.indexOf('data-forecast-opportunity="P-0301"'))).not.toContain('$0<')
  })

  it('d) one quality line with the link to Centro de datos', () => {
    expect(markup.match(/data-forecast-quality=/g)).toHaveLength(1)
    expect(html).toContain('nada afecta el cierre del mes')
    expect(markup).toContain('href="/data-center"')
    expect(html).toContain('Centro de datos')
  })

  it('texts in Spanish, no cents, no old words, no MB-002', () => {
    expect(html).not.toMatch(BANNED)
    expect(html).not.toMatch(/\$[\d,]+\.\d{2}\b/)
  })
})

describe('MB-002 /forecast: quality, status and reasons', () => {
  it('the quality line lists what changes the number', () => {
    const html = text(render(
      <ForecastContent
        view="mine"
        data={response({
          quality: {
            affectsClose: true,
            items: [
              { code: 'projects-stale', count: 9, message: 'La última carga de proyectos tiene 9 días: los proyectos por facturar pueden estar desactualizados.' },
              { code: 'missing-exchange-rate', count: 1, message: '1 proyecto 05–06 del mes sin tipo de cambio (EUR→MXN): no se suma al cierre.' },
            ],
            link: { label: 'Centro de datos', path: '/data-center' },
          },
        })}
      />,
    ))

    expect(html).toContain('La última carga de proyectos tiene 9 días')
    expect(html).toContain('sin tipo de cambio (EUR→MXN)')
    expect(html).toContain('Centro de datos')
    expect(html).not.toMatch(BANNED)
  })

  it('a project that cannot be converted says why and shows "—", not $0', () => {
    const markup = render(
      <ForecastContent
        view="mine"
        data={response({
          projects: {
            included: [project({ projectId: 'P-EUR', contribution: 'missing-rate', entersClose: false, amountMxn: null, netMxn: 0, weightedMxn: 0, exchangeRate: null })],
            opportunity: [],
            totals: { included: 0, rawMxn: 0, weightedMxn: 0, opportunityProjects: 0, opportunityMxn: 0 },
          },
        })}
      />,
    )
    const row = text(markup.slice(markup.indexOf('data-forecast-project="P-EUR"')))

    expect(row).toContain('Sin tipo de cambio: no se suma')
    expect(row.split('Sin tipo de cambio')[0]).toContain('—')
  })

  it('a closed month says the close is the real sales; no pace means no close', () => {
    const closed = text(render(
      <ForecastContent
        view="mine"
        data={response({ periodStatus: 'closed', workingDays: { elapsed: 21, total: 21, remaining: 0, holidaysExcluded: true } })}
      />,
    ))

    expect(closed).toContain('Mes cerrado: el cierre es la venta real.')
    expect(closed).toContain('Ritmo restante Mes cerrado')
    expect(closed).toContain('Sin días hábiles restantes')

    const none = text(render(
      <ForecastContent
        view="mine"
        data={response({ portfolio: { ...brand({ close: null, attainment: null, gap: null, neededDaily: null, dailyPace: null, paceRemaining: 0, scenarios: { conservative: { revenue: null, attainment: null }, expected: { revenue: null, attainment: null }, accelerated: { revenue: null, attainment: null } } }), brands: 2 } })}
      />,
    ))

    expect(none).toContain('Sin cierre: aún no hay días hábiles transcurridos para calcular el ritmo.')
    expect(none).toContain('Cierre del mes —')
    expect(none).toContain('Brecha —')
    expect(none).toContain('Ritmo restante Aún no hay días hábiles transcurridos')
  })

  it('without a portfolio it says why (Spanish reason), no empty tables', () => {
    const html = text(render(
      <ForecastContent view="mine" data={response({ portfolio: null, brands: [], reason: 'no-brand-assignments' })} />,
    ))

    expect(html).toContain('No tienes marcas asignadas.')
    expect(html).not.toContain('Por marca')
  })

  it('without inventory "agotados con demanda" is "—" and the page says why', () => {
    const html = text(render(
      <ForecastContent
        view="mine"
        data={response({ outOfStock: { reason: 'no-inventory-data' }, brands: [brand({ outOfStockWithDemand: null })] })}
      />,
    ))

    expect(html).toContain('No hay inventario cargado')
  })

  it('missing calendar years are noted', () => {
    expect(text(render(<ForecastContent view="mine" data={response({ calendarMissingYears: [2027] })} />)))
      .toContain('No hay calendario de días no laborables cargado para 2027')
  })
})

describe('MB-002 /forecast: cost rules', () => {
  it('without costs the gross profit is not shown (never $0) and the note says why', () => {
    const hidden = brand({ costHidden: true, grossProfit: null })
    const html = text(render(
      <ForecastContent
        view="mine"
        data={response({ portfolio: { ...hidden, brands: 1 }, brands: [hidden], costHidden: true })}
      />,
    ))

    expect(html).toContain('No tienes acceso a costos de alguna de las marcas incluidas: la utilidad bruta no se muestra.')
    expect(html).not.toContain('Utilidad bruta: real')
  })

  it('with costs the gross profit of the close is shown', () => {
    const html = text(render(<ForecastContent view="mine" data={response()} />))

    expect(html).toContain('Utilidad bruta: real $180,000 · proyectada al cierre $250,000')
  })
})

describe('MB-002 /forecast: header', () => {
  const header = (canViewAll: boolean) => render(
    <ForecastHeader
      dataCutoff="2026-11-24"
      canViewAll={canViewAll}
      view="mine"
      onViewChange={() => {}}
      period={null}
      onPeriodChange={() => {}}
      exportDisabled={false}
      exporting={false}
      onExport={() => {}}
    />,
  )

  it('the view selector (Mis marcas / Todas) only for the scope all; the period has 12 months', () => {
    expect(text(header(true))).toContain('Mis marcas Todas')
    expect(header(false)).not.toContain('data-forecast-view-toggle')
    expect(header(true).match(/<option /g)).toHaveLength(12)
    expect(text(header(true))).toContain('Datos al corte: 24 nov 2026')
  })

  it('has one single "Exportar" button', () => {
    const html = header(true)

    expect(html.match(/data-forecast-export/g)).toHaveLength(1)
    expect(text(html)).toContain('Exportar')
  })

  it('the export is disabled until there is a close', () => {
    const disabled = render(
      <ForecastHeader
        dataCutoff={null}
        canViewAll={false}
        view="mine"
        onViewChange={() => {}}
        period={null}
        onPeriodChange={() => {}}
        exportDisabled
        exporting={false}
        onExport={() => {}}
      />,
    )

    expect(disabled).toMatch(/data-forecast-export="true"[^>]*disabled|disabled=""[^>]*data-forecast-export/)
  })
})

describe('MB-002 brand tab Pronóstico', () => {
  const data = (extra: Partial<BrandForecastResponse> = {}): BrandForecastResponse => ({
    ok: true,
    brandKey: 'BELDEN',
    brandLabel: 'BELDEN',
    period: '2026-11',
    periods: ['2026-11'],
    dataCutoff: '2026-11-24',
    periodStatus: 'open',
    workingDays: { elapsed: 15, total: 21, remaining: 6, holidaysExcluded: true },
    calendarMissingYears: [],
    methodology: 'cierre-v1',
    forecast: brand(),
    projects: response().projects,
    outOfStock: {},
    quality: QUALITY_OK,
    rules: { version: 'cierre-v1', stageProbabilities: { '05': 0.6, '06': 0.8 }, projectsStaleAfterDays: 7 },
    costHidden: false,
    ...extra,
  })

  it('shows blocks a, c and d of the brand, without the brand column and without "MB-002"', () => {
    const markup = render(<BrandForecastContent data={data()} />)
    const html = text(markup)

    expect(html).toContain('Cierre del mes · BELDEN')
    expect(html).toContain('Cierre del mes $1,260,000')
    expect(html).toContain('Conservador')
    expect(html).toContain('Proyectos 05–06 que entran al cierre')
    expect(html).toContain('Oportunidad 03–04 (fuera del cierre)')
    expect(markup.match(/data-forecast-quality=/g)).toHaveLength(1)
    // The brands table (block b) belongs to /forecast.
    expect(html).not.toContain('Por marca')
    expect(markup).not.toContain('<th class="whitespace-nowrap border-b border-slate-200 px-2 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Marca</th>')
    expect(html).not.toMatch(BANNED)
    expect(markup).not.toContain('/forecast?brand=')
  })

  it('the brand tab also says "Mes cerrado" and "Sin días hábiles restantes" in "Ritmo restante"', () => {
    const closed = text(render(
      <BrandForecastContent
        data={data({ periodStatus: 'closed', workingDays: { elapsed: 21, total: 21, remaining: 0, holidaysExcluded: true } })}
      />,
    ))
    const noDays = text(render(
      <BrandForecastContent
        data={data({ workingDays: { elapsed: 21, total: 21, remaining: 0, holidaysExcluded: true } })}
      />,
    ))

    expect(closed).toContain('Ritmo restante Mes cerrado')
    expect(noDays).toContain('Ritmo restante Sin días hábiles restantes')
  })

  // PRJ-001B: "Ver proyectos del mes" from the brand page > Pronóstico, with the brand and the month.
  it('PRJ-001B: links to the projects of the month of this brand', () => {
    const href = '/projects?month=2026-11&brand=BELDEN&view=all'
    const html = render(<BrandForecastContent data={data()} projectsHref={href} />)

    expect(html).toContain('data-projects-link="true"')
    expect(html).toContain(`href="/projects?month=2026-11&amp;brand=BELDEN&amp;view=all"`)
    expect(text(html)).toContain('Ver proyectos del mes')
    // Without the href (the tests of the other blocks) there is no link.
    expect(render(<BrandForecastContent data={data()} />)).not.toContain('data-projects-link')
  })

  it('a brand without sales says so', () => {
    const html = text(render(<BrandForecastContent data={data({ forecast: null, reason: 'no-sales-data' })} />))

    expect(html).toContain('No hay ventas cargadas.')
  })

  it('without costs it does not show gross profit', () => {
    const html = text(render(
      <BrandForecastContent data={data({ forecast: brand({ costHidden: true, grossProfit: null }) })} />,
    ))

    expect(html).toContain('No tienes acceso a costos de esta marca: la utilidad bruta no se muestra.')
    expect(html).not.toContain('Utilidad bruta: real')
  })
})

describe('PRJ-001B Pronóstico: "Ver proyectos del mes" in the block of the projects 05–06', () => {
  it('the page of the portfolio links to the projects of its month and view', async () => {
    const { ForecastProjectsBlock } = await import('./ForecastProjectsBlock')
    const html = render(
      <ForecastProjectsBlock projects={response().projects!} showBrand projectsHref="/projects?month=2026-11&view=all" />,
    )

    expect(html).toContain('data-projects-link="true"')
    expect(html).toContain('href="/projects?month=2026-11&amp;view=all"')
    expect(text(html)).toContain('Ver proyectos del mes')
    // One link: in the block of the projects that enter the close, not in the opportunity.
    expect(html.match(/data-projects-link/g)).toHaveLength(1)
  })

  it('the page wires the month (period) and the view of the screen into the link', () => {
    const html = render(<ForecastContent data={response({ period: '2026-11' })} view="all" />)

    expect(html).toContain('href="/projects?month=2026-11&amp;view=all"')
    expect(render(<ForecastContent data={response({ period: '2026-11' })} view="mine" />)).toContain('href="/projects?month=2026-11&amp;view=mine"')
  })
})
