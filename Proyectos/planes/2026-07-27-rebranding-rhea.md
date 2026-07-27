# Plan: Rebranding completo con preset shadcn `b3XpoFP53I` (Rhea) + cierre del tema light

**Creado:** 2026-07-27
**Estado:** Implementado
**Proyecto:** ContentOS
**Pedido:** Aplicar el preset shadcn `b3XpoFP53I` a todo el proyecto (tipografía, bloques, objetos), manteniendo la paleta blanco/negro, y dejar el tema light completo y funcional.

> **Decisiones de diseño confirmadas por el usuario el 2026-07-27** (ver sección Contexto). Preset decodificado con `pnpm dlx shadcn@latest preset decode b3XpoFP53I`.

---

## Contexto

El proyecto necesita una identidad visual coherente. Hoy el diseño nació de un scaffold de v0 (`example/`, untracked — mismos valores `oklch(0.098/0.13/0.18/0.985)` y `--radius: 0px`) y desde entonces creció por acumulación: 87 tokens en `:root`, 190 líneas de clases `.ds-*` sin capa CSS, 210 tamaños de fuente arbitrarios con 11 valores distintos, y tres fuentes de verdad distintas para los colores de plataforma.

El preset `b3XpoFP53I` decodifica a:

```
style        rhea          baseColor  neutral      theme   neutral
chartColor   neutral       iconLibrary lucide      radius  default
font         inter         fontHeading geist       menuAccent bold
```

Rhea es el style compacto de shadcn (una Luma más densa): mismos radios redondeados, controles y gaps más chicos, pensado para interfaces de producto con mucha información — encaja con un dashboard de métricas. `baseColor: neutral` confirma que la paleta sigue siendo blanco/negro; lo que cambia es **forma, densidad y tipografía**.

**Corrección al pedido:** el tema light **ya está implementado** (plan `Proyectos/planes/2026-06-24-light-mode.md`, sin commitear). Existe `[data-theme="light"]` en `globals.css:452-533`, el script anti-FOUC en `layout.tsx:26-30`, el hook `src/lib/theme.ts` y el toggle en `app-shell.tsx:208-215`. El trabajo real no es crearlo sino **terminarlo**: deja ~39 tokens sin override y ~99 colores hardcodeados en 20 archivos lo rompen visualmente.

**Resultado esperado:** un sistema de diseño único — tokens de color, radius, tipografía y densidad — que se aplique a las 12 rutas y 37 componentes, y que funcione correctamente en dark y en light.

**Decisiones tomadas por el usuario:**
1. **Radius:** adoptar el del preset (redondeado, `0.625rem`). Se abandona el lenguaje plano actual.
2. **Estrategia:** correr el `apply` real en un branch dedicado y reconciliar los tokens custom a mano.
3. **Tipografía:** normalizar los 210 `text-[Npx]` en una escala de tokens semánticos.
4. **Fuentes:** Inter (body) + Geist (headings) + **Geist Mono se conserva** para labels y números.

---

## Estado Actual

### `src/app/globals.css` — 534 líneas, único CSS del proyecto

| Líneas | Bloque |
|---|---|
| 1 | `@import "tailwindcss";` (único import) |
| 3–122 | `:root` — 87 tokens, valores **dark**, `color-scheme: dark` |
| 124–177 | `@theme inline` — bridge de ~55 tokens a utilities de Tailwind |
| 179–202 | 5 `@keyframes` |
| 204–229 | Resets **sin capa** (`body { font-size: 14px }`) |
| 231–249 | `@layer base` — solo focus-visible |
| 251–258 | `::selection` + scrollbar, **sin capa** |
| 260–450 | Clases `.ds-*` + legacy aliases, **sin capa** |
| 452–533 | `[data-theme="light"]` — override de 48 de 87 tokens |

### Otros hechos relevantes

- `components.json`: `style: "new-york"`, `baseColor: "neutral"`, `cssVariables: true`, `iconLibrary: "lucide"`, sin `registries`. Alias `@/hooks` apunta a un directorio que no existe.
- `src/app/layout.tsx:6-7`: `Geist` + `Geist_Mono` de `next/font/google` → `--font-sans` / `--font-mono`. La dependencia `geist@1.7.0` está instalada pero nunca se importa.
- Tailwind **4.3.0**, sin `tailwind.config.*`. `next-themes` **no** está instalado; el theming es propio, vía atributo `[data-theme]`. **Cero clases `dark:`** en todo `src/`.
- Solo 4 primitivos shadcn: `src/components/ui/{badge,button,card,table}.tsx`, todos hand-edited.
- `src/lib/utils.ts:3-5`: `cn()` usa **solo `clsx`**, pese a que `tailwind-merge@^3.5.0` es dependencia.
- **~91 % del color ya está tokenizado** (763 usos de tokens vs ~99 hardcodeados en 20 archivos).
- `scripts/capture-landing-screenshots.mjs` ya existe (Playwright, viewport 1440×900) — base para la verificación visual.

