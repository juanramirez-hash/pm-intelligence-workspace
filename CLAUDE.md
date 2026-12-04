# CLAUDE.md — PM Intelligence Workspace

Guía de contexto para Claude Code. Léela completa al iniciar cada sesión.

## 1. Qué es este proyecto

PM Intelligence Workspace es una plataforma interna de Tecnosinergia (mayorista B2B de sistemas de seguridad electrónica en México) para que los Product Managers analicen ventas, clientes, marcas, productos, inventario, forecast, precios y compras.

- Dueño del proyecto: Juan Ramírez, Gerente de PM's.
- Usuarios: equipo de PMs y dirección.
- Idioma de trabajo: **español** (respuestas, documentación y mensajes al usuario).
- Nombres de código, tipos y commits: en inglés, siguiendo lo que ya existe en el repo.

## 2. Fuente de verdad

Cuando haya diferencias, prevalece en este orden:

```text
Código actual
→ Pruebas automatizadas
→ Configuración de rutas y package.json
→ Documentación vigente en docs/
→ Historial de Git
→ Este CLAUDE.md / Archivos Maestros
→ Conversaciones previas
```

Si algo de este archivo contradice el código, **el código manda**. Avisa la diferencia y propone actualizar este archivo.

## 3. Ambientes y despliegue

| Ambiente | Dónde | Qué se hace |
|---|---|---|
| Local | Windows, CMD + VS Code | Desarrollo, build, lint, tests, commit y `push` a GitHub |
| GitHub | `juanramirez-hash/pm-intelligence-workspace` | Fuente central del código |
| Producción | Servidor Linux vía SSH | `git pull`, build y publicación del frontend, migraciones manuales y reinicio del backend (ver §12). La pantalla se publica desde `/opt/pm-intelligence-workspace/dist`; ver §12 |

Reglas de despliegue:

- Claude Code trabaja **solo en el ambiente local**.
- Nunca ejecutar comandos SSH, ni conectarse, ni modificar el servidor de producción.
- Nunca hacer `push` sin autorización explícita del usuario en ese momento.
- El usuario es quien hace el `pull` en producción.

## 4. Stack tecnológico

Stack de referencia (verificar versiones exactas en `package.json`):

- React 19, React Router 7, Vite 8, TypeScript 6
- Zustand 5
- HeroUI 3, Tailwind 4
- XLSX (SheetJS 0.20.3 desde `cdn.sheetjs.com`, fuera del registro de npm: `npm audit` no lo revisa; importación de archivos), idb (IndexedDB)
- Vitest (pruebas), oxlint (lint)

Backend (`server/`, paquete propio con su `package.json`):

- Node + Express 5, PostgreSQL vía `pg` (`server/db/pool.js`)
- Sesiones con `express-session` + `connect-pg-simple`; login con Google (`google-auth-library`)
- Configuración en `server/.env` (ignorado por Git; nunca leerlo ni commitearlo)
- `server/package.json` no tiene script de tests: las pruebas del backend viven en `tests/services/` y corren con el `npm run test` de la raíz

Comandos de validación obligatorios después de cada cambio:

```bash
npm run build
npm run lint
npm run test
```

> Verificar los nombres reales de los scripts en `package.json` al iniciar.

## 5. Arquitectura obligatoria

```text
Fuentes operativas (archivos Excel/CSV)
→ Data Center (importadores + IndexedDB)
→ Business Data Model (entidades)
→ BusinessRepository / Engines
→ Workspace Models
→ UI y exportaciones
```

Capa de servidor (en curso en la rama v0.57.0, "production platform foundation"):

