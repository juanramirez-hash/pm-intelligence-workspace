// PR-001C: "Calidad de producto" as a presentational view, with the design of the screen it replaces (Atlas cards): the gate with its
// thresholds SHOWN, the 4 indicators, the cards of coverage (saying which ones are not exclusive) and the paged table of exceptions with the
// cause filter, the total and the Excel. The page (ProductIdentityQualityPage) owns the state and the call; the tests render this view with
// sample answers. Everything comes from GET /api/data-quality/products: the screen calculates and repeats no rule.

import {
  AlertTriangle,
  CheckCircle2,
  CircleX,
  Database,
  PackageSearch,
  Rows3,
  ShieldCheck,
} from 'lucide-react'

import {
  AtlasCard,
} from '../../../atlas/components/AtlasCard'

import {
  PageHeader,
} from '../../../atlas/layout/PageHeader'

import {
  SectionHeader,
} from '../../../atlas/layout/SectionHeader'

import {
  ListExportButton,
} from '../../brands/components/ListExportButton'

import type {
  ListExportKind,
} from '../../brands/export/exportBrandList'

import {
  Pager,
} from '../../my-day/components/MyDayBlock'

import type {
  QualityExportResponse,
  QualityReason,
  QualityResponse,
} from '../api/qualityTypes'

import {
  downloadQuality,
} from '../export/exportQuality'

import {
  CARD_TONES,
  GATE_LABELS,
  GATE_TONES,
  NON_EXCLUSIVE_TAG,
  NO_SALES_MESSAGE,
  QUALITY_PAGE_SIZE,
  formatCoverage,
  formatCurrency,
  formatInteger,
  gateRuleLines,
  rangeText,
} from '../format/qualityFormat'

export interface QualityCall {
  status: 'loading' | 'error' | 'success'
  data: QualityResponse | null
  error: Error | null
  onRetry: () => void
}

export interface QualityViewProps {
  call: QualityCall
  reason: QualityReason | ''
  offset: number
  onReasonChange: (reason: QualityReason | '') => void
  onOffsetChange: (offset: number) => void
  // The call of the server for the filter that is active when the user clicks "Descargar Excel".
  loadExport: () => Promise<QualityExportResponse>
  // Injectable for the tests: the writer of the file.
  writeExport?: (kind: ListExportKind, response: QualityExportResponse) => Promise<{ fileName: string, rows: number }>
}

function MetricCard({ label, value, description, icon }: { label: string, value: string, description: string, icon: React.ReactNode }) {
  return (
    <AtlasCard className="p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">{label}</p>
          <p className="mt-3 text-3xl font-bold text-slate-950">{value}</p>
          <p className="mt-2 text-sm text-slate-500">{description}</p>
        </div>
        <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-slate-100 text-slate-600">
          {icon}
        </div>
      </div>
    </AtlasCard>
  )
}

const Header = () => (
  <PageHeader
    eyebrow="Administración"
    title="Calidad de producto"
    description="Valida la vinculación entre ventas y Product Master: cobertura por filas y por valor y excepciones clasificadas."
  />
)

