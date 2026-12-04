# PM Intelligence Workspace — Roadmap

## Estado actual

```text
Version: v0.57.0
Sprint: Production Platform Foundation (rama feature/production-platform-foundation-v0.57.0)
Estado: v0.57.0 cerrada; backend desplegado en producción en 543c926 y frontend publicado por última vez el 28 oct 2026
```

## Orden estratégico de ejecución

1. Forecast Workspace — completado.
2. Pricing Laboratory Workspace — completado.
3. Executive Workspace preparado para Purchasing — completado con EW-001 y corregido funcionalmente con EW-001-HOTFIX1.
4. Purchasing Visibility Workspace — completado con PVW-001 (foundation) y PVW-002 (workspace y analítica).
5. Production Platform Foundation — completado en v0.57.0: plataforma PostgreSQL, autenticación, Settings, Actions, búsqueda global y SQL-002.

## Forecast Workspace

| Entrega | Alcance | Estado |
|---|---|---|
| FW-001 | Data Foundation, contratos, fuentes, granularidades y readiness | Completado |
| FW-002 | Forecast Engine y proyección base | Completado |
| FW-003 | Forecast Intelligence, cobertura, riesgo y sustituciones por producto | Completado |
| FW-004 | Workspace Model, comparación de escenarios y priorización ejecutiva | Completado |
| FW-005 | Forecast Workspace UI | Completado |
| FW-006 | Resumen ejecutivo y exportación base | Completado · base reemplazada por FW-010 |
| FW-007 | Project & Project Billing Data Foundation | Completado |
| FW-008 | Project Billing Reconciliation | Completado |
| FW-009 | Project-Aware Forecast Engine | Completado |
| FW-010 | Forecast UI & Export Final Closure | Completado |

FW-001 establece que Forecast es un dominio derivado del Business Repository. Utiliza ventas históricas como fuente obligatoria y objetivos, días laborales, inventario y Product Master como contextos enriquecedores. Purchasing permanece como fuente futura opcional y no bloqueante.

FW-002 implementa el baseline determinista para portafolio, marca y producto. Combina ritmo del periodo, promedio histórico, tendencia reciente y referencia estacional cuando cada componente está disponible. También activa los escenarios conservador, esperado y acelerado con confianza y explicabilidad.

FW-002 Hotfix 1 corrige únicamente el contrato de prueba de `recentTrendRate`: la tasa se expresa contra el último periodo cerrado. No modifica el algoritmo productivo ni sus resultados de proyección.

FW-003 conecta el baseline por producto con Inventory y Product Master. Calcula demanda restante, cobertura disponible y con entradas agregadas, riesgo de agotamiento, exceso, productos sin demanda proyectada y rutas de sustitución. No inventa fechas de llegada y mantiene Purchasing como fuente futura.

FW-004 compone los resultados de FW-002 y FW-003 en `ForecastWorkspaceModel`. Incorpora comparación de escenarios, resumen ejecutivo, agregación por marca, filtros, rankings, explainability y contratos de navegación sin duplicar fórmulas del Core.

FW-005 utiliza `ForecastWorkspaceModel` como unica fuente y entrega la interfaz visual completa con escenarios, KPIs, filtros, cobertura, marcas, rankings, explainability y estados sin datos.

FW-006 entrega la infraestructura de resumen ejecutivo, exportación Excel e impresión/PDF. El cierre definitivo se reabre al identificar que la proyección debe separar venta transaccional, facturación real por proyectos y pipeline maduro pendiente.

FW-006 Hotfix 1 alinea la narrativa ejecutiva `on-track` con el objetivo mensual. No cambia fórmulas, resultados, escenarios ni el contrato de exportación.

FW-007 incorpora en Data Center y Business Repository los dominios Proyectos, Facturación de proyectos y Tipos de cambio mensuales. La fundación conserva el monto original, la moneda, el documento, el status, la fecha estimada de facturación y la trazabilidad necesaria para evitar doble conteo.

FW-008 concilia los números de factura contra Sales Repository, identifica la facturación neta de proyectos en MXN y materializa series históricas transaccionales por periodo y marca. Las excepciones se bloquean para evitar doble conteo.

FW-009 reconstruye el Forecast con componentes por origen: baseline transaccional, facturación real de proyectos y pipeline maduro convertido a MXN. Los proyectos 03–04 se mantienen como upside separado y los bloqueos de calidad impiden declarar oficial un cierre incompleto.

FW-010 conecta la UI, el resumen ejecutivo, la impresión/PDF y la exportación Excel con `project-aware-v1`. La pantalla publica el desglose por origen, pipeline incluido y potencial, calidad, tasas, incidencias y disponibilidad oficial. El libro ejecutivo incorpora la séptima hoja `Pipeline de Proyectos` y conserva la trazabilidad completa del cálculo. Forecast Workspace queda cerrado funcionalmente de FW-001 a FW-010.

FW-010 Hotfix 1 corrige el fixture del estado listo para cargar una fundación mínima de Proyectos y Facturación de proyectos. Se preservan los bloqueos productivos cuando esas fuentes no están disponibles.

FW-010 Hotfix 2 separa la conciliación del periodo actual de la calidad histórica. Los documentos posteriores al corte de Ventas quedan pendientes, las excepciones históricas reducen confianza y los anulados solo bloquean cuando conservan impacto financiero.

FW-010 Hotfix 3 corrige la cobertura del periodo actual cuando no existen documentos elegibles para conciliación. Los pendientes posteriores al corte permanecen auditables, pero no reducen artificialmente la cobertura ni bloquean el Forecast oficial.

## Pricing Laboratory Workspace

| Entrega | Alcance | Estado |
|---|---|---|
| PL-001 | Data Foundation, contratos, Price Repository, indices y calidad | Completado |
| PL-002 | Pricing Data Center Import & Reconciliation | Completado |
| PL-003 | Price Engineering Engine & Scenario Evaluation | Completado |
| PL-004 | Pricing Group Templates & Commercial Guardrails | Completado · Hotfix 1 |
| PL-005 | Pricing Laboratory Workspace Model & Scenario Orchestration | Completado |
| PL-006 | Pricing Laboratory UI & Interactive Scenario Builder | Completado |
| PL-007 | Pricing Scenario Executive Comparison & Export | Completado |
| PL-008 | New Product & Brand Price Design from Cost | Completado |
| PL-009 | New Product & Brand Batch Pricing Matrix | Completado |
| PL-010 | Batch Pricing Sensitivity & Common Factor Feasibility | Completado |
| PL-011 | Multi-Tier Margin Architecture & Discount Ladder | Completado |
| PL-012 | Volume-Weighted Pricing & Portfolio Mix Simulation | Completado |
| PL-013 | Cost & Exchange Rate Sensitivity Stress Test | Completado · Hotfix 1 |
| PL-014 | Landed Cost & Price Waterfall Simulation | Completado |
| PL-015 | Price Corridor, Maximum Discount & Margin Floor Simulation | Completado |

PL-001 incorpora `BusinessPrice` y `BusinessPriceScenario` como contratos publicos del Business Core. Los precios conservan costo, lista, venta, moneda, vigencia y trazabilidad; GP, margen, descuento y factor se derivan mediante invariantes deterministicas. Los escenarios se almacenan separados y nunca alteran el precio base.

PL-001 agrega indices por producto, marca, moneda, banda de margen, Gross Margin, Gross Profit, precio vigente y Pricing Group. `repository.prices` devuelve copias aisladas y publica resumen y calidad de datos.

PL-002 conecta Data Center con fuentes canonicas y con el reporte ERP de costos y precios. Separa hechos MXN y USD, impide cruces de moneda, conserva trazabilidad, persiste Pricing en IndexedDB v8 y recalcula la conciliacion contra Product Master. La importacion no infiere promociones ni politicas comerciales.

PL-003 incorpora `price-engineering-v1` como laboratorio puro de calculo. Evalua escenarios descartables por precio, descuento, margen objetivo, GP objetivo, factor o descuento adicional compuesto; compara contra el precio actual y aplica exclusivamente restricciones suministradas por el usuario. El motor no persiste resultados, no modifica BusinessPrice y no escribe en otros dominios.

PL-004 incorpora un catálogo de plantillas Silver, Gold, Platinum, promoción, proyecto y personalizado sin valores numéricos predeterminados. Cada escenario exige una base explícita, puede limitarse por marca, producto y moneda, y combina guardrails suministrados por el caller con precedencia determinística. Los resultados siguen siendo temporales y no escriben precios ni datos fuera del laboratorio.

PL-004 Hotfix 1 elimina una advertencia de análisis estático en la prueba de aislamiento del catálogo. No altera contratos, plantillas, guardrails ni comportamiento productivo.

PL-005 incorpora `pricing-workspace-v1` como modelo único para la interfaz. Selecciona el precio vigente por producto y moneda, publica opciones de selección, orquesta plantillas y escenarios almacenados, conserva el orden de comparación y centraliza métricas, deltas, señales, guardrails, issues y explainability. El modelo nunca recomienda ni selecciona automáticamente un precio, no persiste resultados y no escribe fuera del laboratorio.

PL-006 conecta `/pricing` con ese modelo e incorpora selección de producto y moneda, constructor de escenarios, guardrails explícitos, comparación, selección visual y explainability. Todo el estado nuevo vive en memoria y las referencias almacenadas permanecen de solo lectura.

PL-007 incorpora `pricing-executive-comparison-v1`, selección documental de escenarios calculables, matriz contra precio vigente, exportación Excel de cinco hojas e impresión/PDF enfocada. Toda salida declara `SIMULACIÓN SIN EFECTO COMERCIAL`, conserva bloqueos y advertencias, y no persiste ni publica precios.

PL-008 corrige la dependencia exclusiva de precios existentes. Incorpora `price-design-v1` y un modo `Nuevo producto / marca` que parte del costo, moneda, descuento y objetivo explícito para derivar precio de lista, venta neta, factor de lista, factor neto, GP y margen. El usuario puede comparar 32%, 34% o cualquier otro descuento como diseños independientes sin crear productos ni registros de precio.

PL-009 incorpora `price-batch-design-v1` para calcular una familia completa de productos nuevos contra varios descuentos. Compara el factor individual requerido con un factor común máximo, promedio o explícito; publica cumplimiento y agregados por descuento; acepta pegado desde Excel y exporta la simulación a Excel o PDF sin crear ni modificar datos comerciales.

PL-010 incorpora `price-batch-sensitivity-v1` para evaluar varios factores comunes explícitos contra toda la matriz de productos y descuentos. Publica mínimos matemáticos por descuento y global, cobertura, bandas de factibilidad, excepciones por producto, resúmenes por factor y exportación documental. Ningún mínimo se presenta como recomendación, aprobación o instrucción para publicar precios.

PL-011 incorpora `price-tier-ladder-v1` para definir niveles comerciales con descuentos y objetivos distintos. Calcula el factor mínimo por nivel, identifica el nivel y producto limitantes, evalúa factores candidatos contra toda la escalera y exporta cobertura, GP, margen y excepciones. Los nombres Silver, Gold, Platinum u otros funcionan únicamente como etiquetas; todos los descuentos y objetivos siguen siendo explícitos.

PL-012 incorpora `price-portfolio-mix-v1` para comparar mezclas explícitas de cantidades contra factores y descuentos. Publica venta, GP, margen consolidado, factor neto ponderado, cobertura por volumen y concentración por producto. Las cantidades son supuestos temporales y no crean Forecast, presupuesto, demanda, inventario o compromisos.

PL-013 incorpora `price-cost-fx-stress-v1` para fijar precios de lista candidatos con costo base y tipo de cambio de referencia, y después medir su exposición bajo variaciones explícitas de costo y tipo de cambio. Publica impacto ponderado, GP, margen, cobertura, factor mínimo requerido y escenario crítico sin consultar tasas en vivo ni modificar costos o precios.

PL-013 Hotfix 1 corrige únicamente la expectativa automatizada de `convertedBaseCost`: el costo base convertido usa el tipo de cambio de referencia, mientras el costo estresado usa la variación de costo y el tipo de cambio del escenario. El motor productivo no cambia.

PL-014 incorpora `price-landed-cost-waterfall-v1` para construir costo aterrizado mediante componentes explícitos y secuenciales. Soporta porcentajes sobre compra o subtotal acumulado, cargos por unidad, totales distribuidos por cantidad o valor, rebates, alcance por producto, escenarios de costo/TC/componentes y trazabilidad del impacto sobre GP y margen. No crea registros contables ni persiste costos.

Pricing Laboratory queda cubierto para producto existente, diseño individual previo al catálogo, diseño por lote de nuevas marcas, sensibilidad de factores comunes, arquitectura comercial multinivel, simulación ponderada de mezcla, stress de costo/TC y construcción de costo aterrizado. Price DNA, recomendaciones automáticas, aprobaciones y publicación de precios permanecen fuera del alcance vigente. Cualquier evolución futura debe preservar el carácter temporal, explicable y no transaccional del laboratorio.

PL-015 convierte los objetivos explícitos de margen y GP en pisos matemáticos por producto. Evalúa el descuento máximo soportado, la distancia de seguridad y el factor mínimo bajo escenarios de costo y tipo de cambio, usando costo de compra convertido o landed cost explícito. No incorpora buffers ocultos, aprobaciones ni persistencia comercial.

## Executive Workspace — PURCHASING READINESS

| Entrega | Alcance | Estado |
|---|---|---|
| EW-001 | Multi-Domain Foundation & Purchasing Readiness | Completado |
| EW-001-HOTFIX1 | Executive Navigation, Global Period Context & Contextual Attention Queues | Completado |

EW-001 independiza `ExecutiveWorkspaceModel` de `WorkspaceContextModel`, integra un builder y un hook ejecutivos propios y publica disponibilidad, cobertura, frescura e incidencias para Sales, Inventory, Forecast, Pricing y Purchasing.

EW-001-HOTFIX1 convierte la pantalla ejecutiva en una antesala operativa: incorpora navegación real, tendencias comerciales, selector global de periodo, semántica correcta de atención y colas contextuales que abren exactamente los productos, marcas o clientes representados por cada KPI. La clasificación de clientes utiliza historial real y umbrales de 90 días para inactividad y 180 días para pérdida.

Purchasing queda técnicamente listo para evolución consultiva con órdenes y solicitudes de compra normalizadas, Inventory, Product Master y Forecast completo. EW-001 y su hotfix no crean el Workspace de Purchasing ni incorporan decisiones automáticas.

## Purchasing Visibility Workspace — PVW-001 y PVW-002 COMPLETADOS

| Entrega | Alcance | Estado |
|---|---|---|
| PVW-001 | Purchasing Data Foundation & Import Contracts | Completado (v0.55.0) |
| PVW-002 | Purchasing Workspace, Analytics, Inventory & Forecast Intelligence | Completado (v0.56.0) |

PVW-001 incorpora contratos e importadores normalizados para órdenes de compra y solicitudes de compra, persistencia e hidratación desde Data Center, entidades y builders del Business Core, índices derivados, queries y reportes de calidad.

La identidad operativa canónica utiliza `purchaseOrderNumber` —procedente de `Document Number`— para órdenes de compra y `purchaseRequestNumber` —procedente de `ID`— para solicitudes de compra. Los campos `Internal ID` se conservan únicamente para trazabilidad técnica y no funcionan como identidad primaria de negocio.

El Workspace visual de Purchasing y sus analíticas consultivas quedaron fuera del alcance de PVW-001 y llegaron con PVW-002.

PVW-002 incorpora analítica de compras (totales, vínculo de solicitudes con órdenes de compra y ciclo de solicitud a orden), el Purchasing Workspace con enrutamiento manual desde Data Center, inteligencia de inventario con detalle de acciones de abasto y detección de sobrecompra contra Forecast. No se define todavía una entrega PVW posterior.

## Inventory Workspace — CERRADO

| Entrega | Alcance | Estado |
|---|---|---|
| IW-001 | Inventory Import Plugin | Completado |
| IW-002 | Inventory Business Model & Repository | Completado |
| IW-003 | Inventory Analytics | Completado |
| IW-004 | Risk & Opportunity Engine | Completado |
| IW-005 | Inventory Workspace UI & undated snapshot support | Completado |
| IW-006 | Executive Summary, Excel Export & Closure | Completado |
| IW-006.1 | Category ABCE, Superseded & Direct Substitute Enrichment | Completado |

IW-006 añade una lectura ejecutiva determinística, exportación Excel bajo demanda y consistencia completa entre filtros, KPIs, rankings, riesgos, oportunidades y posiciones exportadas.

IW-006.1 conecta Inventory Workspace con los atributos persistidos de Product Master para filtrar por categoría de valor y analizar Superseded y sustitutos directos, sin duplicar esos datos en el dominio de inventario.

## Product Workspace — Catalog Replacement Visibility

| Entrega | Alcance | Estado |
|---|---|---|
| PW-006.1 | Superseded, sustituto directo e inventario del reemplazo | Completado |
| PW-006.1.1 | Reubicación de la ruta de sustitución dentro del Executive Hero | Completado |

PW-006.1 incorpora la ruta de sustitución dentro del expediente del SKU. La información se obtiene del Product Master y la disponibilidad del reemplazo se consulta desde Inventory Repository, sin alterar las reglas del Product Decision Core.

PW-006.1.1 optimiza la composición visual al colocar la ruta de sustitución inmediatamente debajo de Riesgo comercial y Potencial de recuperación dentro del Executive Hero, conservando intacto el contrato funcional del panel.

## Architecture Sprint A-002 — CERRADO

| Commit | Alcance | Estado |
|---|---|---|
| A-002.1 | Business Cube Metrics Foundation | Completado |
| A-002.2 | Business Cube Engine Consolidation | Completado |
| A-002.3 | Business Targets Domain | Completado |
| A-002.4 | CommercialTargetQueries | Completado |
| A-002.5 | Target Attainment Engine | Completado |
| A-002.6 | Business Snapshot | Completado |
| A-002.7 | Health Score Engine | Completado |
| A-002.8 | Narrative Engine & Executive Brief | Completado |
| A-002.9 | Architecture Hardening | Completado |
| A-002.9.1 | Architecture Test Isolation | Completado |

El Core dispone de fachada pública, formatos compartidos y pruebas de límites arquitectónicos.

A-002.9.1 es un hardening correctivo que separa las pruebas de arquitectura basadas en Node de la compilación de la aplicación productiva.

## Brand Workspace — CERRADO

| Entrega | Alcance | Estado |
|---|---|---|
| B-001 | Brand Intelligence Workspace | Completado |
| v0.57.0 | Comparativo comercial, planes, YoY, YTD, proyección anual, consolidación en Brand Workspace e identidad canónica de STREAMAX | Completado |

Brand Workspace es la primera interfaz conectada al Core. El botón Copilot de la barra superior todavía no tiene funcionalidad.

## Production Platform Foundation — v0.57.0 CERRADO

| Frente | Alcance | Estado |
|---|---|---|
| Data Platform | Backend Node/Express sobre PostgreSQL; 11 dominios persistidos en el servidor con importación por chunks, auditoría y cancelación | Completado |
| Auth | Login con Google, sesiones en PostgreSQL, cierre de sesión y endurecimiento básico del servidor | Completado |
| Settings | Usuarios, roles, asignación de marcas y autorización por rol y por marca | Completado |
| Actions | Actions Workspace, acciones por PM y agregados de negocio en el servidor | Completado |
| Búsqueda global | Búsqueda desde la barra superior resuelta con SQL en el servidor | Completado |
| Forecast | Conciliación de facturación de proyectos en el servidor y ajustes de calidad | Completado |
| UI | Navegación en sidebar, navegación móvil y tema Tecno | Completado |
| SQL-002 | Analítica de ventas en SQL (ver sección propia) | Completado |

Despliegue: backend en producción en `543c926`; frontend publicado por última vez el 28 oct 2026.

## Plataforma PostgreSQL

El backend vive en `server/` y persiste los datos en PostgreSQL mediante migraciones SQL numeradas que se aplican manualmente (procedimiento en `CLAUDE.md` §12). Desde la `035`, cada migración nueva lleva su rollback en `server/migrations/rollback/`.

| Migraciones | Contenido |
|---|---|
| 001–011 | Tablas base de importaciones y de los datasets |
| 012–026 | Staging para importación por chunks, identidades lógicas, ajustes de importación y clientes |
| 027–030 | Usuarios, roles y asignación de marcas |
| 031–032 | Agregados de negocio por marca, cliente y periodo, y acciones por PM |
| 033 | Alias canónico de STREAMAX |
| 034 | Propiedad de los agregados de negocio |
| 035 | Caché de dueños de respaldo de productos (SQL-002) |

## Sales Analytics en servidor — SQL-002

| Entrega | Alcance | Estado |
|---|---|---|
| SQL-002 | Segmentación de ventas en SQL: diagnóstico, summary, group-by, filtros, facetas, detalle, API y overlay en Sales Workspace | Completado |
| SQL-002 | Persisted fallback owner cache (`543c926`) | Desplegado en producción el 30 oct 2026 |

SQL-002 persiste los dueños de respaldo de productos en la vista materializada `sales_fallback_owner_candidates` (migración 035), para que la segmentación de Sales Analytics no reconstruya la identidad de producto sobre todo `sales_facts` en cada consulta. Despliegue en producción: migración 035 aplicada, backend reiniciado, validación funcional correcta e importaciones de ventas y productos correctas.

## Seguridad — SEC-001

| Entrega | Alcance | Estado |
|---|---|---|
| SEC-001 (S2) | Importaciones del Data Center (`POST /api/data/*/import`, `/imports/*`, `targets/import` y `POST /api/data/exchange-rates`) limitadas a roles con alcance total (`scope = 'all'`) y escritura (`requireDataImportAccess`) | Desplegado y validado en producción el 12 nov 2026 |
| SEC-001 (S3) | `POST /api/data/sales/analytics/*` (summary, group-by, filter-options, detail-rows) deja de exigir escritura: los roles de solo lectura (engineering) ya pueden usar la segmentación de ventas | Desplegado y validado en producción el 12 nov 2026 |

SEC-001 atiende los hallazgos S2 y S3 de la auditoría. Solo backend y sin migraciones. Los PMs (`scope = 'assigned'`) conservan la creación y edición de acciones (`requireWriteAccess` en `/api/actions` sin cambios), pero ya no pueden importar ni reemplazar datos. La analítica de ventas sigue protegida por `requireAuth`, `loadAuthenticatedUser` y la validación de alcance y marcas de su propio router.

## Seguridad — SEC-002

| Entrega | Alcance | Estado |
|---|---|---|
| SEC-002 (S4) | Dependencias vulnerables: se quitan `axios` y `@tanstack/react-query` (sin uso), `npm audit fix` en raíz y `server/`, y `xlsx` 0.18.5 se sustituye por SheetJS 0.20.3 desde `cdn.sheetjs.com` | Implementado · pendiente de validación funcional y despliegue |

SEC-002 atiende el hallazgo S4 de la auditoría. Después del cambio, `npm audit --omit=dev` reporta 0 vulnerabilidades en la raíz y en `server/` (proxy-addr, body-parser y qs corregidos en `server/`). Sin migraciones.

- Bundle: rolldown 1.2 (vite 8.3) junta en `index` el código que se carga al arrancar, y eso metió `xlsx` en el bundle inicial. `executeImport` en el store del Data Center ahora carga `importService` bajo demanda, así que `xlsx` (492 kB) queda en su propio chunk y solo se descarga al importar o exportar. El JS al arrancar baja a 482 kB.

- `xlsx` se instala desde el tarball oficial de SheetJS, no desde el registro de npm: `npm audit` y `npm outdated` ya no lo revisan, así que sus actualizaciones se siguen a mano en `cdn.sheetjs.com`.
- Despliegue: cambian `package-lock.json` en la raíz y en `server/`, así que hace falta `npm ci` en ambos. El servidor de producción necesita acceso a `cdn.sheetjs.com` para instalar `xlsx`.

## Seguridad — SEC-003A

| Entrega | Alcance | Estado |
|---|---|---|
| SEC-003A (S1) | Visibilidad de costos por rol y marca en el backend: columna `app_roles.cost_access` (migración 037), costos ocultos en pricing, inventario, productos y órdenes de compra fuera del alcance del usuario, ETag con el alcance de costos y `cost_access` editable en Settings (API) | Implementado · pendiente de validación funcional y despliegue |
| SEC-003B | Interfaz de Settings para `cost_access` y protección del rol admin | Ver sección SEC-003B |
| SEC-003C | Costos en NULL en builders, engines, pantallas y exportaciones | Ver sección SEC-003C |

SEC-003A atiende el hallazgo S1 de la auditoría. Decisiones de negocio:

- admin, manager y pm ven costos; engineering no ve ningún costo.
- Con alcance `all` se ven todos los costos; con alcance `assigned`, solo los de las marcas asignadas (`brand_key()` de la marca de la fila contra las marcas del usuario).
- **Clientes, proyectos y facturación de proyectos no cambian: siguen completos para todos los roles.**
- Engineering sí ve utilidad bruta y margen en ventas de sus marcas asignadas; esto permite deducir el costo promedio vendido de esas marcas. Aceptado por la gerencia el 13 nov 2026.

