// MB-004: block "Clientes que impulsan la venta" of the brand Inteligencia. Who
// grew in the period, what kind of customer it is (Nuevo, Recuperado,
// Recurrente, Ocasional) and whether to follow it up or treat it as a one-off
// sale; and the products that grew, with the customers that raised them. The
// whole list is the filter "Impulsan" of the Clientes tab. Presentational: the
// data and the download come from the page.

import {
  useState,
} from 'react'

import {
  Download,
} from 'lucide-react'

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
  EMPTY_VALUE,
  formatInteger,
  formatMoney,
} from '../../my-day/format/myDayFormat'

import type {
  DriverAction,
  DriverCustomer,
  DriverCustomerProduct,
  DriverProduct,
  DriversBlockData,
  InsightSignal,
} from '../api/insightsTypes'

import {
  DRIVERS_NOTE,
  DRIVERS_NOT_EVALUABLE,
  DRIVERS_TITLE,
  DRIVER_ACTION_CLASSES,
  DRIVER_ACTION_HINTS,
  DRIVER_ACTION_LABELS,
  DRIVER_ACTION_ORDER,
  DRIVER_READING_CLASSES,
  customerLink,
  newOrRecoveredText,
  projectsText,
  topShareText,
} from '../format/driversFormat'

import {
  productLabel,
  signedPercentText,
} from '../format/insightsFormat'

// The cells of MyDayTable never wrap (whitespace-nowrap); these columns must.
const TD_WRAP = TD.replace('whitespace-nowrap', 'whitespace-normal')

/** The top products of a customer, one per line: key · model and its growth. */
export function DriverProductsList({ products }: { products: DriverCustomerProduct[] | null | undefined }) {
  if (!products || products.length === 0) {
    return <span>{EMPTY_VALUE}</span>
  }

  return (
    <ul data-driver-products="true" className="flex flex-col gap-0.5">
      {products.map((item) => (
        <li key={item.itemKey} className="flex justify-between gap-3">
          <span className="break-words">{productLabel(item.itemCode, item.model)}</span>
          <span className="whitespace-nowrap tabular-nums text-slate-500">{formatMoney(item.growth)}</span>
        </li>
      ))}
    </ul>
  )
}

export function ActionBadge({ action, label }: { action: DriverAction, label?: string }) {
  return (
    <span
      data-driver-action={action}
      className={`inline-block whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold ${DRIVER_ACTION_CLASSES[action]}`}
    >
      {label ?? DRIVER_ACTION_LABELS[action]}
    </span>
  )
}

function ActionSummary({ byAction }: { byAction: NonNullable<DriversBlockData['customers']>['byAction'] }) {
  return (
    <div data-driver-summary="true" className="grid gap-2 sm:grid-cols-3">
      {DRIVER_ACTION_ORDER.map((action) => (
        <div key={action} data-driver-summary-action={action} className={`rounded-xl border px-3 py-2 ${DRIVER_ACTION_CLASSES[action]}`}>
          <p className="text-xs font-semibold uppercase tracking-wide">{DRIVER_ACTION_LABELS[action]}</p>
          <p className="text-lg font-semibold tabular-nums">
            {formatInteger(byAction[action].count)} {byAction[action].count === 1 ? 'cliente' : 'clientes'}
          </p>
          <p className="text-xs tabular-nums">
            {formatMoney(byAction[action].amount)} · {DRIVER_ACTION_HINTS[action]}
          </p>
        </div>
      ))}
    </div>
  )
}

