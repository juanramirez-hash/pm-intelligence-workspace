# SEC-003D — Ocultar utilidad y margen a usuarios sin acceso a costos

Estado: implementado, pendiente de validación funcional y despliegue. Sin migraciones.

## Regla

La misma de SEC-003A (`resolveCostScope`): `admin`, `manager` y `pm` tienen `cost_access` (migración 037); `assistant` y `engineering` no. Con alcance de costos `all` se ve todo; con `assigned`, solo las marcas del usuario; con `none`, nada. La utilidad y el margen revelan el costo (venta menos utilidad), así que se ocultan igual que el costo.

Sin acceso a costos el servidor devuelve `null` (nunca 0) y `costHidden: true`. Con acceso, la respuesta es idéntica a la anterior (más `costHidden: false`).

Un solo enmascarador: `server/services/costMasking.js` (`maskCostFields` pone `null` en toda clave con `gross`, `margin` o `profit`, a cualquier profundidad; `maskActionForCost` para Acciones).

## Auditoría de endpoints

| Endpoint | Campos con utilidad o margen | Antes | Ahora |
|---|---|---|---|
| `GET /api/data/sales` | `gross_profit` por fila | No ocultaba | Oculta por fila y marca (`CASE WHEN`); ETag con alcance de costos; `DATASET_RESPONSE_FORMAT_VERSION` 2 a 3 |
| `GET /api/data/targets` | metas de utilidad y margen | No ocultaba | Oculta por marca |
| `GET /api/my-day` | `grossProfit`, `grossMargin` (actual y anterior), metas de utilidad y margen, cartera | No ocultaba | Oculta + `costHidden` |
| `GET /api/my-day/lost-customers` | `baseGrossProfit` | No ocultaba | Oculta + `costHidden` |
| `GET /api/brands` (directorio) | utilidad, margen y `target` anidado | Ocultaba lo plano, no el `target` anidado | Máscara profunda |
| `GET /api/brands/:brand` (encabezado) | `brand.target` anidado | No ocultaba lo anidado | Máscara profunda |
| `GET /api/brands/:brand/sales`, `/sales/export` (Exportar detalle), `/customers`, `/products` | utilidad y margen | Ya ocultaban (MB-001C) | Sin cambio |
| `GET /api/brands/:brand/intelligence` (señal y semáforo de margen) y clientes que impulsan (MB-004) | margen | Ya ocultaba | Sin cambio |
| `GET /api/brands/:brand/forecast`, `GET /api/forecast` | utilidad y margen del cierre | Ya ocultaban | Sin cambio |
| `GET /api/brand-portfolio/series` | utilidad y margen | Ya ocultaba | Sin cambio |
| `GET /api/metrics/brands`, `/brands/:brand/comparison`, `/brands/:brand/lost-customers` | utilidad, margen, metas, brecha | No ocultaban | Ocultan marca por marca + `costHidden` |
| `GET /api/data/project-billings/reconciliation` | utilidad y margen de proyectos | No ocultaba | Oculta salvo costo en todas las marcas + `costHidden` |
| `POST /api/data/sales/analytics/*` (summary, group-by, filter-options, detail-rows) | `grossProfit`, `grossMargin` | No ocultaban | Ocultan salvo costo en todas las marcas del alcance + `costHidden`. Ninguna pantalla los usa (candidatos a C-001Z) |
| `/api/actions` (lista, detalle, eventos) | valores de acciones con métrica de utilidad o margen y evidencia de la regla `inteligencia.margen-bajo-objetivo` | No ocultaban | Cifras y evidencia en `null`, `costHidden: true`; el título se conserva |
| `GET /api/data/pricing`, `/inventory`, `/products`, `/purchases` | costos | Ya ocultaban (SEC-003A) | Sin cambio |
| `GET /api/search` | no devuelve utilidad ni margen | — | Sin cambio |

Excel: "Exportar detalle" ya omitía la columna de utilidad sin costos; los Excel de clientes que impulsan no llevan utilidad.

## Cliente (continuación de SEC-003C)

- `apiDataRepository.loadSalesDataset` convierte `null` en 0 solo para que las sumas sigan funcionando y marca `costHidden`; el estado `salesCostHidden` llega a `BusinessRepository`.
- Los motores de Clientes y Productos no calculan margen con `costHidden`; sus modelos de pantalla muestran "Sin acceso a costos" o "—", nunca $0 ni 0 %.
- Mi día muestra "—" y una nota; el Data Center oculta GP y margen de los resúmenes de ventas y metas.

## Pruebas

`tests/services/costMasking.test.ts`, `tests/services/sec003dDatasets.test.ts`, `tests/routes/sec003dEndpoints.test.ts`, `tests/routes/salesAnalytics.test.ts`, `tests/architecture/sec003dCostMasking.test.ts` (ninguna ruta que nombre utilidad o margen sale sin la regla de costos), `src/core/decision/sec003dCostHidden.test.ts`, `src/features/data-center/repositories/apiDataRepository.test.ts` y la tabla de marcas de Mi día.

## Efecto por rol

Pierden utilidad y margen los usuarios con `cost_access = FALSE`: `assistant` y `engineering`. `admin`, `manager` y `pm` no cambian; un PM con alcance `assigned` sigue viendo la utilidad de sus marcas. El administrador puede cambiar `cost_access` por rol en Configuración, así que el número exacto de usuarios sale de producción (consulta de solo lectura):

```sql
SELECT r.role_key, r.cost_access, COUNT(u.*) FILTER (WHERE u.active) AS usuarios_activos
FROM app_roles r
LEFT JOIN app_users u ON u.role = r.role_key
GROUP BY r.role_key, r.cost_access
ORDER BY r.role_key;
```
