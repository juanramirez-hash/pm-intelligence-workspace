// MB-003, block b: the summary in three lines, each with its figure. A line
// without data is not written (no generic phrase).

import {
  MyDayBlock,
} from '../../my-day/components/MyDayBlock'

import {
  EMPTY_VALUE,
} from '../../my-day/format/myDayFormat'

import type {
  IntelligenceSummary,
} from '../api/insightsTypes'

const LINES: Array<{ key: keyof IntelligenceSummary, label: string }> = [
  { key: 'happens', label: 'Qué pasa' },
  { key: 'matters', label: 'Por qué importa' },
  { key: 'today', label: 'Qué hacer hoy' },
]

export function SummaryBlock({ summary }: { summary: IntelligenceSummary | null | undefined }) {
  return (
    <MyDayBlock title="Resumen" status="ready">
      <dl data-brand-summary="true" className="flex flex-col gap-3">
        {LINES.map((line) => (
          <div key={line.key} data-summary-line={line.key} className="grid grid-cols-1 gap-1 sm:grid-cols-[160px_1fr]">
            <dt className="text-sm font-semibold text-slate-700">{line.label}</dt>
            <dd className="text-sm text-slate-800">{summary?.[line.key]?.text ?? EMPTY_VALUE}</dd>
          </div>
        ))}
      </dl>
    </MyDayBlock>
  )
}
