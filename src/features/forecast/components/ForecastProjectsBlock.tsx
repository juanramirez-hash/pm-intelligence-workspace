// MB-002, block c: the projects 05–06 that enter the close and the 03–04
// opportunity that stays outside it, both ordered by amount.

import {
  useState,
} from 'react'

import {
  ProjectsLink,
} from '../../projects/components/ProjectsLink'

import {
  MyDayBlock,
  MyDayTable,
  TD,
  TD_NUMBER,
  TH,
} from '../../my-day/components/MyDayBlock'

import {
  EMPTY_VALUE,
  formatDate,
  formatInteger,
  formatMoney,
} from '../../my-day/format/myDayFormat'

import type {
  ForecastProject,
  ForecastProjects,
} from '../api/forecastTypes'

import {
  contributionLabel,
  probabilityText,
  stageRuleNote,
} from '../format/forecastFormat'

/** Rows shown before "Ver todos". */
export const PROJECT_ROWS_VISIBLE = 15

function ProjectName({ project }: { project: ForecastProject }) {
  return (
    <>
      <span className="font-medium text-slate-900">{project.projectId}</span>
      {project.name ? <span className="block max-w-[260px] truncate text-xs text-slate-500" title={project.name}>{project.name}</span> : null}
    </>
  )
}

function ShowAll({
  total,
  expanded,
  onToggle,
}: {
  total: number
  expanded: boolean
  onToggle: () => void
}) {
  if (total <= PROJECT_ROWS_VISIBLE) {
    return null
  }

  return (
    <button
      type="button"
      onClick={onToggle}
      className="mt-3 rounded-lg border border-slate-200 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
    >
      {expanded ? 'Ver menos' : `Ver los ${formatInteger(total)} proyectos`}
    </button>
  )
}

function IncludedProjects({
  rows,
  showBrand,
  totals,
  stageProbabilities,
  projectsHref,
}: {
  rows: ForecastProject[]
  showBrand: boolean
  totals: ForecastProjects['totals']
  stageProbabilities?: Record<string, number> | null
  projectsHref?: string | null
}) {
  const [expanded, setExpanded] = useState(false)
  const visible = expanded ? rows : rows.slice(0, PROJECT_ROWS_VISIBLE)

  return (
    <MyDayBlock
      title="Proyectos 05–06 que entran al cierre"
      subtitle={`${formatInteger(totals.included)} ${totals.included === 1 ? 'proyecto suma' : 'proyectos suman'} · ponderado ${formatMoney(totals.weightedMxn)}`}
      note={`Por facturar = monto por cerrar en pesos menos lo ya facturado después de la última carga de proyectos. ${stageRuleNote(stageProbabilities)}`}
      status={rows.length === 0 ? 'empty' : 'ready'}
      emptyMessage="No hay proyectos 05–06 con facturación estimada en el mes."
      toolbar={projectsHref ? <ProjectsLink href={projectsHref} /> : undefined}
    >
      <MyDayTable minWidth="min-w-[960px]">
        <thead>
          <tr>
            <th className={TH}>Proyecto</th>
            {showBrand ? <th className={TH}>Marca</th> : null}
            <th className={TH}>Etapa</th>
            <th className={TH}>Fecha estimada</th>
            <th className={`${TH} text-right`}>Monto por cerrar</th>
            <th className={`${TH} text-right`}>Facturado después de la carga</th>
            <th className={`${TH} text-right`}>Por facturar</th>
            <th className={`${TH} text-right`}>Probabilidad</th>
            <th className={`${TH} text-right`}>Ponderado</th>
            <th className={TH}>Estado</th>
          </tr>
        </thead>

        <tbody>
          {visible.map((project) => (
            <tr key={project.projectId} data-forecast-project={project.projectId}>
              <td className={TD}><ProjectName project={project} /></td>
              {showBrand ? <td className={TD}>{project.brandLabel ?? 'Sin marca'}</td> : null}
              <td className={TD}>{project.statusLabel ?? project.statusCode}</td>
              <td className={TD}>{project.estimatedBillingDate ? formatDate(project.estimatedBillingDate) : EMPTY_VALUE}</td>
              <td className={TD_NUMBER}>{formatMoney(project.amountMxn)}</td>
              <td className={TD_NUMBER}>{formatMoney(project.billedAfterImportMxn)}</td>
              <td className={TD_NUMBER}>{formatMoney(project.netMxn)}</td>
              <td className={TD_NUMBER}>{probabilityText(project.stageProbability)}</td>
              <td className={TD_NUMBER}>{formatMoney(project.weightedMxn)}</td>
              <td className={`${TD} text-xs ${project.entersClose ? 'text-emerald-700' : 'text-amber-700'}`}>
                {contributionLabel(project.contribution)}
              </td>
            </tr>
          ))}
        </tbody>
      </MyDayTable>

      <ShowAll total={rows.length} expanded={expanded} onToggle={() => setExpanded((value) => !value)} />
    </MyDayBlock>
  )
}

