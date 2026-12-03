// NAV-001: the menu of each role, the reserved and temporary entries and the
// screen titles.

import { describe, expect, it } from 'vitest'

import type {
  AuthenticatedUser,
  AuthenticatedUserRole,
  AuthenticatedUserScope,
} from '../../features/auth/authTypes'

import {
  canAccessWorkspace,
} from '../../features/auth/workspaceAccess'

import {
  NAVIGATION,
  accessibleScreens,
  buildNavigation,
  screenTitle,
} from './navigationConfig'

const SCOPES: Record<AuthenticatedUserRole, AuthenticatedUserScope> = {
  admin: 'all',
  manager: 'all',
  pm: 'assigned',
  engineering: 'assigned',
  assistant: 'assigned',
}

function user(role: AuthenticatedUserRole): AuthenticatedUser {
  return {
    id: 1,
    email: `${role}@example.com`,
    name: role,
    role,
    roleName: role,
    scope: SCOPES[role],
    writeAccess: true,
    costAccess: true,
    brandIds: [],
  }
}

function menu(role: AuthenticatedUserRole) {
  return Object.fromEntries(
    buildNavigation(user(role)).map((section) => [
      section.label,
      section.items.map((item) => item.label),
    ]),
  )
}

describe('NAV-001 menu by role', () => {
  it('shows admin every section, with Proyectos in Análisis (PRJ-001B)', () => {
    expect(menu('admin')).toEqual({
      Inicio: ['Mi día'],
      'Mi trabajo': ['Marcas', 'Clientes', 'Productos', 'Acciones'],
      'Análisis': ['Pronóstico', 'Proyectos', 'Inventario'],
      Gerencia: ['Pricing Lab', 'Compras'],
      'Administración': ['Centro de datos', 'Calidad de producto', 'Configuración'],
    })
  })

  it('shows manager everything but Configuración', () => {
    expect(menu('manager')).toEqual({
      Inicio: ['Mi día'],
      'Mi trabajo': ['Marcas', 'Clientes', 'Productos', 'Acciones'],
      'Análisis': ['Pronóstico', 'Proyectos', 'Inventario'],
      Gerencia: ['Pricing Lab', 'Compras'],
      'Administración': ['Centro de datos', 'Calidad de producto'],
    })
  })

  it('hides Gerencia from a PM without removing the access', () => {
    expect(menu('pm')).toEqual({
      Inicio: ['Mi día'],
      'Mi trabajo': ['Marcas', 'Clientes', 'Productos', 'Acciones'],
      'Análisis': ['Pronóstico', 'Proyectos', 'Inventario'],
    })

    // Permissions unchanged in NAV-001: still reachable by URL.
    for (const workspace of ['executive', 'pricing', 'purchasing'] as const) {
      expect(canAccessWorkspace(user('pm'), workspace)).toBe(true)
    }
  })

  it('shows engineering only what it can open', () => {
    expect(menu('engineering')).toEqual({
      Inicio: ['Mi día'],
      'Mi trabajo': ['Marcas', 'Clientes', 'Productos', 'Acciones'],
      'Análisis': ['Inventario'],
    })
  })

  it('shows an assistant the PM menu, without Gerencia nor Administración (NAV-002)', () => {
    expect(menu('assistant')).toEqual(menu('pm'))
    expect(menu('assistant')).toEqual({
      Inicio: ['Mi día'],
      'Mi trabajo': ['Marcas', 'Clientes', 'Productos', 'Acciones'],
      'Análisis': ['Pronóstico', 'Proyectos', 'Inventario'],
    })

    // Unlike a PM, no URL access to Gerencia or Administración either.
    for (const workspace of ['executive', 'pricing', 'purchasing', 'data-center', 'product-quality', 'settings'] as const) {
      expect(canAccessWorkspace(user('assistant'), workspace)).toBe(false)
    }

    expect(accessibleScreens(user('assistant')).map((item) => item.id)).toEqual([
      'my-day', 'brands', 'customers', 'products', 'actions', 'forecast', 'projects', 'inventory',
    ])
  })

  it('has a menu for exactly the five current roles (NAV-002B)', () => {
    const roles = Object.keys(SCOPES).sort()

    expect(roles).toEqual(['admin', 'assistant', 'engineering', 'manager', 'pm'])

    for (const role of roles as AuthenticatedUserRole[]) {
      expect(buildNavigation(user(role)).length).toBeGreaterThan(0)
    }
  })

  it('marks the analysis entries as temporary; Proyectos is a real entry after Pronóstico, not reserved (PRJ-001B)', () => {
    const items = NAVIGATION.flatMap((section) => section.items)
    const analysis = NAVIGATION.find((section) => section.id === 'analysis')!.items.map((item) => item.id)

    expect(items.filter((item) => item.temporary).map((item) => item.id)).toEqual([
      'forecast', 'inventory',
    ])
    expect(analysis).toEqual(['forecast', 'projects', 'inventory'])
    expect(items.find((item) => item.id === 'projects')).toMatchObject({ path: '/projects', workspaceId: 'projects', label: 'Proyectos' })
    expect(items.find((item) => item.id === 'projects')?.reserved).toBeUndefined()
    // It is only in Análisis (it left Gerencia).
    expect(items.filter((item) => item.id === 'projects')).toHaveLength(1)
    expect(accessibleScreens(user('admin')).some((item) => item.id === 'projects')).toBe(true)
  })

  it('PRJ-001B: Proyectos has the same access as Pronóstico, for every role', () => {
    for (const role of ['admin', 'manager', 'pm', 'assistant', 'engineering'] as const) {
      expect(canAccessWorkspace(user(role), 'projects'), role).toBe(canAccessWorkspace(user(role), 'forecast'))
    }

    expect(canAccessWorkspace(user('engineering'), 'projects')).toBe(false)
    expect(menu('engineering')).not.toEqual(expect.objectContaining({ 'Análisis': expect.arrayContaining(['Proyectos']) }))
  })

  it('lists for a PM every screen it can open, Gerencia included', () => {
    expect(accessibleScreens(user('pm')).map((item) => item.id)).toEqual([
      'my-day', 'brands', 'customers', 'products', 'actions', 'forecast', 'projects',
      'inventory', 'pricing', 'purchasing',
    ])
  })
})

describe('NAV-001 screen titles', () => {
  it('titles every screen in Spanish', () => {
    expect([
      '/', '/brands', '/brands/UNV',
      '/customers', '/customers/C-1', '/products', '/products/P-1', '/actions',
      '/forecast', '/projects', '/inventory', '/pricing', '/purchasing', '/data-center',
      '/data-quality/products', '/settings', '/desconocida',
    ].map(screenTitle)).toEqual([
      'Mi día', 'Marcas', 'Ficha de marca',
      'Clientes', 'Ficha de cliente', 'Productos', 'Ficha de producto', 'Acciones',
      'Pronóstico', 'Proyectos', 'Inventario', 'Pricing Lab', 'Compras', 'Centro de datos',
      'Calidad de producto', 'Configuración', 'PM Intelligence',
    ])
  })
})
