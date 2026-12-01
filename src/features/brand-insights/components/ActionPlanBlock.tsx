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
  MyDayTable,
  TD,
  TD_NUMBER,
  TH,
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
      <MyDayTable minWidth="min-w-[980px]">
        <thead>
          <tr>
            <th className={TH}>Acción</th>
            <th className={TH}>Detalle</th>
            <th className={`${TH} text-right`}>Impacto</th>
            <th className={`${TH} text-right`}>Recuperable esperado</th>
            <th className={TH}>Probabilidad</th>
            <th className={TH}>Dónde verlo</th>
            <th className={TH}>Acción del PM</th>
          </tr>
        </thead>

        <tbody>
          {plan.map((action) => (
            <tr key={action.code} data-plan-action={action.code}>
              <td className={`${TD} font-medium text-slate-900`}>
                {action.rank}. {action.title}
              </td>
              <td className={`${TD} max-w-[360px] whitespace-normal`}>{action.detail}</td>
              <td className={`${TD_NUMBER} font-semibold text-slate-900`}>{formatMoney(action.amount)}</td>
              <td className={TD_NUMBER}>{formatMoney(action.expectedAmount)}</td>
              <td className={`${TD} whitespace-normal`}>{probabilityText(action.probability)}</td>
              <td className={TD}>
                <Link to={linkTo(action.link)} className="text-blue-700 hover:underline">
                  {TAB_LABELS[action.link.tab] ?? action.link.tab}
                </Link>
              </td>
              <td className={`${TD} whitespace-normal`}>
                <CreateActionControl action={action} canCreate={canCreateActions} create={create} />
              </td>
            </tr>
          ))}
        </tbody>
      </MyDayTable>
    </MyDayBlock>
  )
}
