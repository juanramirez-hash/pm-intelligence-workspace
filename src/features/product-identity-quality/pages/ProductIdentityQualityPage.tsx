// PR-001C: "Calidad de producto" (/data-quality/products), served by GET /api/data-quality/products. The route has no datasets: it never
// downloads /api/data/* (not sales, not products). Only administrators and managers reach it (the workspace guard of the router; the server
// answers 403 to anyone else). The page only owns the state (cause filter and page) and the call; the screen is QualityView.

import {
  useState,
} from 'react'

import {
  useMyDayBlock,
} from '../../my-day/hooks/useMyDayBlock'

import {
  loadQualityExport,
  loadQualityReport,
} from '../api/qualityApi'

import type {
  QualityReason,
  QualityResponse,
} from '../api/qualityTypes'

import {
  QualityView,
} from '../components/QualityView'

import {
  reportRequestOf,
} from '../format/qualityFormat'

export function ProductIdentityQualityPage() {
  const [reason, setReason] = useState<QualityReason | ''>('')
  const [offset, setOffset] = useState(0)
  const block = useMyDayBlock<QualityResponse>(
    `quality|${reason}|${offset}`,
    (signal) => loadQualityReport(reportRequestOf({ reason, offset }), signal),
  )

  return (
    <QualityView
      call={{ status: block.status, data: block.data, error: block.error, onRetry: block.reload }}
      reason={reason}
      offset={offset}
      onReasonChange={(next) => { setReason(next); setOffset(0) }}
      onOffsetChange={setOffset}
      loadExport={() => loadQualityExport({ reason })}
    />
  )
}
