BEGIN;

-- 046_project_snapshots.sql
-- PRJ-001A: historial de proyectos DESDE EL DESPLIEGUE (decision de Juan: sin reconstruir hacia atras).
--
-- La carga de proyectos reemplaza la fila de cada proyecto que viene en el archivo (DELETE + INSERT por
-- internal_id) y borra su staging: hoy no queda rastro de que un proyecto cambio de fecha por facturar, de monto por
-- cerrar o de etapa. Esta tabla guarda, por proyecto, una fila cada vez que cambia ALGO de lo que se sigue:
--
--   status_code, estimated_billing_date, estimated_close_date, amount_to_close, invoiced_amount, currency,
--   primary_brand.
--
-- Solo CAMBIOS (no una foto completa por carga): la primera aparicion de un proyecto es su linea base y despues
-- solo se agrega una fila cuando algun campo seguido es distinto de la ultima fila del proyecto. Estimado con los
-- numeros de FW-007 (3,772 proyectos, 308 vivos): una foto completa por carga serian ~3,800 filas semanales
-- (~35 MB al anio); solo los cambios son unos cientos de filas al mes (unos pocos MB al anio). La linea base de hoy
-- pesa menos de 1 MB.
--
-- Se llena al terminar cada carga de proyectos, en la MISMA transaccion (projectChunkImportService.js).
-- "Fecha recorrida" = fecha por facturar actual - la primera fecha registrada aqui (>= 60 dias).
--
-- Esta migracion SIEMBRA la linea base: una fila por cada proyecto que ya existe en `projects`, con la carga de la que
-- viene su fila (import_id) y la fecha de esa carga. Es idempotente (ON CONFLICT DO NOTHING). Como inserta datos,
-- sube data_cache_version al final.
--
-- Se aplica como postgres (apply-migration.sh): la tabla queda a nombre de postgres y se otorgan permisos a
-- pm_intelligence (leccion de la 037). La aplicacion solo lee e inserta.
--
-- ROLLBACK: rollback/046_project_snapshots.rollback.sql BORRA la tabla y con ella el historial acumulado.
-- Respaldar antes (pg_dump).

CREATE TABLE IF NOT EXISTS public.project_snapshots (
  id BIGSERIAL PRIMARY KEY,

  import_id BIGINT NOT NULL
    REFERENCES public.data_imports(id)
    ON DELETE RESTRICT,

  internal_id TEXT NOT NULL,
  project_id TEXT NOT NULL,

  status_code TEXT NOT NULL,
  estimated_billing_date DATE,
  estimated_close_date DATE,
  amount_to_close NUMERIC(18, 4),
  invoiced_amount NUMERIC(18, 4),
  currency TEXT,
  primary_brand TEXT,

  captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_project_snapshots_import_project
    UNIQUE (import_id, internal_id)
);

-- El historial de un proyecto, en orden.
CREATE INDEX IF NOT EXISTS idx_project_snapshots_internal_id
  ON public.project_snapshots (internal_id, captured_at, id);

CREATE INDEX IF NOT EXISTS idx_project_snapshots_project_id
  ON public.project_snapshots (project_id);

GRANT SELECT, INSERT
  ON public.project_snapshots
  TO pm_intelligence;

GRANT USAGE, SELECT
  ON SEQUENCE public.project_snapshots_id_seq
  TO pm_intelligence;

-- Linea base: el estado de cada proyecto hoy, con la carga de la que viene su fila.
INSERT INTO public.project_snapshots (
  import_id,
  internal_id,
  project_id,
  status_code,
  estimated_billing_date,
  estimated_close_date,
  amount_to_close,
  invoiced_amount,
  currency,
  primary_brand,
  captured_at
)
SELECT p.import_id,
       p.internal_id,
       p.project_id,
       p.status_code,
       p.estimated_billing_date,
       p.estimated_close_date,
       p.amount_to_close,
       p.invoiced_amount,
       p.currency,
       p.primary_brand,
       COALESCE(i.completed_at, i.uploaded_at, NOW())
  FROM public.projects p
  LEFT JOIN public.data_imports i ON i.id = p.import_id
ON CONFLICT (import_id, internal_id) DO NOTHING;

UPDATE public.data_cache_version
   SET version = version + 1,
       updated_at = NOW(),
       note = '046_project_snapshots'
 WHERE id = 1;

COMMIT;