### Bugs verificados que este plan corrige de paso

| # | Dónde | Problema |
|---|---|---|
| 1 | `globals.css:373` | `.ds-label` usa `var(--font-geist-mono)`, variable inexistente (la real es `--font-mono`). Los 8 usos caen al sans heredado. |
| 2 | `ui/badge.tsx:9,11` | `bg-danger-bg` / `bg-success-bg` no resuelven: `--success-bg`/`--danger-bg` existen en `:root` pero no están en `@theme inline`. Esos badges hoy no tienen fondo. |
| 3 | `ui/button.tsx:7` | `ring-offset-background` sin token definido. |
| 4 | `trend-chart.tsx:71` | `bg-popover` / `text-popover-foreground` sin token `--popover`. |
| 5 | **44 sitios** | `text-secondary` usado como color de texto, pero `--secondary` es una **superficie** (`oklch(0.18)` dark → `oklch(0.91)` light) → en light queda casi blanco sobre casi blanco. |
| 6 | `globals.css:333-349` | `.ds-pill` hardcodea verde (`rgba(34,197,94,.10)` / `#22c55e`), ignora tokens y no se overridea en light. |
| 7 | `theme.ts` vs `theme-toggle.tsx` | Dos implementaciones con la misma clave `content-os.theme` y **defaults opuestos** (dark vs light). `theme-toggle.tsx` es código muerto. |
| 8 | `globals.css:260-450` | `.ds-*` sin `@layer` → en Tailwind v4 **le ganan a todas las utilities**. Ninguna clase puede sobreescribirlas. |
| 9 | `globals.css:452-533` | Light no overridea ~39 tokens: `--focus`, `--ring`, `--focus-ring`, `--shadow-focus`, `--success/--warning/--danger/--destructive`, `--improvement`, `--chart-line-*`, y las 12 series `--color-views…--color-skip`. |
| 10 | `dashboard-metrics.ts` | 27 hexes hardcodeados que **duplican** los tokens `--color-views…` de `globals.css:89-100`, los cuales están muertos (nadie los referencia). |

---

## Cambios Propuestos

1. Commitear el trabajo de light mode pendiente y capturar screenshots baseline.
2. Correr el `apply` del preset en `rebrand/rhea` y reconciliar `globals.css` a mano.
3. Reestructurar `globals.css`: radius del preset, escala tipográfica, tokens faltantes, light completo, `.ds-*` movidas a `@layer components`.
4. Migrar fuentes a Inter + Geist + Geist Mono y normalizar los 210 `text-[Npx]`.
5. Reconciliar los 4 primitivos `ui/` en estilo Rhea y arreglar `cn()`.
6. Barrer los ~99 colores hardcodeados (charts, plataformas, badges).
7. Barrer los 44 `text-secondary`.
8. Limpiar código muerto y verificar.

---

## Tareas Paso a Paso

### Paso 0: Preparación y baseline

**Acciones:**
- **Commitear el WIP de light mode** en `contentOS-dashboard-v2`: `src/app/globals.css`, `src/app/layout.tsx`, `src/components/app-shell.tsx`, `src/lib/theme.ts` (nuevo). Sin esto, el diff del `apply` se mezcla con trabajo sin commitear y se vuelve imposible de leer. Borrar `dashboard-prototype.html` (ya marcado como `D`).
- Decidir qué hacer con `example/` y `Proyectos/`: agregarlos a `.gitignore` o commitearlos. `example/` es el scaffold de v0 del que derivó el diseño actual — sirve como referencia, no se toca.
- Adaptar `scripts/capture-landing-screenshots.mjs` a un script de baseline: agregar las rutas `/dashboard`, `/content`, `/content/[un-id-real]`, `/audience`, `/calendar`, `/account`, `/agents`, `/login`; parametrizar el tema (setear `localStorage['content-os.theme']` vía `context.addInitScript` antes del `goto`) y el directorio de salida. Guardar en `.artifacts/screens/before/{dark,light}/`.
- Correr el baseline contra `pnpm dev`.
- `git checkout -b rebrand/rhea`.

