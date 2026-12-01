BEGIN;

-- Rollback de 044_brand_manufacturer_customers.sql
--
-- ATENCION: esto BORRA la tabla brand_manufacturer_customers y, con ella, los
-- clientes-fabricante que se hayan cargado. Hacer un pg_dump antes.
--
-- ANTES de aplicarlo:
--   1. Volver el frontend y el backend al codigo anterior a MB-003 (git revert
--      del commit desde la maquina local, git pull en el servidor): el codigo
--      nuevo lee esta tabla en "por recuperar" y no arranca sin ella.
--   2. Reiniciar el backend despues de retirar la tabla.
--   3. Con la tabla fuera, los clientes-fabricante vuelven a contarse como
--      clientes por recuperar en Mi dia, Clientes y Productos.

DROP TABLE IF EXISTS public.brand_manufacturer_customers;

COMMIT;