Qué cambia en `GET /api/data/*`:

- `pricing`: solo filas de marcas dentro del alcance de costos. Sin acceso a costos, el dataset llega con cero filas y la misma forma.
- `inventory`: `unit_cost` e `inventory_value` en NULL fuera del alcance.
- `products`: `average_cost_usd`, `total_value`, `inventory_value_mxn` e `inventory_value_usd` en NULL fuera del alcance.
- `purchases`: `amount_foreign_currency` en NULL fuera del alcance.
- Las demás columnas y filas no cambian. El ETag de estos cuatro datasets incluye el alcance de costos y `DATASET_RESPONSE_FORMAT_VERSION` sube a 2.
- `PATCH /api/settings/roles/:roleKey` acepta `costAccess` (boolean). El rol admin no puede quedarse sin `cost_access`.

Despliegue: aplicar la migración 037 **antes** de reiniciar el backend; sin la columna, todas las rutas autenticadas responden 500. Para revertir, primero volver al código anterior y después aplicar el rollback de la 037. Verificación en `pm_intelligence_test` con `server/scripts/sec003aVerification.sql` (solo lectura).

## Seguridad — SEC-003B

| Entrega | Alcance | Estado |
|---|---|---|
| SEC-003B | Protección del rol admin y de los administradores activos, columna "Ver costos" en Settings y alcance de costos en el frontend | Implementado · pendiente de validación funcional y despliegue |

- `PATCH /api/settings/roles/:roleKey`: en los roles de sistema (`system_role`: admin y, hasta NAV-002B, analyst) rechaza con 400 cualquier cambio de alcance, escritura o estado, igual que ya lo bloquea la interfaz. El rol admin conserva `cost_access` (SEC-003A).
- `PATCH /api/settings/users/:id`: usa el mismo patrón transaccional del DELETE. Bloquea con `FOR UPDATE`, en orden de id, a quien hace el cambio, al usuario modificado y a todos los admins activos, y vuelve a verificar que quien hace el cambio siga siendo admin activo. Si el cambio le quita el rol admin o desactiva al último admin activo, responde 409 "Debe quedar al menos un administrador activo". Un admin puede degradarse a sí mismo si queda otro; su sesión refleja el cambio en la siguiente petición.
- Settings > Roles: columna "Ver costos" que envía `costAccess`. En el rol admin, los controles quedan deshabilitados con la nota "El rol Administrador siempre conserva acceso total".
- Settings > Usuarios: confirmación "Vas a quitarte permisos de administrador. ¿Continuar?" antes de que un admin cambie su propio rol o se deshabilite.
- Frontend: `costAccess` en `AuthenticatedUser`, `resolveCostVisibility` (espejo de `resolveCostScope`) y `normalizeBrandKey` en `src/features/auth/brandAccess.ts`, con prueba de paridad contra el servidor (incluido el alias STREAMAX).
- Sin migraciones.

## Seguridad — SEC-003C

| Entrega | Alcance | Estado |
|---|---|---|
| SEC-003C | Manejo de costos en NULL en builders, engines, pantallas y exportaciones | Implementado · pendiente de validación funcional y despliegue |

Antes de SEC-003C el NULL de costos se convertía en 0 en `buildBusinessInventory`, `buildBusinessPurchaseOrders`, `purchasingAnalytics` y el resumen de inventario del Data Center, así que Inventory, Forecast, Purchasing, el Data Center y las exportaciones mostraban $0 para costos ocultos. Decisiones de SEC-003C:

- Los valores de costo pasan a `number | null` en builders y engines. Los totales suman solo los valores presentes y cuentan los faltantes; si falta todo, el total es NULL. La UI solo lo representa.
- Presentación: sin acceso a costos, "Sin acceso a costo". Con alcance `assigned`, los totales que mezclan marcas dicen "Valor de tus marcas" (o la etiqueta equivalente). Un NULL de una marca fuera de alcance muestra "Sin acceso a costo"; un NULL de una marca permitida muestra "Sin dato". Nunca $0.
- Concentración de valor y `valueWeight` en riesgos de inventario: se calculan solo entre las posiciones con valor, con la suma de los valores presentes como denominador. Con alcance `assigned`, la explicación dice "sobre el valor de tus marcas". Si no hay ningún valor, no se calcula y todos quedan en +0. Con datos completos (admin) el resultado debe ser idéntico al actual, con una prueba que lo demuestre.
- Los campos de costo de Product master (`averageCostUsd`, `totalValue`, `inventoryValueMxn`, `inventoryValueUsd`) no se muestran en ninguna pantalla ni exportación; no requieren cambios.

Implementación:

- Reglas de suma en `src/core/business/analytics/costValues.ts`: los totales suman solo los valores presentes, cuentan los faltantes (`positionsWithoutValue`, `productsWithoutValue`, `linesWithoutAmount`, `rowsWithoutValue`) y quedan en NULL solo si falta todo; un conjunto vacío sigue en 0. Los NULL van al final de los rankings por valor.
- Presentación en `src/features/auth/costPresentation.ts` y `useCostVisibility`: "Sin acceso a costo", "Sin dato", etiquetas "de tus marcas" y las notas de alcance de las exportaciones de Inventory y Forecast.
- Una PO con líneas de varias marcas muestra el monto de las líneas visibles como "Parcial (tus marcas)".
- Settings > Usuarios recarga la página cuando un admin se quita el rol o se deshabilita, para que la interfaz refleje el cambio de inmediato.
- No regresión: `tests/services/sec003cNoRegression.test.ts` compara, con datos completos, inventario (totales, grupos, estados, participaciones), riesgos y oportunidades, catálogo, compras, forecast (Valor de inventario, Valor afectado y rankings) y el resumen del Data Center contra una línea base generada con el código anterior a SEC-003C.
- Executive Workspace, las colas de atención y Pulse no leen estos valores; no cambian.

## Seguridad — SEC-003D

| Entrega | Alcance | Estado |
|---|---|---|
| SEC-003D | Utilidad y margen ocultos a usuarios sin acceso a costos en ventas, Mi día, marcas, métricas, conciliación, analítica de ventas y acciones | Implementado · pendiente de validación funcional y despliegue |

- Misma regla de SEC-003A. Sin acceso: `null` (nunca 0) y `costHidden: true`; con acceso, igual que antes. `GET /api/data/sales` y `/api/data/targets` ocultan por fila y marca, el ETag de ventas incluye el alcance de costos y `DATASET_RESPONSE_FORMAT_VERSION` sube a 3.
- Un solo enmascarador (`server/services/costMasking.js`) aplicado a Mi día, directorio y encabezado de marca (incluido el `target` anidado), `/api/metrics/brands*`, la conciliación de proyectos, `/api/data/sales/analytics/*` y Acciones. Auditoría completa y efecto por rol en `docs/SEC-003D_OCULTAR_UTILIDAD_Y_MARGEN.md`.
- Cliente: `salesCostHidden` en `BusinessRepository`; Clientes, Productos, Mi día y el Data Center muestran "Sin acceso a costos" o "—".

## Operación — OPS-001

| Entrega | Alcance | Estado |
|---|---|---|
| OPS-001 | El backend no arranca sin las migraciones de las que depende, y script de migración con respaldo verificado | Implementado · pendiente de validación funcional y despliegue |

Incidente del 13 nov 2026: la 037 no se aplicó en producción (el `pg_dump` salió en 0 bytes y la migración falló por "must be owner of table app_roles"), el backend se reinició con el código nuevo y `/api/auth/me` respondió 500.

- `server/db/schemaCheck.js`: antes de `app.listen`, el backend verifica en `information_schema` la lista `REQUIRED_SCHEMA` (hoy, la tabla `data_cache_version` de la 036 y `app_roles.cost_access` de la 037). Si falta algo, escribe "Falta la migración NNN: …" por cada faltante y termina con código 1, sin reintentar. Si PostgreSQL no responde, reintenta cada 5 segundos hasta 24 veces ("Esperando a PostgreSQL… intento n/24") y, si se agotan, termina con "No se pudo verificar el esquema: …". Cada migración futura que agregue una tabla o columna que el código lea se agrega a esa lista.
- `server/scripts/apply-migration.sh` (se ejecuta con `bash server/scripts/apply-migration.sh server/migrations/NNN_….sql`): respaldo con `pg_dump` como `postgres` en `~/respaldos/pm_intelligence_db_pre_<NNN>_<fecha>.dump` con `umask 077`; se detiene si pesa menos de 1 MB; aplica con `sudo -u postgres psql -d pm_intelligence_db -v ON_ERROR_STOP=1 -1`; se detiene con un mensaje claro si `psql` falla; lista los requisitos de `REQUIRED_SCHEMA` que sigan faltando, con la misma consulta del backend, e indica reiniciar el servicio sin hacerlo por su cuenta.
- CLAUDE.md §12: `app_users`, `app_roles` y `app_user_brand_assignments` son de `postgres`, no de `pm_intelligence`; las migraciones se aplican con el script.

## Seguridad — SEC-004

| Entrega | Alcance | Estado |
|---|---|---|
| SEC-004 (S5, S6 y timeouts de S8) | Sesión, login, límites de peticiones y timeouts de PostgreSQL | Implementado · pendiente de validación funcional y despliegue |

Hallazgos atendidos:

- **S5 — Sesión y login.** `/signin/google` regenera la sesión (`req.session.regenerate()`) antes de guardar el usuario, para evitar la fijación de sesión. Valida el CSRF de Google: el campo `g_csrf_token` del formulario y la cookie `g_csrf_token` deben existir y ser iguales; si no, redirige a `/?auth_error=csrf` sin verificar la credencial. Se eliminó `POST /api/auth/google`, que el frontend no usaba (el login es `ux_mode: 'redirect'`).
- **S6 — Límites.** `/signin/google`: 20 intentos por 15 minutos por IP, después redirige a `/?auth_error=rate_limited`. `/api/search` y `/api/data/sales/analytics/*`: 120 peticiones por minuto por usuario (o por IP sin sesión), después 429 JSON. Cuerpos: JSON de 100 kb y formularios de 20 kb en general; las rutas de importación (chunks, `/import`, `targets/import` y `POST /api/data/exchange-rates`) aceptan 10 MB, y solo después de `requireAuth`, `loadAuthenticatedUser` y `requireDataImportAccess`. Un cuerpo mayor responde 413 JSON. LoginPage muestra los mensajes de `csrf` y `rate_limited`.
- **S8 — Timeouts.** `statement_timeout` (2 min) e `idle_in_transaction_session_timeout` (1 min) en el pool; 15 min solo en transacciones de importación con refresco de agregados (`finalizeSalesChunkImport`, `importSalesDataset` y `finalizeProductChunkImport`, con `SET LOCAL statement_timeout = '15min'`).

Los contadores de límite viven en memoria: se reinician con el backend y suponen un solo proceso. El límite de cuerpo de nginx (`client_max_body_size`) es independiente y se revisa en producción. Sin migraciones.

## Data Center — DC-001

| Entrega | Alcance | Estado |
|---|---|---|
| DC-001 | Sección "Fuentes de NetSuite" al inicio del Data Center para la carga semanal manual | Implementado · pendiente de validación funcional y despliegue |

- Una fila por importador con el reporte de NetSuite, el botón "Abrir en NetSuite", la última carga, el corte de datos y el estado ("Al día", "Atrasado", "Sin datos" o "Fuente sin configurar"), con color y texto.
- Fuentes configuradas en `src/features/data-center/config/netsuiteSources.ts`: ventas (reporte "TS - Detalle de ventas PM"), inventario (reporte "TS - Reporte de inventario por sucursal"), proyectos (búsqueda guardada "TS - Mis Proyectos PMs") y facturación de proyectos (búsqueda guardada "TS - Facturas por proyecto por item"), cada una con `staleAfterDays: 7`. Los demás importadores aparecen como "Fuente sin configurar" hasta confirmar su reporte.
- Última carga: fecha del último import completado de cada dataset en el store. Corte: fecha máxima de venta (`salesSummary.periodEnd`) y fecha de snapshot de inventario (`inventorySummary.periodEnd`). El estado se mide desde el corte o, sin corte, desde la última carga, comparando la fecha local del navegador (AAAA-MM-DD, sin horas).
- Solo frontend, sin cambios de permisos: se ve donde ya se ve el Data Center. La carga sigue siendo manual (exportar de NetSuite y arrastrar al Data Center).

## Data Center — DC-002

| Entrega | Alcance | Estado |
|---|---|---|
| DC-002 | Importar el inventario tal como sale de NetSuite ("TS - Reporte de inventario por sucursal"), sin normalizarlo a mano | Implementado · pendiente de validación funcional y despliegue |

- El parser detecta el preámbulo de NetSuite también para inventario: la fila de encabezado es la que contiene "Item" y "Marca". Si las sucursales vienen en celdas combinadas con las métricas en la fila siguiente, el encabezado se arma como "<SUCURSAL> <MÉTRICA>" (con `!merges`, o con el último grupo no vacío si no hay combinadas). La detección de ventas no cambia, y los archivos con encabezado en la fila 1 sin celdas combinadas (el V1 normalizado a mano) siguen el camino anterior: una prueba compara su resultado contra una línea base generada antes del cambio.
- Las filas de agrupación ("Inventory Item": texto en el artículo, sin marca, sin código y sin números) cuentan como filas ignoradas, no como errores.
- Alias de sucursales en un solo lugar (`importers/inventory/inventoryLocationAliases.ts`): `002 CDMX : CEDIS` → `CEDIS CDMX`, `002 CDMX : PROYECTOS` → `PROYECTOS`, `002 CDMX : VENTAS.` → `VENTAS CDMX`, `011 QUERETARO : VENTAS` → `VENTAS QRO`, `013 PUEBLA : VENTAS` → `VENTAS PUE`, `015 GUADALAJARA : VENTAS` → `VENTAS GDL`, `017 VERACRUZ : VENTAS` → `VENTAS VER`, `019 MERIDA : VENTAS` → `VENTAS MER`, `021 MONTERREY : CEDIS MTY` → `CEDIS MTY` y `021 MONTERREY : VENTAS` → `VENTAS MTY`. Se comparan sin mayúsculas, acentos, signos ni espacios repetidos. Una sucursal nueva conserva su nombre de NetSuite y el panel de importación muestra el aviso amarillo "Sucursal sin alias: …". "Total" se sigue ignorando.
- Fuentes de NetSuite (DC-001): la ayuda de inventario dice "Ejecutar el reporte, usar Exportar → Excel y arrastrar el archivo tal cual (no hace falta limpiarlo)".
- Verificación con el archivo real del 20 nov 2026 (no versionado): 4,677 artículos, las 10 sucursales con su nombre corto y, en cada artículo, la suma de "En Mano" de las sucursales igual a "Total En Mano". En esa exportación CEDIS CDMX y CEDIS MTY vienen vacías y el reporte no trae "Average Cost" en muchas posiciones; las posiciones sin costo quedan sin valor (SEC-003C).
- El reporte no trae fecha de corte, igual que el V1: el inventario se sigue importando sin `snapshotDate` y en Fuentes de NetSuite se mide por la última carga.

## Purchasing — PUR-001

| Entrega | Alcance | Estado |
|---|---|---|
| PUR-001 | Montos de Purchasing separados por moneda, sin conversión (hallazgo R9 de la auditoría) | Implementado · pendiente de validación funcional y despliegue |

- Decisión del negocio: los montos de compras se muestran por moneda y nunca se convierten con tipo de cambio.
- El engine (`purchasingAnalytics`) calcula totales, grupos (proveedor, comprador, marca y artículo), estados y aging en `amountsByCurrency`: por código de moneda (USD, MXN, …), con su monto, sus líneas sin monto (SEC-003C), órdenes, líneas, cantidad y vencidas. El código se normaliza (mayúsculas, sin espacios); una orden sin moneda va al grupo `SIN_MONEDA` ("Sin moneda") y se cuenta en `purchaseOrdersWithoutCurrency`. El campo `orderedAmountForeignCurrency`, que sumaba todas las monedas, ya no existe.
- `selectPurchasingCurrencyView` arma los rankings, el aging y los estados de una moneda: solo entran las órdenes de esa moneda, ordenadas por su monto en ella. El ranking por comprador no tiene montos (se arma con solicitudes). Los grupos que solo tienen solicitudes, sin órdenes, no aparecen en los rankings con monto.
- Purchasing Workspace: el KPI "Monto ordenado" muestra cada moneda ("USD $1,234,567 · MXN $890,123"), conserva "Monto de tus marcas" y "Sin acceso a costo"; un selector de moneda (USD por defecto) aplica a rankings y aging, e indica cuántas órdenes quedan en otras monedas; aviso amarillo con el número de órdenes sin moneda; cada PO se muestra con su propia moneda.
- Ningún otro módulo usa el monto de compras: no hay exportación de Purchasing, Executive solo usa la disponibilidad de los datasets y el resumen de importación del Data Center ya separaba por moneda.
- Pruebas: no regresión contra una línea base generada antes del cambio con datos solo en USD (mismos montos, faltantes y orden); datos mixtos USD + MXN sin sumas entre monedas; rankings por moneda; grupo "Sin moneda"; combinación con costos ocultos. En la línea base de SEC-003C se quitaron las 17 claves `orderedAmountForeignCurrency` (sus valores quedan en la prueba, que verifica que la separación por moneda los conserva); las órdenes de ese fixture son todas USD.

## Limpieza — R2

| Entrega | Alcance | Estado |
|---|---|---|
| R2 | Eliminar código muerto, rutas de backend sin uso y residuos versionados (hallazgo R2 de la auditoría), sin cambios de comportamiento | Implementado · pendiente de validación funcional y despliegue |

- Frontend: 60 archivos de producción en `src/` que no se alcanzan desde `src/main.tsx` (imports estáticos y dinámicos), 5,791 líneas: Pulse (`features/pulse`, `engine/pulseEngine.ts`, `engine/types.ts` y sus widgets de `atlas`), los widgets `atlas/widgets/executiveBrief` y `atlas/widgets/opportunity`, Brand Dashboard (`features/brand-dashboard`, `components/business/executive-briefing`, `core/insights`), componentes sin uso (`components/business/ranking`, `components/workspace/layout` y `toolbar`, `brand-workspace/components`, `shared/ui`), `core/business/metrics/revenueComparison.ts`, `datasetHealthAdapter.ts`, `ExecutiveInsightPanel.tsx`, `brandIntelligenceTypes.ts` de `features`, `salesPipeline.ts` y 10 índices que solo re-exportaban. Se eliminaron las 2 pruebas que solo cubrían widgets eliminados.
- Se conservan 5 archivos que no alcanza `main.tsx`: `buildConstants.d.ts` (tipos globales), `core/business/testing/createMinimalBusinessModel.ts` y los índices de `importers/inventory`, `importers/products` y `forecast-workspace`, que usan pruebas de código vivo.
- Backend: se eliminaron `GET /api/data/status` (`routes/dataStatus.js`) y las importaciones sin chunks `POST /api/data/sales/import` y `POST /api/data/inventory/import` con `salesImportService.js` e `inventoryImportService.js`; el frontend solo usa las importaciones por chunks. Las pruebas de refresco y `statement_timeout` (SEC-004) siguen vigilando `salesChunkImportService.js` y `productChunkImportService.js`. El límite de 10 MB para `/api/data/<x>/import` no cambia (lo usa `targets/import`).
- Residuos: se eliminaron `scripts/integrate-business-routes.mjs`, `IW006_CONTEXTO_ACTUAL.txt` e `IW006_PREPARAR_CONTEXTO.cmd`; `README_APLICACION.md`, `README_FIX.md`, `CHANGELOG_0.24.2.md` y `PRODUCT_MASTER_CONSOLIDATION_v0.24.5.md` se movieron a `docs/archive/`.

## Mi día — MD-001

| Entrega | Alcance | Estado |
|---|---|---|
| MD-001 | Backend de "Mi día": venta, cuota, avance, cierre por ritmo, brecha diaria, variación, GP, margen, clientes, productos, participación, estado, tendencia y atención de las marcas del usuario, más los clientes por recuperar | Implementado · pendiente de validación funcional y despliegue |

- `GET /api/my-day?period=YYYY-MM`: el periodo por defecto es el mes de la fecha de corte (`MAX(sale_date)`). Devuelve `dataCutoff`, `periodStatus` (`open`, `closed`), días hábiles (`elapsed`, `total`, `remaining`, lunes a viernes, `holidaysExcluded: false`), la ventana de comparación, las reglas (`rules`), el total de la cartera (`portfolio`) y una fila por marca (`brands`). Un periodo posterior al corte responde sin marcas (`reason: 'period-after-data-cutoff'`).
- `GET /api/my-day/lost-customers`: los clientes que compraban la marca y llevan 2 meses completos sin comprarla, con la misma regla y consulta que `/api/metrics/brands/:brand/lost-customers`, para todas las marcas del usuario (una fila por marca y cliente). Acepta `brand` solo dentro de las marcas del usuario, y `period`, `inactivePeriods`, `basePeriods`, `limit` y `offset`.
- Marcas: las asignadas al usuario (`app_user_brand_assignments`), nunca las que envía el cliente. Con alcance `all` y sin asignaciones, todas las marcas con venta o meta en el periodo o el anterior. Sin asignaciones y sin alcance `all`: 200 con `brands: []` y `reason: 'no-brand-assignments'`. Los alcances sin acceso comercial se rechazan con 403, como en `requireBrandScope`.
- Estado, tendencia, participación y atención usan las reglas de la tabla "Detalle ejecutivo por marca" de Executive: ±5 % para estable, caída de 15 % o más para atención, y el mismo comparativo contra el mes anterior cortado en los mismos días hábiles. La participación es dentro de la cartera del usuario. Una prueba de paridad compara umbrales, textos y fechas de corte (todos los días de 2024 a 2027) con el frontend.
- Ritmo: cierre proyectado = venta / días hábiles transcurridos × días hábiles del mes; brecha diaria = (cuota − venta) / días hábiles restantes. En el total de la cartera, la cuota, el avance y la brecha usan solo las marcas con meta. `target.workingDays` de `brand_targets` se devuelve como dato informativo y no se usa en el cálculo.
- Umbrales en `server/services/myDayRules.js` (`MY_DAY_RULES`). Límite de solicitudes de SEC-004 en `/api/my-day`. Sin migraciones; `/api/metrics/*` y `comparisonWindow` no cambian. En el frontend solo se exportan los dos umbrales de `brandIntelligence.ts` para la prueba de paridad.

## Mi día — MD-002

| Entrega | Alcance | Estado |
|---|---|---|
| MD-002 | Backend de disponibilidad de "Mi día": agotados, por agotarse y llegadas de órdenes de compra de las marcas del usuario; `view=all` para alcance `all`; estatus y fecha de última venta desde el inventario (migración 038) | Implementado · pendiente de validación funcional y despliegue |

- `GET /api/my-day/stock-alerts`: resumen con los primeros `limit` (20 por defecto) de cada lista, el total, la calidad de datos y la frescura de inventario, órdenes de compra y ventas (atrasado después de 7 días, igual que DC-001). `GET /api/my-day/stock-alerts/out-of-stock` y `/low-stock`: la lista completa, paginada con `limit` y `offset`.
- Fuente del artículo: el último import completado de inventario (por `import_id`). Llave: el código de "Item" en mayúsculas, sin espacios en los extremos y con espacios colapsados; es la misma llave para `purchase_orders.item_code` y `sales_facts.product_name`. Marca, estatus ("Estatus") y fecha de última venta ("Fecha de ultima venta") salen del inventario, no del Product Master. Existencia = suma de "En Mano" de todas las sucursales; por recibir (`pendingReceiptUnits`) = suma de "Cantidad Actual en Orden", que NetSuite ya calcula descontando lo recibido. No se usa la cantidad de las PO ni "Cantidad Actual en Tránsito" (traspasos entre sucursales).
- Agotados: todos los artículos `DE LINEA` con existencia total 0, sin excluir ninguno, ordenados por venta promedio mensual de los últimos 3 meses (mayor a menor); los que no vendieron en 3 meses van al final por fecha de última venta (más reciente primero) y los que nunca vendieron, al último. Por agotarse: `DE LINEA`, existencia > 0, venta neta > 0 y cobertura ≤ 30 días. Ventana de ventas en días calendario, de la fecha de corte de ventas hacia atrás 3 meses.
- Próxima llegada por artículo (`arrivalStatus`): `scheduled` (PO pendiente con fecha estimada ≥ corte), `overdue` (solo PO con fecha anterior al corte), `no-date`, `no-po-data` (en orden > 0 sin PO pendiente cargada) y `no-po` (en orden = 0; si aun así hay PO pendiente, se cuenta en `dataQuality.purchaseOrdersWithoutOnOrder`). PO pendiente = `Pending Receipt` o `Pending Bill`, solo líneas de producto; `Pending Supervisor Approval` no cuenta.
- `GET /api/my-day/arrivals`: una fila por PO pendiente con fecha estimada entre el corte y el corte + 14 días, más las atrasadas. Montos por moneda sin conversión (PUR-001); sin acceso a costos el monto es `null` con `costHidden: true`, nunca 0 (SEC-003A, misma condición que el servicio de compras).
- Un import de inventario sin estatus responde `reason: 'catalog-status-missing'`; los artículos sin estatus o sin marca se cuentan en `dataQuality`, nunca se infieren. "- Unassigned -" no se oculta.
- `view`: `mine` por defecto (comportamiento de MD-001); `view=all` solo con alcance `all` (403 sin él, 400 con un valor inválido) en `/api/my-day`, `/lost-customers`, `/stock-alerts` y `/arrivals`. El filtro `brand` solo se acepta dentro de las marcas del usuario.
- Migración 038: `catalog_status` y `last_sale_date` en `inventory_snapshots` y en `inventory_import_staging`, con rollback y entrada en `REQUIRED_SCHEMA`. No modifica datos y no sube `data_cache_version`; los datos llegan con la siguiente carga de inventario.
- Reglas en `server/services/myDayAvailabilityRules.js` (`MY_DAY_AVAILABILITY_RULES`), devueltas en `rules`. Sin índices nuevos.
- DC-001: la fuente "TS - Lista de PO con Item" (búsqueda guardada 3582, exportada a Excel) queda configurada para Órdenes de compra.
- Pendiente fuera de MD-002: el export de PO's solo trae PO con fecha del 1 oct al 25 nov 2026; hasta ampliar el filtro a todas las abiertas, habrá artículos con `no-po-data`.

