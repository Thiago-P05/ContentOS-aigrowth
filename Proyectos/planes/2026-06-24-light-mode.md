# Plan: Modo Light — Sistema de temas claro/oscuro

**Creado:** 2026-06-24
**Estado:** Implementado
**Proyecto:** ContentOS
**Pedido:** Agregar opción de tema claro (light mode) con toggle persistente en la UI.

---

## Qué Logra Este Plan

Agrega un sistema de temas dark/light al dashboard ContentOS. El usuario puede alternar entre ambos modos desde un botón en el header; la preferencia se persiste en `localStorage`. La implementación usa únicamente CSS custom properties (ya estructuradas en `globals.css`) y un atributo `data-theme` en `<html>`, sin depender de `prefers-color-scheme` ni de Tailwind `dark:` variants.

## Estado Actual

- `globals.css` define **todos los tokens de color** en `:root` con valores hard-coded para dark mode.
- `color-scheme: dark` está fijo en `:root` — los controles nativos del browser (scrollbars, inputs) siempre son oscuros.
- `layout.tsx` renderiza `<html>` sin ninguna clase ni atributo de tema.
- `app-shell.tsx` ya usa localStorage para persistir el estado del sidebar — el mismo patrón aplica al tema.
- No existe ninguna variante light, provider de tema, ni toggle en la UI.

## Cambios Propuestos

1. **`globals.css`** — agregar bloque `[data-theme="light"]` con todos los tokens re-definidos para tema claro, incluyendo `color-scheme: light`.
2. **`src/lib/theme.ts`** — hook `useTheme()` que lee/escribe `data-theme` en `<html>` y persiste en localStorage.
3. **`src/app/layout.tsx`** — agregar `suppressHydrationWarning` en `<html>` y un inline script que aplica el tema antes del primer render (evita FOUC).
4. **`src/components/app-shell.tsx`** — importar `useTheme` y agregar un `<button>` de toggle (ícono Sun/Moon) en el header, junto al toggle del sidebar.

## Tareas Paso a Paso

### Paso 1: Definir tokens del tema claro en `globals.css`

**Archivos:** `src/app/globals.css`

**Acciones:**
- Agregar al final del archivo el bloque `[data-theme="light"] { ... }` con los siguientes tokens (mantener el mismo orden que `:root`):

