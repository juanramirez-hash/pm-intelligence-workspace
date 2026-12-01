// MB-003: Configuración > Cuentas excluidas (administrators only). The
// manufacturer of a brand (for example "BELDEN INC") and the generic accounts of
// every brand (for example "001000 VENTA PUBLICO GENERAL") are not customers to
// recover. The screen says which counts they leave out.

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
  EXCLUDED_ACCOUNTS_EFFECT,
  EXCLUDED_ACCOUNTS_NOTE,
} from './excludedAccountsText'

import {
  addExcludedAccount,
  loadExcludedAccounts,
  removeExcludedAccount,
  searchExcludedCustomers,
  updateExcludedAccount,
  type ExcludedAccount,
  type ExcludedAccountsResponse,
  type ExcludedCustomerMatch,
} from './excludedAccountsRepository'

type Scope = 'brand' | 'all'

const FIELD = 'rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm'
const HEAD = 'border-b border-slate-200 px-2 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500'
const CELL = 'border-b border-slate-100 px-2 py-2 align-top'

interface ExcludedAccountsViewProps {
  data: ExcludedAccountsResponse | null
  status: 'loading' | 'success' | 'error'
  error: Error | null
  busy: boolean
  message: string | null
  matches: ExcludedCustomerMatch[] | null
  searching: boolean
  onSearch: (text: string, brandKey: string | null) => void
  onAdd: (input: { brandKey: string | null, customerId: string, note: string | null }) => void
  onUpdate: (id: string, input: { brandKey: string | null, note: string | null }) => void
  onRemove: (id: string) => void
  onRetry: () => void
}

