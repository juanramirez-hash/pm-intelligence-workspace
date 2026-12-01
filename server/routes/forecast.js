// MB-002: the month close of the Pronóstico page.
//
// GET /api/forecast?view=mine|all&period=YYYY-MM
//   a) the close of the portfolio (composition, scenarios, attainment, gap and
//      daily sales needed), b) the brands with sales or quota, c) the projects
//      that enter the close (05-06) and the opportunity outside it (03-04),
//      d) the quality line.
//
// The brand version is GET /api/brands/:brand/forecast (routes/brands.js).
//
// Scope: the same rules as Mi día. view=mine: the effective brands of the user
// (assistants included); view=all: every brand, only for scope 'all' (403
// otherwise). Gross profit is null plus costHidden without cost access to every
// brand included. The inventory is not part of the forecast: the only inventory
// figure is "agotados con demanda" by brand (Mi día definition).

import { Router } from 'express'

import {
  requireBrandScope,
  resolveCostScope,
} from '../middleware/requireBrandScope.js'

import {
  handleRouteError,
} from '../services/actionValidation.js'

import {
  loadBusinessCalendar,
} from '../services/businessCalendar.js'

import {
  periodOptions,
  resolveBrandPeriod,
} from '../services/brandRules.js'

import {
  computeForecast,
} from '../services/forecastService.js'

import {
  shiftMonth,
} from '../services/metricPeriods.js'

import {
  loadActiveBrandKeys,
  loadDataCutoff,
} from '../services/myDayService.js'

import {
  resolveMyDayBrandSource,
  resolveMyDayView,
} from './myDay.js'

/** The forecast without the in-memory map (JSON). */
export function forecastBody({ byBrand: _byBrand, ...forecast }) {
  return {
    ...forecast,
    costHidden: forecast.portfolio.costHidden,
  }
}

export function createForecastRouter(pool) {
  const router = Router()

  router.use(requireBrandScope)
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })

  router.get('/', async (req, res) => {
    try {
      const view = resolveMyDayView(req.query.view)
      const source = resolveMyDayBrandSource(req.authUser, view)
      const [dataCutoff, calendar] = await Promise.all([
        loadDataCutoff(pool),
        loadBusinessCalendar(pool),
      ])
      const period = resolveBrandPeriod(req.query.period, dataCutoff)
      const base = {
        ok: true,
        view,
        brandSource: source.mode,
        period,
        periods: periodOptions(dataCutoff),
        dataCutoff,
      }

      if (source.mode === 'none') {
        return res.json({ ...base, reason: 'no-brand-assignments', portfolio: null, brands: [] })
      }

      if (!period) {
        return res.json({ ...base, reason: 'no-sales-data', portfolio: null, brands: [] })
      }

      const allBrands = source.mode === 'all-brands'
      const brandKeys = allBrands
        ? await loadActiveBrandKeys(pool, period, shiftMonth(period, -1))
        : source.brandKeys
      const forecast = await computeForecast({
        pool,
        period,
        dataCutoff,
        calendar,
        brandKeys,
        includeUnattributed: allBrands,
        allBrands,
        costScope: resolveCostScope(req.authUser),
      })

      return res.json({ ...base, ...forecastBody(forecast) })
    } catch (error) {
      return handleRouteError(res, error, 'No se pudo consultar el pronóstico')
    }
  })

  return router
}
