# Design Extraction Guide

## Extraction Strategy

### Priority order
1. **WebFetch the main URL** — get raw HTML + inline `<style>` blocks + CSS `<link>` hrefs.
2. **WebFetch any linked CSS files** found in `<link rel="stylesheet">` — these contain the token definitions.
3. **Look for CSS custom properties** (`--color-*`, `--font-*`, `--spacing-*`, `--radius-*`, `--shadow-*`) — these are the design tokens.
4. **Infer from the DOM** when tokens are absent — read `style=""` attributes, Tailwind class names, inline colors.
5. **If the site blocks WebFetch** (returns 403/empty/login redirect): stop and inform the user — do not proceed.
6. **No login flows** — if the page redirects to a login wall, treat as blocked and report it.

---

## Extraction Checklist

Work through each section below. Extract every value you can find. Leave a note in "Known Gaps" for anything you cannot determine.

---

### 1. Overview

Collect and synthesize:
- What type of product/business is this? (marketplace, SaaS, editorial, ecommerce…)
- **Canvas** — the default page background color (usually `background-color` on `body` or `:root`).
- **Ink** — the primary text/headline color.
- **Accent** — the single brand color used for CTAs and interactive highlights.
- **Font family** — primary typeface (check `font-family` on `body`, headings, or `:root --font-*` variable).
- **Border radius style** — is the shape language sharp, soft, or fully rounded? What radius values appear on buttons/cards/inputs?
- **Dark mode** — does the site have one? (check `@media (prefers-color-scheme: dark)` or a `.dark` class).
- Write the overview as 2–4 sentences summarizing the above, then list **Key Characteristics** as bullets.

---

### 2. Colors

For each color found, record: **Name**, **token** (`{colors.name}`), **hex**, **use description**.

Group into:

#### Brand & Accent
- Primary action color (CTA buttons, links, highlights).
- Active/pressed variant (darker shade).
- Disabled variant (lighter tint).
- Sub-brand colors if present (only used in specific contexts).

#### Surface
- Canvas: default page background.
- Surface Soft: subtle fill for inputs, disabled states, hover backgrounds.
- Surface Strong: heavier fill for icon buttons, secondary UI chrome.

#### Hairlines & Borders
- Default border/divider color.
- Soft divider (lighter, used in long-scroll sections).
- Strong border (focused inputs, disabled outlines).

#### Text
- Ink: dominant headline/body color.
- Body: secondary running text.
- Muted: captions, sub-labels, inactive states.
- Muted Soft: disabled text.
- On Primary: text color that appears on top of the primary accent.

#### Semantic
- Error text color.
- Success color (if present).
- Warning color (if present).
- Info/link color (if present).

#### Scrim
- Modal backdrop color + opacity.

**How to find colors:**
- `:root { --color-* }` custom properties.
- `background-color`, `color`, `border-color` on key selectors (body, button, .btn-primary, a, input, header, footer).
- Tailwind: map class names → hex (e.g., `bg-red-500` → `#ef4444`).
- Inline `style=""` attributes on hero elements.

---

### 3. Typography

#### Font Family
- Primary font (used for everything, or for headings).
- Secondary font (body or mono if different).
- Fallback stack.
- Is it a custom/licensed font, Google Font, or system font?
- If unavailable, what is the closest open-source substitute?

#### Hierarchy Table
Build this table — extract every distinct font-size + weight combination used:

| Token | Size | Weight | Line Height | Letter Spacing | Use |
|---|---|---|---|---|---|
| `{typography.display-xl}` | Xpx | NNN | N.NN | Npx | Example |

Identify each level by its visual role:
- Display / Hero headline (largest)
- Section headings (h2, h3)
- Card titles / UI labels
- Body text (default paragraph)
- Small / caption text
- Micro / badge text
- Button labels
- Navigation links

#### Principles
Describe the typographic philosophy in 2–3 sentences: are weights heavy or restrained? Does type carry hierarchy or do images/color do it? Any intentional quirks?

---

### 4. Layout

#### Spacing System
- What is the base unit? (4px, 8px, 5px…)
- List all spacing tokens: xxs, xs, sm, md, base, lg, xl, xxl, section.
- Check `margin`, `padding`, `gap` patterns across the page — the most common increment is the base unit.
- CSS: `--spacing-*`, `--gap-*`, or Tailwind `space-*`/`p-*` classes.

#### Grid & Container
- Max content width (check `max-width` on main containers).
- Column count at desktop (inspect grid-template-columns or flex layout).
- Column count at tablet and mobile.
- Gutter width between columns.

#### Whitespace Philosophy
1–2 sentences: is the layout dense (marketplace/app) or airy (editorial/marketing)? How does section padding compare to card padding?

---

### 5. Elevation

- **Flat baseline:** most surfaces — no shadow.
- **Float tier:** cards on hover, dropdowns, search bars — what is the exact `box-shadow` value?
- **Modal tier:** dialogs, sheets — is this just the scrim or also a shadow?
- Note the total number of distinct shadow tiers (Airbnb has only 1; Material has 5+).

Find `box-shadow` values in CSS on: `.card:hover`, `.dropdown`, `.modal`, `[role="dialog"]`, `.popover`.

---

### 6. Components

For each component found on the page, document:
- **Token name** (e.g., `button-primary`)
- **Visual properties:** fill color, text color, border, radius, height, padding, font size/weight.
- **States:** default, hover, active/pressed, disabled, focus.

Minimum components to look for:
- `button-primary` — primary CTA
- `button-secondary` — outline or ghost variant
- `button-tertiary` / link button — text-only
- `text-input` — default form field
- `top-nav` — header/navigation
- `card` — the main content card (product card, listing card, post card…)
- `badge` / `tag` — small label chips
- `footer`

Document each as: **`component-name`** — description of visual spec.

---

### 7. Responsive Behavior

Build this table:

| Name | Width | Key Changes |
|---|---|---|
| Mobile | < Xpx | ... |
| Tablet | X–Ypx | ... |
| Desktop | Y–Zpx | ... |
| Wide | > Zpx | ... |

Find breakpoints in:
- `@media (min-width: Xpx)` / `@media (max-width: Xpx)` rules in CSS.
- Tailwind: `sm:`, `md:`, `lg:`, `xl:` prefixes (576/768/1024/1280px).
- Note: how does the nav collapse? How do cards reflow? Does a sticky element change behavior?

Also note touch target sizes for the most-tapped elements (min 44×44px for WCAG AA).

---

### 8. Known Gaps

List everything you could not extract with confidence:
- Hover state colors (often not visible in static HTML)
- Loading/skeleton states
- Animation/transition values
- Sub-brand subsystems
- Anything that requires JavaScript execution to render
- Anything behind authentication
