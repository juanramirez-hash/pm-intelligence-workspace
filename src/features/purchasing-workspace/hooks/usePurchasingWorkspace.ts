import {
  useMemo,
} from 'react'

import {
  useDataCenterStore,
} from '../../data-center/store/dataCenterStore'

import {
  useWorkspaceContext,
} from '../../workspaces/shared/hooks/useWorkspaceContext'

import {
  buildPurchasingWorkspaceModel,
} from '../engine/purchasingWorkspaceModel'

import type {
  PurchasingWorkspaceModel,
} from '../engine/purchasingWorkspaceModel'

export function usePurchasingWorkspace():
PurchasingWorkspaceModel {
  const workspace =
    useWorkspaceContext(
      'purchasing',
    )

  // C-001B: the periods of the demand window (the subtitle of the forecast says which ones).
  const demandWindowPeriodIds =
    useDataCenterStore(
      (store) =>
        store.purchasingDemand?.windowPeriodIds,
    )

  return useMemo(() => {
    const repository =
      workspace.repository

    if (!repository) {
      return {
        available: false,
        analytics: null,
        purchasingInventory: null,
        purchasingForecast: null,
        demandWindowPeriodIds: [],
        orders: [],
        lines: [],
        requests: [],
        suppliers: [],
        buyers: [],
        brands: [],
        items: [],
        statuses: [],
      }
    }

    const orders =
      repository.purchaseOrders.getAll()

    const lines =
      repository.purchaseOrders.getAllLines()

    const requests =
      repository.purchaseRequests.getAll()

    const model =
      buildPurchasingWorkspaceModel(
        orders,
        lines,
        requests,
      )

    return {
      ...model,

      purchasingInventory:
        repository.purchasingInventory
          .getReport(),

      purchasingForecast:
        repository.purchasingForecast
          .getReport(),

      demandWindowPeriodIds:
        demandWindowPeriodIds ?? [],
    }
  }, [demandWindowPeriodIds, workspace.repository])
}