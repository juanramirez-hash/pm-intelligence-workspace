// PR-001C: "Calidad de producto" rendered with sample answers of the server (static markup, no network): the gate with its thresholds SHOWN, the
// 4 indicators, the cards (saying which ones are not exclusive), the paged table of exceptions with the total, the cause filter, the Excel with
// and without cost access, and the loading, empty and error states. The outdated "Name no materializado / reimportar después de IQ-002"
// warning is gone.

import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'

import { exportPath, qualityErrorMessage, reportPath } from './api/qualityApi'
import type { QualityException, QualityResponse } from './api/qualityTypes'
import { QualityView, type QualityViewProps } from './components/QualityView'
import { buildQualitySheet, qualityFileName } from './export/exportQuality'
import { gateRuleLines, rangeText, reportRequestOf, thresholdPercent } from './format/qualityFormat'

const render = (element: ReactElement) => renderToStaticMarkup(<MemoryRouter>{element}</MemoryRouter>)

const text = (html: string) =>
  html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/\s+/g, ' ')

const NOOP = () => undefined

const exception = (overrides: Partial<QualityException> = {}): QualityException => ({
  id: 'ambiguous_name::DUP::NO_CODE::UNV::NO_MODEL::DUP|DUP::NO_WARNINGS',
  status: 'ambiguous',
  reason: 'ambiguous_name',
  nameKey: 'DUP',
  codeKey: null,
  brandKey: 'UNV',
  modelKey: null,
  candidateNames: ['DUP', 'DUP'],
  candidateCodes: ['D1', 'D2'],
  attributeWarnings: [],
  rows: 12,
  value: 45_000,
  netRevenue: 40_000,
  grossProfit: 9_000,
  quantity: 30,
  documents: 5,
  ...overrides,
})

const answer = (overrides: Partial<QualityResponse> = {}): QualityResponse => ({
  ok: true,
  rulesVersion: 'calidad-producto-v1',
  rules: {
    gate: {
      approved: { minimumRowCoverage: 0.9, minimumValueCoverage: 0.95 },
      conditioned: { minimumRowCoverage: 0.75, minimumValueCoverage: 0.85 },
    },
    reasons: [
      { reason: 'matched_by_name', status: 'matched', label: 'Conciliado por Name' },
      { reason: 'matched_by_name_with_attribute_warning', status: 'matched', label: 'Conciliado por Name con advertencia' },
      { reason: 'ambiguous_name', status: 'ambiguous', label: 'Name duplicado o ambiguo' },
      { reason: 'product_not_found', status: 'unmatched', label: 'Producto no encontrado' },
    ],
    exportMaxRows: 20000,
  },
  notes: {
    identity: 'Cada línea se concilia por la cascada.',
    value: 'El valor es la magnitud absoluta de la venta de cada línea.',
    gate: 'Aprobado: filas conciliadas ≥ 90 % y valor ≥ 95 %.',
    exceptions: 'Cada fila es una identidad agregada, no una transacción.',
  },
  sources: { salesImportId: 5, productsImportId: 3 },
  costHidden: false,
  status: 'warning',
  statusLabel: 'Condicionado',
  totals: {
    rows: 100_000, value: 50_000_000, matchedRows: 91_000, matchedValue: 46_000_000, nameRows: 88_000, nameValue: 44_000_000,
    historicalRows: 5_000, historicalValue: 2_000_000, warningRows: 3_000, warningValue: 1_500_000, fallbackRows: 3_000, fallbackValue: 2_000_000,
    ambiguousRows: 4_000, ambiguousValue: 2_500_000, unmatchedRows: 5_000, unmatchedValue: 1_500_000, missingIdentityRows: 1_000,
  },
  coverage: { rows: 0.91, value: 0.92, nameRows: 0.88, nameValue: 0.88 },
  kpis: { rowCoverage: 0.91, valueCoverage: 0.92, catalogProducts: 4300, exceptionRows: 9_000, exceptionGroups: 1_234, attributeWarningGroups: 56 },
  cards: [
    { id: 'by_name', label: 'Por Name', exclusive: false, note: 'Incluye "Histórico por Name" y "Advertencias": no suma con ellas.', rows: 88_000, value: 44_000_000 },
    { id: 'historical', label: 'Histórico por Name', exclusive: false, note: 'Ya está dentro de "Por Name".', rows: 5_000, value: 2_000_000 },
    { id: 'warnings', label: 'Advertencias', exclusive: false, note: 'Ya está dentro de "Por Name".', rows: 3_000, value: 1_500_000 },
    { id: 'fallback', label: 'Fallback', exclusive: true, note: 'Código ERP o marca + modelo.', rows: 3_000, value: 2_000_000 },
    { id: 'ambiguous', label: 'Ambiguo', exclusive: true, note: 'Más de un candidato.', rows: 4_000, value: 2_500_000 },
    { id: 'unmatched', label: 'Sin correspondencia', exclusive: true, note: 'No encontrado o sin identidad.', rows: 5_000, value: 1_500_000 },
  ],
  reasons: [
    { reason: 'matched_by_name', status: 'matched', label: 'Conciliado por Name', rows: 80_000, value: 40_000_000 },
    { reason: 'matched_by_name_with_attribute_warning', status: 'matched', label: 'Conciliado por Name con advertencia', rows: 3_000, value: 1_500_000 },
    { reason: 'ambiguous_name', status: 'ambiguous', label: 'Name duplicado o ambiguo', rows: 4_000, value: 2_500_000 },
    { reason: 'product_not_found', status: 'unmatched', label: 'Producto no encontrado', rows: 5_000, value: 1_500_000 },
  ],
  exceptions: { total: 1_234, hasMore: true, limit: 50, offset: 0, reason: '', rows: [exception()] },
  ...overrides,
})