- `server/routes/`: API REST por dominio (sales, salesAnalytics, inventory, targets, products, customers, pricing, purchases, purchaseRequests, projects, projectBillings, exchangeRates, actions, search, metrics, myDay, brands, brandPortfolio, businessCalendar, forecast, dataStatus, dataSummary, settingsUsers, settingsRoles, settingsBrands). `customerIntelligence` (`GET /api/customers` y `/api/customers/:id`, CU-001: directorio y ficha de Clientes; reglas en `services/customerRules.js`; "Mis clientes" = marcas del usuario, "Todos" solo con alcance total; sin utilidad en el directorio y utilidad por mes solo con costo en todas las marcas del mes), `purchasing` (`GET /api/purchasing/item-demand`, C-001B: demanda de venta por artículo para el pronóstico de Compras, agregada en el servidor; mismo alcance de marcas que `GET /api/data/sales`, solo cantidad e ingreso), `dataSummary` (`GET /api/data/summary`, C-001A) devuelve el resumen de los 11 datasets sin filas y pide el acceso de las importaciones (alcance total y escritura); `settingsBrands` (`GET /api/settings/brands`, C-001A) es la lista ligera de marcas de Configuración (administrador). `dataStatus` (`GET /api/status/data-cutoff`) solo pide sesión y devuelve fechas: el corte de ventas y la última carga de ventas, inventario y compras.
- `server/services/`: importación por chunks con tablas staging, agregados de negocio (`refresh_business_aggregates`), analítica de ventas en SQL, búsqueda global y conciliación de facturación de proyectos.
- `server/middleware/`: `requireAuth`, `requireAdmin`, `requireBrandScope`, `requireWriteAccess` (usuarios, roles y asignación de marcas por PM).
- Roles (NAV-002B): `admin`, `manager`, `pm`, `engineering` y `assistant`. Los roles heredados `analyst` y `viewer` y el alcance `legacy` se retiraron (migración 041). El alcance `pricing` ya no lo usa ningún rol desde la 029 y sigue aceptado en `app_roles.scope` (pendiente de decidir).
- Marcas efectivas (NAV-002): `server/services/effectiveBrands.js` es la única regla. Cada usuario tiene sus asignaciones; el rol `assistant` ("Auxiliar") hereda además las de sus PMs vinculados en `app_user_pm_links` (solo PMs activos con rol `pm`). `loadAuthenticatedUser` (y con él `requireBrandScope`, `resolveCostScope` y `/api/auth/me`) y Acciones (`actionService.lockUser`) usan esa misma regla.
- Días hábiles (CAL-001): `server/services/businessCalendar.js` es la única regla en el servidor. Días hábiles = lunes a viernes MENOS los días de `business_calendar` (migración 043: feriados oficiales `official` y días de la empresa `company`, que el administrador carga cada año en Configuración > Calendario). Mi día, la ficha de marca (año contra año y ventanas equivalentes) y la cartera la usan; un año sin calendario se cuenta de lunes a viernes y la respuesta trae `calendarMissingYears`. La plantilla de cuotas (`brand_targets.working_days`) solo se compara (`templateTotal`, `mismatch`): manda el calendario. Las ventas de un día no laborable se siguen sumando. Pronóstico e Inteligencia ya usan el calendario en el servidor (MB-002 y MB-003) y el Panorama ejecutivo, que no lo usaba, se retiró en EX-001.
- Inteligencia de marca (MB-003): `server/services/brandIntelligenceRules.js` (reglas puras, `inteligencia-v1`) y `brandIntelligenceService.js` (consultas y ensamble) sirven `GET /api/brands/:brand/intelligence`: salud con cuatro semáforos (sin número 0–100), cumplimiento del mes con el cierre de MB-002, resumen, tabla de riesgos y oportunidades con impacto en $ y plan de hasta 5 acciones. El fabricante de una marca y las cuentas genéricas de todas las marcas (`brand_manufacturer_customers`, migraciones 044 y 045; `brand_key` NULL = todas) no son clientes por recuperar. La pestaña `/brands/:brandId/inteligencia` (fuera de `DataHydrationGate`, `src/features/brand-insights/`) y Configuración > Cuentas excluidas son la entrega 3B. El código viejo de Inteligencia en el navegador (`features/brand-intelligence`, `core/decision/brands`, `core/business/{health,narrative,snapshots,attainment,cube}`) se borró en la 3C; un artículo sin marca muestra solo su clave (sin consulta de modelo). Clientes que impulsan la venta (MB-004, `impulsores-v1`, en los mismos archivos): el campo `drivers` de `GET /api/brands/:brand/intelligence` y el filtro `impulsan` de `GET /api/brands/:brand/customers` listan los clientes que compran más que en el periodo comparable, con perfil (Nuevo, Recuperado, Recurrente, Ocasional), tipo de venta (Proyecto cruza con "Facturas por proyecto"), acción y vista por producto; en un mes abierto esperan al día hábil 10 (`declineEvaluation`). Detalle en `docs/MB-004_CLIENTES_QUE_IMPULSAN_LA_VENTA.md`.
- Cierre del mes (MB-002): `server/services/forecastRules.js` (reglas puras y constantes) y `forecastService.js` (consultas y ensamble) son la única regla del cierre, usada por Mi día, el encabezado de la ficha, `GET /api/brands/:brand/forecast` y `GET /api/forecast`. Cierre = venta real del mes (transaccional + proyectos facturados; la facturación de proyectos ya está dentro de `sales_facts`) + ritmo transaccional (sin proyectos) × días hábiles restantes (`businessCalendar.js`) + proyectos 05–06 con facturación estimada en el mes (pipeline maduro) ponderados por etapa fija (06 = 80 %, 05 = 60 %, constantes en `forecastRules.js`; `closing_probability` solo informativa). Mes cerrado o sin días restantes: cierre = venta real. Escenarios: spread de confianza y volatilidad solo sobre lo no realizado.
- Proyectos (PRJ-001A): el cierre y el módulo de análisis cuentan SOLO los proyectos de la ÚLTIMA carga del archivo de proyectos (`server/services/projectsLatestImport.js`, una sola condición `import_id`): un proyecto que ya no viene en el archivo conserva su última fila pero salió del reporte y no pesa en el cierre. `GET /api/projects` y `/api/projects/export` (`server/routes/projectAnalysis.js`, reglas en `projectRules.js` con constantes con nombre: muy poco facturado < 10 %, fecha recorrida ≥ 60 días, alerta de concentración ≥ 30 % del ponderado; lecturas en `projectsService.js`) sirven el módulo con el alcance de marcas de Mi día: un proyecto entra por su marca principal o por alguna marca facturada, pero solo la marca principal cuenta en el monto por cerrar y el ponderado. % facturado = `invoiced_amount` ÷ (`invoiced_amount` + `amount_to_close`), ambos del reporte (USD). `project_snapshots` (migración 046) guarda, desde el despliegue, una fila por proyecto cuando cambia algo de lo que se sigue (`projectSnapshots.js`, en la misma transacción que la carga). `GET /api/data/projects` y `/api/data/project-billings` son solo del Centro de datos (alcance total y escritura, como `/api/data/summary`). `GET /api/products`, `/api/products/export` y `/api/products/:itemKey` (PR-001A y su HOTFIX1: el producto es la conciliación de las ventas con el maestro, la cascada Name → código → marca + modelo de `salesAnalyticsService.buildProductIdentityCtes`, con la marca del maestro; el total del periodo del directorio es TODA la venta de la vista (la misma función que la cartera de Marcas, `loadWindowRevenue`), repartido en productos de la tabla, artículos fuera del directorio y "Ajustes y notas de crédito fuera del directorio" y "Ventas sin artículo" (esta solo si no es $0); la existencia COMERCIAL, sin el almacén `002 CDMX : PROYECTOS`, es una sola regla de disponibilidad en `myDayAvailabilityService` para Mi día, marcas, Inteligencia, Pronóstico y Productos; `server/routes/productIntelligence.js`, reglas en `productRules.js`, lecturas en `productsService.js`; las pantallas son PR-001B (abajo); desde la 047 el directorio y la ficha leen la identidad y los agregados PERSISTIDOS cuando están al día con la última importación de ventas y de productos, y si no la cascada en vivo; refresco en `productIdentityRefresh.js` dentro de cada importación, primer llenado con `node server/scripts/refreshProductIdentity.js`, interruptor `sales_product_identity_state.enabled`; un cambio a `sales_facts` o `products` que no pase por una importación pide ese refresco manual) sirven Productos con el alcance de marcas de Mi día: estado Nuevo (estatus E del maestro) / Activo (venta en los últimos 2 meses) / Dormido, universo = venta en 12 meses más todo artículo con existencia, disponible y cobertura comerciales SIN el almacén de proyectos, concentración en un cliente desde 50 % con la venta real; reutilizan la disponibilidad de Mi día, las ventanas de Clientes y las exclusiones 044/045. `GET /api/projects/year-over-year` (PRJ-001C, reglas en `projectYearRules.js`, lectura en `projectsService.js`) es el año contra año de la FACTURACIÓN de proyectos con las ventanas y el calendario de Marcas: solo lo realizado, con cobertura desde la primera factura de `project_billings` (una ventana sin cobertura sale "—", nunca 0), utilidad y margen solo con costos de todas las marcas de la selección y variación del mes abierto desde el día hábil 10.
- `server/migrations/`: SQL numerado `NNN_descripcion.sql` (último en Git: `047`). Las migraciones nuevas van con el siguiente número; nunca editar una ya aplicada.

