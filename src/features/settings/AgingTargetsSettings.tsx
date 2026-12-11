// IC-001B: Configuración > Objetivos de AGING (administrators only). The AGING target in MXN per
// brand and quarter; the Inventario screen paints the AGING of a brand red when it exceeds it.

import {
  useState,
} from 'react'

import {
  AtlasCard,
} from '../../atlas/components/AtlasCard'

import {
  MyDayBlock,
} from '../my-day/components/MyDayBlock'

import {
  formatInteger,
  formatMoney,
} from '../my-day/format/myDayFormat'

import {
  useMyDayBlock,
} from '../my-day/hooks/useMyDayBlock'

import {
  parseTargetInput,
  quarterLabel,
} from './agingTargetsFormat'

import {
  loadAgingTargets,
  removeAgingTarget,
  saveAgingTarget,
  type AgingTargetsResponse,
} from './agingTargetsRepository'

interface AgingTargetsSettingsViewProps {
  data: AgingTargetsResponse | null
  quarter: string
  status: 'loading' | 'success' | 'error'
  error: Error | null
  busy: boolean
  message: string | null
  onQuarterChange: (quarter: string) => void
  onSave: (brandKey: string, targetMxn: number) => void
  onRemove: (brandKey: string) => void
  onRetry: () => void
}

