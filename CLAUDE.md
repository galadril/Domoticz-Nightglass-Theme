# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**Nightglass** is a dark/light theme for [Domoticz](https://www.domoticz.com/), an open-source home automation server. It lives in its own folder, `www/styles/nightglass/` (git clone, or the release zip, which extracts a top-level `nightglass/` folder), and is selected under Setup > Settings > Interface.

There is no build system. `custom.css` and `custom.js` are small entry points that Domoticz loads; they pull in the real code from `src/css/` and `src/js/`. Edit the files in `src/`, not the entry points.

## Layout

```
custom.css      entry point: three Domoticz imports, then @import of every src/css/*.css
custom.js       entry point: THEME_VERSION, early dark/light class, loads src/js/* in order
src/css/        stylesheets (see below)
src/js/         modules (see below)
themes/         16 built-in colour presets (*.json), listed in PRESET_FILES in search.js
images/         ic_launcher.png (the logo path in core.js is 'styles/default/images/ic_launcher.png', unchanged)
tests/          node tests, run with: for t in tests/*.test.js; do node $t; done
docs/           the GitHub Pages site
.github/workflows/  ci.yml (checks) and release.yml (versioning + zip)
```

Files in this repo use CRLF in the working tree (the index stores LF, `core.autocrlf=true`). Keep a file's existing line endings when editing.

### `custom.css` and `src/css/`
`custom.css` imports, in cascade order: variables, base, layout, cards, controls, modals, tables, components, events-editor, animations, settings-panel, pages, features, tour, statusbar, doctor. Roughly: `variables.css` holds the colour tokens (`:root` dark, `body.dz-light` light); `base`/`layout` the resets, navbar and top bar; `cards` the device cards and the `.dz-card-footer` timestamp bar; `controls`/`modals`/`tables`/`components` the widgets; `events-editor`, `settings-panel`, `pages`, `tour`, `statusbar`, `doctor` the features of the same name; `features.css` the notification history panel, room filter bar and Attention Center panel; `animations.css` the keyframes, the card effects (tilt, temperature accent, staleness, sparklines, flash), the `/` search overlay and the reduced-motion overrides.

Dark colours live in `:root`, light overrides in `body.dz-light`. Always update both when changing a colour role. At run time the settings module overlays the user's colours through a generated `<style id="dz-ng-color-style">`.

### `custom.js` and `src/js/`
`custom.js` sets `var THEME_VERSION = '...';` (stamped by the release workflow; keep that exact line format), adds `body.dz-light` early from `localStorage['dz-theme-style']`, then appends one `<script async=false>` per module with `?v=THEME_VERSION`, so they execute in this order:

core, colors, icons, card-features, sparklines, search, icon-studio, device-detail, popups, inline-picker, toasts, icon-migrate, realtime, command-palette, notifications, attention-center, doctor, room-filter, statusbar, events-editor, dd-enhance, tour.

Each module is an IIFE; cross-module calls go through `window.*` globals, so order matters.

- `core.js`: shared helpers `ngEsc`, `ngSafeColor`, `ngSafeClass`, `ngCleanValue`, `ngSanitizeHtml`, `ngApiUrl`, `ngWhenAngular`; Ace theme persistence; `applyHighchartsTheme(isDark)`; logo; dark/light toggle (`dz-theme-style` = `dark|light|auto`); `ngLog`.
- `icons.js`: Font Awesome replacement for Domoticz PNG icons. `ICON_MAP` (navbar/menu), `DEVICE_MAP` (device type to `{icon, colorOn, colorOff}`), `WIND_ROTATION`, `parseDeviceSrc`, `resolveIcon`, `replaceImage`, burst scheduling, `window._dzScheduleBurst` and `window._dzExtraProcessors`.
- `card-features.js`: big text, timestamps and footer, moon phase, tilt, temperature accent, staleness, state flash. Lit device icons get a tinted icon cell with an inset ring (`--dz-icon-tint`), not an ambient glow.
- `sparklines.js`: sparkline micro-charts from the graph API.
- `search.js`: `/` search overlay and number-key navigation, submenu fix, the **settings module** (see below), colour picker, preset loader, per-device icon override dialog.
- `icon-studio.js`, `device-detail.js`, `icon-migrate.js`, `inline-picker.js`: icon picking and the one-shot move of per-device shapes into Domoticz's own Icon column.
- `popups.js`, `toasts.js`, `realtime.js`, `command-palette.js` (Ctrl+K), `notifications.js` (N), `attention-center.js` (A), `doctor.js`, `room-filter.js`, `statusbar.js`, `events-editor.js`, `dd-enhance.js` (Dynamic Dashboard), `tour.js`: the features of the same name.

