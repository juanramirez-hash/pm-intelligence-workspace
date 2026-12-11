// IC-001B paso A: Configuración > Objetivos de AGING (administrators only; the caller mounts it
// behind requireAdmin).
//
//   GET    ?quarter=YYYY-Qn            targets of the quarter (current by default) + brands + quarters
//   PUT    /:quarter/:brandKey         { targetMxn } adds or changes the target
//   DELETE /:quarter/:brandKey         removes it

import { Router } from 'express'

import { handleRouteError } from '../services/actionValidation.js'

import {
  loadAgingTargets,
  quarterOf,
  removeAgingTarget,
  saveAgingTarget,
  validateBrandKey,
  validateQuarter,
  validateTargetAmount,
} from '../services/agingTargetsService.js'

export function createSettingsAgingTargetsRouter(pool, now = () => new Date()) {
  const router = Router()

  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })

  router.get('/', async (req, res) => {
    try {
      const quarter = req.query.quarter === undefined ? quarterOf(now()) : validateQuarter(req.query.quarter)

      return res.json({ ok: true, ...(await loadAgingTargets(pool, quarter, now())) })
    } catch (error) {
      return handleRouteError(res, error, 'No se pudieron consultar los objetivos de AGING')
    }
  })

  router.put('/:quarter/:brandKey', async (req, res) => {
    try {
      const quarter = validateQuarter(req.params.quarter)
      const brandKey = validateBrandKey(req.params.brandKey)
      const targetMxn = validateTargetAmount(req.body?.targetMxn)
      const saved = await saveAgingTarget(pool, { quarter, brandKey, targetMxn, userId: req.authUser?.id })

      return res.status(saved.created ? 201 : 200).json({ ok: true, ...saved })
    } catch (error) {
      return handleRouteError(res, error, 'No se pudo guardar el objetivo de AGING')
    }
  })

  router.delete('/:quarter/:brandKey', async (req, res) => {
    try {
      const quarter = validateQuarter(req.params.quarter)
      const brandKey = validateBrandKey(req.params.brandKey)

      return res.json({ ok: true, ...(await removeAgingTarget(pool, { quarter, brandKey })) })
    } catch (error) {
      return handleRouteError(res, error, 'No se pudo quitar el objetivo de AGING')
    }
  })

  return router
}