export function DriverCustomersTable({ rows, brandKey }: { rows: DriverCustomer[], brandKey: string }) {
  return (
    <MyDayTable minWidth="min-w-[1080px]">
      <thead>
        <tr>
          <th className={TH}>Cliente</th>
          <th className={`${TH} text-right`}>Crecimiento</th>
          <th className={TH}>Perfil</th>
          <th className={TH}>Tipo de venta</th>
          <th className={TH}>Productos que subieron</th>
          <th className={TH}>Acción</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.customerId} data-driver-customer={row.customerId}>
            <td className={`${TD_WRAP} min-w-[200px] max-w-[260px] font-medium text-slate-900`}>
              <Link to={customerLink(row.customerId, brandKey)} className="text-blue-700 hover:underline">
                {row.customerName ?? row.customerId}
              </Link>
            </td>
            <td className={`${TD_NUMBER} font-semibold text-slate-900`}>{formatMoney(row.growth)}</td>
            <td className={`${TD_WRAP} min-w-[170px] max-w-[220px]`}>
              <span className="font-medium text-slate-800">{row.profileLabel}</span>
              <span className="block text-xs text-slate-500">{row.reason}</span>
            </td>
            <td className={`${TD_WRAP} min-w-[130px]`}>
              {row.saleTypeLabel}
              <span className="block text-xs text-slate-500">
                {formatInteger(row.documents)} {row.documents === 1 ? 'factura' : 'facturas'}
                {row.projects.length > 0 ? ` · ${projectsText(row.projects)}` : ''}
              </span>
            </td>
            <td className={`${TD_WRAP} min-w-[280px] max-w-[360px] text-xs`}><DriverProductsList products={row.products} /></td>
            <td className={TD}><ActionBadge action={row.action} label={row.actionLabel} /></td>
          </tr>
        ))}
      </tbody>
    </MyDayTable>
  )
}

export function DriverProductsTable({ rows }: { rows: DriverProduct[] }) {
  return (
    <MyDayTable minWidth="min-w-[980px]">
      <thead>
        <tr>
          <th className={TH}>Producto</th>
          <th className={`${TH} text-right`}>Crecimiento</th>
          <th className={`${TH} text-right`}>%</th>
          <th className={`${TH} text-right`}>Clientes que lo suben</th>
          <th className={`${TH} text-right`}>Nuevos / Recuperados</th>
          <th className={`${TH} text-right`}>Recurrentes</th>
          <th className={`${TH} text-right`}>Con proyecto</th>
          <th className={`${TH} text-right`}>Peso del cliente #1</th>
          <th className={TH}>Lectura</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.itemKey} data-driver-product={row.itemKey}>
            <td className={`${TD_WRAP} min-w-[240px] max-w-[320px] font-medium text-slate-900`}>
              {productLabel(row.itemCode, row.model)}
              {row.topCustomers.length > 0 ? (
                <span className="mt-0.5 block text-xs font-normal text-slate-500">
                  {row.topCustomers.map((item) => `${item.customerName ?? item.customerId} ${topShareText(item.share)}`).join(' · ')}
                </span>
              ) : null}
            </td>
            <td className={`${TD_NUMBER} font-semibold text-slate-900`}>{formatMoney(row.growth)}</td>
            <td className={TD_NUMBER}>{signedPercentText(row.growthPercentage)}</td>
            <td className={TD_NUMBER}>{formatInteger(row.customersUp)}</td>
            <td className={TD_NUMBER}>{newOrRecoveredText(row)}</td>
            <td className={TD_NUMBER}>{formatInteger(row.profiles.recurrent)}</td>
            <td className={TD_NUMBER}>{formatInteger(row.projectCustomers)}</td>
            <td className={TD_NUMBER}>{topShareText(row.topCustomerShare)}</td>
            <td className={TD}>
              {row.reading ? (
                <span
                  data-driver-reading={row.reading}
                  className={`inline-block whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold ${DRIVER_READING_CLASSES[row.reading]}`}
                >
                  {row.readingLabel}
                </span>
              ) : EMPTY_VALUE}
            </td>
          </tr>
        ))}
      </tbody>
    </MyDayTable>
  )
}

type DownloadState =
  | { status: 'idle' }
  | { status: 'working' }
  | { status: 'done', fileName: string, rows: number }
  | { status: 'error', message: string }