/** Presentational part (static markup in the tests). */
export function AgingTargetsSettingsView({
  data,
  quarter,
  status,
  error,
  busy,
  message,
  onQuarterChange,
  onSave,
  onRemove,
  onRetry,
}: AgingTargetsSettingsViewProps) {
  const [brandKey, setBrandKey] = useState('')
  const [amount, setAmount] = useState('')
  const [confirming, setConfirming] = useState<string | null>(null)
  const quarters = data?.quarters ?? [quarter]
  const parsed = parseTargetInput(amount)
  const canSave = brandKey !== '' && parsed !== null && !busy
  const unmatched = data?.targets.filter((target) => !target.inPhoto) ?? []

  return (
    <div data-aging-targets-settings="true" className="space-y-6">
      <AtlasCard>
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-950">
              Objetivos de AGING
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-slate-600">
              Monto máximo de AGING (inventario sin movimiento) por marca y trimestre, en MXN. Inventario pinta en rojo el AGING de la marca que lo rebasa. Una marca sin objetivo se muestra sin comparación.
            </p>
          </div>

          <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
            Trimestre
            <select
              value={quarter}
              onChange={(event) => onQuarterChange(event.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-800 shadow-sm"
            >
              {quarters.map((value) => (
                <option key={value} value={value}>{quarterLabel(value)}</option>
              ))}
            </select>
          </label>
        </div>
      </AtlasCard>

      {unmatched.length > 0 ? (
        <div data-aging-targets-unmatched="true" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          <p className="font-semibold">
            {formatInteger(unmatched.length)} {unmatched.length === 1 ? 'marca no aparece' : 'marcas no aparecen'} en la última foto de valor de inventario; su objetivo no se podrá comparar hasta que el nombre coincida:
          </p>
          <ul className="mt-1 list-disc pl-5">
            {unmatched.map((target) => (
              <li key={target.brandKey}>{target.brandLabel}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <MyDayBlock
        title={`Objetivos de ${quarterLabel(quarter)}`}
        subtitle={data ? `${formatInteger(data.targets.length)} ${data.targets.length === 1 ? 'marca' : 'marcas'}` : undefined}
        status={status === 'success' ? 'ready' : status}
        errorMessage={error?.message}
        onRetry={onRetry}
        toolbar={(
          <form
            data-aging-targets-form="true"
            className="flex flex-wrap items-end gap-3"
            onSubmit={(event) => {
              event.preventDefault()

              if (canSave && parsed !== null) {
                onSave(brandKey, parsed)
                setAmount('')
              }
            }}
          >
            <label className="flex min-w-[220px] flex-col gap-1 text-xs font-medium text-slate-500">
              Marca
              <select
                value={brandKey}
                onChange={(event) => setBrandKey(event.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm"
              >
                <option value="">Elige una marca</option>
                {(data?.brands ?? []).map((brand) => (
                  <option key={brand.brandKey} value={brand.brandKey}>{brand.brandLabel}</option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
              Objetivo (MXN)
              <input
                type="text"
                inputMode="decimal"
                value={amount}
                placeholder="Por ejemplo: 1,061,347"
                onChange={(event) => setAmount(event.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm"
              />
            </label>

            <button
              type="submit"
              disabled={!canSave}
              className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              Agregar o cambiar
            </button>
          </form>
        )}
        footer={message ? <p data-aging-targets-message="true" className="text-sm text-slate-700">{message}</p> : null}
      >
        {data && data.targets.length === 0 ? (
          <p data-aging-targets-empty="true" className="text-sm text-slate-600">
            Este trimestre no tiene objetivos cargados.
          </p>
        ) : null}

        {data && data.targets.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse text-left text-sm">
              <thead>
                <tr>
                  <th className="border-b border-slate-200 px-2 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Marca</th>
                  <th className="border-b border-slate-200 px-2 py-2 text-right text-xs font-semibold uppercase tracking-wide text-slate-500">Objetivo de AGING</th>
                  <th className="border-b border-slate-200 px-2 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {data.targets.map((target) => (
                  <tr key={target.brandKey} data-aging-target={target.brandKey}>
                    <td className="border-b border-slate-100 px-2 py-2 font-medium text-slate-900">
                      {target.brandLabel}
                    </td>
                    <td className="border-b border-slate-100 px-2 py-2 text-right font-semibold tabular-nums text-slate-900">
                      {formatMoney(target.targetMxn)}
                    </td>
                    <td className="border-b border-slate-100 px-2 py-2">
                      {confirming === target.brandKey ? (
                        <span className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => { setConfirming(null); onRemove(target.brandKey) }}
                            className="rounded-lg bg-rose-600 px-2 py-0.5 text-xs font-semibold text-white hover:bg-rose-700"
                          >
                            Confirmar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirming(null)}
                            className="text-xs font-medium text-slate-500 hover:underline"
                          >
                            Cancelar
                          </button>
                        </span>
                      ) : (
                        <span className="flex items-center gap-3">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => { setBrandKey(target.brandKey); setAmount(String(target.targetMxn)) }}
                            className="text-xs font-medium text-blue-700 hover:underline"
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirming(target.brandKey)}
                            className="text-xs font-medium text-rose-700 hover:underline"
                          >
                            Quitar
                          </button>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </MyDayBlock>
    </div>
  )
}

/** Container: loads the quarter and saves or removes targets (administrators only). */
export function AgingTargetsSettings() {
  const [quarter, setQuarter] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const block = useMyDayBlock<AgingTargetsResponse>(
    `aging-targets|${quarter ?? 'current'}`,
    (signal) => loadAgingTargets(quarter, signal),
  )

  const run = async (action: () => Promise<string>) => {
    setBusy(true)
    setMessage(null)

    try {
      setMessage(await action())
      block.reload()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo completar la operación.')
    } finally {
      setBusy(false)
    }
  }

  const shown = quarter ?? block.data?.quarter ?? ''

  return (
    <AgingTargetsSettingsView
      data={block.data}
      quarter={shown}
      status={block.status}
      error={block.error}
      busy={busy}
      message={message}
      onQuarterChange={setQuarter}
      onSave={(brandKey, targetMxn) => {
        void run(async () => {
          const result = await saveAgingTarget(shown, brandKey, targetMxn)

          return result.created ? 'Objetivo agregado.' : 'Objetivo actualizado.'
        })
      }}
      onRemove={(brandKey) => {
        void run(async () => {
          await removeAgingTarget(shown, brandKey)

          return 'Objetivo quitado.'
        })
      }}
      onRetry={block.reload}
    />
  )
}
