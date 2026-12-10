import { describe, expect, it } from 'vitest'

// @ts-expect-error plain JS module of the server
import { InventoryValueValidationError, validateInventoryValueRow } from '../../server/services/inventoryValueChunkImportService.js'
// @ts-expect-error plain JS module of the server
import { isIsoDate } from '../../server/services/inventoryValueRules.js'

const good = {
  sourceRowNumber: 1, snapshotDate: '2026-12-04', itemKey: 'A', internalId: '1', name: 'A', brand: 'X', model: null,
  commercialClass: 'B', onHand: 1, totalValueMxn: 10, averageCostUsd: null, purchaseCurrency: 'USD',
  lastPurchaseDate: '2026-01-02', lastSaleDate: null,
}

describe('inventory value server validation', () => {
  it('accepts a good row', () => {
    expect(validateInventoryValueRow(good, '2026-12-04')).toMatchObject({ itemKey: 'A', commercialClass: 'B', totalValueMxn: 10 })
  })

  it.each([
    ['empty itemKey', { itemKey: '' }],
    ['class F', { commercialClass: 'F' }],
    ['NaN value', { totalValueMxn: Number.NaN }],
    ['text number', { onHand: '3' }],
    ['bad date', { lastPurchaseDate: '2026-02-30' }],
    ['other cut date', { snapshotDate: '2026-12-05' }],
    ['row 0', { sourceRowNumber: 0 }],
  ])('rejects %s', (_label, patch) => {
    expect(() => validateInventoryValueRow({ ...good, ...patch }, '2026-12-04')).toThrow(InventoryValueValidationError)
  })

  it('checks ISO dates strictly', () => {
    expect(isIsoDate('2026-12-04')).toBe(true)
    expect(isIsoDate('2026-13-04')).toBe(false)
    expect(isIsoDate('04/12/2026')).toBe(false)
  })
})
