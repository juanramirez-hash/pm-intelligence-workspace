// PRJ-001B: the blocks of the project analysis screen: the 5 indicators, the concentration of the weighted amount,
// the pipeline by month and stage and the table. They are presentational: every figure, alert and flag comes from
// GET /api/projects (server/services/projectsService.js). A missing figure is "—" (never 0).

import {
  AlertTriangle,
  CalendarClock,
  Receipt,
  Scale,
  Target,
} from 'lucide-react'

import {
  KpiCard,
} from '../../../components/business/kpi'

import {
  MyDayBlock,
  MyDayTable,
  TD,
  TD_NUMBER,
  TH,
} from '../../my-day/components/MyDayBlock'

import {
  EMPTY_VALUE,
  capitalizeFirst,
  formatDate,
  formatInteger,
  formatMoney,
  formatPercent,
  formatPeriod,
} from '../../my-day/format/myDayFormat'

import type {
  ProjectRow,
  ProjectsConcentration,
  ProjectsIndicators,
  ProjectsPipelineMonth,
  ProjectsResponse,
} from '../api/projectsTypes'

import {
  billedPercentageText,
  concentrationNote,
  formatUsd,
  historyNote,
  historyText,
  movedDatesNote,
  projectAmountText,
  rowNotices,
  type RowNotice,
} from '../format/projectsFormat'

const TD_WRAP = TD.replace('whitespace-nowrap', 'whitespace-normal')

// -- Indicators ----------------------------------------------------------------------------------

export function ProjectsIndicatorsGrid({
  indicators,
  history,
  month,
}: {
  indicators: ProjectsIndicators
  history: ProjectsResponse['history']
  month: string
}) {
  const { toClose, billedMonth, lowBilled, movedDates, overdue } = indicators
  const monthLabel = month === 'all' ? 'todos los meses' : 'del mes'
  const count = (value: number) => `${formatInteger(value)} ${value === 1 ? 'proyecto' : 'proyectos'}`

  return (
    <section aria-label="Indicadores de proyectos" data-projects-indicators="true" className="flex flex-col gap-2">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <KpiCard
          icon={Target}
          tone="blue"
          title={`Por cerrar ${monthLabel}`}
          value={formatUsd(toClose.all.usd)}
          subtitle={[
            `${formatMoney(toClose.all.mxn)} · ${count(toClose.all.count)}`,
            toClose.all.withoutRate > 0 ? `${toClose.all.withoutRate} sin tipo de cambio` : null,
          ].filter(Boolean).join(' · ')}
        />

        <KpiCard
          icon={Scale}
          tone="violet"
          title="E5–E6 ponderado"
          value={formatMoney(toClose.mature.weightedMxn)}
          subtitle={`Por cerrar E5–E6: ${formatUsd(toClose.mature.usd)} · ${formatMoney(toClose.mature.mxn)} · ${count(toClose.mature.count)}`}
        />

        <KpiCard
          icon={Receipt}
          tone="emerald"
          title="Facturado del mes"
          value={billedMonth ? formatMoney(billedMonth.mxn) : EMPTY_VALUE}
          subtitle={billedMonth ? `${count(billedMonth.projects)} con factura` : 'Elige un mes para ver lo facturado'}
        />

        <KpiCard
          icon={AlertTriangle}
          tone="rose"
          title="Muy poco facturado"
          value={formatInteger(lowBilled.count)}
          subtitle={[
            `Menos de ${formatPercent(lowBilled.threshold)} facturado · ${formatUsd(lowBilled.usd)}`,
            lowBilled.withoutData > 0 ? `${lowBilled.withoutData} sin dato en el reporte` : null,
          ].filter(Boolean).join(' · ')}
        />

        <KpiCard
          icon={CalendarClock}
          tone="amber"
          title="Fecha recorrida"
          value={movedDates.hasHistory ? formatInteger(movedDates.count) : EMPTY_VALUE}
          subtitle={`${historyNote(history)}. ${movedDatesNote(movedDates.minimumDays)}`}
        />
      </div>

      {overdue.count > 0 ? (
        <p data-projects-overdue="true" className="text-xs font-medium text-rose-700">
          {formatInteger(overdue.count)} {overdue.count === 1 ? 'proyecto con fecha por facturar vencida' : 'proyectos con fecha por facturar vencida'} ({formatUsd(overdue.usd)}).
        </p>
      ) : null}
    </section>
  )
}

// -- Concentration -------------------------------------------------------------------------------