## Mi día — MD-002-HOTFIX1

| Entrega | Alcance | Estado |
|---|---|---|
| MD-002-HOTFIX1 | Agotados completos: un registro por artículo de la última carga de inventario (`inventory_items`, migración 039), incluidos los artículos sin ninguna cantidad, y bandera de cobertura en "Mi día" | Implementado · pendiente de validación funcional y despliegue |

- Causa: el export crudo de NetSuite deja vacías las celdas en cero aunque traiga "Show Zeros". Desde IW-001 (importación por sucursal, 30 jul 2026) el normalizador solo genera posiciones con alguna cantidad, así que un artículo sin ninguna cantidad no llega a `inventory_snapshots`. Con el export del 26 nov 2026 se perdían 2,584 de 4,682 artículos, entre ellos 321 de los 649 `DE LINEA` agotados.
- Las posiciones no cambian: `inventory_snapshots`, `/api/data/inventory`, su ETag, el Inventory Workspace y la regresión V1 quedan igual.
- `buildInventoryItems` (frontend) arma un registro por artículo con los totales de todas las sucursales (celda vacía = 0), sin la fila "Inventory Item" ni las columnas "Total", a partir de las mismas posiciones normalizadas. Se sube en lotes de 500 a `POST /api/data/inventory/imports/:id/items`. Sin costos: si algún día se necesitan, se agregan pasando por `cost_access`.
- Al cerrar la carga, el servidor exige que los registros sean exactamente `expectedItemCount` y que la suma de En Mano, de en orden y de posiciones cuadre con las posiciones de la misma carga (tolerancia 0.0001). Si no cuadra, responde 422 con el detalle, revierte la carga y conserva la anterior. Solo se guardan los registros de la última carga.
- "Mi día" lee agotados y por agotarse de `inventory_items` cuando la carga tiene registros (`inventoryCoverage.complete: true`, `source: 'items'`). Una carga anterior solo tiene posiciones: usa las posiciones y responde `complete: false` con `reason: 'inventory-loaded-before-item-records'`, también en `outOfStock.complete` y `lowStock.complete`. Cada fila trae `positions` (0 = artículo sin ninguna cantidad).
- Migración 039: tabla `inventory_items` (llave `import_id`, `item_code`), creada como `postgres` con `GRANT SELECT, INSERT, DELETE` a `pm_intelligence`; rollback sin `CASCADE`; requisito en `REQUIRED_SCHEMA`; no sube `data_cache_version`. La ruta `items` usa el límite de cuerpo de importación (10 MB) después de la autenticación y el permiso de importación.
- Despliegue: backend antes que frontend (el frontend nuevo llama a la ruta `items`). Hasta recargar el inventario, "Mi día" marca la cobertura como incompleta.

## Mi día — MD-003

| Entrega | Alcance | Estado |
|---|---|---|
| MD-003 | Página "Mi día" (`/my-day`): indicadores, detalle de marcas, acciones prioritarias, clientes por recuperar, por agotarse, agotados y PO's por llegar, solo con `/api/my-day/*` y `/api/actions`; carga de datasets movida a `DataHydrationGate` | Implementado · pendiente de validación funcional y despliegue |

- Ruta `/my-day`, workspace `my-day` para todos los roles (incluido engineering) y entrada "Mi día" en el menú arriba de Executive. `/` sigue siendo Executive; el cambio de página de inicio queda para NAV-001.
- La página solo llama a `/api/auth/me`, `/api/my-day/*` y `/api/actions` con `authenticatedFetch` (una sesión expirada regresa al login). No descarga ningún `/api/data/*`. Cada bloque carga, falla y se reintenta por separado.
- `DataHydrationGate`: `main.tsx` ya no espera `hydratePersistedData()` antes de dibujar. Todas las rutas existentes quedan dentro del gate, que carga los datasets una vez por sesión y muestra "Cargando datos…" hasta tenerlos; `/my-day` queda fuera. La pantalla de login ya no descarga datasets. Eliminar la descarga global sigue siendo C-001.
- Encabezado: "Datos al corte", "Mis marcas / Todas" solo con alcance `all` y selector de periodo (mes de corte y los 11 anteriores). El periodo cambia indicadores, marcas y clientes por recuperar; inventario, por agotarse, agotados y PO's siempre van al corte, y cada bloque lo indica.
- Indicadores: venta (con cuota), avance contra el esperado (días hábiles transcurridos / totales), cierre por ritmo (`projectedRevenueWithTarget` con `projectedAttainment`, y el de todas las marcas como texto secundario) y brecha diaria. Nota: "Cuota, avance, ritmo y brecha consideran solo marcas con meta (N de M)". Colores del cierre por ritmo en un solo lugar (`PACE_THRESHOLDS`): verde ≥ 100 %, ámbar 90 a 99.9 %, rojo < 90 %.
- Detalle de marcas ordenado por venta, con enlace a la ficha de marca (mismo identificador que el modelo de negocio, prueba de paridad), estado y tendencia en español; `null` se muestra como "—" y la venta puede ser negativa.
- Acciones prioritarias: `status=open,in_progress,blocked&limit=500`, filtradas por las marcas del usuario con "Mis marcas" y ordenadas en el cliente por prioridad y vencimiento.
- Agotados con su total y "Ver todos" paginado; por agotarse con cobertura; próxima llegada con `arrivalStatus` en español (Programada, Atrasada, Sin fecha, Sin PO cargada, Sin PO). PO's por llegar con montos por moneda sin convertir y "Sin acceso a costo" en lugar de $0. Avisos de fuente atrasada y de inventario cargado antes de MD-002-HOTFIX1.
- Alcance `pricing` o `legacy` (o un 403 del servidor): "Mi día no está disponible para tu tipo de acceso".
- Sin cambios de backend ni migraciones.

## Mi día — MD-003-HOTFIX1

| Entrega | Alcance | Estado |
|---|---|---|
| MD-003-HOTFIX1 | Ajustes de presentación de "Mi día" encontrados en la validación en producción (26 nov 2026) | Implementado · pendiente de validación funcional y despliegue |

- PO's por llegar: pestañas "Por llegar (N)" (del corte a +14 días, de la más próxima a la más lejana) y "Atrasadas (N)" (antes del corte, de la más reciente a la más antigua), cada una con su paginación. Las 291 atrasadas ya no entierran a las que llegan pronto. Backend: parámetro aditivo `status=upcoming|overdue` en `GET /api/my-day/arrivals` (400 con otro valor); sin él la respuesta es la de MD-002, más el campo `status: 'all'`. `summary` siempre trae los conteos de ambos estatus.
- Clientes por recuperar: con `basePeriods = 1` una sola columna "Venta del mes base"; con más meses base, "Venta base" y "Prom. mensual". La decisión sale de `basePeriods` de la respuesta. Subtítulo construido desde la ventana: "Compraron en agosto de 2026 y no compraron ni en septiembre ni en octubre de 2026" (con más meses, "entre <inicio> y <fin>").
- Formato: todo `src/features/my-day` ya pasaba `es-MX` explícito; el "$60.174.004" del celular venía de un navegador sin los datos de es-MX que cae en "es" (España). Los números de "Mi día" usan es-MX solo si el navegador realmente lo formatea como en México (1,234.5) y si no en-US (mismos separadores); el símbolo de moneda se arma aparte ($ para MXN, el código ISO para otras). Prueba en `tests/architecture/myDayLocale.test.ts` que falla con `toLocale*`, `localeCompare` o `Intl.*` sin locale explícito, o con los formateadores compartidos.
- Selector de periodo: "Noviembre de 2026" (solo la primera letra en mayúscula), sin `capitalize` de CSS.
- Sin migraciones. Despliegue con reinicio del backend (cambia `server/routes/myDay.js` y `server/services/myDayAvailabilityRules.js`).

## Navegación — NAV-001

| Entrega | Alcance | Estado |
|---|---|---|
| NAV-001 | Menú por rol, "Mi día" como inicio, Panorama ejecutivo en `/executive`, navegación en español, buscador con Ctrl+K y "Datos al corte" en la barra superior | Implementado · pendiente de validación funcional y despliegue |
| NAV-002 | Rol de auxiliar vinculado a sus PMs (R3 de la auditoría) | Implementado (ver sección NAV-002) |
| NAV-002B | Retiro de los roles `legacy` (`analyst`, `viewer`, migración 041) | Implementado · pendiente de despliegue (ver sección NAV-002B) |

- Menú (`src/layouts/navigation/navigationConfig.ts`): Inicio (Mi día), Mi trabajo (Marcas, Clientes, Productos, Acciones), Análisis temporal (Ventas, Pronóstico, Inventario, marcados `temporary` para MB-001 y PR-001), Gerencia solo para admin y manager (Panorama ejecutivo, Pricing Lab, Compras; "Proyectos" reservado sin mostrarse) y Administración (Centro de datos con Calidad de producto debajo, Configuración). Los permisos no cambian: un PM puede seguir abriendo Panorama ejecutivo, Pricing Lab o Compras por URL o enlaces internos.
- Rutas: "Mi día" en `/` (todos aterrizan ahí después del login, sin descargar datasets); Panorama ejecutivo en `/executive` y cola de atención en `/executive/attention/:domain`. `/my-day` y `/attention/:domain` redirigen conservando parámetros.
- Español: menú, título de la barra superior y de la pestaña, h1, eyebrow, breadcrumbs y botones "Volver" de todas las pantallas, subtítulo de la marca ("Inteligencia comercial"). Los títulos de secciones internas (Executive Brief, Executive Score, AI Commercial Intelligence, Product Radar, Lost Customers, etc.) quedan para MB-001 y PR-001.
- Buscador: Ctrl+K / Cmd+K desde cualquier pantalla, con indicación visible; visible desde pantallas medianas; texto "Buscar cliente, modelo o marca"; el cliente usa `authenticatedFetch`. No descarga datasets.
- "Datos al corte" en la barra superior con `GET /api/status/data-cutoff` (solo sesión, sin alcance de marcas, con límite de solicitudes): fecha de corte de ventas, punto ámbar si alguna fuente tiene más de 7 días y fechas de ventas, inventario y compras al pasar el cursor. Se vuelve a consultar al regresar a la pestaña.
- Mientras sale NAV-002, "Mi día no está disponible para tu tipo de acceso" muestra enlaces a las pantallas que ese rol puede abrir.
- Sin migraciones. Despliegue con reinicio del backend (endpoint nuevo).

## Mi día — MD-003-HOTFIX2

| Entrega | Alcance | Estado |
|---|---|---|
| MD-003-HOTFIX2 | Cartera de "Mi día" con la venta de TODAS las marcas contra la cuota total | Implementado · pendiente de validación funcional y despliegue |

- Corrige la decisión 5 de MD-003 y la regla de cartera de MD-001 ("cuota, avance y brecha solo con marcas con meta"). Ahora el avance, la brecha, el cierre por ritmo, el avance del cierre y la brecha diaria de la cartera comparan la venta de todas las marcas (con y sin cuota) contra la suma de cuotas, igual que el reporte de avance de cuota (Alcance_cuota_marcas_GAP) y la regla DNR. Ejemplo: octubre 2026 con "Todas" pasa de 78.6 % a 80.4 % ($42,276,165 contra $52,551,606).
- `revenueWithTarget`, `projectedRevenueWithTarget` y `brandsWithTarget` se conservan como datos informativos. Por marca no cambia: una marca sin cuota sigue con avance nulo ("—").
- "Mi día": el cierre por ritmo muestra la proyección de todas las marcas con su avance (deja de decir "Todas las marcas $…"); nota "Avance, ritmo y brecha comparan la venta de todas las marcas contra la cuota total (N marcas sin cuota)". Los colores del cierre por ritmo usan el avance nuevo.
- Sin migraciones. Despliegue con reinicio del backend (`server/services/myDayRules.js`).

## Usuarios — NAV-002

| Entrega | Alcance | Estado |
|---|---|---|
| NAV-002 | Rol "Auxiliar" (`assistant`) vinculado a sus PMs: ve las marcas de ellos, sin costos ni Gerencia (pendiente R3 de la auditoría) | Implementado · pendiente de validación funcional y despliegue |

- Migración 040: rol `assistant` ("Auxiliar", alcance `assigned`, escritura solo para Acciones, sin costos; `cost_access` configurable en Configuración), CHECK `app_users_role_check` con los 7 roles y tabla `app_user_pm_links` (auxiliar–PM, llave del par, sin vincularse a sí misma, borrado en cascada, `GRANT SELECT, INSERT, DELETE` a `pm_intelligence`). Rollback: pasa las auxiliares a `analyst`, restaura el CHECK y borra tabla y rol, sin `CASCADE`. Sin datos de usuarios.
- Marcas efectivas (`server/services/effectiveBrands.js`): asignaciones propias más las de los PMs vinculados que estén activos y con rol `pm`. Las usan `loadAuthenticatedUser` (`requireBrandScope`, `resolveCostScope`, `/api/auth/me` y por tanto "Mi día", búsqueda, ventas y acciones) y Acciones. Una auxiliar sin PMs ni marcas se comporta como un PM sin marcas (mismo 403).
- Acciones: la auxiliar crea, edita y comenta acciones de las marcas a su alcance; puede editar las suyas y las de sus PMs vinculados; no puede asignar ni reasignar acciones a otros (el backend ya lo exigía con alcance total).
- Menú y acceso: Inicio, Mi trabajo y Análisis, como un PM; a diferencia del PM, sin acceso por URL a Panorama ejecutivo, Pricing Lab ni Compras. Sin Administración ni importaciones.
- Configuración (solo admin): "Auxiliar" en el selector de rol; para una auxiliar, "PMs a cargo" (solo PMs activos, nunca ella misma) con `GET`/`PUT /api/settings/users/:id/pms` y "Marcas efectivas" en solo lectura con el PM de donde viene cada una. Al pasar a una auxiliar a otro rol se borran sus vínculos; los vínculos hacia un PM se conservan pero solo cuentan mientras ese PM esté activo con rol `pm`.
- Los roles `analyst` y `viewer` no cambiaron en NAV-002: se retiraron en NAV-002B (migración 041).
- Despliegue: migración 040 antes de reiniciar el backend (la carga del usuario lee la tabla en cada petición).

## Usuarios — NAV-002B

| Entrega | Alcance | Estado |
|---|---|---|
| NAV-002B | Retiro de los roles heredados `analyst` y `viewer` y del alcance `legacy` (pendiente R3 de la auditoría) | Implementado · pendiente de despliegue |

- Migración 041: guarda de seguridad que falla con un mensaje claro (`RAISE EXCEPTION`) y no cambia nada si algún usuario conserva `analyst` o `viewer`; CHECK `app_users_role_check` con `admin`, `manager`, `pm`, `engineering` y `assistant`; `DELETE` de los dos roles de `app_roles`. Se borran y no se desactivan porque no hay llaves foráneas hacia `app_roles` y un rol inactivo seguiría listándose en Configuración; la protección de roles de sistema (SEC-003B) solo bloquea editar alcance, escritura y estado por la API, no una migración. Sin tablas ni columnas nuevas: sin entrada en `REQUIRED_SCHEMA`.
- Rollback 041: restaura el CHECK de 7 roles y los dos roles con los valores de la 028. **Si hubiera que retroceder también la 040, el rollback 041 va primero:** el de la 040 pasa a las auxiliares al rol `analyst`, que después de la 041 no existe.
- Código: `ALLOWED_ROLES`, selector de rol de Configuración, `ROLE_WORKSPACE_ACCESS` y el alcance `legacy` (tipos, `ALLOWED_SCOPES` y opciones de Configuración) sin los roles heredados. El rol preseleccionado al crear un usuario pasa de `viewer` a `engineering` (el de menor privilegio que queda). Un rol sin entrada en la matriz de acceso no tiene acceso y ya no rompe la aplicación.
- "Mi día no está disponible para tu tipo de acceso" se conserva: sigue sirviendo para el alcance `pricing` y para cualquier 403 del servidor.
- Alcance `pricing`: ningún rol lo usa desde la migración 029 (borró el rol `pricing`). No se tocó en este sprint; sigue aceptado en `app_roles.scope`, en Configuración y en el frontend. Pendiente de decidir si se retira.
- Despliegue: consulta previa de usuarios por rol, migración 041 y luego el reinicio del backend (el código nuevo ya no acepta los roles que la migración borra).

## Marcas — MB-001 (entrega 2A, servidor)

| Entrega | Alcance | Estado |
|---|---|---|
| MB-001 · 2A | Ficha de marca servida desde el servidor (`/api/brands`): directorio, encabezado, Ventas, Clientes y Productos | Desplegada con la migración 042 (comparativo anual 94-290 ms) |
| MB-001 · 2B | Pantalla de la ficha de marca (`src/features/brands/`) | Implementada · pendiente de validación funcional y despliegue |

- Endpoints (solo lectura, alcance = marcas efectivas, auxiliares incluidos; fuera de alcance → 403): `GET /api/brands`, `/:brand`, `/:brand/sales` (`sections=comparison,yoy,series,documents`), `/:brand/sales/export`, `/:brand/customers` (`filter=activos|por-recuperar|suben|bajan`), `/:brand/products` (`filter=vendidos|por-recuperar|agotados`).
- La marca se identifica por `brand_key` y la URL acepta el nombre de ventas, el normalizado o la llave (`UNV (UNIVIEW)`, `unv (uniview)`, `UNVUNIVIEW`). Marca sin ventas en el periodo → 200 con ceros y faltantes; marca desconocida → 404.
- Periodo: últimos 12 meses (por defecto el mes del corte), serie de 24 meses. Mes contra mes con las reglas de Mi día (MD-001); año contra año, acumulado y cierre anual portados EXACTAMENTE de `brandCommercialComparison.ts` (prueba de paridad en `tests/services/brandCommercialParity.test.ts`).
- Utilidad bruta y margen revelan el costo: sin acceso a costos de la marca salen como `null` más `costHidden: true` (nunca 0) y el export no trae esas columnas. Supuesto pendiente de confirmar: Mi día y `/api/data/sales` hoy sí las muestran a todos.
- Migración 042 (`idx_sales_facts_brand_key_sale_date` sobre `sales_facts (brand_key(brand), sale_date)`): en producción el comparativo anual tardaba 1.1-1.4 s porque `brand_key()` se evaluaba sobre ~500 mil filas. Transacción propia, sin `CONCURRENTLY` (bloquea escrituras de `sales_facts` mientras se crea: aplicar fuera de horario y fuera de una importación), con rollback, sin subir `data_cache_version` y fuera de `REQUIRED_SCHEMA`. Si una migración futura cambia `brand_key()`, debe hacer `REINDEX` en la misma migración. Sin cambios en `/api/data/*`. Reglas en `server/services/brandRules.js`, SQL en `brandsService.js`, rutas en `server/routes/brands.js`.
- Medición: `node server/scripts/explainBrandQueries.js --cutoff=YYYY-MM-DD BELDEN <marca-top>` imprime un script de solo lectura para `psql`. La migración 042 solo se propone si alguna consulta pasa de ~500 ms.
- Despliegue: solo backend (`git pull` y reinicio). Rollback: `git revert` local del commit.
- 2B (pantalla): `/brands` (directorio con búsqueda, filtro con/sin venta, orden y periodo) y `/brands/:brandId/(ventas|clientes|productos)` fuera de `DataHydrationGate`; `/brands/:brandId` redirige a `/ventas` conservando el periodo; `/brands/:brandId/inteligencia` dentro del gate con la página de inteligencia actual (Decision Core en el navegador). Ventas: 4 indicadores, acciones abiertas, mes contra mes, año contra año (Mes equivalente, Acumulado YTD, Cierre anual con "N de 12 meses" si la cuota está incompleta), serie de 24 meses, documentos paginados y "Exportar detalle" (Excel con SheetJS; avisa si viene `truncated`). Clientes (activos, por recuperar, suben, bajan) y Productos (vendidos, por recuperar, agotados, con existencia y estatus de catálogo). Sin acceso a costos: "—" y una nota, nunca $0. 403 con el mensaje del servidor y 404 "Marca no encontrada". `/sales` redirige a `/brands`; "Ventas" sale del menú; Pronóstico enlaza a `/forecast` marcado MB-002.
- MB-001C (comparativo año contra año de cartera en el directorio): `GET /api/brand-portfolio/year-over-year` (Mis marcas = marcas efectivas; Todas = toda la venta sin filtro de marca, solo alcance `all`, 403 en otro caso), con el panel en `/brands`: abierto por defecto en Mis marcas y colapsado en Todas ("Ver comparativo", carga solo al hacer clic). Mismas reglas que la ficha; distintos sobre toda la cartera; cuota anual de cartera con `monthsWithTarget` / `complete`; costos ocultos (null + `costHidden`) si falta acceso a alguna marca incluida. El SQL de ventanas (una marca, Mis marcas y Todas) cuenta distintos con banderas `BOOL_OR` en lugar de `COUNT(DISTINCT)` (Todas medía 5.3 s). Medido en producción: una marca 119 ms, Mis marcas (11) 132 ms, Todas 2.1 s (CPU; no se cambia `work_mem`); sin caché por decisión. Sin migraciones.
- MB-001B (limpieza, implementada · pendiente de validación y despliegue): se borró `src/features/sales-workspace/` (44 archivos, 14 de pruebas), `src/features/brand-workspace/` (5), `src/atlas/widgets/brandDirectory/` (SmartBrandDirectory, su prueba e index), `src/features/auth/brandIntelligenceAccess.ts` y su prueba, y `BrandCommercialComparisonPanel.tsx` (55 archivos con `git rm`; 37 pruebas eliminadas, todas de código eliminado). La pestaña Inteligencia se muestra embebida en el marco de la ficha (sin `<main>`, sin "Volver", sin encabezado ni periodo propios) con Executive Score, AI Commercial Intelligence, Executive Action Center, Executive Brief, Prioridad comercial, Why, Riesgos, Oportunidades y Recommended Actions; ya no se muestran la fila de 5 KPI, Forecast de cierre, Daily Pace, Gap Analysis, el comparativo comercial, Lost Customers ni Lost Products (viven en Ventas, Clientes y Productos), y el hook ya no llama a `buildBrandCommercialComparison`. Los planes comerciales dicen "El listado completo está en las pestañas Clientes y Productos, filtro Por recuperar". Los enlaces de Executive a `/sales` ahora van a `/brands` ("Abrir Marcas", etiqueta "Marcas" en el motor de preparación de dominios); se quitó `'sales'` de `workspaceAccess.ts` y `/sales` de los títulos de pantalla; `/sales` sigue redirigiendo a `/brands`. Se conserva `core/decision/brands/brandCommercialComparison.ts` (referencia de la prueba de paridad del servidor) hasta MB-003. Sin cambios en el servidor.
- Pendiente de C-001 (retiro de endpoints sin llamador; no se tocó ninguno): `POST /api/data/sales/analytics/summary`, `/group-by`, `/filter-options` y `/detail-rows` (sin llamador en el repo; sus pruebas siguen en `tests/services/salesAnalytics*.test.ts` y `tests/routes/salesAnalytics.test.ts`) y `GET /api/metrics/brands`, `/brands/:brand/comparison` y `/brands/:brand/lost-customers` (sin llamador en `src/`; Mi día solo reutiliza sus reglas). Antes de retirarlos, confirmar que ningún consumidor externo (n8n, DNR, scripts) los usa.
- Pendiente: MB-002 (Pronóstico), MB-003 (Inteligencia en servidor) y C-001.