const call = (data: QualityResponse | null, status: 'loading' | 'error' | 'success' = 'success') => ({ status, data, error: null, onRetry: NOOP })

const props = (overrides: Partial<QualityViewProps> = {}): QualityViewProps => ({
  call: call(answer()),
  reason: '',
  offset: 0,
  onReasonChange: NOOP,
  onOffsetChange: NOOP,
  loadExport: () => Promise.reject(new Error('not used')),
  ...overrides,
})

describe('PR-001C the gate: the thresholds are SHOWN, from the server', () => {
  const html = render(<QualityView {...props()} />)

  it('shows the status and the three levels with their numbers; the current level is marked', () => {
    expect(html).toContain('data-quality-gate="warning"')
    expect(text(html)).toContain('Gate condicionado')

    const lines = text(html.split('data-quality-thresholds="true"')[1]?.split('</ul>')[0] ?? '')

    expect(lines).toContain('Aprobado: filas conciliadas ≥ 90 % y valor ≥ 95 %')
    expect(lines).toContain('Condicionado: filas conciliadas ≥ 75 % y valor ≥ 85 %')
    expect(lines).toContain('Bloqueado: por debajo del nivel condicionado')
    expect(html.split('data-quality-threshold="warning"')[1]?.split('>')[0]).toContain('font-semibold')
  })

  it('the numbers are written from the constants of the server, not from the screen', () => {
    const changed = answer()

    changed.rules.gate.approved = { minimumRowCoverage: 0.92, minimumValueCoverage: 0.97 }

    const out = text(render(<QualityView {...props({ call: call(changed) })} />))

    expect(out).toContain('filas conciliadas ≥ 92 % y valor ≥ 97 %')
    expect(gateRuleLines(changed.rules)[0]!.text).toBe('filas conciliadas ≥ 92 % y valor ≥ 97 %')
    expect(thresholdPercent(0.955)).toBe('95.5 %')
  })

  it('every status has its words: aprobado, condicionado, bloqueado and sin diagnóstico', () => {
    for (const [status, label] of [['passed', 'Gate aprobado'], ['failed', 'Gate bloqueado']] as const) {
      expect(text(render(<QualityView {...props({ call: call(answer({ status })) })} />))).toContain(label)
    }
  })

  it('the inert threshold is gone from the screen and the answer', () => {
    expect(JSON.stringify(answer())).not.toContain('classifiedExceptionRate')
    expect(text(html)).not.toMatch(/tasa de excepciones/i)
  })
})

