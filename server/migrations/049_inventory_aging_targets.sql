BEGIN;

-- 049_inventory_aging_targets.sql
-- Objetivos de AGING por marca y trimestre (IC-001B, paso A).
--
-- El AGING de una marca es el valor del inventario sin movimiento (la regla
-- vive en server/services/inventoryValueRules.js). Su objetivo es un monto en
-- MXN por marca y trimestre: la pantalla de Inventario pinta en rojo el AGING
-- que lo rebasa. El administrador lo edita en Configuracion > Objetivos de AGING.
--
-- Llave: (quarter, brand_key). quarter = 'YYYY-Qn'. brand_key es la identidad
-- de marca de todo el sistema: brand_key(texto) = mayusculas sin simbolos. La
-- marca se compara contra la "Marca" de la foto de valor de inventario por esa
-- misma llave. MERIVA TECHNOLOGY y STREAMAX - MERIVA son marcas distintas.
--
-- Siembra: 9 marcas del 2026-Q4. INSERT ... ON CONFLICT DO NOTHING: volver a
-- aplicar la migracion no pisa lo que el administrador haya cambiado.
--
-- Esta migracion inserta datos: sube data_cache_version.
--
-- Permisos: pm_intelligence necesita SELECT, INSERT, UPDATE y DELETE (la
-- pantalla edita con INSERT ... ON CONFLICT DO UPDATE; sin UPDATE falla con
-- 42501, leccion de HOTFIX1). Se aplica como postgres (apply-migration.sh).
--
-- ROLLBACK: rollback/049_inventory_aging_targets.rollback.sql BORRA la tabla y
-- los objetivos capturados desde la pantalla. Respaldar antes.

CREATE TABLE IF NOT EXISTS public.inventory_aging_targets (
  quarter TEXT NOT NULL,
  brand_key TEXT NOT NULL,
  brand_label TEXT NOT NULL,
  target_mxn NUMERIC(18, 2) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by BIGINT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by BIGINT NULL,
  PRIMARY KEY (quarter, brand_key),
  CONSTRAINT chk_inventory_aging_targets_quarter
    CHECK (quarter ~ '^[0-9]{4}-Q[1-4]$'),
  CONSTRAINT chk_inventory_aging_targets_brand
    CHECK (BTRIM(brand_key) <> '' AND BTRIM(brand_label) <> ''),
  CONSTRAINT chk_inventory_aging_targets_amount
    CHECK (target_mxn >= 0),
  CONSTRAINT fk_inventory_aging_targets_created_by
    FOREIGN KEY (created_by)
    REFERENCES app_users(id)
    ON DELETE SET NULL,
  CONSTRAINT fk_inventory_aging_targets_updated_by
    FOREIGN KEY (updated_by)
    REFERENCES app_users(id)
    ON DELETE SET NULL
);

INSERT INTO public.inventory_aging_targets (quarter, brand_key, brand_label, target_mxn)
SELECT '2026-Q4', brand_key(seed.brand_label), seed.brand_label, seed.target_mxn
  FROM (
    VALUES
      ('ZKTECO', 1061347::NUMERIC),
      ('MERIVA TECHNOLOGY', 684255::NUMERIC),
      ('UNV (UNIVIEW)', 794175::NUMERIC),
      ('BELDEN', 357891::NUMERIC),
      ('ENSON', 2127640::NUMERIC),
      ('STREAMAX - MERIVA', 1684482::NUMERIC),
      ('AJAX', 636152::NUMERIC),
      ('PAAMON', 501956::NUMERIC),
      ('UNIARCH BY UNV', 414898::NUMERIC)
  ) AS seed (brand_label, target_mxn)
ON CONFLICT (quarter, brand_key) DO NOTHING;

GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE public.inventory_aging_targets
  TO pm_intelligence;

UPDATE public.data_cache_version
   SET version = version + 1, updated_at = NOW(), note = '049_inventory_aging_targets'
 WHERE id = 1;

COMMIT;
