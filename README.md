# Domoticz Nightglass Theme

A clean, flat dark/light theme for the latest Domoticz, with powerful keyboard shortcuts and real-time features.

[![Latest release](https://img.shields.io/github/v/release/galadril/Domoticz-Nightglass-Theme)](https://github.com/galadril/Domoticz-Nightglass-Theme/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/galadril/Domoticz-Nightglass-Theme/ci.yml?branch=development&label=CI)](https://github.com/galadril/Domoticz-Nightglass-Theme/actions/workflows/ci.yml)
[![Last commit](https://img.shields.io/github/last-commit/galadril/Domoticz-Nightglass-Theme/development)](https://github.com/galadril/Domoticz-Nightglass-Theme/commits/development)
[![Open issues](https://img.shields.io/github/issues/galadril/Domoticz-Nightglass-Theme)](https://github.com/galadril/Domoticz-Nightglass-Theme/issues)
[![Stars](https://img.shields.io/github/stars/galadril/Domoticz-Nightglass-Theme?style=flat)](https://github.com/galadril/Domoticz-Nightglass-Theme/stargazers)
![Domoticz](https://img.shields.io/badge/Domoticz-latest-blue)

**[Documentation →](https://galadril.github.io/Domoticz-Nightglass-Theme)**

---

## ✨ Highlight Features

### 🎨 Visual Design & Customization
- **16 Built-in Theme Presets** - One-click themes including Nightglass (default), Emerald Forest, Solar Flare, Arctic Ice, Violet Nebula, Rose Gold, Monochrome, Crimson Ember, Matrix, Cyberpunk, Dracula, Solarized, Synthwave, Nord, Hacker, and Ocean Depth
- **Extensive Theme Customization** - Live color picker for accent, danger, warning, success, backgrounds, surfaces, borders, and text colors
- **Dual Mode Color Control** - Separate customization for dark and light modes
- **Per-Device Icon Overrides** - Assign any Font Awesome icon & custom on/off colors to individual devices
- **Import/Export Settings** - Save and share your custom themes as JSON files
- **Cloud Sync** - Settings automatically sync across all your browsers via Domoticz database
- **Professional Typography** - Clean text hierarchy with primary, secondary, and muted levels
- **Flat Layered Surfaces** - Solid panels, solid scrims and modest shadows: no blur, gradients or glow

### ⚡ Smart Features
- **Font Awesome Icon System** - Automatic PNG-to-FontAwesome 7 icon replacement with intelligent fallbacks
- **Live WebSocket Updates** - Real-time card updates without page refresh using Angular's device_update events
- **Sparkline Charts** - Inline SVG micro-charts showing day trends for sensors (temp, counter, rain, wind, etc.)
- **Command Palette** - Spotlight-style `Ctrl+K` interface for instant device control with fuzzy search and recent devices
- **Device Search** - Quick `/` search with fuzzy filtering and keyboard navigation
- **Keyboard Navigation** - Press `1-9` to jump between Dashboard, Switches, Scenes, Temp, Weather, Utility, Cameras, Log, Setup
- **Live Timestamps** - Auto-formatted "today 3:45pm" / "Jan 15, 2:30pm" timestamps that update in real-time
- **Enhanced Cards** - Big text mode, moon phase display, tilt/temp indicators, tinted icon cell with an inset ring and flash effects for state changes
- **Attention Center** - Press `A` for one panel of low batteries, offline devices and timers to check, with snooze
- **Dashboard Wizard** - A wand button in the Dynamic Dashboard edit toolbar builds a dashboard from your devices, shows an editable preview, and saves it (see [Dashboard Wizard](#-dashboard-wizard)). Toggle under Settings > Dynamic Dashboard
- **Modern UI** - Redesigned modals, popups, and toast notifications
- **Ace Editor Theming** - Themed code editor with persistent theme selection
- **Highcharts Integration** - Beautiful chart themes that match your color scheme

---

## 🪄 Dashboard Wizard

Open a dashboard in Dynamic Dashboard edit mode and press the wand button in the toolbar.

- **Templates** - Overview, Lights per room, Energy, Temperature, Weather, Wall panel, System, Insights and Custom.
- **Options** - Density (Comfortable or Dense; the wall panel is always comfortable), compact tiles, section headers, the room panel (in the page, or large or all rooms as a side panel, left or right, 6 or 8 columns wide), a hero row for the templates that have one (Overview, Temperature; the Wall panel always has it), summary lists, a period for the chart templates (day, week, month, year) and a widget limit (24 to 48) and the order in rooms (most used first, the default: favourites, then recently switched devices and scenes, devices that timed out last; or by name).
- **Custom** - Two extra steps: **Widgets** (pick the widget types) and **Devices** (pick what each one shows). You can start empty or from any other template's layout ("Start from").
- **Editable preview** - Drag a widget to move it, drag its corner to resize. With the keyboard: arrows move, Shift+arrows resize, Delete or Backspace removes a widget, Ctrl+Z undoes, Ctrl+Shift+Z (or Ctrl+Y) redoes. The edit bar has Undo, Redo, **Tidy up** (widgets rise into the gaps; it only runs when you press it) and Start over. Your edits are kept until you change the choices, and closing with edits asks twice.
- **One dashboard per room** - For Overview and Lights, tick it on the Rooms step to get one dashboard per selected room (at most 12; rooms with fewer than 2 widgets are skipped). Each is saved as a new dashboard; there is no undo for the batch, delete unwanted ones from the Dynamic Dashboard menu. Wizard-saved dashboards carry a small `ngWizard` note about the settings they came from.
- **Phone target** - The Options step can pack the dashboard for a phone: one or two widgets per row on a 600 px design width (saved as `designWidth`, which Dynamic Dashboard zooms to fit a narrower screen), no room side panel. Not for the wall panel.
- **Saving** - **Save as new dashboard** (never your default) or **Replace current dashboard** (after a confirm; the old layout is kept for **Undo** for this browser session and for download). **Save and edit** and **Replace and edit** do the same and then open the result in the Dynamic Dashboard editor. **Download JSON** saves an import file instead. The wizard never deletes a dashboard or changes your default.

---

## ⌨️ Keyboard Shortcuts

### Quick Navigation (Number Keys)
Press **1-9** (when not typing) to instantly jump to sections:

| Key | Section |
|-----|---------|
| `1` | Dashboard |
| `2` | Switches |
| `3` | Scenes |
| `4` | Temperature |
| `5` | Weather |
| `6` | Utility |
| `7` | Cameras |
| `8` | Log |
| `9` | Setup |

### Page Filter (`/` Key)
Quick filter to find devices **on the current page only**:
- **`/`** → Open page filter overlay
- **`↑` `↓`** → Navigate filtered results
- **`Enter`** → Scroll to device (with highlight flash)
- **`Esc`** → Close filter

**Use this when:** You're already on the right page (e.g., Switches) and want to quickly find a specific device among many.

### Command Palette (`Ctrl+K` - Global Search & Control)
Press **`Ctrl+K`** (or **`⌘K`** on Mac) from anywhere to open the command palette:

- **`Ctrl+K`** / **`⌘K`** → Open/close palette
- **`↑` `↓`** → Navigate devices
- **`Enter`** → Toggle device on/off (or expand dimmer slider)
- **`Shift+Enter`** → Navigate to device's page (scrolls & highlights device)
- **Arrow button** → Jump to device page
- **`Esc`** → Close palette

#### Command Palette Features:
- **Global search** - Search all devices across all pages from anywhere
- **Fuzzy search** - Type partial names (e.g., "lvng lght" finds "Living Room Light")
- **Favorites first** - Shows favorite devices (⭐) by default, or recently changed if no favorites set
- **Live state display** - Current on/off/level/temp status with color coding
- **Direct control** - Toggle switches without leaving your current page
- **Dimmer controls** - Inline slider for brightness adjustment (0-100%)
- **Quick navigation** - Click arrow button or Shift+Enter to go to device page
- **Smart routing** - Automatically navigates to the correct page for each device type

**Use this when:** You want to control any device from anywhere, or search globally across all your devices.

**Example workflow:**
1. Press `Ctrl+K` anywhere
2. Type "bed" → find "Bedroom Light"  
3. Press `Enter` → toggle on/off instantly
4. Type "liv" → find "Living Room Dimmer"
5. Press `Enter` → adjust brightness with slider
6. Press `Shift+Enter` → jump to device page (scrolls to it)
7. Press `3` → jump to Scenes section
8. Press `/` → filter devices on current page only

It's **Spotlight/Alfred for your smart home!** 🚀

---

## 🎨 Theme Customization

Access the **Nightglass** settings tab in **Setup → Settings** to unlock extensive customization options:

### 🌈 16 Built-in Theme Presets
One-click themes with beautiful color palettes:

| Theme | Description |
|-------|-------------|
| **Nightglass** | Original dark theme — deep navy with cool blue accents |
| **Emerald Forest** | Lush greens on charcoal — nature-inspired |
| **Solar Flare** | Warm oranges and yellows — energetic sunrise |
| **Arctic Ice** | Cool blues and whites — crisp and clean |
| **Violet Nebula** | Purple and pink — cosmic elegance |
| **Rose Gold** | Sophisticated pinks and golds |
| **Monochrome** | Pure black and white — minimalist |
| **Crimson Ember** | Deep reds — bold and dramatic |
| **Matrix** | Classic green-on-black — hacker aesthetic |
| **Cyberpunk** | Neon pinks and blues — futuristic |
| **Dracula** | Popular purple theme — easy on the eyes |
| **Solarized** | Precision colors designed for readability |
| **Synthwave** | Retro 80s neon — nostalgic vibes |
| **Nord** | Arctic-inspired pastels — calm and minimal |
| **Hacker** | Terminal green — command-line inspired |
| **Ocean Depth** | Deep blues — underwater serenity |

### 🎨 Advanced Color Customization
Fine-tune every color with live preview:

- **Accent Colors** - Primary accent, danger, warning, success
- **Background & Surfaces** - Page background, navbar, cards, surfaces
- **Borders & Text** - Border colors and text hierarchy
- **Dual Mode Support** - Separate colors for dark and light modes
- **Recently Used Colors** - The last 5 colors you picked follow you into every
  picker in the theme - the settings panel, per-device icon overrides, the RGB /
  RGBWW light popup and Domoticz's own color fields (bar and gauge ranges,
  Dashboard 2.0 widget settings) - so matching two devices no longer means
  copying a hex code around
- **Recently Used Whites** - Color temperatures keep their own list of the last 5,
  shown beside the warmth bar in the light popup and on the device, scene, group
  and timer pages, labelled in kelvin - so setting the same 3200 K white across a
  row of WW lamps is one click each, and hues never crowd out whites

### ✨ Per-Device Icon Overrides
- Assign any Font Awesome 7 icon to individual devices
- Custom on/off colors per device
- Visual icon picker with search
- Perfect for personalizing your dashboard

### 📦 Extra Icon Libraries
- Install third-party icon sets in Domoticz itself, under **Setup → Custom Icons**
- Every installed library shows up in the Icon Studio automatically, grouped and searchable

### 💾 Import/Export & Sync
- **Export Settings** - Save your custom theme as a JSON file
- **Import Settings** - Load themes shared by the community
- **Cloud Sync** - Settings automatically sync across all browsers via Domoticz database
- **Local Storage Fallback** - Works even if API is unavailable

### 🔧 Other Settings
- **Sparkline toggle** - Enable/disable micro-charts on device cards
- **Big text mode** - Larger text for better readability
- **Show timestamps** - Display last update times on cards
- **Ace Editor theme** - Choose your preferred code editor theme

---

## 🚀 Installation

This theme is designed to sit alongside the default Domoticz theme.

### 1. Navigate to your Domoticz styles directory

```bash
cd <domoticz_dir>/www/styles/
```

### 2. Clone the theme into its own folder

```bash
git clone https://github.com/galadril/Domoticz-Nightglass-Theme.git nightglass
```

Or if you already cloned it earlier:

```bash
cd nightglass
git pull
```


### 3. Restart Domoticz
Restart Domoticz (only needed when installing the theme for the first time)

```bash
sudo systemctl restart domoticz
```

### 4. Activate in Domoticz

-   Go to **Setup → Settings → Interface**
    
-   Set theme to **Nightglass**
    

> The Nightglass theme overrides the Default theme — no separate theme selection needed.

---

## 📦 Install from release zip

Every release on the [Releases page](https://github.com/galadril/Domoticz-Nightglass-Theme/releases) ships a `nightglass-vX.Y.Z.zip`. It contains one top-level `nightglass/` folder, so extract it **inside** Domoticz's `www/styles/` directory:

```bash
cd <domoticz_dir>/www/styles/
unzip /path/to/nightglass-vX.Y.Z.zip     # creates www/styles/nightglass/
```

Then select **Nightglass** under **Setup → Settings → Interface**, as in step 4 above. To update, extract the newer zip over the same folder.

The zip holds `custom.css`, `custom.js`, `src/`, `themes/`, `images/`, the README and the LICENSE (when the repository has one).

**Browser caching.** The release stamps its version onto everything the theme loads itself (`src/js/*.js` and the `src/css/*` imports), so a browser fetches fresh files after an update. `custom.css` and `custom.js` themselves are requested by Domoticz, not by the theme, so the theme cannot cache-bust those two: after updating, hard-refresh once (Ctrl+F5) if you still see the old look.

---

## 🗑️ Uninstall

Select another theme under **Setup → Settings → Interface**, then delete the `nightglass/` folder from `<domoticz_dir>/www/styles/`. Settings stored by the theme stay in your Domoticz user settings and in the browser's local storage; they are harmless and are picked up again if you reinstall.

---

## 🧠 Notes

-   Font Awesome is already bundled with Domoticz (no setup required)

-   Easy to update via `git pull`

---

## ❤️ Contributing

Ideas, improvements, and feedback are always welcome.  
Feel free to open an issue or submit a PR on GitHub. See [CONTRIBUTING.md](CONTRIBUTING.md) for the conventions and checks.

Security problems: see [SECURITY.md](SECURITY.md).

---

## 💝 Donation

If you like to say thanks, you could always buy me a cup of coffee (/beer)!   
(Thanks!)  
[![PayPal donate button](https://img.shields.io/badge/paypal-donate-yellow.svg)](https://www.paypal.me/markheinis)