describe('PR-001C the 4 indicators and the cards of coverage', () => {
  const html = render(<QualityView {...props()} />)
  const plain = text(html)

  it('coverage by rows and by value, products of the master and exceptions', () => {
    for (const label of ['Cobertura por filas', 'Cobertura por valor', 'Product Master', 'Excepciones']) {
      expect(plain).toContain(label)
    }

    expect(plain).toContain('91.0%')
    expect(plain).toContain('92.0%')
    expect(plain).toContain('4,300')
    expect(plain).toContain('9,000')
    expect(plain).toContain('1,234 excepciones · 56 advertencias')
  })

  it('the cards say which are NOT exclusive: Por Name includes the historical ones and the ones with a warning', () => {
    expect(html.match(/data-quality-non-exclusive="true"/g)).toHaveLength(3)
    expect(html).toContain('data-quality-card="by_name" data-quality-exclusive="false"')
    expect(html).toContain('data-quality-card="fallback" data-quality-exclusive="true"')
    expect(html.split('data-quality-card="fallback"')[1]?.split('</div>')[0]).not.toContain('No excluyente')
    expect(plain).toContain('Incluye "Histórico por Name" y "Advertencias": no suma con ellas.')
    expect(plain).toContain('"Por Name" incluye "Histórico por Name" y "Advertencias"')
    expect(plain).toContain('El valor es la magnitud absoluta de la venta')
  })
})

describe('PR-001C the table of exceptions: paged, with the total and no hidden cap', () => {
  const html = render(<QualityView {...props()} />)

  it('says the total and the range, and offers the next page (it is NOT cut at 100)', () => {
    expect(text(html)).toContain('Mostrando 1–50 de 1,234 excepciones')
    expect(html).toContain('data-quality-range="true"')
    expect(text(html)).toContain('Siguiente')
    expect(rangeText({ total: 1234, offset: 1200, limit: 50 })).toBe('Mostrando 1,201–1,234 de 1,234 excepciones')
    expect(rangeText({ total: 0, offset: 0, limit: 50 })).toBe('Sin excepciones')
  })

  it('every exception has its cause, Name and code, brand and model, rows, value and candidates', () => {
    const row = html.split('data-quality-exception="ambiguous_name"')[1]?.split('</tr>')[0] ?? ''

    expect(text(row)).toContain('Name duplicado o ambiguo')
    expect(text(row)).toContain('DUP')
    expect(text(row)).toContain('Sin código alterno')
    expect(text(row)).toContain('Sin modelo')
    expect(text(row)).toContain('12')
    expect(text(row)).toContain('$45,000')
    expect(text(row)).toContain('DUP, DUP')
  })

  it('a warning names what differs from the master', () => {
    const warned = exception({ status: 'matched', reason: 'matched_by_name_with_attribute_warning', attributeWarnings: ['brand_mismatch', 'model_mismatch'], candidateNames: ['CI-A'] })
    const out = render(<QualityView {...props({ call: call(answer({ exceptions: { total: 1, hasMore: false, limit: 50, offset: 0, reason: '', rows: [warned] } })) })} />)

    expect(text(out)).toContain('Marca distinta a la del maestro · Modelo distinto al del maestro')
  })

  it('the filter by cause lists only the causes that are exceptions or warnings, and an empty filter says so', () => {
    const options = html.split('data-quality-reason-filter="true"')[1]?.split('</select>')[0] ?? ''

    expect(text(options)).toContain('Todas las causas')
    expect(text(options)).toContain('Name duplicado o ambiguo')
    expect(text(options)).toContain('Conciliado por Name con advertencia')
    expect(text(options)).not.toContain('Conciliado por Name Name')
    expect(options).not.toContain('value="matched_by_name"')

    const empty = render(<QualityView {...props({ reason: 'product_not_found', call: call(answer({ exceptions: { total: 0, hasMore: false, limit: 50, offset: 0, reason: 'product_not_found', rows: [] } })) })} />)

    expect(text(empty)).toContain('No hay excepciones con este filtro.')
  })

  it('the page and the cause go to the server as the request of the screen', () => {
    expect(reportRequestOf({ reason: 'ambiguous_name', offset: 100 })).toEqual({ reason: 'ambiguous_name', limit: 50, offset: 100 })
    expect(reportPath({ reason: 'ambiguous_name', limit: 50, offset: 100 })).toBe('/api/data-quality/products?reason=ambiguous_name&limit=50&offset=100')
    expect(reportPath({ limit: 50, offset: 0 })).toBe('/api/data-quality/products?limit=50')
    expect(exportPath({ reason: 'ambiguous_name' })).toBe('/api/data-quality/products/export?reason=ambiguous_name')
    expect(exportPath({})).toBe('/api/data-quality/products/export')
  })
})

