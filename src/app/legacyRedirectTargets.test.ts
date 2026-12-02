// NAV-001 / EX-001: legacy addresses. The retired Panorama ejecutivo goes to Mi día.

import { describe, expect, it } from 'vitest'

import {
  brandIndexTarget,
  retiredExecutiveTarget,
  salesTarget,
} from './legacyRedirectTargets'

describe('EX-001 retired Panorama ejecutivo', () => {
  it('/executive, /executive/attention/:domain and /attention/:domain go to Mi día, without the old parameters', () => {
    expect(retiredExecutiveTarget()).toBe('/')
  })
})

describe('MB-001 redirects', () => {
  it('/sales goes to the brand directory', () => {
    expect(salesTarget()).toBe('/brands')
    expect(salesTarget('?x=1', '#a')).toBe('/brands?x=1#a')
  })

  it('/brands/:brandId opens the Ventas tab and keeps the period (old links keep working)', () => {
    expect(brandIndexTarget('UNV (UNIVIEW)')).toBe('/brands/UNV%20(UNIVIEW)/ventas')
    expect(brandIndexTarget('GEOVISION', '?period=2026-09')).toBe('/brands/GEOVISION/ventas?period=2026-09')
    expect(brandIndexTarget(undefined)).toBe('/brands')
  })
})