Navegación del frontend (NAV-001):

- "Mi día" es la página de inicio (`/`) y donde todos aterrizan después del login. Los usuarios con alcance `all` abren Mi día, Marcas (`/brands`) y Pronóstico (`/forecast`) en la vista "Todas" y los demás en "Mis marcas"; hay UNA sola elección compartida por las tres pantallas, guardada en `sessionStorage` (`src/shared/portfolioView/`, hook `usePortfolioView`): un "all" guardado nunca amplía el alcance de quien no lo tiene y ninguna pantalla toma la vista de la URL. La caída (motivo "en caída" de la atención en Marcas y en Mi día, y la señal "Caída de venta" de Inteligencia) cuenta en un mes abierto desde el día hábil 10 (`MIN_BUSINESS_DAYS_FOR_DECLINE` y `declineEvaluation` en `brandRules.js`, una sola regla); perdida e inactiva cuentan desde el día 1, los meses cerrados no cambian y el semáforo de venta de Inteligencia (meses cerrados) y el Pronóstico no la usan. El Panorama ejecutivo se retiró en EX-001: `/executive`, `/executive/attention/:domain` y `/attention/:domain` redirigen a `/` para todos (sin conservar parámetros) y salió del menú; su código (y los motores `executiveBrief` y `opportunityRadar`, que solo él usaba) se borró en EX-001B. `/my-day` redirige a `/` conservando los parámetros (`src/app/legacyRedirects.tsx`).
- Datasets por ruta (C-001A): `src/features/data-center/datasets/routeDatasets.ts` es el ÚNICO registro de qué datasets de `/api/data/*` descarga cada ruta; `src/app/router.tsx` envuelve cada ruta con datos en su propio `DataHydrationGate` con solo su lista (una ruta sin datasets no lleva compuerta). El store carga bajo demanda (`ensureDatasets`, `store/datasetLoaders.ts`) y reutiliza lo ya cargado; cada pantalla arma su repositorio solo con los datasets de su ruta (`useWorkspaceContext(ruta)`). Mi día, Marcas (directorio y fichas), Pronóstico, Acciones, Configuración y Centro de datos no descargan datasets; Inventario y el Laboratorio de precios no descargan ventas. Compras no descarga ventas (C-001B): pide la demanda por artículo (`purchasing-demand`, id del registro que no es un dataset del Centro de datos) y los objetivos. Cualquier pantalla nueva con datos se agrega al registro (la prueba `routeDatasetsParity` la compara contra todo cargado, y compara también las llamadas al repositorio que la pantalla hace: un dataset puede alimentar un cálculo que la pantalla no muestra; así Compras necesita `targets` por los días laborables de su motor de pronóstico).
- El menú sale de `src/layouts/navigation/navigationConfig.ts` (secciones Inicio, Mi trabajo, Análisis temporal, Gerencia y Administración). Mostrar u ocultar una entrada no cambia permisos: los permisos siguen en `src/features/auth/workspaceAccess.ts`.
- Los títulos de pantalla de la barra superior y de la pestaña también salen de `navigationConfig.ts`. Menú, títulos, encabezados (h1 y eyebrow), breadcrumbs y botones "Volver" van en español (prueba `tests/architecture/navigationSpanish.test.ts`).