describe('PR-001C the Excel: the whole list, Gross Profit only with cost access', () => {
  it('has the button of the lists of Excel and, without cost access, tells that the profit is not in the file', () => {
    const withCost = render(<QualityView {...props()} />)
    const without = render(<QualityView {...props({ call: call(answer({ costHidden: true })) })} />)

    expect(withCost).toContain('data-list-export="excepciones"')
    expect(text(withCost)).toContain('Descargar Excel')
    expect(text(withCost)).not.toContain('Sin acceso a costos')
    expect(text(without)).toContain('Sin acceso a costos: el archivo no incluye utilidad bruta.')
  })

  it('writes the columns the server sent, in its order, and nothing else (no 0 in the place of the profit)', () => {
    const withCost = buildQualitySheet({ columns: [{ key: 'reason', label: 'Causa' }, { key: 'grossProfit', label: 'Gross Profit' }], rows: [{ reason: 'Ambiguo', grossProfit: 9000 }] })
    const without = buildQualitySheet({ columns: [{ key: 'reason', label: 'Causa' }], rows: [{ reason: 'Ambiguo' }] })

    expect(withCost).toEqual([['Causa', 'Gross Profit'], ['Ambiguo', 9000]])
    expect(without).toEqual([['Causa'], ['Ambiguo']])
    expect(qualityFileName('ambiguous_name')).toBe('calidad-producto-excepciones-ambiguous_name.xlsx')
    expect(qualityFileName('')).toBe('calidad-producto-excepciones-todas.xlsx')
  })
})

describe('PR-001C states: loading, empty and error; the outdated warning is gone', () => {
  it('loading says what the server is doing', () => {
    const out = render(<QualityView {...props({ call: call(null, 'loading') })} />)

    expect(out).toContain('data-quality-loading="true"')
    expect(text(out)).toContain('Calculando la conciliación de todas las ventas')
  })

  it('without sales there is no diagnosis, not a 0 % gate', () => {
    const empty = render(<QualityView {...props({ call: call(answer({ reason: 'no-sales-data', status: 'not_available', totals: { ...answer().totals, rows: 0 } })) })} />)

    expect(empty).toContain('data-quality-state="empty"')
    expect(text(empty)).toContain('Diagnóstico no disponible')
    expect(empty).not.toContain('data-quality-gate')
  })

  it('an error says it with a retry; a 403 is explained', () => {
    const failed = render(<QualityView {...props({ call: { status: 'error', data: null, error: new Error(qualityErrorMessage(403, null)), onRetry: NOOP } })} />)

    expect(text(failed)).toContain('solo para administradores y gerentes')
    expect(text(failed)).toContain('Reintentar')
  })

  it('the "Name no materializado / reimportar después de IQ-002" warning is not shown any more', () => {
    for (const data of [answer(), answer({ totals: { ...answer().totals, nameRows: 0 } })]) {
      const out = text(render(<QualityView {...props({ call: call(data) })} />))

      expect(out).not.toMatch(/materializado|IQ-002|Reimporta/)
    }
  })
})
