---
version: alpha
name: Nightglass
description: A flat, layered-surface dark/light dashboard theme for the Domoticz home automation web interface. Deep navy surfaces stepped one tone at a time, solid scrims, and a vivid blue accent create a focused control-room feel that works day and night. No blur, no gradients, no glow.

colors:
  # Backgrounds & surfaces (dark mode defaults)
  background:                  "#1b1d25"
  surface:                     "#23252f"
  surface-dim:                 "#16181f"
  surface-bright:              "#33354a"
  surface-container-lowest:    "#16181f"
  surface-container-low:       "#1e2028"
  surface-container:           "#23252f"
  surface-container-high:      "#2a2b35"
  surface-container-highest:   "#2e3040"
  surface-variant:             "#2a2b35"

  # Text on surfaces
  on-surface:                  "#e2e4ed"
  on-surface-variant:          "#b0b3c6"
  inverse-surface:             "#e2e4ed"
  inverse-on-surface:          "#2a2b35"

  # Borders
  outline:                     "#3a3b47"
  outline-variant:             "#2e3040"
  surface-tint:                "#4e9af1"

  # Primary — interactive blue accent
  primary:                     "#4e9af1"
  # on-primary / on-secondary / on-error: dark-mode values of the --dz-on-accent /
  # -success / -danger tokens.  They are COMPUTED per fill (>= 4.5:1), not fixed white.
  on-primary:                  "#0f1117"
  primary-container:           "#2a3050"
  on-primary-container:        "#6db3f8"
  inverse-primary:             "#1d6bc8"
  primary-fixed:               "#6db3f8"
  primary-fixed-dim:           "#3d89e0"
  on-primary-fixed:            "#ffffff"
  on-primary-fixed-variant:    "#cfe3fd"

  # Secondary — success / on-state green
  secondary:                   "#4caf7d"
  on-secondary:                "#000000"
  secondary-container:         "#1d4a30"
  on-secondary-container:      "#6fcf97"
  secondary-fixed:             "#6fcf97"
  secondary-fixed-dim:         "#3d9e6c"
  on-secondary-fixed:          "#ffffff"
  on-secondary-fixed-variant:  "#b8f0d2"

  # Tertiary — warning amber
  tertiary:                    "#f0a832"
  on-tertiary:                 "#1b1d25"
  tertiary-container:          "#5a3d00"
  on-tertiary-container:       "#ffd080"
  tertiary-fixed:              "#ffd080"
  tertiary-fixed-dim:          "#d99528"
  on-tertiary-fixed:           "#1b1d25"
  on-tertiary-fixed-variant:   "#3a2800"

  # Error — timeout / danger red
  error:                       "#e05555"
  on-error:                    "#0f1117"
  error-container:             "#8b1a23"
  on-error-container:          "#ffb4ab"

  on-background:               "#e2e4ed"

typography:
  display-lg:
    fontFamily: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif
    fontSize: 2.5rem
    fontWeight: "700"
    lineHeight: 3rem
    letterSpacing: -0.02em

  headline-lg:
    fontFamily: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif
    fontSize: 1.5rem
    fontWeight: "600"
    lineHeight: 2rem
    letterSpacing: -0.01em

  headline-md:
    fontFamily: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif
    fontSize: 1.25rem
    fontWeight: "600"
    lineHeight: 1.75rem

  body-lg:
    fontFamily: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif
    fontSize: 1rem
    fontWeight: "400"
    lineHeight: 1.5rem

  body-md:
    fontFamily: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif
    fontSize: 0.9rem
    fontWeight: "400"
    lineHeight: 1.4rem

  label-lg:
    fontFamily: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif
    fontSize: 0.85rem
    fontWeight: "500"
    lineHeight: 1.25rem
    letterSpacing: 0.03em

  label-md:
    fontFamily: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif
    fontSize: 0.82rem
    fontWeight: "500"
    lineHeight: 1.2rem

  label-sm:
    fontFamily: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif
    fontSize: 0.75rem
    fontWeight: "400"
    lineHeight: 1rem
    letterSpacing: 0.01em

  device-value:
    fontFamily: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif
    fontSize: 140%
    fontWeight: "600"
    lineHeight: 1.3

  device-name:
    fontFamily: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif
    fontSize: 130%
    fontWeight: "500"
    lineHeight: 1.3

