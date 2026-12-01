// MB-003: the four blocks of the brand "Inteligencia" rendered with sample data
// (static markup, no network): the state, the summary, the table, the plan and
// "Crear acción" in each of its situations.

import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'

import type {
  BrandIntelligenceResponse,
  HealthComponent,
  InsightSignal,
  PlanAction,
} from '../api/insightsTypes'
import { ActionOutcomeView, CreateActionControl } from './ActionPlanBlock'
import { IntelligenceContent } from '../pages/BrandIntelligenceTab'

const render = (element: ReactElement) =>
  renderToStaticMarkup(<MemoryRouter>{element}</MemoryRouter>)

const text = (html: string) =>
  html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ')

const BANNED = /Executive Score|Health Score|AI Commercial|Executive Brief|Why|Recommended|Commercial Priority|MB-003/i

const linkTo = (link: InsightSignal['link']) =>
  `/brands/BELDEN/${link.tab}${link.filter ? `?filter=${link.filter}` : ''}`

const light = (extra: Partial<HealthComponent>): HealthComponent => ({
  key: 'revenue',
  label: 'Venta',
  basis: 'Últimos 3 meses cerrados contra los mismos 3 del año anterior',
  current: 3_120_000,
  comparison: 3_000_000,
  variation: 0.04,
  band: 'green',
  ...extra,
})

const CREATE = {
  brandId: 'BELDEN',
  periodId: '2026-11',
  title: 'Recuperar clientes sin compra · BELDEN',
  description: 'x',
  horizon: 'short' as const,
  origin: 'rule' as const,
  originRuleCode: 'inteligencia.clientes-por-recuperar',
  originEntityType: 'brand' as const,
  originEntityId: 'BELDEN',
  metricKind: 'revenue' as const,
  evidence: {},
}

const action = (extra: Partial<PlanAction> = {}): PlanAction => ({
  rank: 1,
  code: 'clientes-por-recuperar',
  title: 'Recuperar clientes sin compra',
  detail: '114 clientes compraron en sep 2026 y no han vuelto en los 2 meses siguientes.',
  featured: [{ name: 'Cliente Uno', amount: 400_000 }],
  featuredLabel: 'Ver principales',
  featuredNote: 'y 30 más menores a $1,000',
  amount: 1_703_412,
  expectedAmount: 425_853,
  probability: { kind: 'historical', rate: 0.25, observations: 40 },
  link: { tab: 'clientes', filter: 'por-recuperar' },
  horizon: 'short',
  create: CREATE,
  existingAction: null,
  ...extra,
})

const data = (extra: Partial<BrandIntelligenceResponse> = {}): BrandIntelligenceResponse => ({
  ok: true,
  brandKey: 'BELDEN',
  brandLabel: 'BELDEN',
  period: '2026-11',
  periods: ['2026-11'],
  dataCutoff: '2026-11-30',
  costHidden: false,
  canCreateActions: true,
  version: 'inteligencia-v1',
  periodStatus: 'closed',
  calendarMissingYears: [],
  month: { state: 'closed', text: 'Mes cerrado al 89.0 % de la cuota.', attainment: 0.89, gap: 110_000 },
  health: {
    last: '2026-11',
    state: 'attention',
    stateLabel: 'Atención',
    evaluated: 4,
    components: [
      light({}),
      light({ key: 'customers', label: 'Clientes activos', basis: 'Últimos 3 meses cerrados contra los 3 previos', current: 90, comparison: 100, variation: -0.1, band: 'amber' }),
      light({ key: 'products', label: 'Productos activos', basis: 'Últimos 3 meses cerrados contra los 3 previos', current: 50, comparison: 50, variation: 0, band: 'green' }),
      light({ key: 'margin', label: 'Margen', current: 0.224, comparison: 0.169, variation: 0.325, band: 'green', points: 5.5 }),
    ],
  },
  summary: {
    happens: { text: 'Mes cerrado al 89.0 % de la cuota. Salud de la marca: Atención.' },
    matters: { text: 'Clientes por recuperar: 114 clientes ... Impacto $1,703,412.', signal: 'clientes-por-recuperar', amount: 1_703_412 },
    today: { text: 'Recuperar clientes sin compra. 114 clientes ...', action: 'clientes-por-recuperar', amount: 1_703_412 },
  },
  signals: [
    {
      code: 'clientes-por-recuperar',
      type: 'risk',
      title: 'Clientes por recuperar',
      data: '114 clientes compraron en sep 2026 y no han vuelto en los 2 meses siguientes.',
      amount: 1_703_412,
      count: 114,
      link: { tab: 'clientes', filter: 'por-recuperar' },
      horizon: 'short',
      rows: [{ customerId: 'C1', customerName: 'Cliente Uno', baseRevenue: 400_000, label: 'Cliente Uno', value: 400_000 }],
      moreNote: 'y 30 más menores a $1,000',
    },
    {
      code: 'proyectos-03-04',
      type: 'opportunity',
      title: 'Proyectos 03–04 fuera del cierre',
      data: '2 proyectos en etapa 03–04 con facturación estimada en el mes; no suman al cierre.',
      amount: 800_000,
      count: 2,
      link: { tab: 'pronostico', filter: null },
      horizon: 'short',
      rows: [],
      moreNote: null,
    },
  ],
  plan: [action()],
  ...extra,
})

