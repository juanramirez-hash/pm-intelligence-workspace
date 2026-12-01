// MB-002: the single "Exportar" of /forecast: two sheets (Por marca, Proyectos)
// with the cost rules (a hidden cost is an empty cell, never 0).

import { describe, expect, it } from 'vitest'

import type {
  ForecastBrand,
  ForecastProject,
  ForecastResponse,
} from '../api/forecastTypes'

import {
  EXPORT_COST_NOTE,
  buildBrandsSheet,
  buildForecastWorkbook,
  buildProjectsSheet,
} from './exportForecast'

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
  attainment: 0.90004,
  gap: 140_000,
  neededDaily: 23_333.4,
  spread: 0.1,
  scenarios: {
    conservative: { revenue: 1_170_000, attainment: 0.9 },
    expected: { revenue: 1_260_000, attainment: 1 },
    accelerated: { revenue: 1_350_000, attainment: 1.1 },
  },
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

describe('MB-002 export: sheet Por marca', () => {
  it('one row per brand, in the order of the screen, amounts without cents', () => {
    const sheet = buildBrandsSheet([brand({ brandKey: 'ZKTECO', brandLabel: 'ZKTECO' }), brand()])
    const header = sheet[0] ?? []

    expect(sheet).toHaveLength(3)
    expect(sheet[1]?.[0]).toBe('ZKTECO')
    expect(sheet[2]?.[0]).toBe('BELDEN')
    expect(header).toContain('Cierre del mes')
    expect(header).toContain('Agotados con demanda')

    const row = sheet[2] ?? []
    const at = (name: string) => row[header.indexOf(name)]

    expect(at('Venta real')).toBe(900_000)
    expect(at('Proyectos facturados')).toBe(300_000)
    expect(at('Cierre del mes')).toBe(1_260_000)
    expect(at('Cumplimiento')).toBe(0.9)
    expect(at('Venta diaria necesaria')).toBe(23_333)
    expect(at('Confianza')).toBe('Media')
    expect(at('Utilidad bruta real')).toBe(180_000)
    expect(at('Utilidad bruta proyectada')).toBe(250_000)
  })

  it('a missing value is an empty cell, never 0', () => {
    const sheet = buildBrandsSheet([brand({ close: null, attainment: null, gap: null, neededDaily: null, dailyPace: null, target: null, outOfStockWithDemand: null })])
    const header = sheet[0] ?? []
    const row = sheet[1] ?? []

    for (const name of ['Cuota', 'Ritmo diario sin proyectos', 'Cierre del mes', 'Cumplimiento', 'Brecha', 'Venta diaria necesaria', 'Agotados con demanda']) {
      expect(row[header.indexOf(name)], name).toBeNull()
    }
  })

  it('without cost access to any brand the gross profit columns are left out', () => {
    const sheet = buildBrandsSheet([brand({ costHidden: true, grossProfit: null })])

    expect(sheet[0]).not.toContain('Utilidad bruta real')
    expect(sheet[0]).not.toContain('Utilidad bruta proyectada')
    expect(sheet[1]).toHaveLength(sheet[0]?.length ?? -1)
    expect(sheet.flat()).toContain(EXPORT_COST_NOTE)
  })

  it('with a mix, the hidden brand is an empty cell and the note is added', () => {
    const sheet = buildBrandsSheet([brand(), brand({ brandKey: 'ZKTECO', brandLabel: 'ZKTECO', costHidden: true, grossProfit: null })])
    const header = sheet[0] ?? []
    const index = header.indexOf('Utilidad bruta real')

    expect(sheet[1]?.[index]).toBe(180_000)
    expect(sheet[2]?.[index]).toBeNull()
    expect(sheet[2]?.[index + 1]).toBeNull()
    expect(sheet.flat()).toContain(EXPORT_COST_NOTE)
  })

  it('no note when every cost is visible', () => {
    expect(buildBrandsSheet([brand()]).flat()).not.toContain(EXPORT_COST_NOTE)
  })
})

describe('MB-002 export: sheet Proyectos', () => {
  it('the projects that enter and the opportunity, with their group and state', () => {
    const sheet = buildProjectsSheet({
      included: [project()],
      opportunity: [project({ projectId: 'P-0301', statusCode: '03', statusLabel: '03 - Propuesta', entersClose: false, contribution: 'opportunity', stageProbability: null, billedAfterImportMxn: null, netMxn: null, weightedMxn: null, amountMxn: 900_000, closingProbability: 0.3 })],
    })
    const header = sheet[0] ?? []
    const at = (row: number, name: string) => sheet[row]?.[header.indexOf(name)]

    expect(sheet).toHaveLength(3)
    expect(at(1, 'Grupo')).toBe('Entra al cierre (05–06)')
    expect(at(1, 'Ponderado (MXN)')).toBe(120_000)
    expect(at(1, 'Probabilidad de la etapa')).toBe(0.8)
    expect(at(1, 'Estado')).toBe('Entra al cierre')
    expect(at(2, 'Grupo')).toBe('Oportunidad (03–04)')
    expect(at(2, 'Monto por cerrar (MXN)')).toBe(900_000)
    expect(at(2, 'Probabilidad de cierre del archivo')).toBe(0.3)
    // The opportunity has no weight: empty, not 0.
    expect(at(2, 'Ponderado (MXN)')).toBeNull()
    expect(at(2, 'Por facturar (MXN)')).toBeNull()
    expect(at(2, 'Estado')).toBe('Oportunidad: fuera del cierre')
  })

  it('a project without exchange rate is left with empty amounts and says why', () => {
    const sheet = buildProjectsSheet({
      included: [project({ contribution: 'missing-rate', entersClose: false, exchangeRate: null, amountMxn: null, netMxn: 0, weightedMxn: 0 })],
      opportunity: [],
    })
    const header = sheet[0] ?? []

    expect(sheet[1]?.[header.indexOf('Tipo de cambio')]).toBeNull()
    expect(sheet[1]?.[header.indexOf('Monto por cerrar (MXN)')]).toBeNull()
    expect(sheet[1]?.[header.indexOf('Estado')]).toBe('Sin tipo de cambio: no se suma')
  })

  it('has no cost columns', () => {
    expect((buildProjectsSheet({ included: [], opportunity: [] })[0] ?? []).join(' ')).not.toMatch(/utilidad|margen|costo/i)
  })
})

describe('MB-002 export: one file, two sheets', () => {
  it('Por marca and Proyectos, built from the response on screen', () => {
    const data: ForecastResponse = {
      ok: true,
      view: 'mine',
      brandSource: 'assigned',
      period: '2026-11',
      periods: [],
      dataCutoff: '2026-11-24',
      portfolio: { ...brand(), brands: 1 },
      brands: [brand()],
      projects: { included: [project()], opportunity: [], totals: { included: 1, rawMxn: 150_000, weightedMxn: 120_000, opportunityProjects: 0, opportunityMxn: 0 } },
    }
    const workbook = buildForecastWorkbook(data)

    expect(workbook.map((sheet) => sheet.name)).toEqual(['Por marca', 'Proyectos'])
    expect(workbook[0]?.rows).toHaveLength(2)
    expect(workbook[1]?.rows).toHaveLength(2)
  })

  it('without projects in the response the sheet only has its header', () => {
    const workbook = buildForecastWorkbook({
      ok: true, view: 'all', brandSource: 'all-brands', period: null, periods: [], dataCutoff: null, portfolio: null, brands: [],
    })

    expect(workbook[1]?.rows).toHaveLength(1)
  })
})
