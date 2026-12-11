// IC-001B: Configuración > Objetivos de AGING rendered with sample data (static markup, no network),
// the repository calls and its place in Configuración.

import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  loadAgingTargets,
  removeAgingTarget,
  saveAgingTarget,
  type AgingTargetsResponse,
} from './agingTargetsRepository'
import { parseTargetInput, quarterLabel } from './agingTargetsFormat'
import { AgingTargetsSettingsView } from './AgingTargetsSettings'

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ')

function response(overrides: Partial<AgingTargetsResponse> = {}): AgingTargetsResponse {
  return {
    ok: true,
    quarter: '2026-Q4',
    quarters: ['2026-Q4', '2027-Q1'],
    targets: [
      { quarter: '2026-Q4', brandKey: 'AJAX', brandLabel: 'AJAX', targetMxn: 636152, updatedAt: null, inSales: true, inPhoto: true },
      { quarter: '2026-Q4', brandKey: 'UNVUNIVIEW', brandLabel: 'UNV (UNIVIEW)', targetMxn: 794175, updatedAt: null, inSales: false, inPhoto: false },
    ],
    brands: [{ brandKey: 'AJAX', brandLabel: 'AJAX', inSales: true, inPhoto: true }],
    ...overrides,
  }
}

const render = (data: AgingTargetsResponse | null, status: 'loading' | 'success' | 'error' = 'success', message: string | null = null) =>
  renderToStaticMarkup(
    <AgingTargetsSettingsView
      data={data}
      quarter="2026-Q4"
      status={status}
      error={null}
      busy={false}
      message={message}
      onQuarterChange={() => {}}
      onSave={() => {}}
      onRemove={() => {}}
      onRetry={() => {}}
    />,
  )

describe('IC-001B Configuración > Objetivos de AGING', () => {
  it('lists the targets of the quarter in MXN with edit and remove', () => {
    const html = render(response())
    const ajax = text(html.split('data-aging-target="AJAX"')[1]?.split('</tr>')[0] ?? '')

    expect(ajax).toContain('AJAX')
    expect(ajax).toContain('$636,152')
    expect(ajax).toContain('Editar')
    expect(ajax).toContain('Quitar')
    expect(text(html)).toContain('2 marcas')
    expect(text(html)).toContain('4.º trimestre de 2026')
  })

  it('warns about the brands that do not appear in the last inventory photo', () => {
    const html = render(response())
    const warning = text(html.split('data-aging-targets-unmatched')[1] ?? '')

    expect(warning).toContain('1 marca no aparece en la última foto')
    expect(warning).toContain('UNV (UNIVIEW)')
    expect(render(response({ targets: [response().targets[0]!] }))).not.toContain('data-aging-targets-unmatched')
  })

  it('offers the form (brand, amount) disabled until both are valid, and the quarters', () => {
    const html = render(response())

    expect(html).toContain('data-aging-targets-form="true"')
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Agregar o cambiar/)
    expect(html).toContain('<option value="2027-Q1">1.º trimestre de 2027</option>')
  })

  it('says so when the quarter has no targets, and shows the loading state', () => {
    expect(render(response({ targets: [] }))).toContain('data-aging-targets-empty="true"')
    expect(text(render(null, 'loading'))).toContain('Cargando…')
  })

  it('parses what the administrator types', () => {
    expect(parseTargetInput('1,061,347')).toBe(1061347)
    expect(parseTargetInput('$ 500.50')).toBe(500.5)
    expect(parseTargetInput('0')).toBe(0)

    for (const bad of ['', 'abc', '-5', '1.234', '1e6']) {
      expect(parseTargetInput(bad), bad).toBeNull()
    }

    expect(quarterLabel('2027-Q1')).toBe('1.º trimestre de 2027')
  })
})

describe('IC-001B aging targets repository', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function stubFetch(payload: unknown, ok = true) {
    const fetchMock = vi.fn(async () => ({ ok, status: ok ? 200 : 400, json: async () => payload }))

    vi.stubGlobal('fetch', fetchMock)

    return fetchMock
  }

  it('calls the admin endpoints', async () => {
    const fetchMock = stubFetch({ ok: true })

    await loadAgingTargets(null)
    await loadAgingTargets('2026-Q4')
    await saveAgingTarget('2026-Q4', 'STREAMAXMERIVA', 1684482)
    await removeAgingTarget('2026-Q4', 'AJAX')

    const calls = fetchMock.mock.calls as unknown as Array<[string, RequestInit?]>

    expect(calls.map(([url]) => url)).toEqual([
      '/api/settings/aging-targets',
      '/api/settings/aging-targets?quarter=2026-Q4',
      '/api/settings/aging-targets/2026-Q4/STREAMAXMERIVA',
      '/api/settings/aging-targets/2026-Q4/AJAX',
    ])
    expect(calls[2]![1]).toMatchObject({ method: 'PUT', body: JSON.stringify({ targetMxn: 1684482 }) })
    expect(calls[3]![1]).toMatchObject({ method: 'DELETE' })
  })

  it('surfaces the server message on an error', async () => {
    stubFetch({ ok: false, error: 'Marca inválida' }, false)

    await expect(saveAgingTarget('2026-Q4', 'X', 1)).rejects.toThrow('Marca inválida')
  })
})
