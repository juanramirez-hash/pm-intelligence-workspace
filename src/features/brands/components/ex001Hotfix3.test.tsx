// EX-001-HOTFIX3: the attention reason as a short chip (directory and Mi día, ONE function), the
// full sentence as tooltip and for screen readers, defined column widths and the close column
// hidden in a closed month (static markup, no network).

import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'

import { MyDayBrandTable } from '../../my-day/components/MyDayBrandTable'
import { attentionReasonChip, declineChipLabel } from '../../my-day/format/myDayLabels'
import type { MyDayBrand } from '../../my-day/api/myDayTypes'
import type { BrandDirectoryRow } from '../api/brandsTypes'
import { BrandsDirectoryTable } from '../pages/BrandsDirectoryPage'

const render = (element: ReactElement) =>
  renderToStaticMarkup(<MemoryRouter>{element}</MemoryRouter>)

const LOST_PHRASE = 'Marca con venta en el periodo anterior y sin actividad en el periodo actual.'
const INACTIVE_PHRASE = 'Marca sin actividad en los periodos actual y anterior.'
const DECLINE_PHRASE = 'Marca con caída relevante de venta frente al periodo anterior.'

const BASE = {
  brandKey: 'STREAMAXMERIVA',
  brandLabel: 'STREAMAX - MERIVA',
  revenue: 300000,
  target: { revenue: 400000, grossProfit: null, grossMargin: null, workingDays: 21 },
  previousRevenue: 520000,
  revenueVariation: -220000,
  revenueVariationPercentage: -0.42,
  grossProfit: 60000,
  grossMargin: 0.2,
  customers: 12,
  products: 30,
  lifecycleStatus: 'active',
  trendStatus: 'declining',
  requiresAttention: true,
  attentionReason: DECLINE_PHRASE,
  lostCustomers: 3,
  attainment: 0.75,
  gap: 100000,
  projectedRevenue: 420000,
  projectedAttainment: 1.05,
  forecast: null,
  hasSalesInPeriod: true,
  firstSaleDate: null,
  lastSaleDate: null,
}

const row = (overrides: Record<string, unknown> = {}) => ({ ...BASE, ...overrides }) as unknown as BrandDirectoryRow
const myDayBrand = (overrides: Record<string, unknown> = {}) => ({ ...BASE, participation: 0.5, ...overrides }) as unknown as MyDayBrand

const chipOf = (html: string) => /<span data-attention-reason="true"[\s\S]*?<\/span><\/span>/.exec(html)?.[0] ?? ''

describe('EX-001-HOTFIX3 the short label of the attention reason (one function)', () => {
  it('"Caída −42 %" with the variation, "Inactiva" and "Perdida"', () => {
    expect(attentionReasonChip(row())).toMatchObject({ kind: 'declining', label: 'Caída −42 %', phrase: DECLINE_PHRASE })
    expect(attentionReasonChip(row({ lifecycleStatus: 'inactive', trendStatus: 'without_comparison', revenueVariationPercentage: null, attentionReason: INACTIVE_PHRASE })))
      .toMatchObject({ kind: 'inactive', label: 'Inactiva', phrase: INACTIVE_PHRASE })
    expect(attentionReasonChip(row({ lifecycleStatus: 'lost', trendStatus: 'without_comparison', revenueVariationPercentage: -1, attentionReason: LOST_PHRASE })))
      .toMatchObject({ kind: 'lost', label: 'Perdida', phrase: LOST_PHRASE })
  })

  it('lost and inactive win over the drop (the order of the server rule) and the label rounds the variation', () => {
    expect(attentionReasonChip(row({ lifecycleStatus: 'lost', attentionReason: LOST_PHRASE }))?.label).toBe('Perdida')
    expect(declineChipLabel(-0.4249)).toBe('Caída −42 %')
    expect(declineChipLabel(-0.425)).toBe('Caída −43 %')
    expect(declineChipLabel(-0.15)).toBe('Caída −15 %')
    expect(declineChipLabel(null)).toBe('Caída')
  })

  it('without a reason there is no chip', () => {
    expect(attentionReasonChip(row({ requiresAttention: false, attentionReason: null }))).toBeNull()
  })

  it('every kind has its own color: lost rose, inactive slate, drop amber', () => {
    expect(attentionReasonChip(row({ lifecycleStatus: 'lost', attentionReason: LOST_PHRASE }))?.className).toContain('rose')
    expect(attentionReasonChip(row({ lifecycleStatus: 'inactive', attentionReason: INACTIVE_PHRASE }))?.className).toContain('slate')
    expect(attentionReasonChip(row())?.className).toContain('amber')
  })
})