export function ProjectsConcentrationBlock({
  concentration,
  month,
}: {
  concentration: ProjectsConcentration
  month: string
}) {
  const top = concentration.top
  const leader = top[0]

  return (
    <MyDayBlock
      title="Concentración del ponderado"
      subtitle={top.length > 0 ? `Los ${top.length} con más peso: ${formatPercent(concentration.topShare)} del ponderado` : undefined}
      note={`${concentrationNote(concentration.threshold)}${month === 'all' ? ' Con "Todos los meses" se suma el ponderado de todos los meses.' : ''}`}
      status={top.length === 0 ? 'empty' : 'ready'}
      emptyMessage="No hay proyectos E5–E6 con ponderado para mostrar."
    >
      <div data-projects-concentration="true" className="flex flex-col gap-3">
        {concentration.alert && leader ? (
          <p
            role="alert"
            data-concentration-alert="true"
            className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-800"
          >
            <AlertTriangle aria-hidden="true" className="mt-0.5 shrink-0" size={16} />
            Alerta de concentración: {leader.projectId} pesa {formatPercent(leader.share)} del ponderado del mes ({formatMoney(leader.weightedMxn)} de {formatMoney(concentration.totalWeightedMxn)}).
          </p>
        ) : null}

        <ol className="flex flex-col gap-2">
          {top.map((item, index) => (
            <li
              key={item.projectId}
              data-concentration-project={item.projectId}
              data-concentration-level={item.alert ? 'alert' : 'normal'}
              className="grid grid-cols-[24px_minmax(0,1fr)_120px_70px] items-center gap-3 text-sm"
            >
              <span className="text-xs text-slate-400">{index + 1}</span>

              <div className="min-w-0">
                <p className="truncate font-medium text-slate-900">
                  {item.projectId}
                  {item.name ? <span className="ml-2 font-normal text-slate-500">{item.name}</span> : null}
                </p>
                <div className="mt-1 h-2 rounded bg-slate-100">
                  <div
                    className={`h-full rounded ${item.alert ? 'bg-rose-500' : 'bg-blue-500'}`}
                    style={{ width: `${Math.max(0, Math.min(item.share ?? 0, 1)) * 100}%` }}
                  />
                </div>
                <p className="mt-0.5 text-xs text-slate-500">{item.brandLabel ?? 'Sin marca'} · etapa {item.statusCode}</p>
              </div>

              <span className="text-right tabular-nums text-slate-900">{formatMoney(item.weightedMxn)}</span>

              <span className={`text-right font-semibold tabular-nums ${item.alert ? 'text-rose-700' : 'text-slate-700'}`}>
                {formatPercent(item.share)}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </MyDayBlock>
  )
}

// -- Pipeline by month and stage ------------------------------------------------------------------

const STAGE_CODES = ['01', '02', '03', '04', '05', '06'] as const

export function ProjectsPipelineBlock({
  pipeline,
  selectedMonth,
  onSelectMonth,
}: {
  pipeline: ProjectsPipelineMonth[]
  selectedMonth: string
  onSelectMonth: (month: string) => void
}) {
  return (
    <MyDayBlock
      title="Pipeline por mes y etapa"
      subtitle="Monto por cerrar en USD del reporte; un clic en un mes lo elige"
      note="Cuenta por la marca principal del proyecto. El ponderado solo pesa en E5–E6."
      status={pipeline.length === 0 ? 'empty' : 'ready'}
      emptyMessage="No hay proyectos vivos con los filtros elegidos."
    >
      <MyDayTable minWidth="min-w-[900px]">
        <thead>
          <tr>
            <th className={TH}>Mes de facturación</th>
            {STAGE_CODES.map((code) => <th key={code} className={`${TH} text-right`}>E{code.slice(1)}</th>)}
            <th className={`${TH} text-right`}>Total USD</th>
            <th className={`${TH} text-right`}>Total MXN</th>
            <th className={`${TH} text-right`}>Ponderado</th>
          </tr>
        </thead>
        <tbody>
          {pipeline.map((month) => {
            const selected = month.month !== null && month.month === selectedMonth

            return (
              <tr
                key={month.month ?? 'sin-fecha'}
                data-pipeline-row={month.month ?? 'none'}
                aria-current={selected ? 'true' : undefined}
                className={selected ? 'bg-blue-50' : undefined}
              >
                <td className={`${TD} font-medium text-slate-900`}>
                  {month.month ? (
                    <button
                      type="button"
                      data-pipeline-month={month.month}
                      onClick={() => onSelectMonth(month.month!)}
                      className="text-blue-700 hover:underline"
                    >
                      {capitalizeFirst(formatPeriod(month.month))}
                    </button>
                  ) : 'Sin fecha por facturar'}
                </td>
                {STAGE_CODES.map((code) => {
                  const stage = month.stages[code]

                  return (
                    <td key={code} className={TD_NUMBER}>
                      {stage ? (
                        <>
                          {formatInteger(stage.usd)}
                          <span className="block text-xs text-slate-400">{stage.count}</span>
                        </>
                      ) : EMPTY_VALUE}
                    </td>
                  )
                })}
                <td className={`${TD_NUMBER} font-medium text-slate-900`}>{formatInteger(month.usd)}</td>
                <td className={TD_NUMBER}>{formatMoney(month.mxn)}</td>
                <td className={TD_NUMBER}>{month.weightedMxn > 0 ? formatMoney(month.weightedMxn) : EMPTY_VALUE}</td>
              </tr>
            )
          })}
        </tbody>
      </MyDayTable>
    </MyDayBlock>
  )
}

// -- Table -----------------------------------------------------------------------------------------

const NOTICE_CLASSES: Record<RowNotice['kind'], string> = {
  overdue: 'text-rose-700',
  moved: 'text-amber-700',
  'no-date': 'text-slate-500',
  'not-in-close': 'text-slate-500',
  'in-close': 'text-emerald-700',
  'billed-brand': 'text-slate-500',
  concentration: 'text-rose-700',
}

function Notices({ row }: { row: ProjectRow }) {
  return (
    <ul className="mt-1 flex flex-col gap-0.5">
      {rowNotices(row).map((notice) => (
        <li key={notice.kind} data-row-notice={notice.kind} className={`text-xs ${NOTICE_CLASSES[notice.kind]}`}>
          {notice.text}
        </li>
      ))}
    </ul>
  )
}

/** The projects. The row has no link yet: the ficha of the project arrives with PRJ-002. */
export function ProjectsTable({ rows }: { rows: readonly ProjectRow[] }) {
  return (
    <MyDayTable minWidth="min-w-[1400px]">
      <thead>
        <tr>
          <th className={TH}>Proyecto</th>
          <th className={TH}>Marca principal</th>
          <th className={TH}>Marcas facturadas</th>
          <th className={TH}>Etapa</th>
          <th className={TH}>Fecha por facturar</th>
          <th className={`${TH} text-right`}>Por cerrar</th>
          <th className={`${TH} text-right`}>% facturado</th>
          <th className={`${TH} text-right`}>Ponderado</th>
          <th className={`${TH} text-right`}>Facturado del mes</th>
          <th className={TH}>Responsables</th>
          <th className={TH}>Historial</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.projectId} data-project-row={row.projectId} data-project-entry={row.entry}>
            <td className={`${TD_WRAP} min-w-[220px] max-w-[280px]`}>
              <span
                data-project-id="true"
                title="La ficha del proyecto llegará con PRJ-002"
                className="font-medium text-slate-900"
              >
                {row.projectId}
              </span>
              {row.name ? <span className="block text-xs text-slate-600">{row.name}</span> : null}
              {row.customerName ? <span className="block text-xs text-slate-400">{row.customerName}</span> : null}
            </td>

            <td className={TD_WRAP}>{row.primaryBrand?.label ?? 'Sin marca'}</td>

            <td className={TD_WRAP} data-project-billed-brands="true">
              {row.billedBrands.length > 0 ? row.billedBrands.map((brand) => brand.label ?? brand.key).join(', ') : EMPTY_VALUE}
            </td>

            <td className={TD_WRAP}>{row.statusLabel ?? row.statusCode}</td>

            <td className={TD_WRAP}>
              {row.estimatedBillingDate ? formatDate(row.estimatedBillingDate) : EMPTY_VALUE}
              <Notices row={row} />
            </td>

            <td className={TD_NUMBER}>
              {projectAmountText(row)}
              <span className="block text-xs text-slate-500">
                {row.amountToCloseMxn === null ? (row.amountToClose === null ? EMPTY_VALUE : 'Sin tipo de cambio') : formatMoney(row.amountToCloseMxn)}
              </span>
            </td>

            <td className={`${TD_NUMBER} ${row.lowBilled ? 'font-semibold text-rose-700' : ''}`} data-project-billed={row.lowBilled ? 'low' : 'ok'}>
              {billedPercentageText(row.billedPercentage)}
              {row.lowBilled ? <span className="block text-xs font-normal">Muy poco facturado</span> : null}
            </td>

            <td className={TD_NUMBER}>
              {row.contributes && row.stage === 'mature' ? formatMoney(row.weightedMxn) : EMPTY_VALUE}
              {row.concentrationShare !== null ? (
                <span className={`block text-xs ${row.concentrationAlert ? 'font-semibold text-rose-700' : 'text-slate-500'}`}>
                  {formatPercent(row.concentrationShare)} del mes
                </span>
              ) : null}
            </td>

            <td className={TD_NUMBER}>{formatMoney(row.billedMonthMxn)}</td>

            <td className={`${TD_WRAP} text-xs text-slate-600`}>
              <span className="block">PM: {row.pm ?? EMPTY_VALUE}</span>
              <span className="block">BD: {row.bd ?? EMPTY_VALUE}</span>
              <span className="block">Ejecutivo: {row.executive ?? EMPTY_VALUE}</span>
              <span className="block">Sucursal: {row.branch ?? EMPTY_VALUE}</span>
            </td>

            <td className={`${TD_WRAP} text-xs text-slate-600`}>{historyText(row.history)}</td>
          </tr>
        ))}
      </tbody>
    </MyDayTable>
  )
}
