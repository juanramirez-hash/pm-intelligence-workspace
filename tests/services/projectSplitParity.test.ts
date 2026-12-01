// MB-002: the server split of the sales of a month in transactional and project
// (forecastService.projectSplitQuery) follows the SAME rules as the client
// reconciliation (src/core/business/reconciliation/projectBillingReconciliation.ts),
// for a fixed case: matched documents, a credit note, a voided document, a
// document in conflict, a multi-brand document, a billing document without
// sales and different spellings of the same document number.
//
// The SQL cannot run here, so the rules of the query are written below as a
// small reference (the same conditions the SQL has: active documents, one
// active document per number, normalized number, sales line by line) and
// compared with the client report. The same check runs against the real data
// with server/scripts/simulateForecast.js (it compares the new split with the
// existing reconciliation of the server).

import { describe, expect, it } from 'vitest'

import type {
  NormalizedProjectBillingRow,
} from '../../src/features/data-center/importers/project-billings/projectBillingTypes'
import type {
  NormalizedProjectRow,
} from '../../src/features/data-center/importers/projects/projectTypes'
import type {
  NormalizedSalesRow,
} from '../../src/features/data-center/importers/sales/salesTypes'

import {
  buildBusinessDataModel,
} from '../../src/core/business/builders/buildBusinessDataModel'

import {
  buildProjectBillingReconciliation,
} from '../../src/core/business/reconciliation/projectBillingReconciliation'

import {
  normalizeBrandKey,
} from '../../server/middleware/requireBrandScope.js'

const sale = (documentNumber: string, revenue: number, brand = 'UNV', date = '2026-07-05'): NormalizedSalesRow => ({
  date,
  brand,
  revenue,
  grossProfit: revenue * 0.3,
  customerId: 'C-001',
  customerName: 'Cliente Uno',
  productName: null,
  productCode: null,
  model: 'IPC-001',
  productStatus: null,
  quantity: 1,
  documentNumber,
  location: 'CDMX',
  salesRep: 'EJECUTIVO 1',
  currency: 'MXN',
})

const projectRow = (projectId: string): NormalizedProjectRow => ({
  internalId: `INT-${projectId}`,
  projectId,
  name: `Proyecto ${projectId}`,
  endUser: null,
  customerId: 'C-001',
  customerName: 'Cliente Uno',
  salesExecutive: null,
  location: null,
  assignedBusinessDeveloper: null,
  assignedProductManager: null,
  group: null,
  primaryBrand: 'UNV',
  createdAt: null,
  elapsedDays: null,
  currency: 'USD',
  statusCode: '06',
  statusLabel: '06 Surtido parcialmente',
  forecastStage: 'mature',
  closingProbability: 0.8,
  estimatedCloseDate: null,
  estimatedBillingDate: '2026-07-31',
  amountToClose: 1000,
  observations: null,
  assignedEngineer: null,
  approximateAmount: null,
  invoicedAmount: null,
  reportAmountToInvoice: null,
  amountToInvoice: null,
  isDuplicate: false,
})

const bill = (internalId: string, projectId: string, documentNumber: string, extra: Partial<NormalizedProjectBillingRow> = {}): NormalizedProjectBillingRow => ({
  lineKey: `LINE-${internalId}`,
  duplicateOccurrences: 0,
  internalId,
  projectId,
  projectDescription: null,
  endUser: null,
  customerId: 'C-001',
  customerName: 'Cliente Uno',
  primaryBrand: 'UNV',
  itemCode: 'ITEM-001',
  model: 'IPC-001',
  brand: 'UNV',
  quantity: 1,
  amount: 1000,
  date: '2026-07-05',
  periodId: '2026-07',
  documentNumber,
  documentType: documentNumber.startsWith('NC') ? 'credit_note' : 'invoice',
  documentStatus: 'Open',
  createdFrom: null,
  relatedDocumentStatus: null,
  currency: 'MXN',
  isVoided: false,
  estimatedCloseDate: null,
  estimatedBillingDate: null,
  estimatedDeliveryDate: null,
  salesRepresentative: null,
  salesLocation: null,
  assignedBusinessDeveloper: null,
  purchaseDescription: null,
  ...extra,
})

const SALES = [
  sale('F-PROJ', 1000),
  sale('NC-PROJ', -100),
  sale('F-TRANS', 500, 'TP-LINK'),
  sale('F-VOID', 200),
  sale('F-CONFLICT', 1200),
  sale('F-MULTIBRAND', 800, 'TP-LINK'),
  sale('F-LINES', 300, 'UNV'),
  sale('F-LINES', 700, 'TP-LINK'),
  sale('f-space  1', 400),
  sale('F-OTHER-MONTH', 250, 'UNV', '2026-08-03'),
]

const BILLINGS = [
  bill('B-1', 'PROY-1', 'F-PROJ'),
  bill('B-2', 'PROY-1', 'NC-PROJ', { amount: -100 }),
  bill('B-3', 'PROY-1', 'F-MISSING'),
  bill('B-4', 'PROY-1', 'F-VOID', { isVoided: true, documentStatus: 'Voided' }),
  bill('B-5', 'PROY-1', 'F-CONFLICT'),
  bill('B-6', 'PROY-2', 'F-CONFLICT'),
  bill('B-7', 'PROY-1', 'F-MULTIBRAND', { brand: 'UNV' }),
  bill('B-8', 'PROY-1', 'F-LINES'),
  bill('B-9', 'PROY-1', 'F-SPACE 1'),
  bill('B-10', 'PROY-1', 'F-OTHER-MONTH', { date: '2026-08-03', periodId: '2026-08' }),
]