describe('MB-003 block a: state of the brand', () => {
  const html = render(<IntelligenceContent data={data()} linkTo={linkTo} />)
  const content = text(html)

  it('the health state with its four traffic lights and the figure of each one', () => {
    expect(html).toContain('data-health-state="attention"')
    expect(content).toContain('Salud de la marca Atención')
    expect(html.match(/data-health-component=/g)).toHaveLength(4)
    expect(content).toContain('Venta Verde $3,120,000 vs $3,000,000, +4.0 %')
    expect(content).toContain('Clientes activos Ámbar 90 vs 100, -10.0 %')
    expect(content).toContain('Productos activos Verde 50 vs 50, 0.0 %')
    expect(html).toContain('data-health-band="amber"')
  })

  it('the margin in POINTS', () => {
    expect(content).toContain('Margen Verde 22.4 % vs 16.9 %, +5.5 pts')
  })

  it('a closed month says "Mes cerrado al X %" and the final gap, with no probability', () => {
    expect(content).toContain('Cumplimiento del mes Mes cerrado al 89.0 % de la cuota.')
    expect(content).toContain('Brecha final $110,000')
    expect(html).not.toContain('data-brand-outlook')
  })

  it('an open month: progress, close, gap, daily sales needed and the probability in Spanish', () => {
    const open = text(render(
      <IntelligenceContent
        linkTo={linkTo}
        data={data({
          periodStatus: 'open',
          month: {
            state: 'open',
            text: 'Cierre del mes $950,000 (95.0 % de la cuota de $1,000,000).',
            attainment: 0.6,
            close: 950_000,
            gap: 50_000,
            neededDaily: 25_000,
            outlook: 'posible',
          },
        })}
      />,
    ))

    expect(open).toContain('Avance 60.0 %')
    expect(open).toContain('Cierre del mes $950,000')
    expect(open).toContain('Brecha $50,000')
    expect(open).toContain('Venta diaria necesaria $25,000')
    expect(open).toContain('Probabilidad de cumplir la cuota Posible')
  })

  it('without costs the margin shows no figure, the note says why and the month still shows', () => {
    const hidden = data({
      costHidden: true,
      health: {
        ...data().health!,
        components: [
          ...data().health!.components.filter((item) => item.key !== 'margin'),
          { key: 'margin', label: 'Margen', basis: 'x', current: null, comparison: null, variation: null, band: null, costHidden: true },
        ],
      },
    })
    const view = text(render(<IntelligenceContent data={hidden} linkTo={linkTo} />))

    expect(view).toContain('No tienes acceso a costos de esta marca: el margen no se muestra.')
    expect(view).not.toContain('22.4 %')
    expect(view).toContain('Cumplimiento del mes')
  })

  it('without data to evaluate the health says so (no state invented)', () => {
    const view = text(render(<IntelligenceContent data={data({ health: { last: '2026-11', state: null, stateLabel: null, evaluated: 0, components: [] } })} linkTo={linkTo} />))

    expect(view).toContain('Sin datos suficientes para evaluarla')
  })
})

describe('MB-003 block b: summary in three lines', () => {
  it('what happens, why it matters and what to do today, each with its figure', () => {
    const view = text(render(<IntelligenceContent data={data()} linkTo={linkTo} />))

    expect(view).toContain('Qué pasa Mes cerrado al 89.0 % de la cuota. Salud de la marca: Atención.')
    expect(view).toContain('Por qué importa Clientes por recuperar: 114 clientes ... Impacto $1,703,412.')
    expect(view).toContain('Qué hacer hoy Recuperar clientes sin compra.')
  })

  it('a line without data is "—", never a generic phrase', () => {
    const view = text(render(<IntelligenceContent data={data({ summary: { happens: { text: 'Mes cerrado.' }, matters: null, today: null } })} linkTo={linkTo} />))

    expect(view).toContain('Por qué importa —')
    expect(view).toContain('Qué hacer hoy —')
  })
})