Reglas de arquitectura:

- Las entidades contienen hechos, identificadores, relaciones y objetivos; **no KPIs derivados**.
- Los Workspaces consumen BusinessRepository/Core, **no filas normalizadas**.
- La UI solo representa resultados; **no duplica fórmulas de negocio**.
- Thresholds, benchmarks, lead times, coberturas y estados deben ser explícitos y configurables, nunca "números mágicos" escondidos.
- Los datos faltantes se muestran como faltantes; **no se infieren en silencio**.
- Toda clasificación debe ser explicable y trazable a los datos fuente.

## 6. Dominios del producto

Estado verificado contra el código el 29 oct 2026: `package.json` en **0.56.0**, rama `feature/production-platform-foundation-v0.57.0`. `docs/ROADMAP.md` (v0.55.0) y `docs/CHANGELOG.md` (0.54.1) van atrasados respecto al código.

| Dominio | Ruta | Estado |
|---|---|---|
| Executive Workspace | `/executive` | Retirado (EX-001): redirige a `/` (Mi día); su código se borró en EX-001B. Lo rescatado vive en Mi día y en `/brands` (tendencia de la cartera, orden por variación y filtro "Requieren atención") |
| Sales Workspace | `/sales` | Retirado (MB-001 / MB-001B): `/sales` redirige a `/brands`; su código se borró en MB-001B |
| Brand Workspace | `/brands`, `/brands/:brandId/(ventas|clientes|productos|inteligencia|pronostico)` | MB-001: directorio y pestañas Ventas, Clientes y Productos servidos por `/api/brands/*` fuera de `DataHydrationGate`; MB-003: Inteligencia (`/inteligencia`) se calcula en el servidor (`/api/brands/:brand/intelligence`), así que la ficha completa queda fuera del gate; MB-002: la pestaña Pronóstico (`/pronostico`) lee `/api/brands/:brand/forecast` fuera del gate; EX-001: el directorio suma la tendencia mensual de la cartera (`GET /api/brand-portfolio/series`, 24 meses con cuota; Mis marcas / Todas), cuatro órdenes por variación (crecimiento o caída, en $ y en %) y el filtro "Requieren atención" con su motivo; MB-004: Inteligencia suma el bloque "Clientes que impulsan la venta" y Clientes el filtro "Impulsan" con descarga a Excel (`docs/MB-004_CLIENTES_QUE_IMPULSAN_LA_VENTA.md`) |
| Customer Intelligence | `/customers`, `/customers/:id` | CU-001: directorio y ficha servidos por `GET /api/customers` (reglas en `customerRules.js`), sin datasets; el motor de decisión del navegador se retiró en CU-001B |
| Projects | `/projects` | PRJ-001B: Análisis > Proyectos (`src/features/projects/`, workspace `projects` con el acceso de Pronóstico), servido por `GET /api/projects` fuera de `DataHydrationGate`; filtros, mes y orden en la URL; la fila abre ficha en PRJ-002 |
| Product Workspace | `/products`, `/products/:itemKey` | PR-001B: directorio y ficha servidos por `GET /api/products` y `/api/products/:itemKey` (`src/features/product-intelligence/`), sin datasets; la clave del producto es la del servidor (Name normalizado del maestro, o `SALES::MARCA::NOMBRE` / `AMBIGUOUS::…`, siempre codificada en la URL); la ficha se enlaza desde Mi día, marcas, Clientes, Inventario, Compras y el buscador. El motor de decisión del navegador (`core/decision`) se retiró. Calidad de producto (`/data-quality/products`) sigue con sus datasets hasta PR-001C |
| Pricing Laboratory | `/pricing` | PL-001 a PL-015 completados |
| Forecast | `/forecast` | MB-002: Pronóstico del cierre del mes (`src/features/forecast/`), una llamada a `/api/forecast` fuera de `DataHydrationGate`. El Forecast Workspace viejo (FW-001 a FW-010) se borró en MB-002B; `ForecastDataQueries` solo conserva la inteligencia de inventario que lee Compras |
| Inventory Workspace | `/inventory` | Cerrado (IW-001 a IW-006.1) |
| Purchasing Workspace | `/purchasing` | PVW-001 (foundation) completado; evolución consultiva sin definir |
| Actions Workspace | `/actions` | Operativo (acciones por PM de marca) |
| Data Center | `/data-center` (+ `data-quality/products`) | 11 importadores · IndexedDB v9. Calidad de producto (PR-001C, `src/features/product-identity-quality/`) la sirve `GET /api/data-quality/products` (y `/export`) con el acceso del Centro de datos (alcance total y escritura: admin y gerente), sin datasets; el gate (Aprobado: filas ≥ 90 % y valor ≥ 95 %; Condicionado: ≥ 75 % y ≥ 85 %) son constantes de `server/services/productQualityRules.js` que la pantalla muestra, y la conciliación es la cascada de `buildProductIdentityCtes` (sin copia). "Gross Profit" del Excel solo con costos |
| Settings | `/settings` | Usuarios y roles |

