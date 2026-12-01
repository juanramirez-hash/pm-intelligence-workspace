BEGIN;

-- Rollback de 045_excluded_customers_all_brands.sql
--
-- ATENCION: esto BORRA las cuentas genericas (brand_key NULL, aplican a todas
-- las marcas) y devuelve la tabla a como la dejo la 044: llave primaria
-- (brand_key, customer_id) y brand_key obligatorio. Los fabricantes por marca
-- se conservan. Hacer un pg_dump antes.
--
-- ANTES de aplicarlo:
--   1. Volver el frontend y el backend al codigo anterior a esta migracion
--      (git revert desde la maquina local, git pull en el servidor): el codigo
--      nuevo busca brand_key NULL en "por recuperar" y la columna id.
--   2. Reiniciar el backend despues del rollback (REQUIRED_SCHEMA de la 045
--      deja de cumplirse).
--   3. Sin las cuentas genericas, "VENTA PUBLICO GENERAL" y similares vuelven
--      a contarse como clientes por recuperar.

DELETE FROM public.brand_manufacturer_customers
 WHERE brand_key IS NULL;

DROP INDEX IF EXISTS public.uq_brand_manufacturer_customers;

ALTER TABLE public.brand_manufacturer_customers
  DROP CONSTRAINT IF EXISTS chk_brand_manufacturer_customers_brand;

ALTER TABLE public.brand_manufacturer_customers
  DROP CONSTRAINT IF EXISTS pk_brand_manufacturer_customers;

ALTER TABLE public.brand_manufacturer_customers
  DROP COLUMN IF EXISTS id;

ALTER TABLE public.brand_manufacturer_customers
  ALTER COLUMN brand_key SET NOT NULL;

ALTER TABLE public.brand_manufacturer_customers
  ADD CONSTRAINT chk_brand_manufacturer_customers_brand
  CHECK (BTRIM(brand_key) <> '');

ALTER TABLE public.brand_manufacturer_customers
  ADD CONSTRAINT pk_brand_manufacturer_customers
  PRIMARY KEY (brand_key, customer_id);

COMMIT;