```css
[data-theme="light"] {
  color-scheme: light;

  /* Base */
  --background: oklch(0.98 0 0);
  --foreground: oklch(0.10 0 0);
  --surface: oklch(0.94 0 0);
  --surface-elevated: oklch(0.91 0 0);
  --surface-hover: oklch(0.88 0 0);
  --card: oklch(0.97 0 0);
  --card-foreground: oklch(0.10 0 0);
  --muted-foreground: oklch(0.46 0 0);
  --border: oklch(0.84 0 0);
  --primary: oklch(0.10 0 0);
  --primary-foreground: oklch(0.98 0 0);

  /* Lines */
  --line: oklch(0.84 0 0);
  --line-strong: oklch(0.76 0 0);
  --line-accent: oklch(0.70 0 0);

  /* Accent */
  --accent: oklch(0.10 0 0);
  --accent-foreground: oklch(0.98 0 0);
  --accent-soft: rgba(0, 0, 0, 0.06);
  --accent-green: oklch(0.52 0.15 150);

  /* Secondary / Muted */
  --secondary: oklch(0.91 0 0);
  --secondary-foreground: oklch(0.10 0 0);
  --muted: oklch(0.46 0 0);
  --input: oklch(0.84 0 0);

  /* Sidebar */
  --sidebar: oklch(0.95 0 0);
  --sidebar-foreground: oklch(0.10 0 0);
  --sidebar-border: oklch(0.84 0 0);

  /* Shadows (dark-on-light) */
  --shadow-border: rgba(0, 0, 0, 0.10) 0px 0px 0px 1px;
  --shadow-ring-light: rgba(0, 0, 0, 0.10) 0px 0px 0px 1px;
  --shadow-card: rgba(0, 0, 0, 0.10) 0px 0px 0px 1px, rgba(0, 0, 0, 0.06) 0px 10px 30px -18px;
  --shadow-card-full: rgba(0, 0, 0, 0.10) 0px 0px 0px 1px, rgba(0, 0, 0, 0.10) 0px 18px 44px -24px;

  /* Misc */
  --selection: rgba(0, 0, 0, 0.10);
  --scrollbar-thumb: rgba(0, 0, 0, 0.20);
  --glass-highlight: rgba(0, 0, 0, 0.02);
  --scrim: rgba(0, 0, 0, 0.50);

  /* Chart tokens */
  --chart-background: oklch(0.97 0 0);
  --chart-foreground: oklch(0.40 0 0);
  --chart-foreground-muted: oklch(0.52 0.01 260);
  --chart-crosshair: oklch(0.65 0 0);
  --chart-grid: oklch(0.84 0 0);
  --chart-tooltip-background: oklch(0.97 0 0);
  --chart-tooltip-foreground: oklch(0.10 0 0);
  --chart-tooltip-muted: oklch(0.46 0 0);
  --chart-marker-background: oklch(0.92 0 0);
  --chart-marker-border: oklch(0.78 0 0);
  --chart-marker-foreground: oklch(0.15 0 0);
  --chart-ring-background: oklch(0.65 0.01 260 / 0.20);
  --chart-label: oklch(0.46 0 0);

  /* Calendar */
  --cal-bg: rgba(0, 0, 0, 0.03);
  --cal-text: oklch(0.10 0 0);
  --cal-anchor-bg: oklch(0.10 0 0);
  --cal-anchor-text: oklch(0.98 0 0);
  --cal-light-shade: rgba(0, 0, 0, 0.04);
  --cal-dark-shade: rgba(0, 0, 0, 0.03);

  /* Semantic — ligeras variantes para fondo claro */
  --success-bg: rgba(22, 163, 74, 0.10);
  --warning-bg: rgba(202, 138, 4, 0.10);
  --danger-bg: rgba(220, 38, 38, 0.10);

  /* Platform */
  --platform-instagram: rgba(222, 29, 141, 0.08);
  --platform-tiktok: rgba(10, 114, 239, 0.08);
}
```

- Los tokens `--focus`, `--ring`, `--focus-ring` y los colores de chart (`--color-views`, etc.) NO cambian — son colores vivos que funcionan en ambos fondos.
- Los tokens semánticos `--success`, `--warning`, `--danger`, `--destructive` tampoco cambian.

---

### Paso 2: Crear el hook `useTheme`

**Archivo nuevo:** `src/lib/theme.ts`

**Acciones:**
- Crear el archivo con el siguiente contenido:

```ts
"use client";

import { useCallback, useEffect, useState } from "react";

export type Theme = "dark" | "light";
const STORAGE_KEY = "content-os.theme";

function applyTheme(theme: Theme) {
  document.documentElement.setAttribute("data-theme", theme);
}

export function useTheme() {
  const [theme, setThemeState] = useState<Theme>("dark");

  useEffect(() => {
    const stored = localStorage.getItem(STORAGE_KEY) as Theme | null;
    const initial = stored ?? "dark";
    setThemeState(initial);
    applyTheme(initial);
  }, []);

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next);
    applyTheme(next);
    localStorage.setItem(STORAGE_KEY, next);
  }, []);

  const toggle = useCallback(() => {
    setTheme(theme === "dark" ? "light" : "dark");
  }, [theme, setTheme]);

  return { theme, toggle };
}
```

---

### Paso 3: Agregar inline script anti-FOUC en `layout.tsx`

**Archivo:** `src/app/layout.tsx`

**Acciones:**
- Agregar `suppressHydrationWarning` en `<html>` para que React no se queje del atributo `data-theme` que el script inyecta.
- Insertar un `<script>` inline en `<head>` que aplica el tema antes de que el browser pinte el primer frame:

```tsx
<html
  lang="es"
  suppressHydrationWarning
  className={`${geistSans.variable} ${geistMono.variable} h-full`}
>
  <head>
    <script
      dangerouslySetInnerHTML={{
        __html: `(function(){try{var t=localStorage.getItem('content-os.theme');document.documentElement.setAttribute('data-theme',t==='light'?'light':'dark');}catch(e){}})();`,
      }}
    />
  </head>
  <body className="min-h-full bg-background font-sans antialiased">
    <AppShell>{children}</AppShell>
  </body>
</html>
```

