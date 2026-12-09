# Plan: Dashboard — Fixes de métricas, datos por cuenta y mejoras UI

**Creado:** 2026-06-03
**Estado:** Implementado
**Proyecto:** ContentOS
**Pedido:** Corregir 6 problemas del dashboard: seguidores negativos, views por cuenta incorrectos, alcance/engagement null, color del sync, UI de selección activa.

---

## Qué Logra Este Plan

Corrige los bugs de datos que hacen que métricas clave (seguidores, reach, views por cuenta) muestren valores incorrectos o negativos cuando hay múltiples cuentas conectadas. Además mejora la UI de los selectores del dashboard para que el estado activo sea visualmente claro.

---

## Estado Actual

### Bug 1 — Followers muestra -5 (o un número bajo como 4)

**Root cause identificado:** `allDailyInsightRows` se fetchea con `connectionId: selectedConnectionId` (línea 1062 de `read-repository.ts`). Cuando se selecciona "Todas", `selectedConnectionId = null` y trae filas de ambas cuentas. El campo `row.follows` (de la métrica `follows_and_unfollows`) está `null` en todas las filas → `insightSums.follows = 0`. El cálculo cae al delta de `follower_count`, cuya suma neta es negativa.

El guard `if (next.follows < 0) next.follows = null` existe en el código local pero posiblemente no desplegado, o `seriesGained > 0` devuelve un número bajo (4) que no refleja la realidad (150+).

**Root cause real (pendiente confirmar):** La métrica `follows_and_unfollows` del sync Instagram puede estar fallando silenciosamente. El campo `follows` en `platform_daily_insights` probablemente tiene todos nulls. Necesita investigación.

### Bug 2 — Views por Cuenta incorrecto al filtrar por conexión

**Root cause identificado:** `connectionViewTotals` se calcula desde `dailyInsightRows` (línea 1743), que ya está filtrado por `selectedConnectionId`. Cuando el usuario elige "cuenta-principal", `dailyInsightRows` solo tiene las filas de esa cuenta → `cuenta-secundaria` no tiene filas → aparece con 1 view (fallback).

`connectionViewTotals` debe mostrar SIEMPRE el breakdown de todas las cuentas para el período, independientemente de la cuenta seleccionada en el filtro.

### Bug 3 — Alcance y Engagement null para cuentas específicas

**Root cause:** Mismo que Bug 2. `allDailyInsightRows` filtrado por `selectedConnectionId` excluye las filas de la otra cuenta. Si `cuenta-secundaria` no tiene daily insights para el período actual (o tiene pocos), sus métricas aparecen como `—`.

Adicionalmente, `cuenta-secundaria` puede tener daily insights sincronizados en la DB pero fuera del rango de fechas que muestra el dashboard (ej: sincronizados en fecha equivocada o con `insight_date` en formato incorrecto).

### Bug 4 — Sync button texto en negro

`text-secondary` en línea 76 de `sync-button.tsx` = `oklch(0.18)` = casi negro. Debe ser `text-foreground`.

### Bug 5 — UI cards seleccionadas no se distinguen

`SegmentedSelector` usa `bg-background` (`oklch(0.098)`) como estado activo sobre un contenedor `bg-secondary` (`oklch(0.18)`). La diferencia de contraste es mínima.

---

## Cambios Propuestos

1. **Investigar `follows_and_unfollows`** en DB → decidir si el fix es en el sync o en el fallback de cálculo
2. **`connectionViewTotals`** — calcular desde `allDailyInsightRowsAllConnections` (fetch sin filtro de conexión)  
3. **Alcance/Engagement** — investigar qué datos tiene `cuenta-secundaria` en DB para el período actual
4. **Sync button** — cambiar `text-secondary` → `text-foreground`
5. **SegmentedSelector** — cambiar estado activo a `bg-surface-elevated` con `text-foreground`
6. **Followers guard** — verificar deploy, agregar log de diagnóstico temporal

---

## Tareas Paso a Paso

### Paso 1: Diagnóstico de `follows_and_unfollows` en DB

**Acciones:**
- En `read-repository.ts`, agregar un log temporal en el bloque de `insightSums` para detectar si `row.follows` tiene algún valor no-null: `console.log('[follows-debug]', dailyInsightRows.map(r => ({ date: r.insight_date, follows: r.follows, conn: r.connection_id })))`
- Deployar y revisar los logs de Vercel después del próximo sync
- Si `row.follows` es null en todos los registros → el sync no está guardando `follows_and_unfollows` correctamente → revisar la columna `follows` en `platform_daily_insights` en Supabase directamente
- Si `row.follows` tiene datos → el bug está en el cálculo del dashboard