## Calendario — CAL-001 (fase A)

| Entrega | Alcance | Estado |
|---|---|---|
| CAL-001A | Calendario de días no laborables y regla única de días hábiles en el servidor | Implementada · pendiente de aprobar los números, aplicar la migración 043 y desplegar |

- Regla: días hábiles = lunes a viernes menos los feriados oficiales y los días de la empresa. Reemplaza el conteo de lunes a viernes de Mi día y de la ficha (incluido el comparativo año contra año y sus ventanas equivalentes) y la cartera. Las ventas de días no laborables se siguen sumando: solo cambia el conteo de días.
- Migración 043 (`business_calendar`: fecha PK, tipo `official|company`, descripción, creado y actualizado por): con carga inicial de 2024, 2025 y 2026 (35 fechas, `ON CONFLICT DO NOTHING`), rollback que BORRA la tabla (y lo cargado desde la pantalla; el encabezado lo avisa), permisos para `pm_intelligence`, en `REQUIRED_SCHEMA` y sin subir `data_cache_version`. Se aplica como postgres.
- Servidor: `server/services/businessCalendar.js` (calendario puro, `loadBusinessCalendar`, semilla), `metricPeriods`, `myDayRules` (`resolvePeriodWindow`, `withTemplateWorkingDays`) y `brandRules` (ventanas equivalentes, plan año contra año y comparativo mes contra mes) reciben el calendario (por defecto vacío = lunes a viernes). `GET /api/business-calendar` (cualquier usuario autenticado) y `GET /api/settings/business-calendar?year=`, `PUT` y `DELETE /:date` (solo administradores).
- Año sin calendario: `calendarMissingYears` en Mi día, ficha, directorio y cartera, con aviso en pantalla y conteo de lunes a viernes.
- Plantilla contra calendario: manda el calendario; `workingDays` trae `templateTotal` y `mismatch`, nota discreta en pantalla y lista de avisos en Configuración (febrero de 2026: plantilla 20, calendario 19; diciembre: 23 contra 21).
- Configuración > Calendario (solo administrador): días por año con tipo y descripción, días hábiles por mes, alta, edición y baja, aviso de año sin calendario y avisos de plantilla.
- Simulación de solo lectura antes de aplicar la migración: `node server/scripts/simulateBusinessCalendar.js --cutoff=2026-11-26` (con el calendario dentro del script; `--no-db` solo días y cortes; `--from-db` después de migrar para comparar).
- Cancelada la fase B (cliente): Panorama ejecutivo se retira en EX-001; Pronóstico e Inteligencia usarán el calendario del servidor al reescribirse (MB-002 y MB-003). No se tocaron `dateAnalytics.ts`, `forecastCalendar.ts` ni los motores del cliente. La prueba de paridad Mi día ↔ tabla del Panorama ejecutivo (`tests/server/myDayParity.test.ts`) compara con calendario vacío (lunes a viernes); con calendario, Mi día difiere de esa tabla por diseño.

## Pronóstico — MB-002 (entregas 2A servidor y 2B pantallas)

| Entrega | Alcance | Estado |
|---|---|---|
| MB-002 · 2A | Regla única de cierre del mes en el servidor, conciliación por marca, `GET /api/forecast`, `GET /api/brands/:brand/forecast` y Mi día con el cierre nuevo | Validada en producción (corte 2026-11-26) |
| MB-002 · 2B | Pantallas (`/forecast` y pestaña Pronóstico de la ficha), etiqueta "Cierre del mes" y exportación | Validada en producción |
| MB-002B | Limpieza: se borra el Pronóstico viejo y el motor project-aware; el texto de "Ritmo restante" explica por qué no hay ritmo | Implementada · pendiente de confirmación |

- Regla: cierre = venta real del mes (transaccional + proyectos facturados) + ritmo diario transaccional × días hábiles restantes (`businessCalendar.js`) + pipeline maduro ponderado. Mes cerrado o sin días restantes: cierre = venta real. Sin días transcurridos no hay ritmo: el cierre es faltante (null).
- La facturación de proyectos ya está dentro de `sales_facts`: se etiqueta con la regla de conciliación (documentos de proyecto activos, un solo documento activo por número; los conflictos quedan como transaccional) por marca de cada línea vendida. Prueba de paridad contra la conciliación del cliente (`projectSplitParity.test.ts`).
- Pipeline: proyectos 05–06 con fecha estimada de facturación en el mes, Monto por cerrar × tipo de cambio del mes, menos lo facturado del proyecto (documentos conciliados) con fecha posterior a la última carga de proyectos (mínimo 0), × probabilidad fija por etapa (06 = 80 %, 05 = 60 %, `FORECAST_RULES.stageProbabilities`). Sin tipo de cambio o moneda no se suma y se avisa. 03–04: oportunidad fuera del cierre, con monto y `closing_probability`.
- Escenarios: spread de confianza (5/10/15 %) y volatilidad, acotado a 5–20 %, solo sobre lo no realizado (ritmo restante + pipeline ponderado); la venta real no se escala.
- Brecha = cuota − cierre (0 si se alcanza); venta diaria necesaria = (cuota − venta real − pipeline ponderado) ÷ días hábiles restantes. Utilidad bruta proyectada = real + ritmo transaccional, solo con acceso a costos (null + `costHidden`); el pipeline no estima utilidad.
- Línea de calidad: carga de proyectos de más de 7 días, proyectos 05–06 sin tipo de cambio o moneda, y facturas de proyecto sin conciliar o en conflicto (solo aviso).
- "Agotados con demanda" por marca: definición de Mi día (DE LINEA, En Mano 0) con venta neta > 0 en los últimos 3 meses.
- Mi día, el encabezado de la ficha y el directorio usan el cierre nuevo: `projectedRevenue` y `projectedAttainment` son el cierre y su cumplimiento, `gap` = cuota − cierre, `dailyGap` = venta diaria necesaria, y cada fila trae `forecast` con la composición y los escenarios. Las etiquetas ("Cierre del mes") se cambian en la 2B.
- Scripts de solo lectura: `server/scripts/simulateForecast.js` (por marca y cartera: Mi día hoy, Pronóstico viejo aproximado y cierre nuevo con su composición, y verificación del desglose contra la conciliación existente) y `server/scripts/explainForecastQueries.js` (EXPLAIN ANALYZE de las consultas nuevas).
- Producción (corte 2026-11-26): backtest contra la venta real al 30 nov, cartera con la regla nueva −1.4 %, Mi día anterior −7.8 %, Pronóstico viejo (aprox.) +6.0 %. La verificación del desglose compara ahora sobre la misma base que la conciliación existente (periodo completo, todas las marcas, hasta el fin de los datos) y explica lo que queda (ventas posteriores al corte de la simulación, ventas sin marca, criterio del documento). `explainForecastQueries.js` usa SAVEPOINT por bloque y solo constantes en EXECUTE; la simulación serializa sus consultas sobre el mismo cliente.
- 2A, ajustes: "facturado por los proyectos 05–06 después de la carga" se acota a los proyectos 05–06 del mes y del alcance del usuario, a sus líneas posteriores a la carga y a los números de documento relacionados (búsqueda por `document_number` sin normalizar, con índice); `simulateForecast.js` lo compara contra la regla exacta (`billedAfterImportExactQuery`). `explainForecastQueries.js` ejecuta sin paréntesis las consultas sin parámetros (`EXECUTE qN;`).
- 2B (pantallas): `/forecast` fuera de `DataHydrationGate` con una sola llamada a `/api/forecast` y cuatro bloques (a. cierre con composición, escenarios, cumplimiento, brecha y venta diaria necesaria; b. por marca con "agotados con demanda", la marca abre su pestaña Pronóstico; c. proyectos 05–06 que entran y oportunidad 03–04 por monto; d. una línea de calidad con enlace a Centro de datos), selector Mis marcas / Todas (alcance `all`) y periodo, y un solo "Exportar" con dos hojas (Por marca y Proyectos; sin costos si no hay acceso, celda vacía y nunca 0). Pestaña `/brands/:brandId/pronostico` fuera del gate (bloques a, c y d de la marca), sin etiqueta de entrega. Mi día, la ficha y el directorio dicen "Cierre del mes" (ya no "Cierre por ritmo"), con la regla nueva y la composición visible (detalle desplegable o tooltip).
- MB-002B (limpieza): se borran `src/features/forecast-workspace/` (28 archivos), `buildTransactionalForecastSeries`, `projectAwareForecastEngine` (con su prueba) y `projectAwareForecastContracts`. `ForecastDataQueries` queda solo con la inteligencia de inventario (`getInventoryIntelligenceReport` y sus métodos); se quitan `getProjectAwareForecastReport()`, el barril sin el motor project-aware y las pruebas FW-001/FW-002.
- Se CONSERVAN `buildForecastDataFoundation`, `buildForecastSeries` (solo la serie de producto), `forecastBaselineEngine` y `forecastBaselineMath` (con sus pruebas): la inteligencia de inventario de Compras (`BusinessRepository.purchasingForecast`) se construye con la proyección base de la serie de producto. Tampoco se tocan `forecastCalendar` (Inteligencia), `forecastInventoryIntelligence`, los contratos de inventario y proyección, `forecastContracts` ni `reconciliation/projectBillingReconciliation` y sus `*Queries` (hasta MB-003 / C-001). El constructor ya no calcula las series de portafolio, marca y cliente.
- Pruebas `sec003c*`: las 2 pruebas de costos faltantes del Pronóstico viejo se reubican sobre `getInventoryIntelligenceReport()` (costo faltante = `null`, nunca 0). En `sec003cBaseline.json` la sección `forecast` se sustituye por `inventoryIntelligence` (generada con el código de ese día); las otras 5 secciones quedan idénticas al baseline original.
- "Ritmo restante" dice "Mes cerrado", "Sin días hábiles restantes" o "Aún no hay días hábiles transcurridos" cuando no hay ritmo (en `/forecast`, Mi día y la ficha); con ritmo, el texto de siempre.
- Pendientes de C-001 (sin consumidor tras MB-002B, solo listados): los datasets `projects`, `project-billings` y `exchange-rates` de `DataHydrationGate` (`/api/data/projects`, `/api/data/project-billings`, `/api/data/exchange-rates`; Centro de datos solo muestra sus resúmenes de carga) y los miembros huérfanos de `BusinessRepository`: `projects`, `projectBillings`, `exchangeRates`, `projectBillingReconciliation` y `salesTransactions`, con sus `ProjectQueries`, `ProjectBillingQueries`, `ExchangeRateQueries`, `ProjectBillingReconciliationQueries`, `SalesTransactionQueries` e índices, y el cliente `reconciliation/projectBillingReconciliation.ts` (lo usa la prueba de paridad del servidor). Huérfanos anteriores, no del pronóstico: `core/business/testing/createMinimalBusinessModel.ts` (lo usan 3 pruebas) y `data-center/importers/{inventory,products}/index.ts`.
- Sin migraciones.

## Pronóstico — MB-002-HOTFIX1 (venta diaria necesaria y pipeline de diciembre)

- Regla (decisión de Juan): **venta diaria necesaria = (cuota − venta real) ÷ días hábiles restantes** (calendario CAL-001), redondeada al peso. Es el TOTAL diario para llegar al 100 %: NO se restan los proyectos ponderados (su facturación se suma a la diaria). La distinción con o sin proyectos es solo interna del CIERRE del mes, que no cambia (`cierre-v1`). Mes cerrado o sin cuota: "—"; cuota alcanzada: $0 con "Cuota alcanzada". Antes restaba el pipeline ponderado (Pronóstico) o no existía como tal (Mi día: "Brecha diaria").
- Una sola función, `neededDailySales` en `server/services/forecastRules.js` (devuelve el monto y un estado: `needed`, `reached`, `closed`, `no-target`, `no-days`); la usan `computeClose` (Pronóstico de cartera y por marca, ficha de marca, Inteligencia y exportaciones) y `quotaPace`/`closePace` (Mi día). Las respuestas traen `neededDaily`/`dailyGap` y su estado (`neededDailyStatus`/`dailyGapStatus`).
- Etiqueta única "Venta diaria necesaria" en todas las pantallas (Mi día decía "Brecha diaria"); "Cómo se calcula el cierre del mes" ahora explica también esta regla.
- Con los números de hoy (Todas, dic 2026): cuota 53,678,862, venta 4,263,902, 19 días hábiles → 2,600,787 (prueba).
- Diagnóstico del pipeline de diciembre, SIN cambiar la regla de cierre: Mi día "Todas" diciembre 2026 muestra cierre $57,038,970 (106.3 %), lo que implica ≈ $27.1 M de proyectos 05–06 ponderados (noviembre facturó ≈ $10.3 M de proyectos); Juan indica que no hay ese monto por facturar. Script de solo lectura `server/scripts/pipelineProjectsReport.js` (`node scripts/pipelineProjectsReport.js [--period=2026-12] [--format=csv] [--top=60]`, desde `server/`; carga `.env`, fuerza solo lectura y verifica con `SHOW`): lista los proyectos 05–06 con id, marca, etapa, fecha por facturar y su clase (vencida, del mes, futura), monto por cerrar, MXN, facturado después de la carga, neto, ponderado, si ENTRA al cierre y por qué no, las facturas que tiene en `project_billings` y la carga de proyectos de la que viene (y si es la última); totales por etapa y clase, por carga de origen, con y sin facturas, por motivo de no entrada, y la reconciliación contra el pipeline del cierre de Mi día "Todas". Hecho a tener en cuenta al leerlo: la importación de proyectos reemplaza los proyectos que vienen en el archivo (por `internal_id`) y NO borra los que ya no vienen, así que una fila de una carga anterior se queda en la tabla con su etapa y su fecha; el pipeline del cierre lee toda la tabla sin filtrar por carga. No se propone cambio a la regla hasta ver el resultado.
- Resultado del diagnóstico (2 dic 2026, Juan): el cierre de $57 M es correcto. PROY4019 (STREAMAX - MERIVA, USD 1,221,896, etapa 06) pesa $19.2 M de los $28.4 M ponderados y Juan confirmó que es real. Sin cambios de regla (`cierre-v1` se queda como está).

## Pronóstico — MB-002-HOTFIX2 (facturación de proyectos visible y variación al inicio del mes)

- Desplegado y validado en producción. Dos ajustes de lectura, sin reglas nuevas. 1) Desglose de la venta "día a día" + "proyectos facturados" = la venta mostrada, al peso, con UNA función (`salesBreakdown`, `forecastRules.js`) y la misma conciliación del cierre; solo aparece cuando los proyectos facturados son mayores a $0: Mi día y Marcas ("incl. $X de proyectos" bajo la venta, sin columnas nuevas), ficha de marca ("día a día $A · proyectos $B"), Inteligencia ("de la venta real, $B son facturas de proyecto") y totales de cartera. 2) En un mes ABIERTO, antes del día hábil 10 (misma constante y función que la caída), la columna Variación y la etiqueta Crece/Cae muestran "—" con la nota "Se compara a partir del día hábil 10": Mi día, Marcas, ficha de marca (encabezado, mes contra mes, Clientes y Productos) y Clientes (CU-001); meses cerrados y desde el día 10, igual que antes.
- Pendiente anotado: en las pestañas Clientes y Productos de la ficha, los filtros "Suben" y "Bajan" siguen dependiendo de la diferencia de venta aunque la variación se muestre "—" antes del día 10. Las pantallas de Clientes (CU-001B) ya existen y leen `GET /api/customers`; el pendiente de "Suben" y "Bajan" es solo de las pestañas de la ficha de marca.

## Inteligencia de marca — MB-003 (entrega 3A, servidor)

| Entrega | Alcance | Estado |
|---|---|---|
| MB-003 · 3A | Reglas, servicio y `GET /api/brands/:brand/intelligence`, migraciones 044 y 045, simulación y EXPLAIN | Validada en producción |
| MB-003 · 3B | Pestaña `/brands/:brandId/inteligencia` fuera del gate, "Crear acción" y Configuración > Cuentas excluidas | Implementada · pendiente de confirmación |
| MB-003 · 3C | Retiro del código del cliente que queda sin uso y artículos sin marca solo con su clave | Implementada · pendiente de confirmación |

- Reglas (`server/services/brandIntelligenceRules.js`, versión `inteligencia-v1`, puras): 1) Estado = salud con cuatro semáforos SIN número 0–100 (venta y margen contra los mismos 3 meses cerrados del año anterior; clientes y productos activos contra los 3 previos; ≥ −5 % verde, −5 % a −15 % ámbar, < −15 % rojo; Riesgo = venta en rojo o dos componentes en rojo; Atención = un rojo que no sea venta o dos ámbar; si no, Estable; margen solo con costos), separada del cumplimiento del mes (cierre de MB-002: mes abierto con probabilidad por escenarios en español: alta, posible o improbable, mes cerrado "Mes cerrado al X %"). 2) Resumen en 3 líneas (qué pasa, por qué importa, qué hacer hoy), sin frases genéricas. 3) Tabla única de riesgos y oportunidades con impacto en $ y enlace a la pestaña; una fila sin número no se muestra. 4) Plan de hasta 5 acciones con impacto, probabilidad y el cuerpo de "Crear acción".
- Señales (cada una con su dato fuente): clientes por recuperar y productos por recuperar (venta del mes base, reglas de Mi día y Clientes), agotados con demanda (venta mensual promedio de los últimos 3 meses), caída de venta (< −15 % contra el periodo comparable de MB-001; UNA señal y UNA acción, "Revisar la caída de venta", con los 10 clientes que más la explican en esa misma ventana; "Clientes que bajan" ya no es una señal de Inteligencia: contra 3 meses da cifras brutas sin sentido en B2B y solo queda como filtro de la pestaña Clientes), brecha del mes (solo mes abierto), margen bajo "Margen Objetivo" de la plantilla de cuotas (impacto = (objetivo − real) × venta, solo con costos y con objetivo) y proyectos 03–04 fuera del cierre (solo mes abierto).
- Montos: las listas solo muestran desde $1,000 (`minimumListedAmount`); totales e impacto completos con la nota "y N más menores a $1,000".
- Probabilidad de cada acción = tasa observada por marca en los últimos 12 meses (clientes o productos que cayeron en "por recuperar" y volvieron a comprar el mes siguiente); con menos de 20 observaciones es "—". Las demás acciones no tienen tasa y aparece "—" (la brecha del mes usa el estado por escenarios).
- Exclusiones: migración 044 (`brand_manufacturer_customers`, con rollback y `REQUIRED_SCHEMA`, arranca vacía) y migración 045 (la misma tabla acepta cuentas genéricas para TODAS las marcas: `brand_key` NULL = aplica a todas, con llave `id` y un índice único por marca y cliente; con rollback que borra solo las genéricas y `REQUIRED_SCHEMA` de la columna `id`). Se excluyen de "por recuperar" en Mi día, Clientes, Productos e Inteligencia (consulta compartida), del filtro "bajan" de Clientes, de los clientes activos de la salud y de las tasas de recuperación. La pestaña Clientes también lo excluye del filtro "bajan" (y de su conteo) para coincidir con Inteligencia; activos y suben lo siguen mostrando. La administración en Configuración (solo admin; fabricantes por marca y cuentas genéricas de todas las marcas) va en la 3B.
- `GET /api/brands/:brand/intelligence?period=`: alcance y costos como la ficha; `canCreateActions` según el acceso de escritura. Mes posterior al corte: solo el mensaje. Reutiliza el cierre de MB-002, el calendario, las ventanas de Mi día y la serie mensual; consultas nuevas en `brandIntelligenceService.js`.
- "Crear acción": `POST /api/actions` con `origin: 'rule'`, `originRuleCode: 'inteligencia.<señal>'`, entidad `brand`; el servidor fija al PM de la marca como responsable (409 si no hay uno solo) y evita duplicados con la acción abierta existente.
- 3B (pantallas): la pestaña Inteligencia es una pestaña más de la ficha, fuera de `DataHydrationGate` (con ella la ficha completa queda fuera del gate): dos llamadas propias (el encabezado de la ficha y `/api/brands/:brand/intelligence`), nunca `/api/data/*`. Cuatro bloques: a) estado (salud Estable/Atención/Riesgo con sus 4 semáforos y el dato de cada uno, el margen en puntos, y a la derecha el cumplimiento del mes), b) resumen en 3 líneas, c) una tabla de riesgos y oportunidades con enlace a la pestaña con su filtro (`?filter=`; Clientes y Productos lo leen de la dirección) y listas desplegables con "y N más menores a $1,000", d) plan de hasta 5 acciones con impacto, recuperable esperado, probabilidad (con su número de observaciones) y "Crear acción" (`POST /api/actions`, origen `rule`): si ya existe una acción abierta lo dice con el enlace, sin permiso de escritura no hay botón y un 409 (la marca sin PM o con varios) explica el motivo. Un mes posterior al corte muestra solo el mensaje.
- 3B, Configuración > Cuentas excluidas (solo administrador): `GET/POST/PUT/DELETE /api/settings/excluded-accounts` y `GET .../customers?q=&brand=` (búsqueda del cliente por clave o nombre en las ventas); lista, alta, edición y baja de fabricantes por marca y cuentas genéricas de todas las marcas, con la explicación de a qué conteos afecta.
- MB-003-HOTFIX1: todas las listas de productos dicen CLAVE y MODELO ("CB02BBEL03 · 5302UE 008U1000"; solo la clave si no hay modelo). El modelo sale de `sales_facts.model` (la misma columna de las consultas de ventas: Vendidos y Por recuperar), y para un artículo sin ventas de los últimos 24 meses, del modelo de las posiciones del inventario (`inventory_snapshots.model`); la tabla `inventory_items` no tiene modelo. Cambios: señales, resumen y plan de Inteligencia (cada renglón trae `label` y `value`), pestaña Productos (columnas Clave y Modelo en los tres filtros), Mi día (agotados y por agotarse, con su "Ver todos") y la lista de agotados de la ficha. HOTFIX2: la consulta de modelos filtra primero por las marcas de la página y el rango de fechas (`idx_sales_facts_brand_key_sale_date`) y luego por la clave (misma normalización sobre la columna del artículo: mismo resultado); medida en producción antes del cambio: 254 ms. El plan de acción es una tarjeta por acción: el detalle es una sola línea, los principales van en "Ver principales" (con clave y modelo, o clave y nombre, e importe) y no hay tabla ni barra horizontal. "Exportar detalle" ya traía Código de producto y Modelo.
- 3C (limpieza, 92 archivos borrados con `git rm`): se borran `src/features/brand-intelligence/` (4), `src/features/brands/pages/BrandIntelligenceRoute.tsx`, `src/core/decision/brands/` (13, con `brandCommercialComparison.ts`), `src/core/business/{health,narrative,snapshots,attainment,cube}/` (10, 10, 5, 7 y 41) y `src/core/business/testing/createMinimalBusinessModel.ts`, con sus pruebas. Los barriles `core/decision/index.ts` y `core/business/index.ts` dejan de exportarlos. Se conservan `forecastCalendar` (lo usa el baseline de Compras), `core/analytics/brands/brandIntelligence.ts` (Panorama ejecutivo y paridad de Mi día), `executiveBrief`, `opportunityRadar` y `core/decision/customers|products`. Es código ya fuera del build (tree-shaking), así que el tamaño del build no cambia: la ganancia es de código fuente.
- 3C, paridad: antes de borrar `brandCommercialComparison.ts` se congelaron sus salidas en `tests/services/fixtures/brandCommercialParityBaseline.json` (59 casos: mes abierto, mes cerrado, 11 meses × 5 cortes, un año faltante y un solo año; ventanas, anual y proyección). `tests/services/brandCommercialParity.test.ts` compara `brandRules.js` contra ese archivo.
- 3C, artículos sin marca (`brand_key` nulo): muestran solo la clave, sin consulta de modelo. Se elimina la consulta sin filtro de marca (269 ms en producción) y su bloque de `explainBrandIntelligenceQueries.js` (ahora 12 bloques). Las páginas con artículos con marca leen los modelos siempre por marca.
- Pendientes de C-001 (BusinessRepository sin consumidor): además de los de MB-002B (arriba), `revenue.getMonthly`, `targets` y `targets.findBrandTarget` (los usaba el motor viejo de Inteligencia) quedan sin consumidor; solo listados, no se borran en la 3C.
- `server/scripts/simulateBrandIntelligence.js` (solo lectura: bloques nuevos junto a los números viejos reproducidos con las fórmulas del motor del cliente) y `server/scripts/explainBrandIntelligenceQueries.js` (EXPLAIN ANALYZE de las consultas nuevas).

## Retiro del Panorama ejecutivo — EX-001