---

### Paso 1: Aplicar el preset y capturar su output canónico

**Acciones:**
- Correr desde la raíz del proyecto:
  ```bash
  pnpm dlx shadcn@latest apply --preset b3XpoFP53I
  ```
  Esto pisa `components.json`, las declaraciones de fuentes, las CSS vars de `globals.css` y reinstala los 4 componentes de `src/components/ui/` en estilo Rhea.
- **Inmediatamente después**, guardar el diff completo antes de tocar nada:
  ```bash
  git diff > .artifacts/rhea-apply.diff
  git show HEAD:src/app/globals.css > .artifacts/globals-before.css
  ```
  `rhea-apply.diff` es la referencia de qué emite Rhea; `globals-before.css` tiene los 87 tokens custom y las `.ds-*` que hay que recuperar.
- Revisar en el diff si el preset introdujo `@custom-variant dark (&:is(.dark *))` (el scaffold de `example/app/globals.css:4` lo tiene). **Si lo hizo, adaptarlo a nuestro sistema de atributo** en vez de migrar a clase:
  ```css
  @custom-variant dark ([data-theme="dark"] &);
  ```
  Así el CSS que genere el preset funciona sin tocar `layout.tsx` ni `theme.ts`.
- Revisar también si agregó `@import "tw-animate-css"` y si esa dependencia quedó instalada.

---

### Paso 2: Reconstruir `src/app/globals.css`

Este es el paso central. El archivo queda con este orden (el orden importa: lo que está fuera de `@layer` gana siempre):

```
1. @import "tailwindcss";  (+ lo que agregue Rhea)
2. @custom-variant dark ([data-theme="dark"] &);
3. :root            → tokens shadcn de Rhea + los 87 custom
4. [data-theme="light"] → override COMPLETO de todo lo del punto 3
5. @theme inline    → bridge de color + escala tipográfica + radius + fuentes
6. @layer base      → resets y focus
7. @layer components → todas las .ds-* y aliases legacy
8. @keyframes + utilities de animación
```

**2.1 — Radius (decisión del usuario: adoptar el preset)**

En `:root`:
```css
--radius: 0.625rem;
--r-micro: calc(var(--radius) - 6px);   /* 4px  */
--r-xs:    calc(var(--radius) - 5px);   /* 5px  */
--r-sm:    calc(var(--radius) - 4px);   /* 6px  */
--r-md:    calc(var(--radius) - 2px);   /* 8px  */
--r-lg:    var(--radius);               /* 10px */
--r-xl:    calc(var(--radius) + 4px);   /* 14px */
--r-pill:  9999px;
```
En `@theme inline`, reemplazar los cuatro `--radius-*: 0px` hardcodeados (`globals.css:173-176`) por `var(--r-sm/-md/-lg/-xl)`.

Luego actualizar cada `border-radius: 0px` de las `.ds-*`: `.ds-card`/`.ds-card-muted` → `var(--r-lg)`; `.ds-button-primary`/`.ds-button-secondary`/`.ds-input` → `var(--r-md)`; `.ds-pill`/`.pill` → `var(--r-pill)`; `.metric-icon` → `var(--r-sm)`; scrollbar (`globals.css:257`) → `var(--r-pill)`.

**2.2 — Escala tipográfica**

Los 11 valores actuales (`8, 8.5, 9, 10, 10.5, 11, 11.5, 12, 13, 14, 17px`) colapsan a 7 escalones. En `@theme`:
```css
--text-micro:   0.5625rem;  /* 9px  — absorbe 8, 8.5, 9   */
--text-label:   0.625rem;   /* 10px — absorbe 10, 10.5    */
--text-caption: 0.6875rem;  /* 11px — absorbe 11, 11.5    */
--text-body-sm: 0.75rem;    /* 12px */
--text-body:    0.8125rem;  /* 13px */
--text-lead:    0.875rem;   /* 14px */
--text-title:   1.0625rem;  /* 17px */
```
Cambiar `body { font-size: 14px }` (`globals.css:216`) por `font-size: var(--text-lead)`.

**2.3 — Fuentes**
```css
/* en @theme inline */
--font-sans: var(--font-sans);       /* Inter      */
--font-heading: var(--font-heading); /* Geist      */
--font-mono: var(--font-mono);       /* Geist Mono */
```
Y en `@layer base`, aplicar el heading font:
```css
h1, h2, h3, h4, h5, h6 { font-family: var(--font-heading); letter-spacing: -0.02em; }
```