Importadores del Data Center (`src/features/data-center/engine/importPluginRegistry.ts`): `sales`, `targets`, `inventory`, `purchase-orders`, `purchase-requests`, `pricing`, `product-master`, `customer-master`, `project-billings`, `projects`, `exchange-rates`.

Base IndexedDB: `pm-intelligence-workspace`, versión 9 (`DATA_CENTER_DATABASE_VERSION` en `src/features/data-center/persistence/dataCenterDatabase.ts`).

### Reglas de negocio ya definidas

Ciclo de vida de clientes (vigente en `server/services/customerRules.js`, CU-001; antes en `core/analytics/customers`):

- **Inactivo:** 90 a 179 días sin compra.
- **Perdido:** 180 días o más sin compra.
- **Nuevo:** primera compra histórica dentro de la ventana.
- **Recuperado** (CU-001B-HOTFIX1): compra en el periodo seleccionado Y su compra anterior (en las marcas de la vista) fue 90 días o más antes, el mismo umbral de Inactivo; los días se cuentan de la compra anterior a la primera compra del periodo. Ya no depende de la ventana comparable del día hábil. Una sola regla (`customerStatus`) para el indicador, la tabla, el Top 10 y la ficha. Nuevo no cambia (precede a Recuperado).
- **Requieren atención (Clientes, CU-001B-HOTFIX2):** solo POR RECUPERAR (compraba y 2 meses completos sin comprar, con venta base de al menos `minimumListedAmount`, $1,000) y CAÍDA (−15 % o peor, con una caída de al menos $1,000, desde el día hábil 10 de un mes abierto). Inactivo y Perdido son el ESTADO (chip y columna) con su propio filtro "Inactivos y perdidos"; no cuentan como atención. Una sola función (`attentionOf`).
- **Universo del directorio de Clientes:** los clientes con venta (un mes con venta positiva) en los últimos 12 meses, el periodo incluido, en las marcas de la vista; los perdidos e inactivos de ese año sí se listan y cuentan, los de más de 12 meses no (su ficha abre por buscador o enlace).