Domoticz's frontend is AngularJS with jQuery; modules may use `$`, `angular` and `Highcharts` globals.

### Settings module (in `search.js`)
- Latest Domoticz only. Settings are stored through the per-user ThemeSettings API (`themesettings_get` / `themesettings_set`, theme name `Nightglass`) with a compare-and-swap token. There is no user-variable fallback and no migration from old `ngTheme_*` variables. If the API cannot be read or the session has no identity, settings live in localStorage only.
- `localStorage['ngThemeSettings']` is a full cache. It is applied synchronously when the module starts (first paint) and reconciled once the server copy arrives; the colour `<style>` is only rewritten when its text changes.
- Unsaved edits: `saveSetting` sets `localStorage['ngThemeSettingsDirty']`; on the next load that local copy wins over the server copy and the "unsaved changes" toast is shown again. The flag is cleared by a successful save or reset. `ngThemeSettingsLocalOnly` marks a session the server will not store for; its local copy always wins at load, whatever the server now holds. `ngThemeSettingsToken` is the concurrency token this browser last synced with: if unsaved edits survive a reload and the server's token has moved on, `_lastupdate` stays at the old token so the next Save hits the conflict prompt instead of silently overwriting the other browser's changes.
- `set()` / `setAndPersist()` called before the load finished are queued, mirrored into the cached settings so `get()` sees them, and replayed after the load.
- Everything read from storage or from `themes/*.json` is untrusted: `sanitizeSettings` (colour settings must be strict `#rrggbb`, `#rgb` is expanded), `sanitizePreset`, `presetColorUpdates`, `normHex`. Escape with `ngEsc`, validate colours with `ngSafeColor`/`normHex` and classes with `ngSafeClass` before they reach `innerHTML` or a `style` attribute. User presets are saved/deleted by read-modify-write on the RAW stored array; the sanitised view is for rendering only.
- To add a setting: add it to `DEFAULTS`, gate the feature on `window.dzNightglassSettings.get(key)`, and (if it is a collection) add it to `COLLECTION_FIELDS`. API: `get`, `set`, `setAndPersist`, `whenReady`, `reset`, plus device-override helpers.
- Pure helpers are exposed as `window._ngSettingsPure` for `tests/settings.test.js`.

### API URLs
`window.ngApiUrl(query)` (every module that calls `json.htm` goes through it, with a relative fallback when core.js is absent, as in the unit tests) returns `<domoticz root>json.htm?<query>`; the root is derived from the loaded script URL (everything before the last `/styles/`), so Domoticz under a URL prefix works. Use it for new Domoticz API calls. Older modules still use a relative `json.htm`.

## Key Conventions

