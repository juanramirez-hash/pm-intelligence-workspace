BEGIN;

-- 048_inventory_value_snapshots.sql
-- IC-001A: FOTOS con fecha del reporte de NetSuite "TS - Valor del inventario PM Detalle" (importador nuevo `inventory-value`).
--
-- De este reporte salen el valor del inventario, la clase A-E (CLASIFICACION VALOR), el AGING (fecha de ultima compra) y, con el
-- costo de la misma foto, el valor de PROYECTOS. A diferencia del maestro de productos (que se reemplaza completo en cada carga),
-- cada carga queda como UNA FOTO: se conservan TODAS (decision de Juan), para el historial de valor por clase y los cambios de clase
-- mes con mes DESDE LA PRIMERA CARGA (no se reconstruye hacia atras).
--
-- Tablas:
--   inventory_value_snapshots      la foto: una fila por articulo y por carga (import_id, item_key).
--   inventory_value_staging        filas de la carga en curso (por lotes), como los demas importadores; el servidor la vacia al terminar.
--   inventory_value_import_chunks  control de lotes (orden, conteo, checksum), como inventory_import_chunks.
--
-- Fecha de la foto: `snapshot_date` es la "Fecha del corte" que captura quien carga (por omision, hoy); NO viene en el archivo. El
-- AGING se mide en esa fecha. Dos cargas con la misma fecha son dos fotos; la lectura usa la ultima carga completada de cada fecha.
--
-- Llave del articulo: `item_key` = Name normalizado con la identidad compartida (UPPER(BTRIM(REGEXP_REPLACE(name, '\s+', ' ', 'g')))),
-- la misma de inventory_snapshots, inventory_items y products. `internal_id` (Internal ID de NetSuite) se guarda para trazabilidad
-- y es unico por carga.
--
-- Moneda: `total_value_mxn` esta SIEMPRE en MXN aunque la columna "Moneda" del reporte diga USD (esa es la moneda de COMPRA, que se
-- guarda en `purchase_currency` solo como dato). `average_cost_usd` ("costo promedio (USD)") si es USD. Un dato faltante queda NULL
-- (nunca 0): "En mano" y "Total Value" vacios significan sin dato, y la regla de servidor los trata como sin existencia y sin valor.
--
-- Costos: total_value_mxn y average_cost_usd son datos de costo. Las lecturas (paso 4) pasan por el alcance de costos (SEC-003A /
-- SEC-003D): sin acceso a costo la respuesta lleva NULL, nunca 0.
--
-- Esta migracion NO inserta datos (las tablas nacen vacias): no sube data_cache_version.
--
-- Permisos: se aplica como postgres (apply-migration.sh), asi que las tablas son de postgres. La aplicacion (pm_intelligence) recibe
-- SELECT, INSERT y DELETE (el DELETE sirve para vaciar el staging y los lotes de una carga fallida; las fotos NO se borran desde la
-- aplicacion: se conservan todas).
--
-- NO esta en REQUIRED_SCHEMA todavia: el codigo que lee estas tablas llega en el paso 3 (importador) y ese paso la agrega. Hasta
-- entonces el backend arranca con o sin esta migracion. Aplicarla ANTES de desplegar el paso 3.
--
-- Aplicar con: bash server/scripts/apply-migration.sh server/migrations/048_inventory_value_snapshots.sql
-- (respalda con pg_dump antes y se detiene si el respaldo pesa menos de 1 MB). Rollback: rollback/048_inventory_value_snapshots.rollback.sql
-- BORRA las fotos acumuladas: respaldar antes (pg_dump).

SET LOCAL lock_timeout = '10s';

