BEGIN;

-- 045_excluded_customers_all_brands.sql
-- La tabla brand_manufacturer_customers (044) acepta tambien cuentas genericas
-- para TODAS las marcas (MB-003).
--
-- Una cuenta generica (por ejemplo "001000 VENTA PUBLICO GENERAL") no es un
-- cliente por recuperar en ninguna marca. Se carga con brand_key NULL: NULL =
-- aplica a todas las marcas. Un fabricante sigue cargandose con su marca.
-- Se excluyen en las mismas consultas: clientes y productos por recuperar de
-- Mi dia, Clientes, Productos e Inteligencia, y el filtro "bajan" de Clientes.
--
-- Cambios sobre la 044 (que ya esta aplicada y no se edita):
--   - brand_key admite NULL (y ya no es parte de la llave primaria);
--   - llave primaria nueva: id (BIGSERIAL), para que Configuracion pueda
--     editar y borrar un renglon;
--   - unicidad: un cliente una sola vez por marca (y una sola vez como
--     generico), con un indice unico sobre (COALESCE(brand_key, ''),
--     customer_id).
-- Los renglones que ya existan (fabricantes por marca) se conservan tal cual.
--
-- No modifica datos de negocio: no sube data_cache_version (no pasa por
-- /api/data/*). Mientras la tabla no tenga cuentas genericas, ningun conteo
-- cambia respecto a la 044.
--
-- Se aplica como postgres (apply-migration.sh); el USAGE de la secuencia nueva
-- se otorga a pm_intelligence para que la aplicacion pueda insertar.
--
-- ROLLBACK: rollback/045_excluded_customers_all_brands.rollback.sql BORRA las
-- cuentas genericas (brand_key NULL) y devuelve la llave (brand_key,
-- customer_id). Respaldar antes.

ALTER TABLE public.brand_manufacturer_customers
  DROP CONSTRAINT IF EXISTS pk_brand_manufacturer_customers;

ALTER TABLE public.brand_manufacturer_customers
  ADD COLUMN IF NOT EXISTS id BIGSERIAL;

ALTER TABLE public.brand_manufacturer_customers
  ADD CONSTRAINT pk_brand_manufacturer_customers
  PRIMARY KEY (id);

ALTER TABLE public.brand_manufacturer_customers
  ALTER COLUMN brand_key DROP NOT NULL;

ALTER TABLE public.brand_manufacturer_customers
  DROP CONSTRAINT IF EXISTS chk_brand_manufacturer_customers_brand;

ALTER TABLE public.brand_manufacturer_customers
  ADD CONSTRAINT chk_brand_manufacturer_customers_brand
  CHECK (brand_key IS NULL OR BTRIM(brand_key) <> '');

CREATE UNIQUE INDEX IF NOT EXISTS uq_brand_manufacturer_customers
  ON public.brand_manufacturer_customers (COALESCE(brand_key, ''), customer_id);

GRANT USAGE, SELECT
  ON SEQUENCE public.brand_manufacturer_customers_id_seq
  TO pm_intelligence;

COMMIT;
