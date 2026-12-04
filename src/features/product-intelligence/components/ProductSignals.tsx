// PR-001B: the signals of the product ficha: out of stock with demand, low stock, drop of sales, customers that left, concentration in one
// customer and growth. The server decides them (productRules.js), sizes them in $ and sends the body of the action; "Crear acción" only
// posts it to POST /api/actions, whose owner is the PM of the brand. The button is the one of Clientes (CreateSignalActionControl): it says
// when the action already exists and is disabled with its reason when the brand has no single active PM or the user has no write access.

import {
  Link,
} from 'react-router-dom'

import {
  ACTIONS_PATH,
} from '../../brand-insights/actions/createActionFlow'

import type {
  CreateActionBody,
  CreateActionResult,
} from '../../brand-insights/api/insightsTypes'

import {
  CreateSignalActionControl,
} from '../../customer-intelligence/components/CustomerSignals'

import {
  formatMoney,
} from '../../my-day/format/myDayFormat'

import type {
  ProductSignal,
} from '../api/productsTypes'

import {
  SIGNAL_KIND_LABELS,
  signalsByCategory,
} from '../format/productsFormat'

function SignalCard({
  signal,
  canWrite,
  create,
}: {
  signal: ProductSignal
  canWrite: boolean
  create?: (body: CreateActionBody) => Promise<CreateActionResult>
}) {
  return (
    <li
      data-product-signal={signal.id}
      data-signal-category={signal.category}
      className={`rounded-xl border p-4 ${
        signal.category === 'opportunity' ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-200 bg-white'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            {SIGNAL_KIND_LABELS[signal.kind]}{signal.brandLabel ? ` · ${signal.brandLabel}` : ''}
          </p>
          <h3 className="mt-0.5 text-sm font-semibold text-slate-950">{signal.title}</h3>
          <p className="mt-1 text-sm text-slate-700">{signal.detail}</p>
        </div>

        <div className="flex flex-col items-start gap-2 sm:items-end">
          <p data-signal-impact="true" className="text-sm font-semibold tabular-nums text-slate-950">
            {signal.category === 'opportunity' ? '+' : ''}{formatMoney(signal.impact)}
          </p>
          <CreateSignalActionControl signal={signal} canWrite={canWrite} create={create} />
        </div>
      </div>
    </li>
  )
}

export function ProductSignalsList({
  signals,
  canWrite,
  create,
}: {
  signals: readonly ProductSignal[]
  canWrite: boolean
  create?: (body: CreateActionBody) => Promise<CreateActionResult>
}) {
  const risks = signalsByCategory(signals, 'risk')
  const opportunities = signalsByCategory(signals, 'opportunity')

  return (
    <div data-product-signals="true" className="flex flex-col gap-4">
      {risks.length > 0 ? (
        <section aria-label="Riesgos del producto">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Riesgos</h3>
          <ul className="flex flex-col gap-2">
            {risks.map((signal) => (
              <SignalCard key={signal.id} signal={signal} canWrite={canWrite} create={create} />
            ))}
          </ul>
        </section>
      ) : null}

      {opportunities.length > 0 ? (
        <section aria-label="Oportunidades del producto">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Oportunidades</h3>
          <ul className="flex flex-col gap-2">
            {opportunities.map((signal) => (
              <SignalCard key={signal.id} signal={signal} canWrite={canWrite} create={create} />
            ))}
          </ul>
        </section>
      ) : null}

      <p className="text-xs text-slate-500">
        La acción se crea para el PM de la marca del producto (<Link className="text-blue-700 underline" to={ACTIONS_PATH}>Acciones</Link>).
      </p>
    </div>
  )
}
