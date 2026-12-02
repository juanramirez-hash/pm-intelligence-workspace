import { describe, expect, it } from 'vitest'

import { formatDemandWindow } from './demandWindowLabel'

describe('C-001B formatDemandWindow', () => {
  it('the window measured in production: last December and June to December', () => {
    expect(formatDemandWindow(['2025-12', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']))
      .toBe('dic 2025 y jun–dic 2026')
  })

  it('a consecutive window is one range; across years it names both years', () => {
    expect(formatDemandWindow(['2026-01', '2026-02', '2026-03'])).toBe('ene–mar 2026')
    expect(formatDemandWindow(['2025-11', '2025-12', '2026-01', '2026-02'])).toBe('nov 2025–feb 2026')
  })

  it('one month, unordered and repeated', () => {
    expect(formatDemandWindow(['2026-03'])).toBe('mar 2026')
    expect(formatDemandWindow(['2026-02', '2026-01', '2026-02'])).toBe('ene–feb 2026')
  })

  it('three separate pieces', () => {
    expect(formatDemandWindow(['2025-03', '2025-09', '2025-10', '2026-02'])).toBe('mar 2025, sep–oct 2025 y feb 2026')
  })

  it('without periods there is no text', () => {
    expect(formatDemandWindow([])).toBeNull()
    expect(formatDemandWindow(['x', '2026-13'])).toBeNull()
  })
})