/** Presentational part (static markup in the tests). */
export function ExcludedAccountsView({
  data,
  status,
  error,
  busy,
  message,
  matches,
  searching,
  onSearch,
  onAdd,
  onUpdate,
  onRemove,
  onRetry,
}: ExcludedAccountsViewProps) {
  const [scope, setScope] = useState<Scope>('brand')
  const [brandKey, setBrandKey] = useState('')
  const [text, setText] = useState('')
  const [picked, setPicked] = useState<ExcludedCustomerMatch | null>(null)
  const [note, setNote] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [editNote, setEditNote] = useState('')
  const [editScope, setEditScope] = useState<Scope>('brand')
  const [editBrand, setEditBrand] = useState('')
  const [confirming, setConfirming] = useState<string | null>(null)
  const brands = data?.brands ?? []
  const effectiveBrand = scope === 'brand' ? brandKey : null
  const canSearch = text.trim().length >= (data?.limits.searchMinimum ?? 2) && !searching
  const canAdd = picked !== null && (scope === 'all' || brandKey !== '') && !busy

  const startEdit = (account: ExcludedAccount) => {
    setEditing(account.id)
    setEditNote(account.note ?? '')
    setEditScope(account.scope)
    setEditBrand(account.brandKey ?? '')
  }

  return (
    <div data-excluded-accounts="true" className="space-y-6">
      <AtlasCard>
        <h2 className="text-base font-semibold text-slate-950">
          Cuentas excluidas
        </h2>

        <p className="mt-1 max-w-3xl text-sm text-slate-600">
          {EXCLUDED_ACCOUNTS_NOTE}
        </p>

        <p className="mt-3 text-sm font-medium text-slate-700">
          Una cuenta excluida deja de contarse en:
        </p>

        <ul data-excluded-effect="true" className="mt-1 list-disc pl-5 text-sm text-slate-600">
          {EXCLUDED_ACCOUNTS_EFFECT.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </AtlasCard>

      <MyDayBlock
        title="Agregar una cuenta"
        status="ready"
      >
        <form
          data-excluded-form="true"
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault()

            if (canAdd && picked) {
              onAdd({ brandKey: effectiveBrand, customerId: picked.customerId, note: note.trim() === '' ? null : note.trim() })
            }
          }}
        >
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
              Aplica a
              <select
                value={scope}
                onChange={(event) => setScope(event.target.value as Scope)}
                className={FIELD}
              >
                <option value="brand">Una marca (fabricante)</option>
                <option value="all">Todas las marcas (cuenta genérica)</option>
              </select>
            </label>

            {scope === 'brand' ? (
              <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
                Marca
                <select
                  value={brandKey}
                  onChange={(event) => setBrandKey(event.target.value)}
                  className={FIELD}
                >
                  <option value="">Elige una marca</option>
                  {brands.map((brand) => (
                    <option key={brand.brandKey} value={brand.brandKey}>{brand.brandLabel}</option>
                  ))}
                </select>
              </label>
            ) : null}

            <label className="flex min-w-[240px] flex-1 flex-col gap-1 text-xs font-medium text-slate-500">
              Buscar al cliente por clave o nombre
              <input
                type="text"
                value={text}
                placeholder="Por ejemplo: BELDEN INC o 001000"
                onChange={(event) => { setText(event.target.value); setPicked(null) }}
                className={FIELD}
              />
            </label>

            <button
              type="button"
              disabled={!canSearch}
              onClick={() => onSearch(text.trim(), effectiveBrand || null)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {searching ? 'Buscando…' : 'Buscar'}
            </button>
          </div>

          {matches !== null ? (
            <div data-excluded-matches="true" className="rounded-xl border border-slate-200">
              {matches.length === 0 ? (
                <p className="px-3 py-2 text-sm text-slate-500">
                  No se encontró ningún cliente con ventas.
                </p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {matches.map((match) => (
                    <li key={match.customerId} data-excluded-match={match.customerId} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                      <span className="font-medium text-slate-900">{match.customerName ?? '—'}</span>
                      <span className="text-slate-500">{match.customerId}</span>
                      <span className="tabular-nums text-slate-500">Ventas {formatMoney(match.revenue)}</span>
                      <span className="text-slate-500">Marcas: {match.brands.length > 0 ? match.brands.join(', ') : '—'}</span>
                      <button
                        type="button"
                        onClick={() => setPicked(match)}
                        className={`ml-auto rounded-lg px-3 py-1 text-xs font-semibold ${picked?.customerId === match.customerId ? 'bg-emerald-600 text-white' : 'border border-slate-200 text-slate-700 hover:bg-slate-50'}`}
                      >
                        {picked?.customerId === match.customerId ? 'Elegido' : 'Elegir'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}

          <div className="flex flex-wrap items-end gap-3">
            <p data-excluded-picked="true" className="text-sm text-slate-700">
              {picked ? <>Cliente elegido: <strong>{picked.customerName ?? picked.customerId}</strong> ({picked.customerId})</> : 'Elige un cliente de la búsqueda.'}
            </p>

            <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-xs font-medium text-slate-500">
              Nota (opcional)
              <input
                type="text"
                value={note}
                maxLength={data?.limits.noteMax ?? 200}
                placeholder="Por ejemplo: venta de mostrador"
                onChange={(event) => setNote(event.target.value)}
                className={FIELD}
              />
            </label>

            <button
              type="submit"
              disabled={!canAdd}
              className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              Agregar
            </button>
          </div>
        </form>
      </MyDayBlock>

      <MyDayBlock
        title="Cuentas excluidas"
        subtitle={data ? `${formatInteger(data.accounts.length)} ${data.accounts.length === 1 ? 'cuenta' : 'cuentas'}` : undefined}
        status={status === 'success' ? (data && data.accounts.length === 0 ? 'empty' : 'ready') : status}
        emptyMessage="Todavía no hay cuentas excluidas: todos los clientes se cuentan."
        errorMessage={error?.message}
        onRetry={onRetry}
        footer={message ? <p data-excluded-message="true" className="text-sm text-slate-700">{message}</p> : null}
      >
        {data ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left text-sm">
              <thead>
                <tr>
                  <th className={HEAD}>Aplica a</th>
                  <th className={HEAD}>Cliente</th>
                  <th className={HEAD}>Nota</th>
                  <th className={HEAD}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {data.accounts.map((account) => (
                  <tr key={account.id} data-excluded-account={account.id}>
                    <td className={CELL}>
                      {editing === account.id ? (
                        <div className="flex flex-col gap-1">
                          <select value={editScope} onChange={(event) => setEditScope(event.target.value as Scope)} className={FIELD}>
                            <option value="brand">Una marca</option>
                            <option value="all">Todas las marcas</option>
                          </select>
                          {editScope === 'brand' ? (
                            <select value={editBrand} onChange={(event) => setEditBrand(event.target.value)} className={FIELD}>
                              <option value="">Elige una marca</option>
                              {brands.map((brand) => (
                                <option key={brand.brandKey} value={brand.brandKey}>{brand.brandLabel}</option>
                              ))}
                            </select>
                          ) : null}
                        </div>
                      ) : (
                        <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${account.scope === 'all' ? 'border-violet-200 bg-violet-50 text-violet-700' : 'border-blue-200 bg-blue-50 text-blue-700'}`}>
                          {account.scope === 'all' ? 'Todas las marcas' : account.brandLabel ?? account.brandKey}
                        </span>
                      )}
                    </td>
                    <td className={CELL}>
                      <span className="font-medium text-slate-900">{account.customerName ?? '—'}</span>
                      <span className="block text-xs text-slate-500">{account.customerId}</span>
                    </td>
                    <td className={CELL}>
                      {editing === account.id ? (
                        <input
                          type="text"
                          value={editNote}
                          maxLength={data.limits.noteMax}
                          onChange={(event) => setEditNote(event.target.value)}
                          className={`${FIELD} w-full`}
                        />
                      ) : (
                        <span className="text-slate-600">{account.note ?? '—'}</span>
                      )}
                    </td>
                    <td className={CELL}>
                      {editing === account.id ? (
                        <span className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={busy || (editScope === 'brand' && editBrand === '')}
                            onClick={() => {
                              onUpdate(account.id, { brandKey: editScope === 'all' ? null : editBrand, note: editNote.trim() === '' ? null : editNote.trim() })
                              setEditing(null)
                            }}
                            className="rounded-lg bg-blue-600 px-2 py-0.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                          >
                            Guardar
                          </button>
                          <button type="button" onClick={() => setEditing(null)} className="text-xs font-medium text-slate-500 hover:underline">
                            Cancelar
                          </button>
                        </span>
                      ) : confirming === account.id ? (
                        <span className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => { setConfirming(null); onRemove(account.id) }}
                            className="rounded-lg bg-rose-600 px-2 py-0.5 text-xs font-semibold text-white hover:bg-rose-700"
                          >
                            Confirmar
                          </button>
                          <button type="button" onClick={() => setConfirming(null)} className="text-xs font-medium text-slate-500 hover:underline">
                            Cancelar
                          </button>
                        </span>
                      ) : (
                        <span className="flex flex-wrap gap-3">
                          <button type="button" disabled={busy} onClick={() => startEdit(account)} className="text-xs font-medium text-blue-700 hover:underline">
                            Editar
                          </button>
                          <button type="button" disabled={busy} onClick={() => setConfirming(account.id)} className="text-xs font-medium text-rose-700 hover:underline">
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

/** Container: loads the accounts and saves, edits or removes them (administrators only). */
export function ExcludedAccountsSettings() {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [matches, setMatches] = useState<ExcludedCustomerMatch[] | null>(null)
  const [searching, setSearching] = useState(false)
  const block = useMyDayBlock<ExcludedAccountsResponse>('excluded-accounts', (signal) => loadExcludedAccounts(signal))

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

  return (
    <ExcludedAccountsView
      data={block.data}
      status={block.status}
      error={block.error}
      busy={busy}
      message={message}
      matches={matches}
      searching={searching}
      onSearch={(text, brandKey) => {
        setSearching(true)
        setMessage(null)
        void searchExcludedCustomers(text, brandKey)
          .then((result) => setMatches(result.customers))
          .catch((error: unknown) => setMessage(error instanceof Error ? error.message : 'No se pudo buscar el cliente.'))
          .finally(() => setSearching(false))
      }}
      onAdd={(input) => {
        void run(async () => {
          await addExcludedAccount(input)
          setMatches(null)

          return 'Cuenta agregada: deja de contarse como cliente por recuperar.'
        })
      }}
      onUpdate={(id, input) => {
        void run(async () => {
          await updateExcludedAccount(id, input)

          return 'Cuenta actualizada.'
        })
      }}
      onRemove={(id) => {
        void run(async () => {
          await removeExcludedAccount(id)

          return 'Cuenta quitada: vuelve a contarse.'
        })
      }}
      onRetry={block.reload}
    />
  )
}
