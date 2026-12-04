// CU-001B-HOTFIX1: the ONE "Descargar Excel" button of the tabs Clientes and Productos of the brand page. It asks the
// server for every row of the ACTIVE filter (not only the visible page) and writes the file; it says how many rows
// it wrote, warns when the list was cut at the maximum and, without cost access, that the profit is not in the file.

import {
  useState,
} from 'react'

import {
  Download,
} from 'lucide-react'

import {
  formatInteger,
} from '../../my-day/format/myDayFormat'

import type {
  BrandListExportResponse,
} from '../api/brandsTypes'

import {
  LIST_EXPORT_COST_NOTE,
  downloadBrandList,
  listTruncatedNotice,
  runListExport,
  type ListExportKind,
  type ListExportPayload,
} from '../export/exportBrandList'

type ExportState =
  | { status: 'idle' }
  | { status: 'working' }
  | { status: 'done', fileName: string, rows: number, truncated: boolean, maxRows: number | undefined }
  | { status: 'error', message: string }

const NOUNS: Record<ListExportKind, [one: string, many: string]> = {
  clientes: ['cliente', 'clientes'],
  productos: ['producto', 'productos'],
  proyectos: ['proyecto', 'proyectos'],
  excepciones: ['excepción', 'excepciones'],
}

export function ListExportButton<T extends ListExportPayload = BrandListExportResponse>({
  kind,
  load,
  costHidden = false,
  write,
}: {
  kind: ListExportKind
  // The call of the server for the filter that is active when the user clicks (a new one per filter).
  load: () => Promise<T>
  costHidden?: boolean
  // The writer of the file (the browser writes it with SheetJS); injectable for the tests. Without it, the one of the
  // brand lists. The project analysis passes its own.
  write?: (kind: ListExportKind, response: T) => Promise<{ fileName: string, rows: number }>
}) {
  const [state, setState] = useState<ExportState>({ status: 'idle' })

  const run = async () => {
    setState({ status: 'working' })
    setState(await runListExport<T>(kind, load, write ?? (downloadBrandList as unknown as NonNullable<typeof write>)))
  }

  const [one, many] = NOUNS[kind]

  return (
    <div data-list-export={kind} className="flex flex-col items-end gap-1">
      <button
        type="button"
        data-list-export-button="true"
        disabled={state.status === 'working'}
        onClick={() => { void run() }}
        className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50"
      >
        <Download aria-hidden="true" size={15} />
        {state.status === 'working' ? 'Preparando…' : 'Descargar Excel'}
      </button>

      {costHidden ? <p className="text-xs text-slate-500">{LIST_EXPORT_COST_NOTE}</p> : null}

      {state.status === 'done' ? (
        <p data-list-export-result="true" className="text-xs text-slate-600">
          {state.fileName} · {formatInteger(state.rows)} {state.rows === 1 ? one : many}
        </p>
      ) : null}

      {state.status === 'done' && state.truncated ? (
        <p data-list-export-truncated="true" className="max-w-sm text-right text-xs font-medium text-amber-700">
          {listTruncatedNotice(state.maxRows)}
        </p>
      ) : null}

      {state.status === 'error' ? <p className="text-xs text-rose-700">{state.message}</p> : null}
    </div>
  )
}
