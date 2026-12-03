// PRJ-001B: the only server calls of the project analysis. It reads GET /api/projects, GET /api/projects/export and, since
// PRJ-001C, GET /api/projects/year-over-year;
// it never reads the /api/data/* datasets (the whole project file is for the Data Center only). authenticatedFetch
// sends the session cookie and, on 401, sends the user back to the login screen.

import {
  authenticatedFetch,
} from '../../../shared/http/authenticatedFetch'

import type {
  ProjectsExportResponse,
  ProjectsRequest,
  ProjectsResponse,
  ProjectsYearResponse,
} from './projectsTypes'

export class ProjectsApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ProjectsApiError'
    this.status = status
  }
}

/** The message the screen shows for a failed call: 403 and 400 are explained, never a bare status. */
export function projectsErrorMessage(status: number, serverMessage: string | null): string {
  if (status === 403) {
    return serverMessage ?? 'No tienes acceso a esta vista o a esta marca.'
  }

  if (status === 400) {
    return serverMessage ?? 'Alguno de los filtros no es válido.'
  }

  return serverMessage ?? `La consulta respondió ${status}`
}

async function requestJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await authenticatedFetch(path, {
    headers: { Accept: 'application/json' },
    signal,
  })
  const payload: unknown = await response.json().catch(() => null)

  if (!response.ok) {
    const serverMessage =
      payload &&
      typeof payload === 'object' &&
      'error' in payload &&
      typeof payload.error === 'string'
        ? payload.error
        : null

    throw new ProjectsApiError(response.status, projectsErrorMessage(response.status, serverMessage))
  }

  return payload as T
}

type QueryValue = string | number | null | undefined

/** Path plus query string; empty values are left out. */
export function projectsPath(path: string, params: Record<string, QueryValue>): string {
  const query = new URLSearchParams()

  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== '') {
      query.set(key, String(value))
    }
  }

  const text = query.toString()

  return text ? `${path}?${text}` : path
}

/** The query of both endpoints: the same filters, so the Excel is the list on the screen. */
function filterParams(request: ProjectsRequest): Record<string, QueryValue> {
  return {
    // The server default is view=mine; only view=all is sent.
    view: request.view === 'all' ? 'all' : undefined,
    month: request.month,
    brand: request.brand,
    pm: request.pm,
    bd: request.bd,
    executive: request.executive,
    branch: request.branch,
    stage: request.stage,
    q: request.q.trim(),
    sort: request.sort === 'weighted' ? undefined : request.sort,
    dir: request.dir === 'asc' ? 'asc' : undefined,
  }
}

export const listPath = (request: ProjectsRequest): string =>
  projectsPath('/api/projects', {
    ...filterParams(request),
    limit: request.limit,
    offset: request.offset || undefined,
  })

export const exportPath = (request: ProjectsRequest): string =>
  projectsPath('/api/projects/export', filterParams(request))

export function loadProjects(request: ProjectsRequest, signal?: AbortSignal): Promise<ProjectsResponse> {
  return requestJson(listPath(request), signal)
}

/** EVERY row of the filters (up to the maximum of the server), for "Descargar Excel". */
export function loadProjectsExport(request: ProjectsRequest, signal?: AbortSignal): Promise<ProjectsExportResponse> {
  return requestJson(exportPath(request), signal)
}

/**
 * PRJ-001C: the query of the year over year: the same scope and filters as the table, without what does not apply to
 * invoices (the stage, the search, the order and the page).
 */
export const yearPath = (request: ProjectsRequest): string =>
  projectsPath('/api/projects/year-over-year', {
    view: request.view === 'all' ? 'all' : undefined,
    month: request.month,
    brand: request.brand,
    pm: request.pm,
    bd: request.bd,
    executive: request.executive,
    branch: request.branch,
  })

export function loadProjectsYearOverYear(request: ProjectsRequest, signal?: AbortSignal): Promise<ProjectsYearResponse> {
  return requestJson(yearPath(request), signal)
}