rounded:
  xs:   0.25rem
  sm:   0.375rem
  md:   0.5rem
  lg:   0.75rem
  xl:   1rem
  pill: 999px

spacing:
  unit:              4px
  sp-1:              4px
  sp-2:              8px
  sp-3:              12px
  sp-4:              16px
  sp-5:              24px
  sp-6:              32px
  card-gap:          12px
  card-padding:      8px
  section-margin:    24px
  modal-padding:     20px
  container-padding: 16px
  navbar-height:     54px

components:
  # Device cards — the core dashboard primitive
  device-card:
    backgroundColor: "{colors.surface-container}"
    textColor:       "{colors.on-surface}"
    rounded:         "{rounded.lg}"
    padding:         "{spacing.card-padding}"

  device-card-hover:
    backgroundColor: "{colors.surface-container-highest}"

  device-name-bar:
    backgroundColor: "{colors.surface-container-high}"
    textColor:       "{colors.on-surface}"
    typography:      "{typography.device-name}"

  device-name-bar-hover:
    backgroundColor: "{colors.surface-bright}"
    textColor:       "{colors.on-surface}"

  device-value:
    textColor:  "{colors.on-surface}"
    typography: "{typography.device-value}"

  device-timestamp:
    textColor:  "{colors.on-surface-variant}"
    typography: "{typography.label-sm}"

  # Buttons — Bootstrap .btn variants
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor:       "{colors.on-primary}"
    typography:      "{typography.label-md}"
    rounded:         "{rounded.md}"
    height:          36px
    padding:         0 16px

  button-primary-hover:
    backgroundColor: "{colors.primary-fixed-dim}"

  button-default:
    backgroundColor: "{colors.surface-container-high}"
    textColor:       "{colors.on-surface}"
    typography:      "{typography.label-md}"
    rounded:         "{rounded.md}"
    height:          36px
    padding:         0 14px

  button-default-hover:
    backgroundColor: "{colors.surface-bright}"

  button-danger:
    backgroundColor: "{colors.error}"
    textColor:       "{colors.on-error}"
    typography:      "{typography.label-md}"
    rounded:         "{rounded.md}"
    height:          36px
    padding:         0 14px

  # Small pill buttons (.btnsmall) — device option tabs
  button-small:
    backgroundColor: "{colors.surface-container}"
    textColor:       "{colors.on-surface}"
    typography:      "{typography.label-sm}"
    rounded:         "{rounded.pill}"
    padding:         2px 8px

  button-small-active:
    backgroundColor: "{colors.primary-container}"
    textColor:       "{colors.on-primary-container}"

  # Inputs
  input-field:
    backgroundColor: "{colors.surface-container-high}"
    textColor:       "{colors.on-surface}"
    typography:      "{typography.body-md}"
    rounded:         "{rounded.md}"
    padding:         8px 12px

  input-field-focus:
    backgroundColor: "{colors.surface-bright}"

  # Navbar
  navbar:
    backgroundColor: "{colors.surface-container}"
    textColor:       "{colors.on-surface}"
    typography:      "{typography.label-lg}"
    height:          54px

  # Modals
  modal:
    backgroundColor: "{colors.surface-container}"
    textColor:       "{colors.on-surface}"
    rounded:         "{rounded.md}"
    padding:         "{spacing.modal-padding}"

  modal-header:
    backgroundColor: "{colors.surface-container-high}"
    textColor:       "{colors.on-surface}"
    typography:      "{typography.headline-md}"

  # Plain solid cards (login, setup, about; Domoticz's .glass-card class)
  card-panel:
    backgroundColor: "{colors.surface}"
    textColor:       "{colors.on-surface}"
    rounded:         "{rounded.xl}"
    padding:         "{spacing.modal-padding}"

  # Data tables
  table-row-odd:
    backgroundColor: "{colors.surface-container}"
    textColor:       "{colors.on-surface}"

  table-row-even:
    backgroundColor: "{colors.surface-container-low}"
    textColor:       "{colors.on-surface}"

  table-row-hover:
    backgroundColor: "{colors.surface-bright}"
