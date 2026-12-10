import { useEffect, useRef, useState } from 'react'

import { AtlasCard } from '../../../atlas/components/AtlasCard'
import { SectionHeader } from '../../../atlas/layout/SectionHeader'
import { inventoryValueImportPlugin } from '../importers/inventory-value/inventoryValuePlugin'
import {
  acceptedSpreadsheetFormats,
  parseSpreadsheetFile,
  parseSpreadsheetSheet,
} from '../parsers/spreadsheetParser'
import {
  fetchLatestInventoryValueLoad,
  prepareInventoryValueFile,
  todayIsoDate,
  uploadInventoryValue,
  type InventoryValueLatestLoad,
  type InventoryValueServerSummary,
  type PreparedInventoryValueFile,
} from '../services/inventoryValueUploadService'

const money = new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'MXN',
  maximumFractionDigits: 0,
})

function SummaryBlock({ summary }: { summary: InventoryValueServerSummary }) {
  return (
    <div className="mt-4 grid gap-3 sm:grid-cols-2">
      <div className="rounded-2xl bg-slate-50 p-4">
        <p className="text-xs text-slate-500">Σ Total Value (MXN)</p>
        <p className="mt-1 text-xl font-semibold text-slate-950">{money.format(summary.totalValueMxn)}</p>
        <p className="mt-1 text-xs text-slate-500">{summary.rowCount} artículos</p>
      </div>

      <div className="rounded-2xl bg-slate-50 p-4">
        <p className="text-xs text-slate-500">AGING al corte {summary.snapshotDate}</p>
        <p className="mt-1 text-xl font-semibold text-slate-950">{money.format(summary.agingValueMxn)}</p>
        <p className="mt-1 text-xs text-slate-500">
          {summary.agingRowCount} artículos con existencia, última compra al {summary.agingThreshold} o antes (o sin compra)
        </p>
      </div>
    </div>
  )
}

export function InventoryValueImportCard() {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [snapshotDate, setSnapshotDate] = useState(todayIsoDate())
  const [fileName, setFileName] = useState('')
  const [prepared, setPrepared] = useState<PreparedInventoryValueFile | null>(null)
  const [isReading, setIsReading] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<InventoryValueServerSummary | null>(null)
  const [latest, setLatest] = useState<InventoryValueLatestLoad | null>(null)

  useEffect(() => {
    fetchLatestInventoryValueLoad()
      .then(setLatest)
      .catch(() => setLatest(null))
  }, [result])

  async function handleFile(file: File) {
    setError(null)
    setResult(null)
    setPrepared(null)
    setFileName(file.name)
    setIsReading(true)

    try {
      const spreadsheet = await parseSpreadsheetFile(file)
      const sheetName = spreadsheet.sheetNames[0]

      if (!sheetName) {
        throw new Error('El archivo no contiene hojas disponibles.')
      }

      const sheet = parseSpreadsheetSheet(spreadsheet.workbook, sheetName)

      setPrepared(prepareInventoryValueFile(sheet.rows, inventoryValueImportPlugin.extractHeaders(sheet.rows)))
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : 'No fue posible leer el archivo.')
    } finally {
      setIsReading(false)
    }
  }

  async function handleUpload() {
    if (!prepared?.valid || !prepared.summary) {
      return
    }

    setError(null)
    setIsUploading(true)

    try {
      setResult(
        await uploadInventoryValue({
          fileName,
          snapshotDate,
          rows: prepared.rows,
          ignoredRows: prepared.summary.ignoredRows,
        }),
      )
      setPrepared(null)
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : 'No fue posible cargar el archivo.')
    } finally {
      setIsUploading(false)
    }
  }

  const canUpload = Boolean(prepared?.valid) && snapshotDate !== '' && !isUploading

  return (
    <AtlasCard className="p-6">
      <SectionHeader
        title="Valor de inventario (NetSuite)"
        description='Reporte "TS - Valor del inventario PM Detalle". Total Value es MXN. Se guarda una foto por cada carga.'
      />

      {latest ? (
        <p className="mt-3 text-sm text-slate-500">
          Última carga: corte {latest.snapshotDate} · {latest.fileName}
          {latest.summary ? ` · ${money.format(latest.summary.totalValueMxn)}` : ''}
        </p>
      ) : (
        <p className="mt-3 text-sm text-slate-500">Aún no hay cargas de valor de inventario.</p>
      )}

      <div className="mt-4 flex flex-wrap items-end gap-4">
        <label className="text-sm font-medium text-slate-700">
          Fecha del corte
          <input
            type="date"
            required
            value={snapshotDate}
            onChange={(event) => setSnapshotDate(event.target.value)}
            className="mt-1 block rounded-xl border border-slate-200 px-3 py-2 text-sm"
          />
        </label>

        <input
          ref={inputRef}
          type="file"
          accept={acceptedSpreadsheetFormats}
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0]

            if (file) {
              void handleFile(file)
            }

            event.target.value = ''
          }}
        />

        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={isReading || isUploading}
          className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 disabled:opacity-50"
        >
          {isReading ? 'Leyendo archivo…' : 'Seleccionar archivo'}
        </button>

        <button
          type="button"
          onClick={() => void handleUpload()}
          disabled={!canUpload}
          className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {isUploading ? 'Cargando…' : 'Cargar'}
        </button>
      </div>

      {snapshotDate === '' ? (
        <p className="mt-2 text-sm text-amber-700">La fecha del corte es obligatoria.</p>
      ) : null}

      {error ? <p className="mt-4 text-sm text-red-600">{error}</p> : null}

      {prepared ? (
        <div className="mt-4 space-y-2 text-sm">
          <p className="font-medium text-slate-800">
            {fileName}
            {prepared.summary ? ` · ${prepared.summary.processedRows} artículos · Σ Total Value ${money.format(prepared.summary.totalValueMxn)}` : ''}
          </p>

          {prepared.errors.map((message) => (
            <p key={message} className="text-red-600">{message}</p>
          ))}

          {prepared.warnings.map((message) => (
            <p key={message} className="text-amber-700">{message}</p>
          ))}
        </div>
      ) : null}

      {result ? (
        <div className="mt-4">
          <p className="text-sm font-medium text-emerald-700">Carga completada.</p>
          <SummaryBlock summary={result} />
        </div>
      ) : null}
    </AtlasCard>
  )
}