function OpportunityProjects({
  rows,
  showBrand,
  totals,
}: {
  rows: ForecastProject[]
  showBrand: boolean
  totals: ForecastProjects['totals']
}) {
  const [expanded, setExpanded] = useState(false)
  const visible = expanded ? rows : rows.slice(0, PROJECT_ROWS_VISIBLE)

  return (
    <MyDayBlock
      title="Oportunidad 03–04 (fuera del cierre)"
      subtitle={`${formatInteger(totals.opportunityProjects)} ${totals.opportunityProjects === 1 ? 'proyecto' : 'proyectos'} · ${formatMoney(totals.opportunityMxn)}`}
      note="Se muestra el monto y la probabilidad de cierre del archivo; no se suma al cierre del mes."
      status={rows.length === 0 ? 'empty' : 'ready'}
      emptyMessage="No hay proyectos 03–04 con facturación estimada en el mes."
    >
      <MyDayTable minWidth="min-w-[760px]">
        <thead>
          <tr>
            <th className={TH}>Proyecto</th>
            {showBrand ? <th className={TH}>Marca</th> : null}
            <th className={TH}>Etapa</th>
            <th className={TH}>Fecha estimada</th>
            <th className={`${TH} text-right`}>Monto por cerrar</th>
            <th className={`${TH} text-right`}>Probabilidad de cierre</th>
          </tr>
        </thead>

        <tbody>
          {visible.map((project) => (
            <tr key={project.projectId} data-forecast-opportunity={project.projectId}>
              <td className={TD}><ProjectName project={project} /></td>
              {showBrand ? <td className={TD}>{project.brandLabel ?? 'Sin marca'}</td> : null}
              <td className={TD}>{project.statusLabel ?? project.statusCode}</td>
              <td className={TD}>{project.estimatedBillingDate ? formatDate(project.estimatedBillingDate) : EMPTY_VALUE}</td>
              <td className={TD_NUMBER}>{formatMoney(project.amountMxn)}</td>
              <td className={TD_NUMBER}>{probabilityText(project.closingProbability)}</td>
            </tr>
          ))}
        </tbody>
      </MyDayTable>

      <ShowAll total={rows.length} expanded={expanded} onToggle={() => setExpanded((value) => !value)} />
    </MyDayBlock>
  )
}

export function ForecastProjectsBlock({
  projects,
  showBrand,
  stageProbabilities,
  projectsHref,
}: {
  projects: ForecastProjects
  stageProbabilities?: Record<string, number> | null
  // The page of all the brands shows the brand of each project.
  showBrand: boolean
  // PRJ-001B: "Ver proyectos del mes" (the month, the view or the brand of the screen).
  projectsHref?: string | null
}) {
  return (
    <div data-forecast-projects="true" className="flex flex-col gap-6">
      <IncludedProjects rows={projects.included} showBrand={showBrand} totals={projects.totals} stageProbabilities={stageProbabilities} projectsHref={projectsHref} />
      <OpportunityProjects rows={projects.opportunity} showBrand={showBrand} totals={projects.totals} />
    </div>
  )
}
