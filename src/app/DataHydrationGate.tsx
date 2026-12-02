// MD-003 / C-001A: loads the /api/data/* datasets a route needs, and only those.
//
// Each route that uses datasets is wrapped in its own gate with its list (routeDatasets.ts, the
// ONE registry). On entering, only the datasets that are not loaded yet are requested; what is
// already loaded is reused when navigating (the store never asks for it again in the session) and
// the browser revalidates each GET with its ETag. "Cargando datos…" shows only here: a route with
// no datasets has no gate, so it never shows it.

import {
  useEffect,
} from 'react'

import {
  Outlet,
} from 'react-router-dom'

import {
  useDataCenterStore,
} from '../features/data-center/store/dataCenterStore'

import {
  datasetsSettled,
} from '../features/data-center/store/datasetLoaders'

import type {
  HydratedDatasetId,
} from '../features/data-center/datasets/routeDatasets'

export function DataHydrationGate({
  datasets,
}: {
  datasets: readonly HydratedDatasetId[]
}) {
  const settled = useDataCenterStore(
    (store) => datasetsSettled(store.datasetStatus, datasets),
  )
  useEffect(() => {
    void useDataCenterStore.getState().ensureDatasets(datasets)
  }, [datasets])

  if (!settled) {
    return (
      <div
        data-data-hydration="loading"
        className="flex min-h-[50vh] items-center justify-center"
      >
        <p className="text-sm text-slate-400">
          Cargando datos…
        </p>
      </div>
    )
  }

  return <Outlet />
}