describe('MB-003 block c: risks and opportunities', () => {
  const html = render(<IntelligenceContent data={data()} linkTo={linkTo} />)
  const view = text(html)

  it('one table: signal, type, figure, impact and the link to the tab with its filter', () => {
    expect(html.match(/data-signal="/g)).toHaveLength(2)
    expect(view).toContain('Clientes por recuperar Riesgo')
    expect(view).toContain('Proyectos 03–04 fuera del cierre Oportunidad')
    expect(view).toContain('$1,703,412')
    expect(view).toContain('$800,000')
    expect(html).toContain('href="/brands/BELDEN/clientes?filter=por-recuperar"')
    expect(html).toContain('href="/brands/BELDEN/pronostico"')
    expect(view).toContain('Ver en Clientes')
    expect(view).toContain('Ver en Pronóstico')
  })

  it('the list unfolds with the rows and the note "y N más menores a $1,000"', () => {
    expect(html).toContain('<details data-signal-rows="clientes-por-recuperar"')
    expect(view).toContain('Cliente Uno $400,000')
    expect(view).toContain('y 30 más menores a $1,000')
  })

  it('no signals: it says so, with no empty table', () => {
    const empty = text(render(<IntelligenceContent data={data({ signals: [] })} linkTo={linkTo} />))

    expect(empty).toContain('No hay señales con impacto en pesos para este periodo.')
  })
})

describe('MB-003 block d: plan of action and "Crear acción"', () => {
  it('the action with its detail, impact, expected amount, probability (with its observations) and the button', () => {
    const html = render(<IntelligenceContent data={data()} linkTo={linkTo} />)
    const view = text(html)

    expect(view).toContain('1. Recuperar clientes sin compra')
    expect(view).toContain('114 clientes compraron en sep 2026 y no han vuelto en los 2 meses siguientes.')
    expect(view).toContain('Impacto $1,703,412 Recuperable esperado $425,853 Probabilidad 25.0 % (tasa de 40 observaciones)')
    expect(html).toContain('data-plan-create="clientes-por-recuperar"')
    expect(view).toContain('Crear acción')
  })

  it('the detail is ONE short line; the main rows are in a "Ver principales" list, with their amount and the note', () => {
    const html = render(<IntelligenceContent data={data()} linkTo={linkTo} />)
    const plan = html.slice(html.indexOf('data-brand-plan'))
    const detail = text(plan.slice(plan.indexOf('data-plan-detail'), plan.indexOf('</p>', plan.indexOf('data-plan-detail'))))

    expect(detail).not.toContain('Principales')
    expect(detail).not.toContain('Cliente Uno')
    expect(detail.length).toBeLessThan(140)
    expect(plan).toContain('<details data-plan-featured="clientes-por-recuperar"')
    expect(text(plan)).toContain('Ver principales Cliente Uno $400,000')
    expect(text(plan)).toContain('y 30 más menores a $1,000')
  })

  it('the plan is one card per action: no table, so nothing overlaps and there is no horizontal bar', () => {
    const html = render(<IntelligenceContent data={data({ plan: [action(), action({ rank: 2, code: 'agotados-con-demanda', title: 'Surtir productos agotados con demanda' })] })} linkTo={linkTo} />)
    const plan = html.slice(html.indexOf('data-brand-plan'), html.indexOf('data-plan-read-only') > 0 ? html.indexOf('data-plan-read-only') : undefined)

    expect(html.match(/data-plan-action="/g)).toHaveLength(2)
    expect(plan).not.toContain('<table')
    expect(plan).not.toContain('overflow-x-auto')
    expect(plan).not.toMatch(/min-w-\[\d+px\]/)
  })

  it('the products of the plan and of the table say KEY and MODEL', () => {
    const stock = action({
      code: 'agotados-con-demanda',
      title: 'Surtir productos agotados con demanda',
      detail: '2 productos de línea agotados con venta en los últimos 3 meses.',
      featured: [{ name: 'CB02BBEL03 · 5302UE 008U1000', amount: 14_000 }, { name: 'FDSD012P9', amount: 1_200 }],
      link: { tab: 'productos', filter: 'agotados' },
    })
    const view = text(render(
      <IntelligenceContent
        linkTo={linkTo}
        data={data({
          plan: [stock],
          signals: [{
            code: 'agotados-con-demanda',
            type: 'risk',
            title: 'Agotados con demanda',
            data: '2 productos de línea agotados con venta en los últimos 3 meses.',
            amount: 15_200,
            link: { tab: 'productos', filter: 'agotados' },
            horizon: 'immediate',
            rows: [{ itemKey: 'CB02BBEL03', itemCode: 'CB02BBEL03', model: '5302UE 008U1000', monthlyRevenue: 14_000, label: 'CB02BBEL03 · 5302UE 008U1000', value: 14_000 }, { itemKey: 'FDSD012P9', itemCode: 'FDSD012P9', model: null, monthlyRevenue: 1_200, label: 'FDSD012P9', value: 1_200 }],
            moreNote: null,
          }],
        })}
      />,
    ))

    expect(view).toContain('CB02BBEL03 · 5302UE 008U1000 $14,000')
    expect(view).toContain('FDSD012P9 $1,200')
    expect(view.match(/CB02BBEL03 · 5302UE 008U1000/g)?.length).toBeGreaterThanOrEqual(2)
  })

  it('a probability without enough observations is "—"', () => {
    const view = text(render(<IntelligenceContent data={data({ plan: [action({ probability: null, expectedAmount: null })] })} linkTo={linkTo} />))

    expect(view).toContain('Recuperable esperado — Probabilidad —')
  })

  it('if an open action already exists it says so with its number and the link; no button', () => {
    const html = render(<IntelligenceContent data={data({ plan: [action({ existingAction: { id: '17', status: 'open' } })] })} linkTo={linkTo} />)
    const view = text(html)

    expect(view).toContain('Ya existe una acción abierta (#17).')
    expect(html).toContain('data-create-outcome="exists"')
    expect(html).toContain('href="/actions"')
    expect(html).not.toContain('>Crear acción<')
  })

  it('without write access there is no button, and the plan says it is read only', () => {
    const html = render(<IntelligenceContent data={data({ canCreateActions: false })} linkTo={linkTo} />)

    expect(html).not.toContain('>Crear acción<')
    expect(html).toContain('data-plan-read-only="true"')
    expect(text(html)).toContain('no puede crear acciones')
  })

  it('the control shows the button, or the result of each situation', () => {
    expect(render(<CreateActionControl action={action()} canCreate />)).toContain('>Crear acción<')
    expect(render(<CreateActionControl action={action()} canCreate={false} />)).not.toContain('Crear acción')
    expect(text(render(<ActionOutcomeView outcome={{ status: 'created', actionId: '31' }} />))).toContain('Acción creada (#31).')
    expect(text(render(<ActionOutcomeView outcome={{ status: 'exists', actionId: '17' }} />))).toContain('Ya existe una acción abierta (#17).')
    expect(render(<ActionOutcomeView outcome={{ status: 'idle' }} />)).toBe('')

    const conflict = render(<ActionOutcomeView outcome={{ status: 'error', message: 'No se pudo crear la acción: La marca BELDEN no tiene un PM activo asignado. Pide a un administrador que deje un solo PM activo en la marca.' }} />)

    expect(conflict).toContain('role="alert"')
    expect(text(conflict)).toContain('La marca BELDEN no tiene un PM activo asignado')
  })

  it('no plan: it says so', () => {
    expect(text(render(<IntelligenceContent data={data({ plan: [] })} linkTo={linkTo} />))).toContain('No hay acciones por proponer para este periodo.')
  })
})

describe('MB-003 states of the page', () => {
  it('a month after the data cutoff: only the message', () => {
    const html = render(
      <IntelligenceContent
        linkTo={linkTo}
        data={data({
          periodStatus: 'after-cutoff',
          month: { state: 'after-cutoff', text: 'Mes posterior al corte de datos: aún no hay venta para evaluar.' },
          health: null,
          summary: { happens: null, matters: null, today: null },
          signals: [],
          plan: [],
        })}
      />,
    )

    expect(text(html)).toContain('Mes posterior al corte de datos: aún no hay venta para evaluar.')
    expect(html).not.toContain('data-brand-health')
    expect(html).not.toContain('data-brand-summary')
    expect(html).not.toContain('data-signal=')
  })

  it('without sales it says why', () => {
    const view = text(render(<IntelligenceContent data={{ ...data(), month: undefined, reason: 'no-sales-data' }} linkTo={linkTo} />))

    expect(view).toContain('No hay ventas cargadas.')
  })

  it('missing calendar years are noted', () => {
    expect(text(render(<IntelligenceContent data={data({ calendarMissingYears: [2027] })} linkTo={linkTo} />)))
      .toContain('No hay calendario de días no laborables cargado para 2027')
  })

  it('texts in Spanish, no cents, no old words', () => {
    const view = text(render(<IntelligenceContent data={data()} linkTo={linkTo} />))

    expect(view).not.toMatch(BANNED)
    expect(view).not.toMatch(/\$[\d,]+\.\d{2}\b/)
  })
})