---

### Paso 2: Fix `connectionViewTotals` — fetch sin filtro de conexión

**Archivo:** `src/lib/supabase/read-repository.ts`

**Acciones:**
- Junto al fetch de `allDailyInsightRows` (línea 1060), agregar un segundo fetch sin filtro de conexión para el desglose de vistas por cuenta:
```ts
let allConnectionsDailyRows = [] as typeof allDailyInsightRows;
if (range !== "all") {
  try {
    allConnectionsDailyRows = await fetchPlatformDailyInsightRows({
      platform,
      connectionId: null, // siempre todas las conexiones
    });
  } catch { /* silent */ }
}
```
- Usar `allConnectionsDailyRows` en lugar de `dailyInsightRows` para calcular `connectionViewTotals` en el return

---

### Paso 3: Fix followers — guard definitivo + diagnóstico

**Archivo:** `src/lib/supabase/read-repository.ts`

**Acciones:**
- Verificar que el guard esté en el código desplegado revisando el log de Vercel
- Agregar log temporal: `console.log('[follows-debug] next.follows before guard:', next.follows)`
- Si el guard no aplica porque `seriesGained > 0` (ej: devuelve 4), el problema está en que `follower_count` delta es una mala proxy para "seguidores ganados"
- Fix final: si `insightSums.follows === 0` (no hay datos de `follows_and_unfollows`), mostrar `null` directamente sin intentar calcular desde `follower_count`. El card mostrará `—` hasta que el sync funcione.
- Para la sparkline, mantener el delta de `follower_count` (muestra tendencia diaria)

---

### Paso 4: Investigar datos de `cuenta-secundaria` para el período

**Acciones:**
- En Supabase, verificar en `platform_daily_insights` que existan filas con `connection_id = [id de cuenta-secundaria]` y `insight_date` entre 2026-05-03 y 2026-06-01
- Si no hay filas: el sync no guardó datos. Ejecutar sync manual y verificar logs
- Si hay filas pero `reach = null` o `views = null`: el sync guarda filas vacías → investigar por qué las columnas específicas son null
- Revisar los logs del sync en Vercel después de un sync manual de `cuenta-secundaria`

---

### Paso 5: Fix sync button color

**Archivo:** `src/components/sync-button.tsx`, línea 76

**Acciones:**
- Cambiar `text-secondary` → `text-foreground` en el mensaje de éxito:
```tsx
<p className={status === "done" ? "text-[12px] text-foreground" : "text-[12px] text-destructive"}>
```
- Para errores, usar `text-red-400` en lugar de `text-muted`

---

### Paso 6: UI — SegmentedSelector estado activo

**Archivo:** `src/app/dashboard/dashboard-client.tsx`

**Acciones:**
- En `SegmentedSelector`, cambiar el estado activo de `bg-background` a `bg-surface-elevated`:
```tsx
isActive
  ? "bg-surface-elevated text-foreground shadow-sm"
  : "text-muted hover:text-foreground"
```
- El contenedor del selector usa `bg-secondary` → `bg-surface-elevated` (`oklch(0.16)`) sobre `bg-secondary` (`oklch(0.18)`) sigue siendo poco contraste. Usar `bg-[oklch(0.25)]` para mayor diferenciación visual
- Aplicar el mismo cambio en el selector de plataforma, cuenta y período

---

## Lista de Validación

- [ ] Ver logs de Vercel → `row.follows` tiene datos no-null después del sync
- [ ] "Seguidores del período" muestra `—` cuando no hay datos de `follows_and_unfollows`
- [ ] "Views por Cuenta" muestra valores correctos independientemente de qué cuenta esté seleccionada en el filtro
- [ ] Al seleccionar "cuenta-secundaria", Alcance y Engagement muestran sus datos reales (no `—`)
- [ ] Texto de confirmación del sync aparece en blanco
- [ ] Los selectores activos (30 Dias, Instagram, cuenta-principal) se distinguen visualmente del resto

---

## Criterios de Éxito

1. "Views por Cuenta" muestra 47k+ para ambas cuentas (no 48.2k vs 1) cuando se selecciona "Todas"
2. "Seguidores del período" muestra `—` en lugar de un número negativo o incorrecto cuando `follows_and_unfollows` no tiene datos
3. Todos los selectores activos del dashboard tienen un fondo diferenciador visible
4. El texto del sync aparece en blanco tras completarse