/** The rules of projectSplitQuery, written as code. */
function serverSplit(
  billings: Array<{ internalId: string, projectId: string, documentNumber: string, isVoided: boolean }>,
  sales: Array<{ documentNumber: string, brand: string, date: string, revenue: number }>,
) {
  const normalize = (value: string) => value.trim().toUpperCase().replace(/\s+/g, ' ')
  // billing_documents: one row per document (internal id), voided if any line is.
  const documents = new Map<string, { documentNumber: string, voided: boolean }>()

  for (const line of billings) {
    const id = line.internalId.trim() !== '' ? line.internalId : normalize(line.documentNumber)
    const current = documents.get(id)

    documents.set(id, {
      documentNumber: normalize(line.documentNumber),
      voided: (current?.voided ?? false) || line.isVoided,
    })
  }

  // active_documents -> project_documents: numbers with ONE active document.
  const active = [...documents.values()].filter((document) => !document.voided && document.documentNumber !== '')
  const counts = new Map<string, number>()

  for (const document of active) {
    counts.set(document.documentNumber, (counts.get(document.documentNumber) ?? 0) + 1)
  }

  const projectNumbers = new Set([...counts].filter(([, count]) => count === 1).map(([number]) => number))
  const result = new Map<string, { revenue: number, project: number }>()

  for (const line of sales) {
    const key = `${line.date.slice(0, 7)}::${normalizeBrandKey(line.brand)}`
    const entry = result.get(key) ?? { revenue: 0, project: 0 }
    const number = normalize(line.documentNumber)

    entry.revenue += line.revenue
    entry.project += number !== '' && projectNumbers.has(number) ? line.revenue : 0
    result.set(key, entry)
  }

  return result
}

describe('MB-002 project split: same rules as the client reconciliation', () => {
  const model = buildBusinessDataModel(SALES, {
    projects: [projectRow('PROY-1'), projectRow('PROY-2')],
    projectBillings: BILLINGS,
  })
  const report = buildProjectBillingReconciliation(model)
  const server = serverSplit(
    BILLINGS,
    SALES.map((row) => ({ documentNumber: row.documentNumber ?? '', brand: row.brand ?? '', date: row.date, revenue: row.revenue })),
  )

  it('gives the same project and transactional revenue per brand and month', () => {
    expect(report.brandPeriods.length).toBeGreaterThan(0)

    for (const brandPeriod of report.brandPeriods) {
      const entry = server.get(`${brandPeriod.periodId}::${normalizeBrandKey(brandPeriod.brandId)}`)

      expect(entry, `${brandPeriod.periodId} ${brandPeriod.brandId}`).toBeDefined()
      expect(entry!.project, `project ${brandPeriod.periodId} ${brandPeriod.brandId}`).toBe(brandPeriod.project.revenue)
      expect(entry!.revenue - entry!.project, `transactional ${brandPeriod.periodId} ${brandPeriod.brandId}`).toBe(brandPeriod.transactional.revenue)
      expect(entry!.revenue).toBe(brandPeriod.total.revenue)
    }

    expect(server.size).toBe(report.brandPeriods.length)
  })

  it('the totals agree: real sales = transactional + billed projects', () => {
    const projectTotal = [...server.values()].reduce((total, entry) => total + entry.project, 0)
    const total = [...server.values()].reduce((sum, entry) => sum + entry.revenue, 0)

    expect(projectTotal).toBe(report.project.revenue)
    expect(total).toBe(report.total.revenue)
    expect(total - projectTotal).toBe(report.transactional.revenue)
  })

  it('what the rules decide in each case', () => {
    const july = (brand: string) => server.get(`2026-07::${brand}`)!

    // Matched: F-PROJ 1000 and NC-PROJ -100 (UNV), F-LINES 300 (UNV), F-SPACE 1 400 (spelling).
    expect(july('UNV').project).toBe(1000 - 100 + 300 + 400)
    // Not project: voided F-VOID (200) and conflict F-CONFLICT (1200) stay transactional.
    expect(july('UNV').revenue - july('UNV').project).toBe(200 + 1200)
    // Multi-brand: the sale of each line goes to its own brand, not to the primary brand.
    expect(july('TPLINK').project).toBe(800 + 700)
    expect(july('TPLINK').revenue - july('TPLINK').project).toBe(500)
    // A billing document without sales (F-MISSING) changes nothing.
    expect(report.quality.missingSalesDocumentNumbers).toEqual(['F-MISSING'])
    expect(report.quality.conflictDocumentNumbers).toEqual(['F-CONFLICT'])
  })

  it('the SQL has the same conditions as the reference', async () => {
    const { projectSplitQuery } = await import('../../server/services/forecastService.js')
    const { sql } = projectSplitQuery('2026-07-01', '2026-07-31', ['UNV'])

    expect(sql).toContain('NOT is_voided')
    expect(sql).toContain('document_number <> \'\'')
    expect(sql).toContain('HAVING COUNT(*) = 1')
    expect(sql).toContain("(ARRAY_AGG(project_id ORDER BY billing_date, document_number, line_key))[1]")
    expect(sql).toContain('GROUP BY document_id')
    expect(sql).toContain("CASE WHEN NULLIF(BTRIM(internal_id), '') IS NOT NULL")
    // One billing document per internal id, voided when any of its lines is.
    expect(sql).toContain('BOOL_OR(is_voided) AS is_voided')
    expect(sql).toContain('LEFT JOIN project_documents d')
  })
})
