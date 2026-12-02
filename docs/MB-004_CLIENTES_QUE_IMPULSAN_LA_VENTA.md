# MB-004 — Clientes que impulsan la venta

## Objetivo

Que el PM de una marca sepa **qué clientes y qué productos explican el alza del mes** y, para cada cliente, si hay que **darle seguimiento** o fue una **venta única**.

Es la contraparte de "Caída de venta" (MB-003): ahí se ve quién deja de comprar; aquí, quién sube y si esa alza se puede repetir.

## Alcance

| Pieza | Dónde | Qué muestra |
|---|---|---|
| Resumen | Ficha de marca → Inteligencia → bloque "Clientes que impulsan la venta" | Cuántos clientes suben y cuánto, el reparto por acción, los 10 principales clientes y los 5 productos que más crecen |
| Lista completa | Ficha de marca → Clientes → filtro "Impulsan" | Todos los clientes que subieron, con perfil, tipo de venta, productos y acción, paginados |
| Descarga | Botón "Descargar Excel" (en el bloque y en el filtro) | La lista completa de clientes y, desde Inteligencia, los productos |
| Vista por producto | Bloque de Inteligencia | Qué clientes subieron cada producto y si es un pico, una tendencia o pocos clientes |

Servidor y pantalla salieron en dos entregas más un ajuste de textos (ver "Commits"). Sin migraciones ni dependencias nuevas.

## Reglas (versión `impulsores-v1`)

Las reglas viven en `server/services/brandIntelligenceRules.js` (bloque `drivers` y `notes.drivers`) y las consultas en `server/services/brandIntelligenceService.js`. Cada umbral es una constante con nombre en `BRAND_INTELLIGENCE_RULES.drivers`, no un número suelto.

### Ventana y espera del día hábil 10

- **Ventana:** la misma comparación de la pestaña Ventas (la de "Caída de venta"): el periodo seleccionado contra su periodo comparable, con el mismo día hábil equivalente en un mes abierto.
- **Crecimiento** de un cliente = venta del periodo − venta del periodo comparable. Impulsa la venta quien tiene crecimiento mayor a $0.
- **Mes abierto:** el bloque se evalúa a partir del **día hábil 10**, igual que "Caída de venta" (misma constante `MIN_BUSINESS_DAYS_FOR_DECLINE` y misma función `declineEvaluation` de `brandRules.js`; días hábiles del calendario laboral: lunes a viernes menos `business_calendar`). Antes del día 10 no se lee nada y la pantalla dice "Los clientes que impulsan la venta se evalúan a partir del día hábil 10 del mes."
- **Mes cerrado:** sin espera.

### Qué cuentas se excluyen

- Las cuentas de `brand_manufacturer_customers` (migraciones 044 y 045): los fabricantes de la marca y las cuentas genéricas de todas las marcas. Se administran en Configuración > Cuentas excluidas. La tabla no distingue el motivo (solo guarda una nota): el administrador también puede cargar ahí otras cuentas, por ejemplo un competidor con venta estratégica como TVCenlinea.
- Los clientes sin id (no se pueden juzgar).

La exclusión aplica a los clientes, a las ventas de los productos y a los clientes que suben cada producto.

### Perfil del cliente con la marca

Se evalúa en este orden; el primero que se cumpla manda.

| Perfil | Regla |
|---|---|
| **Nuevo** | Su primera compra de la marca en el historial cargado cae dentro del mes de análisis |
| **Recuperado** | Tenía historial y no compró en los 2 meses anteriores al mes (la regla de "por recuperar" de Mi día y Clientes) |
| **Recurrente** | Compró la marca en 3 o más de los 6 meses anteriores al mes |
| **Ocasional** | El resto |

Cada fila trae su motivo en texto: "Primera compra de la marca.", "Sin compra de la marca desde <fecha>." o "Compró en N de los 6 meses previos."

### Tipo de venta

| Tipo | Regla |
|---|---|
| **Proyecto** | Al menos una factura del mes está en "Facturas por proyecto": documento tipo factura (`invoice`), no cancelado, con fecha de facturación dentro del periodo analizado, y cruzado con la venta por el número de documento normalizado (mayúsculas, sin espacios de más, igual que la conciliación de proyectos) |
| **Una sola factura** | Sin facturas de proyecto y a lo más una factura en el mes |
| **Varias facturas** | Sin facturas de proyecto y más de una factura en el mes |

Si es de proyecto, la fila muestra los proyectos.

### Acción

| Perfil | Tipo de venta | Acción |
|---|---|---|
| Nuevo o Recuperado | cualquiera (aunque sea proyecto) | **Dar seguimiento** |
| Recurrente | cualquiera | **Cuidar** |
| Ocasional | Proyecto o Una sola factura | **Venta puntual** |
| Ocasional | Varias facturas | **Dar seguimiento** |

