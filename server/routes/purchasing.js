// C-001B: GET /api/purchasing/item-demand — the sales demand per item that the forecast of Compras
// needs, aggregated by the server (see purchasingDemandService.js). Mounted behind requireAuth and
// authenticatedUser, with the same access rule as GET /api/data/sales (scope all or assigned brands).

import { Router } from 'express'
import { applyDatasetCache } from '../middleware/datasetCache.js'
import { loadPurchasingDemand } from '../services/purchasingDemandService.js'

export function createPurchasingRouter(pool) {
  const router = Router()

  router.get('/item-demand', async (req, res) => {
    // Permissions come from the authenticated server-side user.
    const access = req.authUser

    if (!access) {
      return res.status(401).json({
        ok: false,
        error: 'Authentication required',
      })
    }

    if (access.scope !== 'all' && access.scope !== 'assigned') {
      return res.status(403).json({
        ok: false,
        error: 'Sales access scope is invalid',
      })
    }

    if (
      access.scope === 'assigned' &&
      (
        !Array.isArray(access.brandIds) ||
        !access.brandIds.every(
          (brandId) => typeof brandId === 'string' && brandId.trim().length > 0,
        )
      )
    ) {
      return res.status(403).json({
        ok: false,
        error: 'Sales brand assignments are invalid',
      })
    }

    const salesAccess = {
      scope: access.scope,
      brandIds: access.scope === 'assigned' ? access.brandIds : [],
    }

    // The demand changes when the sales do (a completed import or a manual data version): the
    // same state that tags GET /api/data/sales, per scope. No cost scope: the rows carry no cost.
    const notModified = await applyDatasetCache(pool, req, res, {
      datasetType: 'sales',
      access: salesAccess,
    })

    if (notModified) {
      return
    }

    try {
      return res.json({
        ok: true,
        data: await loadPurchasingDemand(pool, salesAccess),
      })
    } catch (error) {
      console.error('Purchasing demand load failed:', error)

      return res.status(500).json({
        ok: false,
        error: 'Purchasing demand load failed',
      })
    }
  })

  return router
}