---

## Overview

Nightglass is a custom dark/light theme for the [Domoticz](https://www.domoticz.com/) home-automation web interface. It replaces the default visual style with a flat, layered control-room aesthetic: deep navy surfaces stepped one tone at a time, opaque panels with a 1px border and a modest solid shadow, Font Awesome icon replacements for all device imagery, and a vivid blue accent that carries all interactive meaning. There is one consistent system: no backdrop blur, no gradients, no glows.

The theme ships as a single `custom.css` and `custom.js` installed into Domoticz's `www/styles/` directory. The JS layer handles icon replacement, a dark/light mode toggle, sparkline micro-charts, a tinted-fill state frame on lit device icons, and a settings panel that persists configuration to the Domoticz database.

**Mood:** Focused, layered, calm precision. Night-shift friendly. Feels like a well-lit instrument panel: every surface is solid, every state is legible.

**Modes:** Full dark mode by default. Light mode activated by the `body.dz-light` class (toggled by a sun/moon navbar button); every token is overridden in light mode — it is a full peer, not an afterthought.

## Colors

The palette is cool blue-grey across all surface layers. A single warm accent (`primary: #4e9af1`) carries all interactive meaning — links, focus rings, active borders, and on-state icon color. Semantic colors (green success, amber warning, red error) are purposefully desaturated to remain readable at a glance without dominating.

Surface depth is achieved by stepping through `surface-container-*` levels, not by varying hue. Each level is exactly one visual step lighter than the last.

**Light mode** mirrors every token with an inverted palette (`#f0f2f5` background, `#1a1c24` text, accent `#1d6bc8`). The `primary` accent shifts toward a deeper blue on light backgrounds so white text on it reaches 5.3:1.

**Text on filled surfaces (`--dz-on-*` contract).** Every solid accent / danger / success / warning fill pairs with `--dz-on-accent`, `-danger`, `-success`, `-warning` (and `-hover` variants for the darker hover fills). The value is never assumed to be white: it is `#fff` when that reaches 4.5:1 on the fill, otherwise near-black `#0f1117`. Dark defaults use dark text on the light dark-mode accent; the light defaults use white on the deeper accent. For custom colours and presets, `applySettings()` in `search.js` computes the tokens with `pickOn()` from each mode's effective fill, and clamps `--dz-text-muted` / `--dz-text-faint` to 4.5:1 / 3:1 against the effective surfaces. The `on-primary` / `on-secondary` / `on-error` entries in the front matter are the dark-mode defaults of that contract.

**Semantic colours as text (`--dz-*-text` contract).** The bare `--dz-accent` / `-danger` / `-warning` / `-success` are fill colours; on a surface they do not reach 4.5:1 in every mode (light-mode warning is 3.5:1 on white). Anything that uses one of these hues as text, or as an icon that carries a label, uses `--dz-accent-text`, `--dz-danger-text`, `--dz-warning-text`, `--dz-success-text` instead. They are >= 4.5:1 on `--dz-surface`, `--dz-surface-2`, `--dz-bg` and on the 12-18% tint of their own base colour over surface / surface-2 (status chips, attention rows); dark mode keeps the base colour where it already passes and lightens it otherwise, light mode darkens it. `tests/contrast.test.js` enforces this; for custom accent / warning / danger / success colours `applySettings()` derives the tokens with `semanticText()` (nudges towards white or black until the ratios hold). Status is never carried by hue alone: chips also get a glyph (lock, triangle-exclamation, battery-quarter).

**Preset contrast thresholds** (`tests/contrast.test.js`, hard failures, every `themes/*.json` in dark and `*Light`): text >= 4.5:1 on bg, surface, page bg and the derived surface-3, with the soft / muted tiers >= 4.5 and faint >= 3 after the `textTiers()` clamp; accent / danger / warning / success >= 3:1 on bg, surface and page bg (WCAG 1.4.11 UI components; presets are written to >= 3.5 where a hue allows); `pickOn()` of each fill and its hover shade >= 4.5 (it falls back to pure black for mid-tone fills where neither white nor `#0f1117` reaches 4.5); the `--dz-*-text` tokens `semanticText()` derives >= 4.5. Every preset carries all 18 colour keys as strict `#rrggbb`.

**Hard-coded colours.** Colour literals outside `variables.css` are limited to attribute selectors that match Domoticz inline styles, the white ring of colour-picker cursors and preset swatches, the fixed cold / hot thermometer dots, white text on the fixed-dark overlay close button and the tour button's dark label; `tests/lint-css.test.js` counts them against `HEX_BASELINE` and fails on growth. Everything else is a token with a `body.dz-light` value (`--dz-sun-up` / `--dz-sun-down`, `--dz-widget-grid`, `--dz-widget-energy-*-rgb`, `--dz-knob`); rgba tints use `rgba(var(--dz-*-rgb), a)`.

**Status accent colours** (applied to the device card name bar, not text):

| State | Dark | Light |
|---|---|---|
| Normal | `surface-container-high` | `surface-container` |
| Protected | `primary-container` | `primary-fixed` |
| Timeout | `error` | `error` |
| Low battery | `tertiary` | `tertiary` |
| Disabled | `outline` | `outline-variant` |

## Typography

The theme uses the native OS system font stack exclusively. No web fonts are loaded — zero layout shift, zero latency, and text renders in the typeface the user's OS and browser already anti-aliases beautifully.

```
system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif
```

`-webkit-font-smoothing: antialiased` is set on `body` — essential on dark backgrounds where default subpixel rendering adds unwanted colour fringing.

Device value readings (`device-value`, 140% relative) are the visual focal point of each card. Device name bars (`device-name`, 130%) provide secondary identity. Supporting labels and timestamps recede using `on-surface-variant` color and `label-sm` size.

Numbers in live sensor readings benefit from `font-variant-numeric: tabular-nums` to prevent layout jitter on rapid updates.

## Layout

The Domoticz Bootstrap 2 grid is preserved intact. The theme adds spacing consistency and card-gap rhythm on top without altering column math.

**Spacing base unit:** 4px. All spacing values are multiples.

**Card grid:** `display: flex; flex-wrap: wrap` with `card-gap: 12px`. Cards have a minimum width (~140px) allowing 2 columns on mobile and 4–6 on desktop.

**Navbar:** Fixed height `54px`. Top bar (room selector, sun/rise times) sits directly beneath with no overlap.

**Z-index layers:**

| Layer | z-index | Elements |
|---|---|---|
| Base content | 0–9 | Cards, tables |
| Sticky chrome | 100 | Top bar, card footer |
| Dropdowns | 1000 | Navbar menus |
| Modals | 1050 | Dialog overlays |
| Settings panel | 1100 | `#ng-settings-panel` |
| Search overlay | 1200 | `#dz-search-overlay` |

## Elevation & Depth

Flat layered surfaces: depth comes from stepping through the opaque `surface-container-*` tones, a 1px `--dz-border`, and a modest solid shadow. Nothing is translucent-over-content and nothing is blurred.

| Level | Surface token | Shadow | Use |
|---|---|---|---|
| 0 — Sunken | `surface-container-low` / `surface-container-lowest` | none | Table rows, inset zones |
| 1 — Flat | `surface-container` (`--dz-surface`) | `0 2px 8px rgba(0,0,0,0.25)` | Device cards, dashboard widgets, navbar, status bar, login / about panels |
| 2 — Raised | `surface-container-high` (`--dz-surface-2`) | `0 4px 12px rgba(0,0,0,0.3)` | Dropdowns, tooltips, context menu, toasts |
| 3 — Floating | `--dz-surface` + 1px `--dz-border` | `0 8px 24px rgba(0,0,0,0.35)` | Modals, settings panel, command palette, search overlay |

**Scrims.** Everything that dims the page behind a dialog uses `rgba(var(--dz-scrim-rgb), alpha)` (alpha 0.6-0.72). `--dz-scrim-rgb` is a comma-separated triple (dark `8, 9, 13`, light `20, 22, 30`), so it works directly inside `rgba()`. No hard-coded black scrims.

**The no-blur / no-gradient / no-glow rules** (enforced by `tests/lint-css.test.js`):
- No `backdrop-filter` (or `-webkit-` twin) anywhere, in `src/css` or in CSS injected by JS.
- No gradients on cards, widgets, navbar, buttons, progress fills or sliders: fills are a single `var(--dz-accent)`. The only allowed `gradient(` is a decorative dot / snap grid in the dashboard editor, solid masks that use the padding-box trick, hard-stop two-colour range-input track splits, and the data-driven colour-range scale on device cards (Domoticz's own configured ranges). Each is marked `lint-allow-gradient`.
- No coloured glows: no `box-shadow` / `drop-shadow` / SVG blur in an accent, warning, danger or success colour (the lint fails any `filter:` with `blur(` and any `drop-shadow(0 0 ...)` that is not black / white / grey). Focus rings are `0 0 0 Npx` spreads with no blur. Lit device icons carry a tinted fill and a 1px inset ring (`--dz-icon-tint`), not a halo. The opt-in `dz-anim-glow` icon animation is a `filter: brightness()` pulse, not a shadow.
- No navbar stagger, hover ripple, dropdown-item stagger, or skeleton shimmer; hovering a nav item is a flat `--dz-sb-pill-hover` fill. Widgets fade in once (0.2s, no per-index delay). Skeletons are a flat fill with an opacity pulse under `prefers-reduced-motion: no-preference`.
- No `transition: all`; list the properties.

## Shapes

Corner radius increases with elevation, reflecting an organic tactile language where floating elements feel softer than grounded ones.

| Token | CSS variable | Value | Applied to |
|---|---|---|---|
| `rounded.xs` | `--dz-r-xs` | 4px | Tiny badges, key caps (`kbd`), hairline bars |
| `rounded.sm` | `--dz-r-sm` | 6px | Small chips and buttons, slider tracks |
| `rounded.md` | `--dz-r-md` | 8px | Buttons, inputs, selects, tiles, menus |
| `rounded.lg` | `--dz-r-lg` | 12px, also `--dz-widget-border-radius` | Device cards, `.grid-stack-item-content`, `#emain`, `.glass-card`, panels |
| `rounded.xl` | `--dz-r-xl` | 16px | Dialogs and modals, settings panel sections, toasts |
| `rounded.pill` | `--dz-r-pill` | 999px | Chips, filter pills, toggle switches, slider tracks, count badges |

Every card-like surface shares one radius: widget cards, Dynamic Dashboard widgets (`.dd-widget`, the grid-stack content box, the drop placeholder) and the energy dashboard all use `--dz-widget-border-radius` (= `--dz-r-lg`). `50%` stays for circles. A rule that sets a radius inside a padded/bordered card should use the next step down only when the nesting is visible.

## Scales

New CSS uses the tokens in `variables.css` (`:root`, mode independent), not literals. `tests/lint-css.test.js` counts the literals that remain (`RADIUS_BASELINE`, `FONT_BASELINE`) and fails when a count grows; lower the baseline when you migrate a rule. `events-editor.css` (Ace editor chrome) is the one file not migrated yet.

**Type**

| Token | Value | Typical use |
|---|---|---|
| `--dz-fs-xs` | 0.75rem (12px) | Timestamps, chips, helper text, table headers (the floor) |
| `--dz-fs-sm` | 0.8125rem (13px) | Secondary labels, buttons, dense rows |
| `--dz-fs-md` | 0.9375rem (15px) | Body text, inputs, card titles |
| `--dz-fs-lg` | 1.125rem (18px) | Section titles, sensor values |
| `--dz-fs-xl` | 1.5rem (24px) | Page and dialog headings |

Existing sizes were snapped to the nearest token only when within about 0.6px; the rest (for example `1rem`, `14px`, `0.875rem`, `1.25rem`, relative `em` sizes) stay literal.

**Spacing** (4px unit): `--dz-sp-1` 4px, `--dz-sp-2` 8px, `--dz-sp-3` 12px, `--dz-sp-4` 16px, `--dz-sp-5` 24px, `--dz-sp-6` 32px. The tokens exist for new rules; existing padding and margins are not migrated.

**Text floor.** No text is smaller than 12px (`--dz-fs-xs`). An icon-only glyph (never text) may go down to 11px, and only with a `lint-allow-small-font` comment on the same line or the line above; the lint test enforces both.

## Touch targets

On a coarse pointer (`@media (pointer: coarse)`) every control is at least 44 x 44 CSS px: buttons (`.btn`, `.btnsmall`, `.btn-modern`), top bar controls, navbar links, the bell and back-to-top buttons, room-filter pills, doctor buttons and the Dynamic Dashboard header buttons. Rows in data tables accept 40px. The block lives at the end of `doctor.css` (last imported, so it wins the cascade) and is additive: only `min-width` / `min-height`, which win over the earlier `height: Npx !important` rules.

Where growing a control would reflow a dense card (the `Log / Edit / Timers` chips, selector-switch buttons, the favourite star, the dimmer knob, the filter chip remove button), the visual stays small and an invisible `::after` (inset about -11px to -15px) widens only the hit area. `--topbar-h` is 40px on narrow screens (max-width 767px) and 44px on coarse pointers; everything inside `#topBar` sizes from that variable and the bar is in normal flow, so the content below moves down with it. The status bar keeps its own 44px mobile sizing.

The `touchSize` setting (Settings > Touch Target Size, class `html.ng-touch-compact`, also set early from the cached settings in `custom.js`) chooses between two sizes on coarse pointers. `comfortable` (default) is everything above: every control is at least 44px. `compact` takes controls back to their mouse sizes and keeps a 44px tap area with an invisible `::after` where there is room. Exceptions: the top bar controls (`#dz-tb-more-btn`, `#tbFiltSearch`, `.ng-rf-toggle-btn`, `.ng-dd-back-btn`, `#tbLinks a.btn`) stay small with no enlarged area because `#topBar` clips its overflow; the device container rows (44px line box), the connection banner buttons and the doctor `.ng-doc-btn` buttons keep their 44px rules in both modes. The compact rules sit last in `doctor.css`.

## Components

**Device cards** are the primary UI primitive. Each card contains a name bar (surface-container-high background), a content area (icon + value + status), and a pinned timestamp footer. Hover shifts both the card body and name bar one surface step lighter, and the name bar border flips to `primary` accent color. On-state icons sit in a tinted cell with a 1px inset ring in the icon colour (no glow). Optionally: 3D perspective tilt on mousemove (±3°), temperature-reactive hue accent, and sparkline SVG micro-charts.

**Icons** are Font Awesome solid/outline elements injected by JS to replace all `<img>` device images. Icon color is `primary` (on) or `on-surface-variant` (off). Size inherits from a CSS variable (`--ng-icon-scale`) so the user's icon-size setting works globally.

**Buttons** follow three systems inherited from Domoticz: Bootstrap `.btn*`, custom `.btnstyle*` (switches/scenes), and `.btnsmall` pills (device option tabs). All share the same visual language: surface-container-high fill, outline border, 8px radius (or `pill` for chips). Primary actions use `primary` fill. Hover lightens one surface step; active darkens slightly with an inset shadow.

**Navbar** uses a flat 2px sliding underline (`dz-nav-indicator`) that moves between nav items on hover and snaps to the active item on mouse-leave; hovered items get a flat `--dz-sb-pill-hover` fill. Collapse to hamburger below 768px.

**Plain panels** (login, setup wizard, about pages; Domoticz's `.glass-card` class, kept only because it is Domoticz's markup) are ordinary solid cards: opaque `surface` background, 1px border, the card radius token, no blur.

**Settings panel** (`#ng-settings-panel`) slides in from the right on the Domoticz Settings page. Sections use `rounded.xl` containers with `surface-container-high` backgrounds. Controls (color pickers, toggles, selects) are right-aligned; labels and descriptions are left-aligned; a `outline-variant` border separates each row.

**Dashboard wizard** (`.dzw-*`, `dashboard-wizard.css`) is a centred modal built from the same flat surfaces as the other dialogs: opaque `--dz-surface` panel, 1px `--dz-border`, scrim from `--dz-scrim-rgb`, step rail with a text label plus number (never colour alone), accent only on the primary button and the selected goal. The preview is a 24-column mini grid that mirrors the generated layout; mini tiles use scale tokens only. The save step is a radiogroup (new, replace, download); replacing the open dashboard asks for a confirm inside the panel (a `--dz-surface-2` block with the counts, Cancel focused first) and its action is the one danger button, filled `--dz-danger` with `--dz-on-danger` text. Its controls are in the touch block at the end of `doctor.css`.

**Dashboard wizard layout rules** (generator, `tests/dashboard-wizard.test.js` lint). The grid is 24 columns. Every row's column edges are all multiples of 6 (6/12/18) or all multiples of 4 (4/8/12/16, so 8/16 splits and the 4-column mixes beside a side panel). No row leaves 6 or more columns empty unless nothing can fill it. Section headers are one row high, at most one header per 6 content rows, and never over a single row of 3 widgets or fewer. Widget heights are 2, 3 or 4 rows (h5 and more only for lists, logs, rooms and the wall panel's big tiles), one height per row. Dense is never taller than comfortable (hero 2 against 3, charts and pairs 3 against 4, lists 4 against 5, rooms 4 against 8). The preview edit operations do not re-flow: only the widgets an edit overlaps, or the neighbour a nudge swaps with, move; "Tidy up" is the only action that compacts.

## Do's and Don'ts

### Do
- Use `--dz-*` CSS variable tokens for all color decisions — hardcoded hex values break the dark/light toggle
- Use Font Awesome `<i>` classes for all device icons — the JS replacement layer manages them; never add `<img>` tags back into card contexts
- Scope custom selectors to a specific container (`#holder .item`, `#maindiv .card`) rather than bare global selectors
- Update both dark (`:root`) and light (`body.dz-light`) token blocks whenever a new color role is introduced
- Respect `prefers-reduced-motion` — all keyframe animations and transitions have reduced-motion overrides
- Keep cards data-dense — this is a live dashboard, not a marketing page; every pixel should carry information or reinforce hierarchy

### Don't
- Don't use `!important` on variable-driven properties — it defeats the token contract; reserve `!important` only for overriding Domoticz's own legacy inline styles
- Don't use `backdrop-filter` anywhere — not on cards, panels, navbar or overlays. Overlays are solid scrims (`rgba(var(--dz-scrim-rgb), a)`); panels are opaque. `tests/lint-css.test.js` fails the build otherwise
- Don't add coloured glows (accent / status `box-shadow`, `drop-shadow`, SVG blur filters)
- Don't use a bare `--dz-danger` / `-warning` / `-success` / `-accent` as text colour; use the `--dz-*-text` token
- Don't override Bootstrap's `.row-fluid`, `.span*`, or `.container-fluid` globally — scope all layout overrides to specific parent containers
- Don't load web fonts — the system font stack is zero-latency and intentional
- Don't use gradients on cards, widgets, navbar, buttons, progress fills or the page background — use a flat token. Decorative grids and hard-stop track fills must carry a `lint-allow-gradient` marker
- Don't hardcode dark-only colours in shared component rules — always pair a `:root` override with a `body.dz-light` override
