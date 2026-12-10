BEGIN;

-- Rollback de 048_inventory_value_snapshots.sql
--
-- ATENCION: esto BORRA inventory_value_snapshots y con ella TODAS las fotos acumuladas (valor por clase, clase y fecha de ultima
-- compra de cada corte): el historial no se puede reconstruir. Tambien borra el staging y el control de lotes. Hacer un pg_dump ANTES.
-- Los datos de data_imports no se tocan (las cargas del tipo inventoryValue quedan registradas sin sus filas).
--
-- ANTES de aplicarlo:
--   1. Volver el backend al codigo anterior al paso que lee estas tablas (git revert desde la maquina local, git pull en el
--      servidor): el importador `inventory-value` y las lecturas de valor fallarian sin las tablas.
--   2. Si el paso 3 ya agrego la 048 a REQUIRED_SCHEMA (server/db/schemaCheck.js), esa entrada tambien se revierte con el codigo:
--      con ella el backend NO arranca sin las tablas.
--   3. Reiniciar el backend despues del rollback.
--
-- No baja data_cache_version: la migracion no inserto datos y los datasets de /api/data/* no cambian.

SET LOCAL lock_timeout = '10s';

DROP TABLE IF EXISTS public.inventory_value_import_chunks;
DROP TABLE IF EXISTS public.inventory_value_staging;
DROP TABLE IF EXISTS public.inventory_value_snapshots;

COMMIT;
