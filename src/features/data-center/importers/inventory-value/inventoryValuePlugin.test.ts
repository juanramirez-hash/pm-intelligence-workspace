import { describe, expect, it } from 'vitest'

import { detectReportType } from '../../services/reportDetector'
import { importPluginRegistry } from '../../engine/importPluginRegistry'
import { runImportEngine } from '../../engine/importEngine'
import { prepareInventoryValueFile, todayIsoDate } from '../../services/inventoryValueUploadService'
import { inventoryValueImportPlugin } from './inventoryValuePlugin'
import { validateInventoryValueHeaders } from './inventoryValueValidator'

const headers = [
  'Internal ID', 'Marca', 'Name', 'Modelo', 'CLASIFICACION VALOR', 'On Hand', 'costo promedio (USD)', 'Total Value',
  'Moneda', 'Fecha de ultima compra', 'Fecha de ultima venta', 'Class',
]

const rows = [
  { 'Internal ID': 1, Marca: 'AJAX', Name: 'Sensor 1', Modelo: 'S1', 'CLASIFICACION VALOR': 'a', 'On Hand': 10, 'costo promedio (USD)': 5, 'Total Value': 1000, Moneda: 'USD', 'Fecha de ultima compra': new Date('2026-04-16T06:00:00.000Z'), Class: 'Sensores' },
  { 'Internal ID': 2, Marca: 'AJAX', Name: 'Sensor 2', 'CLASIFICACION VALOR': 'Z', 'On Hand': 3, 'Total Value': '' },
  { 'Internal ID': 3, Marca: '', Name: 'DESCUENTO 5%', 'On Hand': 0, 'Total Value': 0 },
]

describe('inventory-value importer', () => {
  it('stores only the planned fields: class A-E from CLASIFICACION VALOR, not from "Class"', () => {
    const result = runImportEngine(inventoryValueImportPlugin, rows)

    expect(result.valid).toBe(true)
    expect(result.ignoredRows).toBe(1)

    const prepared = prepareInventoryValueFile(rows, headers)

    expect(prepared.rows).toHaveLength(2)
    expect(prepared.rows[0]).toMatchObject({
      itemKey: 'SENSOR 1', commercialClass: 'A', onHand: 10, totalValueMxn: 1000, averageCostUsd: 5,
      purchaseCurrency: 'USD', lastPurchaseDate: '2026-04-16', lastSaleDate: null,
    })
    expect(prepared.rows[1]).toMatchObject({ commercialClass: null, totalValueMxn: null })
  })

  it('ignores rows without Marca and warns about stock without value', () => {
    const prepared = prepareInventoryValueFile(rows, headers)

    expect(prepared.summary?.ignoredRows).toBe(1)
    expect(prepared.summary?.stockWithoutValueRows).toBe(1)
    expect(prepared.warnings.join(' ')).toMatch(/sin Total Value/)
    expect(prepared.valid).toBe(true)
  })

  it('rejects repeated Internal ID or Name', () => {
    const prepared = prepareInventoryValueFile([rows[0], rows[0]], headers)

    expect(prepared.valid).toBe(false)
    expect(prepared.errors.join(' ')).toMatch(/repetidas/)
  })

  it('is invalid when the file has "Estatus" (Product Master or by-branch inventory) and never wins detection', () => {
    const withStatus = [...headers, 'Estatus']

    expect(validateInventoryValueHeaders(withStatus).valid).toBe(false)
    expect(inventoryValueImportPlugin.detect(withStatus).valid).toBe(false)
  })

  it('is invalid without the required columns', () => {
    expect(validateInventoryValueHeaders(['Internal ID', 'Name']).missingRequiredFields).toEqual(['onHand', 'totalValueMxn'])
  })

  it('is detected for its own headers', () => {
    expect(importPluginRegistry).toContain(inventoryValueImportPlugin)
    expect(detectReportType(headers).detectedReportType).toBe('inventory-value')
  })

  it('defaults the cut date to today as a local calendar day', () => {
    expect(todayIsoDate(new Date(2026, 11, 4, 23, 30))).toBe('2026-12-04')
  })
})

describe('Product Master guard message', () => {
  it('tells the user the column, not the field, and where the value report goes', async () => {
    const { validateProductMasterHeaders } = await import('../products/productMasterValidator')
    const result = validateProductMasterHeaders(['Name', 'Modelo', 'Marca', 'Total Value'])
    const message = result.errors.find((error) => error.column === 'catalogStatus')?.message

    expect(message).toBe(
      "Falta la columna 'Estatus'. Si es el reporte 'TS - Valor del inventario PM Detalle', cárgalo en la tarjeta 'Valor de inventario (NetSuite)'.",
    )
  })
})
