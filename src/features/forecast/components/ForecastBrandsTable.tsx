// MB-002, block b: the brands with sales or quota in the month, the largest gap
// first. The brand opens the Pronóstico tab of its page.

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
  formatInteger,
  formatMoney,
  formatPercent,
} from '../../my-day/format/myDayFormat'

import {
  PACE_TONE_CLASSES,
  paceTone,
} from '../../my-day/format/myDayLabels'

import {
  brandTabPath,
} from '../../brands/format/brandsFormat'

import type {
  ForecastBrand,
} from '../api/forecastTypes'

import {
  CLOSE_LABEL,
  CONFIDENCE_CLASSES,
  NEEDED_DAILY_LABEL,
  compositionText,
  confidenceLabel,
  neededDailyText,
} from '../format/forecastFormat'

interface ForecastBrandsTableProps {
  brands: ForecastBrand[]
  period: string | null
  subtitle?: string
  emptyMessage?: string
  outOfStockReason?: string | null
}

export function ForecastBrandsTable({
  brands,
  period,
  subtitle,
  emptyMessage = 'Sin marcas con venta o cuota en el periodo.',
  outOfStockReason,
}: ForecastBrandsTableProps) {
  const anyCostHidden = brands.some((brand) => brand.costHidden)

  return (
    <MyDayBlock
      title="Por marca"
      subtitle={subtitle}
      note="Marcas con venta o cuota en el mes, ordenadas por brecha contra la cuota (la mayor primero)."
      warnings={[outOfStockReason === 'no-inventory-data'
        ? 'No hay inventario cargado: "agotados con demanda" aparece como "—".'
        : null]}
      status={brands.length === 0 ? 'empty' : 'ready'}
      emptyMessage={emptyMessage}
      footer={anyCostHidden ? (
        <p className="text-xs text-slate-500">
          Las marcas sin acceso a costos no muestran utilidad bruta.
        </p>
      ) : undefined}
    >
      <MyDayTable minWidth="min-w-[980px]">
        <thead>
          <tr>
            <th className={TH}>Marca</th>
            <th className={`${TH} text-right`}>Cuota</th>
            <th className={`${TH} text-right`}>Venta real</th>
            <th className={`${TH} text-right`}>{CLOSE_LABEL}</th>
            <th className={`${TH} text-right`}>Cumplimiento</th>
            <th className={`${TH} text-right`}>Brecha</th>
            <th className={`${TH} text-right`}>{NEEDED_DAILY_LABEL}</th>
            <th className={TH}>Confianza</th>
            <th className={`${TH} text-right`}>Agotados con demanda</th>
          </tr>
        </thead>

        <tbody>
          {brands.map((brand) => (
            <tr key={brand.brandKey} data-forecast-brand={brand.brandKey}>
              <td className={`${TD} font-medium text-slate-900`}>
                <Link
                  to={brandTabPath(brand.brandKey, brand.brandLabel, 'pronostico', period)}
                  className="text-blue-700 hover:underline"
                >
                  {brand.brandLabel}
                </Link>
              </td>
              <td className={TD_NUMBER}>{formatMoney(brand.target)}</td>
              <td className={TD_NUMBER}>{formatMoney(brand.revenue)}</td>
              <td className={TD_NUMBER}>
                <span title={compositionText(brand)} data-forecast-close-cell="true">
                  {formatMoney(brand.close)}
                </span>
              </td>
              <td className={`${TD} text-right`}>
                <span className={`inline-block rounded-full border px-2 py-0.5 text-xs font-medium tabular-nums ${PACE_TONE_CLASSES[paceTone(brand.attainment)]}`}>
                  {formatPercent(brand.attainment)}
                </span>
              </td>
              <td className={TD_NUMBER}>{formatMoney(brand.gap)}</td>
              <td className={TD_NUMBER}>{neededDailyText(brand.neededDaily, brand.neededDailyStatus)}</td>
              <td className={TD}>
                <span className={`inline-block rounded-full border px-2 py-0.5 text-xs font-medium ${CONFIDENCE_CLASSES[brand.confidence.level]}`}>
                  {confidenceLabel(brand.confidence.level)}
                </span>
              </td>
              <td className={TD_NUMBER}>{formatInteger(brand.outOfStockWithDemand)}</td>
            </tr>
          ))}
        </tbody>
      </MyDayTable>
    </MyDayBlock>
  )
}