export function QualityView({ call, reason, offset, onReasonChange, onOffsetChange, loadExport, writeExport }: QualityViewProps) {
  const data = call.data

  if (call.status === 'error' && !data) {
    return (
      <div className="space-y-8" data-quality-state="error">
        <Header />
        <AtlasCard className="p-8 text-center">
          <CircleX className="mx-auto text-red-400" size={34} />
          <h2 className="mt-4 text-xl font-semibold text-slate-950">No se pudo cargar el diagnóstico</h2>
          <p role="alert" className="mx-auto mt-2 max-w-2xl text-sm text-slate-500">{call.error?.message}</p>
          <button
            type="button"
            onClick={call.onRetry}
            className="mt-5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Reintentar
          </button>
        </AtlasCard>
      </div>
    )
  }

  if (!data) {
    return (
      <div className="space-y-8" data-quality-state="loading">
        <Header />
        <p data-quality-loading="true" className="text-sm text-slate-500">
          Calculando la conciliación de todas las ventas con el Product Master en el servidor: puede tardar unos segundos.
        </p>
      </div>
    )
  }

  if (data.reason === 'no-sales-data' || data.totals.rows === 0) {
    return (
      <div className="space-y-8" data-quality-state="empty">
        <Header />
        <AtlasCard className="p-8 text-center">
          <Database className="mx-auto text-slate-400" size={34} />
          <h2 className="mt-4 text-xl font-semibold text-slate-950">Diagnóstico no disponible</h2>
          <p className="mx-auto mt-2 max-w-2xl text-sm text-slate-500">{NO_SALES_MESSAGE}</p>
        </AtlasCard>
      </div>
    )
  }

  const StatusIcon = data.status === 'passed' ? CheckCircle2 : data.status === 'warning' ? AlertTriangle : CircleX
  const page = data.exceptions
  const cards = data.cards

  return (
    <div className="space-y-8" data-quality-state="ready">
      <Header />

      <AtlasCard className={`border p-6 ${GATE_TONES[data.status]}`} >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <StatusIcon size={30} />
            <div>
              <p className="text-sm font-semibold uppercase tracking-wider">Estado de entrada a Inventory Workspace</p>
              <h2 data-quality-gate={data.status} className="mt-1 text-2xl font-bold">{GATE_LABELS[data.status]}</h2>
            </div>
          </div>
        </div>

        <ul data-quality-thresholds="true" className="mt-4 grid gap-1 text-sm sm:grid-cols-3">
          {gateRuleLines(data.rules).map((line) => (
            <li key={line.status} data-quality-threshold={line.status} className={line.status === data.status ? 'font-semibold' : 'opacity-80'}>
              <strong>{line.label}:</strong> {line.text}
            </li>
          ))}
        </ul>
      </AtlasCard>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4" data-quality-kpis="true">
        <MetricCard
          label="Cobertura por filas"
          value={formatCoverage(data.kpis.rowCoverage)}
          description={`Name ${formatCoverage(data.coverage.nameRows)} · ${formatInteger(data.totals.matchedRows)} de ${formatInteger(data.totals.rows)} filas`}
          icon={<Rows3 size={21} />}
        />
        <MetricCard
          label="Cobertura por valor"
          value={formatCoverage(data.kpis.valueCoverage)}
          description={`Name ${formatCoverage(data.coverage.nameValue)} · ${formatCurrency(data.totals.matchedValue)} de ${formatCurrency(data.totals.value)}`}
          icon={<ShieldCheck size={21} />}
        />
        <MetricCard
          label="Product Master"
          value={formatInteger(data.kpis.catalogProducts)}
          description="Productos disponibles para conciliación"
          icon={<PackageSearch size={21} />}
        />
        <MetricCard
          label="Excepciones"
          value={formatInteger(data.kpis.exceptionRows)}
          description={`${formatInteger(data.kpis.exceptionGroups)} excepciones · ${formatInteger(data.kpis.attributeWarningGroups)} advertencias`}
          icon={<AlertTriangle size={21} />}
        />
      </div>

      <AtlasCard className="p-6">
        <SectionHeader
          title="Cobertura de conciliación"
          description={`${data.notes.value} Las tarjetas marcadas "${NON_EXCLUSIVE_TAG}" se traslapan con otras: "Por Name" incluye "Histórico por Name" y "Advertencias".`}
        />
        <div data-quality-cards="true" className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
          {cards.map((card) => {
            const tone = CARD_TONES[card.id] ?? CARD_TONES.by_name!

            return (
              <div key={card.id} data-quality-card={card.id} data-quality-exclusive={card.exclusive ? 'true' : 'false'} className={`rounded-2xl p-5 ${tone.box}`}>
                <p className={`text-xs font-semibold uppercase tracking-wider ${tone.label}`}>
                  {card.label}
                  {!card.exclusive ? (
                    <span data-quality-non-exclusive="true" className="ml-2 rounded-full border border-current px-1.5 py-0.5 text-[10px] normal-case tracking-normal">
                      {NON_EXCLUSIVE_TAG}
                    </span>
                  ) : null}
                </p>
                <p className={`mt-2 text-2xl font-bold ${tone.value}`}>{formatInteger(card.rows)} filas</p>
                <p className={`mt-1 text-sm ${tone.note}`}>{formatCurrency(card.value)}</p>
                <p className={`mt-2 text-xs ${tone.note}`}>{card.note}</p>
              </div>
            )
          })}
        </div>
      </AtlasCard>

      <AtlasCard className="overflow-hidden">
        <div className="flex flex-wrap items-end justify-between gap-4 p-6">
          <SectionHeader title="Excepciones priorizadas" description={data.notes.exceptions} />

          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
              Causa
              <select
                value={reason}
                data-quality-reason-filter="true"
                onChange={(event) => onReasonChange(event.target.value as QualityReason | '')}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm"
              >
                <option value="">Todas las causas</option>
                {data.reasons
                  .filter((item) => item.status !== 'matched' || item.reason === 'matched_by_name_with_attribute_warning')
                  .map((item) => (
                    <option key={item.reason} value={item.reason}>{item.label}</option>
                  ))}
              </select>
            </label>

            <ListExportButton<QualityExportResponse>
              kind="excepciones"
              load={loadExport}
              costHidden={data.costHidden}
              write={writeExport ?? downloadQuality}
            />
          </div>
        </div>

        <p data-quality-range="true" className="px-6 pb-3 text-sm text-slate-600">{rangeText(page)}</p>

        <div className="overflow-x-auto">
          <table data-quality-exceptions="true" className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-3">Causa</th>
                <th className="px-5 py-3">Name / código</th>
                <th className="px-5 py-3">Marca / modelo</th>
                <th className="px-5 py-3 text-right">Filas</th>
                <th className="px-5 py-3 text-right">Valor</th>
                <th className="px-5 py-3">Candidatos</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {page.rows.map((issue) => (
                <tr key={issue.id} data-quality-exception={issue.reason}>
                  <td className="px-5 py-4 font-medium text-slate-900">
                    {data.rules.reasons.find((item) => item.reason === issue.reason)?.label ?? issue.reason}
                    {issue.attributeWarnings.length > 0 ? (
                      <span className="block text-xs font-normal text-violet-700">
                        {issue.attributeWarnings.map((warning) => (warning === 'brand_mismatch' ? 'Marca distinta a la del maestro' : 'Modelo distinto al del maestro')).join(' · ')}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-5 py-4 text-slate-700">
                    <div>{issue.nameKey ?? 'Sin Name'}</div>
                    <div className="text-xs text-slate-400">{issue.codeKey ?? 'Sin código alterno'}</div>
                  </td>
                  <td className="px-5 py-4 text-slate-700">
                    <div>{issue.brandKey ?? 'Sin marca'}</div>
                    <div className="text-xs text-slate-400">{issue.modelKey ?? 'Sin modelo'}</div>
                  </td>
                  <td className="px-5 py-4 text-right text-slate-700">{formatInteger(issue.rows)}</td>
                  <td className="px-5 py-4 text-right font-semibold text-slate-900">{formatCurrency(issue.value)}</td>
                  <td className="px-5 py-4 text-xs text-slate-500">{issue.candidateNames.join(', ') || issue.candidateCodes.join(', ') || 'Sin candidatos'}</td>
                </tr>
              ))}
              {page.rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-sm text-slate-500">No hay excepciones con este filtro.</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        {page.hasMore || offset > 0 ? (
          <div className="p-4">
            <Pager offset={offset} limit={QUALITY_PAGE_SIZE} total={page.total} hasMore={page.hasMore} onChange={onOffsetChange} />
          </div>
        ) : null}
      </AtlasCard>
    </div>
  )
}
