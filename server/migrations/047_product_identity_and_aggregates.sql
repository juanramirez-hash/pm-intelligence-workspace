BEGIN;

-- 047_product_identity_and_aggregates.sql
-- PR-001A-HOTFIX3: "Todas" de Productos debe abrir en menos de 1 s (directorio) y 0.5 s (ficha). Medido en produccion despues del
-- Paso 0: directorio de Todas 1.6-2.1 s, ficha 1.0-1.1 s. Decision de Juan (regla > 1.2 s): mapa de identidad persistido + agregados.
--
-- Cuatro tablas. TODAS son DERIVADAS de sales_facts y products: ninguna GET /api/data/* las lee, asi que esta migracion no siembra
-- datos de negocio y NO sube data_cache_version. Solo crea estructura; las llena (1) el primer llenado fuera de la migracion
-- (node server/scripts/refreshProductIdentity.js) y (2) cada cierre de importacion, en la MISMA transaccion
-- (server/services/productIdentityRefresh.js).
--
--   sales_product_identity        una fila por tupla DISTINTA (marca, Name, codigo, modelo) de sales_facts: lo que decidio la cascada
--                                 de identidad (salesAnalyticsService.buildProductIdentityCtes, la UNICA implementacion) en la parte que
--                                 NO depende del alcance. El duenio de un nombre no conciliado SI depende del alcance (candidatos de la
--                                 035 por scope_brand_key): se resuelve al leer, con los mismos candidatos persistidos.
--   product_sales_day             por tupla y dia: venta, piezas, lineas y lineas con venta positiva (sin cliente). Alimenta la venta del
--                                 periodo, la ventana equivalente anterior (dia habil 10 y dias equivalentes), la demanda de 3 meses, la
--                                 ultima venta y el universo de 12 meses.
--   product_customer_month        por tupla, cliente y mes: venta y lineas. Alimenta los clientes del periodo y los "clientes por recuperar"
--                                 (mes base y meses inactivos completos), con las exclusiones 044/045 aplicadas al leer.
--   sales_product_identity_state  UNA fila: con que importaciones se construyo. Si no coincide con la ultima importacion de ventas y de
--                                 productos, o `enabled` es FALSE, las lecturas usan la cascada en vivo de hoy (mas lenta, igual de correcta).
--
-- Tamano estimado: ver docs/PR-001_047_DISENO_IDENTIDAD_PERSISTIDA.md (se mide con el primer llenado y con measureProducts.js).
--
-- Duenio: pm_intelligence (como la 035): la aplicacion borra e inserta en estas tablas dentro de la transaccion de cada importacion y
-- corre ANALYZE. Esta migracion se aplica como postgres (apply-migration.sh), por eso se cambia el duenio explicitamente.
--
-- ROLLBACK: rollback/047_product_identity_and_aggregates.rollback.sql borra las cuatro tablas. El codigo vuelve solo a la cascada en vivo
-- (no encuentra el estado), pero un backend con el codigo nuevo y sin las tablas no arranca (REQUIRED_SCHEMA): volver el codigo antes.

CREATE TABLE IF NOT EXISTS public.sales_product_identity (
  identity_id INTEGER PRIMARY KEY,

  -- La tupla cruda de la linea (COALESCE a '' igual que la union de las lineas).
  brand TEXT NOT NULL,
  product_name TEXT NOT NULL,
  product_code TEXT NOT NULL,
  model TEXT NOT NULL,

  -- brand_key(brand): el filtro de alcance de las lecturas.
  brand_key TEXT NOT NULL,

  -- El producto canonico cuando NO depende del alcance (conciliado con el maestro, ambiguo o nombre del maestro con otra marca).
  -- NULL = es un nombre fuera del maestro: lo decide el duenio del alcance (base_id / brand_id / owner_model_key).
  fixed_product_id TEXT,
  -- 'SALES::marca::nombre': el producto canonico cuando el duenio del alcance no es esta marca y modelo.
  sales_product_id TEXT NOT NULL,
  -- Lo que usa el duenio del nombre fuera del maestro (sales_fallback_owner_candidates, 035).
  base_id TEXT NOT NULL,
  brand_id TEXT NOT NULL,
  owner_model_key TEXT NOT NULL,

  CONSTRAINT uq_sales_product_identity_tuple
    UNIQUE (brand, product_name, product_code, model)
);

CREATE INDEX IF NOT EXISTS idx_sales_product_identity_brand_key
  ON public.sales_product_identity (brand_key);

CREATE TABLE IF NOT EXISTS public.product_sales_day (
  identity_id INTEGER NOT NULL,
  sale_date DATE NOT NULL,
  revenue NUMERIC,
  quantity NUMERIC,
  line_count INTEGER NOT NULL,
  positive_count INTEGER NOT NULL,

  CONSTRAINT pk_product_sales_day
    PRIMARY KEY (identity_id, sale_date)
);

CREATE INDEX IF NOT EXISTS idx_product_sales_day_sale_date
  ON public.product_sales_day (sale_date);

CREATE TABLE IF NOT EXISTS public.product_customer_month (
  identity_id INTEGER NOT NULL,
  month_start DATE NOT NULL,
  customer_id TEXT NOT NULL,
  revenue NUMERIC,
  line_count INTEGER NOT NULL,

  CONSTRAINT pk_product_customer_month
    PRIMARY KEY (identity_id, month_start, customer_id)
);

CREATE INDEX IF NOT EXISTS idx_product_customer_month_month_start
  ON public.product_customer_month (month_start);

CREATE TABLE IF NOT EXISTS public.sales_product_identity_state (
  id SMALLINT PRIMARY KEY DEFAULT 1,

  -- Interruptor: FALSE manda a todas las lecturas a la cascada en vivo sin tocar nada mas.
  enabled BOOLEAN NOT NULL DEFAULT TRUE,

  -- Con que importaciones se construyo (data_imports.id de la ultima de ventas y de la ultima de productos).
  sales_import_id BIGINT,
  products_import_id BIGINT,

  identity_rows INTEGER NOT NULL DEFAULT 0,
  day_rows INTEGER NOT NULL DEFAULT 0,
  customer_month_rows INTEGER NOT NULL DEFAULT 0,

  -- NULL = nunca se ha llenado.
  built_at TIMESTAMPTZ,
  build_ms INTEGER,

  CONSTRAINT ck_sales_product_identity_state_single_row
    CHECK (id = 1)
);

-- La fila unica del estado (sin datos de negocio): "sin llenar".
INSERT INTO public.sales_product_identity_state (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.sales_product_identity OWNER TO pm_intelligence;
ALTER TABLE public.product_sales_day OWNER TO pm_intelligence;
ALTER TABLE public.product_customer_month OWNER TO pm_intelligence;
ALTER TABLE public.sales_product_identity_state OWNER TO pm_intelligence;

COMMIT;
