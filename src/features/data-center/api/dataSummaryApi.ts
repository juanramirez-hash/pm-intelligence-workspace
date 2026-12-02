// C-001A: GET /api/data/summary — the summary of the 11 datasets of the Data Center catalog, with
// no rows (the old way was downloading every dataset to count it).

import {
  authenticatedFetch,
} from '../../../shared/http/authenticatedFetch'

import type {
  HydratedDatasetId,
} from '../datasets/routeDatasets'

export interface ServerDatasetSummary {
  processedRows: number
  ignoredRows: number
  periodStart: string | null
  periodEnd: string | null
  lastImportedFile: string | null
  lastImportedAt: string | null
}

/** A dataset with no rows and no completed load is null ("Sin cargar"). */
export type ServerDataSummary =
  Record<HydratedDatasetId, ServerDatasetSummary | null>

export async function loadDataSummary(
  signal?: AbortSignal,
): Promise<ServerDataSummary> {
  const response = await authenticatedFetch(
    '/api/data/summary',
    {
      method: 'GET',
      signal,
    },
  )

  const payload = await response.json().catch(() => null)

  if (!response.ok || !payload?.datasets) {
    throw new Error(
      typeof payload?.error === 'string'
        ? payload.error
        : `Request failed with status ${response.status}`,
    )
  }

  return payload.datasets as ServerDataSummary
}