**2.4 — Tokens faltantes (arregla los bugs 2, 3, 4)**

Agregar a `:root` + su override en light: `--popover`, `--popover-foreground`, `--ring-offset-background`.
Agregar al `@theme inline`: `--color-popover`, `--color-popover-foreground`, `--color-success-bg`, `--color-warning-bg`, `--color-danger-bg`, `--color-ring-offset-background`, `--color-accent-green`, `--color-focus`.

**2.5 — Desambiguar `--secondary` (bug 5)**

`--secondary` queda como **superficie** (es su semántica shadcn). Se agrega un token de texto explícito:
```css
--text-secondary: oklch(0.72 0 0);   /* dark  */
--text-secondary: oklch(0.42 0 0);   /* light */
```
mapeado en `@theme inline` como `--color-text-secondary` → utility `text-text-secondary`. El barrido de los 44 sitios va en el Paso 6.

**2.6 — Completar el tema light (bug 9)**

Agregar al bloque `[data-theme="light"]` los ~39 tokens que hoy filtran valores dark. Los que importan de verdad:
- `--focus`, `--ring`, `--focus-ring`, `--shadow-focus` — hoy azul `hsla(212,100%,48%)` fijo en ambos temas.
- `--success`, `--warning`, `--danger`, `--destructive`, `--improvement` — valores tuneados para fondo oscuro; en light necesitan bajar luminosidad (ej. `--success: oklch(0.55 0.16 142)`).
- `--chart-line-primary`, `--chart-line-secondary`.
- Las 12 series `--color-views … --color-skip`: versión light con ~15 % menos de lightness.
- Todos los `--r-*` NO se overridean (el radius es igual en ambos temas).

**Regla de verificación:** cada token declarado en `:root` (salvo los `--r-*`, `--chart-line-stroke-width` y `--chart-area-fill-opacity`) debe tener línea gemela en `[data-theme="light"]`. Comprobable con un diff de las listas de nombres de ambos bloques.

**2.7 — Mover `.ds-*` a `@layer components` (bug 8)**

Envolver `globals.css:260-450` en `@layer components { … }`. **Esto invierte la precedencia**: a partir de acá las utilities de Tailwind ganan sobre `.ds-card` etc. Es lo correcto, pero hay que revisar visualmente los 14 sitios de `.ds-card` y los 5 de `.panel-elevated` por si alguno dependía del comportamiento anterior.

**2.8 — Arreglos puntuales en el mismo archivo**

- `globals.css:373`: `var(--font-geist-mono)` → `var(--font-mono)` (bug 1).
- `.ds-pill` (`:333-349`): reemplazar el verde hardcodeado por `var(--success-bg)` / `var(--success)` / `color-mix(in srgb, var(--success) 24%, transparent)`, siguiendo el patrón ya correcto de `.ds-status-ready` (`:383-387`) (bug 6).
- Agregar `font-variant-numeric: tabular-nums` a `.ds-label` y crear `.ds-metric` para los números grandes.
- Antes de borrar `--cal-*`, `--platform-*` y `.platform-dot--*`: confirmar con grep. `.platform-dot--*` no tiene ningún uso en TSX; `--cal-*` hay que verificar contra `src/components/calendar/month-view.tsx`.

---

### Paso 3: Fuentes en `layout.tsx`

**Archivo:** `src/app/layout.tsx`

**Acciones:**
- Reemplazar los imports de fuente:
  ```tsx
  import { Inter, Geist, Geist_Mono } from "next/font/google";

  const inter     = Inter({ subsets: ["latin"], variable: "--font-sans" });
  const geist     = Geist({ subsets: ["latin"], variable: "--font-heading" });
  const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono" });
  ```
- Aplicar las tres variables en `<html className={...}>`.
- **No tocar** el script anti-FOUC de `:26-30` ni `suppressHydrationWarning` — siguen siendo correctos.
- Si el `apply` del Paso 1 reescribió este archivo, reconciliar contra el diff guardado.
- Evaluar si conviene usar la dependencia `geist@1.7.0` (ya instalada, hoy muerta) en vez de `next/font/google`; si se queda con `next/font`, desinstalarla en el Paso 8.

---

### Paso 4: Migrar los 210 tamaños de fuente arbitrarios

**Alcance:** 38 archivos. Los más cargados: `src/app/agents/page.tsx` (28), `src/app/account/page.tsx` (21), `src/app/content/page.tsx` (18), `src/app/audience/audience-client.tsx` (15), `src/components/audience-panel.tsx` (14), `src/components/ai-analysis-card.tsx` (12), `src/app/content/[id]/page.tsx` (10).

