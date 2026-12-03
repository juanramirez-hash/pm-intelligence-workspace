// PRJ-001A: the projects of the LATEST completed load of the projects file are the ones that are alive.
//
// A load replaces the rows of the projects that come in the file (projectChunkImportService.js); a project that
// is no longer in the file keeps its last row, with its last stage and date and the import_id of an older load.
// Such a project left the report (billed, cancelled or filtered out): it is not "alive". The month close (the
// pipeline of projects 05-06), the project analysis module and the diagnostic script all read only the projects
// whose import_id is the latest completed one, with this ONE condition.
//
// The order is the one of loadLatestImports (myDayAvailabilityService.js): the latest completion, then the id.

/** SQL scalar: the id of the latest completed projects import (NULL when there is none: nothing is alive). */
export const LATEST_PROJECTS_IMPORT_SQL = `(
  SELECT i.id
    FROM data_imports i
   WHERE i.dataset_type = 'projects' AND i.status = 'completed'
   ORDER BY i.completed_at DESC NULLS LAST, i.id DESC
   LIMIT 1)`

/** The condition on an alias of projects: `p.import_id = <latest import>`. */
export const projectInLatestImportSql = (alias = 'p') => `${alias}.import_id = ${LATEST_PROJECTS_IMPORT_SQL}`

/** The same rule in JS, for the rows the script already read: a project comes from the latest load. */
export const isFromLatestImport = (project, latestImportId) =>
  latestImportId !== null && latestImportId !== undefined && Number(project.importId) === Number(latestImportId)