| Entrega | Alcance | Estado |
|---|---|---|
| EX-001 | Se retira el Panorama ejecutivo (`/executive`, `/executive/attention/:domain`) y se rescata lo útil en Mi día y en el directorio de Marcas | Implementada · pendiente de confirmación |
| EX-001-HOTFIX1 | Meta de margen y de utilidad de la cartera: una sola regla para la ficha y la cartera (la paridad de producción falló en la meta de margen) | Implementado · pendiente de confirmación |
| EX-001-HOTFIX2 | La vista inicial por alcance y su elección compartida en Mi día, Marcas y Pronóstico; la caída (atención de Marcas y de Mi día, y "Caída de venta" de Inteligencia) espera al día hábil 10 de un mes abierto | Implementado · pendiente de confirmación |
| EX-001-HOTFIX3 | Directorio de Marcas sin columnas encimadas: motivo de atención como chip corto, anchos definidos y "Cierre del mes" oculto en un mes cerrado; el mismo chip en Mi día | Implementado · pendiente de confirmación |
| EX-001B | Se borra `src/features/executive-workspace/` y los dos motores que solo usaba (`executiveBrief` y `opportunityRadar`) | Implementado · pendiente de confirmación |

Decisión de Juan (27 nov 2026): el Panorama es casi todo redundante con Mi día ("Todas"), la ficha y el panel de cartera de `/brands`; se contradecía (venta +3.1 % al mismo día hábil contra −17.1 % en su gráfica contra el mes completo) y descargaba los datasets de `/api/data/*`.

- Se retira: `/executive`, `/executive/attention/:domain` y el viejo `/attention/:domain` redirigen a `/` (Mi día) para todos, fuera de `DataHydrationGate` y sin conservar parámetros; sale "Panorama ejecutivo" del menú de Gerencia y de los títulos de pantalla. El id de acceso `'executive'` queda solo como marcador de la entrada reservada "Proyectos". Las colas de productos y clientes a nivel cartera (nuevos, recuperados, en caída) se retiran sin reemplazo.
- Rescate 1, tendencia de la cartera: `GET /api/brand-portfolio/series?view=mine|all&period=` (24 meses hasta el periodo, con la cuota de cada mes) como bloque aparte del panel de cartera de `/brands` (`BrandPortfolioPanel`), con su propia llamada, carga y error; también en "Todas", sin esperar el clic de "Ver comparativo". Suma `brand_period_metrics` (venta, utilidad y cantidad) y las cuotas de `portfolioTargetsRangeQuery`; clientes, productos y documentos distintos no se pueden sumar entre marcas y van en null (el componente `MonthlySeries` de la ficha solo pinta venta, cuota y avance). Mismo alcance y costos que el año contra año (403 para `all` sin alcance `all`, `costHidden`). Prueba de paridad: una cartera de una sola marca es la serie de su ficha, mes por mes (rutas, servicio con una vista materializada en memoria y, en producción, `simulateMyDayViews.js`).
- Rescate 2, directorio de `/brands`: cuatro órdenes por variación (mayor crecimiento o mayor caída, en $ y en %; `sort=variation|variationAmount` y `dir=asc|desc`; una marca sin comparación va al final en las dos direcciones) y UN solo filtro "Requieren atención" (`attention=true`: perdidas, inactivas y en caída de −15 % o peor, el umbral único de `MY_DAY_RULES`) con la columna "Motivo de atención" que trae el texto de la regla. No hay un filtro "En caída" aparte. Sustituyen a "Marcas con mayor crecimiento/caída" y "Marcas en atención".
- Rescate 4, Mi día: los usuarios con alcance `all` entran con la vista "Todas" por defecto y los demás con "Mis marcas"; la elección manual se guarda en `sessionStorage` (con try/catch: sin almacenamiento funciona igual) y un "all" guardado nunca amplía el alcance de quien no lo tiene.
- Backlog: los presets de 3 y 6 meses del selector del Panorama no tienen equivalente (Mi día y el directorio tienen mes y año contra año). Anotados, sin construir.
- CU-001 (pendiente): Top 10 clientes y concentración del periodo (venta, participación, meses activos), en el servidor y con Mis marcas / Todas. El Directorio inteligente de clientes (`/customers`) solo lista los 100 primeros por venta histórica, sin periodo ni participación, así que no lo cubre.
- Mediciones para producción (solo lectura): `server/scripts/explainPortfolioSeriesQueries.js` (EXPLAIN de la serie y de las cuotas, Mis marcas de un PM con `--portfolio-mine=` y Todas) y `server/scripts/simulateMyDayViews.js` (corre los routers reales en el proceso, con cada consulta del pool medida y atribuida: Mi día en "Todas" con sus cinco bloques —resumen, clientes por recuperar, disponibilidad, llegadas y acciones—, lo mismo en "Mis marcas" con `--mine=`, la página de Marcas y la paridad de una cartera de una marca contra su ficha; con la pasada fría y la caliente y la página completa con los bloques a la vez, como el navegador).
- `myDayParity.test.ts` no cambia: `brandIntelligence.ts` y `dateAnalytics.ts` siguen vivos (la lista de marcas de Configuración lee el modelo de marcas por `buildBusinessIntelligence`). Solo se actualizó su comentario. Cuando C-001 los borre se congelan sus salidas en un JSON (umbrales 0.05 y −0.15, los textos de atención y el corte de cada día de 2024 a 2027), como se hizo en la 3C, y la prueba compara contra ese archivo.
- EX-001-HOTFIX1, regla única de la meta mensual de un conjunto de marcas (`combineMonthTarget` en `brandRules.js`; la ficha es un conjunto de una marca): la paridad medida en producción (BELDEN) falló porque la ficha traía la meta de margen guardada (`brand_targets.target_gross_margin`, "Margen Objetivo" de la plantilla, 0.2) y la cartera la devolvía en null fijo. Meta de venta = suma de las registradas (sin cambio). Meta de margen = Σ(meta de venta × margen meta) ÷ Σ(meta de venta), una razón de sumas ponderada por la meta de venta (los márgenes nunca se promedian). Meta de utilidad = Σ utilidad meta. Ambas existen solo si TODA marca con meta de venta (> 0) ese mes tiene esa cifra; si falta una, null (dato faltante, no inferido; antes la utilidad meta de la cartera era una suma parcial). Con una sola marca, o un mes en que una sola marca tiene meta, se devuelven las cifras guardadas tal cual (margen y utilidad se cargan por separado y pueden no concordar: no se infiere uno del otro). `portfolioTargetsRangeQuery` suma además margen × venta y cuenta la cobertura (mismo escaneo de `brand_targets`). Inteligencia no cambia (lee el margen guardado de una marca). Ninguna pantalla muestra hoy la utilidad meta ni el margen meta de la ficha ni de la cartera (el gráfico mensual solo pinta venta, cuota y avance): el cambio solo viaja en el JSON de `/api/brands/:brand/sales` y `/api/brand-portfolio/series`. La paridad compara con tolerancia 1e-9 en razones y al centavo en montos; sus pruebas usan filas reales de una `brand_targets` en memoria (una marca: ficha = cartera; varias: ponderado; cobertura incompleta: null) en vez de mocks. No cambia ninguna respuesta de `/api/data/*` (`DATASET_RESPONSE_FORMAT_VERSION` sigue en 2).
- EX-001-HOTFIX2, vista inicial compartida: Mi día, Marcas y Pronóstico abren en "Todas" con alcance `all` y en "Mis marcas" con los demás, con UNA sola elección en `sessionStorage` (clave `pm.portfolio.view`, con try/catch; sin almacenamiento funciona igual) para las tres: si cambias de vista en una, las otras abren igual mientras dure la sesión. La regla vive en `src/shared/portfolioView/` (`portfolioView.ts` movido desde `my-day/format/myDayView.ts`, y el hook `usePortfolioView`); un "all" guardado nunca amplía el alcance de quien no lo tiene y quien no puede elegir nunca escribe una elección. Ninguna de las tres pantallas toma la vista de la URL (solo lleva el periodo y los filtros de las listas), así que no hay precedencia que resolver; si alguna lo hiciera, la URL mandaría (`initialPortfolioView` ya acepta `fromUrl`).
- EX-001-HOTFIX2, caída en la atención de Marcas, Mi día e Inteligencia: en un mes ABIERTO, el motivo "en caída" (caída de 15 % o peor) cuenta solo desde el día hábil 10 transcurrido (`MIN_BUSINESS_DAYS_FOR_DECLINE` en `brandRules.js`; días hábiles del calendario laboral, el mismo cálculo de `resolvePeriodWindow`). Antes la variación se sigue mostrando, pero la marca no queda como "Requiere atención" por caída ni entra en el contador; el directorio muestra la nota "La caída se evalúa a partir del día hábil 10 (hoy: día X de N)" (campo `declineEvaluation` de `GET /api/brands`). Perdida e inactiva cuentan desde el día 1 y los meses cerrados no cambian. Aplica a las páginas de Marcas (directorio, su filtro y contador, y el encabezado de la ficha, que comparten `buildBrandRows`), a Mi día (`attentionReason` "en caída", su columna de motivo y el contador de marcas que requieren atención) y al bloque "Caída de venta" de Inteligencia (la señal y su acción del plan; mientras no se juzga no se leen los clientes que la explican), con la MISMA constante y la MISMA función `declineEvaluation` (los tres piden la evaluación y pasan `declineEvaluable`) y la misma nota en pantalla, que sale de una sola función (`declineNote` en `shared/calendar/calendarText.ts`). El semáforo de venta de la salud de Inteligencia (3 meses cerrados) y el Pronóstico no se tocan. JSON: `GET /api/my-day` y `GET /api/brands/:brand/intelligence` suman `declineEvaluation` (`GET /api/brands` ya lo traía) y sus valores cambian (`brands[].requiresAttention`/`attentionReason` y `portfolio.brandsRequiringAttention` de Mi día; señales, plan y resumen de Inteligencia sin "Caída de venta" antes del día 10). `myDayParity.test.ts` sigue en verde sin cambios (compara umbrales, textos de atención y días hábiles, no la espera).
- EX-001-HOTFIX3 (solo frontend): el motivo de atención se encimaba sobre Venta porque la celda tenía `max-w-[260px]` con `whitespace-nowrap` (la frase de la regla desbordaba). Ahora es un chip corto del mismo estilo que Estado, derivado de la misma regla del servidor (perdida e inactiva primero, luego la caída): "Perdida" (rosa), "Inactiva" (gris) y "Caída −42 %" (ámbar, con la variación redondeada). La frase completa del servidor (`attentionReason`) va en `title` y en un texto `sr-only` para lectores de pantalla; sin motivo, "—". Una sola función (`attentionReasonChip` en `my-day/format/myDayLabels.ts`) y un solo componente (`my-day/components/AttentionReasonChip.tsx`) para el directorio y la tabla de marcas de Mi día; la ficha (`BrandSalesTab`) conserva la frase completa porque no es una tabla. El directorio define el ancho de cada columna con `colgroup` (Marca y Estado con salto de línea; los números no se parten): 1,035 px sin la columna de cierre y 1,155 px con ella; a 1366 px (contenido de unos 1,046 px junto al menú) el mes cerrado cabe y el abierto se desplaza dentro de su contenedor sin encimarse, y a 1920 px caben los dos. "Cierre del mes" se oculta con `periodStatus === 'closed'` (el cierre es la venta real y repite Venta y Avance) y se queda en un mes abierto. Sin cambios de servidor ni de JSON.
- EX-001-HOTFIX2, señales parecidas: la regla de atención de Mi día y la señal "Caída de venta" de Inteligencia usaban la misma ventana corta del mes a la fecha, sin espera, y se alinearon con Marcas (arriba); el semáforo de venta de la salud no tiene el problema (compara 3 meses cerrados contra los mismos del año anterior) y el Pronóstico no tiene señal de caída.
- Sin migraciones.

- EX-001B, borrado (48 archivos con `git rm`, unas 12,400 líneas): `src/features/executive-workspace/` (32 archivos, 10,697 líneas, 2,177 de pruebas), los motores `core/business/executiveBrief/` (6) y `core/business/opportunityRadar/` (8), y los dos archivos que solo usaba `ExecutiveBrandOverview` (`workspaces/shared/brand/components/BrandVariationValue.tsx` y `utils/brandFormatters.ts`). Se quitan de `buildWorkspaceContext` y `workspaceContextTypes` las salidas `executiveBrief` y `opportunityRadar` (nadie vivo las leía; los workspaces ya no las calculan en cada carga del contexto) y del barril `core/business/index.ts` sus exportaciones (cambio de API pública sin consumidores); `commercialTrends` nacía dentro de la carpeta y se fue con ella. Se ajustan `navigationSpanish.test.ts` (dos páginas menos) y `executiveRetired.test.ts` (ahora verifica que la carpeta y los motores no existen). Se quedan las redirecciones de `/executive`, `/executive/attention/:domain` y `/attention/:domain`, el id `'executive'` como marcador de "Proyectos" (`workspaceAccess.ts`, `navigationConfig.ts`), `core/analytics/brands/brandIntelligence.ts` y `dateAnalytics.ts` (los usa la lista de marcas de Configuración y `myDayParity`), `atlas/widgets/executive` (Clientes, Productos y Pricing Lab), el repositorio y los datasets. Build: JS 2,103.9 → 2,087.2 kB (gzip 568.1 → 564.0), CSS 483.6 → 473.2 kB, chunk `useWorkspaceContext` 152.7 → 136.1 kB; pruebas 1,906 → 1,873 (254 archivos). Sin migraciones.

Qué queda sin uso tras EX-001B (solo listado, para C-001; no se borra aquí):

- Archivos de producción inalcanzables desde `src/main.tsx` que ya lo eran ANTES de EX-001 (no los causó Panorama), 9: `src/atlas/shell/ExecutiveHeader.tsx`, `ExecutiveStatusBar.tsx` y `KPIContainer.tsx` (cada uno solo lo importa su prueba), `src/atlas/widgets/kpi/kpiRegistry.ts`, `src/core/decision/customers/index.ts` y `src/core/decision/products/index.ts` (barriles sin importadores), `src/features/data-center/importers/inventory/index.ts` y `importers/products/index.ts` (barriles sin importadores) y `src/tokens/semantic/index.ts` (solo lo importa `semanticTokens.test.ts`). El análisis marca además `src/buildConstants.d.ts`, que NO es un huérfano: declara las constantes que Vite inyecta con `define` y debe quedarse.
- C-001, miembros de `BusinessRepository` sin consumidor vivo tras EX-001B (búsqueda textual tolerante a saltos de línea; C-001 debe confirmarlos con un análisis por miembro): `brand.findPeriodsByBrandId`, `product.findPeriodsByPeriodId`, `revenue.findById` y `revenue.getLastMonths`, además de los de MB-002B y 3C (arriba). Corrección a la lista de EX-001: SÍ tienen consumidor vivo `revenue.getMonthly` (`revenueMetrics.ts`), `customer.getCustomerTimeline` (`customerIntelligence.ts`) y `salesSegmentation.summarize/groupBy` (`brandIntelligence.ts`); `product.getAll` se usa a través de `getProducts()` (directorio de Productos).
- C-001, consumo por dataset de `/api/data/*` después de EX-001 (a nivel de pantalla y de miembro del modelo; `DataHydrationGate` sigue descargando todos juntos mientras exista una ruta con gate):

| Dataset | Consumidores que quedan |
|---|---|
| `sales` | Clientes, Productos (`repository.product`, `customer`, `customerBrand`, `salesSegmentation`), Compras (proyección base de `purchasingForecast`) y la lista de marcas de Configuración (`brand.getAll`); Inventario no la lee (sus consultas no usan ventas); resumen en Centro de datos |
| `targets` | Solo el modelo de marcas (lista de Configuración); `targets` y `targets.findBrandTarget` sin consumidor; resumen en Centro de datos |
| `products` (product-master) | Productos y su ficha, Inventario, Compras y Calidad de producto (`repository.product`) |
| `customers` (customer-master) | Clientes y su ficha (`repository.customer`) |
| `inventory` | Inventario, Compras (`purchasingInventory`) y ficha de producto (`inventory.findLatestByProduct`) |
| `purchases` y `purchase-requests` | Compras (`purchaseOrders`, `purchaseRequests`) |
| `pricing` | Pricing Lab (`repository.prices`) |
| `projects` y `project-billings` | Ninguno en el modelo; Centro de datos solo muestra sus resúmenes de carga |
| `exchange-rates` | Ninguno en el modelo; el editor de tipo de cambio del Centro de datos lee y escribe sus filas |

## Clientes que impulsan la venta — MB-004

| Entrega | Alcance | Estado |
|---|---|---|
| MB-004 · Paso 1 | Servidor: reglas `impulsores-v1`, campo `drivers` de `GET /api/brands/:brand/intelligence`, filtro `impulsan` de `GET /api/brands/:brand/customers` y bloques de EXPLAIN (`9a9fb58`) | Validada en producción |
| MB-004 · Paso 2 | Pantalla: bloque "Clientes que impulsan la venta" en Inteligencia, filtro "Impulsan" en Clientes y descarga a Excel (`cbac91b`) | Validada en producción |
| MB-004-HOTFIX1 | Las columnas largas de las tablas parten el texto y ya no se encima (`541c809`) | Validada en producción |

Documento: `docs/MB-004_CLIENTES_QUE_IMPULSAN_LA_VENTA.md`.

- Objetivo: saber qué clientes y qué productos explican el alza del mes y si a cada cliente hay que darle seguimiento o fue una venta única. Es la contraparte de "Caída de venta".
- Reglas (`impulsores-v1`, `brandIntelligenceRules.js`): ventana de la comparación de la pestaña Ventas; en mes abierto se espera al día hábil 10 (misma constante y función que "Caída de venta"). Se excluyen las cuentas de `brand_manufacturer_customers` (fabricantes y cuentas genéricas; el administrador puede cargar ahí otras, por ejemplo TVCenlinea) y los clientes sin id. Perfil: Nuevo (primera compra de la marca en el historial cargado), Recuperado (tenía historial y 2+ meses sin compra), Recurrente (compró en 3 de los 6 meses previos), Ocasional (el resto). Tipo de venta: Proyecto (factura en "Facturas por proyecto": `invoice`, no cancelada, con fecha de facturación en el periodo y cruce por número de documento normalizado), Una sola factura o Varias facturas. Acción: Nuevo o Recuperado → Dar seguimiento (aunque sea proyecto); Recurrente → Cuidar; Ocasional con proyecto o con una sola factura → Venta puntual; Ocasional con varias facturas → Dar seguimiento. Producto: Pico de un cliente (uno explica el 70 % o más del crecimiento), Tendencia (lo suben 3 o más clientes) o Pocos clientes.
- Listas: en Inteligencia, top 10 clientes y top 5 productos desde $1,000 de crecimiento, con 3 productos por cliente y 3 clientes por producto (sin mínimo); en Clientes → Impulsan, todos los clientes que subieron, paginados. Los totales de clientes y el reparto por acción incluyen a todos; el total de productos cuenta los que crecieron $1,000 o más.
- Decisiones del gerente: la regla de 3 de 6 meses; Nuevo con proyecto = Dar seguimiento; Ocasional con varias facturas = Dar seguimiento; mostrarlo en Inteligencia (resumen) y en Clientes → Impulsan (lista completa) con descarga a Excel (hojas Clientes y Productos); vista por producto.
- Limitación conocida: "Nuevo" significa nuevo en el historial cargado (desde enero de 2024); un cliente con compras anteriores sale como Nuevo, no como Recuperado.
- Endpoints: `GET /api/brands/:brand/intelligence` (campo `drivers`; `null` en un mes posterior al corte) y `GET /api/brands/:brand/customers?filter=impulsan` (paginado; `rulesVersion`, `declineEvaluation`; antes del día hábil 10 responde `reason: 'before-business-day-10'` con `counts.impulsan: null`).
- Tiempos medidos por el gerente en producción el 2 dic 2026 (EXPLAIN, ZKTECO, noviembre 2026): clientes del mes 41 ms, productos que crecen 3 ms, productos de los clientes listados 140 ms.
- Validación funcional en producción (2 dic 2026, ZKTECO, noviembre 2026): 154 clientes suben (+$2.98 M); Dar seguimiento 122, Cuidar 21, Venta puntual 11; SenseFace 2A = Tendencia (33 clientes, +$1.01 M); también SpeedFace V5L y MB460ID PLUS.
- Sin migraciones ni dependencias nuevas.

## Carga de datos — C-001

| Entrega | Alcance | Estado |
|---|---|---|
| C-001 | Dejar de descargar los datasets de `/api/data/*` al navegador: compuerta selectiva por ruta (C-001A), Compras (C-001B), Clientes (CU-001), Productos (PR-001) y retiro de la descarga de ventas, la compuerta y IndexedDB (C-001Z) | Diagnóstico hecho · orden aprobado: SEC-003D, C-001A, C-001B, CU-001, PR-001, C-001Z |
| CU-001 | Clientes en servidor: CU-001A (servidor y simulación) y CU-001B (pantallas, retiro de `customerDecisionEngine`) | Ver la sección "Clientes — CU-001" |
| C-001A | Compuerta selectiva por ruta: cada pantalla descarga solo sus datasets; resumen del Centro de datos y lista de marcas de Configuración desde el servidor | Desplegado (058a66e) · defecto de `targets` en Compras corregido en C-001A-HOTFIX1 |
| C-001A-HOTFIX1 | Compras vuelve a hidratar `targets` (días laborables del motor de pronóstico) y la prueba de paridad revisa el motor, no solo la pantalla | Desplegado (ee76007) · validado: `targets` 0.03 MB |
| C-001B | Compras sin descargar ventas: `GET /api/purchasing/item-demand` (demanda por artículo agregada en el servidor), texto de Configuración › Calendario comercial | Cerrado y validado en producción (2 dic 2026): Compras 223.9 → 18.1 MB, memoria 75 MB, posible sobrecompra 674 = 674 |
| RCI-001 | Revisión de Compras e Inventario con datos reales y criterios del gerente (cobertura, "crítico", PO vencidas, solicitudes sin cargar) | Pendiente · fuera de C-001B |

Línea base medida en producción el 2 dic 2026 (pantalla Clientes, usuario admin, todas las marcas):

| Medida | Valor |
|---|---|
| `/api/data/*` descomprimido | 247 MB |
| · sales | 212 MB |
| · customers | 11.9 MB |
| · purchases | 10 MB |
| · products | 3.9 MB |
| · projects | 3.6 MB |
| · pricing | 2.2 MB |
| · inventory | 1.6 MB |
| · purchase-requests | 1.3 MB |
| Memoria de la pestaña | 1,092 MB |
| `sales_facts` | 573,452 filas (257 MB en disco) |

Metas:

- C-001A: Acciones y Configuración descargan 0 MB; Inventario y Pricing Lab ya no descargan ventas.
- C-001Z: ninguna pantalla descarga ventas.

C-001A (implementado, sin commit):

