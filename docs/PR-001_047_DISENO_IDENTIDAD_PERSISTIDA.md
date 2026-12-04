# PR-001 · Migración 047: diseño para que "Todas" de Productos baje de 1 s

Estado: **IMPLEMENTADA en PR-001A-HOTFIX3** (migración `047_product_identity_and_aggregates.sql`; la implementación reunió A y B en una sola migración, con agregados por tupla y día y por tupla, cliente y mes; ver ROADMAP). Lo de abajo es el diseño original. Decisión de Juan: se hace PRIMERO el Paso 0 (§4.3, ya implementado, sin migración) y se mide en producción; solo si el directorio de "Todas" queda por encima de **1.2 s** se pasa a la 047. El resto del documento sigue vigente para ese caso (pedido de Juan en PR-001A-HOTFIX2: "antes de implementarla dame el diseño y la estimación de
tiempos con base en el EXPLAIN"). Dic 2026.

## 1. Lo que se midió (producción, nov 2026, sin EXPLAIN todavía)

| Lectura | Todas | Un PM |
|---|---|---|
| Directorio completo | 1.63–1.72 s | 0.50 s |
| · identidad (la cascada sobre las tuplas) | 0.43 s | — |
| · "ventas por producto canónico, maestro y clientes por recuperar" | 1.57 s (incluye la identidad) | — |
| Ficha de CI122MER42 | 1.05–1.09 s | 0.08 s |
| · identidad del producto | 0.70 s | — |

**No tengo el EXPLAIN**: me diste los tiempos, no los planes. Las cifras de abajo son estimaciones por nodo, con la confianza que se
indica. Para firmarlas hacen falta dos salidas de solo lectura, que el script ya imprime:

```
node scripts/measureProducts.js --brands=<marcas de un PM> --explain --runs=3
```

- el bloque **"Tamaño de la identidad"** (líneas y tuplas distintas de toda la historia, de 13 y de 24 meses): dimensiona la tabla;
- el **EXPLAIN (ANALYZE, BUFFERS)** de "ventas por producto canónico…", donde hay que leer cuatro nodos: el `HashAggregate`/`GroupAggregate`
  de `agg` (el `COUNT(DISTINCT cliente)` ordena por grupo), el `Hash Join` de las líneas contra `identity_map`, el CTE `line` (se
  materializa porque lo leen `agg` y `lost`) y el `lost` (la anti-unión contra `brand_manufacturer_customers`).

## 2. De dónde sale el tiempo (hipótesis a confirmar con el EXPLAIN)

Directorio de Todas, 1.57 s de la sentencia:

1. **Identidad 0.43 s.** Agrupa las líneas de 13 meses por tupla (marca, Name, código, modelo) con un escaneo y un hash, y corre la
   cascada sobre las tuplas (miles). El escaneo es lo caro: la cascada ya es barata.
2. **Unión de las líneas con el mapa (~0.2–0.3 s).** Hash por las cuatro columnas de texto sobre ~13 meses de líneas.
3. **`agg` (~0.4–0.5 s).** Once agregados con `FILTER` y un `COUNT(DISTINCT cliente)`, que en PostgreSQL ordena dentro de cada grupo.
4. **`lost` (~0.2–0.3 s).** Producto × cliente de 3 meses y una anti-unión con los fabricantes por línea.

Ficha de Todas, 1.05 s: la identidad (0.70 s) escanea **24 meses** de líneas para sacar las tuplas del producto; las otras siete lecturas
corren en paralelo y suman ~0.35 s.

## 3. Restricciones que dictan el diseño

- **El dueño de un nombre no conciliado depende del alcance.** `SALES::marca::nombre` contra el nombre sin prefijo lo decide el primer
  vendedor *dentro del alcance* (los candidatos de la 035 se guardan por `scope_brand_key`). Un mapa persistido de "tupla → producto"
  final sería distinto por usuario. Se persiste la parte que NO depende del alcance (la conciliación contra el maestro) y el dueño se
  resuelve en la lectura con los candidatos persistidos, como hoy.
- **Una sola implementación de la cascada.** La 035 ya la duplicó en SQL dentro de la vista materializada. Esta no será la tercera
  copia: el contenido se llena con `buildProductIdentityCtes` (la misma función que lee Productos y Sales Analytics), ejecutada desde los
  importadores en JavaScript, no con una función PL/pgSQL que repita el texto.
- **`REQUIRED_SCHEMA` solo ve tablas.** `information_schema.columns` no lista las vistas materializadas (por eso la 035 no está en esa
  lista). Para cumplir lo pedido, el mapa es una **tabla real**, no una vista.
- **Se refresca en la misma transacción** que ya cierra cada importación (`salesChunkImportService` y `productChunkImportService`,
  junto a `refresh_sales_fallback_owner_candidates`): quien lee ve el mapa viejo hasta el `COMMIT`, sin bloqueos (`DELETE` + `INSERT`,
  no `REFRESH MATERIALIZED VIEW`).
- **Datos derivados, no datos de negocio:** la tabla no la lee ningún `GET /api/data/*`, así que **no sube `data_cache_version`**. La
  migración solo crea estructura y no inserta datos.
- **La corrección nunca depende de la tabla.** Cada lectura comprueba que el mapa corresponde a la última importación de ventas y a la
  última de productos; si no (primer despliegue, una importación fallida, una restauración parcial) usa la cascada en vivo de hoy.

## 4. Diseño

### 4.1 Paso A (migración 047): mapa de identidad persistido

```
sales_product_identity                  -- una fila por tupla distinta de sales_facts (toda la historia)
  brand, product_name, product_code, model   TEXT NOT NULL DEFAULT ''   (la tupla cruda, con COALESCE a '' como la unión de las líneas)
  PRIMARY KEY (brand, product_name, product_code, model)
  brand_key           TEXT        -- brand_key(brand): el filtro de alcance, con índice
  matched_product_id  TEXT        -- el Name del maestro si la cascada concilió (parte que NO depende del alcance)
  status, reason      TEXT        -- matched | ambiguous | unmatched y su razón
  base_id, brand_id, resolved_model_key TEXT   -- lo que necesita el dueño del nombre no conciliado
  scope_brand_key     TEXT        -- la marca sin signos que usan los candidatos de la 035

sales_product_identity_state            -- una fila: con qué se construyó
  sales_import_id BIGINT, products_import_id BIGINT, tuples INTEGER, built_at TIMESTAMPTZ
```

- Índices: `(brand_key)` y los de la PK. Permisos: dueño `pm_intelligence` (como la 035), `GRANT SELECT, INSERT, DELETE`.
- **Lectura:** `buildProductIdentityCtes` gana la opción `reconciledSource`: en lugar de agrupar las líneas y conciliar, lee las filas del
  mapa del alcance (`WHERE brand_key = ANY(...)`) y aplica el mismo `CASE` de producto canónico con los candidatos persistidos. Sin
  tabla al día, la opción no se usa y todo queda como hoy.
- **Refresh:** `refreshSalesProductIdentity(client)` (JS, dentro de la transacción de cierre de la importación de ventas y de la de
  productos): `DELETE`, `INSERT … SELECT` de las tuplas distintas de `sales_facts` conciliadas con la misma función, y la fila de
  `state`. Costo: un escaneo de toda la historia para sacar tuplas (~0.8–1.2 s) más la cascada y la inserción: **~1.5–2 s extra por
  importación** (hoy el cierre ya paga `refresh_business_aggregates` y la 035).
- **Primer llenado:** un script `refreshProductIdentity.js` (JS, una vez, con el usuario de la aplicación) o la primera importación.
  Hasta entonces, la lectura en vivo.
- **Rollback (`rollback/047_…rollback.sql`):** `DROP TABLE` de las dos tablas; el código vuelve solo a la cascada en vivo (el guardia
  de frescura no encuentra el mapa). `REQUIRED_SCHEMA`: las dos tablas y las columnas que la lectura usa.

### 4.2 Paso B (migración 048, solo si A no basta): agregados

Con A el directorio de Todas sigue sobre 1 s porque la identidad ya no es el cuello (ver §5). Para el resto:

- `product_identity_day_metrics (identity_key, sale_date, brand_key, revenue, quantity, rows)`: la venta **por tupla y día**, no por
  producto, para que el alcance siga resolviendo el dueño en la lectura. Un día cubre las ventanas equivalentes de un mes abierto.
- `product_identity_customer_month (identity_key, customer_id, period_id, revenue)`: para "clientes por recuperar" (base e inactivos son
  meses completos) y los clientes distintos de los 12 meses; saca el `COUNT(DISTINCT)` y la anti-unión de la pasada por líneas.
- Mismo refresh y mismo guardia de frescura. Más tamaño y más tiempo de cierre (**~3–5 s extra por importación**).

### 4.3 Paso 0 (sin migración): HECHO en PR-001A-HOTFIX2, pendiente de medir

Dos cambios de SQL que no tocan el esquema y que pueden bastar por sí solos o reducir lo que A y B tienen que ganar:

1. Preagregar `(producto, cliente)` una sola vez y contar filas en vez de `COUNT(DISTINCT cliente) FILTER (...)`; `lost` y `customers` se
   leen de la misma preagregación.
2. Que `line` no se materialice dos veces.

Implementados (`productFactsQuery`): la sentencia de antes se conserva en `measureProducts.js` (`legacyProductFactsQuery`) para medir el antes y el después en la misma corrida y comprobar que la respuesta es idéntica.

## 5. Estimación de tiempos (Todas; un PM no cambia: 0.50 s y 0.08 s)

| Escenario | Directorio | Ficha | Confianza |
|---|---|---|---|
| Hoy | 1.63–1.72 s | 1.05–1.09 s | medido |
| Paso 0 | 1.0–1.3 s | 1.0 s | baja: depende del nodo `agg` del EXPLAIN |
| A | 1.2–1.3 s | **0.4–0.5 s** | media: la ficha pierde casi toda la identidad (0.70 → ~0.05 s) |
| A + Paso 0 | **0.8–0.95 s** | 0.4–0.5 s | media-baja |
| A + B | **0.4–0.6 s** | ~0.3 s | media-baja; es la más segura de bajar de 1 s |

Lectura: la ficha baja de 1 s solo con A. El directorio de Todas necesita A **y** o el Paso 0 o B. Mi recomendación: A + Paso 0
primero (un solo despliegue, B solo si el EXPLAIN después de A muestra que `agg` sigue pasando de 0.5 s).

## 6. Riesgos y lo que NO cubre

- Primer llenado y frescura: si el mapa no corresponde a la última importación, la lectura usa la cascada en vivo (más lenta pero
  correcta).
- El mapa guarda la conciliación contra el maestro: una importación de productos lo reconstruye completo.
- No cambia el alcance, la marca del maestro ni ningún número: la paridad de la simulación debe seguir en 0.
- Sin PostgreSQL aquí: se prueba con la paridad y la medición de producción, como el resto de PR-001A.

## 7. Qué necesito para implementar

1. La salida de `measureProducts.js --explain` con "Tamaño de la identidad".
2. Tu decisión: A solo, A + Paso 0 (recomendada), o A + B.
