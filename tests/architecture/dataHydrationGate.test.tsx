// MD-003 / C-001A: a route that uses /api/data/* datasets is wrapped in its own
// DataHydrationGate with ONLY its datasets (routeDatasets.ts, the one registry); a route with
// none is not wrapped; "Mi día" stays outside.

import { readFileSync } from 'node:fs'

import type { RouteObject } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

// The browser router needs a DOM; the route tree is what is checked here.
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  createBrowserRouter: (routes: RouteObject[]) => ({ routes }),
}))

import { DataHydrationGate } from '../../src/app/DataHydrationGate'
import { appRoutes } from '../../src/app/router'
import { datasetsForRoute } from '../../src/features/data-center/datasets/routeDatasets'

interface RouteInfo {
  path: string
  gated: boolean
  workspaceId: string | null
  datasets: readonly string[]
}

function collect(
  routes: RouteObject[],
  parent = '',
  gated = false,
  workspaceId: string | null = null,
  datasets: readonly string[] = [],
): RouteInfo[] {
  return routes.flatMap((route) => {
    const element = route.element as {
      type?: unknown
      props?: { workspaceId?: string, datasets?: readonly string[] }
    } | undefined
    const isGate = element?.type === DataHydrationGate
    const inGate = gated || isGate
    const routeDatasets = isGate ? element?.props?.datasets ?? [] : datasets
    const workspace = element?.props?.workspaceId ?? workspaceId
    const path = route.index
      ? parent || '/'
      : route.path
        ? `${parent === '/' ? '' : parent}/${route.path.replace(/^\//, '')}`.replace(/\/+/g, '/')
        : parent
    const own: RouteInfo[] = route.index || (route.path && route.path !== '/')
      ? [{ path, gated: inGate, workspaceId: workspace, datasets: routeDatasets }]
      : []

    return [...own, ...collect(route.children ?? [], path, inGate, workspace, routeDatasets)]
  })
}

const routes = collect(appRoutes)

// NAV-001: old addresses, redirected outside the gate.
// MB-001: /sales is replaced by the brand page.
// EX-001: the Panorama ejecutivo was retired; its addresses go to Mi día.
const REDIRECTS = ['/my-day', '/attention/:domain', '/executive', '/executive/attention/:domain', '/sales']

// MB-001: the brand directory and the Ventas, Clientes and Productos tabs read
// only /api/brands/*: outside the gate. Inteligencia stays inside.
const BRANDS_OUTSIDE_GATE = [
  '/brands',
  '/brands/:brandId',
  '/brands/:brandId/ventas',
  '/brands/:brandId/clientes',
  '/brands/:brandId/productos',
  '/brands/:brandId/pronostico',
  '/brands/:brandId/inteligencia',
]

// MB-002: Pronóstico reads only /api/forecast: outside the gate.
const FORECAST_OUTSIDE_GATE = ['/forecast']

// PRJ-001B: Proyectos reads only /api/projects: outside the gate.
const PROJECTS_OUTSIDE_GATE = ['/projects']

describe('MD-003 / NAV-001 routes and DataHydrationGate', () => {
  it('keeps "Mi día" at / outside the gate, guarded by the my-day workspace', () => {
    expect(routes.find((route) => route.path === '/')).toEqual({
      path: '/',
      gated: false,
      workspaceId: 'my-day',
      datasets: [],
    })
  })

  it('redirects the old addresses outside the gate', () => {
    for (const path of REDIRECTS) {
      expect(routes.find((route) => route.path === path)).toMatchObject({ path, gated: false })
    }
  })

  it('keeps the brand directory and its Ventas, Clientes and Productos tabs outside the gate (MB-001)', () => {
    const brands = routes.filter((route) => BRANDS_OUTSIDE_GATE.includes(route.path))

    expect([...new Set(brands.map((route) => route.path))]).toEqual(BRANDS_OUTSIDE_GATE)
    expect(brands.every((route) => !route.gated && route.workspaceId === 'brands')).toBe(true)
    // MB-003: Inteligencia is served by the server too: the whole brand page is outside the gate.
    expect(routes.find((route) => route.path === '/brands/:brandId/inteligencia')).toEqual({
      path: '/brands/:brandId/inteligencia',
      gated: false,
      workspaceId: 'brands',
      datasets: [],
    })
    expect(routes.filter((route) => route.path.startsWith('/brands') && route.gated)).toEqual([])
  })

  it('keeps Pronóstico (/forecast) and the brand tab Pronóstico outside the gate (MB-002)', () => {
    expect(routes.find((route) => route.path === '/forecast')).toEqual({
      path: '/forecast',
      gated: false,
      workspaceId: 'forecast',
      datasets: [],
    })
    expect(routes.find((route) => route.path === '/brands/:brandId/pronostico')).toMatchObject({ gated: false, workspaceId: 'brands' })
  })

  it('keeps Proyectos (/projects) outside the gate, with the access of Pronóstico-like workspaces (PRJ-001B)', () => {
    expect(routes.find((route) => route.path === '/projects')).toEqual({
      path: '/projects',
      gated: false,
      workspaceId: 'projects',
      datasets: [],
    })
  })

  it('lists every other route and wraps in a gate only the ones with datasets (C-001A)', () => {
    const others = routes.filter((route) =>
      route.path !== '/' && !REDIRECTS.includes(route.path) && !BRANDS_OUTSIDE_GATE.includes(route.path) &&
      !FORECAST_OUTSIDE_GATE.includes(route.path) && !PROJECTS_OUTSIDE_GATE.includes(route.path))

    expect(others.map((route) => route.path)).toEqual([
      '/customers',
      '/customers/:customerId',
      '/products',
      '/products/:productId',
      '/pricing',
      '/inventory',
      '/purchasing',
      '/actions',
      '/data-center',
      '/data-quality/products',
      '/settings',
    ])

    for (const route of others) {
      const registered = datasetsForRoute(route.path.replace(/^\//, ''))

      // The gate carries exactly the datasets of the registry; no datasets, no gate.
      expect(route.datasets, route.path).toEqual(registered)
      expect(route.gated, route.path).toBe(registered.length > 0)
    }

    // Actions, Configuración and Centro de datos download nothing.
    for (const path of ['/actions', '/settings', '/data-center']) {
      expect(routes.find((route) => route.path === path), path).toMatchObject({ gated: false, datasets: [] })
    }

    expect(routes.find((route) => route.path === '/executive')).toMatchObject({ gated: false })
    expect(routes.find((route) => route.path === '/executive/attention/:domain')).toMatchObject({ gated: false })
  })

  it('no longer loads the datasets before rendering', () => {
    const main = readFileSync(new URL('../../src/main.tsx', import.meta.url), 'utf8')
    const gate = readFileSync(new URL('../../src/app/DataHydrationGate.tsx', import.meta.url), 'utf8')

    expect(main).not.toContain('hydratePersistedData')
    expect(main).not.toContain('dataCenterStore')
    expect(gate).not.toContain('hydratePersistedData')
    expect(gate).toContain('ensureDatasets(datasets)')
    expect(gate).toContain('Cargando datos…')
  })
})