- **Adding a device icon:** add an entry to `DEVICE_MAP` in `src/js/icons.js` (key is the filename stem, e.g. `"ChargingStation48"`; value `{ icon: "fa-solid fa-charging-station", colorOn: "#4e9af1", colorOff: "#6c757d" }`).
- **Adding a navbar/menu icon:** add an entry to `ICON_MAP` in `src/js/icons.js`.
- **Skip list:** images that must not be replaced are matched in `shouldSkip(src)` in `icons.js` (there is no `SKIP_PATTERNS` array any more).
- **Colour states:** device icons use `colorOn`/`colorOff`; `.dz-fa-device` handles layout, colour is applied inline by JS.
- **Extra processors:** register functions in `window._dzExtraProcessors` to run on every icon-replacement burst (route change, initial load, DOM-added nodes) and once per animation frame after a live device/scene update.
- **Waiting for Angular:** use `window.ngWhenAngular(cb, { name, delay, immediate, maxTries })` (core.js), never a hand-rolled `setTimeout` retry. It calls `cb($rootScope)` once the injector exists, retries with backoff up to 30 tries, logs once when it gives up, and catches a throwing `cb`.
- **Finding a card:** `window._dzFindCard(idx[, strict])` (icons.js) maps a device/scene idx to its card (`itemtable<idx>` inside `.itemBlock`; non-strict also tries `#<idx>`, `#domoticz_<idx>`, `[id$=_<idx>]`). Pass `strict` when you inject markup into the result.
- **Scheduling model (live updates):** `device_update` / `scene_update` do not start a burst. icons.js marks the card dirty (`window._dzMarkCardDirty(idx)`); one `requestAnimationFrame` pass runs `replaceIcons(card)` for the dirty cards, then the extra processors once. Nothing runs while `document.hidden` (the `visibilitychange` handler runs a full burst on return). A card that cannot be found schedules one debounced (120 ms) full pass instead. `scheduleBurst()` (5 timers + safety pass) is for route changes, initial load, DOM-added nodes and DataTables draws. Do not call `_dzScheduleBurst` from per-update code.
- **Sparklines:** everything is gated on `get('sparklines')` read lazily (`_dzSparklinesApply` is called from `applySettings`). History is fetched only for cards near the viewport (IntersectionObserver), at most 3 graph requests in flight, failed idx are cached in `sessionStorage` (`ngSparkFail`, 10 min), one init schedule per navigation, and one reading yields one point (ws append and the `#bigtext` observer are deduped).
- **Scale tokens:** use `var(--dz-r-xs|sm|md|lg|xl|pill)` for `border-radius`, `var(--dz-fs-xs|sm|md|lg|xl)` for `font-size` and `--dz-sp-1..6` (4px unit) for spacing (all in `:root` of `variables.css`, see DESIGN.md "Scales"). Cards, `.grid-stack-item-content`, `#emain`, `.glass-card` and `.dd-widget` all use `--dz-widget-border-radius` (= `--dz-r-lg`). Do not add literal `border-radius: Npx` or `font-size: N(px|rem|em)`.
- **Text floor:** nothing readable below 12px (`--dz-fs-xs`). Icon-only glyphs may go to 11px with a `lint-allow-small-font` comment (same line or line above).
- **Touch rule:** controls are at least 44px on `@media (pointer: coarse)` (40px in dense table rows). Add new controls to the touch block at the end of `src/css/doctor.css`; for dense cards keep the visual size and widen the hit area with an invisible `::after` instead. Size anything inside `#topBar` from `--topbar-h`.
- **Lint baselines:** `tests/lint-css.test.js` fails when the count of hex colours (`HEX_BASELINE`), literal radius px (`RADIUS_BASELINE`) or literal font-size lengths (`FONT_BASELINE`) grows, and when a font-size is below 12px without the marker. When you migrate literals to tokens, lower the baseline in the same change.
- **New module:** add the file to the `modules` array in `custom.js` at the right place in the order, and keep `node --check` clean.
- **New stylesheet:** add an `@import url("src/css/<name>.css");` line to `custom.css` (one per line, that exact shape: the release workflow stamps `?v=` onto it and fails if it cannot).
- **New preset:** add `themes/<name>.json` and list `<name>` in `PRESET_FILES` (search.js). CI fails if a listed file is missing.

## Checks and release

