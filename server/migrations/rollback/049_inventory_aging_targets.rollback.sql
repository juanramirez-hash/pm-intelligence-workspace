BEGIN;

-- Rollback de 049_inventory_aging_targets.sql
--
-- ATENCION: BORRA la tabla inventory_aging_targets y, con ella, TODOS los
-- objetivos de AGING, incluidos los capturados o cambiados desde Configuracion
-- despues de la siembra del 2026-Q4. Hacer un pg_dump antes.
--
-- ANTES de aplicarlo:
--   1. Volver el backend y el frontend al codigo anterior al paso A de IC-001B
--      (el codigo nuevo lee esta tabla y no arranca sin ella: REQUIRED_SCHEMA).
--   2. Reiniciar el backend despues de retirar la tabla.

DROP TABLE IF EXISTS public.inventory_aging_targets;

UPDATE public.data_cache_version
   SET version = version + 1, updated_at = NOW(), note = '049_inventory_aging_targets_rollback'
 WHERE id = 1;

COMMIT;
