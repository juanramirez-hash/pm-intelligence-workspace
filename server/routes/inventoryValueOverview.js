// IC-001A step 4: GET /api/inventory-value?view=mine|all&brand=
// Same brand rules as Mi día: the brands come from the user's assignments in PostgreSQL, view=all only with scope 'all',
// and the brand filter only inside those brands. Costs follow the cost scope of the user (null + costHidden).

import { Router } from 'express'

import { handleRouteError } from '../services/actionValidation.js'
import { loadInventoryValueOverview } from '../services/inventoryValueService.js'
import { resolveAvailabilityBrandKeys, resolveMyDayBrandSource, resolveMyDayView } from './myDay.js'

export function createInventoryValueOverviewRouter(pool) {
  const router = Router()

  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })

  router.get('/', async (req, res) => {
    try {
      const source = resolveMyDayBrandSource(req.authUser, req.query.view)
      const view = resolveMyDayView(req.query.view)

      if (source.mode === 'none') {
        return res.json({ ok: true, view, reason: 'no-brand-assignments', snapshot: null })
      }

      const brandKeys = resolveAvailabilityBrandKeys(source, req.query.brand)

      return res.json({ view, ...(await loadInventoryValueOverview(pool, { brandKeys, authUser: req.authUser })) })
    } catch (error) {
      return handleRouteError(res, error, 'No se pudo consultar el valor de inventario')
    }
  })

  return router
}
