# PR-001B · Pantallas de Productos sobre el servidor

Estado: **implementado, sin commit**, pendiente de validación funcional en producción. Dic 2026.

## Qué cambió

| Pieza | Dónde |
|---|---|
| Directorio `/products` | `src/features/product-intelligence/pages/ProductDirectoryPage.tsx` y `components/ProductsDirectoryView.tsx` |
| Ficha `/products/:itemKey` | `pages/ProductIntelligencePage.tsx` y `components/ProductFichaView.tsx` |
| Cliente de la API | `api/productsApi.ts` (solo `/api/products`) y `api/productsTypes.ts` |
| Formato (cómo se lee, sin reglas) | `format/productsFormat.ts` |
| Excel | `export/exportProducts.ts` + `ListExportButton` |
| Señales y "Crear acción" | `components/ProductSignals.tsx` (reutiliza el control de Clientes) |
| Registro de datasets | `products` y `products/:itemKey`: `[]` |

La clave de la URL es la del servidor: el Name normalizado del maestro, o `SALES::MARCA::NOMBRE` / `AMBIGUOUS::…` para lo que no está en él (siempre codificada con `encodeURIComponent`). Los enlaces de Inventario, Compras y el buscador normalizan el Name con `normalizeItemKey` (la misma regla del servidor).

## Medir desde el navegador (consola, con la sesión abierta)

Pega esto en la consola de `/products` (F12). Mide lo que la pantalla pide: indicadores + Top 10, la tabla y la ficha del producto con más venta, para la vista que elijas (`'mine'` o `'all'`). Solo lee; no guarda nada.

```js
(async () => {
  const get = async (path) => {
    const t0 = performance.now()
    const response = await fetch(path, { headers: { Accept: 'application/json' }, credentials: 'include' })
    const body = await response.json()
    return { ms: Math.round(performance.now() - t0), status: response.status, kb: Math.round(JSON.stringify(body).length / 1024), body }
  }
  const row = (name, r) => ({ lectura: name, estado: r.status, ms: r.ms, 'KB (JSON)': r.kb })

  for (const view of ['mine', 'all']) {
    const v = view === 'all' ? '&view=all' : ''
    const summary = await get('/api/products?sections=summary,top' + v)
    const table = await get('/api/products?sections=table&limit=50' + v)
    const best = summary.body?.top10?.[0]?.itemKey
    const ficha = best ? await get('/api/products/' + encodeURIComponent(best) + (v ? '?view=all' : '')) : null
    console.log('Vista:', view, '· mejor producto:', best ?? '—')
    console.table([
      row('indicadores + Top 10', summary),
      row('tabla (50)', table),
      ...(ficha ? [row('ficha de ' + best, ficha)] : []),
    ])
    console.log('Metas: directorio de "Todas" ~1.5 s aceptado · ficha < 0.5 s · un PM < 0.2 s')
  }
})()
```

## Fuera de este PR

- `GET /api/data/customers` sigue: lo lee el importador de clientes del Centro de datos (confirma lo que guardó) y la simulación de paridad de Clientes. Se retira en C-001Z cambiando esa verificación por `GET /api/data/summary`.
- Calidad de producto (`/data-quality/products`) y sus datasets: PR-001C.
- Optimización del directorio de "Todas" (preagregar "por recuperar"): después de C-001Z.
