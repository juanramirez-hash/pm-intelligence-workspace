// MB-003, block c: risks and opportunities in ONE table: signal, type, figure,
// impact in $ and the link to the tab where the detail is seen (with its filter).
// The lists unfold; the totals are complete, with the note "y N más menores a
// $1,000". A signal without a number is not shown (the server does not send it).

import {
  Link,
} from 'react-router-dom'

import {
  MyDayBlock,
  MyDayTable,
  TD,
  TD_NUMBER,
  TH,
} from '../../my-day/components/MyDayBlock'

import {
  formatMoney,
} from '../../my-day/format/myDayFormat'

import type {
  InsightSignal,
} from '../api/insightsTypes'

import {
  SIGNAL_TYPE_LABELS,
  TAB_LABELS,
  rowAmount,
  rowName,
} from '../format/insightsFormat'

const TYPE_CLASSES = {
  risk: 'border-rose-200 bg-rose-50 text-rose-700',
  opportunity: 'border-emerald-200 bg-emerald-50 text-emerald-700',
} as const

import {
  declineNote,
  type DeclineEvaluation,
} from '../../../shared/calendar/calendarText'

export function SignalRows({ signal }: { signal: InsightSignal }) {
  if (signal.rows.length === 0) {
    return null
  }

  return (
    <details data-signal-rows={signal.code} className="mt-1 text-xs text-slate-600">
      <summary className="cursor-pointer font-medium text-blue-700">
        Ver {signal.rows.length} {signal.rows.length === 1 ? 'renglón' : 'renglones'}
      </summary>

      <ul className="mt-1 flex flex-col gap-0.5">
        {signal.rows.map((row, index) => (
          <li key={`${rowName(row)}-${index}`} className="flex justify-between gap-4">
            <span>{rowName(row)}</span>
            <span className="tabular-nums">{formatMoney(rowAmount(row))}</span>
          </li>
        ))}
      </ul>

      {signal.moreNote ? (
        <p data-signal-more={signal.code} className="mt-1 text-slate-500">
          {signal.moreNote}
        </p>
      ) : null}
    </details>
  )
}

export function SignalsTable({
  signals,
  linkTo,
  declineEvaluation,
}: {
  signals: InsightSignal[]
  // EX-001-HOTFIX2: while an open month has too few business days, the note of the drop.
  declineEvaluation?: DeclineEvaluation
  // Path of a tab with its filter (the brand and the period are known by the page).
  linkTo: (link: InsightSignal['link']) => string
}) {
  return (
    <MyDayBlock
      title="Riesgos y oportunidades"
      subtitle={signals.length > 0 ? `${signals.length} ${signals.length === 1 ? 'señal' : 'señales'}` : undefined}
      note="Solo señales con número. El impacto incluye todos los montos; las listas muestran desde $1,000."
      warnings={[declineNote(declineEvaluation)]}
      status={signals.length === 0 ? 'empty' : 'ready'}
      emptyMessage="No hay señales con impacto en pesos para este periodo."
    >
      <MyDayTable minWidth="min-w-[820px]">
        <thead>
          <tr>
            <th className={TH}>Señal</th>
            <th className={TH}>Tipo</th>
            <th className={TH}>Dato</th>
            <th className={`${TH} text-right`}>Impacto</th>
            <th className={TH}>Detalle</th>
          </tr>
        </thead>

        <tbody>
          {signals.map((signal) => (
            <tr key={signal.code} data-signal={signal.code}>
              <td className={`${TD} font-medium text-slate-900`}>{signal.title}</td>
              <td className={TD}>
                <span className={`inline-block rounded-full border px-2 py-0.5 text-xs font-medium ${TYPE_CLASSES[signal.type]}`}>
                  {SIGNAL_TYPE_LABELS[signal.type]}
                </span>
              </td>
              <td className={`${TD} max-w-[420px] whitespace-normal`}>
                {signal.data}
                <SignalRows signal={signal} />
                {signal.rows.length === 0 && signal.moreNote ? (
                  <span data-signal-more={signal.code} className="mt-1 block text-xs text-slate-500">{signal.moreNote}</span>
                ) : null}
              </td>
              <td className={`${TD_NUMBER} font-semibold text-slate-900`}>{formatMoney(signal.amount)}</td>
              <td className={TD}>
                <Link to={linkTo(signal.link)} data-signal-link={signal.code} className="text-blue-700 hover:underline">
                  Ver en {TAB_LABELS[signal.link.tab] ?? signal.link.tab}
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </MyDayTable>
    </MyDayBlock>
  )
}