Selector global de periodo: Mes, Últimos 3 meses, Últimos 6 meses, Año actual, con comparación automática contra la ventana equivalente anterior.

### Purchasing (PVW)

- Es **visibility-only**: analítico y de lectura.
- Nunca crear, aprobar, cancelar ni modificar órdenes de compra.
- Nunca modificar inventario, costos ni precios.
- No inventar lead times, fechas, proveedores ni cantidades.
- No definir columnas ni contratos sin revisar los archivos operativos reales.

## 7. Nomenclatura de versiones y sprints

- Versión semántica en `package.json` (ej. `0.54.1`, `0.57.0`).
- Sprints por dominio con prefijo y número: `EW-001`, `SW-006`, `IW-006.1`, `FW-010`, `PL-015`, `PVW-001`.
- Correcciones sobre un sprint: sufijo `-HOTFIX1`, `-HOTFIX2`.
- Ramas: `feature/<nombre-del-dominio>-v<versión>` (ej. `feature/production-platform-foundation-v0.57.0`).
- Commits estilo Conventional Commits: `feat(...)`, `fix(...)`, `docs(...)`, etc.
- Cada sprint tiene su documento en `docs/` y se registra en `docs/ROADMAP.md` y `docs/CHANGELOG.md`.

## 8. Protocolo de trabajo

1. Trabajar **un paso a la vez**.
2. Antes de modificar, explicar qué archivos se van a crear o cambiar y por qué.
3. **No avanzar al siguiente paso sin confirmación del usuario.**
4. Después de cada cambio: build, lint y test. Reportar el resultado.
5. No inventar modelos, campos, datos, thresholds ni reglas. Si falta información, preguntar.
6. No eliminar código existente sin justificarlo.
7. Mantener compatibilidad con BusinessRepository y la arquitectura vigente.
8. Separar claramente: implementación → validación funcional → documentación → cierre Git.

## 9. Reglas de Git

- **Nunca usar `git add .`** — agregar archivos de forma explícita.
- Los Archivos Maestros (`docs/PM_Intelligence_Archivo_Maestro_*`) se quedan **fuera de Git** a propósito.
- Nunca commitear archivos de datos de negocio (`.xls`, `.xlsx`, `.csv` de ventas, clientes, compras) ni archivos con credenciales o contraseñas.
- Nunca leer ni abrir archivos de credenciales, `.env` ni archivos `.txt` con contraseñas.
- No hacer `commit`, `push`, merge ni cambio de versión sin validación funcional previa del usuario.
- Revisar `git status` antes de cualquier operación de Git.
- No reescribir historial (`rebase`, `reset --hard`, `push --force`) sin autorización explícita.
- No agregar la línea `Co-Authored-By` (ni otras líneas de atribución) en los mensajes de commit.

## 10. Al iniciar una sesión nueva

Sin modificar archivos, primero revisa y resume:

