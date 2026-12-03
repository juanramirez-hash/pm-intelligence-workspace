// MD-003: "Detalle ejecutivo de mis marcas", one row per brand, by revenue.

import {
  Link,
} from 'react-router-dom'

import {
  AttentionReasonChip,
} from './AttentionReasonChip'

import {
  variationNote,
} from '../../../shared/calendar/calendarText'

import type {
  DeclineEvaluation,
} from '../../../shared/calendar/calendarText'

import type {
  MyDayBrand,
} from '../api/myDayTypes'

import {
  EMPTY_VALUE,
  formatInteger,
  formatMoney,
  formatPercent,
  formatSignedPercent,
} from '../format/myDayFormat'

import {
  LIFECYCLE_CLASSES,
  LIFECYCLE_LABELS,
  PACE_TONE_CLASSES,
  TREND_CLASSES,
  TREND_LABELS,
  paceTone,
} from '../format/myDayLabels'

import {
  includedProjectsLine,
  trendText,
  variationHidden,
} from '../format/salesBreakdownText'

import {
  sortBrandsByRevenue,
} from '../format/myDaySummary'

import {
  CLOSE_LABEL,
  compositionText,
} from '../../forecast/format/forecastFormat'

import {
  brandPagePath,
} from '../navigation/brandPagePath'

import {
  MyDayTable,
  TD,
  TD_NUMBER,
  TH,
} from './MyDayBlock'

function AttainmentBar({ value }: { value: number | null }) {
  const width = value === null
    ? 0
    : Math.max(0, Math.min(value, 1)) * 100

  return (
    <div className="flex min-w-[120px] items-center gap-2">
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
        <div
          className="h-full rounded-full bg-blue-600"
          style={{ width: `${width}%` }}
        />
      </div>
      <span className="w-14 text-right tabular-nums">
        {formatPercent(value)}
      </span>
    </div>
  )
}

export function MyDayBrandTable({
  brands,
  declineEvaluation,
}: {
  brands: readonly MyDayBrand[]
  // MB-002-HOTFIX2: before business day 10 of an open month the variation and Crece/Cae are "—".
  declineEvaluation?: DeclineEvaluation
}) {
  const noVariation = variationHidden(declineEvaluation)

  return (
    <MyDayTable minWidth="min-w-[1180px]">
      <thead>
        <tr>
          <th className={TH}>Marca</th>
          <th className={TH}>Estado</th>
          <th className={`${TH} text-right`}>Venta</th>
          <th className={TH}>Avance vs cuota</th>
          <th className={`${TH} text-right`}>{CLOSE_LABEL}</th>
          <th className={`${TH} text-right`}>Variación</th>
          <th className={`${TH} text-right`}>GP</th>
          <th className={`${TH} text-right`}>Margen</th>
          <th className={`${TH} text-right`}>Clientes</th>
          <th className={`${TH} text-right`}>Productos</th>
          <th className={`${TH} text-right`}>Participación</th>
          <th className={TH}>Atención</th>
        </tr>
      </thead>

      <tbody>
        {sortBrandsByRevenue(brands).map((brand) => {
          const path = brandPagePath(brand.brandLabel)
          const tone = paceTone(brand.projectedAttainment)
          const projectsLine = includedProjectsLine(brand.salesBreakdown)

          return (
            <tr key={brand.brandKey} data-my-day-brand={brand.brandKey}>
              <td className={`${TD} font-medium text-slate-900`}>
                {path ? (
                  <Link to={path} className="text-blue-700 hover:underline">
                    {brand.brandLabel}
                  </Link>
                ) : brand.brandLabel}
              </td>

              <td className={TD}>
                <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${LIFECYCLE_CLASSES[brand.lifecycleStatus]}`}>
                  {LIFECYCLE_LABELS[brand.lifecycleStatus]}
                </span>
                <span className={`ml-2 text-xs font-medium ${TREND_CLASSES[brand.trendStatus]}`}>
                  {trendText(TREND_LABELS[brand.trendStatus], declineEvaluation)}
                </span>
              </td>

              <td className={TD_NUMBER}>
                <div className={brand.revenue < 0 ? 'text-rose-700' : 'text-slate-900'}>
                  {formatMoney(brand.revenue)}
                </div>
                {projectsLine ? (
                  <div data-sales-breakdown="projects" className="text-xs text-slate-500">
                    {projectsLine}
                  </div>
                ) : null}
                <div className="text-xs text-slate-500">
                  de {formatMoney(brand.target?.revenue)}
                </div>
              </td>

              <td className={TD}>
                <AttainmentBar value={brand.attainment} />
              </td>

              <td className={TD_NUMBER}>
                <span
                  data-pace-tone={tone}
                  className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold ${PACE_TONE_CLASSES[tone]}`}
                >
                  {formatPercent(brand.projectedAttainment)}
                </span>
                <div
                  data-forecast-close-cell="true"
                  title={compositionText(brand.forecast)}
                  className="mt-0.5 text-xs text-slate-500"
                >
                  {formatMoney(brand.projectedRevenue)}
                </div>
              </td>

              <td
                className={`${TD_NUMBER} ${TREND_CLASSES[brand.trendStatus]}`}
                title={noVariation ? variationNote(declineEvaluation) ?? undefined : undefined}
              >
                {noVariation ? EMPTY_VALUE : formatSignedPercent(brand.revenueVariationPercentage)}
              </td>

              <td className={TD_NUMBER}>{formatMoney(brand.grossProfit)}</td>
              <td className={TD_NUMBER}>{formatPercent(brand.grossMargin)}</td>
              <td className={TD_NUMBER}>{formatInteger(brand.customers)}</td>
              <td className={TD_NUMBER}>{formatInteger(brand.products)}</td>
              <td className={TD_NUMBER}>{formatPercent(brand.participation)}</td>

              <td className={TD}>
                <AttentionReasonChip brand={brand} />
              </td>
            </tr>
          )
        })}
      </tbody>
    </MyDayTable>
  )
}
