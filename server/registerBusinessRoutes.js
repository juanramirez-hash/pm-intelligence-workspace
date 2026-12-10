import {
  isReadOnlyDataPost,
  requireDataImportAccess,
} from './middleware/requireWriteAccess.js'
import { requireAuth } from './middleware/requireAuth.js'
import { loadAuthenticatedUser } from './middleware/loadAuthenticatedUser.js'
import { createActionsRouter } from './routes/actions.js'
import { createMetricsRouter } from './routes/metrics.js'
import { createBrandPortfolioRouter } from './routes/brandPortfolio.js'
import { createBusinessCalendarRouter } from './routes/businessCalendar.js'
import { createForecastRouter } from './routes/forecast.js'
import { createBrandsRouter } from './routes/brands.js'
import { createCustomerIntelligenceRouter } from './routes/customerIntelligence.js'
import { createMyDayRouter } from './routes/myDay.js'
import { createInventoryValueOverviewRouter } from './routes/inventoryValueOverview.js'
import { createProjectAnalysisRouter } from './routes/projectAnalysis.js'
import { createProductIntelligenceRouter } from './routes/productIntelligence.js'
import { createProductQualityRouter } from './routes/productQuality.js'
import { createDataStatusRouter } from './routes/dataStatus.js'
import { createSearchRouter } from './routes/search.js'
import { createImportBodyParser } from './http/requestLimits.js'

export function registerBusinessRoutes(app, pool) {
  const authenticatedUser =
    loadAuthenticatedUser(pool)

  const importBodyParser =
    createImportBodyParser()

  // Register before existing /api/data routers so only team-wide writers can import.
  app.use(
    '/api/data',
    (req, res, next) => {
      if (
        ['GET', 'HEAD', 'OPTIONS'].includes(
          req.method,
        )
      ) {
        return next()
      }

      // Sales analytics routers apply auth and brand scope themselves.
      if (isReadOnlyDataPost(req)) {
        return next()
      }

      return requireAuth(
        req,
        res,
        () =>
          authenticatedUser(
            req,
            res,
            () =>
              requireDataImportAccess(
                req,
                res,
                // Large import bodies are read only after the import permission.
                () =>
                  importBodyParser(
                    req,
                    res,
                    next,
                  ),
              ),
          ),
      )
    },
  )

  app.use(
    '/api/actions',
    requireAuth,
    authenticatedUser,
    createActionsRouter(pool),
  )

  // CU-001: Clientes (directory and ficha), served by the server. Rate limited in index.js.
  app.use(
    '/api/customers',
    requireAuth,
    authenticatedUser,
    createCustomerIntelligenceRouter(pool),
  )

  // PRJ-001: the project analysis module (scope by brand). It is NOT /api/data/projects (the whole file, Data Center
  // only). Rate limited in index.js.
  app.use(
    '/api/projects',
    requireAuth,
    authenticatedUser,
    createProjectAnalysisRouter(pool),
  )

  // PR-001: Productos (directory and ficha), served by the server. It is NOT /api/data/products (the Product Master).
  // Rate limited in index.js.
  app.use(
    '/api/products',
    requireAuth,
    authenticatedUser,
    createProductIntelligenceRouter(pool),
  )

  // PR-001C: Calidad de producto (the gate, the coverage and the exceptions of the reconciliation of the sales with the Product Master).
  // The same access as the Data Center (team-wide scope and write access: admin and manager). Rate limited in index.js.
  app.use(
    '/api/data-quality/products',
    requireAuth,
    authenticatedUser,
    requireDataImportAccess,
    createProductQualityRouter(pool),
  )

  app.use(
    '/api/metrics',
    requireAuth,
    authenticatedUser,
    createMetricsRouter(pool),
  )

  // MD-001. Rate limited in index.js (createApiRateLimit, SEC-004).
  app.use(
    '/api/my-day',
    requireAuth,
    authenticatedUser,
    createMyDayRouter(pool),
  )

  // IC-001A step 4: value of the inventory (brand scope and cost scope of the user). Rate limited in index.js.
  app.use(
    '/api/inventory-value',
    requireAuth,
    authenticatedUser,
    createInventoryValueOverviewRouter(pool),
  )

  app.use(
    '/api/search',
    requireAuth,
    authenticatedUser,
    createSearchRouter(pool),
  )

  // MB-001. Rate limited in index.js (createApiRateLimit, SEC-004).
  app.use(
    '/api/brands',
    requireAuth,
    authenticatedUser,
    createBrandsRouter(pool),
  )

  // MB-001C: year over year of a portfolio of brands. Rate limited in index.js.
  app.use(
    '/api/brand-portfolio',
    requireAuth,
    authenticatedUser,
    createBrandPortfolioRouter(pool),
  )

  // MB-002: the month close (Pronóstico). Rate limited in index.js.
  app.use(
    '/api/forecast',
    requireAuth,
    authenticatedUser,
    createForecastRouter(pool),
  )

  // CAL-001: calendar of non-working days. Any signed-in user can read it
  // (dates and descriptions only). Rate limited in index.js.
  app.use(
    '/api/business-calendar',
    requireAuth,
    authenticatedUser,
    createBusinessCalendarRouter(pool),
  )

  // NAV-001: "Datos al corte" of the top bar. Session only, no brand scope
  // (dates only). Rate limited in index.js (createApiRateLimit, SEC-004).
  app.use(
    '/api/status',
    requireAuth,
    authenticatedUser,
    createDataStatusRouter(pool),
  )
}