- Registro único `src/features/data-center/datasets/routeDatasets.ts` (ruta → datasets, con el porqué de cada uno). El router envuelve cada ruta con datos en su propio `DataHydrationGate` con SOLO su lista; una ruta sin datasets no lleva compuerta ni "Cargando datos…". El store carga bajo demanda (`ensureDatasets`, `store/datasetLoaders.ts`): pide lo que falta, lo cargado se reutiliza en la sesión (Clientes → Productos no vuelve a pedir ventas), una petición en curso se comparte, el navegador sigue revalidando cada GET con su ETag (no se fija modo de caché) y `pricing` espera al maestro de productos. Un fallo deja el dataset en `error` (se reintenta en la siguiente visita) y la pantalla se dibuja con el mensaje, como antes.
- Cada pantalla arma su repositorio SOLO con los datasets de su ruta (`useWorkspaceContext(ruta)` + `maskWorkspaceState`): lo que otra pantalla cargó antes en la sesión no cambia lo que muestra.
- Mapa verificado contra las pantallas reales (`tests/architecture/routeDatasetsParity.test.tsx`: se dibujan las pantallas con datos de muestra de todos los datasets y se compara contra lo que mostraban con todo cargado; cada dataset de la lista se prueba necesario y los de fuera, innecesarios): Clientes (directorio y ficha) = ventas + clientes + productos (las claves de producto salen de conciliar ventas con el maestro; los nombres, del maestro de clientes); Productos directorio = ventas + productos; ficha = ventas + productos + clientes + inventario (nombres y reemplazo de catálogo); Compras = compras + solicitudes + inventario + productos + ventas + objetivos (ventas se va en C-001B; los objetivos NO se leen en pantalla pero sí en el motor, ver C-001A-HOTFIX1); Inventario = inventario + productos; Laboratorio de precios = precios + productos; Calidad de producto = ventas + productos. Mi día, Marcas, Pronóstico, Acciones, Configuración y Centro de datos = ninguno. Proyectos, facturación de proyectos y tipos de cambio salen de la hidratación (ninguna pantalla ni motor de pantalla los lee). Los objetivos salían también, y eso fue un error: ver C-001A-HOTFIX1.
- Inventario y Laboratorio de precios NO usan ventas, pero con una diferencia que se midió y no se supuso: el catálogo del inventario venía del repositorio y las ventas marcan estatus a los productos y crean productos que solo existen en ventas. Antes, un producto del inventario que no está en el maestro pero sí en ventas se contaba como clasificado y un estatus de ventas pisaba el del maestro; ahora el catálogo es solo el maestro de productos. En el Laboratorio de precios el nombre de la marca salía del modelo de ventas; sin ventas se muestra la clave de la marca del precio (igual salvo diferencias de mayúsculas).
- `buildBusinessIntelligence` ya no calcula métricas, inteligencia de clientes ni de marcas, ni insights (nadie los leía; la lista de marcas de Configuración dejó de depender de ellos): `core/business/metrics`, `core/analytics/customers`, `core/analytics/brands` y `core/insights` quedan sin consumidor de producción (candidatos de C-001Z). `hasBusinessData` cuenta cualquier dataset cargado (Inventario y el Laboratorio de precios no tienen ventas).
- `GET /api/data/summary` (nuevo): resumen de los 11 datasets sin filas (filas, ignoradas, primer y último periodo, archivo y fecha de la última carga). Acceso: el de las importaciones (`requireDataImportAccess`: alcance total y escritura = admin y manager); un PM, un auxiliar o ingeniería reciben 403. El catálogo y "Fuentes de NetSuite" del Centro de datos lo leen (se vuelve a leer al terminar una importación). Los conteos salen de `COUNT(*)` y `MIN/MAX` de la tabla de cada dataset, no de `data_imports`: las ventas se cargan por partes y la última importación no es el conjunto. Ventas e inventario tienen 0 filas ignoradas (como el resumen del navegador); el resto, las de la última importación. La prueba compara con los constructores del navegador (ventas, metas, productos, inventario, tipos de cambio y clientes).
- `GET /api/settings/brands` (nuevo, solo administrador): lista ligera de marcas (`brandId` y `brandName`, mismo formato de siempre, alcance de marcas del usuario) desde la vista `brand_period_metrics`; Configuración ya no descarga datasets.
- Tipos de cambio: el editor del Centro de datos es una sección que se abre y carga sus filas solo entonces. Las importaciones de precios y de maestro de productos cargan lo que necesitan (maestro y precios) antes de conciliar.
- Avisos `INEFFECTIVE_DYNAMIC_IMPORT` del build corregidos (seis constructores que ya estaban en el paquete principal pasan a import estático).
- Pendiente (no se tocó, C-001Z): la importación de ventas del Centro de datos sigue recargando el dataset consolidado después de guardar; IndexedDB, `GET /api/data/sales` y los endpoints sin uso.
- Efecto esperado por ruta (línea base de producción): Acciones, Configuración, Centro de datos, Mi día, Marcas y Pronóstico 0 MB; Inventario ≈ 5.5 MB (inventario 1.6 + productos 3.9); Laboratorio de precios ≈ 6.1 MB (precios 2.2 + productos 3.9); Productos (directorio) ≈ 216 MB; Productos (ficha) ≈ 229 MB; Clientes ≈ 228 MB; Calidad de producto ≈ 216 MB; Compras ≈ 229 MB (objetivos agrega poco; ≈ 17 MB sin ventas, en C-001B). Las pantallas que aún bajan ventas (212 MB) salen de ello en C-001B, CU-001 y PR-001.

C-001A-HOTFIX1 (implementado, sin commit): defecto de C-001A en producción.

- Defecto: C-001A sacó `targets` de la ruta de Compras porque "ninguna pantalla los lee". Pero el motor de pronóstico de inventario (`forecastBaselineEngine.resolveTarget`) toma los días laborables de la plantilla de cuotas de la marca de cada producto (`brand_targets.working_days`): con ellos hay ritmo del mes (50 % de la demanda esperada), y de ahí salen la demanda esperada, la cobertura, el estatus "excedente" y "Revisar posible sobrecompra" (columnas Forecast y Cobertura). Sin `targets` la demanda se calculaba solo con promedio, tendencia y referencia estacional. La prueba de paridad no lo vio: comparaba el HTML y la muestra no tenía ningún artículo en exceso con PO abierta.
- Arreglo: `targets` vuelve a la ruta de Compras (`routeDatasets.ts`, con su porqué). Solo Compras los hidrata.
- Prueba: la muestra trae E-1 (2 piezas al mes, 120 disponibles, PO abierta de 50): demanda, cobertura y "posible sobrecompra" son iguales con los datasets de la ruta que con todos, y sin `targets` cambian.
- La paridad ahora revisa el MOTOR que cada pantalla usa: cada render registra todas las llamadas al repositorio con su resultado (Proxy sobre `buildBusinessIntelligence`), y se compara contra todo cargado; la necesidad de cada dataset se prueba con pantalla + motor. La muestra incluye ahora proyectos y facturación de proyectos.
- Revisión de las demás rutas contra el motor: ningún otro dataset quitado alimenta un cálculo de pantalla. Diferencias conocidas y documentadas: Inventario (catálogo solo del maestro) y Laboratorio de precios (estatus comercial del producto sin el que ponían las ventas, que la pantalla no lee, y nombre de marca = clave del precio). `context.currentPeriodId` (último periodo de ventas) lo leen solo las fichas de cliente y de producto, que tienen ventas (prueba). Proyectos, facturación de proyectos y tipos de cambio solo alimentan los perfiles de fuentes del cimiento del pronóstico y los miembros del repositorio sin pantalla.

C-001B (implementado, sin commit): Compras deja de descargar las ventas.

- Medición en producción (2 dic 2026): línea base de Compras 223.9 MB (ventas 207.4, compras 9.8, productos 3.8, inventario 1.6, solicitudes 1.3, objetivos 0.03). La consulta de la demanda, con la ventana {2025-12, 2026-06..2026-12}: todas las marcas 316 ms, 10,064 filas, 1.69 MB; un PM (UNV + ZKTECO) 78 ms. Sin migración 046. Meta de la ruta: ≈ 18 MB.
- `GET /api/purchasing/item-demand` (nuevo; `server/services/purchasingDemandService.js`, `server/routes/purchasing.js`): el servidor decide la ventana con la regla del motor de pronóstico (el mes en curso = el último periodo con venta del alcance, los 6 periodos con venta anteriores y el mismo mes del año previo si tiene venta) y devuelve la cantidad y el ingreso por periodo, marca, código, nombre y modelo, más todos los periodos con venta, el periodo en curso y el corte (fecha máxima de venta). El producto de cada fila NO se resuelve en el servidor: depende del maestro de productos, que el navegador ya tiene y concilia con sus reglas (nombre, código, marca + modelo), así la paridad sale por construcción. Alcance de marcas igual que `GET /api/data/sales` (mismo filtro y mismas validaciones, cualquier rol con alcance válido); solo cantidad e ingreso, nunca utilidad ni costo (prueba de claves permitidas); ETag con `applyDatasetCache` (estado de ventas por alcance, sin alcance de costos). Sin migración: la consulta lee ~200 mil filas por `idx_sales_facts_period_id` y agrega (316 ms).
- La ruta de Compras pide compras, solicitudes, inventario, productos, objetivos y la demanda (`purchasing-demand`, un id del registro que no es un dataset del Centro de datos: no se importa ni está en el catálogo). Sin ventas. Los periodos con venta fuera de la ventana se registran como periodos vacíos (`knownPeriodIds`) para que el motor lea la misma historia (consecutiva o con huecos) que con todas las ventas. El repositorio se arma como "costo oculto" (sin utilidad: nunca un 0).
- Paridad (`tests/architecture/purchasingDemandParity.test.ts`): el pronóstico con la demanda del servidor (el servicio real contra un pool en memoria) contra el de antes con todas las ventas, sobre los mismos hechos: mes en curso, mes cerrado, alcance de un PM, orden de filas, sin venta del mismo mes del año anterior, menos de 7 meses de historia, hueco en la historia, artículo que dejó de venderse antes de la ventana y exceso con PO abierta. Compara demanda, cobertura, estatus, señales, confianza e inventario + abastecimiento completo. La comparación tiene dientes (ventana corta, fila faltante y cantidad cambiada se ven).
- Diferencias decididas o conocidas: (1) el subtítulo "N productos disponibles en Forecast" pasa a "N productos con venta en la ventana de demanda (dic 2025 y jun–dic 2026)": cuenta los artículos con venta en la ventana, no todos los que alguna vez vendieron; (2) un artículo sin venta en la ventana tiene demanda nula (antes, ceros): equivalentes ("sin demanda"); (3) el estatus comercial del producto en el contexto de catálogo del pronóstico sale solo del maestro: las ventas (columna "Estatus") ya no lo pisan. Lo encontró la propia comparación; ninguna pantalla ni señal de Compras lo lee (prueba).
- Simulación para producción (solo lectura): `npm run build:simulation` genera `dist-simulation/simulatePurchasingDemand.mjs` (un solo archivo; `pg` y `dotenv` quedan externos), se copia a `server/scripts/` y se corre desde `server/` con `node --max-old-space-size=4096 scripts/simulatePurchasingDemand.mjs [--brands=UNV,ZKTECO] [--max=200]`. Carga los datasets con los servicios de lectura y el código del navegador, calcula el pronóstico con todas las ventas y con la demanda del servidor y reporta cada diferencia (salida 0 sin diferencias, 1 con ellas, 2 error). Carga `server/.env` desde la ubicación real del archivo (`server/scripts/lib/scriptEnvironment.js`; `--check-config` solo valida la configuración) y falla con los NOMBRES de las variables que faltan, sin imprimir valores; importa `db/pool.js` después de cargar el `.env` (la primera corrida falló porque el pool se creaba antes: contraseña indefinida); fuerza solo lectura por sí mismo (`PGOPTIONS` + `SHOW transaction_read_only` antes de consultar). El flujo completo se prueba con datos de muestra (`purchasingDemandSimulation.test.ts`) y el paquete construido se prueba con un `.env` falso (`tests/scripts/simulationBundle.test.ts`); la conexión a la base y las consultas SQL solo se verifican en producción con este script.
- Configuración › Calendario comercial: el texto dice lo que hace CAL-001 (días hábiles = lunes a viernes menos feriados oficiales y días de la empresa de Configuración › Calendario; la plantilla de cuotas ya no define los días hábiles) y, mientras Compras no pase al calendario: "La cobertura de Compras todavía usa los días de la plantilla de cuotas." Decisión: paridad estricta (opción A); el paso de Compras al calendario CAL-001 va en un sprint aparte con su comparación.
- Efecto esperado: Compras ≈ 18 MB (compras 9.8 + solicitudes 1.3 + inventario 1.6 + productos 3.8 + objetivos 0.03 + demanda 1.69) contra 223.9 MB.
- Fuera de C-001B: la cobertura (685 meses, "crítico") no se toca.

RCI-001 (pendiente, fuera de C-001B): sprint de revisión de Compras e Inventario con datos reales y criterios del gerente. Incluye: (1) cobertura: qué demanda la define (mes en curso o promedio de los últimos N meses), tope en pantalla y qué significa "crítico" (casos de 685 meses y "críticos sin demanda": la frase no existe en Compras, ver de qué pantalla viene); (2) 1,914 PO vencidas (84.5 % de las abiertas): revisar si son PO viejas sin cerrar en NetSuite o la fecha que se toma para vencida; (3) solicitudes de compra sin cargar desde el 26 ago 2026; (4) el paso de Compras al calendario CAL-001 para los días laborables del pronóstico (hoy los de la plantilla de cuotas), con su comparación. (5) 95 artículos con sustituto (Superseded o sustituto directo) sin conciliar en Product Master: la referencia de reemplazo no se resuelve contra el maestro y el pronóstico levanta "Referencia de sustitución no resuelta". La lista está en el servidor, en `/tmp/sustitutos-sin-conciliar.txt` (no está en el repositorio): decidir si se corrige el maestro en NetSuite o la conciliación.

Nota (SEC-003D): `GET /api/data/targets` no filtra por marcas asignadas, solo oculta utilidad y margen según el alcance de costos. No se toca ahora; Compras lo vuelve a usar (C-001A-HOTFIX1) y el resto de rutas lo dejaron en C-001A.

## Clientes — CU-001

| Entrega | Alcance | Estado |
|---|---|---|
| CU-001A | Servidor: reglas de Clientes, `GET /api/customers`, `GET /api/customers/:id`, Top 10 y concentración en `/api/brands/:brand/customers`, `/api/data/customers` sin 6 campos personales, simulación de paridad | Desplegada y validada (b5635b3) |
| CU-001B | Pantallas del boceto, retiro de `customerDecisionEngine` y su modelo, ruta de Clientes sin datasets | Desplegada |
| CU-001B-HOTFIX1 | Recuperado por 90 días entre compras, universo de 12 meses, texto de "Por recuperar" con meses, "Descargar Excel" de las pestañas Clientes y Productos, script de medición | Desplegada y medida |
| CU-001B-HOTFIX2 | "Requieren atención" = solo por recuperar y caída, con el mínimo de $1,000; "Inactivos y perdidos" como filtro y estado aparte | Implementada · sin commit · pendiente de medir en producción |

Medición en producción (2 dic 2026, solo lectura): 573,868 líneas, 8,256 clientes, vista `brand_customer_period_metrics` 198,963 filas (35 MB). Directorio Mis clientes (UNV + ZKTECO) 29 ms y Todos 221 ms; ficha del cliente más grande (26,465 líneas): historial de 24 meses 131 ms, top de productos 21 ms, dejó de comprar 7 ms, mezcla por marca 1 ms; Top 10 de marca menos de 1 ms. **Sin migración 046** (ningún índice nuevo).

Decisiones (Juan, dic 2026): (1) retirar la salud 0–100, las probabilidades fijas, la frecuencia activa, los KPIs duplicados y `customerDecisionEngine` (en CU-001B, cuando no tenga consumidor); (2) estado del cliente = ciclo de vida de `CLAUDE.md` (Nuevo, Recuperado, Activo, Inactivo 90–179 días, Perdido 180 o más); "por recuperar" es motivo de atención con la definición del servidor, no un estado; (3) del maestro la ficha muestra KAM y representante, no correo, teléfono ni RFC; (4) "Mis clientes" = clientes con venta en las marcas del usuario, "Todos" solo con alcance total; (5) la mezcla por marca lleva el PM de cada marca; (6) "crece en una marca" es una OPORTUNIDAD de las señales: incremento de al menos $1,000 (`minimumListedAmount`) contra la ventana comparable, sin tope de Top 10, desde el día hábil 10, sin cuentas excluidas y con el perfil de impulsores; (7) 12 meses contra 12 previos con meses cerrados, la serie de 24 meses sí incluye el mes abierto; (8) cuentas genéricas (044/045) visibles con la etiqueta "Excluida" y fuera de Top 10, concentración y señales; un fabricante de una marca de la vista no aparece en el directorio; (9) concentración = venta del Top 10 entre la venta sin excluidos; (10) señales por par cliente × marca (la acción va al PM de esa marca); (11) 10 productos en "top 12 m" y 10 en "dejó de comprar"; (12) nombre: maestro y, si no existe, el de ventas.

CU-001A (implementada, sin commit):

- `server/services/customerRules.js` es el ÚNICO lugar de las reglas (puras, sin base): estado (Nuevo, Recuperado, Perdido, Inactivo, Activo, en ese orden), motivo de atención (perdido, inactivo, por recuperar, caída), directorio (indicadores, Top 10, filtros, órdenes, búsqueda sin acentos, páginas de 50), serie de 24 meses (un mes sin venta es `null`, nunca 0), señales (con su cuerpo para "Crear acción"). Reutiliza sin números nuevos la caída de −15 % desde el día hábil 10 (`attentionDeclineThreshold`, `declineEvaluation`), "por recuperar" de Mi día (compró el mes base y nada en los 2 meses completos siguientes), la ventana equivalente con calendario (CAL-001), `minimumListedAmount`, los perfiles de `classifyDriverCustomer` y el tamaño de página. El ciclo de vida de `core/analytics/customers` (sin consumidor desde C-001A) pasa aquí.
- `GET /api/customers` (`server/routes/customerIntelligence.js`): `view=mine|all` (la regla de Mi día: "all" solo con alcance total, 403 sin él), `period`, `sections=summary,top,table`, `q`, `filter=attention`, `sort=revenue|growth|decline|last-purchase`, `dir`, `limit` (50, máximo 500), `offset`. Indicadores, Top 10 y una página; sin utilidad ni costo. Las cifras son en las marcas de la vista.
- `GET /api/customers/:customerId`: encabezado (nombre del maestro, KAM, representante, estado, marcas), indicadores (periodo contra equivalente, 12 meses cerrados contra 12 previos, días desde la última compra, marcas y productos activos), 24 meses (venta, utilidad, margen, documentos, productos, marcas), mezcla por marca con el PM de cada una, productos (top 12 m y dejó de comprar con clave y modelo) y señales con impacto en $ y la acción lista para `POST /api/actions` (origen `customer`, la acción abierta de la misma regla y marca se informa). Cliente sin venta en las marcas de la vista: 404; marca fuera de la vista: 403. **Regla de costos (SEC-003D):** la utilidad de un mes solo sale si el usuario tiene costo en TODAS las marcas de ese mes (`BOOL_AND` en la consulta): si no, `null` con `costHidden`, nunca una suma parcial ni 0.
- `GET /api/brands/:brand/customers` agrega `top10` y `concentration` del periodo (sin fabricante ni cuentas genéricas ni ventas sin clave de cliente, misma población en el numerador y el denominador).
- `GET /api/data/customers` deja de enviar `email`, `phone`, `whatsapp`, `tax_id`, `primary_contact` y `price_level` (van como `null`, no se leen de la tabla) y sube `DATASET_RESPONSE_FORMAT_VERSION` a 4. Sigue enviando el resto del maestro a cualquier usuario sin alcance de marcas (código y nombre de todos los clientes, KAM, representante, clasificaciones): se retira por completo en PR-001, cuando la ficha de producto deje de usarlo.
- Simulación de paridad en producción (solo lectura): `npm run build:simulation:customers` genera `dist-simulation/simulateCustomers.mjs`; se copia a `server/scripts/` y se corre desde `server/` con `node --max-old-space-size=6144 scripts/simulateCustomers.mjs [--brands=UNV,ZKTECO] [--top=200] [--random=100] [--max=10]` (`--check-config` solo valida la configuración). Carga `server/.env` desde la ubicación real del archivo antes del pool, fuerza solo lectura (`PGOPTIONS` + `SHOW`) y compara el servidor contra el modelo actual del navegador para los 200 clientes con más venta, 100 al azar (determinista) y el alcance de un PM: venta del periodo, historial de 24 meses (venta, utilidad, marcas), marcas de los 12 meses cerrados, nombre, venta total del periodo, y la consistencia de la vista contra `sales_facts` por cliente, marca y periodo. Reporta las diferencias POR TIPO; los documentos, los productos distintos y el estado se reportan (con los cambios de estado por transición) pero no hacen fallar la corrida; los demás deben ser cero (salida 0 o 1; 2 si hay un error).
- Simulación en producción (2 dic): vista contra `sales_facts` 0 distintas; venta, historial de 24 meses y nombres 0 diferencias; corrida de un PM salida 0; estado active→recovered 9 (esperado). Falló "Marcas del cliente (12 meses cerrados)" en "todas": el servidor omitía TECNOSINERGIA. Diagnóstico: ningún filtro por marca (el servidor no nombra marcas ni filtra por PM; "todas" no lleva predicado de marca) y la venta, el historial, el directorio y el Top 10 ya incluían TECNOSINERGIA. La diferencia era el CRITERIO de "marca activa": el servidor exigía suma positiva de los 12 meses y el modelo, una compra (un mes con venta positiva). Una marca con notas de crédito o descuentos puede sumar 0 o menos y haber sido comprada. Corregido: marca activa = al menos un mes con venta positiva en los 12 meses cerrados (la mezcla sigue listando TODAS las marcas con su suma real); la simulación explica cada marca distinta (suma y meses con compra de cada lado). La suposición de causa se confirma en la siguiente corrida.
- "Crear acción" sin PM: la mezcla por marca muestra PM "—" y la señal trae `canCreate: false` con el motivo (la marca no tiene PM activo, o tiene varios), con las mismas condiciones que `POST /api/actions` (PM activo con rol activo, escritura y alcance comercial), que respondería 409.
- Diferencias conocidas respecto al modelo actual: (a) documentos: la ficha cuenta facturas distintas por cliente y mes (como el modelo); (b) productos distintos: el servidor cuenta la clave ERP normalizada, el navegador concilia con el maestro de productos; (c) estado: el nuevo usa la ventana comparable y las marcas de la vista (el anterior usaba el mes anterior completo y todas las marcas).
- Pruebas: reglas, consultas y ensamblado de la ficha y el directorio, ruta (vista, alcance, 403/404/400, costos, montaje), campos retirados del maestro, Top 10 de marca, simulación (con dientes), paquete construido (configuración, solo lectura).

CU-001B (implementada, sin commit):

- Directorio `/customers` sobre `GET /api/customers` (`src/features/customer-intelligence/`): encabezado con Mis clientes / Todos (la misma vista compartida `usePortfolioView`; "Todos" solo con alcance total) y periodo; 4 indicadores (clientes activos, venta del periodo, concentración Top 10, nuevos y recuperados); Top 10 del periodo; tabla de 50 con estado, motivo de atención (el MISMO `AttentionReasonChip` de Marcas y Mi día), marcas, venta, variación y última compra; filtro "Requieren atención", búsqueda por código o nombre y cuatro órdenes (venta, mayor crecimiento $, mayor caída $, última compra: los que sirve el servidor). Dos llamadas independientes: indicadores y Top 10 (vista y periodo) y tabla (búsqueda, filtro, orden y página), cada una con su carga y su error. Las cuentas excluidas salen con la etiqueta "Excluida". La variación es "—" antes del día hábil 10 de un mes abierto, con la nota de MB-002-HOTFIX2.
- Ficha `/customers/:id` sobre `GET /api/customers/:id`, en el orden del boceto: encabezado (código, nombre, estado, KAM, representante, selector de marca y de periodo; `?brand=` y `?period=` en la URL), 4 indicadores, tendencia de 24 meses, historial mensual (6 meses y "Ver 24 meses"; utilidad y margen "—" con la nota de costos cuando el servidor los oculta, SEC-003D), mezcla por marca con el PM ("—" sin PM), productos (top 12 meses y dejó de comprar, clave y modelo) y señales con impacto en $. "Crear acción" usa el flujo de Inteligencia (`POST /api/actions`, origen `customer`): avisa si ya existe una acción abierta y se deshabilita con su motivo si la marca no tiene un solo PM activo o el usuario no tiene escritura. Un cliente fuera de la vista (404) muestra un mensaje claro y, a quien tiene alcance total, el botón "Buscar en Todos los clientes". Los enlaces que llegan hoy (buscador, "Clientes que impulsan la venta" y ficha de producto con `?brand=`) siguen funcionando.
- Ficha de marca, pestaña Clientes: bloque "Top 10 del periodo" con la concentración (la venta del Top 10 entre la venta de la marca), con cada cliente enlazado a su ficha con esa marca. La variación del Top 10 también espera al día hábil 10.
- La ruta de Clientes ya no baja datasets (`routeDatasets`: `customers` y `customers/:customerId` con lista vacía, sin compuerta). La ficha de producto conserva `sales`, `products`, `customers` e `inventory` hasta PR-001.
- Retirado: `customerDecisionEngine`, `customerDecisionRules`, `customerDecisionTypes`, `customerWorkspaceViewModel` (con su prueba), el adaptador `customerWorkspaceAdapter` y el hook `useCustomerIntelligenceWorkspace`, con una prueba estática (`tests/architecture/customersScreens.test.ts`) de que nadie los importa. Con ello salen la salud 0–100, las probabilidades fijas, la frecuencia activa y los KPIs duplicados.
- Lo que Clientes compartía con Productos y se queda hasta PR-001: el dataset `customers` y `GET /api/data/customers` (la ficha de producto lista los clientes con su nombre), el modelo de periodos de cliente del navegador (`customerPeriods`, `customerBrandPeriods` y sus consultas en `core/business`), `core/decision/costLabels.ts` y el motor de decisión de Productos. `core/analytics/customers` y la simulación de paridad (`npm run build:simulation:customers`) se quedan mientras exista el modelo del navegador (C-001Z).
- Pendientes anotados: los órdenes por porcentaje del boceto (crecimiento y caída en %) no existen en el servidor (CU-001A solo ordena por diferencia en $); la mezcla por marca no tiene "Crear acción" por fila (la acción nace en las señales, que ya traen la marca y su PM); los enlaces de producto de la ficha no existen (la ficha de producto sigue en el navegador hasta PR-001).

