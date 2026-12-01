// MB-002: Pronóstico (/forecast and the brand tab) reads only /api/forecast and
// /api/brands/:brand/forecast. It never touches the /api/data/* datasets, the
// data store or the old client engines; the old workspace has no route any more
// (its code stays until MB-002B).

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

const ROOT = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')

function sources(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name)

    if (statSync(path).isDirectory()) {
      return sources(path)
    }

    return /\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) ? [path] : []
  })
}

// The code without the comment lines (the headers explain what is NOT used).
const read = (path: string) =>
  readFileSync(path, 'utf8')
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith('//') && !line.trimStart().startsWith('*') && !line.trimStart().startsWith('/*'))
    .join('\n')
const files = sources(join(ROOT, 'src/features/forecast'))

describe('MB-002 Pronóstico wiring', () => {
  it('the feature has its screens, api, format and export', () => {
    expect(files.length).toBeGreaterThan(8)
  })

  it('never calls /api/data/* and reads only the two forecast endpoints', () => {
    for (const file of files) {
      const source = read(file)

      expect(source, file).not.toContain('/api/data')
    }

    const api = read(join(ROOT, 'src/features/forecast/api/forecastApi.ts'))
    const paths = [...api.matchAll(/['`](\/api\/[^'`?$]*)/g)].map((match) => match[1])

    expect([...new Set(paths)].sort()).toEqual(['/api/brands/', '/api/forecast'])
  })

  it('does not use the data store, the datasets or the old client engines', () => {
    const forbidden = [
      'dataCenterStore',
      'hydratePersistedData',
      'forecast-workspace',
      'forecastBaselineEngine',
      'projectAwareForecastEngine',
      'forecastInventoryIntelligence',
      'buildForecastWorkspace',
      'projectBillingReconciliation',
    ]

    for (const file of files) {
      const source = read(file)

      for (const word of forbidden) {
        expect(source, `${file} ${word}`).not.toContain(word)
      }
    }
  })

  it('no screen text uses the old English words or the delivery label', () => {
    for (const file of files) {
      const strings = [...read(file).matchAll(/'([^'\n]{4,})'|>([^<>{}\n]{4,})</g)]
        .map((match) => match[1] ?? match[2] ?? '')
        .filter((value) => /\s/.test(value) && !/^[./@\w-]+$/.test(value) && !value.includes('import'))

      for (const value of strings) {
        expect(value, `${file}: ${value}`).not.toMatch(/Project-Aware|Upside|Baseline|Pipeline|Superseded|MB-002/)
      }
    }
  })

  it('the router sends /forecast to the new page and no longer loads the old workspace', () => {
    const router = read(join(ROOT, 'src/app/router.tsx'))

    expect(router).toContain("'../features/forecast/pages/ForecastPage'")
    expect(router).not.toContain('features/forecast-workspace/')
    expect(router).not.toContain('loadForecastWorkspace')
    expect(router).toContain('loadBrandForecastTab')
  })

  it('Mi día, the brand page and the directory no longer say "Cierre por ritmo" nor link to /forecast?brand=', () => {
    const screens = [
      ...sources(join(ROOT, 'src/features/my-day')),
      ...sources(join(ROOT, 'src/features/brands')),
      join(ROOT, 'src/shared/calendar/calendarText.ts'),
    ]

    for (const file of screens) {
      const source = read(file)

      expect(source, file).not.toMatch(/Cierre por ritmo/i)
      expect(source, file).not.toContain('/forecast?brand=')
    }
  })

  it('the old Pronóstico and its project-aware engine are gone (MB-002B); Compras keeps the inventory intelligence', () => {
    for (const gone of [
      'src/features/forecast-workspace',
      'src/core/business/forecast/projectAwareForecastEngine.ts',
      'src/core/business/forecast/projectAwareForecastContracts.ts',
      'src/core/business/forecast/buildTransactionalForecastSeries.ts',
    ]) {
      expect(existsSync(join(ROOT, gone)), gone).toBe(false)
    }

    // Live: Compras builds its forecast from these (baseline of the product series).
    for (const kept of [
      'src/core/business/forecast/forecastInventoryIntelligence.ts',
      'src/core/business/forecast/forecastBaselineEngine.ts',
      'src/core/business/forecast/forecastCalendar.ts',
      'src/core/business/repository/forecastDataQueries.ts',
    ]) {
      expect(existsSync(join(ROOT, kept)), kept).toBe(true)
    }
  })
})
