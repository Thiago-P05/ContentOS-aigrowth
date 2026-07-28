---
name: skill-design-extractor
description: Extracts the complete design system and UI from a website URL and generates two output files in the current directory: (1) DESIGN.md — thorough markdown documentation of colors, typography, spacing, components, layout, elevation, and responsive behavior; (2) design-analysis.html — a self-contained visual HTML page showing color swatches, typography scale, component previews, spacing tokens, and elevation tiers. Use this skill when the user: shares a URL and asks to analyze its design, extract its design system, get its UI tokens, create a DESIGN.md for a site, or generate a design system analysis. Triggers include "extraé el diseño de [URL]", "analizá el sistema de diseño de [sitio]", "dame el DESIGN.md de [URL]", "crear design system analysis de [URL]", "qué colores/tipografía usa [sitio]", "documentá la UI de [sitio]", or any request to document or extract UI/design patterns from a website. Always saves DESIGN.md and design-analysis.html to the current working directory.
---

# Design System Extractor

Generates `DESIGN.md` + `design-analysis.html` from a URL. Both files are saved in the **current working directory**.

## Constraints

- **No login flows** — if the site redirects to auth, stop and inform the user.
- **No iframe** — the HTML output renders components directly with CSS, not an embed of the live site.
- **Dual theme** — the HTML has a light/dark toggle button built in. Default: dark. The toggle persists via `localStorage`. No extra work needed — the template handles it automatically.
- **Output location** — always save to the current directory unless the user specifies otherwise.

## Workflow

### Step 1 — FETCH

Use `WebFetch` on the URL. Also fetch any CSS files linked via `<link rel="stylesheet">`.

Look for:
- CSS custom properties: `:root { --color-*, --font-*, --spacing-*, --radius-*, --shadow-* }`
- Inline `style=""` attributes on key elements (hero, CTA buttons, headings).
- Tailwind class names (map to hex: `bg-red-500` → `#ef4444`).
- `@media` breakpoint queries.
- Font declarations: `@font-face`, `font-family` on `body`/`:root`.

**If the page returns 403, empty body, or a login redirect:** stop. Tell the user the site cannot be analyzed without authentication and this skill does not perform login flows.

### Step 2 — ANALYZE

Read `references/analysis-guide.md` now. Work through every section in that guide systematically:

1. Overview (canvas, ink, accent, font, shape language, dark mode)
2. Colors (brand, surface, borders, text, semantic, scrim)
3. Typography (family, hierarchy table, principles)
4. Layout (spacing tokens, grid, whitespace philosophy)
5. Elevation (shadow tiers with exact `box-shadow` values)
6. Components (all visible component types)
7. Responsive (breakpoints from `@media` rules)
8. Known Gaps (what could not be extracted from static HTML)

### Step 3 — GENERATE DESIGN.md

Read `references/design-md-template.md`. Use that template structure verbatim — same headings, same token format `{colors.token}`, same table columns. Fill every placeholder with real extracted data. Omit sections only if there is genuinely no data (e.g., no scrim color found — omit the Scrim entry). Save as `DESIGN.md` in the current directory.

### Step 4 — GENERATE design-analysis.html

Read `assets/html-template.html`. Replace every `{{VARIABLE}}` with real data:

| Variable | What to put |
|---|---|
| `{{BRAND_NAME}}` | Brand/site name |
| `{{BRAND_URL}}` | The URL analyzed |
| `{{BRAND_DESCRIPTION}}` | One-line description (type of product + design personality) |
| `{{ANALYSIS_DATE}}` | Today's date (YYYY-MM-DD) |
| `{{PRIMARY_COLOR}}` | Primary accent hex (e.g., `#ff385c`) |
| `{{CANVAS_COLOR}}` | Background hex (e.g., `#ffffff`) |
| `{{INK_COLOR}}` | Primary text hex (e.g., `#222222`) |
| `{{FONT_FAMILY_CSS}}` | CSS font-family string for brand font (e.g., `'Airbnb Cereal VF', Circular, sans-serif`) |
| `{{FONT_FAMILY_DISPLAY}}` | Human-readable font name (e.g., `Airbnb Cereal VF`) |
| `{{OVERVIEW_HTML}}` | `<p>` tags with the overview text |
| `{{COLOR_GROUPS_HTML}}` | `.color-group` blocks (see template comments for markup) |
| `{{FONT_FAMILY_NOTE}}` | One sentence about the typeface |
| `{{TYPE_ROWS_HTML}}` | `.type-row` blocks (see template comments for markup) |
| `{{SPACING_NOTE}}` | One sentence: "Base unit is Xpx. Section padding is Ypx." |
| `{{SPACING_ROWS_HTML}}` | `.spacing-row` blocks. Bar width% = (value / max_value) * 100 |
| `{{COMPONENTS_GRID_HTML}}` | `.component-card` blocks with real rendered HTML components |
| `{{ELEVATION_NOTE}}` | "The system has N shadow tier(s) plus the flat baseline." |
| `{{ELEVATION_CARDS_HTML}}` | `.elevation-card` blocks with actual `box-shadow` values applied |
| `{{RESPONSIVE_ROWS_HTML}}` | `<tr>` rows for the breakpoints table |
| `{{DESIGN_MD_ESCAPED}}` | Full DESIGN.md content, HTML-escaped (`<` → `&lt;` `>` → `&gt;` `&` → `&amp;`) |

For `{{COMPONENTS_GRID_HTML}}`: render real HTML elements using the extracted brand colors. For example, if the primary button is Rausch red with white text and 8px radius:
```html
<button style="background:#ff385c;color:#fff;border:none;border-radius:8px;
  padding:14px 24px;font-size:16px;font-weight:500;cursor:pointer;">Reserve</button>
```

For `{{COLOR_GROUPS_HTML}}`: generate one `.color-group` per category (Brand & Accent, Surface, Hairlines, Text, Semantic, Scrim), each with a `.color-grid` of `.color-swatch` elements.

Save as `design-analysis.html` in the current directory.

### Step 5 — CONFIRM OUTPUT

Report to the user:
- `DESIGN.md` saved ✓ (X colors, Y type tokens, Z components documented)
- `design-analysis.html` saved ✓ (open in browser to view)
- List anything in Known Gaps that the user should be aware of.
