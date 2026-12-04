// CU-001B: the signals of the customer ficha, per customer x brand pair: brands it left, drop of sales,
// products it left and the opportunity "crece en una marca". The server decides them (customerRules.js),
// sizes them in $ of revenue and sends the body of the action; "Crear acción" only posts it to
// POST /api/actions, whose owner is the PM of that brand. It says when the action already exists, and
// it is disabled with its reason when the brand has no single active PM (the server would answer 409) or
// the user has no write access.

import {
  useState,
} from 'react'

import {
  Link,
} from 'react-router-dom'

import {
  ACTIONS_PATH,
  runCreateAction,
  type CreateOutcome,
} from '../../brand-insights/actions/createActionFlow'

import {
  ActionOutcomeView,
} from '../../brand-insights/components/ActionPlanBlock'

import type {
  CreateActionBody,
  CreateActionResult,
} from '../../brand-insights/api/insightsTypes'

import {
  formatMoney,
} from '../../my-day/format/myDayFormat'

import type {
  CustomerSignal,
} from '../api/customersTypes'

import {
  SIGNAL_KIND_LABELS,
  signalsByCategory,
} from '../format/customersFormat'

export const NO_WRITE_ACCESS_REASON = 'Tu rol no tiene permiso para crear acciones.'

/** What the control reads of a signal: the Clientes and the Productos signals both have it (the server builds the body). */
export type SignalActionTarget = Pick<CustomerSignal, 'id' | 'create' | 'existingAction' | 'canCreate' | 'createDisabledReason'>

export function CreateSignalActionControl({
  signal,
  canWrite,
  create,
}: {
  signal: SignalActionTarget
  canWrite: boolean
  // Injectable for the tests.
  create?: (body: CreateActionBody) => Promise<CreateActionResult>
}) {
  const [outcome, setOutcome] = useState<CreateOutcome>(
    signal.existingAction ? { status: 'exists', actionId: signal.existingAction.id } : { status: 'idle' },
  )
  const done = outcome.status === 'created' || outcome.status === 'exists'
  const reason = !canWrite ? NO_WRITE_ACCESS_REASON : signal.canCreate ? null : signal.createDisabledReason
  const disabled = reason !== null || outcome.status === 'sending'

  return (
    <div data-signal-create={signal.id} className="flex flex-col items-start gap-1 sm:items-end">
      {!done ? (
        <button
          type="button"
          disabled={disabled}
          title={reason ?? undefined}
          onClick={() => {
            setOutcome({ status: 'sending' })
            void runCreateAction(signal.create, create).then(setOutcome)
          }}
          className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {outcome.status === 'sending' ? 'Creando…' : 'Crear acción'}
        </button>
      ) : null}

      {reason !== null && !done ? (
        <p data-signal-disabled-reason="true" className="max-w-[260px] text-xs text-slate-500 sm:text-right">
          {reason}
        </p>
      ) : null}

      <ActionOutcomeView outcome={outcome} />
    </div>
  )
}

function SignalCard({
  signal,
  canWrite,
  create,
}: {
  signal: CustomerSignal
  canWrite: boolean
  create?: (body: CreateActionBody) => Promise<CreateActionResult>
}) {
  return (
    <li
      data-customer-signal={signal.id}
      data-signal-category={signal.category}
      className={`rounded-xl border p-4 ${
        signal.category === 'opportunity' ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-200 bg-white'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            {SIGNAL_KIND_LABELS[signal.kind]} · {signal.brandLabel}
          </p>
          <h3 className="mt-0.5 text-sm font-semibold text-slate-950">{signal.title}</h3>
          <p className="mt-1 text-sm text-slate-700">{signal.detail}</p>
          {signal.profile ? (
            <p className="mt-1 text-xs text-slate-500">
              Perfil: {signal.profile.label}
              {signal.profile.saleTypeLabel ? ` · ${signal.profile.saleTypeLabel}` : ''}
            </p>
          ) : null}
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

export function CustomerSignalsList({
  signals,
  canWrite,
  create,
}: {
  signals: readonly CustomerSignal[]
  canWrite: boolean
  create?: (body: CreateActionBody) => Promise<CreateActionResult>
}) {
  const risks = signalsByCategory(signals, 'risk')
  const opportunities = signalsByCategory(signals, 'opportunity')

  return (
    <div data-customer-signals="true" className="flex flex-col gap-4">
      {risks.length > 0 ? (
        <section aria-label="Riesgos del cliente">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Riesgos</h3>
          <ul className="flex flex-col gap-2">
            {risks.map((signal) => (
              <SignalCard key={signal.id} signal={signal} canWrite={canWrite} create={create} />
            ))}
          </ul>
        </section>
      ) : null}

      {opportunities.length > 0 ? (
        <section aria-label="Oportunidades del cliente">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Oportunidades</h3>
          <ul className="flex flex-col gap-2">
            {opportunities.map((signal) => (
              <SignalCard key={signal.id} signal={signal} canWrite={canWrite} create={create} />
            ))}
          </ul>
        </section>
      ) : null}

      <p className="text-xs text-slate-500">
        La acción se crea para el PM de la marca de la señal (<Link className="text-blue-700 underline" to={ACTIONS_PATH}>Acciones</Link>).
      </p>
    </div>
  )
}
