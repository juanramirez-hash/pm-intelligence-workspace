// PRJ-001B: "Ver proyectos del mes", the link from the month close (Mi día, Pronóstico, brand page > Pronóstico) to the
// project analysis. The href is built by projectsHref (month, view and brand of the screen that links).

import {
  Link,
} from 'react-router-dom'

import {
  FolderKanban,
} from 'lucide-react'

export const PROJECTS_LINK_LABEL = 'Ver proyectos del mes'

export function ProjectsLink({ href, className = '' }: { href: string, className?: string }) {
  return (
    <Link
      to={href}
      data-projects-link="true"
      className={`inline-flex items-center gap-1.5 text-sm font-medium text-blue-700 hover:underline ${className}`}
    >
      <FolderKanban aria-hidden="true" size={15} />
      {PROJECTS_LINK_LABEL}
    </Link>
  )
}
