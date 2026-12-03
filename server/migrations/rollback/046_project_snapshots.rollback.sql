BEGIN;

-- Rollback de 046_project_snapshots.sql
--
-- ATENCION: esto BORRA la tabla project_snapshots y con ella todo el historial de proyectos acumulado desde el
-- despliegue (cambios de fecha por facturar y de monto por cerrar). La tabla `projects` no se toca. Hacer un pg_dump
-- ANTES.
--
-- ANTES de aplicarlo:
--   1. Volver el backend al codigo anterior a esta migracion (git revert desde la maquina local, git pull en el
--      servidor): el codigo nuevo inserta en project_snapshots al terminar cada carga de proyectos y GET /api/projects
--      la lee; sin la tabla una carga de proyectos fallaria.
--   2. Reiniciar el backend despues del rollback (el REQUIRED_SCHEMA de la 046 deja de cumplirse).
--
-- No baja data_cache_version: subirla otra vez no es necesario (los datasets de /api/data/* no cambian).

DROP TABLE IF EXISTS public.project_snapshots;

COMMIT;
