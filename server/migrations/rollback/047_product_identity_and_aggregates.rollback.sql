BEGIN;

-- Rollback de 047_product_identity_and_aggregates.sql
--
-- Borra las cuatro tablas DERIVADAS (mapa de identidad, ventas por tupla y dia, ventas por tupla, cliente y mes, y el estado).
-- No hay datos de negocio en ellas: todo se reconstruye con `node server/scripts/refreshProductIdentity.js` despues de volver a aplicar
-- la migracion. sales_facts y products no se tocan.
--
-- ANTES de aplicarlo:
--   1. Volver el backend al codigo anterior a esta migracion (git revert desde la maquina local, git pull en el servidor): el codigo
--      nuevo lee el estado en cada lectura de Productos y escribe estas tablas al cerrar cada importacion de ventas y de productos
--      (el cierre de una importacion NO falla si no existen, pero el backend no arranca: REQUIRED_SCHEMA).
--   2. Reiniciar el backend despues del rollback.
--
-- Rapido, sin tocar codigo: UPDATE public.sales_product_identity_state SET enabled = FALSE WHERE id = 1; manda las lecturas a la cascada
-- en vivo (el interruptor); el cierre de las importaciones sigue llenando las tablas.
--
-- No baja data_cache_version: la migracion no la subio (los datasets de /api/data/* no cambian).

DROP TABLE IF EXISTS public.product_customer_month;
DROP TABLE IF EXISTS public.product_sales_day;
DROP TABLE IF EXISTS public.sales_product_identity;
DROP TABLE IF EXISTS public.sales_product_identity_state;

COMMIT;