**Mapa de reemplazo:**

| Actual | Nuevo |
|---|---|
| `text-[8px]` `text-[8.5px]` `text-[9px]` | `text-micro` |
| `text-[10px]` `text-[10.5px]` | `text-label` |
| `text-[11px]` `text-[11.5px]` | `text-caption` |
| `text-[12px]` | `text-body-sm` |
| `text-[13px]` | `text-body` |
| `text-[14px]` | `text-lead` |
| `text-[17px]` | `text-title` |

**Acciones:**
- Aplicar el mapa archivo por archivo (es mecánico y verificable con grep).
- Donde el patrón `font-mono text-[Npx] uppercase tracking-[0.08em…0.36em] text-muted` se repite, reemplazarlo por la clase `.ds-label` ya existente.
- Consolidar también los `tracking-[…]` sueltos: hay valores entre `0.08em` y `0.36em`. Definir 3 escalones (`--tracking-tight: -0.02em`, `--tracking-label: 0.12em`, `--tracking-wide: 0.24em`) y migrar. `CardTitle` (`ui/card.tsx:34`) usa `tracking-[-0.04em]` → `tracking-tight`.
- **Criterio de fin:** `rg 'text-\[[0-9.]+px\]' src/` devuelve 0 resultados.

---

### Paso 5: Primitivos `ui/` y `cn()`

**Archivos:** `src/components/ui/{badge,button,card,table}.tsx`, `src/lib/utils.ts`

**Acciones:**
- Los 4 componentes quedaron en estilo Rhea tras el `apply`. Re-aplicar encima las customizaciones que valen la pena, tomándolas de `.artifacts/rhea-apply.diff`:
  - `badge.tsx`: conservar las variantes `success` / `destructive`, que ahora **sí** funcionan porque `--color-success-bg` / `--color-danger-bg` existen (Paso 2.4). Cambiar `text-secondary` (`:8,:10`) por `text-secondary-foreground`.
  - `table.tsx`: conservar el header sticky con `bg-card`, los divisores `border-line` y el `hover:bg-surface-elevated/50`. Cambiar `text-[11px]` por `text-caption`.
  - `card.tsx`: conservar `shadow-[var(--shadow-card)]` con hover a `--shadow-card-full`. Corregir `CardDescription`, que usa `text-muted` en vez de `text-muted-foreground`.
  - `button.tsx`: `ring-offset-background` ya resuelve tras el Paso 2.4.
- **`src/lib/utils.ts:3-5` — arreglar `cn()`:**
  ```ts
  import { clsx, type ClassValue } from "clsx";
  import { twMerge } from "tailwind-merge";

  export function cn(...inputs: ClassValue[]) {
    return twMerge(clsx(inputs));
  }
  ```
  `tailwind-merge@^3.5.0` ya es dependencia. Sin esto, las clases que traiga Rhea no se pueden sobreescribir desde los call sites. **Cambio de riesgo medio**: puede alterar resoluciones existentes donde hoy gana "la última clase"; revisar en la verificación visual.

---

### Paso 6: Barrido de colores hardcodeados

**6.1 — Centralizar la paleta de series (la pieza clave)**

`src/lib/dashboard-metrics.ts` tiene **27 hexes** en las líneas 35–243 que duplican los tokens `--color-views … --color-skip` de `globals.css:89-100` — tokens que hoy nadie referencia. Reemplazar cada hex por `"var(--color-views)"`, `"var(--color-reach)"`, etc. A partir de ahí el tema light puede ajustar toda la paleta de charts desde un solo lugar.

**6.2 — Charts**

Patrón de referencia: `src/components/trend-chart.tsx:231,240,255,272,278` ya hace exactamente lo correcto (`stroke="var(--chart-grid)"`, `tick={{ fill: "var(--chart-label)" }}`, `cursor={{ stroke: "var(--chart-crosshair)" }}`). **Portar ese patrón antes de borrar el archivo** (es código muerto).

