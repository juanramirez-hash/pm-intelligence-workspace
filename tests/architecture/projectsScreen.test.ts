// PRJ-001B: the project analysis screen is served by the server. The route has no datasets, the screens read
// /api/projects only (never the /api/data/* project file, which is for the Data Center), and the three places of the
// month close link to it with the month, the view and the brand.

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  ROUTES_WITHOUT_DATASETS,
} from '../../src/features/data-center/datasets/routeDatasets'

const ROOT = process.cwd()

function files(dir: string): string[] {
  if (!existsSync(dir)) {
    return []
  }

  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)

    return entry.isDirectory() ? files(path) : /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : []
  })
}

const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), 'utf8').replace(/\r\n/g, '\n')
// The code without its comments (a comment may name what the file does not use).
const code = (path: string) => readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const rel = (path: string) => relative(ROOT, path).split(sep).join('/')

describe('PRJ-001B the route has no datasets', () => {
  it('/projects is outside the registry of datasets and outside DataHydrationGate', () => {
    const router = read('src', 'app', 'router.tsx')
    // The code of the block, without the comment that precedes the next route.
    const block = router.slice(router.indexOf('const projectsRoute'), router.indexOf('const forecastRoute')).replace(/^\s*\/\/.*$/gm, '')

    expect(ROUTES_WITHOUT_DATASETS).toContain('projects')
    expect(block).toContain('workspaceId="projects"')
    expect(block).toContain("path: 'projects'")
    expect(block).not.toContain('DataHydrationGate')
    expect(router).toContain('projectsRoute,')
  })

  it('the menu entry is Análisis > Proyectos, after Pronóstico, with the access of the "projects" workspace', () => {
    const navigation = read('src', 'layouts', 'navigation', 'navigationConfig.ts')

    expect(navigation).toContain("{ id: 'projects', label: 'Proyectos', path: '/projects', icon: FolderKanban, workspaceId: 'projects' }")
    expect(navigation.indexOf("id: 'forecast'")).toBeLessThan(navigation.indexOf("id: 'projects'"))
    expect(navigation.indexOf("id: 'projects'")).toBeLessThan(navigation.indexOf("id: 'inventory'"))
  })
})

describe('PRJ-001B the screens read /api/projects only', () => {
  const screens = files(join(ROOT, 'src', 'features', 'projects'))

  it('there are screens, an API client and an Excel writer', () => {
    expect(screens.map(rel)).toEqual(expect.arrayContaining([
      'src/features/projects/api/projectsApi.ts',
      'src/features/projects/pages/ProjectsPage.tsx',
      'src/features/projects/components/ProjectsView.tsx',
      'src/features/projects/export/exportProjects.ts',
    ]))
  })

  it('none of them uses the datasets, the store, the gate or the repository of the browser', () => {
    for (const path of screens) {
      const source = code(path)

      expect(source, rel(path)).not.toMatch(/useWorkspaceContext|useDataCenterStore|DataHydrationGate|BusinessRepository|ensureDatasets/)
      expect(source, rel(path)).not.toContain('/api/data')
    }
  })

  it('the only server paths are /api/projects, /api/projects/export and (PRJ-001C) /api/projects/year-over-year', () => {
    const api = code(join(ROOT, 'src', 'features', 'projects', 'api', 'projectsApi.ts'))
    const allowed = ['/api/projects', '/api/projects/export', '/api/projects/year-over-year']
    const paths = api.match(/\/api\/[a-z/-]+/g) ?? []

    expect(paths.every((path) => allowed.includes(path))).toBe(true)
    expect(paths).toContain('/api/projects/year-over-year')
  })

  it('PRJ-001C: the year over year only says what the server sent (no windows, calendar, costs or sums of its own)', () => {
    const panel = code(join(ROOT, 'src', 'features', 'projects', 'components', 'ProjectsYearComparison.tsx'))

    expect(panel).not.toMatch(/new Date|Date\.parse|weekdays|businessDays|grossProfit\s*[-/*]|revenue\s*[-/*]/)
    expect(panel).toContain('variationNote')
    expect(panel).toContain('missingCalendarNote')
  })

  it('the old browser code of projects (core/business) is not used by the screen', () => {
    for (const path of screens) {
      expect(code(path), rel(path)).not.toMatch(/core\/business|buildBusinessProjects|projectBillingReconciliation/)
    }
  })

  it('the row has no link to a project ficha yet (PRJ-002)', () => {
    for (const path of screens) {
      expect(code(path), rel(path)).not.toMatch(/to=\{[^}]*\/projects\/|href=\{[^}]*\/projects\/\$\{/)
    }
  })

  it('the Excel uses the same button and flow as the brand lists, with its own writer', () => {
    const view = code(join(ROOT, 'src', 'features', 'projects', 'components', 'ProjectsView.tsx'))

    expect(view).toContain('ListExportButton')
    expect(view).toContain('kind="proyectos"')
    expect(view).toContain('write={downloadProjects}')
    expect(view).toContain('load={loadExport}')
  })
})

describe('PRJ-001B the links from the month close', () => {
  it('Mi día passes the month and the view of its summary to the card of the close', () => {
    const page = read('src', 'features', 'my-day', 'pages', 'MyDayPage.tsx')
    const kpis = read('src', 'features', 'my-day', 'components', 'MyDayKpis.tsx')

    expect(page).toContain('projectsHref={projectsHref({ month: data.period, view })}')
    expect(kpis).toContain('<ProjectsLink href={projectsHref} />')
    expect(kpis.indexOf('<ForecastCompositionDetail')).toBeLessThan(kpis.indexOf('<ProjectsLink'))
  })

  it('Pronóstico passes its month and view to the block of the projects 05–06', () => {
    const page = read('src', 'features', 'forecast', 'pages', 'ForecastPage.tsx')
    const block = read('src', 'features', 'forecast', 'components', 'ForecastProjectsBlock.tsx')

    expect(page).toContain('projectsHref={projectsHref({ month: data.period, view })}')
    expect(block).toContain('toolbar={projectsHref ? <ProjectsLink href={projectsHref} /> : undefined}')
  })

  it('the brand page > Pronóstico passes its brand and month; a team-wide user opens "Todas" (the brand may not be its own)', () => {
    const tab = read('src', 'features', 'forecast', 'pages', 'BrandForecastTab.tsx')

    expect(tab).toContain('brand: block.data.brandKey')
    expect(tab).toContain('month: block.data.period')
    expect(tab).toContain("view: user.scope === 'all' ? 'all' : null")
  })

  it('/projects opens on the view of the link without widening the scope (the hook gives "mine" to a user without "Todas")', () => {
    const hook = read('src', 'shared', 'portfolioView', 'usePortfolioView.ts')
    const page = read('src', 'features', 'projects', 'pages', 'ProjectsPage.tsx')

    expect(hook).toContain('initialPortfolioView(canViewAll, undefined, fromUrl)')
    expect(page).toContain('usePortfolioView(canViewAll, viewOfSearch(params))')
  })
})