1. `package.json`: versión y scripts.
2. Rama actual, HEAD, upstream y `git status`.
3. `docs/ROADMAP.md` y `docs/CHANGELOG.md`: último sprint cerrado y siguiente pendiente.
4. `src/app/router.tsx`: workspaces y rutas activas.
5. Registro de importadores del Data Center y versión de IndexedDB.

Luego responde:

- A) Estado real encontrado.
- B) Diferencias contra este CLAUDE.md.
- C) Siguiente paso recomendado (uno solo).

## 11. Mantenimiento de este archivo

Actualizar este CLAUDE.md cuando ocurra:

- Un commit funcional validado que cierre un sprint.
- Un cambio de versión.
- Una decisión arquitectónica relevante.
- Nuevos importadores, entidades o workspaces.

Mantenerlo corto: lo detallado va en `docs/`.

## 12. Migraciones y despliegue

Claude Code **nunca** ejecuta migraciones ni comandos en producción; solo prepara el SQL y los comandos para que el usuario los corra.

### Servidor de producción

| Elemento | Valor |
|---|---|
| Repo | `/home/nexus/apps/pm-intelligence-workspace` (usuario `nexus`) |
| Backend | Servicio systemd `pm-intelligence-api.service` (no pm2). `WorkingDirectory`: `server/`. Escucha en `127.0.0.1:3001`. `Restart=on-failure` |
| Frontend | Nginx, sitio `pm-intelligence`, dominio `pm.botintelligence.cloud`. Sirve `/opt/pm-intelligence-workspace/dist`; `/api/` y `/signin/google` van a `127.0.0.1:3001` |
| Compresión | nginx comprime JSON, CSS y JS (gzip en el sitio `pm-intelligence`, 30 oct 2026). Respaldo de la configuración anterior en `~/respaldos/nginx-pm-intelligence-*.conf` |
| Entrada (20 nov 2026) | El tráfico entra por un túnel de Cloudflare (`cloudflared`) a nginx en `127.0.0.1:8080`; no hay exposición directa a internet |
| Configuración nginx (20 nov 2026) | `/etc/nginx/sites-enabled/pm-intelligence` es un enlace a `/etc/nginx/sites-available/pm-intelligence` (única fuente). Antes era una copia aparte |
| `X-Forwarded-Proto` (20 nov 2026) | `proxy_set_header X-Forwarded-Proto https` es **obligatorio** en `/api/` y `/signin/google`: sin él la cookie de sesión `secure` no se guarda y nadie puede iniciar sesión |
| IP real (20 nov 2026) | nginx usa `set_real_ip_from 127.0.0.1` y `real_ip_header CF-Connecting-IP` para que `req.ip` sea la IP real (límite de intentos de login) |
| Tamaño de cuerpo (20 nov 2026) | `client_max_body_size 10m` en nginx; Express limita a 100 KB fuera de las rutas de importación |
| Cabeceras de seguridad (20 nov 2026) | En nginx; la CSP está en `Content-Security-Policy-Report-Only` hasta revisar la consola |
| `/opt/pm-intelligence-workspace` | Clon viejo de `main`: **solo se usa su `dist/`** |
| n8n | Corre en el mismo servidor: respaldos, restauraciones y refresh de vistas se hacen **fuera de horario** |

```bash
sudo systemctl restart pm-intelligence-api               # reiniciar
systemctl status pm-intelligence-api --no-pager          # verificar
journalctl -u pm-intelligence-api -n 50 --no-pager       # logs
```

### Despliegue

| Paso | Backend | Frontend |
|---|---|---|
| 1 | `git pull` | `git pull` |
| 2 | `npm ci` en `server/` si cambió `server/package.json` | `npm ci` si cambió `package.json` |
| 3 | Respaldo con `pg_dump` + migración (ver abajo) | `npm run build` en el repo de producción |
| 4 | `sudo systemctl restart pm-intelligence-api` | Respaldo: `sudo cp -a /opt/pm-intelligence-workspace/dist /opt/pm-intelligence-workspace/dist.backup-<commit>` |
| 5 | Revisar `systemctl status` y `journalctl` | Publicar: `sudo rsync -a --delete dist/ /opt/pm-intelligence-workspace/dist/` |
| 6 | Validación funcional en la interfaz | `Ctrl+F5` y validación funcional en la interfaz |

Rollback de frontend: `sudo rsync -a --delete /opt/pm-intelligence-workspace/dist.backup-<commit>/ /opt/pm-intelligence-workspace/dist/`

