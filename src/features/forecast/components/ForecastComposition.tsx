// MB-002: what the month close is made of, as a collapsible detail (Mi día, the
// brand header) or as a table inside the Pronóstico panel.

import {
  formatMoney,
} from '../../my-day/format/myDayFormat'

import {
  CLOSE_LABEL,
  CLOSE_RULE_NOTE,
  NEEDED_DAILY_NOTE,
  compositionLines,
  type CloseCalendar,
  type CloseParts,
} from '../format/forecastFormat'

interface ForecastCompositionProps {
  parts: CloseParts | null | undefined
  calendar?: CloseCalendar | null
}

/** The lines of the composition and the close: used inside the detail and the panel. */
export function ForecastCompositionTable({
  parts,
  calendar,
}: {
  parts: CloseParts
  calendar?: CloseCalendar | null
}) {
  return (
    <table data-forecast-composition="true" className="w-full border-collapse text-left text-sm">
      <tbody>
        {compositionLines(parts, calendar).map((line) => (
          <tr key={line.key} data-forecast-composition-line={line.key}>
            <th scope="row" className="py-1.5 pr-3 align-top font-medium text-slate-700">
              {line.label}
              <span className="block text-xs font-normal text-slate-500">{line.detail}</span>
            </th>
            <td className="py-1.5 text-right align-top tabular-nums text-slate-900">
              {formatMoney(line.value)}
            </td>
          </tr>
        ))}

        <tr className="border-t border-slate-200">
          <th scope="row" className="py-1.5 pr-3 font-semibold text-slate-900">
            {CLOSE_LABEL}
          </th>
          <td className="py-1.5 text-right font-semibold tabular-nums text-slate-950">
            {formatMoney(parts.close)}
          </td>
        </tr>
      </tbody>
    </table>
  )
}

/** "Cómo se calcula" detail: the rule and the composition of the close. */
export function ForecastCompositionDetail({
  parts,
  calendar,
  className = '',
}: ForecastCompositionProps & { className?: string }) {
  return (
    <details data-forecast-detail="true" className={`rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm ${className}`}>
      <summary className="cursor-pointer text-sm font-medium text-slate-700">
        Cómo se calcula el cierre del mes
      </summary>

      <div className="mt-2 flex flex-col gap-2">
        <p className="text-xs text-slate-500">
          {CLOSE_RULE_NOTE}
        </p>

        <p data-forecast-needed-daily-note="true" className="text-xs text-slate-500">
          {NEEDED_DAILY_NOTE}
        </p>

        {parts && parts.close !== null ? (
          <ForecastCompositionTable parts={parts} calendar={calendar} />
        ) : (
          <p className="text-sm text-slate-500">
            Sin cierre: no hay días hábiles transcurridos para calcular el ritmo.
          </p>
        )}
      </div>
    </details>
  )
}