/** "Descargar Excel": the whole list of the customers that drive the sales. */
export function DriverDownloadButton({ run }: { run: () => Promise<{ fileName: string, rows: number }> }) {
  const [state, setState] = useState<DownloadState>({ status: 'idle' })

  const start = async () => {
    setState({ status: 'working' })

    try {
      setState({ status: 'done', ...(await run()) })
    } catch (error) {
      setState({ status: 'error', message: error instanceof Error ? error.message : 'No se pudo descargar el Excel.' })
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        data-driver-download="true"
        disabled={state.status === 'working'}
        onClick={() => { void start() }}
        className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50"
      >
        <Download aria-hidden="true" size={15} />
        {state.status === 'working' ? 'Preparando…' : 'Descargar Excel'}
      </button>

      {state.status === 'done' ? (
        <p data-driver-download-result="true" className="text-xs text-slate-600">
          {state.fileName} · {formatInteger(state.rows)} {state.rows === 1 ? 'cliente' : 'clientes'}
        </p>
      ) : null}

      {state.status === 'error' ? <p className="text-xs text-rose-700">{state.message}</p> : null}
    </div>
  )
}

export function DriversBlock({
  drivers,
  brandKey,
  comparisonText,
  linkTo,
  download,
}: {
  drivers: DriversBlockData | null | undefined
  brandKey: string
  // "1 nov 2026 – 30 nov 2026 contra 1 oct 2026 – 31 oct 2026", when known.
  comparisonText?: string | null
  linkTo: (link: InsightSignal['link']) => string
  download?: () => Promise<{ fileName: string, rows: number }>
}) {
  if (!drivers) {
    return null
  }

  if (!drivers.evaluable || !drivers.customers || !drivers.products) {
    return (
      <MyDayBlock title={DRIVERS_TITLE} status="empty" emptyMessage={DRIVERS_NOT_EVALUABLE} />
    )
  }

  const { customers, products } = drivers
  const listedLink = linkTo({ tab: 'clientes', filter: 'impulsan' })
  const more = customers.count - customers.rows.length

  return (
    <MyDayBlock
      title={DRIVERS_TITLE}
      subtitle={customers.count > 0
        ? `${formatInteger(customers.count)} ${customers.count === 1 ? 'cliente sube' : 'clientes suben'} · ${formatMoney(customers.amount)}`
        : undefined}
      sourceLine={comparisonText ?? undefined}
      note={DRIVERS_NOTE}
      status={customers.count === 0 ? 'empty' : 'ready'}
      emptyMessage="Ningún cliente compró más que en el periodo comparable."
      toolbar={customers.count > 0 && download ? <DriverDownloadButton run={download} /> : undefined}
    >
      <div data-drivers-block="true" className="flex flex-col gap-5">
        <ActionSummary byAction={customers.byAction} />

        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-slate-800">
            Principales clientes ({formatInteger(customers.rows.length)})
          </h3>
          {customers.rows.length > 0
            ? <DriverCustomersTable rows={customers.rows} brandKey={brandKey} />
            : <p className="text-sm text-slate-500">Ningún cliente creció $1,000 o más.</p>}
          <p className="text-xs text-slate-500">
            {more > 0 ? `y ${formatInteger(more)} más. ` : ''}
            <Link to={listedLink} data-drivers-link="true" className="font-medium text-blue-700 hover:underline">
              Ver todos en Clientes → Impulsan
            </Link>
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-slate-800">
            Productos que más crecen ({formatInteger(products.rows.length)} de {formatInteger(products.count)})
          </h3>
          {products.rows.length > 0
            ? <DriverProductsTable rows={products.rows} />
            : <p className="text-sm text-slate-500">Ningún producto creció $1,000 o más.</p>}
          <p className="text-xs text-slate-500">
            Tendencia: 3 o más clientes lo suben. Pico de un cliente: uno explica el 70 % o más del crecimiento.
          </p>
        </div>
      </div>
    </MyDayBlock>
  )
}