**Nada en `public/` debe contener respaldos, notas ni datos:** Vite copia `public/` tal cual a `dist/` y todo se publica en la web.

### Migraciones

- Se aplican **manualmente** en producción: el usuario entra por SSH y corre `bash server/scripts/apply-migration.sh server/migrations/NNN_descripcion.sql` (respaldo verificado con `pg_dump` + migración como `postgres`; no reinicia el backend).
- La aplicación usa el usuario de PostgreSQL `pm_intelligence`, pero **no es dueño de todos los objetos**: `app_users`, `app_roles` y `app_user_brand_assignments` son de `postgres`. Por eso las migraciones se aplican como `postgres` con el script. Las restricciones de escritura son de código.
- Lección (13 nov 2026): la 037 falló por "must be owner of table app_roles" y el `pg_dump` salió en 0 bytes; el backend se reinició con código nuevo y `/api/auth/me` respondió 500. Desde OPS-001 el script se detiene ante un respaldo de menos de 1 MB o un error de `psql`, y el backend no arranca si falta una migración.
- Toda migración que agregue una tabla o columna que el código lea se agrega a `REQUIRED_SCHEMA` en `server/db/schemaCheck.js`: al arrancar, el backend verifica esa lista y termina con código 1 (visible en `systemctl status` y `journalctl`) si falta algo.
- No hay tabla de control de migraciones; el número del archivo (`NNN_`) es la referencia.
- Cada migración nueva lleva su rollback en `server/migrations/rollback/` con el mismo número (`NNN_descripcion.rollback.sql`).
- Toda migración nueva debe probarse primero fuera de producción.
- Procedimiento obligatorio en producción:
  1. `git pull`
  2. `bash server/scripts/apply-migration.sh server/migrations/NNN_descripcion.sql`: respalda en `~/respaldos/pm_intelligence_db_pre_<NNN>_<fecha>.dump`, se detiene si el respaldo pesa menos de 1 MB, aplica con `sudo -u postgres psql -d pm_intelligence_db -v ON_ERROR_STOP=1 -1` y lista los requisitos de esquema que sigan faltando.
  3. Si el script falla, **no** reiniciar el backend.
  4. Verificar los objetos creados.
  5. Reiniciar el backend **después** de migrar (`sudo systemctl restart pm-intelligence-api`).
  6. Validación funcional en la interfaz.

> Algunas migraciones (017–023, 026 y 031 en adelante) traen su propio `BEGIN;` … `COMMIT;` alrededor de todo el archivo. Con `-1`, psql muestra dos `WARNING` (transacción ya iniciada / no hay transacción en curso). Son esperados: la migración sigue siendo atómica porque su propio bloque la cubre completa. Las que no lo traen dependen de `-1` para ser atómicas.

### Caché HTTP de `/api/data/*` (desde la migración 036)

- Los `GET /api/data/<dataset>` responden con `Cache-Control: private, no-cache` y un ETag débil calculado **antes** de consultar los datos, a partir de: imports completados del dataset en `data_imports`, alcance y marcas del usuario (ventas), alcance de costos del usuario (pricing, inventory, products y purchases; desde SEC-003A), versión de formato de respuesta (`DATASET_RESPONSE_FORMAT_VERSION` en `server/services/datasetCacheService.js`) y la versión manual de datos (`public.data_cache_version`). Si coincide con `If-None-Match`, el servidor responde 304 sin consultar las tablas.
- Si no puede leer ese estado, responde como antes, con `no-store`. Desde OPS-001 el backend no arranca sin la 036.
- **Toda migración que modifique datos** (INSERT, UPDATE o DELETE sobre tablas de datos) debe subir la versión de datos al final, antes de su `COMMIT`:

  ```sql
  UPDATE public.data_cache_version
  SET version = version + 1, updated_at = NOW(), note = 'NNN_descripcion'
  WHERE id = 1;
  ```

- Subirla a mano después de cualquier cambio de datos que no pase por un import (corrección con `psql`, restauración parcial):

  ```bash
  psql -U pm_intelligence -h 127.0.0.1 -d pm_intelligence_db -v ON_ERROR_STOP=1 -c "UPDATE public.data_cache_version SET version = version + 1, updated_at = NOW(), note = 'motivo' WHERE id = 1;"
  ```

- Si cambia el formato JSON de alguna respuesta de `/api/data/*`, subir `DATASET_RESPONSE_FORMAT_VERSION` en el mismo commit.