- El script es intencionalmente minificado: se ejecuta síncrono en `<head>`, antes del CSS, para evitar el flash de tema incorrecto. Leerlo es innecesario — solo hace `setAttribute`.
- `dangerouslySetInnerHTML` es seguro aquí: el contenido es estático, no interpolado desde inputs del usuario.

---

### Paso 4: Agregar toggle de tema en el header del AppShell

**Archivo:** `src/components/app-shell.tsx`

**Acciones:**
- Importar `Moon` y `Sun` desde `lucide-react`.
- Importar `useTheme` desde `@/lib/theme`.
- Dentro del componente `AppShell`, inicializar el hook:
  ```ts
  const { theme, toggle } = useTheme();
  ```
- En el `<header>`, agregar el botón de toggle **después** del botón de sidebar:

```tsx
<button
  type="button"
  onClick={toggle}
  className="ml-auto size-8 flex items-center justify-center text-muted transition hover:text-foreground"
  aria-label={theme === "dark" ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
>
  {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
</button>
```

- El `ml-auto` empuja el toggle al extremo derecho del header.

---

## Lista de Validación

- [ ] `[data-theme="light"]` en `globals.css` cubre todos los tokens definidos en `:root` (ningún token dark se "filtra" al tema claro)
- [ ] El toggle aparece en el header en desktop y mobile
- [ ] Al hacer clic en el toggle, el tema cambia inmediatamente sin parpadeo
- [ ] Al recargar la página, el tema persiste (localStorage)
- [ ] En una pestaña nueva, el tema arranca en dark por defecto
- [ ] El FOUC test: abrir DevTools > Application > Local Storage, setear `content-os.theme = "light"`, hacer hard reload — la página debe arrancar en light sin parpadear
- [ ] `pnpm typecheck` pasa sin errores
- [ ] `pnpm build` pasa sin errores
- [ ] Revisar visualmente: sidebar, header, cards, gráficos, chat, tabla de contenido, badges de estado — todos deben verse legibles en ambos temas
- [ ] El foco (`--focus`) sigue visible contra ambos fondos (azul `#0a72ef` funciona en dark y light)

## Criterios de Éxito

1. El toggle dark/light está disponible desde cualquier página del dashboard y la preferencia sobrevive recargas.
2. No hay flash de tema incorrecto (FOUC) en ningún caso — ni en primera visita (dark default) ni en visita con preferencia guardada.
3. Todos los tokens de UI (cards, sidebar, inputs, charts, badges) son legibles y tienen suficiente contraste en modo light.
4. `pnpm typecheck` y `pnpm build` pasan sin errores tras los cambios.

---

## Notas de implementación

- **Por qué `data-theme` y no clase `.light`**: el atributo es más semántico y no colisiona con futuras clases utilitarias de Tailwind (`dark:` usa `.dark`). Si en el futuro se quieren usar `dark:` utilities de Tailwind v4, agregar `variant('dark', '[data-theme="dark"] &')` en la config.
- **Por qué no `prefers-color-scheme`**: la app es un workspace privado de uso profesional. La preferencia explícita del usuario en la app tiene más peso que la del sistema operativo. `prefers-color-scheme` puede agregarse como valor inicial en `useTheme` si el usuario lo pide.
- **Tokens que NO cambian**: los colores de chart (`--color-views`, `--color-likes`, etc.), colores semánticos (`--success`, `--danger`, `--warning`), `--focus`/`--ring`, y variables de plataforma — son colores vivos que funcionan en ambos fondos. Solo los colores de superficie/background/text/border se invierten.
- **Orden de los 4 pasos**: globals.css → theme.ts → layout.tsx → app-shell.tsx. Se puede hacer en un solo commit o en 4 commits pequeños.

---

## Notas de Implementación

**Implementado:** 2026-06-24

### Resumen
Se crearon/modificaron 4 archivos: tokens light en `globals.css`, hook `useTheme` en `src/lib/theme.ts` (nuevo), script anti-FOUC + `suppressHydrationWarning` en `layout.tsx`, y botón Sun/Moon en el header de `app-shell.tsx`. `pnpm typecheck` pasa sin errores.

### Desviaciones
Ninguna.