| Archivo | Qué cambiar |
|---|---|
| `metric-area-chart.tsx` | `#22c55e` (`:92,93,94,129,133`) → token; `stroke="rgba(255,255,255,0.05)"` (`:99`) → `var(--chart-grid)`; ticks `rgba(255,255,255,0.35)` (`:106,113`) → `var(--chart-label)`; `bg-green-500` (`:42`) → token. **Es el chart que se ve en `/dashboard`: invisible en fondo claro.** |
| `followers-lost-card.tsx` | cursor `rgba(255,255,255,0.15)` (`:71`) → `var(--chart-crosshair)`; `#f87171` (`:76,79`) → `var(--danger)`; `text-red-400` (`:27,54,58`) → `text-danger` |
| `followers-sparkline-card.tsx` | mismo patrón (`:87,92,95`; `text-green-500` en `:28,71`) |
| `engagement-split-chart.tsx` | 7 hexes (`:13-16`, `:20-22`) → tokens de serie |
| `platform-split-chart.tsx` | `:16-18`, `:39`, `:47` → helper de plataforma (6.3) |
| `account-views-chart.tsx` | arrays de color `:16-17` → tokens |
| `audience-client.tsx` | `GENDER_COLORS` (`:9-11`), `DEFAULT_COLORS` (`:13`), `bg-[oklch(0.28_0_0)]` (`:41`), `oklch(0.35 0 0)` (`:93`), `:174`, `:275`, `:278`, `:294` |

**6.3 — Unificar colores de plataforma**

Hoy hay **tres** fuentes contradictorias: `platform-split-chart.tsx:16-18` (`#0EA5E9`/`#06B6D4`/`#EF4444`), `content-data-table.tsx:61-63` (`text-pink-400`/`text-cyan-400`/`text-red-400`) y `globals.css:422-423` (`.platform-dot--*`, muertas). Agregar un `platformColor()` a `src/lib/platforms.ts` (ya centraliza los labels) que devuelva tokens CSS, y consumirlo desde ambos componentes. `src/components/platform-icon.tsx` ya usa `currentColor` — no se toca.

**6.4 — Sueltos**

`youtube-preview.tsx:17,31,42,43` (`bg-black`, `text-white`, `from-black/55`, `bg-red-600`) — el marco de video puede quedarse negro a propósito, pero el badge rojo y los gradientes deben tokenizarse.
`ai-analysis-card.tsx:61,128` (`bg-[#b3f36d]`, `text-[#f4b8b8]`), `reel-transcription-card.tsx:62,94` (`bg-[#6df0d0]`, `text-[#f4b8b8]`), `month-goals-card.tsx:39` (`text-[#71717A]`), `dashboard-client.tsx:135` (`bg-[oklch(0.28_0_0)]`), `content-preview.tsx:59` (gradiente `rgba(255,255,255,0.035)`), `dashboard-section-cards.tsx:87,100`, `sync-button.tsx:92,93`, `content-data-table.tsx:78-86,106,152`, `content/page.tsx:401`, `content/[id]/page.tsx:120`.

**Criterio de fin:** `rg 'rgba\(255,\s*255,\s*255' src/` y `rg '#[0-9a-fA-F]{6}' src/` devuelven 0 (salvo excepciones documentadas como el negro del player de video).

---

### Paso 7: Barrido de `text-secondary` (44 sitios)

**Acciones:**
- Revisar cada uno de los 44 usos y reemplazar por `text-muted` (texto atenuado, mayoría de los casos) o por el nuevo `text-text-secondary` (texto secundario con más presencia).
- Archivos con más ocurrencias: `src/app/agents/page.tsx` (`:45,94,102,103,109,121,122,149,176`), `src/components/calendar/publish-modal.tsx` (`:84,91,115,123,172,181,192,221`), `src/app/account/page.tsx` (`:221,233`), `src/app/content/page.tsx` (`:114,287,312`), `src/components/calendar/month-view.tsx` (`:66,103`).
- **No tocar** `ui/button.tsx:17`, que usa correctamente `text-secondary-foreground`.
- **Criterio de fin:** `rg '\btext-secondary\b' src/` devuelve 0.

---

### Paso 8: Limpieza

**Acciones:**
- Borrar código muerto: `src/components/theme-toggle.tsx` (implementación de tema duplicada con default opuesto — bug 7), `src/components/testfile.tsx` (52 bytes), `src/components/metric-card.tsx`, `src/components/trend-chart.tsx` (**recién después** de portar su patrón de theming en el Paso 6.2).
- `components.json`: verificar que el `apply` dejó `style: "rhea"`; quitar el alias `@/hooks` o crear `src/hooks/`.
- Quitar la dependencia `geist` de `package.json` si en el Paso 3 se decidió seguir con `next/font/google`.
- Borrar de `globals.css` los tokens y clases confirmados como muertos en el Paso 2.8.
- Actualizar la sección **App Shell Layout** y agregar una sección **Design System** a `CLAUDE.md`: escala tipográfica, tokens de radius, la regla "todo token de `:root` tiene gemelo en `[data-theme=light]`", y la advertencia de que las `.ds-*` viven en `@layer components`.

