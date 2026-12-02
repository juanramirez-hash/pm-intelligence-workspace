import type {
  BusinessRepository,
} from '../../../../core/business/repository'

import type {
  DatasetRegistryItem,
} from '../../../../core/datasets/datasetTypes'

import type {
  DataCenterState,
} from '../../../data-center/store/dataCenterStore'

import type {
  SalesDatasetSummary,
} from '../../../data-center/types/reportTypes'

export interface WorkspaceContextModel {
  sales:
    SalesDatasetSummary | null

  repository:
    BusinessRepository | null

  currentPeriodId:
    string | null

  datasets:
    DatasetRegistryItem[]

  health: {
    readyDatasets: number

    totalDatasets: number

    coveragePercentage: number

    systemReady: boolean

    importStatus:
      DataCenterState['importStatus']

    lastImportedAt:
      string | null
  }
}