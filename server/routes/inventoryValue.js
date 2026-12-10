import { Router } from 'express'

import {
  InventoryValueValidationError,
  appendInventoryValueChunk,
  cancelInventoryValueChunkImport,
  finalizeInventoryValueChunkImport,
  loadLatestInventoryValueImport,
  startInventoryValueChunkImport,
} from '../services/inventoryValueChunkImportService.js'
import { isIsoDate } from '../services/inventoryValueRules.js'

// IC-001A: import of the inventory value photo. Mounted behind requireDataImportAccess (team-wide scope and write access).
export function createInventoryValueRouter(pool) {
  const router = Router()

  function handle(label, action) {
    return async (req, res) => {
      try {
        return res.json({ ok: true, dataset: 'inventoryValue', ...(await action(req)) })
      } catch (error) {
        if (error instanceof InventoryValueValidationError) {
          return res.status(400).json({ ok: false, error: error.message })
        }

        console.error(`Inventory value ${label} failed:`, error)

        return res.status(500).json({ ok: false, error: `Inventory value ${label} failed` })
      }
    }
  }

  function importIdOf(req) {
    const importId = Number(req.params.importId)

    if (!Number.isInteger(importId) || importId <= 0) {
      throw new InventoryValueValidationError('Inventory value importId is invalid')
    }

    return importId
  }

  router.get(
    '/latest',
    handle('latest load', async () => ({ latest: await loadLatestInventoryValueImport(pool) })),
  )

  router.post(
    '/imports/start',
    handle('import start', async (req) => {
      const { fileName, sourceRowCount, snapshotDate, checksumSha256 = null } = req.body ?? {}

      if (typeof fileName !== 'string' || fileName.trim() === '') {
        throw new InventoryValueValidationError('Inventory value fileName is required')
      }

      if (!Number.isInteger(sourceRowCount) || sourceRowCount <= 0) {
        throw new InventoryValueValidationError('Inventory value sourceRowCount must be a positive integer')
      }

      if (!isIsoDate(snapshotDate)) {
        throw new InventoryValueValidationError('Inventory value snapshotDate (Fecha del corte) is required (YYYY-MM-DD)')
      }

      const userId = req.session?.user?.id

      if (userId === null || userId === undefined) {
        throw new InventoryValueValidationError('Authentication required')
      }

      return {
        import: await startInventoryValueChunkImport(pool, {
          fileName: fileName.trim(),
          uploadedByUserId: userId,
          sourceRowCount,
          snapshotDate,
          checksumSha256,
        }),
      }
    }),
  )

  router.post(
    '/imports/:importId/chunks',
    handle('chunk append', async (req) => {
      const importId = importIdOf(req)
      const { chunkIndex, rows, checksumSha256 = null } = req.body ?? {}

      if (!Number.isInteger(chunkIndex) || chunkIndex < 0) {
        throw new InventoryValueValidationError('Inventory value chunkIndex is invalid')
      }

      return appendInventoryValueChunk(pool, { importId, chunkIndex, rows, checksumSha256 })
    }),
  )

  router.post(
    '/imports/:importId/cancel',
    handle('import cancel', async (req) => {
      const importId = importIdOf(req)
      const { reason = 'Import cancelled by user' } = req.body ?? {}

      if (typeof reason !== 'string' || reason.trim() === '') {
        throw new InventoryValueValidationError('Inventory value cancel reason is invalid')
      }

      return cancelInventoryValueChunkImport(pool, { importId, reason: reason.trim() })
    }),
  )

  router.post(
    '/imports/:importId/finalize',
    handle('import finalize', async (req) => {
      const importId = importIdOf(req)
      const { ignoredRows = 0 } = req.body ?? {}

      if (!Number.isInteger(ignoredRows) || ignoredRows < 0) {
        throw new InventoryValueValidationError('Inventory value ignoredRows is invalid')
      }

      return finalizeInventoryValueChunkImport(pool, { importId, ignoredRows })
    }),
  )

  return router
}