---

## Archivos Críticos

| Archivo | Rol |
|---|---|
| `src/app/globals.css` | **El archivo central.** Pasos 1, 2, 8. Todo lo demás depende de que quede bien. |
| `src/lib/dashboard-metrics.ts` | 27 hexes → tokens. Desbloquea el theming de todos los charts. |
| `src/app/layout.tsx` | Fuentes. No tocar el script anti-FOUC. |
| `src/lib/utils.ts` | `cn()` con `twMerge`. |
| `src/components/ui/{badge,button,card,table}.tsx` | Reconciliación Rhea ↔ customizaciones. |
| `src/components/metric-area-chart.tsx` | El chart visible en `/dashboard`, hoy invisible en light. |
| `src/lib/platforms.ts` | Nuevo `platformColor()`. |
| `src/components/trend-chart.tsx` | Referencia de theming de recharts. Leer antes de borrar. |
| `src/components/app-shell.tsx` | **Ya está 100 % tokenizado** — no requiere migración de color. |
| `scripts/capture-landing-screenshots.mjs` | Base del harness de verificación visual. |

---

## Verificación

**Automática:**
```bash
pnpm typecheck     # sin output = OK
pnpm lint          # baseline actual: 0 errores, mantenerlo
pnpm test          # 106/106 según plans/README.md
pnpm build
```

**Grep (criterios de fin duros):**
```bash
rg 'text-\[[0-9.]+px\]' src/          # → 0
rg '\btext-secondary\b' src/          # → 0
rg 'rgba\(255,\s*255,\s*255' src/     # → 0
rg '#[0-9a-fA-F]{6}' src/             # → solo excepciones documentadas
```

**Paridad de tokens dark/light:** extraer los nombres de propiedad de `:root` y de `[data-theme="light"]` y diferenciarlos. Solo deben aparecer como faltantes `--r-*`, `--radius*`, `--chart-line-stroke-width` y `--chart-area-fill-opacity`.

**Visual (end-to-end):**
```bash
pnpm dev
node scripts/capture-landing-screenshots.mjs   # → .artifacts/screens/after/{dark,light}/
```
Comparar `before/` vs `after/` en las 8 rutas × 2 temas. Revisar específicamente:
- `/dashboard` en **light** — el `MetricAreaChart` era el peor caso (ejes blancos sobre blanco).
- `/audience` en **light** — pie de género y BarLists tenían la paleta más hardcodeada.
- `/content` — badges de estado (`.ds-status-*`), pills de filtro y `ContentDataTable`.
- `/agents` y `/account` — mayor densidad de `text-secondary` y de tipografía arbitraria.
- Toggle dark↔light en caliente en cada ruta: sin flash, sin texto ilegible.
- Hard reload con `localStorage['content-os.theme'] = 'light'`: sin FOUC.
- Foco por teclado (Tab) visible en ambos temas — `--focus` ya no es azul fijo.
- Los 14 sitios de `.ds-card` y 5 de `.panel-elevated`, por el cambio de precedencia del Paso 2.7.

---

## Criterios de Éxito

1. `components.json` declara `style: "rhea"` y la app renderiza con radius `0.625rem`, Inter en body, Geist en headings y Geist Mono en labels/números.
2. Cero `text-[Npx]`, cero `text-secondary`, cero `rgba(255,255,255,…)` en `src/`.
3. Todo token de `:root` tiene su gemelo en `[data-theme="light"]` (salvo las excepciones de radius/chart-geometry listadas arriba).
4. Las 8 rutas son legibles y consistentes en dark **y** en light, incluidos charts, badges y estados de foco.
5. `pnpm typecheck`, `pnpm lint`, `pnpm test` y `pnpm build` pasan.
6. La paleta de series de charts vive en un único lugar (`globals.css` como tokens, consumidos por `dashboard-metrics.ts`), sin duplicación.
7. Los 10 bugs de la tabla de Estado Actual quedan cerrados.

---

## Riesgos y Mitigaciones