CU-001B-HOTFIX1 (implementada, sin commit; correcciones vistas en producción, dic, día hábil 3):

- **Recuperado** (decisión de Juan) = compra en el periodo seleccionado Y su compra anterior (en las marcas de la vista) fue 90 días o más antes (`CUSTOMER_RULES.inactiveDays`, el umbral de Inactivo). Los días se cuentan de la compra anterior a la PRIMERA compra del periodo (interpretación a confirmar por Juan: otra lectura sería medirlo contra el inicio del periodo). Ya no depende de la ventana comparable del día hábil (hoy salían 257 recuperados en el día 3). Nuevo no cambia y precede a Recuperado. Una sola función (`customerStatus`, `customerRules.js`) para indicador, estado de la tabla, Top 10 y ficha; las consultas aportan la compra anterior (`brand_customer_period_metrics`, últimos `last_sale_date` antes del periodo) y la primera compra del periodo (`sales_facts`). Sin migración.
- **Universo del directorio y sus indicadores** = clientes con venta (un mes con venta positiva, el criterio de "marca activa") en los últimos 12 meses, el periodo incluido, en las marcas de la vista (`CUSTOMER_RULES.universeMonths`, `HAVING` de la consulta de hechos). Perdidos e inactivos de ese año aparecen; los de más de 12 meses no se listan ni cuentan, y su ficha abre por buscador o enlace. El encabezado dice "N clientes con venta en los últimos 12 meses". Los indicadores traen además `customers` (el universo), `statusCounts` y `attentionByReason`.
- **"Por recuperar" con meses**: la ventana viaja como periodos (YYYY-MM), no fechas; el texto sale "Por recuperar: compraron en agosto de 2026 y no compraron ni en septiembre ni en octubre de 2026." en las pestañas Clientes y Productos (la respuesta de Productos ahora trae `lossWindow`).
- **"Descargar Excel"** en la ficha de marca, pestañas Clientes (Activos, Por recuperar, Suben, Bajan, Impulsan) y Productos (Vendidos, Por recuperar, Agotados): `GET /api/brands/:brand/customers/export` y `/products/export` con `filter` devuelven la lista COMPLETA del filtro (tope `exportMaxRows` = 20,000, con `truncated`), con las columnas de la pantalla más la clave (cliente o producto, con modelo), la marca, el periodo y la fecha de corte (`brandListExport.js`). Las filas son las MISMAS de la pantalla (`loadCustomerTabPage` y `loadProductTabPage` sirven a la página y al archivo), con el alcance de marcas de la ruta y la regla de costos (sin acceso a costos la columna de utilidad ni se envía). Un solo componente, `ListExportButton`, para las dos pestañas; el archivo se escribe en el navegador con SheetJS como "Exportar detalle". El botón de Impulsan de la pestaña se sustituye por este (Inteligencia conserva el suyo, con la hoja de productos).
- **Medición en producción** (solo lectura): `node scripts/measureCustomerRules.js [--periods=2026-12,2026-11] [--brands=UNVUNIVIEW,ZKTECO] [--format=csv] [--check-config]`, desde `server/`. Llama a `loadCustomerDirectory` (la lectura de la pantalla): universo, nuevos, RECUPERADOS, activos, inactivos, perdidos y REQUIEREN ATENCIÓN con su motivo, por mes y por vista (Todos y un PM).
- Pendiente anotado: la simulación de paridad de CU-001A compara el estado contra el modelo anterior del navegador; con la regla nueva esperará más diferencias de estado (se reportan, no hacen fallar la corrida).

Medición de CU-001B-HOTFIX1 en producción (Todos): dic (día hábil 3) universo 5,466, recuperados 42, requieren atención 3,415 (perdido 1,051 · inactivo 1,229 · por recuperar 1,135); nov, requieren atención 4,218 (perdido 1,197 · inactivo 1,203 · por recuperar 734 · caída 1,084). Esa atención incluía perdidos e inactivos y no tenía mínimo.

CU-001B-HOTFIX2 (implementada, sin commit; decisión de Juan):

- **"Requieren atención"** (filtro, contador, indicador y motivo) = SOLO por recuperar y caída. Inactivo y Perdido siguen como ESTADO (chip y columna Estado), con su propio filtro "Inactivos y perdidos" (`filter=idle`) y su contador aparte (`idleCustomers`), y ya no cuentan como atención. El motivo "Perdido/Inactivo" de la columna de atención desaparece.
- **Mínimo para entrar**: `minimumListedAmount` ($1,000), el mismo de impulsores y "dejó de comprar", sin números nuevos: por recuperar con venta base de al menos $1,000 (la suma de la venta base de las marcas que dejó, `to_recover_revenue` en la consulta de hechos) y caída de −15 % o peor Y de al menos $1,000 en $. Una sola función (`attentionOf`, `customerRules.js`) para el filtro, el indicador y la tabla.
- **Ficha**: las señales ya traían el mínimo en "dejó de comprar productos" y "crece en una marca"; ahora también "dejó de comprar una marca" (venta base de al menos $1,000) y "caída de venta" (al menos $1,000 menos) usan el mismo criterio.
- **Mi día** no muestra "requieren atención" de clientes (su atención es de marcas y su bloque de clientes por recuperar es la lista de la marca, con su propia regla); no cambia. Quedan pendientes de decidir si la lista "por recuperar" de Mi día y de la pestaña Clientes de la marca (venta base mayor a $0) debe pedir también el mínimo.
- `measureCustomerRules.js` reporta el conteo nuevo: requieren atención (por recuperar · caída), cuántos deja fuera el mínimo (`belowMinimum`) y, aparte, inactivos y perdidos.

## Proyectos — PRJ-001

| Entrega | Alcance | Estado |
|---|---|---|
| PRJ-001A | Servidor: el cierre solo cuenta proyectos de la última carga, seguridad de `/api/data/projects`, historial (migración 046), `GET /api/projects` y su Excel, script de medición | Desplegada y validada (b67aedb): 3,997 proyectos sembrados; cierre sin PROY4052 (−$23,520 ponderado); dic: 79 por cerrar USD 2,202,976, E5–E6 ponderado $28,400,639, facturado del mes $1,558,530 (12), muy poco facturado 31, vencida 2, concentración ALERTA PROY4019 67.5 % |
| PRJ-001B | Pantalla Análisis → Proyectos (solo frontend) y los enlaces "Ver proyectos del mes" desde Mi día, Pronóstico y la ficha de marca | Desplegada y validada |
| PRJ-001C | Año contra año de la facturación de proyectos (`GET /api/projects/year-over-year` y su panel en `/projects`): Mes equivalente, Acumulado YTD y Cierre anual como en Marcas, solo lo realizado, con cobertura de facturas de proyecto | Desplegada y validada en producción con 2024 y 2025 cargados (cobertura 2 ene 2024 – 2 dic 2026); el cierre anual y el mes equivalente se quedan como están. **PRJ-001 cerrado** |
| PRJ-002 | Ficha de proyecto | Pendiente |

Inventario en producción (dic 2026): 308 proyectos vivos (01–06), todos en USD; los responsables vienen como "RH### NOMBRE" (BD, PM, ejecutivo); ningún proyecto vivo con fecha por facturar anterior a diciembre; 235 sin PM asignado.

Decisiones (Juan, dic 2026): (1) % facturado = `invoiced_amount` ÷ (`invoiced_amount` + `amount_to_close`), ambos del reporte (USD); "muy poco facturado" = menos de 10 %; (2) filtros PM, BD, ejecutivo y sucursal = el texto del archivo ("RH### NOMBRE"), opciones solo con proyectos vivos, alcance del usuario = marcas; (3) historial desde el despliegue; (4) el cierre cuenta SOLO proyectos de la última carga; (5) el monto por cerrar y el ponderado por marca principal, lo facturado por la marca de cada artículo, columna "Marcas facturadas", el proyecto entra a una selección por su marca principal O una marca facturada sin duplicar el pipeline; (6) alerta de concentración: un proyecto con 30 % o más del ponderado del mes; (7) fecha recorrida = fecha por facturar actual − primera fecha registrada en el historial, 60 días o más; (8) menú Análisis → Proyectos y enlaces desde el cierre; ficha de proyecto en PRJ-002.

PRJ-001C (implementada, sin commit): año contra año de la facturación de proyectos.

- **Qué es**: el panel "Año contra año de la cartera" de Marcas (MB-001C) aplicado a las FACTURAS de proyecto, con el alcance y los filtros de la pantalla (Mis marcas / Todas, marca principal o facturada, PM, BD, ejecutivo, sucursal; la etapa y la búsqueda no aplican a una factura). Mismas pestañas (Mes equivalente, Acumulado YTD, Cierre anual), mismo calendario de días hábiles (CAL-001) y mismas columnas: año · año −1 · año −2 · vs año −1 · vs año −2. No se duplica ninguna regla: `buildYearWindowPlan`, `assembleYearComparison`, `variationSet`, `declineEvaluation` y `costVisibleForPortfolio` son los de Marcas; `yearWindowsStatement` ganó opciones (`prefix`, `source`, `productKey`; sin ellas el SQL de Marcas es idéntico) y `windowRevenueQuery` suma la venta total del alcance por ventana.
- **Conceptos (solo lo realizado; el pipeline no tiene historial antes del 3 dic 2026, así que no hay proyección)**: Facturación de proyectos (ventas de los documentos de proyecto, la misma regla que "Facturado del mes"); % de la venta total del periodo (proyectos ÷ toda la venta del alcance; "—" si no hay venta); Utilidad bruta y margen ("—" sin acceso a costos de TODAS las marcas de la selección, SEC-003D); Proyectos facturados (distintos con alguna factura en el periodo); Clientes con factura de proyecto (distintos).
- **Cobertura**: la primera factura de proyecto activa de `project_billings` (`MIN(billing_date)`). Una ventana que empieza antes (salvo que los días anteriores a esa primera factura no sean hábiles según el calendario: un 1 de enero feriado no la hace incompleta) sale "—" con sus variaciones y la nota "Sin datos de facturas de proyecto antes de <fecha>"; nunca 0. Una ventana cubierta sin ninguna factura SÍ es un cero real (nada se facturó). Sin ninguna factura en el registro, todas las columnas dicen "Sin facturas de proyecto registradas".
- **Día hábil 10**: en un mes abierto, las variaciones del mes equivalente salen "—" con "Se compara a partir del día hábil 10" (la misma constante y función que Marcas). **Cierre anual**: el año en curso es lo facturado al corte ("2026 (al corte)") y no se compara contra un año completo: sin variaciones, con su nota.
- **Pantalla**: abre sola en Mis marcas y en Todas (sin "Ver comparativo"; mientras calcula, Todas dice "Calculando comparativo de todas las marcas…"); recarga al cambiar el mes o un filtro de marca, PM, BD, ejecutivo o sucursal (no la etapa, la búsqueda, el orden ni la página). Llamada propia: un fallo no toca la tabla.
- **Medición en producción (dic 2026, `node scripts/measureProjectYear.js --month=2026-12 --brands=<marcas de un PM> --explain --runs=3`, solo lectura; una llamada responde las 3 pestañas)**: Todas 0.66–0.72 s y un PM 0.09 s. Como Todas queda bajo 1 s (el umbral que colapsa el panel de Marcas), el panel NO se colapsa: `yearRequestKey` ya no depende de un clic. Si algún día Todas pasa de 1 s, se vuelve a colapsar como en Marcas (`COLLAPSE_THRESHOLD_MS` del script).
- **Cobertura real de facturas de proyecto: desde 2026-01-02 (no desde 2025).** Hoy las ventanas de 2025 y 2024 salen "—" con "Sin datos de facturas de proyecto antes de 2 ene 2026" (nunca 0): solo el año en curso tiene cifras. Juan cargará 2025 y 2024 en el Centro de datos (el importador de facturas por proyecto reemplaza por documento); al cargarlas, la primera factura de `project_billings` retrocede y el panel completa esas columnas solo, sin cambios de código. Después de cargar, volver a correr el script para confirmar la cobertura por mes.
- Sin migraciones.

PRJ-001B (implementada, sin commit; solo frontend, `src/features/projects/`):

