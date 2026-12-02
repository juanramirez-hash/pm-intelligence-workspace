// C-001A: GET /api/data/summary — the catalog of the Data Center without downloading the datasets.
// Mounted behind requireAuth, authenticatedUser and requireDataImportAccess (team-wide scope and
// write access: the roles that can open the Data Center), like the imports.

import { Router } from 'express'
import { loadDataSummary } from '../services/dataSummaryService.js'

export function createDataSummaryRouter(pool) {
  const router = Router()

  router.get('/', async (_req, res) => {
    try {
      res.set('Cache-Control', 'no-store')

      return res.json({
        ok: true,
        datasets: await loadDataSummary(pool),
      })
    } catch (error) {
      console.error('Data summary failed:', error)

      return res.status(500).json({
        ok: false,
        error: 'Data summary failed',
      })
    }
  })

  return router
}
