// MB-002, block d: one line with what changes the number of the close, and the
// link to Centro de datos to fix it.

import {
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react'

import {
  Link,
} from 'react-router-dom'

import type {
  ForecastQuality,
} from '../api/forecastTypes'

export function ForecastQualityLine({
  quality,
}: {
  quality: ForecastQuality | null | undefined
}) {
  if (!quality) {
    return null
  }

  const Icon = quality.affectsClose ? AlertTriangle : CheckCircle2

  return (
    <p
      data-forecast-quality={quality.affectsClose ? 'warning' : 'ok'}
      className={`flex flex-wrap items-start gap-2 rounded-xl border px-4 py-3 text-sm ${
        quality.affectsClose
          ? 'border-amber-200 bg-amber-50 text-amber-800'
          : 'border-slate-200 bg-white text-slate-600'
      }`}
    >
      <Icon aria-hidden="true" className="mt-0.5 shrink-0" size={16} />

      <span>
        {quality.affectsClose
          ? quality.items.map((item) => item.message).join(' ')
          : 'Calidad de datos: nada afecta el cierre del mes.'}
        {' '}
        <Link to={quality.link.path} className="font-medium underline">
          {quality.link.label}
        </Link>
      </span>
    </p>
  )
}