- Before committing: `node --check custom.js src/js/*.js` (run `node --check` per file) and `for t in tests/*.test.js; do node $t; done`. Tests load the real modules into a `vm` with a stubbed window/document, no browser needed.
- `.github/workflows/ci.yml` runs the syntax check, the tests, the preset-file check and a check that `src/css/*.css` and the `custom.css` imports match, on pushes to every branch except `main` and on PRs targeting `main` (same-repo PRs into other branches are already covered by the push run). It is also called by the release workflow.
- `.github/workflows/release.yml` runs on push to `main` (upstream repo only), serialised by a `release` concurrency group: validate, then compute the next version (`feat:`/`feature:` commit gives a minor bump, otherwise patch), rewrite `THEME_VERSION` in `custom.js` and stamp `?v=<version>` onto the `src/css/*` imports in `custom.css`, commit both, tag, and publish `nightglass-vX.Y.Z.zip` (top-level `nightglass/` folder with `custom.css`, `custom.js`, `src/`, `themes/`, `images/`, README, LICENSE if present).
- Domoticz requests `custom.css` and `custom.js` itself, so the theme cannot cache-bust those two files.
- Colour tokens (variables.css): `--dz-text-muted` is the lowest text tier (AA on every surface); `--dz-text-faint` is a NON-text tier (icons, dots, dividers) and must not be used for text. Text on solid semantic fills uses `--dz-on-accent/-danger/-success/-warning` (and `-hover` variants for the hover fills; never hard-code `#fff` on an accent fill, and use `--dz-text` on translucent accent tints). `applySettings()` in `search.js` writes them per mode via `pickOn()` from the effective colours, and clamps muted/faint text tiers against the surfaces; the default light accent is `#1d6bc8` so white reads on it. (`--dz-btn-on-color` / `--dz-btn-on-warning` are aliases, re-declared in `body.dz-light` because `var()` resolves where it is declared). `--dz-scrim-rgb` is the overlay scrim channel triple. Change a colour role in both `:root` and `body.dz-light`.
- Semantic colours used as text: use `--dz-accent-text/-danger-text/-warning-text/-success-text` (>= 4.5:1 on surface, surface-2, bg and on their 12-18% tints), never the bare `--dz-danger` etc. `applySettings()` derives them for custom colours via `semanticText()` (tested through `_ngSettingsPure`). Status chips pair the colour with a glyph, not hue alone.
- Flat design (enforced by `tests/lint-css.test.js`): no `backdrop-filter` (or `-webkit-` twin) anywhere, in `src/css` or in JS-injected CSS; no gradients (a decorative editor grid, a solid padding-box mask, a hard-stop range-input track split or the data-driven colour-range scale may stay, each marked `lint-allow-gradient` in a comment on the same line or the line directly above the `gradient(` line; JS exceptions are listed in the test); no coloured glow shadows (the lint fails `filter: blur(` and coloured `drop-shadow(0 0 ...)`); no `transition: all`; no navbar stagger / ripple / shimmer (`dzNavFadeIn`, `dzDropdownItemIn`, `ddSkeletonShimmer`, `animation-delay` in navbar rules). Overlays are `rgba(var(--dz-scrim-rgb), a)`; panels are opaque `var(--dz-surface)` / `-surface-2` with a 1px `var(--dz-border)` and a modest solid shadow. Domoticz's `.glass-card` class stays solid.
- `tests/contrast.test.js` enforces WCAG ratios for those tokens (including on-* vs fill and hover fills) in both modes. It also hard-fails every `themes/*.json` preset, dark and `*Light`: all 18 colour keys present as strict `#rrggbb`; text >= 4.5:1 on bg / surface / page bg / derived surface-3 (soft and muted tiers >= 4.5, faint >= 3 via `textTiers`); accent, danger, warning, success >= 3:1 on bg / surface / page bg (as text they use the runtime `--dz-*-text`, asserted >= 4.5); `pickOn()` of each colour and its hover shade >= 4.5. Colour literals outside `variables.css` are counted by `tests/lint-css.test.js` (`HEX_BASELINE`, currently 19, all justified in its header); new colours become tokens with both a `:root` and a `body.dz-light` value. Reduced motion: a global block at the end of `src/css/doctor.css` (last import; busy spinners `.fa-spin` / `.fa-pulse` / `.update-spin-icon` are exempt and keep turning slowly) and a keyboard focus ring in `base.css`; rules that set `outline: none` need their own visible `:focus-visible` / `:focus-within` indicator.