Qué significa cada una en pantalla: Dar seguimiento = convertirlo en recurrente; Cuidar = revisar inventario y precio; Venta puntual = no proyectar.

### Producto

Un producto "crece" cuando su venta del periodo supera la del periodo comparable. Su lectura:

| Lectura | Regla |
|---|---|
| **Pico de un cliente** | Un solo cliente explica el 70 % o más del crecimiento del producto (crecimiento del cliente #1 ÷ suma del crecimiento de los clientes que lo suben) |
| **Tendencia** | Lo suben 3 o más clientes |
| **Pocos clientes** | Ninguna de las dos |

Sin clientes que lo suban no hay lectura. Cada producto trae además cuántos de esos clientes son Nuevos, Recuperados, Recurrentes u Ocasionales y cuántos compraron por proyecto. El producto se identifica con la misma clave y modelo de la pestaña Productos.

### Listas y totales

| Qué | Cuántos | Desde |
|---|---|---|
| Clientes del bloque de Inteligencia | Top 10 por crecimiento | $1,000 de crecimiento |
| Productos del bloque de Inteligencia | Top 5 por crecimiento | $1,000 de crecimiento |
| Productos por cliente | 3 | sin mínimo (los que más subieron) |
| Clientes por producto | 3 | sin mínimo (los que más lo subieron) |
| Clientes → Impulsan | Todos los que subieron, de 50 en 50 | más de $0 |
| Excel | Todos los clientes que subieron (páginas de 500) | más de $0 |

**Totales:** los clientes que suben (cantidad y monto) y el reparto por acción incluyen a todos los que subieron, no solo a los listados; además se informa cuántos quedan bajo el mínimo. El total de productos del bloque cuenta los productos que crecieron $1,000 o más (el mismo corte que su lista).

## Decisiones del gerente

- Perfil Recurrente = comprar en **3 de los 6 meses** previos.
- **Nuevo con proyecto = Dar seguimiento**: un cliente nuevo no se descarta como venta puntual aunque su primera compra sea un proyecto.
- **Ocasional con varias facturas = Dar seguimiento.**
- Mostrarlo en **Inteligencia** (resumen) y en **Clientes → Impulsan** (lista completa), con **descarga a Excel**.
- **Vista por producto**: qué clientes explican el alza de cada producto.

## Limitación conocida

"Nuevo" significa **nuevo en el historial cargado** (desde enero de 2024). Un cliente que ya compró la marca antes de esa fecha aparece como Nuevo, no como Recuperado. No se infiere nada fuera del historial.

## Pantallas

### Inteligencia → "Clientes que impulsan la venta"

1. Título con "N clientes suben · $monto", la línea de la comparación y la nota de las reglas.
2. Reparto por acción: Dar seguimiento, Cuidar y Venta puntual, cada una con su cantidad y monto.
3. "Principales clientes (N)": cliente (con enlace a su ficha), crecimiento, venta, periodo anterior, perfil con su motivo, última compra previa, tipo de venta con facturas y proyectos, productos que subieron y acción. Al pie, "y N más" y el enlace "Ver todos en Clientes → Impulsan".
4. "Productos que más crecen (N de M)": producto, crecimiento, porcentaje, clientes que lo suben, Nuevos/Recuperados, Recurrentes, con proyecto, peso del cliente #1 y lectura; debajo de cada producto, sus principales clientes con su peso.
5. Botón "Descargar Excel".

Sin ningún cliente que suba: "Ningún cliente compró más que en el periodo comparable." Antes del día hábil 10 de un mes abierto, el aviso de espera.

### Clientes → filtro "Impulsan"

Tabla con cliente, crecimiento, venta, periodo anterior, perfil, última compra previa, tipo de venta, productos que subieron y acción, con paginación y el botón de Excel. El contador del filtro es el total de clientes que subieron. En MB-004-HOTFIX1 las columnas largas (cliente, perfil, tipo de venta, productos) pasaron a partir el texto en varias líneas en lugar de encimarse.

### Descarga a Excel

- Archivo `clientes-que-impulsan-<MARCA>-<periodo>.xlsx`, generado en el navegador (SheetJS cargado solo al descargar); lee todas las páginas de la lista (máximo 100 páginas de 500).
- Hoja **Clientes**: clave, cliente, crecimiento, venta del periodo, periodo anterior, perfil, motivo, meses con compra (de 6 previos), última compra previa, primera compra, tipo de venta, facturas, proyectos, acción y, por cada uno de 3 productos, su nombre y su crecimiento.
- Hoja **Productos** (solo si se descarga desde Inteligencia): producto, crecimiento, venta del periodo, periodo anterior, crecimiento %, clientes que lo suben, Nuevos, Recuperados, Recurrentes, Ocasionales, clientes con proyecto, peso del cliente #1, lectura y clientes principales.
- Un dato faltante queda vacío, nunca 0.

## Endpoints

### `GET /api/brands/:brand/intelligence` — campo `drivers`

```text
drivers: {
  version: 'impulsores-v1',
  evaluable: boolean,            // false: mes abierto antes del día hábil 10
  customers: {
    count, amount, belowMinimum, // todos los que subieron
    byAction: { follow_up, care, one_off },   // cada una { count, amount }
    rows: [...]                  // top 10 desde $1,000, con perfil, tipo de venta, acción y 3 productos
  } | null,
  products: { count, rows: [...] } | null   // top 5 desde $1,000, con lectura y 3 clientes
}
```

Con `evaluable: false`, `customers` y `products` son `null`. Un mes posterior al corte de datos responde `drivers: null`. La respuesta ya traía `declineEvaluation` (EX-001-HOTFIX2).

### `GET /api/brands/:brand/customers?filter=impulsan`

- Parámetros: `period`, `limit` (por defecto 50, máximo 500) y `offset`. Orden: crecimiento descendente y, a igualdad, clave del cliente.
- Respuesta: `comparison`, `declineEvaluation`, `rulesVersion` (`impulsores-v1`), `counts` (activos, suben, bajan, por-recuperar e `impulsan` = total de clientes que subieron), `hasMore` y `rows` (cada fila con crecimiento, porcentaje, perfil, motivo, tipo de venta, facturas, proyectos, meses con compra, fechas de última y primera compra, acción y hasta 3 productos).
- Antes del día hábil 10 de un mes abierto: `reason: 'before-business-day-10'`, `rows: []` y `counts.impulsan: null`.

Alcance, marcas y periodo siguen las reglas de la ficha de marca. Los dos endpoints no usan costos (solo venta), así que no hay datos ocultos por acceso a costos.

## Rendimiento

Medido y validado por el gerente en producción el 2 dic 2026 (EXPLAIN, ZKTECO, noviembre 2026):

| Consulta | Tiempo |
|---|---|
| Clientes del mes con su perfil | 41 ms |
| Productos que crecen con sus clientes | 3 ms |
| Productos de los clientes listados | 140 ms |

`server/scripts/explainBrandIntelligenceQueries.js` tiene los tres bloques `impulsan: ...`, con el mismo SQL que envía el endpoint. Un mes abierto antes del día hábil 10 no lee nada.

## Validación funcional

Validada por el gerente en producción el 2 dic 2026, con ZKTECO, noviembre 2026:

- **154 clientes suben**, **+$2.98 M**.
- Por acción: **Dar seguimiento 122**, **Cuidar 21**, **Venta puntual 11** (suman los 154).
- Producto **SenseFace 2A = Tendencia**: lo suben 33 clientes, **+$1.01 M**. También aparecen SpeedFace V5L y MB460ID PLUS.

Pruebas automatizadas: `tests/services/brandIntelligenceDrivers.test.ts` (reglas, armado del bloque y SQL), `src/features/brand-insights/components/driversComponents.test.tsx` (pantalla) y casos en `tests/routes/brands.test.ts` y `tests/services/brandIntelligenceService.test.ts`. Suite completa al cierre: 269 archivos y 1,906 pruebas (1,903 que pasan y 3 que se omiten sin los archivos reales de exportación de NetSuite).

## Commits

| Commit | Entrega |
|---|---|
| `9a9fb58` | Paso 1, servidor: reglas, consultas, campo `drivers`, filtro `impulsan` y bloques de EXPLAIN |
| `cbac91b` | Paso 2, pantalla: bloque de Inteligencia, filtro "Impulsan" y descarga a Excel |
| `541c809` | MB-004-HOTFIX1: las columnas largas de las tablas parten el texto y ya no se encima |

## Restricciones preservadas

- Sin migraciones ni dependencias nuevas; `package.json` sin cambios.
- Los datos faltantes se muestran como faltantes: en el Excel quedan vacíos, nunca en 0, y la limitación del historial cargado se dice abiertamente (ver arriba).
- Cada clasificación es explicable: el perfil trae su motivo y la nota de la pantalla resume las reglas.
- Las reglas viven en el servidor (`impulsores-v1`); la pantalla solo representa el resultado.
- Reutiliza la ventana de la pestaña Ventas, las exclusiones de MB-003 y la espera del día hábil 10 de EX-001-HOTFIX2: no duplica ninguna regla.
