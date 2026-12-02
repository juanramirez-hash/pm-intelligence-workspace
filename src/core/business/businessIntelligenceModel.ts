import type {
  BusinessDataModel,
} from './models'

import type {
  BusinessRepository,
} from './repository'

export interface BusinessIntelligenceModel {
  generatedAt: string

  data: BusinessDataModel

  repository: BusinessRepository
}