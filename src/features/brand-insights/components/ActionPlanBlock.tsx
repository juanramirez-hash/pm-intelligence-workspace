// MB-003, block d: the plan of action (at most 5). Each action has its detail,
// impact, the amount expected to come back, its probability and "Crear acción",
// which sends it to the Actions of the PM (POST /api/actions, origin rule). If an
// open action of the same rule already exists it says so, with the link; without
// write access there is no button; a brand without a single PM answers 409 with a
// clear message.

import {
  useState,
} from 'react'

import {
  Link,
} from 'react-router-dom'

import {
  MyDayBlock,
} from '../../my-day/components/MyDayBlock'

import {
  formatMoney,
} from '../../my-day/format/myDayFormat'

import {
  ACTIONS_PATH,
  runCreateAction,
  type CreateOutcome,
} from '../actions/createActionFlow'

import type {
  CreateActionBody,
  CreateActionResult,
  InsightSignal,
  PlanAction,
} from '../api/insightsTypes'

import {
  TAB_LABELS,
  probabilityText,
} from '../format/insightsFormat'

export function ActionOutcomeView({ outcome }: { outcome: CreateOutcome }) {
  if (outcome.status === 'created') {
    return (
      <p data-create-outcome="created" className="text-xs font-medium text-emerald-700">
        Acción creada (#{outcome.actionId}).{' '}
        <Link to={ACTIONS_PATH} className="underline">Abrir Acciones</Link>
      </p>
    )
  }

  if (outcome.status === 'exists') {
    return (
      <p data-create-outcome="exists" className="text-xs font-medium text-slate-700">
        Ya existe una acción abierta (#{outcome.actionId}).{' '}
        <Link to={ACTIONS_PATH} className="text-blue-700 underline">Abrir Acciones</Link>
      </p>
    )
  }

  if (outcome.status === 'error') {
    return (
      <p role="alert" data-create-outcome="error" className="text-xs font-medium text-rose-700">
        {outcome.message}
      </p>
    )
  }

  return null
}

interface CreateActionControlProps {
  action: PlanAction
  canCreate: boolean
  // Injectable for the tests.
  create?: (body: CreateActionBody) => Promise<CreateActionResult>
}

export function CreateActionControl({ action, canCreate, create }: CreateActionControlProps) {
  const [outcome, setOutcome] = useState<CreateOutcome>(
    action.existingAction ? { status: 'exists', actionId: action.existingAction.id } : { status: 'idle' },
  )
  const done = outcome.status === 'created' || outcome.status === 'exists'

  return (
    <div data-plan-create={action.code} className="flex flex-col gap-1">
      {canCreate && !done ? (
        <button
          type="button"
          disabled={outcome.status === 'sending'}
          onClick={() => {
            setOutcome({ status: 'sending' })
            void runCreateAction(action.create, create).then(setOutcome)
          }}
          className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
        >
          {outcome.status === 'sending' ? 'Creando…' : 'Crear acción'}
        </button>
      ) : null}

      <ActionOutcomeView outcome={outcome} />
    </div>
  )
}

/** One action of the plan: its sentence, its figures and, unfolded, the main rows. */
export function ActionCard({
  action,
  canCreate,
  linkTo,
  create,
}: {
  action: PlanAction
  canCreate: boolean
  linkTo: (link: InsightSignal['link']) => string
  create?: (body: CreateActionBody) => Promise<CreateActionResult>
}) {
  return (
    <li
      data-plan-action={action.code}
      className="rounded-xl border border-slate-200 bg-white p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-slate-950">
            {action.rank}. {action.title}
          </h3>

          <p data-plan-detail="true" className="mt-1 text-sm text-slate-700">
            {action.detail}
          </p>
        </div>

        <CreateActionControl action={action} canCreate={canCreate} create={create} />
      </div>

      <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <dt className="text-xs text-slate-500">Impacto</dt>
          <dd className="text-sm font-semibold tabular-nums text-slate-950">{formatMoney(action.amount)}</dd>
        </div>

        <div>
          <dt className="text-xs text-slate-500">Recuperable esperado</dt>
          <dd className="text-sm tabular-nums text-slate-900">{formatMoney(action.expectedAmount)}</dd>
        </div>

        <div>
          <dt className="text-xs text-slate-500">Probabilidad</dt>
          <dd className="text-sm text-slate-900">{probabilityText(action.probability)}</dd>
        </div>
      </dl>

      <div className="mt-3 flex flex-col gap-2 text-sm">
        <p>
          <span className="text-xs text-slate-500">Dónde verlo: </span>
          <Link to={linkTo(action.link)} className="text-blue-700 hover:underline">
            {TAB_LABELS[action.link.tab] ?? action.link.tab}
          </Link>
        </p>

        {action.featured.length > 0 ? (
          <details data-plan-featured={action.code} className="text-sm text-slate-700">
            <summary className="cursor-pointer font-medium text-blue-700">
              {action.featuredLabel}
            </summary>

            <ul className="mt-2 flex flex-col gap-1">
              {action.featured.map((row, index) => (
                <li key={`${row.name}-${index}`} className="flex justify-between gap-4">
                  <span className="min-w-0 break-words">{row.name}</span>
                  <span className="shrink-0 tabular-nums">{formatMoney(row.amount)}</span>
                </li>
              ))}
            </ul>

            {action.featuredNote ? (
              <p data-plan-featured-note={action.code} className="mt-1 text-xs text-slate-500">
                {action.featuredNote}
              </p>
            ) : null}
          </details>
        ) : null}
      </div>
    </li>
  )
}

export function ActionPlanBlock({
  plan,
  canCreateActions,
  linkTo,
  create,
}: {
  plan: PlanAction[]
  canCreateActions: boolean
  linkTo: (link: InsightSignal['link']) => string
  create?: (body: CreateActionBody) => Promise<CreateActionResult>
}) {
  return (
    <MyDayBlock
      title="Plan de acción"
      subtitle={plan.length > 0 ? `${plan.length} ${plan.length === 1 ? 'acción' : 'acciones'}` : undefined}
      note="Ordenado por impacto. La probabilidad es la tasa observada en la marca en los últimos 12 meses; sin suficientes observaciones aparece como —."
      status={plan.length === 0 ? 'empty' : 'ready'}
      emptyMessage="No hay acciones por proponer para este periodo."
      footer={!canCreateActions && plan.length > 0 ? (
        <p data-plan-read-only="true" className="text-xs text-slate-500">
          Tu usuario solo puede consultar el plan: no puede crear acciones.
        </p>
      ) : undefined}
    >
      <ul data-brand-plan="true" className="flex flex-col gap-3">
        {plan.map((action) => (
          <ActionCard key={action.code} action={action} canCreate={canCreateActions} linkTo={linkTo} create={create} />
        ))}
      </ul>
    </MyDayBlock>
  )
}