describe('EX-001-HOTFIX3 directory table', () => {
  it('the reason is a chip with the label, the full sentence as title and for screen readers', () => {
    const html = render(<BrandsDirectoryTable rows={[row()]} periodStatus="open" />)
    const chip = chipOf(html)

    expect(chip).toContain('data-attention-kind="declining"')
    expect(chip).toContain(`title="${DECLINE_PHRASE}"`)
    expect(chip).toContain('<span aria-hidden="true">Caída −42 %</span>')
    expect(chip).toContain(`<span class="sr-only">${DECLINE_PHRASE}</span>`)
    // The sentence is not printed as visible text in the cell.
    expect(html.replace(/<span class="sr-only">[^<]*<\/span>/g, '').replace(/title="[^"]*"/g, '')).not.toContain(DECLINE_PHRASE)
  })

  it('a chip per reason and "—" when the brand does not require attention', () => {
    const html = render(
      <BrandsDirectoryTable
        periodStatus="open"
        rows={[
          row({ brandKey: 'A', lifecycleStatus: 'lost', trendStatus: 'without_comparison', attentionReason: LOST_PHRASE }),
          row({ brandKey: 'B', lifecycleStatus: 'inactive', trendStatus: 'without_comparison', attentionReason: INACTIVE_PHRASE }),
          row({ brandKey: 'C', requiresAttention: false, attentionReason: null, trendStatus: 'growing' }),
        ]}
      />,
    )
    const cell = (key: string) => html.split(`data-brand-row="${key}"`)[1]?.split('</tr>')[0] ?? ''

    expect(cell('A')).toContain('Perdida')
    expect(cell('B')).toContain('Inactiva')
    expect(cell('C')).not.toContain('data-attention-reason')
    expect(cell('C')).toContain('—')
  })

  it('every column has a defined width, the text columns wrap and the numbers never split', () => {
    const html = render(<BrandsDirectoryTable rows={[row()]} periodStatus="open" />)
    const cols = html.match(/<col class="w-\[\d+px\]"\/>/g) ?? []
    const firstRow = html.split('data-brand-row="STREAMAXMERIVA"')[1]?.split('</tr>')[0] ?? ''
    const cells = firstRow.match(/<td class="[^"]*"/g) ?? []

    expect(cols).toHaveLength(11)
    // Marca and Estado wrap; Motivo is a nowrap chip; the numbers are nowrap and right aligned.
    expect(cells[0]).toContain('whitespace-normal')
    expect(cells[1]).toContain('whitespace-normal')
    expect(cells[3]).toContain('whitespace-nowrap')
    expect(cells[3]).toContain('text-right')
    // No cell keeps the old max-width that made the text overflow onto Venta.
    expect(firstRow).not.toMatch(/max-w-\[260px\]/)
  })

  it('the close column is hidden in a CLOSED month and stays in an open month', () => {
    const closed = render(<BrandsDirectoryTable rows={[row()]} periodStatus="closed" />)
    const open = render(<BrandsDirectoryTable rows={[row()]} periodStatus="open" />)
    const unknown = render(<BrandsDirectoryTable rows={[row()]} />)

    expect(closed).not.toContain('data-directory-close-column')
    expect(closed).not.toContain('data-forecast-close-cell')
    expect(closed).not.toContain('Cierre del mes')
    expect(closed.match(/<col /g)).toHaveLength(10)
    expect(closed).toContain('Avance vs cuota')
    expect(open).toContain('data-directory-close-column')
    expect(open).toContain('data-forecast-close-cell')
    expect(open.match(/<col /g)).toHaveLength(11)
    expect(unknown).toContain('data-directory-close-column')
  })
})

describe('EX-001-HOTFIX3 Mi día brand table uses the same chip', () => {
  it('shows the short label with the sentence as tooltip, and "—" without a reason', () => {
    const html = render(
      <MyDayBrandTable
        brands={[
          myDayBrand(),
          myDayBrand({ brandKey: 'OK', brandLabel: 'OK', requiresAttention: false, attentionReason: null, trendStatus: 'growing' }),
        ]}
      />,
    )
    const chip = chipOf(html)
    const okRow = html.split('data-my-day-brand="OK"')[1]?.split('</tr>')[0] ?? ''

    expect(chip).toContain('Caída −42 %')
    expect(chip).toContain(`title="${DECLINE_PHRASE}"`)
    expect(okRow).not.toContain('data-attention-reason')
    expect(okRow).toContain('—')
  })
})