- **Ruta `/projects`**, menú **Análisis → Proyectos** (después de Pronóstico; salió de Gerencia, donde estaba reservada). Workspace nuevo `projects` con los mismos roles que Pronóstico (admin, manager, pm y assistant). Sin datasets (`ROUTES_WITHOUT_DATASETS`) y fuera de la compuerta: solo lee `GET /api/projects` y `/api/projects/export`. "Todas" solo con alcance total (vista compartida `usePortfolioView`); un enlace puede abrirla en una vista (`?view=`) pero nunca amplía el alcance (el hook gana un segundo parámetro `fromUrl`).
- **Encabezado**: datos al corte, la carga de proyectos usada (#, fecha), Mis marcas / Todas y el mes de facturación (con "Todos los meses"). **Filtros** (marca, PM, BD, ejecutivo, sucursal, etapa 01–06 y búsqueda): las opciones salen de `GET /api/projects` ("Sin PM asignado" incluido) y TODO vive en la URL (`?month=&brand=&pm=&bd=&executive=&branch=&stage=&q=&sort=&dir=&offset=`): los enlaces y "volver" funcionan; un valor inválido cae a su default. La búsqueda llega a la URL al dejar de escribir (300 ms).
- **5 indicadores** (por cerrar del mes en USD y MXN, E5–E6 ponderado, facturado del mes, muy poco facturado y fecha recorrida con "Historial desde <fecha>"), la línea de fechas vencidas, la **concentración** (top 5 con % del ponderado; ≥ 30 % en rojo con alerta) y el **pipeline por mes y etapa** (un clic en un mes cambia el filtro). **Tabla** de 50 con las columnas del boceto más "Marcas facturadas", avisos de fecha (vencida, recorrida con sus días, sin fecha), "No entra al cierre" por etapa o por tipo de cambio, "Entra por una marca facturada", USD y MXN, % facturado ("—" sin dato, nunca 0 %), ponderado ("—" si no cuenta), facturado del mes, responsables como vienen en el archivo, historial (cambios de fecha y de monto) y 6 órdenes. La fila todavía no abre ficha (PRJ-002): solo un tooltip.
- **"Descargar Excel"** = el mismo componente de las pestañas de marca (`ListExportButton`, ahora genérico; `kind="proyectos"`) con `GET /api/projects/export` y los mismos filtros (lista completa, tope 20,000).
- **Enlaces "Ver proyectos del mes"**: Mi día (junto a "Cómo se calcula el cierre del mes"), Pronóstico (bloque de proyectos 05–06) y ficha de marca → Pronóstico (con `?brand=` y, para quien tiene alcance total, `view=all`). Abren `/projects` con el mes y la vista.
- Fragmento de consola para medir `/projects` y una página: ver el reporte de la entrega.

PRJ-001A (implementada, sin commit):

- **Cierre solo con la última carga**: `pipelineProjectsQuery` (`forecastService.js`) agrega la condición de `projectsLatestImport.js` (`p.import_id` = última carga completada de `projects`, con el mismo orden que `loadLatestImports`). Aplica a Mi día, Pronóstico, la ficha de marca e Inteligencia, que leen el pipeline con esa misma consulta. Un proyecto que ya no viene en el archivo conserva su última etapa y fecha pero salió del reporte (facturado, cancelado o filtrado) y deja de pesar. `pipelineProjectsReport.js` lo refleja: motivo "no viene en la última carga de proyectos", columna `habria_entrado_sin_la_regla` en el CSV y un bloque con el IMPACTO (proyectos, monto neto y ponderado que salen del cierre, por marca y los 15 mayores) junto al ponderado del cierre con y sin la regla. **El impacto en diciembre se mide en producción con ese script** (`node scripts/pipelineProjectsReport.js --period=2026-12`).
- **Seguridad**: `GET /api/data/projects` y `/api/data/project-billings` (también su resumen y la conciliación) solo para quien tiene acceso al Centro de datos (alcance total y escritura, `requireDataImportAccess`, como `/api/data/summary`). Antes pedían solo sesión: cualquier usuario podía bajar todos los proyectos (clientes, BD, ejecutivos y montos de todas las marcas). Ninguna pantalla los descarga (ninguna ruta de `routeDatasets` los pide).
- **Migración 046 `project_snapshots`** (con su rollback y `REQUIRED_SCHEMA`): por carga y proyecto (`import_id`, `internal_id`, `project_id`, `status_code`, `estimated_billing_date`, `estimated_close_date`, `amount_to_close`, `invoiced_amount`, `currency`, `primary_brand`, `captured_at`). Guarda SOLO CAMBIOS: la primera aparición de un proyecto es su línea base y después una fila solo si algún campo seguido cambia contra la última fila del proyecto. Con los números de FW-007 (3,772 proyectos, 308 vivos): una foto completa por carga serían ~3,800 filas semanales (~35 MB al año); solo los cambios, unos cientos de filas al mes (unos pocos MB al año). La migración siembra la línea base (una fila por proyecto de hoy, con la carga de la que viene su fila) y sube `data_cache_version`. Se llena al terminar cada carga de proyectos, en la MISMA transacción (`projectChunkImportService.js`, `projectSnapshots.js`).
- **`GET /api/projects`** (`view=mine|all`, `month=YYYY-MM|all`, `brand`, `pm`, `bd`, `executive`, `branch`, `stage`, `q`, `sort=weighted|amount|billing-date|billed|moved|name`, `dir`, `limit`, `offset`): indicadores (por cerrar del mes en todas las etapas y en E5–E6 con neto y ponderado, facturado del mes, fecha vencida, muy poco facturado, fechas recorridas), concentración (top 5 con % del ponderado y alerta), pipeline por mes y etapa, opciones de los filtros (solo proyectos vivos y del alcance; "Sin PM asignado" como `__none__`) y la tabla paginada. Montos en USD del reporte y en MXN con el tipo de cambio del MES de la fecha por facturar (`loadExchangeRates`); el ponderado y el neto usan `pipelineContribution` y lo ya facturado después de la carga (`loadBilledAfterImport`), las mismas funciones del cierre. El facturado del mes sale de las ventas de los documentos de proyecto del cierre (`PROJECT_DOCUMENTS_CTE`) por la marca de cada artículo. `GET /api/projects/export`: la lista completa de los filtros, con tope de 20,000 filas (`truncated`), con las columnas y las filas que decide el servidor (`projectExport.js`), igual que las pestañas de marca. Un proyecto no tiene costo ni margen: no hay nada que ocultar (SEC-003D no aplica).
- **Decisiones de lectura que tomé** (a confirmar): vivo = etapas 01–06 de la última carga sin repetidos (07 y 08 no entran); el % facturado es "—" si falta alguno de los dos montos del reporte (no se asume 0); "fecha vencida" compara contra el día de hoy en la zona de México; el ponderado de un proyecto es el de su mes y cuenta como "entra al cierre" (`entersClose`) solo en el mes abierto con días restantes; las marcas facturadas son las de los artículos de las líneas de factura activas de toda la vida del proyecto, y lo facturado del mes sale de las ventas del mes.
- Medición en producción (solo lectura): `node scripts/measureProjects.js [--month=2026-12|all] [--brands=UNVUNIVIEW,ZKTECO] [--format=csv] [--check-config]`, desde `server/`: proyectos vivos, por cerrar, ponderado, facturado del mes, vencidos, muy poco facturado, recorridas, concentración y cuántos proyectos 01–06 salieron del reporte.

## Productos — PR-001

Paso 0 (inventario de lo que hoy hace Productos, solo lectura) hecho en dic 2026; boceto aprobado ("Productos — directorio" y "Productos — ficha de producto").

| Entrega | Alcance | Estado |
|---|---|---|
| PR-001A | Servidor: `GET /api/products` (directorio, indicadores, Top 10, tabla y Excel) y `GET /api/products/:itemKey` (ficha), reglas en `productRules.js`, scripts de medición y de paridad. SIN pantallas | Implementada · sin commit · pendiente de medir en producción y de correr la paridad |
| PR-001A-HOTFIX1 | Identidad del producto = la cascada de conciliación que ya existe en SQL (Name → código → marca + modelo, marca del maestro); caída con mínimo de $1,000; estatus E = Nuevo siempre; el disponible sin el almacén de proyectos en una sola regla (Mi día, pestaña de marca, Inteligencia, Pronóstico y Productos) | Desplegada y medida (b8435a8..023f6a8): paridad de nov 2026 en 0 en todo salvo el total del periodo; cambian 13 artículos en Mi día (agotados con demanda 242→248, sin demanda 421→424, por agotarse 219→221), aceptado |
| PR-001A-HOTFIX2 | El total del periodo del directorio es TODA la venta (la de Marcas), con "Ajustes y notas de crédito fuera del directorio" y "Ventas sin artículo" (esta solo si no es $0); script de reconciliación; simulación y medición actualizadas; DISEÑO de la 047 (sin implementar) | Total conciliado en producción (806c8c2): total de Productos $43,667,716.91 = Marcas "Todas"; fuera del directorio solo 2 artículos de TECNOSINERGIA (SV001TSN17 −$136,834.57, SV001TSN26 −$64,539.14), sin artículo $0, sin explicar $0 · Paso 0 implementado, sin commit · 047 en espera de la medición (`docs/PR-001_047_DISENO_IDENTIDAD_PERSISTIDA.md`) |
| PR-001A-HOTFIX3 | Migración 047 completa: mapa de identidad persistido + agregados por tupla y día y por tupla, cliente y mes, con tabla de estado, interruptor y caída a la cascada en vivo; refresco en la misma transacción de cada importación de ventas y de productos; el directorio y la ficha leen los agregados; `measureProducts` compara en vivo contra persistido ("resultado IDÉNTICO"); Mi día: una sola función para las alertas de existencia | Validado en producción (c0a2676): persistido IDÉNTICO; ficha de Todas 0.35 s; directorio de Todas 1.5 s aceptado; refresco +12.5 s por importación de ventas; tablas 112 MB |
| PR-001B | Pantallas de Productos sobre el servidor: directorio `/products` (Mis marcas/Todas, periodo, 4 indicadores con la nota de ajustes, Top 10, tabla paginada con búsqueda, estatus A–E, "Requieren atención", orden y Excel) y ficha `/products/:itemKey` (encabezado con sustituto y Superseded By, 4 indicadores, 24 meses, historial 6 + "Ver 24 meses", inventario por sucursal con PROYECTOS aparte, OC por recibir, principales clientes con su venta real, clientes que dejaron de comprarlo y señales con "Crear acción"); rutas sin datasets; enlaces desde Mi día, marcas, Clientes, Inventario, Compras y el buscador; retiro del motor de decisión del navegador | Implementado · sin commit · pendiente de validación funcional |
| PR-001C | Calidad de producto en servidor (`/data-quality/products`): `GET /api/data-quality/products` (+ `/export`) con la cascada de identidad de SQL (sin copia), gate Aprobado/Condicionado/Bloqueado con constantes con nombre y mostradas, 4 indicadores, tarjetas de cobertura (marcando las no excluyentes), tabla de excepciones paginada con total y orden por valor, Excel completo (Gross Profit solo con costos); ruta sin datasets; retiro del código muerto del navegador; simulación de paridad `build:simulation:quality` | Implementado · sin commit · pendiente de simulación y validación en producción |
| C-001Z | Retiro de `/api/data/sales`, la compuerta y IndexedDB (lo que Productos deje huérfano) | Pendiente |

Decisiones (Juan, dic 2026): (1) se retiran la salud 0–100, las probabilidades fijas, el BCG, la adopción, el Product Radar, los KPIs duplicados y `productDecisionEngine` (cuando ya no tenga consumidor); (2) estado del producto: Nuevo = estatus E del maestro, Activo = venta en los últimos 2 meses, Dormido = 2 meses o más sin venta; el estatus A–E se muestra aparte, como viene del maestro; (3) universo del directorio = productos con venta en los últimos 12 meses (en las marcas de la vista) más todo artículo con existencia en la última carga de inventario, aunque no haya vendido; (4) concentración en un cliente con la venta REAL de cada cliente: una sola alerta si un cliente pesa 50 % o más de la venta de 12 meses del producto (`PRODUCT_RULES.concentrationShare`); (5) Calidad de producto va aparte (PR-001C); (6) el almacén "002 CDMX : PROYECTOS" se muestra aparte: ni el disponible ni la cobertura comerciales lo cuentan.

PR-001A (implementada, sin commit; solo servidor):

- **`GET /api/products`** (`view=mine|all`, `period`, `q` por clave, modelo o descripción, `status` A–E, `filter=attention`, `sort=revenue|growth|decline|coverage|last-sale|name`, `dir`, `limit`, `offset`, `sections`): indicadores (productos del universo, con venta en el periodo, venta con variación, Top 10 como % de la venta, agotados con demanda, por agotarse, requieren atención por motivo, conteos por estado y por estatus A–E), Top 10 y la tabla paginada (clave, modelo, marca, estatus A–E, estado, motivo, disponible, almacén de proyectos, por recibir, cobertura en días, venta, periodo anterior, variación, clientes, última venta). La variación espera al día hábil 10 de un mes abierto (misma regla y constante que Marcas). **"Requieren atención"** = el primer motivo que aplique: agotado con demanda, por agotarse (≤ 30 días), caída (≤ −15 % desde el día hábil 10) o clientes por recuperar (base ≥ `minimumListedAmount` por cliente, sin fabricantes ni cuentas genéricas 044/045). `GET /api/products/export`: el Excel con el mecanismo de las pestañas de marca (el servidor decide columnas y filas, tope de 20,000, `truncated`).
- **`GET /api/products/:itemKey`** (`view`, `period`): encabezado (estatus A–E, estado, catálogo, PM de la marca, "Superseded By" y sustituto directo con su existencia), 4 indicadores (periodo, 12 meses cerrados, disponibilidad con cobertura y próxima llegada, clientes con la concentración), serie de 24 meses (venta, utilidad, margen, piezas, clientes; SEC-003D: utilidad y margen `null` con `costHidden` sin costo en todas las marcas del mes), inventario por sucursal con el almacén de proyectos aparte y las OC por recibir con su fecha, principales clientes de 12 meses con su venta real (top 10), clientes que dejaron de comprarlo (regla del servidor de por recuperar, base ≥ $1,000 por cliente) y señales con el cuerpo de "Crear acción" (agotado con demanda, por agotarse, caída, clientes perdidos, concentración, crecimiento; entidad `product`, códigos `product.*`). 404 si el artículo no tiene venta (24 meses) ni existencia en las marcas de la vista.
- **Reutiliza sin duplicar**: `buildStockAlerts` / `itemSales` / `resolveSalesWindow` de Mi día (de línea, agotado = existencia 0 con demanda de 3 meses, por agotarse ≤ 30 días), `customerWindows` de Clientes (ventana equivalente con el calendario, ventana de por recuperar, 12 meses, 24 meses), `declineEvaluation`, `shownVariation`, `pmAssignment`, las exclusiones 044/045, `resolveInventoryCoverage` y los cargadores del inventario, la clave del artículo `itemKeySql` y el maestro de productos unido por el Name normalizado. Constantes con nombre en `PRODUCT_RULES`, sin números nuevos salvo los de las decisiones (2 meses, estatus E, 50 %, el almacén de proyectos).
- **Disponible** = existencia (En mano) de la última carga MENOS el almacén de proyectos; es la cantidad con la que se juzga agotado y por agotarse (Mi día todavía suma ese almacén: cuando una marca tenga existencia solo en proyectos, Mi día dirá "no agotado" y Productos "agotado"). El almacén se reconoce por el alias del importador (`PROYECTOS`) y por el nombre de NetSuite (`002 CDMX : PROYECTOS`); el script de medición lista los almacenes reales para confirmarlo.
- **Medición (solo lectura, la hace Juan en producción)**: `node scripts/measureProducts.js --brands=<marcas de un PM> --explain --runs=3`, desde `server/`: los almacenes de la última carga, el tiempo del directorio en "Todas" y de un PM, el de la ficha del producto más vendido, el tiempo y el EXPLAIN de cada sentencia, y si algo pasa de 1 s. **No hay índice sobre la clave normalizada del artículo**: la migración 047 (con su rollback) se propone a partir de esa salida, no antes.
- **Paridad (solo lectura)**: `npm run build:simulation:products` y `node --max-old-space-size=6144 scripts/simulateProducts.mjs [--brands=...] [--period=YYYY-MM]` contra el modelo actual del navegador: venta del periodo, historial de 24 meses (venta, utilidad, piezas, clientes) deben coincidir; el estado, la concentración y "por recuperar" tienen reglas nuevas y se informan sin fallar; los productos que el servidor no encuentra por clave se informan aparte.
- No se toca `/api/data/sales` ni `/api/data/customers` (se retiran en PR-001B / C-001Z). Sin migraciones.

PR-001A-HOTFIX1 (implementada, sin commit; solo servidor). La paridad en producción (nov 2026, mes cerrado) dio 22 diferencias en el historial de "Todas" (venta, utilidad, piezas y clientes), 1 en la venta por producto del directorio, 43,867,221.15 contra 43,667,716.91 en la venta total y 17 en un PM. Diagnóstico de Juan: era IDENTIDAD, no cálculo (el servidor agrupaba por el Name de la línea y tomaba la marca de la línea; el navegador concilia con el maestro).

- **Identidad**: `productsService.js` ya no decide qué líneas son un producto. Toda lectura de ventas pasa por `buildProductIdentityCtes` de `salesAnalyticsService.js` (la cascada que ya estaba en SQL, migración 035: Name → código → marca + modelo, marca del maestro, lo no conciliado por Name + marca de la línea, ambiguos aparte). Esa función ahora se exporta y acepta dos opciones que no cambian su SQL por defecto (`salesSourceSql` y `passthroughColumns`; `buildPersistedFallbackOwnersCte` acepta `scopeParameter`); la prueba de Sales Analytics sigue igual. La cascada corre sobre las TUPLAS DISTINTAS (marca, Name, código, modelo) de las líneas del alcance —miles, no cada línea— y las líneas se unen a su producto canónico por esos mismos valores (`identity_map`). La clave del producto es el Name normalizado del maestro, o `SALES::MARCA::NOMBRE` / `AMBIGUOUS::MARCA::NOMBRE`. La ficha primero pide las tuplas del producto y todas sus lecturas filtran por ellas.
- **Marca y alcance**: la marca que se muestra (y la del PM de "Crear acción") es la del MAESTRO (la de la línea para lo no conciliado). El alcance "Mis marcas" son las LÍNEAS de venta de esas marcas, las mismas filas que `GET /api/data/sales` le da a un PM (así la paridad con el navegador es exacta); el dueño de un nombre no conciliado se elige dentro de ese alcance (candidatos persistidos de la 035, con el alias de Streamax).
- **Estado**: el estatus E del maestro es Nuevo SIEMPRE, aunque no tenga venta en 2 meses. **Caída**: −15 % o peor Y una caída de al menos `minimumListedAmount` ($1,000), como en Clientes (directorio, motivo "Caída" y señal de la ficha).
- **Disponible, una sola regla**: `myDayAvailabilityService` lee la existencia COMERCIAL (existencia total menos el almacén de proyectos, `MY_DAY_AVAILABILITY_RULES.projectsWarehouse`: `PROYECTOS` y `002 CDMX : PROYECTOS`) en `loadInventoryItemRecords`, `loadInventoryItems` y `inventoryForItemsQuery` (la columna Existencia de la pestaña de marca). Cambian juntos: los agotados y por agotarse de Mi día, el filtro "agotados" y la existencia de la pestaña Productos de la marca, "agotados con demanda" de Inteligencia, las señales de Pronóstico y Productos. El script de solo lectura `node scripts/compareAvailabilityRule.js [--brands=...]` dice cuántos artículos cambian de grupo con la regla nueva y cuáles.
- **Medición**: `measureProducts.js` mide aparte la identidad (la cascada sobre las tuplas), la sentencia completa del directorio y cada lectura de la ficha; si algo pasa de 1 s, la 047 se propone desde esa salida.

PR-001A-HOTFIX2 (sin commit; solo servidor). Medición de HOTFIX1 en producción (nov 2026): Todas · directorio 1.63–1.72 s (identidad 0.43 s, ventas por producto canónico 1.57 s), ficha de CI122MER42 1.05–1.09 s (identidad 0.70 s); un PM · directorio 0.50 s y ficha 0.08 s. La paridad dio 0 en venta por producto, historial 24 meses y ficha; solo "venta total del periodo" quedó en +$201,373.71 (servidor 43,869,090.62 contra 43,667,716.91).

- **Por qué esa diferencia**: la simulación sumaba del servidor SOLO los productos que encontraba por clave y del navegador TODOS. Como cada producto encontrado cuadraba, la diferencia es exactamente la venta neta de los productos del navegador que el directorio no lista: −$201,373.71 (notas de crédito y descuentos sin venta positiva en 12 meses ni existencia, fuera del universo). Eran negativos, no ventas "sin artículo" que el servidor tuviera de más.
- **Regla de Juan**: el total del periodo incluye TODO, como Marcas "Todas"; el total del directorio de Productos es el total del periodo de Marcas. `kpis.revenue` (y su variación y el % del Top 10) ya es toda la venta de la vista, leída con la misma función de la cartera de Marcas (`loadWindowRevenue`, la ventana equivalente, sin filtro de marca en Todas). Se reparte en `kpis.listed` (productos de la tabla), `kpis.otherSales.unlisted` (artículos fuera del directorio) y `kpis.otherSales.withoutProduct` (líneas sin nombre, código ni modelo, o sin marca); "Ajustes y notas de crédito fuera del directorio" y "Ventas sin artículo" (esta solo si no es $0) es la suma de las dos últimas, con su nota. Nada se pierde.
- **Qué número es cuál**: `node scripts/reconcileProductsTotal.js --period=2026-11 [--brands=...]` (solo lectura) imprime el total de Productos, el de Marcas (cartera, y la suma de `brand_period_metrics` con y sin marca), su diferencia, el reparto línea por línea (sin marca, sin nombre/código/modelo y lo que no se explica, que debe ser 0) y los artículos fuera del directorio con mayor venta absoluta. Desde aquí no se pueden dar los números de noviembre: salen de ese script.
- **Simulación**: compara el total de los PRODUCTOS (la tabla más los artículos fuera del directorio) contra la suma de todos los productos del navegador, informa aparte los productos de hoy que el directorio no lista (con su venta) y el total del servidor con "Ajustes y notas de crédito fuera del directorio" y "Ventas sin artículo" (esta solo si no es $0), que el navegador nunca asigna a un producto. **Medición**: suma la venta total del periodo y el tamaño de la identidad (líneas y tuplas distintas).
- **Migración 047**: solo el diseño (`docs/PR-001_047_DISENO_IDENTIDAD_PERSISTIDA.md`): mapa de identidad persistido (tabla real, llenada con la misma función de la cascada desde los importadores, con guardia de frescura y lectura en vivo de respaldo) y, solo si hace falta, agregados por tupla y día. Se implementa con tu visto bueno y con el EXPLAIN.

PR-001A-HOTFIX2, decisiones de Juan tras la conciliación (sin commit):

- **Etiquetas**: lo que el total tiene además de los productos de la tabla se llama "Ajustes y notas de crédito fuera del directorio" (los artículos sin venta positiva ni existencia; en noviembre 2026 son 2) y "Ventas sin artículo" (líneas sin nombre, código ni modelo, o sin marca) SOLO cuando es distinta de $0 (`otherSales.withoutProduct.visible`). Las constantes son `ADJUSTMENTS_LABEL` y `WITHOUT_PRODUCT_LABEL`.
- **Paso 0 de la 047 (sin migración)**: `productFactsQuery` lee las líneas UNA vez. Agrupa por producto × cliente (`pair`: las sumas de cada ventana, y la venta base y los meses inactivos de "por recuperar" sin fabricantes ni cuentas genéricas) y el producto (`agg`) es la suma de sus pares: los clientes del periodo son un conteo de pares y los clientes por recuperar los pares que cumplen la regla (adiós `COUNT(DISTINCT)` y adiós CTE `lost`). `line` la lee un solo CTE, así que ya no se materializa dos veces. La respuesta es la misma columna por columna.
- **Medición del Paso 0**: `measureProducts.js` conserva el SQL de antes (`legacyProductFactsQuery`, solo para medir; se borra al aceptar el Paso 0) y por vista imprime el antes y el después de esa sentencia, el cambio en % y **la prueba de que el resultado es idéntico** producto por producto (ingresos, piezas, clientes, última venta, clientes por recuperar…).
- **Regla de decisión**: si con el Paso 0 el directorio de "Todas" queda por debajo de 1.2 s no se hace la 047; si queda por encima, se implementa el mapa persistido del diseño (`docs/PR-001_047_DISENO_IDENTIDAD_PERSISTIDA.md`).

PR-001A-HOTFIX3 (sin commit): por la regla de Juan (> 1.2 s tras el Paso 0: Todas 1.96 s) se implementa la 047 completa.

- **Migración 047** (`server/migrations/047_product_identity_and_aggregates.sql`, rollback en `rollback/`): cuatro tablas DERIVADAS (dueño `pm_intelligence`, `REQUIRED_SCHEMA` con todas sus columnas): `sales_product_identity` (una fila por tupla marca/Name/código/modelo con lo que decidió la cascada que NO depende del alcance; el dueño de un nombre fuera del maestro se resuelve al leer con los candidatos de la 035, como hoy), `product_sales_day` (por tupla y día: venta, piezas, líneas y líneas positivas), `product_customer_month` (por tupla, cliente y mes) y `sales_product_identity_state` (una fila: con qué importaciones se construyó e interruptor `enabled`). No siembra datos de negocio: NO sube `data_cache_version` (ningún `/api/data/*` las lee).
- **Una sola cascada**: las filas de identidad salen de `buildProductIdentityCtes` (opción nueva `canonicalColumns`, el texto por omisión no cambia); `productIdentityRefresh.js` no decide ninguna conciliación.
- **Refresco** (`productIdentityRefresh.js`, dentro de un SAVEPOINT en la transacción que cierra la importación): una importación de ventas reconstruye identidad y agregados (DELETE + INSERT, nunca TRUNCATE: no bloquea a quien lee) y una de productos solo recalcula las columnas de identidad en su lugar. Un fallo se registra y NO falla la importación: el estado conserva los ids viejos, deja de coincidir y las lecturas usan la cascada en vivo. Primer llenado y refresco manual: `node scripts/refreshProductIdentity.js` (`--dry-run` mide el costo sin guardar; `--switch=off|on` es el interruptor).
- **Lecturas**: `resolveIdentitySource`: las tablas solo si el interruptor está encendido y se construyeron con la ÚLTIMA importación de ventas y la última de productos; si no, la cascada en vivo (también si no se pueden leer o la lectura de agregados falla: se registra y se contesta en vivo). El directorio usa los agregados solo cuando su ventana actual son meses completos de los datos (`windowsAreWholeMonths`); la ficha lee la identidad del producto de la tabla (conserva solo las tuplas con venta en las fechas de la lectura). Reglas intactas: día hábil 10 y ventana equivalente salen de `productWindows`, las exclusiones 044/045 se aplican al leer.
- **Medición**: `measureProducts.js` imprime el estado de las tablas (construidas con qué importaciones, filas, tamaño), los tiempos en vivo y persistido de directorio y ficha, "resultado IDÉNTICO" (directorio: todos los productos y campos, y el kpis/Top 10/página; ficha: toda la respuesta) y la meta de Juan: directorio de "Todas" < 1 s y ficha < 0.5 s. Se borró `legacyProductFactsQuery` (el Paso 0 quedó aceptado).
- **Mi día**: `server/services/stockAlerts.js` (`loadStockAlertSources` + `classifyStockAlerts`) es la ÚNICA lectura de entradas y clasificación de agotados / por agotarse; la usan la pantalla y `compareAvailabilityRule.js`, que ahora imprime también los conteos de la pantalla y comprueba que coinciden con "ahora".

PR-001A-HOTFIX3, validado en producción (c0a2676): la 047 quedó IDÉNTICA al directorio y la ficha en vivo; ficha de "Todas" 1.07 → 0.35 s, un PM 7 ms, directorio de un PM 0.13 s, directorio de "Todas" 1.46–1.58 s (la sentencia de hechos desde agregados tarda 1.45 s). Juan acepta 1.5 s en "Todas". El refresco suma 12.5 s a cada importación de ventas y las tablas pesan 112 MB. Disponibilidad ✓ coincide con la pantalla.

- **Optimización posterior (después de C-001Z)**: preagregar "clientes por recuperar" (hoy es lo más caro de la sentencia de hechos desde agregados: recorre `product_customer_month` del mes base y de los 2 meses inactivos por cliente y aplica las exclusiones 044/045 al leer) para bajar el directorio de "Todas" de 1.5 s a menos de 1 s. No se hace antes de C-001Z.

PR-001B (sin commit): Productos sobre el servidor.

- **Pantallas** (`src/features/product-intelligence/`): `api/` (cliente de `GET /api/products`, `/api/products/:itemKey` y `/api/products/export`; la clave SALES::… / AMBIGUOUS::… viaja codificada), `format/productsFormat.ts` (solo cómo se lee: ningún número de regla), `components/` (directorio, ficha y señales; reutilizan `MyDayBlock`, `KpiCard`, `AttentionReasonChip`, `ListExportButton` y el control "Crear acción" de Clientes) y `pages/`. Dos llamadas en el directorio (indicadores + Top 10, y tabla), cada una con su carga y su error; "Todas" muestra "Calculando todas las marcas…" mientras responde.
- **Rutas sin datasets**: `products` y `products/:itemKey` (antes `:productId`) salen de `ROUTE_DATASETS` con lista vacía; ninguna ruta baja ya `customers` ni `sales` por Productos. Calidad de producto sigue con `sales` y `products` hasta PR-001C.
- **Enlaces a la ficha** (clave clicable, `data-product-link`): Mi día (por agotarse y agotados; además con anchos definidos y texto que se ajusta, sin columnas cortadas), la pestaña Productos de la ficha de marca, los productos de la ficha de cliente, Inventario, Compras (inventario, pronóstico y solicitudes) y el buscador global. El id del buscador es la misma clave que usa la ficha (la misma `normalizeSql` del Name del maestro); un producto del maestro SIN Name (solo código) saldría con el código como id y la ficha no lo encontraría (404): no hay ninguno conocido, pendiente de medir.
- **Retirado**: `src/core/decision` completo (motor de decisión, reglas, modelo de vista, motores de inteligencia —BCG, adopción, radar, ADN—, `costLabels` y su prueba), el adaptador, el hook, la página vieja y el panel de reemplazo de catálogo del navegador (la ficha del servidor trae el sustituto y Superseded By con su existencia). Prueba estática `tests/architecture/productsScreens.test.ts`.
- **Simulación de paridad de PR-001A**: sin el motor del navegador ya no hay contra qué comparar el estado, la concentración ni los clientes por recuperar (eran "reglas nuevas" informativas); compara solo hechos (venta, utilidad, piezas y clientes del periodo y de los 24 meses, total del directorio) y reporta identidad y artículos fuera del directorio.
- **`GET /api/data/customers` NO se retiró**: además de la ficha de producto tiene dos clientes más —el importador de clientes del Centro de datos relee lo que guardó para confirmarlo (`dataCenterStore`) y la simulación de paridad de Clientes—. Ninguna ruta lo hidrata ya. Para retirarlo hay que cambiar esa verificación (usar `GET /api/data/summary`) y la simulación; propuesta para C-001Z.

PR-001C (sin commit): Calidad de producto sobre el servidor.

- **Servidor**: `productQualityRules.js` (reglas puras y constantes con nombre: gate Aprobado = filas ≥ 90 % y valor ≥ 95 %, Condicionado = ≥ 75 % y ≥ 85 %, Bloqueado = por debajo; causas, tarjetas, notas, grupos de excepciones y columnas del Excel), `productQualityService.js` (UNA consulta que corre `buildProductIdentityCtes` —la misma cascada de Sales Analytics, Marcas y Productos, sin copia— sobre los grupos distintos de Name, código, marca y modelo normalizados, con filas, |venta| por línea, venta neta, utilidad, piezas y documentos distintos; el resultado se guarda en memoria por (última importación de ventas, última de productos, `data_cache_version` —la versión manual del ETag de `/api/data/*`: una corrección con psql que la suba invalida el diagnóstico sin reiniciar; si no se puede leer, no hay caché— y alcance de costos)) y `routes/productQuality.js`. Montaje: `/api/data-quality/products` con `requireDataImportAccess` (alcance total y escritura: los roles del Centro de datos, admin y gerente), con límite de tasa. No usa las tablas de la 047 (son por tupla cruda y día: aquí hace falta el valor absoluto de CADA línea y los documentos distintos).
- **Cambios de regla pedidos por Juan**: se quita el umbral inerte `classifiedExceptionRate` (siempre 1); el gate muestra sus umbrales en pantalla (salen de `rules.gate` del servidor); "Por Name" incluye "Histórico por Name" y "Advertencias" y las tarjetas lo dicen ("No excluyente"); la tabla de excepciones pagina (50, máximo 500) con total y filtro por causa (sin el tope oculto de 100); el Excel lleva TODAS las excepciones del filtro y "Gross Profit" solo con acceso a costos (sin él ni siquiera se envía la columna: nunca 0 en su lugar); se quita el aviso "Name no materializado / reimportar después de IQ-002".
- **Pantalla** (`src/features/product-identity-quality/`): mismo diseño de tarjetas Atlas; `api/`, `format/`, `components/QualityView.tsx`, `export/` y la página. Ruta `data-quality/products` sin datasets y detrás del mismo guardia de administradores y gerentes.
- **Retirado** (nadie más lo leía): `core/business/quality` completo (acumulador, reporte, `getTopIssues`, `findIssuesByReason`, `isGatePassed`, `getProductIdentityQualityReport`), `ProductIdentityQualityQueries`, el resumen de conciliación por fila (`getProductReconciliationSummary`, `getReconciliationRate`, `model.productReconciliation` y su tipo y funciones) y las etiquetas inalcanzables de la pantalla vieja. Se queda `reconcileSalesProduct` y su índice (alimentan el modelo del navegador).
- **Simulación** (`npm run build:simulation:quality` → `simulateProductQuality.mjs`, solo lectura): el oráculo es la aritmética del navegador de hoy, congelada en `qualityParitySimulation.ts` (con `reconcileSalesProduct`); compara gate, totales (filas y valor por tipo), cobertura, productos del maestro, filas y valor por causa y cada excepción (filas, valor, venta neta, piezas y documentos). Todos los tipos deben dar cero diferencias. Imprime además "Reporte del servidor sin caché: N ms" para medirlo en producción.
- **Para C-001Z**: ninguna ruta del registro baja ya `sales`. Lo que sigue llamando a `GET /api/data/sales`: (1) el cargador `sales` del store (`datasetLoaders`), que ya nadie pide; (2) `dataCenterStore`, que recarga el dataset consolidado después de guardar una importación de ventas; (3) las simulaciones de paridad (Compras, Clientes, Productos y Calidad) por su `fetch` simulado; (4) el endpoint `routes/sales.js` y `salesReadService.loadSalesDataset` (las simulaciones también lo usan). Los 4 `POST /api/data/sales/analytics/*` siguen sin ningún llamador.

## Pendientes de seguridad

- S8 — Separar usuarios de PostgreSQL: la app usa pm_intelligence, dueño de casi todos los objetos (excepto app_users, app_roles y app_user_brand_assignments, que son de postgres). Crear un usuario de aplicación con solo SELECT/INSERT/UPDATE/DELETE/EXECUTE y dejar la propiedad y las migraciones a otro usuario.
- Indicadores derivados del monto en órdenes de compra: `value_classification`, `value_score` y `amount_classification` siguen visibles para todos los roles. Revisar si revelan el costo.

## Pendientes técnicos

- Compras × Inventario del frontend (`purchasingInventoryAnalytics.ts`) une `inventory.productCode` con `po.itemCode`. El export crudo de inventario no trae columna de código, así que solo empatan los artículos que existen en el Product Master (su Name se usa como código). Arreglo propuesto: copiar "Item" a `productCode` al armar la fila del inventario, después de descartar las filas de agrupación, con su prueba.

- SQL-002: `p_concurrently` en `refresh_sales_fallback_owner_candidates()` no hace refresh concurrente real. Medido en `pm_intelligence_test`: el refresh tarda ~5 s con 546,520 ventas, así que el refresh concurrente no es necesario por ahora. Reevaluar si el tiempo crece; si se cambia, hacerlo en una migración nueva, no editando la 035.

## Pendientes de calidad de datos

- STREAMAX aparece con dos nombres de marca en ventas: `MERIVA TECHNOLOGY - STREAMAX` (hasta 2025) y `STREAMAX - MERIVA` (desde 2026). Ambos resuelven al mismo `brand_id`, pero generan claves de marca (`scope_brand_key`) distintas; por eso 8 `base_id` aparecen dos veces en `sales_fallback_owner_candidates`.

## Criterio para v1.0.0

- Data Center con dominios prioritarios operativos.
- Business Model estable.
- Business Repository y Business Cube completos.
- Business Snapshot implementado.
- Brand, Customer y Product Intelligence sobre el modelo central.
- Executive Workspace conectado al Business Core.
- Copilot consumiendo contratos de negocio y no estructuras de UI.

## Restricciones vigentes

- Las entidades almacenan hechos, objetivos e identificadores; no KPIs derivados.
- Los Workspaces no duplican fórmulas del Business Core.
- La UI representa Snapshots y resultados derivados; no interpreta el negocio.
- Health Score no inventa benchmarks ausentes.
- Cada cambio se entrega como commit completo, compilable y documentado.