-- ---------------------------------------------------------------------------------------------------------------------------------
-- La foto
-- ---------------------------------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.inventory_value_snapshots (
  import_id BIGINT NOT NULL
    REFERENCES public.data_imports(id)
    ON DELETE RESTRICT,

  -- "Fecha del corte" capturada al cargar; el AGING se mide en esta fecha.
  snapshot_date DATE NOT NULL,

  item_key TEXT NOT NULL,
  internal_id TEXT NOT NULL,
  name TEXT NOT NULL,
  brand TEXT,
  model TEXT,

  -- "CLASIFICACION VALOR": solo A-E; cualquier otro valor llega como NULL (la columna "Class" es la categoria, no se guarda aqui).
  commercial_class TEXT
    CHECK (commercial_class IS NULL OR commercial_class IN ('A', 'B', 'C', 'D', 'E')),

  -- "On Hand" (todas las ubicaciones) y "Total Value" (MXN).
  on_hand NUMERIC(18, 4),
  total_value_mxn NUMERIC(18, 4),

  -- "costo promedio (USD)".
  average_cost_usd NUMERIC(18, 8),

  -- "Moneda": la de compra del articulo, solo informativa. NUNCA es la moneda de total_value_mxn.
  purchase_currency TEXT,

  last_purchase_date DATE,
  last_sale_date DATE,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  PRIMARY KEY (import_id, item_key),

  CONSTRAINT uq_inventory_value_snapshots_internal_id
    UNIQUE (import_id, internal_id)
);

-- Una foto por fecha y las fotos de un articulo en el tiempo (cambios de clase mes con mes).
CREATE INDEX IF NOT EXISTS idx_inventory_value_snapshots_date
  ON public.inventory_value_snapshots (snapshot_date, import_id);

CREATE INDEX IF NOT EXISTS idx_inventory_value_snapshots_item
  ON public.inventory_value_snapshots (item_key, snapshot_date);

CREATE INDEX IF NOT EXISTS idx_inventory_value_snapshots_brand
  ON public.inventory_value_snapshots (import_id, brand);

-- ---------------------------------------------------------------------------------------------------------------------------------
-- Staging de la carga en curso (por lotes)
-- ---------------------------------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.inventory_value_staging (
  id BIGSERIAL PRIMARY KEY,

  import_id BIGINT NOT NULL
    REFERENCES public.data_imports(id)
    ON DELETE CASCADE,

  source_row_number INTEGER NOT NULL,

  snapshot_date DATE NOT NULL,

  item_key TEXT NOT NULL,
  internal_id TEXT NOT NULL,
  name TEXT NOT NULL,
  brand TEXT,
  model TEXT,
  commercial_class TEXT
    CHECK (commercial_class IS NULL OR commercial_class IN ('A', 'B', 'C', 'D', 'E')),

  on_hand NUMERIC(18, 4),
  total_value_mxn NUMERIC(18, 4),
  average_cost_usd NUMERIC(18, 8),
  purchase_currency TEXT,
  last_purchase_date DATE,
  last_sale_date DATE,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_inventory_value_staging_row
    UNIQUE (import_id, source_row_number)
);

CREATE INDEX IF NOT EXISTS idx_inventory_value_staging_import_id
  ON public.inventory_value_staging (import_id);

-- ---------------------------------------------------------------------------------------------------------------------------------
-- Control de lotes
-- ---------------------------------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.inventory_value_import_chunks (
  import_id BIGINT NOT NULL
    REFERENCES public.data_imports(id)
    ON DELETE CASCADE,

  chunk_index INTEGER NOT NULL,
  row_count INTEGER NOT NULL,
  checksum_sha256 TEXT,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  PRIMARY KEY (import_id, chunk_index)
);

-- ---------------------------------------------------------------------------------------------------------------------------------
-- Permisos de la aplicacion
-- ---------------------------------------------------------------------------------------------------------------------------------
GRANT SELECT, INSERT, DELETE
  ON TABLE public.inventory_value_snapshots
  TO pm_intelligence;

GRANT SELECT, INSERT, DELETE
  ON TABLE public.inventory_value_staging
  TO pm_intelligence;

GRANT SELECT, INSERT, DELETE
  ON TABLE public.inventory_value_import_chunks
  TO pm_intelligence;

GRANT USAGE, SELECT
  ON SEQUENCE public.inventory_value_staging_id_seq
  TO pm_intelligence;

COMMIT;
