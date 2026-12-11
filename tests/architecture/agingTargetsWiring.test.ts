// IC-001B: Configuración > Objetivos de AGING is a section of the page.

import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

describe('IC-001B aging targets wiring', () => {
  it('is a section of Configuración', () => {
    const page = readFileSync('src/features/settings/SettingsPage.tsx', 'utf8')

    expect(page).toContain("id: 'aging-targets'")
    expect(page).toContain("activeSection === 'aging-targets'")
    expect(page).toContain('<AgingTargetsSettings />')
  })
})