| Riesgo | Mitigación |
|---|---|
| El `apply` pisa los 87 tokens custom y las 190 líneas de `.ds-*` | El Paso 0 commitea todo y el Paso 1 guarda `globals-before.css` + el diff antes de tocar nada. Todo es recuperable con `git show`. |
| El preset asume la clase `.dark`, el proyecto usa `[data-theme]` | Redefinir `@custom-variant dark ([data-theme="dark"] &)` en el Paso 1. No hay clases `dark:` en `src/`, así que no hay nada más que migrar. |
| Mover `.ds-*` a `@layer components` invierte precedencias | Cambio deliberado y correcto, pero se verifica visualmente en los 19 sitios afectados. |
| `twMerge` en `cn()` altera resoluciones existentes | Se hace en su propio commit (Paso 5) para poder revertirlo aislado. |
| El radius redondeado es un cambio de identidad grande | Todo cuelga de `--radius`; volver a `0px` es cambiar una línea. |
| Regresión visual difícil de detectar a ojo | Screenshots before/after en 8 rutas × 2 temas, capturadas **antes** de empezar. |

**Sugerencia de commits** (uno por paso, para poder revertir granularmente): `0` baseline · `1` apply crudo · `2` globals reconciliado · `3` fuentes · `4` tipografía · `5` primitivos + cn · `6` colores · `7` text-secondary · `8` limpieza + docs.

---

## Notas de Implementación

**Implementado:** 2026-07-27 · branch `rebrand/rhea`

### Resumen

Los 8 pasos se ejecutaron completos. El `apply` resultó menos destructivo de lo
previsto para `globals.css` (cero tokens perdidos: fue aditivo) y más destructivo
de lo previsto para `src/lib/utils.ts` (borró 6 helpers, restaurados).

- **Preset**: `components.json` → `style: "radix-rhea"`; nuevas deps `shadcn`,
  `radix-ui`, `tw-animate-css`; los 4 primitivos `ui/` reescritos en Rhea.
- **globals.css** reestructurado a convención shadcn: `:root` = light,
  `[data-theme="dark"]` = dark, `@custom-variant dark` apuntando al atributo.
  Paridad verificada: 106 tokens en light, 94 en dark; los 12 de diferencia son
  geometría y derivados.
- **Tipografía**: 210 `text-[Npx]` → 7 tokens; 73 `tracking-[...]` → 5 tokens.
- **Radius**: 0px → `0.625rem`; 60 `rounded-[var(--r-*)]` → utilities `rounded-*`.
- **Colores**: 27 hexes de `dashboard-metrics.ts` → `var(--series-*)`; charts,
  badges y plataformas tokenizados; `platforms.ts` centraliza el color por plataforma.
- **Limpieza**: borrados `theme-toggle.tsx`, `testfile.tsx`, `metric-card.tsx`,
  `trend-chart.tsx`; dep `geist` desinstalada; `src/hooks/` creado.

### Desviaciones

1. **Semántica de `--muted` / `--secondary`** (no estaba en el plan). Rhea las
   define como superficies; el código las usaba como colores de texto en 235
   sitios. Se adoptó la convención shadcn y se barrieron los 235 a
   `text-muted-foreground`. Sin esto el texto quedaba invisible en ambos temas.
   El plan solo contemplaba los 44 de `text-secondary`.
2. **`--text-secondary` descartado**. Un token `--text-*` en `@theme` genera una
   utility de *font-size*, así que habría colisionado con la escala tipográfica.
3. **`.animate-in` y `.delay-1..6` renombrados a `ds-*`**. Al moverse a
   `@layer components` dejaron de ganarle a `tw-animate-css` y al `delay-*` del
   core de Tailwind. No estaba previsto.
4. **14 slots de serie en vez de 12**. Las 27 métricas usaban 14 hues distintos;
   se agregaron `--series-watch` y `--series-subs`.
5. **Paleta categórica neutral**. Cuentas, países y edades pasaron a
   `--chart-1..5` (grises del preset) en vez de hues propios, siguiendo
   `chartColor: neutral` del preset.
6. **`youtube-preview.tsx` sin tocar**, por decisión del usuario.
7. **Baseline visual parcial**: sin password de Supabase el harness solo captura
   `/login`. El estado previo es reproducible desde el commit `697c2e5`.

### Validación

`pnpm typecheck` OK · `pnpm lint` 0 errores (4 warnings preexistentes de vars sin
usar) · `pnpm test` 147/147 en 42 archivos · `pnpm build` OK.

Greps en cero: `text-[Npx]`, `tracking-[...]`, `text-muted`/`text-secondary`,
`rgba(255,255,255,…)`, hexes y `oklch()` inline en `src/**/*.tsx`. Única excepción
documentada: el rojo de marca del botón de YouTube.
