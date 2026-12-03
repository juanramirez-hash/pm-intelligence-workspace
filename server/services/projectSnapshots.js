// PRJ-001A: the history of the projects (table project_snapshots, migration 046), from the day it was deployed.
//
// What is followed: the stage, the billing date, the close date, the amount to close, the invoiced amount, the
// currency and the primary brand. When a projects load finishes, a project gets a new row ONLY if one of those is
// different from its latest row (or it has none: its first appearance is its baseline). Only the changes are kept.
//
// The insert runs in the SAME transaction as the load (projectChunkImportService.js): it either all happens or nothing.

/** The columns of a project that the history follows (the names of project_import_staging and project_snapshots). */
export const SNAPSHOT_FIELDS = Object.freeze([
  'status_code',
  'estimated_billing_date',
  'estimated_close_date',
  'amount_to_close',
  'invoiced_amount',
  'currency',
  'primary_brand',
])

const list = (alias) => SNAPSHOT_FIELDS.map((field) => `${alias}.${field}`).join(', ')

/**
 * $1 = the import. One row per project of the file that is new or has a changed tracked field, against the latest
 * snapshot of the project (a project without one has prev.id NULL: its baseline).
 */
export const INSERT_SNAPSHOTS_SQL = `
  INSERT INTO project_snapshots (
    import_id, internal_id, project_id, ${SNAPSHOT_FIELDS.join(', ')}
  )
  SELECT s.import_id, s.internal_id, s.project_id, ${list('s')}
    FROM project_import_staging s
    LEFT JOIN LATERAL (
      SELECT x.id, ${list('x')}
        FROM project_snapshots x
       WHERE x.internal_id = s.internal_id
       ORDER BY x.captured_at DESC, x.id DESC
       LIMIT 1) prev ON TRUE
   WHERE s.import_id = $1
     AND (prev.id IS NULL
          OR ROW(${list('s')}) IS DISTINCT FROM ROW(${list('prev')}))
  ON CONFLICT (import_id, internal_id) DO NOTHING`

/** Records the changes of the load; answers how many rows it wrote. */
export async function recordProjectSnapshots(client, importId) {
  const result = await client.query(INSERT_SNAPSHOTS_SQL, [importId])

  return result.rowCount ?? 0
}
