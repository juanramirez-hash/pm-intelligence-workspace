// MB-003, block a: the state of the brand. On the left the health (Estable,
// Atención or Riesgo) with its four traffic lights and the figure of each; on the
// right the compliance of the month, apart from the health.

import {
  projectInvoicesLine,
} from '../../my-day/format/salesBreakdownText'

import {
  MyDayBlock,
} from '../../my-day/components/MyDayBlock'

import {
  formatMoney,
} from '../../my-day/format/myDayFormat'

import type {
  BrandHealth,
  HealthComponent,
  MonthStatus,
} from '../api/insightsTypes'

import {
  BAND_CLASSES,
  BAND_DOT_CLASSES,
  BAND_LABELS,
  OUTLOOK_LABELS,
  STATE_CLASSES,
  STATE_LABELS,
  componentDatum,
  percentText,
} from '../format/insightsFormat'

function Light({ item }: { item: HealthComponent }) {
  return (
    <li
      data-health-component={item.key}
      data-health-band={item.band ?? (item.costHidden ? 'hidden' : 'none')}
      className="rounded-xl border border-slate-200 bg-white p-3"
      title={item.basis}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-slate-900">{item.label}</p>

        {item.band ? (
          <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium ${BAND_CLASSES[item.band]}`}>
            <span aria-hidden="true" className={`h-2 w-2 rounded-full ${BAND_DOT_CLASSES[item.band]}`} />
            {BAND_LABELS[item.band]}
          </span>
        ) : (
          <span className="text-xs text-slate-400">—</span>
        )}
      </div>

      <p className="mt-1 text-sm tabular-nums text-slate-700">{componentDatum(item)}</p>
      <p className="mt-1 text-xs text-slate-500">{item.basis}</p>
    </li>
  )
}

export function HealthCard({ health }: { health: BrandHealth | null | undefined }) {
  return (
    <section aria-label="Salud de la marca" data-brand-health="true" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-sm font-semibold text-slate-900">Salud de la marca</h3>

        {health?.state ? (
          <span
            data-health-state={health.state}
            className={`rounded-full border px-3 py-0.5 text-sm font-semibold ${STATE_CLASSES[health.state]}`}
          >
            {STATE_LABELS[health.state]}
          </span>
        ) : (
          <span className="text-sm text-slate-500">Sin datos suficientes para evaluarla</span>
        )}
      </div>

      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {(health?.components ?? []).map((item) => (
          <Light key={item.key} item={item} />
        ))}
      </ul>
    </section>
  )
}

export function MonthCard({ month }: { month: MonthStatus | null | undefined }) {
  if (!month) {
    return null
  }

  const projectsLine = projectInvoicesLine(month.salesBreakdown)

  return (
    <section aria-label="Cumplimiento del mes" data-brand-month={month.state} className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
      <h3 className="text-sm font-semibold text-slate-900">Cumplimiento del mes</h3>

      <p className="text-base font-semibold text-slate-950">{month.text}</p>

      {projectsLine ? (
        <p data-sales-breakdown="project-invoices" className="-mt-2 text-xs text-slate-600">{projectsLine}</p>
      ) : null}

      {month.state === 'open' ? (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <div>
            <dt className="text-xs text-slate-500">Avance</dt>
            <dd className="tabular-nums text-slate-900">{percentText(month.attainment)}</dd>
          </div>

          <div>
            <dt className="text-xs text-slate-500">Cierre del mes</dt>
            <dd className="tabular-nums text-slate-900">{formatMoney(month.close)}</dd>
          </div>

          <div>
            <dt className="text-xs text-slate-500">Brecha</dt>
            <dd className="tabular-nums text-slate-900">{formatMoney(month.gap)}</dd>
          </div>

          <div>
            <dt className="text-xs text-slate-500">Venta diaria necesaria</dt>
            <dd className="tabular-nums text-slate-900">
              {formatMoney(month.neededDaily)}
              {month.neededDailyStatus === 'reached' ? ' · Cuota alcanzada' : ''}
            </dd>
          </div>

          <div className="col-span-2">
            <dt className="text-xs text-slate-500">Probabilidad de cumplir la cuota</dt>
            <dd data-brand-outlook={month.outlook ?? 'none'} className="font-semibold text-slate-900">
              {month.outlook ? OUTLOOK_LABELS[month.outlook] : '—'}
            </dd>
          </div>
        </dl>
      ) : null}

      {month.state === 'closed' ? (
        <dl className="text-sm">
          <dt className="text-xs text-slate-500">Brecha final</dt>
          <dd className="tabular-nums text-slate-900">{formatMoney(month.gap)}</dd>
        </dl>
      ) : null}
    </section>
  )
}

export function HealthStateBlock({
  health,
  month,
  costHidden,
}: {
  health: BrandHealth | null | undefined
  month: MonthStatus | null | undefined
  costHidden: boolean
}) {
  return (
    <MyDayBlock
      title="Estado de la marca"
      note="La salud es de fondo (meses cerrados); el cumplimiento del mes es el cierre de Pronóstico. Son cosas distintas."
      warnings={[costHidden ? 'No tienes acceso a costos de esta marca: el margen no se muestra.' : null]}
      status="ready"
    >
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[2fr_1fr]">
        <HealthCard health={health} />
        <MonthCard month={month} />
      </div>
    </MyDayBlock>
  )
}
