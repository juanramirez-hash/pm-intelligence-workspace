BEGIN;

-- 044_brand_manufacturer_customers.sql
-- Clientes que son el propio fabricante de una marca (por ejemplo "BELDEN INC"
-- para la marca BELDEN) (MB-003).
--
-- Un cliente-fabricante no es un cliente por recuperar ni un cliente que baja:
-- sus compras y devoluciones con la marca no son demanda de canal. Esta tabla
-- dice, marca por marca, cuales clientes (sales_facts.customer_id) se excluyen
-- de las listas y conteos de "por recuperar" (Mi dia, Clientes, Productos e
-- Inteligencia). No se adivina por nombre: la tabla ARRANCA VACIA y el
-- administrador carga los clientes que confirme (Configuracion).
--
-- brand_key es la clave normalizada de la marca (brand_key(...)), como en
-- brand_targets y pm_actions.
--
-- No modifica datos de negocio: no sube data_cache_version (no pasa por
-- /api/data/*). Mientras la tabla este vacia, ningun conteo cambia.
--
-- Se aplica como postgres (apply-migration.sh): la tabla queda a nombre de
-- postgres y se otorgan permisos a pm_intelligence (leccion de la 037).
--
-- ROLLBACK: rollback/044_brand_manufacturer_customers.rollback.sql BORRA la
-- tabla y con ella los clientes-fabricante cargados. Respaldar antes.

CREATE TABLE IF NOT EXISTS public.brand_manufacturer_customers (
  brand_key TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  customer_name TEXT,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by BIGINT NULL,
  CONSTRAINT pk_brand_manufacturer_customers
    PRIMARY KEY (brand_key, customer_id),
  CONSTRAINT chk_brand_manufacturer_customers_brand
    CHECK (BTRIM(brand_key) <> ''),
  CONSTRAINT chk_brand_manufacturer_customers_customer
    CHECK (BTRIM(customer_id) <> ''),
  CONSTRAINT fk_brand_manufacturer_customers_created_by
    FOREIGN KEY (created_by)
    REFERENCES app_users(id)
    ON DELETE SET NULL
);

GRANT SELECT, INSERT, UPDATE, DELETE
  ON public.brand_manufacturer_customers
  TO pm_intelligence;

COMMIT;
