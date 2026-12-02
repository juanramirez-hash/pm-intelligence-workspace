// EX-001: the reason of the attention in the Marcas directory and the trend block of
// the portfolio panel, rendered with sample data (static markup, no network).

import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'

import type {
  BrandDirectoryRow,
  BrandPortfolioSeriesResponse,
  BrandSeriesMonth,
} from '../api/brandsTypes'
import { BrandsDirectoryTable } from '../pages/BrandsDirectoryPage'
import { BrandPortfolioSeriesView } from './BrandPortfolioPanel'

const render = (element: ReactElement) =>
  renderToStaticMarkup(<MemoryRouter>{element}</MemoryRouter>)

const text = (html: string) =>
  html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ')

const ROW = {
  brandKey: 'UNVUNIVIEW',
  brandLabel: 'UNV (UNIVIEW)',
  revenue: 300000,
  target: { revenue: 400000, grossProfit: null, grossMargin: null, workingDays: 21 },
  previousRevenue: 250000,
  revenueVariation: 50000,
  revenueVariationPercentage: 0.2,
  grossProfit: 60000,
  grossMargin: 0.2,
  customers: 12,
  products: 30,
  lifecycleStatus: 'active' as const,
  trendStatus: 'growing' as const,
  requiresAttention: false,
  attentionReason: null,
  lostCustomers: 3,
  attainment: 0.75,
  gap: 100000,
  projectedRevenue: 420000,
  projectedAttainment: 1.05,
  forecast: null,
  hasSalesInPeriod: true,
  firstSaleDate: null,
  lastSaleDate: null,
} as unknown as BrandDirectoryRow

describe('EX-001 reason of the attention in the directory', () => {
  const lost = {
    ...ROW,
    brandKey: 'GEOVISION',
    brandLabel: 'GEOVISION',
    requiresAttention: true,
    attentionReason: 'Marca con venta en el periodo anterior y sin actividad en el periodo actual.',
    lifecycleStatus: 'lost',
    trendStatus: 'without_comparison',
  } as unknown as BrandDirectoryRow

  it('shows a column "Motivo de atención" with the reason of the rule only for the brands that require it', () => {
    const html = render(<BrandsDirectoryTable rows={[lost, ROW]} />)
    const lostRow = html.split('data-brand-row="GEOVISION"')[1]?.split('</tr>')[0] ?? ''
    const healthyRow = html.split('data-brand-row="UNVUNIVIEW"')[1]?.split('</tr>')[0] ?? ''

    expect(text(html)).toContain('Motivo de atención')
    expect(lostRow).toContain('data-attention-reason="true"')
    expect(text(lostRow)).toContain('Marca con venta en el periodo anterior y sin actividad en el periodo actual.')
    expect(healthyRow).not.toContain('data-attention-reason')
  })
})

describe('EX-001 trend of the portfolio', () => {
  const month = (periodId: string, revenue: number | null, target: number | null, partial = false): BrandSeriesMonth => ({
    periodId,
    hasSales: revenue !== null,
    partial,
    revenue,
    grossProfit: null,
    grossMargin: null,
    customers: null,
    products: null,
    documents: null,
    quantity: null,
    target: target === null ? null : { revenue: target, grossProfit: null, grossMargin: null },
    attainment: revenue !== null && target ? revenue / target : null,
  })
  const base: BrandPortfolioSeriesResponse = {
    ok: true,
    view: 'mine',
    brandSource: 'assigned',
    brandCount: 3,
    period: '2026-11',
    dataCutoff: '2026-11-24',
    costHidden: false,
    series: [month('2026-09', 300000, 280000), month('2026-10', null, 280000), month('2026-11', 120000, 300000, true)],
  }

  it('shows the months with the quota, "—" for a month without sales and the title of the block', () => {
    const html = render(<BrandPortfolioSeriesView view="mine" status="success" data={base} error={null} onRetry={() => {}} />)
    const content = text(html)

    expect(content).toContain('Tendencia mensual de la cartera')
    expect(content).toContain('Mis marcas · 3 marcas')
    expect(html).toContain('data-brand-portfolio-series="mine"')
    expect(html).toContain('data-series-month="2026-10"')
    expect(text(html.split('data-series-month="2026-10"')[1]?.split('</li>')[0] ?? '')).toContain('—')
    expect(content).toContain('$300,000')
    expect(content).not.toContain('$0')
  })

  it('in Todas it does not wait for a click: no "Ver comparativo" button in the trend block', () => {
    const html = render(
      <BrandPortfolioSeriesView view="all" status="success" data={{ ...base, view: 'all', brandSource: 'all-brands', brandCount: null }} error={null} onRetry={() => {}} />,
    )

    expect(html).toContain('data-brand-portfolio-series="all"')
    expect(html).not.toContain('data-brand-portfolio-expand')
    expect(text(html)).toContain('Todas las marcas')
  })

  it('shows its own loading, error and empty states', () => {
    const loading = render(<BrandPortfolioSeriesView view="mine" status="loading" data={null} error={null} onRetry={() => {}} />)
    const failed = render(<BrandPortfolioSeriesView view="mine" status="error" data={null} error={new Error('Falló la tendencia')} onRetry={() => {}} />)
    const empty = render(
      <BrandPortfolioSeriesView view="mine" status="success" data={{ ...base, series: null, reason: 'no-sales-data' }} error={null} onRetry={() => {}} />,
    )

    expect(loading).toContain('data-my-day-block="Tendencia mensual de la cartera"')
    expect(text(failed)).toContain('Falló la tendencia')
    expect(text(empty)).toContain('No hay ventas cargadas.')
  })
})
