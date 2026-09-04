# DESIGN.md Output Template

Use this template verbatim as the structure for the generated `DESIGN.md`. Replace every `[placeholder]` and `...` with real extracted data. Keep all headings, token format `{colors.token}`, and table columns exactly as shown.

---

```markdown
## Overview

[BRAND] is [type of product/business]. [2–3 sentences describing: canvas color, ink color, accent color, font philosophy, shape language, and overall design personality. Mention what makes this design system distinctive.]

**Key Characteristics:**
- [Accent color]: `{colors.primary}` (#xxxxxx — "[Color Name]") carries [list of uses: CTAs, highlights, links…]. Used [sparingly / generously] — most pages are [X]% [canvas + ink] with [one/few] accent moment(s).
- [Typography]: `[Font Name]`. [Weight range and philosophy — e.g., "Display weights sit at 500–700, body at 400. Modest weight is intentional — the system trusts photography for visual heft."]
- [Nav pattern]: [describe the top navigation structure and key elements]
- [Signature component]: [describe the most recognizable UI element — search bar, hero, card pattern…]
- [Card pattern]: [describe the primary content card — photo-first? text-first? what metadata?]
- [Footer / editorial]: [describe footer and large editorial sections]
- [Elevation philosophy]: [how many shadow tiers? where used?]
- [Spacing]: [base unit]px base spacing system, with major sections at `{spacing.section}` ([X]px).


## Colors

### Brand & Accent
- **[Primary Color Name]** (`{colors.primary}` — #xxxxxx): [primary use — CTAs, highlights, links, etc.]. The most recognizable color in [product context].
- **[Primary Active Name]** (`{colors.primary-active}` — #xxxxxx): Press/pointer-down variant. Used on `{component.button-primary-active}`.
- **[Primary Disabled Name]** (`{colors.primary-disabled}` — #xxxxxx): Pale tint for disabled CTAs.
- **[Sub-brand 1]** (`{colors.sub-brand-1}` — #xxxxxx): [context — only appears in X-branded surfaces, never mainline]. *(if not present, omit)*
- **[Sub-brand 2]** (`{colors.sub-brand-2}` — #xxxxxx): [context]. *(if not present, omit)*

### Surface
- **Canvas** (`{colors.canvas}` — #xxxxxx): Default page background for every public page. [Note if dark mode exists.]
- **Surface Soft** (`{colors.surface-soft}` — #xxxxxx): Lightest fill — disabled fields, hover backgrounds, filter bands.
- **Surface Strong** (`{colors.surface-strong}` — #xxxxxx): Heavier fill — icon button surfaces, secondary UI chrome.

### Hairlines & Borders
- **Hairline** (`{colors.hairline}` — #xxxxxx): Default 1px border — dividers, table separators, card borders.
- **Hairline Soft** (`{colors.hairline-soft}` — #xxxxxx): Lighter divider for long-scroll editorial separators.
- **Border Strong** (`{colors.border-strong}` — #xxxxxx): Heavier stroke — focused inputs, disabled outline buttons.

### Text
- **Ink** (`{colors.ink}` — #xxxxxx): Dominant text color on light surfaces. Display headlines, body, nav links. [Note: never pure black / specific reason if interesting.]
- **Body** (`{colors.body}` — #xxxxxx): Secondary running-text color inside long-form copy.
- **Muted** (`{colors.muted}` — #xxxxxx): Sub-titles, inactive tab labels, footer sub-labels, "View all" links.
- **Muted Soft** (`{colors.muted-soft}` — #xxxxxx): Disabled link text. Used sparingly.
- **On Primary** (`{colors.on-primary}` — #xxxxxx): Text color on top of the primary accent (usually white).

### Semantic
- **Error** (`{colors.error}` — #xxxxxx): Inline form validation error text.
- **Success** (`{colors.success}` — #xxxxxx): Success states. *(omit if not present)*
- **Warning** (`{colors.warning}` — #xxxxxx): Warning states. *(omit if not present)*
- **Link** (`{colors.link}` — #xxxxxx): Inline links in legal or help copy. *(omit if same as primary)*

### Scrim
- **Scrim** (`{colors.scrim}` — #000000 at [X]% opacity): Modal backdrop tone — date pickers, dialogs, drawers.


## Typography

### Font Family
The system runs **[Font Name]** for [everything / headings / body]. Fallbacks: `[font-1], [font-2], [system-stack], sans-serif`. [Is it a custom/licensed font? Google Font? What is the closest open-source substitute?]

[Note if there is a separate display family or monospace family.]

### Hierarchy

| Token | Size | Weight | Line Height | Letter Spacing | Use |
|---|---|---|---|---|---|
| `{typography.display-xl}` | Xpx | NNN | N.NN | Npx | [Hero headline] |
| `{typography.display-lg}` | Xpx | NNN | N.NN | Npx | [Page h1] |
| `{typography.display-md}` | Xpx | NNN | N.NN | Npx | [Section heads] |
| `{typography.display-sm}` | Xpx | NNN | N.NN | Npx | [Sub-section titles] |
| `{typography.title-md}` | Xpx | NNN | N.NN | Npx | [Card titles] |
| `{typography.title-sm}` | Xpx | NNN | N.NN | Npx | [UI labels] |
| `{typography.body-md}` | Xpx | NNN | N.NN | Npx | [Default body text] |
| `{typography.body-sm}` | Xpx | NNN | N.NN | Npx | [Card meta, captions] |
| `{typography.caption}` | Xpx | NNN | N.NN | Npx | [Field labels] |
| `{typography.caption-sm}` | Xpx | NNN | N.NN | Npx | [Legal line, footer] |
| `{typography.badge}` | Xpx | NNN | N.NN | Npx | [Badge text] |
| `{typography.button-md}` | Xpx | NNN | N.NN | Npx | [Primary CTA labels] |
| `{typography.button-sm}` | Xpx | NNN | N.NN | Npx | [Small button labels] |
| `{typography.nav-link}` | Xpx | NNN | N.NN | Npx | [Top nav labels] |

*Add or remove rows as needed — only document distinct combinations actually found on the site.*

### Principles
[2–3 sentences on the typographic philosophy: are weights restrained or bold? Does photography/imagery carry hierarchy instead of type? Any notable quirk (e.g., star ratings in ink not gold, single loud typographic moment)?]

### Note on Font Substitutes
[If the primary font is custom/licensed: recommend the closest open-source substitute and any adjustment needed.]


## Layout

### Spacing System
- **Base unit:** [4px / 8px / X]px [with Y]px micro-step if present].
- **Tokens:** `{spacing.xxs}` Xpx · `{spacing.xs}` Xpx · `{spacing.sm}` Xpx · `{spacing.md}` Xpx · `{spacing.base}` Xpx · `{spacing.lg}` Xpx · `{spacing.xl}` Xpx · `{spacing.xxl}` Xpx · `{spacing.section}` Xpx.
- **Section padding (vertical):** `{spacing.section}` ([X]px) for major page bands.
- **Card internal padding:** [describe padding inside cards, modals, etc.]
- **Gutters:** [between-card gap] between cards; [column gutter] inside column layouts.

### Grid & Container
- **Max content width:** ~[X]px centered on [main / editorial / listing] pages.
- **[Grid name]:** [X]-column grid at desktop. [Describe what's in each cell.]
- **[Layout name]:** [X]-column with [left %] and [right %].
- **Footer:** [X]-column at desktop, collapsing to 1-column on mobile.

### Whitespace Philosophy
[1–2 sentences: dense marketplace or airy editorial? How does section padding contrast with card-to-card gaps? What does this communicate about the product?]


## Elevation

The system has [one / two / three] shadow tier(s) plus the flat baseline.

- **Flat (no shadow):** [List surfaces that are always flat — body, hero, footer, etc.] — [X]% of all surfaces.
- **[Tier 1 — Card Float / Hover]:** `box-shadow: [exact value]` — applied to [cards on hover, dropdowns, search bar, etc.].
- **[Tier 2 — Modal / Sheet]:** `box-shadow: [value]` — used on [dialogs, bottom sheets, etc.]. *(omit if not present)*
- **Modal scrim:** `{colors.scrim}` at [X]% opacity — global modal backdrop.

[Note the philosophy: does depth come from shadows, from photography, from rounded-corner clipping, or from surface color contrast?]


## Components

### Buttons

**`button-primary`** — [Fill color], [text color], [radius]px radius, [padding], [height]px height, weight [N]. Used for: [list primary CTAs].

**`button-primary-active`** — Press state. Background: `{colors.primary-active}`. [Describe any transform/shadow change.]

**`button-primary-disabled`** — [Disabled fill] with [text color]. Cursor not-allowed.

**`button-secondary`** — [Fill], [text color], [border]. Used for [Cancel, Save, etc.].

**`button-tertiary`** — Plain [text color], no surface, no border. Underlined on hover. Used for [Show more, modal close, etc.].

*Add additional button variants (pill, icon-only, etc.) if present.*

### [Signature Component — Search Bar / Hero CTA / etc.]

**`[component-name]`** — [Describe the signature UI element unique to this brand: shape, colors, internal structure, dimensions.]

### Top Navigation

**`top-nav`** — [Surface color], [height]px height, [border]. [Describe the three zones: logo / center nav / right utilities.]

**`[nav-item-active]`** — [Describe active state indicator: underline? background? color change?]

**`[nav-item-inactive]`** — [Describe inactive state.]

### Content Cards

**`[card-name]`** — [Describe the primary content card: is it photo-first? aspect ratio? corner radius? what meta appears beneath? hover state?]

**`[badge/tag]`** — [Floating badge or tag component: shape, size, font, color.]

### Forms

**`text-input`** — [Surface], [border], [radius], [height], [padding]. Stacked label above. Focus state: [describe border/glow change].

### Footer

**`footer`** — [Surface], [padding], [column layout]. [Describe column structure.]

**`legal-band`** — [Describe the legal strip: copyright, language/currency pickers, social icons.]

*Add any other components found: date pickers, modals, tooltips, breadcrumbs, tabs, etc.*


## Responsive Behavior

| Name | Width | Key Changes |
|---|---|---|
| Mobile | < [X]px | [Nav collapse, card reflow, sticky elements, search overlay, etc.] |
| Tablet | [X]–[Y]px | [Partial nav, card count, sidebar behavior] |
| Desktop | [Y]–[Z]px | [Full nav, full grid, sticky rails] |
| Wide | > [Z]px | [Content cap, gutter absorption] |

### Touch Targets
- Primary CTAs: [X]×[Y]px.
- [Most-tapped element]: [X]×[Y]px.
- [Note any elements below WCAG AA 44×44px minimum.]

### Collapsing Strategy
- [Describe how nav collapses: hamburger, sheet, drawer…]
- [Describe how the primary content grid reflows: column drops vs. horizontal scroll]
- [Describe any sticky element behavior changes between mobile and desktop]


## Known Gaps

- **Hover state colors:** [describe what hover states were visible vs. not visible in static HTML]
- **Loading states / skeleton screens:** not visible on the extracted surfaces.
- **[Any interactive component]:** [describe what would require JS execution to observe]
- **[Anything requiring auth]:** not analyzed — no login flows were performed.
- **[Any sub-system]:** [describe if a sub-brand or sub-domain has a separate system not captured]
```
