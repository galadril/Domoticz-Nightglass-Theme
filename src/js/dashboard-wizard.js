/*
 *  Nightglass - src/js/dashboard-wizard.js
 *  Dashboard wizard: generates a Dynamic Dashboard (DD) layout from the user's
 *  devices, previews it, then saves it as a NEW dashboard, replaces the dashboard
 *  that is open (after a confirm, with a kept backup and Undo), or downloads it as
 *  import JSON. It never deletes or copies a dashboard and never makes one the
 *  default: a new dashboard is created with isDefault false, a replace passes the
 *  target's own isDefault through unchanged. Entry point: a wand button in .dd-toolbar.
 *
 *  Size units: widget registry sizes (minW, maxW, compactMinW) are in 12 column
 *  units; the layout has 24 columns, so the DD grid scales them by 24/12
 *  (ddGrid getDescConstraints: Math.max(1, Math.round(w * columns / 12))).
 *  Heights are not scaled. limitsFor() applies the same rule to the registry
 *  and to FALLBACK_LIMITS (which are stored in registry units).
 *
 *  Pure generator: window._ngDashWizardPure (tests/dashboard-wizard.test.js).
 */
(function () {
    'use strict';

    /* Bounded fetch (core.js ngFetch: aborts after ~15 s); plain fetch if core.js is absent. */
    function ngFetch(u, o) { return window.ngFetch ? window.ngFetch(u, o) : fetch(u, o); }

    var COLS = 24;
    var ROW_HEIGHT = 60;
    var HIDDEN_PLAN = '$Hidden Devices';
    var ROOM_CAP = 12;
    var ROOMS_MAX = 12, PER_ROOM_CAP = 24, DEFAULT_PREFIX = 'Nightglass \u2013 ';   /* one dashboard per room: at most 12 dashboards */
    var DEFAULT_CAP = 48, MIN_CAP = 24, MAX_CAP = 48;   /* MAX_CAP is a hard maximum for the whole dashboard */

    var GOALS = [
        { id: 'overview', label: 'Overview', icon: 'fa-table-columns',
          desc: 'Everything, grouped by room, with a hero row of clock, outdoor temperature, power and thermostat.' },
        { id: 'lights', label: 'Lights per room', icon: 'fa-lightbulb',
          desc: 'Lights, dimmers and scenes, room by room.' },
        { id: 'energy', label: 'Energy', icon: 'fa-bolt',
          desc: 'Power, gas and kWh meters, plus the energy dashboard.' },
        { id: 'temperature', label: 'Temperature', icon: 'fa-temperature-half',
          desc: 'Room temperatures and humidity, thermostats and setpoints, with temperature graphs. Outdoor sensors are in Weather.' },
        { id: 'weather', label: 'Weather', icon: 'fa-cloud-sun',
          desc: 'Outdoor temperature, wind, rain and pressure, sun and moon, and a forecast from Open-Meteo using your Domoticz location.' },
        { id: 'wallpanel', label: 'Wall panel', icon: 'fa-tablet-screen-button',
          desc: 'Large tiles without headers for a wall tablet: clock, weather, forecast, scenes, cameras, favourites.' },
        { id: 'system', label: 'System', icon: 'fa-server',
          desc: 'Domoticz status, low batteries, devices that stopped reporting, activity and the log.' },
        { id: 'insights', label: 'Insights', icon: 'fa-chart-line',
          desc: 'Charts to analyse: energy history, room temperatures and weather, over a period you pick.' },
        { id: 'custom', label: 'Custom', icon: 'fa-puzzle-piece',
          desc: 'Pick the widgets and devices yourself, starting empty or from a template.' }
    ];
    /* What each template is: rooms (grouped by room, step 1 needs a room), panel (room side panel), summary (summary
       lists), hero (hero row: the Hero checkbox applies; heroFixed: the template always has one, so the box is checked and locked; heroLabel: its text), built (sections come from a builder, not from rooms), post (sections after the rooms),
       period (period chips), forceComfortable / noHeaders (the wall panel), panelOff (no room panel unless asked for: the wall panel). One table feeds the option rules below. */
    var TEMPLATE_DEF = {
        overview:    { rooms: 1, panel: 1, summary: 1, hero: 1, heroLabel: 'Hero row: clock, outdoor temperature, power, thermostat' },
        lights:      { rooms: 1, panel: 1 },
        energy:      { built: 1 },
        temperature: { rooms: 1, summary: 1, post: 'graphs', period: 1, hero: 1, heroLabel: 'Hero row: thermostat and all-rooms chart' },
        weather:     { built: 1, period: 1 },
        wallpanel:   { built: 1, panel: 1, panelOff: 1, forceComfortable: 1, noHeaders: 1, hero: 1, heroFixed: 1, heroLabel: 'Hero row: clock, weather, forecast, power (always shown)' },
        system:      { built: 1 },
        insights:    { built: 1, period: 1 },
        custom:      { built: 1, panel: 1, period: 1, custom: 1 }
    };
    var TEMPLATES = Object.keys(TEMPLATE_DEF);
    /* 'climate' was the name of the Temperature goal; it only lives in memory, so it is just an alias */
    function templateId(t) { return t === 'climate' ? 'temperature' : t; }
    function defOf(goal) { return TEMPLATE_DEF[templateId(goal)] || TEMPLATE_DEF.overview; }
    var PERIODS = ['day', 'week', 'month', 'year'], DEFAULT_PERIOD = 'month';
    /* The period the user picks, as each chart widget names it (verified against the DD widget sources:
       energy-chart chartType shortlog|day|week|month|year|compare, custom-chart range day|week|month|year,
       temperature-graph chartType last24h|last7days|last_month|last_year|..., rain-chart chartType day|week|month|year,
       wind-chart chartType shortlog|week|direction|frequency|month|year). energy lists the chart types to show,
       the first one for every meter, the others for the main meter only. */
    var PERIOD_MAP = {
        energy: { day: ['day', 'week'], week: ['week', 'month'], month: ['month', 'year'], year: ['year'] },
        custom: { day: 'day', week: 'week', month: 'month', year: 'year' },
        temp:   { day: 'last24h', week: 'last7days', month: 'last_month', year: 'last_year' },
        rain:   { day: 'day', week: 'week', month: 'month', year: 'year' },
        wind:   { day: 'shortlog', week: 'week', month: 'month', year: 'year' },
        energyCompare: 'compare',
        windDirection: 'direction'
    };
    var ENERGY_TYPE_LABEL = { day: 'today', week: 'last 7 days', month: 'last month', year: 'last year', compare: 'year on year' };
    var INSIGHTS_METERS = 6, INSIGHTS_KPIS = 6, INSIGHTS_ROOMS = 3, INSIGHTS_OVERLAY = 10;

    /* Registry units (12 columns), the same numbers the widget descriptors use. */
    var FALLBACK_LIMITS = {
        'dz-device':        { minW: 2, compactMinW: 1, maxW: 6, minH: 2, maxH: 6 },
        'dz-scene':         { minW: 2, maxW: 6, minH: 2, maxH: 6 },
        'dz-room':          { minW: 3, maxW: 12, minH: 4, maxH: 20 },
        'text-note':        { minW: 2, maxW: 12, minH: 1, maxH: 12 },
        'clock':            { minW: 2, maxW: 6, minH: 1, maxH: 4 },
        'p1-electricity':   { minW: 2, maxW: 6, minH: 2, maxH: 4 },
        'gas-summary':      { minW: 2, maxW: 4, minH: 2, maxH: 3 },
        'kwh-summary':      { minW: 2, maxW: 4, minH: 2, maxH: 3 },
        'setpoint':         { minW: 2, maxW: 4, minH: 2, maxH: 4 },
        'combo-thermostat': { minW: 2, maxW: 4, minH: 2, maxH: 4 },
        'baro':             { minW: 2, maxW: 6, minH: 2, maxH: 4 },
        'energy-dashboard': { minW: 2, maxW: 12, minH: 2, maxH: 8 },
        'self-sufficiency': { minW: 3, maxW: 8, minH: 1, maxH: 4 },
        'battery-status':   { minW: 2, maxW: 6, minH: 2, maxH: 4 },
        'gauge':            { minW: 2, maxW: 4, minH: 3, maxH: 4 },
        'stat-counter':     { minW: 2, maxW: 4, minH: 1, maxH: 3 },
        'text-sensor':      { minW: 2, maxW: 12, minH: 1, maxH: 11 },
        'energy-chart':     { minW: 3, maxW: 12, minH: 2, maxH: 8 },
        'custom-chart':     { minW: 3, maxW: 12, minH: 2, maxH: 8 },
        'temperature-graph': { minW: 3, maxW: 12, minH: 2, maxH: 8 },
        'rain-chart':       { minW: 3, maxW: 12, minH: 2, maxH: 8 },
        'wind-chart':       { minW: 3, maxW: 12, minH: 2, maxH: 8 },
        'energy-weather':   { minW: 2, maxW: 4, minH: 2, maxH: 3 },
        'weather':          { minW: 1, maxW: 6, minH: 2, maxH: 4 },
        /* Dynamic Dashboard widgets the wizard also places (descriptor sizes, 12 column units; no maxH = open ended) */
        'dz-favorites':      { minW: 3, maxW: 12, minH: 4, maxH: 20 },
        'quick-actions':     { minW: 2, maxW: 12, minH: 2 },
        'quick-stat':        { minW: 2, maxW: 12, minH: 2, maxH: 8 },
        'water-summary':     { minW: 2, maxW: 4, minH: 2, maxH: 3 },
        'kwh-top-consumers': { minW: 2, maxW: 6, minH: 3, maxH: 10 },
        'weather-forecast':  { minW: 3, maxW: 12, minH: 2, maxH: 6 },
        'sun-info':          { minW: 1, maxW: 4, minH: 2, maxH: 3 },
        'moon-phase':        { minW: 1, maxW: 4, minH: 2, maxH: 4 },
        'camera-feed':       { minW: 2, maxW: 6, minH: 2, maxH: 6 },
        'dial':              { minW: 1, maxW: 4, minH: 2, maxH: 5 },
        'thermostat6':       { minW: 2, maxW: 6, minH: 2, maxH: 5 },
        'activity-log':      { minW: 2, maxW: 8, minH: 3, maxH: 12 },
        'domoticz-log':      { minW: 4, maxW: 12, minH: 3, maxH: 10 },
        'system-status':     { minW: 2, maxW: 6, minH: 2, maxH: 4 },
        'battery-monitor':   { minW: 2, maxW: 6, minH: 3, maxH: 10 },
        'timeout-monitor':   { minW: 2, maxW: 6, minH: 3, maxH: 10 },
        'google-calendar':   { minW: 3, maxW: 8, minH: 3, maxH: 8 },
        'rss-feed':          { minW: 3, maxW: 12, minH: 2, maxH: 10 },
        'html-widget':       { minW: 2, maxW: 12, minH: 2, maxH: 12 },
        'image-widget':      { minW: 2, maxW: 12, minH: 2, maxH: 12 },
        'iframe-embed':      { minW: 2, maxW: 12, minH: 2, maxH: 16 }
    };

    var RANK = { dimmer: 10, color: 10, selector: 11, blinds: 11, scene: 12, light: 15, trigger: 16,
                 combo: 20, setpoint: 21, thermostat6: 21, temp: 22, baro: 23, weather: 24,
                 p1: 30, gas: 31, dash: 32, kwh: 33, meter: 34, other: 40, room: 45 };
    var RANK_COMPACT = 50, RANK_WIDE = 60;

    /* ── small helpers ─────────────────────────────────────────────── */

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function escUi(s) { return (typeof window !== 'undefined' && window.ngEsc) ? window.ngEsc(s) : esc(s); }

    /* Section header text goes into a text-note, which DD renders as sanitised
       HTML: strip any markup first, then escape what is left. */
    function headerText(name, fallback) {
        var t = String(name == null ? '' : name).replace(/<[^>]*>/g, ' ').replace(/[<>]/g, ' ')
            .replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
        return t || fallback;
    }

    function fnv1a(str) {
        var h = 0x811c9dc5;
        for (var i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = Math.imul(h, 0x01000193) >>> 0;
        }
        return h >>> 0;
    }
    function makeId(parts, used) {
        var s = parts.join('|'), n = 0, id, b;
        do {
            b = fnv1a(n ? s + '|' + n : s).toString(36);
            while (b.length < 9) b = '0' + b;
            id = 'w-' + b;
            n++;
        } while (used[id]);
        used[id] = 1;
        return id;
    }

    function cmpIdx(a, b) {
        var x = +a, y = +b;
        if (isFinite(x) && isFinite(y) && x !== y) return x - y;
        return a < b ? -1 : (a > b ? 1 : 0);
    }
    function cmpItems(a, b) {
        return (a.rank - b.rank) || ((b.tier || 0) - (a.tier || 0)) || String(a.name).localeCompare(String(b.name)) ||
               cmpIdx(a.idx, b.idx) || (a.kind < b.kind ? -1 : (a.kind > b.kind ? 1 : 0));
    }
    /* Use tier (order: 'usage'): favourite +2; an actuator or scene switched within 24 h of the newest LastUpdate in the data +1,
       within 7 days +0.5 (sensors report readings, not switching, so they never count); a timed-out device -3. Pure: no Date.now. */
    var RE_STAMP = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)$/;
    var ACTUATOR_ROLES = { dimmer: 1, color: 1, selector: 1, blinds: 1, scene: 1, light: 1, trigger: 1 };
    var RE_SENSOR_SWITCH = /motion|contact|doorbell|dusk|smoke|x10secu/i;   /* not /door/: the Door Lock SwitchType is an actuator */
    function stampMs(v) {
        var m = typeof v === 'string' ? RE_STAMP.exec(v) : null;
        if (!m) return null;
        var t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
        return isFinite(t) ? t : null;
    }
    /* The "now" reference of the recency tiers: the newest LastUpdate, robust against outliers. With n stamps the newest
       floor(n/10) are candidates (so under 10 devices nothing is ever dropped); the reference is the newest stamp, unless
       that stamp is more than 1 day newer than the highest stamp outside the candidates (about the 90th percentile), in which
       case it is a future or skewed stamp and the 90th-percentile stamp is used. A genuinely fresh device stays the reference. */
    function newestRef(items) {
        var all = [];
        items.forEach(function (it) { var ms = stampMs(it.dev && it.dev.LastUpdate); if (ms != null) all.push(ms); });
        if (!all.length) return null;
        all.sort(function (a, b) { return a - b; });
        var top = all[all.length - 1], base = all[all.length - 1 - Math.floor(all.length / 10)];
        return top - base > 864e5 ? base : top;
    }
    function useTier(it, newest) {
        var d = it.dev, t = 0;
        if (!d) return 0;
        if (it.fav) t += 2;
        if (d.HaveTimeout === true) t -= 3;
        if (newest != null && ACTUATOR_ROLES[it.role] && !RE_SENSOR_SWITCH.test(String(d.SwitchType || '') + ' ' + String(d.SubType || ''))) {
            var ms = stampMs(d.LastUpdate);
            if (ms != null) {
                var age = newest - ms;
                if (age <= 864e5) t += 1; else if (age <= 6048e5) t += 0.5;
            }
        }
        return t;
    }
    function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

    /* ── limits ────────────────────────────────────────────────────── */

    function scaleW(w) { return Math.max(1, Math.round(w * COLS / 12)); }

    function limitsFor(type, compact, registry) {
        var d = null;
        if (registry && typeof registry.get === 'function') d = registry.get(type) || null;
        else d = FALLBACK_LIMITS[type] || null;
        if (!d) return null;
        var minW = scaleW(d.minW || 2);
        if (compact && d.compactMinW) minW = scaleW(d.compactMinW);
        var maxW = Math.max(minW, scaleW(d.maxW || 12));
        var minH = d.minH || 2;
        return { minW: Math.min(minW, COLS), maxW: Math.min(maxW, COLS),
                 minH: minH, maxH: Math.max(minH, d.maxH || 20) };
    }
    function hasType(type, registry) { return limitsFor(type, false, registry) !== null; }

    /* ── classification ────────────────────────────────────────────── */

    var ON_OFF_LIKE = /^(On\/Off|Push On Button|Push Off Button|Contact|Door Contact|Motion Sensor)$/i;
    var TRIGGER_LIKE = /^(Push On Button|Push Off Button|Contact|Door Contact|Motion Sensor)$/i;

    /* kwh-summary colour, derived (never asked): solar, export, gas or import */
    var RE_SOLAR = /solar|pv|zon|inverter/i, RE_EXPORT = /export|deliv|terug/i;
    function guessKwhToken(name) { return RE_SOLAR.test(String(name || '')) ? 'solar' : 'import'; }
    /* energy template only: a meter used as the grid meter and named like an export meter */
    function energyKwhToken(name) {
        var n = String(name || '');
        return RE_SOLAR.test(n) ? 'solar' : (RE_EXPORT.test(n) ? 'export' : 'import');
    }

    /* The device lists the Dynamic Dashboard pickers offer per widget (ddWidgetSettings.controller,
       field.deviceFilter), verified against Domoticz's own sources. A widget configured with a device
       its picker would reject shows nothing useful, so the energy template checks these first.
       gauge and stat-counter have no deviceFilter: any device. temp, wind, rain, baro, numeric and water mirror the
       same switch in ddWidgetSettings.controller (the Insights charts use them). */
    var DD_FILTER = {
        kwh: function (d) {
            var t = String(d.Type || ''), st = String(d.SubType || '');
            return (t === 'General' && st === 'kWh') || (t.indexOf('Meter') >= 0 && (d.SwitchTypeVal === 0 || d.SwitchTypeVal === 4));
        },
        gas: function (d) { return String(d.Type || '').indexOf('Meter') >= 0 && d.SwitchTypeVal === 1; },
        p1: function (d) { return d.Type === 'P1 Smart Meter'; },
        text: function (d) { return String(d.SubType || '') === 'Text'; },
        temp: function (d) { return String(d.Type || '').indexOf('Temp') >= 0; },
        wind: function (d) { return d.Type === 'Wind'; },
        rain: function (d) { return d.Type === 'Rain'; },
        baro: function (d) {
            var t = String(d.Type || ''), st = String(d.SubType || '');
            return typeof d.Barometer !== 'undefined' || t.indexOf('Baro') >= 0 || t === 'Barometer' || st.indexOf('Baro') >= 0;
        },
        numeric: function (d) {
            if (d.SwitchType && d.SwitchType !== '') return false;   /* switches and lights carry a SwitchType string */
            var t = String(d.Type || '');
            return t.indexOf('Lighting') < 0 && !/^(Light\/Switch|Color Switch|Blinds|RFY|Security)$/.test(t);
        },
        water: function (d) {
            var t = String(d.Type || ''), st = String(d.SubType || '');
            return d.SwitchTypeVal === 2 && (t.indexOf('Meter') >= 0 || (t === 'General' && (st === 'Counter Incremental' || st === 'Managed Counter')));
        },
        counter: function (d) {
            var t = String(d.Type || ''), st = String(d.SubType || '');
            return t.indexOf('Meter') >= 0 || t === 'Cube Electric' ||
                   (t === 'General' && (st === 'kWh' || st === 'Counter Incremental' || st === 'Managed Counter'));
        },
        setpoint: function (d) { return /^set ?point$/i.test(String(d.SubType || '')); },
        thermostat6: function (d) { return String(d.Type || '') === 'Thermostat 6'; },
        'switch': function (d) { return !!(d.SwitchType && String(d.SwitchType) !== ''); }
    };

    function classify(d) {
        d = d || {};
        var type = String(d.Type || ''), sub = String(d.SubType || ''), sw = String(d.SwitchType || '');
        var idx = String(d.idx);
        var out = { widget: 'dz-device', role: 'other', compact: false, wide: false, config: { deviceIdx: idx } };
        if (/^(Group|Scene)$/i.test(type)) {
            out.widget = 'dz-scene'; out.role = 'scene'; out.config = { sceneIdx: idx };
        } else if (type === 'Thermostat 6') {
            out.widget = 'thermostat6'; out.role = 'thermostat6';
        } else if (type === 'P1 Smart Meter' && sub === 'Energy') {
            out.widget = 'p1-electricity'; out.role = 'p1';
        } else if (type === 'P1 Smart Meter' && sub === 'Gas') {
            out.widget = 'gas-summary'; out.role = 'gas';
        } else if (type === 'Energy' || (type === 'General' && sub === 'kWh')) {
            /* kwh-summary reads Usage (Watt) and CounterToday (kWh); these two types carry both */
            out.widget = 'kwh-summary'; out.role = 'kwh';
            out.config = { deviceIdx: idx, colorToken: guessKwhToken(d.Name) };
        } else if (/^(Usage|RFXMeter|Current\/Energy|Current|Gas)$/.test(type)) {
            /* Usage (Watt only, no Usage/CounterToday fields), RFXMeter (counter) and the like: a normal device tile */
            out.role = 'meter'; out.compact = true;
        } else if (type === 'Setpoint' || sub === 'SetPoint') {
            out.widget = 'setpoint'; out.role = 'setpoint';
        } else if (type === 'Baro' || sub === 'Barometer') {
            out.widget = 'baro'; out.role = 'baro';
        } else if (/^Temp/.test(type) || /^Humidity/.test(type) || type === 'Heating') {
            out.role = 'temp'; out.compact = true;
        } else if (/^(Wind|Rain|UV|Lux)$/.test(type) || /^(Visibility|Solar Radiation)$/.test(sub)) {
            out.role = 'weather'; out.compact = true;
        } else if (type === 'Color Switch') {
            out.role = 'color';
        } else if (type === 'General' && /^(Text|Alert)$/.test(sub)) {
            out.role = 'text'; out.wide = true;
        } else if (sw) {
            if (sw === 'Dimmer') out.role = 'dimmer';
            else if (sw === 'Selector') out.role = 'selector';
            else if (/Blind|Venetian|Curtain|Shutter/i.test(sw)) out.role = 'blinds';
            else if (ON_OFF_LIKE.test(sw)) {
                out.role = TRIGGER_LIKE.test(sw) ? 'trigger' : 'light';
                out.compact = true;
            }
        }
        return out;
    }

    /* ── widget specs ──────────────────────────────────────────────── */

    /* One entry per widget type the wizard places. The selection model stays separate from the layout and is
       serialisable: { template, specs: [{ type, picks, config }] }, where config = spec.build(picks, o).
         ddCategory  the DD widget picker category
         band        the band the packer puts it in (see bandOf)
         needs       what the user must pick: none | device | devices | scenes | actions | camera | url | content
         filter      the DD_FILTER key of the device picker (null: any device, or nothing to pick)
         max         most picks one widget takes
         family      preview family (FAMILY); label: the TYPE_LABEL text; custom: offered in Custom mode
       build(picks, o) returns plain values only (idx are strings; nothing is escaped, the preview escapes labels).
       picks: device / camera idx strings; for 'actions' objects { kind, idx, label, hasStop?, hasLevel?, switchcmd? };
       for url / content one string. o: optional overrides (title, chartType, ...). */
    function pickIdx(p) { return String(p && typeof p === 'object' ? p.idx : p); }
    function pickList(picks) { return (Array.isArray(picks) ? picks : []).filter(function (p) { return p != null && p !== ''; }); }
    function devCfg(extra) {
        return function (picks, o) {
            var l = pickList(picks), c = l.length ? { deviceIdx: pickIdx(l[0]) } : {}, e = extra ? extra(o || {}) : {};
            Object.keys(e).forEach(function (k) { c[k] = e[k]; });
            return c;
        };
    }
    function constCfg(fn) { return function (picks, o) { return fn(o || {}); }; }
    function safeUrl(v) { var u = String(v == null ? '' : v).trim(); return /^https?:\/\/[^\s"'<>]+$/i.test(u) ? u : ''; }
    function urlCfg(key) {
        return function (picks) { var l = pickList(picks), u = l.length ? safeUrl(l[0]) : ''; var c = {}; if (u) c[key] = u; return c; };
    }
    var ACTION_ICON = { scene: 'fa-solid fa-play', group: 'fa-solid fa-toggle-on', security: 'fa-solid fa-shield-halved',
                        dimmer: 'fa-solid fa-power-off', 'switch': 'fa-solid fa-power-off' };
    var ACTION_KINDS = ['scene', 'group', 'security', 'selector', 'blind', 'dimmer', 'switch'];
    var STAT_CAP = 16, ACTIONS_LIST_FROM = 3;   /* the list layout (one line per action) from this many actions; fewer are buttons in a row */
    /* quick-actions is a small block: never wider than this (of 24 columns); packBands puts it at the end of a row of other content */
    var ACTIONS_MAX_W = 6;
    /* The height of the list layout: one line of about ACTIONS_LINE_PX per action plus the panel padding and the grid margin
       (ACTIONS_PAD_PX), in grid rows of ROW_HEIGHT + 8 (the margin). n actions need actionsRows(n) rows: 3 -> 3, 5 -> 3,
       7 -> 4, 12 -> 6, 16 -> 8; up to two actions are buttons in a row of 2. */
    var ACTIONS_LINE_PX = 32, ACTIONS_PAD_PX = 24;
    function actionsRows(n) {
        return n < ACTIONS_LIST_FROM ? 2 : Math.max(3, Math.ceil((n * ACTIONS_LINE_PX + ACTIONS_PAD_PX) / (ROW_HEIGHT + 8)));
    }
    /* the most actions a block of h rows holds in the list layout */
    function actionsFit(h) { return Math.max(0, Math.floor(((ROW_HEIGHT + 8) * h - ACTIONS_PAD_PX) / ACTIONS_LINE_PX)); }
    function actionItem(p) {
        var kind = String((p && (p.kind || p.type)) || '');
        if (ACTION_KINDS.indexOf(kind) < 0 || p.idx == null || p.idx === '') return null;
        var it = { type: kind, idx: String(p.idx), label: String(p.label == null ? '' : p.label) };
        if (kind === 'blind') { it.hasStop = !!p.hasStop; it.hasLevel = !!p.hasLevel; }
        else if (ACTION_ICON[kind]) it.icon = ACTION_ICON[kind];
        if (kind === 'switch' && p.switchcmd) it.switchcmd = String(p.switchcmd);
        return it;
    }
    function buildActions(picks, o) {
        var acts = pickList(picks).map(actionItem).filter(Boolean).slice(0, STAT_CAP), c = { actions: acts };
        if (acts.length >= ACTIONS_LIST_FROM || (o && o.layout)) c.layout = true;   /* a list needs the list layout */
        return c;
    }
    function buildStats(picks, o) {
        var c = { devices: pickList(picks).slice(0, STAT_CAP).map(function (p) { return { idx: pickIdx(p), label: '', icon: '' }; }) };
        if (o && o.layout) c.layout = true;
        return c;
    }
    function buildCustomChart(picks, o) {
        o = o || {};
        var c = { range: o.range || 'month', title: o.title || '', showLegend: true };
        pickList(picks).slice(0, INSIGHTS_OVERLAY).forEach(function (p, i) { c['device' + (i + 1)] = pickIdx(p); c['metric' + (i + 1)] = o.metric || 'te'; });
        return c;
    }
    /* the section header: small caps text (escaped here, the content is rendered as HTML) */
    function headerConfig(text) {
        return { content: '<span style="font-variant:small-caps;letter-spacing:.06em;font-weight:600">' + esc(text) + '</span>',
                 fontSize: 14, textAlign: 'left', verticalAlign: 'bottom', showDivider: true };
    }
    function titled(o, d) { return o.title != null ? String(o.title) : d; }
    var WIDGET_SPECS = [
        /* devices and rooms */
        { type: 'dz-device', ddCategory: 'devices', band: 'tile', needs: 'device', filter: null, max: 1, build: devCfg(), family: 'tile', label: 'Device', custom: true },
        { type: 'dz-scene', ddCategory: 'devices', band: 'tile', needs: 'scenes', filter: null, max: 1,
          build: function (picks) { var l = pickList(picks); return l.length ? { sceneIdx: pickIdx(l[0]) } : {}; }, family: 'scene', label: 'Scene', custom: true },
        { type: 'dz-room', ddCategory: 'devices', band: 'room', needs: 'plans', filter: null, max: 1,
          build: function (picks, o) {
              var l = pickList(picks), p = l.length ? pickIdx(l[0]) : (o && o.planIdx != null ? String(o.planIdx) : '');
              return p !== '' ? { planIdx: p } : {};
          }, family: 'room', label: 'Room', custom: true },
        { type: 'dz-favorites', ddCategory: 'devices', band: 'room', needs: 'none', filter: null, max: 1,
          build: constCfg(function (o) { return { filter: o.filter || '', planIdx: o.planIdx != null ? String(o.planIdx) : '', showTabs: o.showTabs !== false, title: titled(o, '') }; }),
          family: 'favorites', label: 'Favorites', custom: true },
        { type: 'quick-actions', ddCategory: 'devices', band: 'kpi', needs: 'actions', filter: 'switch', max: STAT_CAP, build: buildActions, family: 'actions', label: 'Actions', custom: true },
        { type: 'quick-stat', ddCategory: 'devices', band: 'list', needs: 'devices', filter: null, max: STAT_CAP, build: buildStats, family: 'statlist', label: 'Stat list', custom: true },
        { type: 'dial', ddCategory: 'devices', band: 'tile', needs: 'device', filter: null, max: 1, build: devCfg(), family: 'dial', label: 'Dial', custom: true },
        { type: 'text-note', ddCategory: 'info', band: 'header', needs: 'content', filter: null, max: 1,
          build: function (picks) { var l = pickList(picks); return l.length ? headerConfig(headerText(l[0], '')) : {}; },
          family: 'header', label: 'Section', custom: false },
        { type: 'clock', ddCategory: 'info', band: 'hero', needs: 'none', filter: null, max: 1, build: constCfg(function () { return {}; }), family: 'clock', label: 'Clock', custom: true },
        { type: 'gauge', ddCategory: 'devices', band: 'tile', needs: 'device', filter: null, max: 1,
          build: devCfg(function (o) { return { title: titled(o, ''), min: o.min != null ? o.min : 0, max: o.max != null ? o.max : 100, unit: o.unit || '' }; }), family: 'gauge', label: 'Gauge', custom: true },
        { type: 'stat-counter', ddCategory: 'devices', band: 'kpi', needs: 'device', filter: null, max: 1,
          build: devCfg(function (o) { return { label: o.label || '', showGraph: !!o.showGraph }; }), family: 'energy-stat', label: 'Counter', custom: true },
        { type: 'text-sensor', ddCategory: 'devices', band: 'text', needs: 'device', filter: 'text', max: 1, build: devCfg(function () { return { showTitle: true }; }), family: 'tile', label: 'Text', custom: true },
        /* energy */
        { type: 'p1-electricity', ddCategory: 'energy', band: 'kpi', needs: 'device', filter: 'p1', max: 1, build: devCfg(function () { return { showPrice: true }; }), family: 'energy-stat', label: 'Electricity', custom: true },
        { type: 'gas-summary', ddCategory: 'energy', band: 'kpi', needs: 'device', filter: 'gas', max: 1, build: devCfg(), family: 'energy-stat', label: 'Gas', custom: true },
        { type: 'kwh-summary', ddCategory: 'energy', band: 'kpi', needs: 'device', filter: 'kwh', max: 1,
          build: function (picks, o) { o = o || {}; return devCfg(function () { return { colorToken: o.colorToken || guessKwhToken(o.name) }; })(picks, o); }, family: 'energy-stat', label: 'Energy', custom: true },
        { type: 'water-summary', ddCategory: 'energy', band: 'kpi', needs: 'device', filter: 'water', max: 1, build: devCfg(), family: 'energy-stat', label: 'Water', custom: true },
        { type: 'kwh-top-consumers', ddCategory: 'energy', band: 'list', needs: 'none', filter: null, max: 1,
          build: constCfg(function (o) { return o.maxDevices > 0 ? { maxDevices: o.maxDevices | 0 } : {}; }), family: 'list', label: 'Top consumers', custom: true },
        { type: 'energy-dashboard', ddCategory: 'energy', band: 'feature', needs: 'none', filter: null, max: 1,
          build: constCfg(function (o) { return o.config || {}; }), family: 'energy-dash', label: 'Energy dashboard', custom: false },
        { type: 'self-sufficiency', ddCategory: 'energy', band: 'tile', needs: 'none', filter: null, max: 1, build: constCfg(function () { return { showGauge: true }; }), family: 'energy-dash', label: 'Self-sufficiency', custom: false },
        { type: 'battery-status', ddCategory: 'energy', band: 'tile', needs: 'none', filter: null, max: 1, build: constCfg(function () { return { useEnergyDashboard: true }; }), family: 'energy-dash', label: 'Battery', custom: false },
        { type: 'energy-weather', ddCategory: 'energy', band: 'kpi', needs: 'none', filter: null, max: 1, build: constCfg(function () { return { mode: 'heat' }; }), family: 'weather', label: 'Energy weather', custom: false },
        { type: 'energy-chart', ddCategory: 'energy', band: 'chart', needs: 'device', filter: 'counter', max: 1,
          build: devCfg(function (o) { return { chartType: o.chartType || 'day', title: titled(o, '') }; }), family: 'chart', label: 'Energy chart', custom: true },
        /* climate and weather */
        { type: 'setpoint', ddCategory: 'climate', band: 'tile', needs: 'device', filter: 'setpoint', max: 1, build: devCfg(), family: 'setpoint', label: 'Setpoint', custom: true },
        { type: 'combo-thermostat', ddCategory: 'climate', band: 'tile', needs: 'devices', filter: null, max: 2,
          build: function (picks) { var l = pickList(picks); return l.length > 1 ? { tempDeviceIdx: pickIdx(l[0]), setpointDeviceIdx: pickIdx(l[1]) } : {}; },
          slots: [{ label: 'Temperature', filter: 'temp', key: 'tempDeviceIdx' }, { label: 'Setpoint', filter: 'setpoint', key: 'setpointDeviceIdx' }],
          family: 'setpoint', label: 'Thermostat', custom: true },
        { type: 'thermostat6', ddCategory: 'climate', band: 'tile', needs: 'device', filter: 'thermostat6', max: 1, build: devCfg(), family: 'thermostat6', label: 'Thermostat 6', custom: true },
        { type: 'baro', ddCategory: 'climate', band: 'tile', needs: 'device', filter: 'baro', max: 1, build: devCfg(function (o) { return { showGraph: o.showGraph !== false }; }), family: 'chart', label: 'Barometer', custom: true },
        { type: 'temperature-graph', ddCategory: 'climate', band: 'chart', needs: 'device', filter: 'temp', max: 1,
          build: devCfg(function (o) { return { chartType: o.chartType || 'last_month', title: titled(o, '') }; }), family: 'chart', label: 'Temperature graph', custom: true },
        { type: 'rain-chart', ddCategory: 'climate', band: 'chart', needs: 'device', filter: 'rain', max: 1,
          build: devCfg(function (o) { return { chartType: o.chartType || 'month', title: titled(o, 'Rain') }; }), family: 'chart', label: 'Rain chart', custom: true },
        { type: 'wind-chart', ddCategory: 'climate', band: 'chart', needs: 'device', filter: 'wind', max: 1,
          build: devCfg(function (o) { return { chartType: o.chartType || 'month', title: titled(o, 'Wind') }; }), family: 'chart', label: 'Wind chart', custom: true },
        { type: 'custom-chart', ddCategory: 'climate', band: 'chart', needs: 'devices', filter: 'numeric', max: INSIGHTS_OVERLAY, build: buildCustomChart, family: 'chart', label: 'Chart', custom: true },
        /* picks are positional: temperature, wind, barometer (a missing one is left out); displayStyle compact | forecast */
        { type: 'weather', ddCategory: 'climate', band: 'tile', needs: 'device', filter: 'temp', max: 3,
          build: function (picks, o) {
              var l = Array.isArray(picks) ? picks : [], c = {};
              ['tempIdx', 'windIdx', 'baroIdx'].forEach(function (k, i) { if (l[i] != null && l[i] !== '') c[k] = pickIdx(l[i]); });
              c.displayStyle = o && o.displayStyle === 'forecast' ? 'forecast' : 'compact';
              return c;
          },
          slots: [{ label: 'Temperature', filter: 'temp', key: 'tempIdx' }, { label: 'Wind', filter: 'wind', key: 'windIdx', optional: true },
                  { label: 'Barometer', filter: 'baro', key: 'baroIdx', optional: true }],
          family: 'weather', label: 'Weather', custom: true },
        { type: 'weather-forecast', ddCategory: 'climate', band: 'chart', needs: 'none', filter: null, max: 1,
          build: constCfg(function (o) { return { days: clamp(o.days | 0 || 7, 1, 14) }; }), family: 'forecast', label: 'Forecast', custom: true },
        { type: 'sun-info', ddCategory: 'climate', band: 'kpi', needs: 'none', filter: null, max: 1, build: constCfg(function () { return {}; }), family: 'sunmoon', label: 'Sun', custom: true },
        { type: 'moon-phase', ddCategory: 'climate', band: 'tile', needs: 'none', filter: null, max: 1, build: constCfg(function () { return {}; }), family: 'sunmoon', label: 'Moon', custom: true },
        /* system and monitors */
        { type: 'camera-feed', ddCategory: 'info', band: 'chart', needs: 'camera', filter: null, max: 1,
          build: function (picks) { var l = pickList(picks); return l.length ? { cameraIdx: pickIdx(l[0]), refreshInterval: 5, showName: true } : {}; }, family: 'camera', label: 'Camera', custom: true },
        { type: 'activity-log', ddCategory: 'system', band: 'list', needs: 'none', filter: null, max: 1, build: constCfg(function (o) { return { maxItems: clamp(o.maxItems | 0 || 15, 5, 50) }; }), family: 'log', label: 'Activity', custom: true },
        { type: 'domoticz-log', ddCategory: 'system', band: 'list', needs: 'none', filter: null, max: 1, build: constCfg(function (o) { return { maxEntries: clamp(o.maxEntries | 0 || 50, 1, 200) }; }), family: 'log', label: 'Log', custom: true },
        { type: 'system-status', ddCategory: 'system', band: 'kpi', needs: 'none', filter: null, max: 1, build: constCfg(function () { return {}; }), family: 'monitor', label: 'System', custom: true },
        { type: 'battery-monitor', ddCategory: 'system', band: 'list', needs: 'none', filter: null, max: 1,
          build: constCfg(function (o) { return { threshold: clamp(o.threshold | 0 || 40, 1, 100), sortBy: o.sortBy === 'name' ? 'name' : 'level' }; }), family: 'monitor', label: 'Batteries', custom: true },
        { type: 'timeout-monitor', ddCategory: 'system', band: 'list', needs: 'none', filter: null, max: 1,
          build: constCfg(function (o) { return { sortBy: o.sortBy === 'name' ? 'name' : 'lastUpdate' }; }), family: 'monitor', label: 'Timeouts', custom: true },
        /* url and content widgets: empty config shows their own placeholder */
        { type: 'google-calendar', ddCategory: 'content', band: 'list', needs: 'url', filter: null, max: 1, build: urlCfg('calendarUrl'), family: 'url', label: 'Calendar', custom: true },
        { type: 'rss-feed', ddCategory: 'content', band: 'list', needs: 'url', filter: null, max: 1, build: urlCfg('feedUrl'), family: 'url', label: 'RSS feed', custom: true },
        /* build() yields {} on purpose (no raw HTML from the wizard); the unused spec fields (needs, max, custom) are for the upcoming Custom mode */
        { type: 'html-widget', ddCategory: 'content', band: 'chart', needs: 'content', filter: null, max: 1,
          build: function () { return {}; }, family: 'url', label: 'HTML', custom: true },
        { type: 'image-widget', ddCategory: 'content', band: 'tile', needs: 'url', filter: null, max: 1, build: urlCfg('url'), family: 'url', label: 'Image', custom: true },
        { type: 'iframe-embed', ddCategory: 'content', band: 'chart', needs: 'url', filter: null, max: 1, build: urlCfg('url'), family: 'url', label: 'Embed', custom: true }
    ];
    var SPEC_BY_TYPE = {};
    WIDGET_SPECS.forEach(function (sp) { SPEC_BY_TYPE[sp.type] = sp; });
    var SPEC_BAND_TYPES = { 'quick-stat': 1, 'kwh-top-consumers': 1, 'water-summary': 1, 'weather': 1, 'weather-forecast': 1, 'sun-info': 1, 'moon-phase': 1,
                            'camera-feed': 1, 'system-status': 1, 'battery-monitor': 1, 'timeout-monitor': 1, 'activity-log': 1, 'domoticz-log': 1,
                            'google-calendar': 1, 'rss-feed': 1, 'html-widget': 1, 'iframe-embed': 1, 'image-widget': 1 };

    /* ── names ─────────────────────────────────────────────────────── */

    function uniqueName(base, names) {
        var taken = {};
        (names || []).forEach(function (n) { taken[String(n).toLowerCase()] = 1; });
        if (!taken[String(base).toLowerCase()]) return base;
        for (var i = 2; i < 10000; i++) {
            var c = base + ' (' + i + ')';
            if (!taken[c.toLowerCase()]) return c;
        }
        return base + ' (' + Date.now() + ')';
    }
    function goalLabel(id) {
        for (var i = 0; i < GOALS.length; i++) if (GOALS[i].id === id) return GOALS[i].label;
        return GOALS[0].label;
    }
    function defaultName(goal, names) { return uniqueName('Nightglass – ' + goalLabel(goal), names); }

    /* ── input preparation ─────────────────────────────────────────── */

    function normaliseOpts(opts) {
        opts = opts || {};
        var cap = parseInt(opts.cap, 10);
        if (!isFinite(cap)) cap = DEFAULT_CAP;
        var template = TEMPLATES.indexOf(templateId(opts.template)) >= 0 ? templateId(opts.template) : 'overview';
        var def = TEMPLATE_DEF[template];
        var panelW = parseInt(opts.panelW, 10);
        /* the phone target: not for the wall panel (a fixed tablet screen) */
        var phone = opts.target === 'phone' && template !== 'wallpanel';
        return {
            template: template,
            target: phone ? 'phone' : 'desktop',
            period: PERIODS.indexOf(opts.period) >= 0 ? opts.period : DEFAULT_PERIOD,
            density: def.forceComfortable || opts.density === 'comfortable' ? 'comfortable' : 'dense',
            compact: opts.compact !== false,
            headers: !def.noHeaders && opts.headers !== false,
            hero: opts.hero !== false,
            summaryLists: opts.summaryLists !== false,
            cap: clamp(cap, MIN_CAP, MAX_CAP),
            /* per-room dashboards: a section may hold more than ROOM_CAP items before it collapses into a room widget */
            roomCap: isFinite(parseInt(opts.roomCap, 10)) ? clamp(parseInt(opts.roomCap, 10), ROOM_CAP, MAX_CAP) : null,
            /* room side panel: the templates with a panel only (overview, lights, wall panel) */
            roomPanel: phone ? 'off' : def.panel && (opts.roomPanel === 'off' || opts.roomPanel === 'all' || opts.roomPanel === 'auto') ? opts.roomPanel : (def.panel && !def.panelOff ? 'auto' : 'off'),
            panelSide: opts.panelSide === 'left' ? 'left' : 'right',
            panelW: panelW === 8 ? 8 : 6,
            plans: template !== 'custom' && Array.isArray(opts.plans) ? opts.plans.map(String) : null,
            unassigned: opts.unassigned !== false,
            favoritesOnly: template !== 'custom' && !!opts.favoritesOnly,
            order: opts.order === 'name' ? 'name' : 'usage',
            selection: template === 'custom' ? normaliseSelection(opts.selection) : null,
            energyExclude: Array.isArray(opts.energyExclude) ? opts.energyExclude.map(String) : []
        };
    }

    function normalisePlans(plans) {
        var list = (Array.isArray(plans) ? plans : []).filter(function (p) { return p && p.idx != null; })
            .map(function (p) {
                var ord = parseInt(p.Order, 10);
                return { idx: String(p.idx), name: String(p.Name || ''), order: isFinite(ord) ? ord : 1e9 };
            });
        list.sort(function (a, b) { return (a.order - b.order) || a.name.localeCompare(b.name) || cmpIdx(a.idx, b.idx); });
        list.forEach(function (p, i) { p.rank = i; });
        return list;
    }

    /* Devices and scenes into one list. getdevices also returns groups and
       scenes (with PlanIDs), getscenes returns them without. */
    function collect(data) {
        var map = {}, list = [];
        function put(kind, d, prefer) {
            if (!d || typeof d !== 'object' || d.idx == null) return;
            var k = kind + ':' + d.idx;
            if (map[k]) {
                if (prefer) map[k].d = Object.assign({}, map[k].d, d);
                else map[k].d = Object.assign({}, d, map[k].d);
                return;
            }
            map[k] = { kind: kind, idx: String(d.idx), d: d };
            list.push(map[k]);
        }
        (Array.isArray(data.scenes) ? data.scenes : []).forEach(function (s) { put('scene', s, false); });
        (Array.isArray(data.devices) ? data.devices : []).forEach(function (d) {
            put(d && /^(Group|Scene)$/i.test(String(d.Type || '')) ? 'scene' : 'device', d, true);
        });
        list.forEach(function (r) {
            if (r.kind === 'scene' && !/^(Group|Scene)$/i.test(String(r.d.Type || ''))) {
                r.d = Object.assign({}, r.d, { Type: 'Scene' });
            }
        });
        list.sort(function (a, b) { return (a.kind < b.kind ? -1 : (a.kind > b.kind ? 1 : 0)) || cmpIdx(a.idx, b.idx); });
        return list;
    }

    /* Eligible items (not hidden / unused), with plans resolved. */
    function prepare(data, o) {
        var plans = normalisePlans(data.plans);
        var planById = {}, hiddenIdx = null;
        plans.forEach(function (p) { planById[p.idx] = p; if (p.name === HIDDEN_PLAN) hiddenIdx = p.idx; });
        var skipped = [], items = [];
        collect(data).forEach(function (r) {
            var d = r.d, name = String(d.Name == null ? '' : d.Name) || ('#' + r.idx);
            var ids = (Array.isArray(d.PlanIDs) ? d.PlanIDs : []).map(String);
            if (name.charAt(0) === '$' || (hiddenIdx !== null && ids.indexOf(hiddenIdx) >= 0)) {
                skipped.push({ idx: r.idx, name: name, reason: 'Hidden device' });
                return;
            }
            if (d.Used === 0 || d.Used === '0' || d.Used === false) {
                skipped.push({ idx: r.idx, name: name, reason: 'Not in use' });
                return;
            }
            var real = [];
            ids.forEach(function (p) { if (planById[p] && p !== hiddenIdx && real.indexOf(p) < 0) real.push(p); });
            real.sort(function (a, b) { return planById[a].rank - planById[b].rank; });
            var c = classify(d);
            if (r.kind === 'scene') { c.widget = 'dz-scene'; c.role = 'scene'; c.config = { sceneIdx: r.idx }; }
            items.push({ kind: r.kind, idx: r.idx, name: name, dev: d, plans: real,
                         fav: +d.Favorite === 1, widget: c.widget, role: c.role,
                         compact: o.compact !== false && c.compact,   /* the one place the compact option applies */
                         wide: c.wide, config: c.config });
        });
        var newest = newestRef(items);
        items.forEach(function (it) { it.tier = o.order === 'name' || o.template === 'custom' ? 0 : useTier(it, newest); });
        return { plans: plans, planById: planById, items: items, skipped: skipped };
    }

    function rankOf(it) {
        if (it.compact && (it.role === 'light' || it.role === 'trigger')) return RANK_COMPACT;
        if (it.wide) return RANK_WIDE;
        return RANK[it.role] != null ? RANK[it.role] : RANK.other;
    }

    /* The section a device lands in under the room selection: the first of its
       plans (by plan order) that is selected, else Unassigned, else null. */
    function sectionOf(it, o) {
        if (!it.plans.length) return o.unassigned ? 'unassigned' : null;
        for (var i = 0; i < it.plans.length; i++) {
            if (!o.plans || o.plans.indexOf(it.plans[i]) >= 0) return it.plans[i];
        }
        return null;
    }

    /* Rooms step: chips and kWh list. */
    function summarize(data, opts) {
        data = data || {};
        var o = normaliseOpts(opts);
        var prep = prepare(data, o);
        var counts = {}, un = 0;
        prep.items.forEach(function (it) {
            if (o.favoritesOnly && !it.fav) return;
            if (!it.plans.length) un++;
            it.plans.forEach(function (p) { counts[p] = (counts[p] || 0) + 1; });
        });
        return {
            plans: prep.plans.filter(function (p) { return counts[p.idx]; })
                .map(function (p) { return { idx: p.idx, name: p.name, count: counts[p.idx] }; })
                .filter(function (p) { return p.name !== HIDDEN_PLAN; }),
            unassigned: un, total: prep.items.length
        };
    }

    /* ── band layout engine ────────────────────────────────────────── */

    /* A section is a stack of bands; every row of a band has one height. Widths come from SPLITS.
       h is the comfortable height, hDense the dense one (when different). The header height is read by note(). */
    var BAND_SPEC = {
        hero:    { h: 3, hDense: 2, hTall: 3 },   /* dense hero is h2, h3 when the row holds hTall widgets (see HERO_TALL) */
        kpi:     { h: 2 },
        tile:    { h: 3 },
        compact: { h: 2 },
        chart:   { h: 4, hDense: 3 },
        pair:    { h: 4, hFallback: 3, hDense: 3 },
        text:    { h: 2 },
        room:    { h: 8, hDense: 4 },
        feature: { h: 5, hDense: 4 },
        list:    { h: 5, hDense: 4 },   /* lists and logs (quick-stat, monitors, calendar, ...); a quick-stat sets its own height (item.rowH) */
        header:  { h: 1 },
        /* fill bands (see packFill): the widths come from each item's preferred width and grow to the full row, no SPLITS */
        now:     { h: 3 },              /* weather: the weather, sun, moon and forecast widgets in one row */
        health:  { h: 3 },              /* system: status, top consumers and activity (all accept h3), the same in both densities */
        logs:    { h: 5 },              /* system: battery and timeout monitors and the Domoticz log */
        cams:    { h: 4 },              /* wall panel cameras */
        flow:    { h: 4, hDense: 3 }    /* weather charts, with the few sensor tiles that fit among them */
    };
    var FILL_BAND = /^(now|health|logs|cams|flow)$/;
    /* preferred widths (of 24) of the widgets in a fill band; any other chart is 8, anything else 4 */
    var PREF_W = { 'weather': 8, 'sun-info': 4, 'moon-phase': 4, 'weather-forecast': 8, 'camera-feed': 8,
                   'system-status': 8, 'kwh-top-consumers': 8, 'activity-log': 8, 'battery-monitor': 6, 'timeout-monitor': 6, 'domoticz-log': 12 };
    /* Widgets that need the taller dense hero row. setpoint and gauge never reach the hero today (setpoints are
       paired into combo-thermostat first, the hero takes clock / outdoor / p1 / combo only); they stay so a
       future hero item of those types gets the height its limits ask for. */
    var HERO_TALL = /^(combo-thermostat|setpoint|gauge|p1-electricity)$/;
    /* bands are stacked in this order; restrictBands rebuilds a section's bands in it too */
    var BAND_ORDER = ['now', 'health', 'logs', 'cams', 'flow', 'feature', 'kpi', 'tile', 'compact', 'list', 'text', 'pair', 'chart', 'room'];   /* list before text: a text sensor fills the gap beside a narrow list */
    /* Column edges land on the 6/12/18 family or the 4 grid (8/16 and the 4/8/12 mixes): 4 is [6,6,6,6], 3 is [8,8,8], 2 is [12,12],
       6 is the regular 4-grid and 5 is five 4-wide tiles with 4 columns left at the end (5/5/5/5/4 would sit on neither family). */
    var SPLITS = { 1: [[24]], 2: [[12, 12], [8, 16], [16, 8]], 3: [[8, 8, 8]], 4: [[6, 6, 6, 6]], 5: [[4, 4, 4, 4, 4]], 6: [[4, 4, 4, 4, 4, 4]] };
    var ROW_SIZES = [6, 5, 4, 3, 2, 1];
    var SPLIT_SIZES = [6, 5, 4, 3, 2, 1];
    var SHORT_CELLS = 3, SHORT_ROWS = 6;   /* a short section: one row of at most 3 widgets; a shared header covers at most 6 rows */
    var GAP_MAX = 6;   /* a row never leaves this many empty columns or more when a re-pack can avoid it */
    /* the main area beside a side panel (24 - panel width): hand written tables, the scaled 24 splits give 5/5/4/4 and 9/9 */
    var NARROW = {
        18: { sizes: [4, 3, 2, 1], splits: { 1: [[18]], 2: [[12, 6], [6, 12], [8, 8]], 3: [[6, 6, 6]], 4: [[4, 4, 4, 6], [4, 4, 4, 4]] }, pair: [[6, 12], [12, 6]], feature: { 1: [[18]], 2: [[12, 6], [6, 12]], 3: [[6, 6, 6]], 4: [[6, 4, 4, 4]] } },
        16: { sizes: [4, 3, 2, 1], splits: { 1: [[16]], 2: [[8, 8]], 3: [[8, 4, 4], [4, 4, 8]], 4: [[4, 4, 4, 4]] }, pair: [[4, 12], [12, 4], [8, 8]], feature: { 1: [[16]], 2: [[8, 8]], 3: [[8, 4, 4]], 4: [[4, 4, 4, 4]] } }
    };
    function sizesFor(cols) { return (cols && NARROW[cols] && NARROW[cols].sizes) || SPLIT_SIZES; }
    function splitTable(cols) { return cols && NARROW[cols] ? NARROW[cols].splits : splitsFor(SPLITS, cols || COLS); }
    var PAIR_SPLITS = [[8, 16], [16, 8], [12, 12]];
    var PAIR2_SPLIT = [[4, 8, 4, 8]];                               /* two pairs on one row (dense) */
    var FEATURE_SPLITS = { 1: [[24]], 2: [[12, 12]], 3: [[12, 6, 6]], 4: [[8, 8, 4, 4]] };   /* energy-dashboard + companions */
    /* A split written for 24 columns on a narrower area (the main area beside a side panel): every width scaled by
       cols / 24 with largest-remainder rounding so the widths sum to cols (at least 1 each); at 24 it is the input.
       It knows nothing of a widget's minW: fitRow rejects a split that gives a widget less than its minW. */
    function scaleSplit(sp, cols) {
        cols = cols || COLS;
        if (cols === COLS) return sp.slice();
        var exact = sp.map(function (w) { return w * cols / COLS; }), out = exact.map(function (v) { return Math.max(1, Math.floor(v)); });
        var left = cols - out.reduce(function (a, b) { return a + b; }, 0);
        var order = exact.map(function (v, i) { return { i: i, f: v - Math.floor(v) }; })
            .sort(function (a, b) { return (b.f - a.f) || (a.i - b.i); });
        for (var k = 0; left > 0 && order.length; k++, left--) out[order[k % order.length].i]++;
        for (k = out.length - 1; left < 0 && k >= 0; k--) { while (left < 0 && out[k] > 1) { out[k]--; left++; } }
        return out;
    }
    /* a list of splits (or a { n: splits } table) for cols columns */
    function splitsFor(list, cols) {
        if (!list || !cols || cols === COLS) return list;
        if (Array.isArray(list)) return list.map(function (sp) { return scaleSplit(sp, cols); });
        var out = {};
        Object.keys(list).forEach(function (n) { out[n] = splitsFor(list[n], cols); });
        return out;
    }
    /* ── phone target ──────────────────────────────────────────────────
       The layout is packed for the 600 px design width of a phone (DD zooms a wider grid down to 0.6 on a narrower screen): rows
       of one or two cells on the column edges 0 / 12 / 24. The desktop packers run as before; phoneRows regroups their rows
       afterwards, so every band, height and widget limit is the desktop's. A widget wants the full width (24) when it is a chart, list,
       room, feature or text widget or was 12 or wider on the desktop, half (12) otherwise. A widget whose registry maxW is under 12
       cannot take half and is packed on the 4 grid (three of 8 per row, the gap at the row end is its own maxW); one whose maxW is
       under 24 and that wants the full width takes half. A widget whose minW is over 12 always goes full width. */
    var PHONE_DESIGN_W = 600;
    var PHONE_FULL_BANDS = /^(chart|list|room|feature|text)$/;
    function phoneRows(rows, registry) {
        var out = [], i = 0;
        function lim(it) { return limitsFor(it.widget, !!it.compact, registry) || itemLimits(it); }
        function kindOf(c, band) {
            var L = lim(c.item);
            if (L.minW > 12) return 'full';
            var want = PHONE_FULL_BANDS.test(band) || c.w >= 12 || (band === 'pair' && bandOf(c.item) === 'chart');
            if (want && L.maxW >= COLS) return 'full';
            return L.maxW >= 12 ? 'half' : 'narrow';
        }
        function emitRow(band, h, items, widths) {
            var x = 0;
            out.push({ band: band, h: h, cells: items.map(function (it, k) { var c = { item: it, x: x, w: widths[k] }; x += widths[k]; return c; }) });
        }
        function flush(band, h, halves, narrows) {
            for (var a = 0; a < halves.length; a += 2) {
                var pair = halves.slice(a, a + 2);
                /* a lone one takes the most it may (its maxW is under 24, or it would not be half) */
                emitRow(band, h, pair, pair.length === 1 ? [Math.min(COLS, lim(pair[0]).maxW)] : pair.map(function () { return 12; }));
            }
            /* narrow: three per row, a remainder of one after at least four goes two and two */
            var n = narrows.length, k = 0;
            while (k < n) {
                var left = n - k, take = left === 4 ? 2 : Math.min(3, left);
                var part = narrows.slice(k, k + take);
                emitRow(band, h, part, part.map(function (it) { return Math.min(8, lim(it).maxW); }));
                k += take;
            }
        }
        while (i < rows.length) {
            var r = rows[i], j = i + 1;
            if (r.band !== 'pair') while (j < rows.length && rows[j].band === r.band && rows[j].h === r.h) j++;
            var halves = [], narrows = [], cells = [];
            rows.slice(i, j).forEach(function (rw) { rw.cells.forEach(function (c) { cells.push(c); }); });
            cells.forEach(function (c) {
                var kd = kindOf(c, r.band);
                if (kd === 'full') {
                    flush(r.band, r.h, halves, narrows); halves = []; narrows = [];
                    emitRow(r.band, r.h, [c.item], [COLS]);
                } else (kd === 'half' ? halves : narrows).push(c.item);
            });
            flush(r.band, r.h, halves, narrows);
            i = j;
        }
        return out;
    }
    var FEATURE_MIN_H = 4;   /* the energy-dashboard is never laid out below this height */

    function isDense(o) { return !!(o && o.density === 'dense'); }
    function bandH(band, o) {
        var s = BAND_SPEC[band];
        return (isDense(o) && s.hDense != null) ? s.hDense : s.h;
    }
    function bandPerRow(band, o) {
        var dense = isDense(o);
        if (band === 'hero') return 4;
        if (band === 'kpi' && o && /^(temperature|insights)$/.test(o.template)) return 6;   /* the stat-counter strip, the Insights KPI row: one row of up to 6, both densities */
        if (band === 'chart' && o && o.template === 'insights') return 2;   /* charts in halves */
        if (band === 'kpi' || band === 'tile') return dense ? 6 : 4;
        if (band === 'compact') return 6;
        if (band === 'now') return 6;
        if (band === 'health' || band === 'logs') return 4;
        if (band === 'cams' || band === 'flow') return 3;
        /* room: in comfortable mode a room is always alone in its row (only dense merges neighbouring room-only
           sections), so the 2 is never reached there; it only keeps the table total */
        if (band === 'chart' && o && /^(wallpanel|temperature)$/.test(o.template)) return 3;   /* up to three cameras side by side; the room graphs in thirds */
        if (band === 'chart' || band === 'room' || band === 'list') return dense ? 3 : 2;
        if (band === 'text') return 2;
        return 1;
    }

    /* n items into the fewest rows with sizes from {6,5,4,3,2,1} not above perRow: most even split, largest
       first, no row of 1 unless n is 1 (or no other split exists, e.g. 3 items at 2 per row). */
    function rowCounts(n, perRow, allowed) {
        if (n <= 0) return [];
        var sizes = (allowed || ROW_SIZES).filter(function (s) { return s <= perRow; });
        if (!sizes.length) sizes = [1];
        function search(allowOne) {
            var sz = sizes.filter(function (s) { return allowOne || s > 1; });
            if (!sz.length) return null;
            var mx = sz[0], mn = sz[sz.length - 1];
            for (var k = Math.ceil(n / mx); k <= n; k++) {
                if (k * mn > n) break;
                var best = null;
                (function rec(left, rows, acc, cap) {
                    if (rows === 0) { if (left === 0 && (!best || acc[0] - acc[acc.length - 1] < best[0] - best[best.length - 1])) best = acc.slice(); return; }
                    if (left < rows * mn || left > rows * mx) return;
                    for (var i = 0; i < sz.length; i++) {
                        if (sz[i] > cap) continue;
                        acc.push(sz[i]);
                        rec(left - sz[i], rows - 1, acc, sz[i]);
                        acc.pop();
                    }
                })(n, k, [], 99);
                if (best) return best;
            }
            return null;
        }
        if (n === 1) return [1];
        return search(false) || search(true);
    }

    /* The cumulative column edges of a row all sit on the 6 family (0/6/12/18/24) or all on the 4 family (0/4/8/.../24: the 8/16
       rows and the 4/8/12 mixes). A row of 5/5/4/4 lands on neither. */
    function aligned(widths) {
        var e = 0, six = true, four = true;
        widths.forEach(function (w) { e += w; if (e % 6) six = false; if (e % 4) four = false; });
        if (six || four) return true;
        /* beside a 6 wide panel (18 columns) two more shapes are valid: a symmetric 9/9, and edges on the 4 grid that close on the
           panel's own edge (4/4/4/6, 4/8/6): the closing edge 18 is on the 6 family */
        if (e === 18 && widths.length >= 2) {
            if (widths.length === 2 && widths[0] === widths[1]) return true;
            var c = 0, head = true;
            widths.forEach(function (w, i) { c += w; if (i < widths.length - 1 && c % 4) head = false; });
            return head;
        }
        return false;
    }
    /* The widths of a full row (they sum to cols) that are aligned and closest to w0 (sum of differences; the 6 family wins a tie),
       within each item's limits; null when none exist (cols is not a multiple of 6 or 4, or the limits forbid it). */
    function alignFit(items, cols, w0) {
        var best = null;
        [6, 4].forEach(function (m) {
            if (cols % m) return;
            (function rec(i, left, acc, dist) {
                if (best && dist >= best.dist) return;
                if (i === items.length) { if (!left) best = { w: acc.slice(), dist: dist }; return; }
                var L = itemLimits(items[i]), hi = Math.min(L.maxW, left);
                for (var w = Math.max(L.minW, 1); w <= hi; w++) {
                    if ((cols - left + w) % m) continue;
                    acc.push(w); rec(i + 1, left - w, acc, dist + Math.abs(w - w0[i])); acc.pop();
                }
            })(0, cols, [], 0);
        });
        return best && best.w;
    }

    function itemLimits(it) { return it.limits || { minW: 1, maxW: COLS, minH: 1, maxH: 99 }; }
    function acceptsH(it, h) { var L = itemLimits(it); return h >= L.minH && h <= L.maxH; }

    /* Widths for one row of items (in order). The first split whose widths all fit the items' limits wins; otherwise
       each split is clamped and the one with the largest total wins (ties: the earlier). Any gap stays at the row
       end. null when nothing fits (no split for this count, a clamp overflows 24, or an item rejects h). */
    function fitRow(items, h, splits, cols) {
        cols = cols || COLS;
        var n = items.length, list = splits || splitTable(cols)[n], best = null, i, s;
        /* two items of one widget type are equal weight: beside a panel (18 columns) they take 9/9 rather than 6/12 */
        if (!splits && n === 2 && cols === 18 && items[0].widget === items[1].widget && list) list = [[9, 9]].concat(list);
        if (!list || !n) return null;
        for (i = 0; i < n; i++) if (!acceptsH(items[i], h)) return null;
        for (s = 0; s < list.length; s++) {
            var sp = list[s];
            if (sp.length !== n) continue;
            var inRange = sp.every(function (w, k) { var L = itemLimits(items[k]); return w >= L.minW && w <= L.maxW; });
            if (inRange) return { widths: sp.slice(), gap: cols - sp.reduce(function (a, b) { return a + b; }, 0) };
        }
        for (s = 0; s < list.length; s++) {
            if (list[s].length !== n) continue;
            var ws = list[s].map(function (w, k) { var L = itemLimits(items[k]); return clamp(w, L.minW, L.maxW); });
            var sum = ws.reduce(function (a, b) { return a + b; }, 0);
            if (sum > cols) continue;
            if (!best || sum > best.sum) best = { widths: ws, sum: sum };
        }
        return best ? { widths: best.widths, gap: cols - best.sum } : null;
    }

    /* Band of an item (not for hero, header or pairs). The compact option is applied once, in prepare(). */
    function bandOf(it) {
        var w = it.widget;
        if (w === 'energy-dashboard') return 'feature';
        if (w === 'stat-counter' || w === 'kwh-summary' || w === 'gas-summary' || w === 'energy-weather') return 'kpi';
        if (/^(energy-chart|temperature-graph|rain-chart|wind-chart|custom-chart)$/.test(w)) return 'chart';
        if (w === 'dz-room') return 'room';
        if (w === 'text-sensor') return 'text';
        if (w === 'dz-device' && it.wide) return 'text';
        if (w === 'dz-device' && it.compact) return 'compact';
        if (w === 'quick-actions') return it.config && it.config.layout ? 'list' : 'kpi';   /* list layout is taller than a kpi */
        /* only the types added with the spec table use their spec band; every type placed before keeps 'tile' */
        return SPEC_BAND_TYPES[w] ? SPEC_BY_TYPE[w].band : 'tile';
    }

    /* tile order inside a band: summaries first, then controls; per template */
    var TILE_RANK = {
        overview: { temp: 1, baro: 2, weather: 3, setpoint: 4, thermostat6: 4, combo: 4, p1: 5, gas: 5, kwh: 5, meter: 6, other: 7,
                    dimmer: 10, color: 11, selector: 12, blinds: 13, scene: 14, light: 15, trigger: 16 },
        lights:   { scene: 1, dimmer: 2, color: 3, selector: 4, blinds: 5, light: 6, trigger: 7 },
        temperature: { combo: 1, setpoint: 1, thermostat6: 1, temp: 2 },
        custom: {}   /* every role the same rank: the order the user picked */
    };
    function tileRank(it, template) {
        var t = TILE_RANK[template] || TILE_RANK.overview;
        return t[it.role] != null ? t[it.role] : 30;
    }

    function rowsFor(n, per) { return n > 0 ? rowCounts(n, per).length : 0; }

    /* Items of one section into bands in section order. keepOrder: leave the items in the order given (energy).
       Compact items: a lone one becomes a normal tile; with 2 or more, tiles and compacts are either packed
       together into tile rows or kept as separate tile and compact rows, whichever has the smaller total height.
       Items are copied when their compact flag changes, never mutated. */
    function assignBands(items, template, o, keepOrder) {
        var by = {}, list = items.slice();
        if (!keepOrder) list.sort(cmpItems);
        list.forEach(function (it) { (by[bandOf(it)] = by[bandOf(it)] || []).push(it); });
        if (by.compact && !keepOrder) {
            if (by.compact.length === 1) {
                by.tile = (by.tile || []).concat([Object.assign({}, by.compact[0], { compact: false })]);
                delete by.compact;
            } else if (by.tile && by.tile.length) {
                var nT = by.tile.length, nC = by.compact.length;
                /* a main area beside a side panel holds fewer 4-wide tiles per row: the estimate counts the rows that can really be packed */
                var fit = o && o.cols && o.cols < COLS ? Math.max(1, Math.floor(o.cols / 4)) : 99;
                var perT = Math.min(bandPerRow('tile', o), fit), perC = bandPerRow('compact', o);
                var apart = rowsFor(nT, perT) * bandH('tile', o) + rowsFor(nC, perC) * bandH('compact', o);
                var merged = rowsFor(nT + nC, perT) * bandH('tile', o);
                if (merged < apart) { by.tile = by.tile.concat(by.compact); delete by.compact; }
            }
        }
        if (by.tile && !keepOrder) {
            by.tile = by.tile.map(function (it, i) { return { it: it, i: i }; }).sort(function (a, b) {
                return (tileRank(a.it, template) - tileRank(b.it, template)) || (a.i - b.i);
            }).map(function (e) { return e.it; });
        }
        var out = [];
        BAND_ORDER.forEach(function (b) { if (by[b] && by[b].length) out.push({ band: b, items: by[b] }); });
        return out;
    }

    /* bands restricted to the items in `keep`; a pair that lost its chart goes on as a lone summary.
       The result is rebuilt in BAND_ORDER (pairs after the other bands, as given), not in the order of `bands`. */
    function restrictBands(bands, keep) {
        var by = {}, pairs = [];
        function put(b, it) { (by[b] = by[b] || []).push(it); }
        bands.forEach(function (b) {
            var kept = b.items.filter(function (it) { return keep.indexOf(it) >= 0; });
            if (b.band === 'pair') {
                if (kept.length === 2) pairs.push({ band: 'pair', items: kept });
                else if (kept.length === 1) put(kept[0] === b.items[0] ? bandOf(kept[0]) : 'chart', kept[0]);
            } else kept.forEach(function (it) { put(b.band, it); });
        });
        var out = [];
        BAND_ORDER.forEach(function (b) {
            if (b === 'pair') pairs.forEach(function (p) { out.push(p); });
            else if (by[b]) out.push({ band: b, items: by[b] });
        });
        return out;
    }

    function pairH(items, o) {
        var s = BAND_SPEC.pair, h = bandH('pair', o);
        if (items.every(function (it) { return acceptsH(it, h); })) return h;
        return s.hFallback;
    }

    function prefW(it) {
        return PREF_W[it.widget] || (/^(energy-chart|temperature-graph|rain-chart|wind-chart|custom-chart)$/.test(it.widget) ? 8 : 4);
    }
    /* Widths for a fill row: every item starts at its preferred width (clamped to its limits), then the row grows one
       column at a time, round robin from the first item, up to each maxW, or shrinks from the last item, down to each
       minW, until it is cols wide. A gap is left only when every item is at its maxW. null when even the minimum is wider. */
    function growFit(items, cols) {
        var w = [], sum = 0, i, moved;
        function hi(k) { return Math.min(itemLimits(items[k]).maxW, cols); }
        for (i = 0; i < items.length; i++) { w.push(clamp(prefW(items[i]), itemLimits(items[i]).minW, hi(i))); sum += w[i]; }
        for (moved = true; sum < cols && moved;) {
            moved = false;
            for (i = 0; i < items.length && sum < cols; i++) if (w[i] < hi(i)) { w[i]++; sum++; moved = true; }
        }
        for (moved = true; sum > cols && moved;) {
            moved = false;
            for (i = items.length - 1; i >= 0 && sum > cols; i--) if (w[i] > itemLimits(items[i]).minW) { w[i]--; sum--; moved = true; }
        }
        if (sum > cols || !items.length) return null;
        if (sum === cols && !aligned(w)) { var al = alignFit(items, cols, w); if (al) w = al; }
        return { widths: w, gap: cols - sum };
    }

    /* bands: [{ band, items }] in the order to stack. Returns { rows: [{ band, h, cells: [{ item, x, w }] }], warnings }.
       Every row has one height, widths sum to 24 or the gap is at the row end (and in warnings). */
    function packBands(bands, registry, o, side) {
        var rows = [], warnings = [], cols = (o && o.cols) || COLS, sideDone = false, phone = !!(o && o.target === 'phone');
        function SP(list) { return splitsFor(list, cols); }
        var SZ = sizesFor(cols), NR = NARROW[cols] || null;
        function pairSplits() { return NR ? NR.pair : SP(PAIR_SPLITS); }
        function featureSplits(n) { return NR ? NR.feature[n] : SP(FEATURE_SPLITS[n]); }
        function limit(it) {
            var L = limitsFor(it.widget, !!it.compact, registry) || itemLimits({});
            if (it.widget === 'quick-actions') L = Object.assign({}, L, { maxW: Math.max(L.minW, Math.min(L.maxW, scaleCap())) });
            it.limits = L;
        }
        function scaleCap() { return cols % ACTIONS_MAX_W === 0 ? ACTIONS_MAX_W : Math.max(1, Math.round(ACTIONS_MAX_W * cols / COLS)); }   /* 6 on the 6 family (24, 18) */
        function push(band, h, items, fit) {
            var x = 0, cells = items.map(function (it, i) { var c = { item: it, x: x, w: fit.widths[i] }; x += fit.widths[i]; return c; });
            var row = { band: band, h: h, cells: cells };
            if (fit.gap > 0) warnings.push({ row: rows.length, band: band, gap: fit.gap, items: items.map(function (it) { return it.idx; }) });
            rows.push(row);
        }
        function single(band, it, h) {
            var L = itemLimits(it), hh = clamp(h, L.minH, L.maxH);
            var fit = fitRow([it], hh, null, cols) || { widths: [clamp(cols, L.minW, Math.min(L.maxW, cols))], gap: 0 };
            fit.gap = cols - fit.widths[0];
            push(band, hh, [it], fit);
            if (hh !== h) warnings.push({ row: rows.length - 1, band: band, degraded: true, items: [it.idx] });
        }
        /* Rows of a band: the partition of the items (in order) into rows of SZ sizes that costs least. Every row is laid out by
           fitRow from the aligned split tables (6/12/18 and 8/16 edges, or the 4 grid with a gap of 2 or 4 at the end). The cost,
           most important first: a row of 6 or more empty columns, a row off the column families (only a widget's maxW makes that
           unavoidable), the number of rows (so a gap under 6 never costs a row), a lone item, the total gap, an uneven split. */
        function planRows(items, h, per, grow) {
            var n = items.length, memo = {}, sizes = SZ.filter(function (s) { return s <= per; });
            function best(at) {
                if (at === n) return { cost: 0, parts: [] };
                if (memo[at] !== undefined) return memo[at];
                var res = null;
                sizes.forEach(function (s) {
                    if (at + s > n) return;
                    var f = fitRow(items.slice(at, at + s), h, null, cols);
                    if (!f) return;
                    /* the Temperature strip: a short last row (5 counters, 4 wide, 4 empty) takes the width on the column family instead */
                    if (grow && f.gap > 0) { var g = growFit(items.slice(at, at + s), cols); if (g && g.gap === 0 && aligned(g.widths)) f = g; }
                    var rest = best(at + s);
                    if (!rest) return;
                    var cost = rest.cost + (f.gap >= GAP_MAX ? 1e7 : 0) + (aligned(f.widths) ? 0 : 1e5) + 1000 + (s === 1 && n > 1 ? 300 : 0) + f.gap * 10 + s * s;
                    if (!res || cost < res.cost) res = { cost: cost, parts: [{ n: s, fit: f }].concat(rest.parts) };
                });
                memo[at] = res;
                return res;
            }
            return best(0);
        }
        function chunked(band, items, h) {
            if (!items.length) return;
            var res = planRows(items, h, bandPerRow(band, o), band === 'kpi' && !!o && o.template === 'temperature');
            if (!res) { items.forEach(function (it) { single(band, it, h); }); return; }
            var pos = 0;
            res.parts.forEach(function (p) { push(band, h, items.slice(pos, pos + p.n), p.fit); pos += p.n; });
        }
        function heroH(items) {
            var s = BAND_SPEC.hero;
            if (!isDense(o)) return s.h;
            return items.some(function (it) { return HERO_TALL.test(it.widget); }) ? s.hTall : s.hDense;
        }
        /* a list row is as tall as its tallest quick-stat (item.rowH), else the band height */
        function listH(items) {
            var hs = items.map(function (it) { return it.rowH; }).filter(function (v) { return v > 0; });
            return hs.length ? Math.max.apply(null, hs) : bandH('list', o);
        }
        function plain(band, items) {
            var h = band === 'hero' ? heroH(items) : (band === 'list' ? listH(items) : bandH(band, o)), ok = [];
            items.forEach(function (it) { limit(it); });
            items.forEach(function (it) { if (!acceptsH(it, h)) single(band, it, h); else ok.push(it); });
            chunked(band, ok, h);
        }
        /* A tile band that ended with one item alone on its row (a single favourite, or the one left after a camera row took
           its share) joins the row before it when the two fit together with no gap (at most 5 items, the row's height
           accepted by the tile): the alternative is a half empty row. */
        function absorbLone() {
            var at = rows.length - 1, last = rows[at], prev = rows[at - 1];
            if (!last || !prev || last.cells.length !== 1 || last.degraded || cols - last.cells[0].w <= 0) return;
            if (!/^(hero|now|cams|flow|tile|compact|kpi|list)$/.test(prev.band) || prev.cells.length > 4) return;
            var it = last.cells[0].item;
            if (!acceptsH(it, prev.h)) return;
            var items = prev.cells.map(function (c) { return c.item; }).concat([it]);
            var fit = items.every(function (m) { return acceptsH(m, prev.h); }) ? growFit(items, cols) : null;
            if (!fit || fit.gap !== 0) return;
            var x = 0;
            prev.cells = items.map(function (m, j) { var c = { item: m, x: x, w: fit.widths[j] }; x += c.w; return c; });
            rows.pop();
            warnings = warnings.filter(function (w) { return w.row < at - 1 || (w.row === at - 1 && w.degraded); });
        }
        function packPairs(group) {
            var k = 0;
            while (k < group.length) {
                if (isDense(o) && k + 1 < group.length) {
                    var four = group[k].items.concat(group[k + 1].items), h4 = BAND_SPEC.pair.hDense;
                    four.forEach(limit);
                    var f4 = four.every(function (it) { return acceptsH(it, h4); }) ? fitRow(four, h4, SP(PAIR2_SPLIT), cols) : null;
                    if (f4 && f4.gap === 0) { push('pair', h4, four, f4); k += 2; continue; }
                }
                var b = group[k++];
                b.items.forEach(limit);
                var h = pairH(b.items, o), fit = fitRow(b.items, h, pairSplits(), cols);
                if (fit) { push('pair', h, b.items, fit); continue; }
                plain(bandOf(b.items[0]), [b.items[0]]);
                plain('chart', [b.items[1]]);
            }
        }
        /* the energy-dashboard and its companions share one row */
        function packFeature(items) {
            items.forEach(limit);
            /* the energy-dashboard never goes below h4 (its floor in a feature row): no h3 fallback */
            var hs = [bandH('feature', o), FEATURE_MIN_H].filter(function (h, i, a) { return a.indexOf(h) === i; }), splits = featureSplits(items.length);
            for (var i = 0; splits && i < hs.length; i++) {
                var fit = fitRow(items, hs[i], splits, cols);
                if (fit) { push('feature', hs[i], items, fit); return; }
            }
            items.forEach(function (it) { single('feature', it, bandH('feature', o)); });
        }
        /* a wide text item fills the end gap of the row before it when that row's height suits it */
        function fillGap(it) {
            var last = rows[rows.length - 1];
            if (!last || !/^(tile|compact|kpi|list)$/.test(last.band)) return false;
            var used = last.cells.reduce(function (a, c) { return a + c.w; }, 0), gap = cols - used, L = itemLimits(it);
            if (gap < L.minW || last.h < L.minH || last.h > L.maxH) return false;
            var w = Math.min(gap, L.maxW), at = rows.length - 1;
            last.cells.push({ item: it, x: used, w: w });
            warnings = warnings.filter(function (x) { return x.row !== at || x.degraded; });
            if (gap - w > 0) warnings.push({ row: at, band: last.band, gap: gap - w, items: last.cells.map(function (c) { return c.item.idx; }) });
            return true;
        }
        /* A side item (quick-actions) takes the last columns of the first row that can hold it: a row of tile, compact, kpi or
           list items with at most 5 of them, at least item.sideH high (so every action keeps its line). The block is
           6 wide (ACTIONS_MAX_W) beside 1 to 3 other items, 4 wide beside 4 or 5; the row's own items are re-split over the
           columns that are left, so the row stays full. Nothing else moves. */
        function attachSide(it) {
            limit(it);
            var L = itemLimits(it);
            /* the rows of tiles first; a camera row (the wall panel, h4) only when no row of tiles takes the block */
            for (var r = 0, pass = 0; pass < 2; r++) {
                if (r >= rows.length) { pass++; r = -1; continue; }
                var row = rows[r], k = row.cells.length;
                if (!(pass ? /^cams$/ : /^(tile|compact|kpi|list)$/).test(row.band) || k > 5 || !acceptsH(it, row.h) || row.h < (it.sideH || 0)) continue;
                var items = row.cells.map(function (c) { return c.item; }), best = null;
                /* the block takes its width (6, or 4 beside a row of 4 or 5), the row's own items the columns that are left in a split
                   that keeps every edge on a column family; the fewest columns left over (always under GAP_MAX) wins */
                [scaleCap(), 4, 6].forEach(function (a0, ai, all) {
                    var aw = clamp(a0, L.minW, L.maxW);
                    if (all.indexOf(a0) !== ai) return;
                    for (var left = cols - aw; left > cols - aw - GAP_MAX && left > 0; left--) {
                        (splitTable(left)[k] || []).forEach(function (sp) {
                            var f = fitRow(items, row.h, [sp], left), gap = cols - aw - left;
                            if (f && f.gap === 0 && aligned(f.widths.concat([aw])) && (!best || gap < best.gap)) best = { fit: f, aw: aw, gap: gap };
                        });
                    }
                });
                if (!best) continue;
                var x = 0;
                row.cells = items.concat([it]).map(function (m, j) { var c = { item: m, x: x, w: j < k ? best.fit.widths[j] : best.aw }; x += c.w; return c; });
                warnings = warnings.filter(function (w) { return w.row !== r || w.degraded; });
                if (best.gap > 0) warnings.push({ row: r, band: row.band, gap: best.gap, items: row.cells.map(function (c) { return c.item.idx; }) });
                return true;
            }
            return false;
        }
        /* A fill band: rows of rowCounts(n, perRow) items at the band height, each grown to the full width by growFit. A
           row whose items cannot reach the full width (a lone camera is at most 12 wide) takes items from the band after
           it (`next`: the tiles that follow), tiles first, until it can (and then the one item that would be left alone, if
           it is too narrow for a row of its own). */
        function packFill(band, items, next) {
            var n = items.length, h = bandH(band, o), at = 0;
            if (!n) return;
            items.forEach(limit);
            if (next) next.items.forEach(limit);   /* every candidate has its limits before capacity() reads them */
            function capacity(list) { return list.reduce(function (a, it) { return a + Math.min(itemLimits(it).maxW, cols); }, 0); }
            function pullIndex() {
                var k = -1, j;
                for (j = 0; j < next.items.length && k < 0; j++) { limit(next.items[j]); if (next.items[j].widget === 'dz-device' && acceptsH(next.items[j], h)) k = j; }
                for (j = 0; j < next.items.length && k < 0; j++) if (acceptsH(next.items[j], h)) k = j;
                return k;
            }
            (n === 1 ? [1] : rowCounts(n, bandPerRow(band, o))).forEach(function (c) {
                var row = items.slice(at, at + c);
                at += c;
                var pulled = 0;
                while (next && capacity(row) < cols) {
                    var k = pullIndex();
                    if (k < 0) break;
                    row.push(next.items.splice(k, 1)[0]);
                    pulled++;
                }
                /* never leave a lone item that is too narrow for a row of its own behind */
                if (pulled && next.items.length === 1 && capacity(next.items) < cols && acceptsH(next.items[0], h) && row.length < 5) row.push(next.items.pop());
                var fit = row.every(function (it) { return acceptsH(it, h); }) ? growFit(row, cols) : null;
                if (fit) push(band, h, row, fit);
                else row.forEach(function (it) { single(band, it, h); });
            });
        }
        /* A row that leaves GAP_MAX columns or more empty (every widget at its maxW: a gauge, a thermostat) takes widgets from the
           rows after it, when they accept the row's height and the two rows still fit without a wide gap; the row they leave is
           re-grown, or removed when it is empty. A row of a short band (kpi, text) may grow to the height of a chart row to
           take one of its charts; a list row (the top consumers) may take tiles at its own height. Only rows of the plain
           bands take part as donors (fill bands and pairs are left alone). */
        function healGaps() {
            var ok = /^(tile|compact|kpi|text|chart)$/, host = /^(tile|compact|kpi|text|chart|list)$/;
            function gapOf(row) { return cols - row.cells.reduce(function (a, c) { return a + c.w; }, 0); }
            function layout(row, items) {
                var f = items.length && items.every(function (it) { return acceptsH(it, row.h); }) ? growFit(items, cols) : null;
                if (!f || !aligned(f.widths)) return null;   /* a merged row stays on the 6 or the 4 column family */
                return { f: f, cells: (function () { var x = 0; return items.map(function (m, j) { var c = { item: m, x: x, w: f.widths[j] }; x += c.w; return c; }); })() };
            }
            function rewarn() {
                warnings = warnings.filter(function (w) { return w.degraded; });
                rows.forEach(function (row, ri) {
                    var g = gapOf(row);
                    if (g > 0 && !row.degraded) warnings.push({ row: ri, band: row.band, gap: g, items: row.cells.map(function (c) { return c.item.idx; }) });
                });
            }
            var changed = false;
            for (var r = 0; r < rows.length; r++) {
                var row = rows[r];
                if (!host.test(row.band) || gapOf(row) < GAP_MAX || row.cells.length > 4) continue;
                /* the row before it, when it takes the whole row without a wide gap (the last row of a band alone) */
                var before = rows[r - 1];
                if (before && ok.test(before.band) && before.cells.length + row.cells.length <= 4) {
                    var both = before.cells.map(function (c) { return c.item; }).concat(row.cells.map(function (c) { return c.item; })), nb = layout(before, both);
                    if (nb && nb.f.gap < GAP_MAX) { before.cells = nb.cells; rows.splice(r, 1); r--; changed = true; continue; }
                }
                for (var j = r + 1; j < rows.length && gapOf(row) >= GAP_MAX; j++) {
                    var other = rows[j];
                    if (!ok.test(other.band) || other.h === undefined) continue;
                    /* a chart keeps its own row height (h3+): the host row grows to it when all of its items accept that height */
                    var hh = other.band === 'chart' ? Math.max(row.h, other.h) : row.h;
                    if (hh !== row.h && !row.cells.every(function (c) { return acceptsH(c.item, hh); })) continue;
                    var pulled = false, rowH = row.h;
                    row.h = hh;   /* tried at hh; put back below when nothing moves */
                    /* the whole row after it, when both fit together (a row of two compact tiles beside a lone gauge); j = r restarts the
                       scan at the row after the host (the loop's j++), as the rows after it have changed */
                    if (row.cells.length + other.cells.length <= 4) {
                        var all = row.cells.map(function (c) { return c.item; }).concat(other.cells.map(function (c) { return c.item; })), na = layout(row, all);
                        if (na && na.f.gap < GAP_MAX) { row.cells = na.cells; rows.splice(j, 1); changed = true; j = r; continue; }
                    }
                    for (var k = 0; k < other.cells.length && !pulled; k++) {
                        var cand = other.cells[k].item;
                        /* a list row (the top consumers) may be shorter, to the height its neighbour accepts */
                        var ch = hh;
                        if (row.band === 'list') while (ch > 3 && !acceptsH(cand, ch)) ch--;
                        row.h = ch;
                        if (!acceptsH(cand, row.h) || !row.cells.every(function (c) { return acceptsH(c.item, row.h); })) { row.h = hh; continue; }
                        var mine = row.cells.map(function (c) { return c.item; }).concat([cand]);
                        var left = other.cells.filter(function (c, q) { return q !== k; }).map(function (c) { return c.item; });
                        var nr = layout(row, mine), no = left.length ? layout(other, left) : { f: { gap: 0 }, cells: [] };
                        if (!nr || !no || nr.f.gap >= gapOf(row) || (left.length && no.f.gap >= GAP_MAX && gapOf(other) < GAP_MAX)) { row.h = hh; continue; }
                        row.cells = nr.cells; other.cells = no.cells; pulled = true; changed = true;
                        if (!left.length) { rows.splice(j, 1); j--; }
                    }
                    if (pulled) j = r;   /* look again from the row after the host (the loop's j++) */
                    else row.h = rowH;
                }
            }
            if (changed) rewarn();
        }
        bands = bands.slice();
        var i = 0;
        while (i < bands.length) {
            var b = bands[i];
            if (!b.items.length) { i++; continue; }
            if (b.band === 'pair' && b.items.length === 2) {
                var group = [];
                while (i < bands.length && bands[i].band === 'pair' && bands[i].items.length === 2) group.push(bands[i++]);
                packPairs(group);
                continue;
            }
            i++;
            if (b.band === 'feature') packFeature(b.items);
            else if (FILL_BAND.test(b.band)) {
                var nx = /^(now|cams)$/.test(b.band) && bands[i] && /^(flow|tile|compact)$/.test(bands[i].band) ? (bands[i] = { band: bands[i].band, items: bands[i].items.slice() }) : null;
                packFill(b.band, b.items, nx);
            } else if (b.band === 'text') {
                var rest = [];
                b.items.forEach(function (it) { limit(it); if (!fillGap(it)) rest.push(it); });
                plain('text', rest);
            } else { plain(b.band, b.items); if (/^(tile|compact)$/.test(b.band)) absorbLone(); }
        }
        healGaps();
        if (side) { sideDone = !phone && attachSide(side); if (!sideDone) plain(side.rowH ? 'list' : 'kpi', [side]); if (phone) sideDone = true; }
        if (phone) {
            var degraded = warnings.filter(function (w) { return w.degraded; });
            rows = phoneRows(rows, registry); warnings = [];
            rows.forEach(function (rw, ri) {
                var sum = rw.cells.reduce(function (a, c) { return a + c.w; }, 0);
                if (sum < COLS) warnings.push({ row: ri, band: rw.band, gap: COLS - sum, items: rw.cells.map(function (c) { return c.item.idx; }) });
                rw.cells.forEach(function (c) {
                    if (degraded.some(function (d) { return d.items && d.items.indexOf(c.item.idx) >= 0; }) && !warnings.some(function (w) { return w.row === ri && w.degraded; }))
                        warnings.push({ row: ri, band: rw.band, degraded: true, items: [c.item.idx] });
                });
            });
        }
        return { rows: rows, warnings: warnings, sideDone: sideDone };
    }

    /* ── energy roles ──────────────────────────────────────────────── */

    /* getenergydashboarddevices ESettings: -1, 0, '' and anything non-numeric mean "not set" */
    function isUnsetId(v) {
        if (v == null) return true;
        var t = String(v).trim();
        if (!t || !/^\d+$/.test(t)) return true;
        return parseInt(t, 10) <= 0;
    }

    function isKwhMeter(d) { return d.Type === 'Energy' || (d.Type === 'General' && d.SubType === 'kWh'); }
    function isP1Energy(d) { return d.Type === 'P1 Smart Meter' && d.SubType === 'Energy'; }
    function isGasMeter(d) {
        return (d.Type === 'P1 Smart Meter' && d.SubType === 'Gas') || d.Type === 'Gas' ||
               (d.Type === 'RFXMeter' && +d.SwitchTypeVal === 1);
    }
    function isWaterCounter(d) {
        return (d.Type === 'RFXMeter' && +d.SwitchTypeVal !== 1) || +d.SwitchTypeVal === 2;
    }
    function isPercentage(d) { return d.Type === 'General' && d.SubType === 'Percentage'; }
    function isTempLike(d) { return /^Temp/.test(String(d.Type || '')); }
    function isTextLike(d) { return d.Type === 'General' && /^(Text|Alert)$/.test(String(d.SubType || '')); }
    function isPowerLike(d) { return d.Type === 'Usage' || isKwhMeter(d) || d.Type === 'Current/Energy'; }
    /* the meters DD's kwh-top-consumers lists (ddKwhTopConsumers.widget.js): not timed out, not P1 hardware (serial 4,
       LAN 5), not a return / generated meter (SwitchTypeVal 4), kWh only, with something counted today */
    function topConsumerOk(d) {
        if (!d || d.HaveTimeout === true || d.HardwareTypeVal === 4 || d.HardwareTypeVal === 5 || d.SwitchTypeVal === 4) return false;
        if (d.SubType !== 'kWh' && d.Type !== 'kWh') return false;
        var m = /^([\d.,]+)/.exec(String(d.CounterToday == null ? '' : d.CounterToday));
        return !!m && (parseFloat(m[1].replace(',', '.')) || 0) > 0;
    }
    function isCustomSensor(d) { return d.Type === 'General' && d.SubType === 'Custom Sensor'; }
    function always() { return true; }

    var RE_BATT = /batt|accu|soc/i, RE_EV = /\bev\b|laad|charg|wallbox/i,
        RE_HP = /heat ?pump|warmtepomp|\bhp\d?\b|cop/i, RE_COP = /\bcop\b/i,
        RE_WATER = /water|wasser|\beau\b/i, RE_OUTSIDE = /buiten|outdoor|outside|garden|tuin/i;
    /* the overview hero's outdoor test (wider than RE_OUTSIDE, which the energy roles use; do not merge them) */
    var RE_OUT = /buiten|outdoor|outside|garden|tuin|exterieur|aussen|außen|dehors/i;
    var RE_WEATHER_HW = /OpenWeatherMap|Buienradar|Weather Underground|Dark ?Sky|AccuWeather|Visual Crossing|Open-?Meteo|Meteo|Tempest/i;
    /* Outdoor words of outdoorOf: a word that starts with one (Buitenlamp, Tuinlamp), not one inside another word, and not
       followed by a room word (Tuinkamer, Garden room, Buitenkamer are rooms of the house). */
    var RE_ROOMW = '(?:room|kamer|zimmer|raum|chambre|salle)';
    var RE_OUTDOOR = new RegExp('(?:^|[^a-z0-9])(?:(?:buiten|exterieur|aussen|au\\u00dfen|dehors|balkon|(?:achter|voor|hof|dak|zonne|moes|kruid|stads)?(?:tuin|terras))|(?:outdoors?|outside|gardens?|exterior|terraces?|balcon(?:y|ies)|patios?|verandas?)(?![a-z0-9]))(?![\\s_-]*[a-z]{0,6}' + RE_ROOMW + ')', 'i');
    /* an indoor word in a plan name (Balcony / Upstairs bedroom): a plan with an outdoor and an indoor word is indoor */
    var RE_INDOOR_PLAN = new RegExp('(?:^|[^a-z0-9])(?:[a-z]*' + RE_ROOMW + 's?|upstairs|downstairs|basement|attic|kitchen|keuken|living|woon[a-z]*|slaap[a-z]*|bedrooms?|bath[a-z]*|zolder|kelder|etage|verdieping|floor|hall)(?![a-z])', 'i');
    function isStationType(d) { return d.Type === 'Wind' || d.Type === 'Rain' || d.Type === 'UV'; }
    /* The devices that measure outdoors: { idx: reason }. items: prepared items ({ kind, idx, name, plans, dev }),
       planById: plan idx to { name }, esettings: the Energy Dashboard settings or null. Any one of these is enough:
       the Energy Dashboard's outside sensor; an outdoor word in the device name; a plan with an outdoor name (a device in
       several plans counts only when every plan it is in is outdoor: one indoor plan makes it indoor); a Wind, Rain or UV
       type, a Visibility or Solar Radiation sub type; weather service hardware (RE_WEATHER_HW). There is deliberately no
       "same hardware as a weather station" rule: RFXtrx and Netatmo put indoor sensors on the hardware of an outdoor one.
       A Temp + Humidity + Baro sensor or a lux sensor alone is not outdoor (a weather station is indoors too). */
    function outdoorOf(items, planById, esettings) {
        var devs = (Array.isArray(items) ? items : []).filter(function (it) { return it && it.kind === 'device' && it.dev; }), out = {};
        var res = resolveEnergyRoles(devs.map(function (it) { return it.dev; }), esettings, []);
        var es = res.by.outside && res.by.outside.source === 'settings' ? res.by.outside : null;
        function outdoorPlans(plans) {
            var known = (plans || []).filter(function (p) { return planById && planById[p]; });
            return known.length > 0 && known.every(function (p) { var nm = planById[p].name; return RE_OUTDOOR.test(nm) && !RE_INDOOR_PLAN.test(nm); });
        }
        devs.forEach(function (it) {
            var d = it.dev, why = '';
            if (es && es.idx === String(it.idx)) why = 'Energy Dashboard outside sensor';
            else if (RE_OUTDOOR.test(it.name) || outdoorPlans(it.plans)) why = 'Outdoor name';
            else if (isStationType(d) || /^(Visibility|Solar Radiation)$/.test(String(d.SubType || ''))) why = 'Weather type';
            else if (RE_WEATHER_HW.test(String(d.HardwareType || ''))) why = 'Weather service hardware';
            if (why) out[String(it.idx)] = why;
        });
        return out;
    }
    /* getforecastconfig reply to "a location is set", the test weather-forecast makes itself (a missing value, NaN
       and 1,1 mean not configured). Only a yes or no is kept, never the coordinates. null: the setting could not be read
       (an unusable or ERR reply, or a failed request), which is not the same as "not set". */
    function forecastLocationFrom(reply) {
        if (!reply || typeof reply !== 'object' || reply.status === 'ERR') return null;
        var lat = reply.Latitude, lon = reply.Longitude, a = parseFloat(lat), b = parseFloat(lon);
        return !(!lat || !lon || isNaN(a) || isNaN(b) || (a === 1 && b === 1));
    }
    /* window.my_config (the page's config): rights 2 is an admin; the Domoticz log widget needs one (the cameras only need the
       camera list to be readable, which getcameras reports) */
    function isAdmin(cfg) { return !!(cfg && typeof cfg === 'object' && +cfg.userrights === 2); }
    /* getcameras entries that can be shown: not disabled, in name order */
    function camerasUsable(list) {
        return (Array.isArray(list) ? list : []).filter(function (c) { return c && typeof c === 'object' && c.idx != null && String(c.Enabled) !== 'false'; })
            .sort(function (a, b) { return String(a.Name || '').localeCompare(String(b.Name || '')) || cmpIdx(String(a.idx), String(b.idx)); });
    }

    /* ESettings fields in resolution order, with the type each must fit */
    var ES_ROLES = [
        { key: 'p1', field: 'idP1', label: 'Grid (P1)', fit: function (d) { return isP1Energy(d) || isKwhMeter(d); } },
        { key: 'solar', field: 'idSolar', label: 'Solar', fit: isKwhMeter },
        { key: 'gas', field: 'idGas', label: 'Gas', fit: isGasMeter },
        { key: 'water', field: 'idWater', label: 'Water', fit: isWaterCounter },
        { key: 'outside', field: 'idOutsideTempSensor', label: 'Outside temperature', fit: isTempLike },
        { key: 'batSoc', field: 'idBatterySoc', label: 'Battery charge', fit: isPercentage },
        { key: 'batWatt', field: 'idBatteryWatt', label: 'Battery power', fit: always },
        { key: 'batIn', field: 'idBatteryEnergyIn', label: 'Battery energy in', fit: always },
        { key: 'batOut', field: 'idBatteryEnergyOut', label: 'Battery energy out', fit: always },
        { key: 'batVolt', field: 'idBatteryVolt', label: 'Battery voltage', fit: always },
        { key: 'extra1', field: 'idExtra1', extra: 1 },
        { key: 'extra2', field: 'idExtra2', extra: 2 },
        { key: 'extra3', field: 'idExtra3', extra: 3 },
        { key: 'text', field: 'idTextSensor', label: 'Text sensor', fit: isTextLike }
    ];
    var BATTERY_KEYS = ['batSoc', 'batWatt', 'batIn', 'batOut', 'batVolt'];

    function extraLabel(icon) {
        var i = String(icon == null ? '' : icon).toLowerCase();
        return i === 'car' ? 'EV charging' : (i === 'heater' ? 'Heat pump' : 'Other');
    }

    /* devices: raw Domoticz device objects (eligible ones only). esettings: ESettings or null.
       exclude: role keys the user left out (kept in the list with excluded: true).
       Returns { list, by, extras, configured, lost }. Every entry: { key, label, idx, name, dev, source, excluded, note? }
       (note: why the ESettings device was not used when a guess took its place; lost: the same for roles nothing replaced).
       ESettings win when the id is a listed device of the right type; heuristics (Type plus name)
       only fill roles ESettings left unset, on devices no role has taken. */
    function resolveEnergyRoles(devices, esettings, exclude) {
        var devs = (Array.isArray(devices) ? devices : []).filter(function (d) { return d && d.idx != null; })
            .slice().sort(function (a, b) { return cmpIdx(String(a.idx), String(b.idx)); });
        var byIdx = {};
        devs.forEach(function (d) { byIdx[String(d.idx)] = d; });
        var es = esettings && typeof esettings === 'object' ? esettings : {};
        var excl = Array.isArray(exclude) ? exclude : [];
        var used = {}, list = [], by = {}, notes = {};
        function add(key, label, d, source) {
            var e = { key: key, label: label, idx: String(d.idx), name: String(d.Name == null ? '' : d.Name) || ('#' + d.idx),
                      dev: d, source: source, excluded: excl.indexOf(key) >= 0 };
            if (source === 'guessed' && notes[key]) e.note = notes[key];
            used[e.idx] = 1; list.push(e); by[key] = e;
            return e;
        }
        var configured = false;
        ES_ROLES.forEach(function (r) {
            var raw = es[r.field];
            if (isUnsetId(raw)) return;
            var sid = String(parseInt(String(raw).trim(), 10));
            var d = byIdx[sid];
            if (!d) { notes[r.key] = 'settings device ' + sid + ' not usable (unused, hidden or not listed)'; return; }
            if (used[String(d.idx)]) { notes[r.key] = 'settings device ' + sid + ' not usable (already used by another role)'; return; }
            var label = r.extra ? extraLabel(es['Extra' + r.extra + 'Icon']) : r.label;
            if (r.fit && !r.fit(d)) { notes[r.key] = 'settings device ' + sid + ' not usable (wrong device type)'; return; }
            add(r.key, label, d, 'settings');
            configured = true;
        });
        /* heuristics, only for roles still unset, on unused devices */
        function guess(key, label, test, nameRe) {
            if (by[key]) return;
            for (var i = 0; i < devs.length; i++) {
                var d = devs[i];
                if (used[String(d.idx)] || !test(d)) continue;
                if (nameRe && !nameRe.test(String(d.Name == null ? '' : d.Name))) continue;
                add(key, label, d, 'guessed');
                return;
            }
        }
        guess('p1', 'Grid (P1)', isP1Energy);
        guess('gas', 'Gas', isGasMeter);
        guess('solar', 'Solar', isKwhMeter, RE_SOLAR);
        guess('water', 'Water', isWaterCounter, RE_WATER);
        guess('outside', 'Outside temperature', isTempLike, RE_OUTSIDE);
        guess('batSoc', 'Battery charge', isPercentage, RE_BATT);
        guess('batWatt', 'Battery power', function (d) { return d.Type === 'Usage'; }, RE_BATT);
        guess('cop', 'Heat pump COP', isCustomSensor, RE_COP);
        guess('ev', 'EV charging', isPowerLike, RE_EV);
        guess('heatpump', 'Heat pump', isPowerLike, RE_HP);
        var extras = list.filter(function (e) { return /^extra\d$/.test(e.key) || e.key === 'ev' || e.key === 'heatpump'; });
        /* roles ESettings named but could not use and no guess replaced */
        var lost = [];
        ES_ROLES.forEach(function (r) { if (notes[r.key] && !by[r.key]) lost.push({ key: r.key, label: r.extra ? extraLabel(es['Extra' + r.extra + 'Icon']) : r.label, note: notes[r.key] }); });
        return { list: list, by: by, extras: extras, configured: configured, lost: lost };
    }

    /* getenergydashboarddevices reply -> { settings, state }. state: 'ok' (settings read; they may still be
       empty), 'failed' (network error, ERR, 403, unreadable reply) or 'empty' (read fine, nothing configured). */
    function energyLoadState(reply, failed) {
        if (failed || !reply || typeof reply !== 'object' || reply.status !== 'OK') return { settings: null, state: 'failed' };
        var es = reply.result && reply.result.ESettings;
        if (!es || typeof es !== 'object' || Array.isArray(es)) return { settings: null, state: 'empty' };
        var any = ES_ROLES.some(function (r) { return !isUnsetId(es[r.field]); });
        return { settings: es, state: any ? 'ok' : 'empty' };
    }

    /* drop opt-out keys for roles that no longer exist in the current role list */
    function pruneExclude(exclude, roleKeys) {
        return (Array.isArray(exclude) ? exclude : []).filter(function (k) { return roleKeys.indexOf(k) >= 0; });
    }

    /* The role list the options step shows: eligible devices only (hidden, unused and, with
       favoritesOnly, non-favourites are out), same inputs as generate(). */
    function energyRoles(data, opts) {
        data = data || {};
        var o = normaliseOpts(opts);
        var devs = prepare(data, o).items.filter(function (it) {
            return it.kind === 'device' && (!o.favoritesOnly || it.fav);
        }).map(function (it) { return it.dev; });
        return resolveEnergyRoles(devs, data.energySettings, o.energyExclude);
    }

    /* The energy roles of the eligible devices plus the widget factories both energy-based templates use
       (energy and insights). pool: prepared items; esettings: ESettings or null. Pushes the left-out roles to
       `skipped`. Returns { devItems, res, by, placed, live, fromSettings, has, mk, pick, tile, statOr, compactTile,
       summary(key), chart(key, chartType, title), secs, section(key, title, bands, headerless) }. A role's device is
       in `placed` from the start; section() appends to secs. */
    /* The widget factories every builder uses. pool: prepared items. Returns { devItems, itemOf, has, mk, pick, secs,
       section }. mk(widget, role, r, config, extra): r is { idx } of a device in the pool (or null for a synthetic
       widget named extra.name). section(key, title, bands, headerless) appends to secs; empty sections are dropped. */
    function baseKit(pool, o, registry) {
        var devItems = pool.filter(function (it) { return it.kind === 'device'; });
        var itemOf = {}, rank = 0, secs = [];
        devItems.forEach(function (it) { itemOf[it.idx] = it; });
        function has(t) { return hasType(t, registry); }
        function mk(widget, role, r, config, extra) {
            var base = r ? itemOf[r.idx] : null;
            var it = { kind: base ? 'device' : 'synthetic', idx: base ? base.idx : '', name: base ? base.name : (extra && extra.name) || widget,
                       dev: base ? base.dev : null, plans: [], fav: base ? base.fav : false, tier: base ? base.tier : 0, widget: widget, role: role,
                       compact: false, wide: false, config: config, rank: rank++, section: 'energy', guessed: !!(r && r.source === 'guessed') };
            it.limits = limitsFor(widget, false, registry);
            return it;
        }
        /* first widget type the registry knows */
        function pick(role, r, types, mkConfig) {
            for (var i = 0; i < types.length; i++) if (has(types[i])) return mk(types[i], role, r, mkConfig(types[i]));
            return null;
        }
        /* a section of bands into secs (its items get the section key); empty sections are dropped */
        function section(key, title, bands, headerless) {
            var items = [];
            bands.forEach(function (b) { b.items.forEach(function (it) { it.section = key; items.push(it); }); });
            if (items.length) secs.push({ key: key, title: title, items: items, bands: bands, headerless: !!headerless });   /* layoutSections drops the header only when the section before it emitted */
        }
        return { devItems: devItems, itemOf: itemOf, has: has, mk: mk, pick: pick, secs: secs, section: section };
    }
    function energyKit(pool, o, registry, esettings, skipped) {
        var B = baseKit(pool, o, registry), devItems = B.devItems, has = B.has, mk = B.mk, pick = B.pick;
        var res = resolveEnergyRoles(devItems.map(function (it) { return it.dev; }), esettings, o.energyExclude);
        var by = res.by, placed = {};
        res.list.forEach(function (r) {
            placed[r.idx] = 1;   /* a role's device is never offered again, also when the role is left out */
            if (r.excluded) skipped.push({ idx: r.idx, name: r.name, reason: 'Left out (' + r.label + ')' });
        });
        function live(key) { return by[key] && !by[key].excluded ? by[key] : null; }
        function fromSettings(key) { var r = live(key); return r && r.source === 'settings' ? r : null; }
        function tile(role, r) {
            return mk('dz-device', role, r, { deviceIdx: r.idx });
        }
        /* sensors are compact tiles when the compact option is on */
        function compactTile(it) { it.compact = o.compact !== false; return it; }
        function statOr(role, r, label, graph) {
            return pick(role, r, ['stat-counter', 'dz-device'], function (t) {
                return t === 'stat-counter' ? { deviceIdx: r.idx, label: label, showGraph: !!graph } : { deviceIdx: r.idx };
            });
        }
        /* the summary widget of a meter role (p1, solar, gas, water); null when the role is absent or left out */
        function summary(key) {
            var r = live(key);
            if (!r) return null;
            if (key === 'p1') {
                if (isP1Energy(r.dev) && DD_FILTER.p1(r.dev) && has('p1-electricity')) return mk('p1-electricity', 'p1', r, { deviceIdx: r.idx, showPrice: true });
                if (isKwhMeter(r.dev) && DD_FILTER.kwh(r.dev) && has('kwh-summary')) return mk('kwh-summary', 'p1', r, { deviceIdx: r.idx, colorToken: energyKwhToken(r.name) });
                return statOr('p1', r, 'Grid', false);
            }
            if (key === 'solar') {
                return DD_FILTER.kwh(r.dev) && has('kwh-summary') ? mk('kwh-summary', 'solar', r, { deviceIdx: r.idx, colorToken: 'solar' }) : statOr('solar', r, 'Solar', false);
            }
            if (key === 'gas') {
                return DD_FILTER.gas(r.dev) && has('gas-summary') ? mk('gas-summary', 'gas', r, { deviceIdx: r.idx }) : statOr('gas', r, 'Gas', false);
            }
            /* water-summary lists the devices DD_FILTER.water accepts; any other counter stays a stat-counter */
            return DD_FILTER.water(r.dev) && has('water-summary') ? mk('water-summary', 'water', r, { deviceIdx: r.idx }) : statOr('water', r, 'Water', false);
        }
        /* an energy-chart of a role's device; the chart's picker only lists counters */
        function chart(key, chartType, title) {
            var r = live(key);
            if (!r || !has('energy-chart') || !DD_FILTER.counter(r.dev)) return null;
            return mk('energy-chart', 'chart', r, { deviceIdx: r.idx, chartType: chartType, title: title });
        }
        return { devItems: devItems, res: res, by: by, placed: placed, live: live, fromSettings: fromSettings, has: has,
                 mk: mk, pick: pick, tile: tile, statOr: statOr, compactTile: compactTile, summary: summary, chart: chart, secs: B.secs, section: B.section };
    }

    /* Energy template: sections of bands, built from the resolved roles. Returns
       [{ key, title, items, bands }]; bands are { band, items } in section order (pairs: summary, chart). */
    function buildEnergy(pool, o, registry, esettings, skipped) {
        var K = energyKit(pool, o, registry, esettings, skipped);
        var devItems = K.devItems, res = K.res, by = K.by, placed = K.placed, secs = K.secs, section = K.section;
        var live = K.live, fromSettings = K.fromSettings, has = K.has, mk = K.mk, pick = K.pick, tile = K.tile;
        var statOr = K.statOr, compactTile = K.compactTile;
        /* items into bands by their widget, in the order given */
        function grouped(items) { return assignBands(items.filter(Boolean), 'energy', o, true); }

        /* Top: the Energy Dashboard widget (it reads ESettings itself), then self-sufficiency, battery, SoC gauge */
        var top = [];
        var cfg = res.list.filter(function (r) { return r.source === 'settings' && !r.excluded; });
        if (cfg.length && has('energy-dashboard')) {
            var any = function (keys) { return keys.some(function (k) { return fromSettings(k); }); };
            top.push(mk('energy-dashboard', 'dash', null, {
                showWeather: !!fromSettings('outside'), showSolar: !!fromSettings('solar'), showGas: !!fromSettings('gas'),
                showHouse: !!fromSettings('p1'), showWater: !!fromSettings('water'), showBattery: any(BATTERY_KEYS),
                showBalance: !!(fromSettings('p1') || fromSettings('solar')), refreshInterval: 60
            }, { name: 'Energy dashboard' }));
        }
        if (fromSettings('p1') && fromSettings('solar') && has('self-sufficiency')) {
            top.push(mk('self-sufficiency', 'balance', null, { showGauge: true }, { name: 'Self-sufficiency' }));
        }
        if (BATTERY_KEYS.some(function (k) { return fromSettings(k); }) && has('battery-status')) {
            top.push(mk('battery-status', 'battery', null, { useEnergyDashboard: true }, { name: 'Battery' }));
        }
        var soc = live('batSoc');
        if (soc) {
            top.push(pick('battery', soc, ['gauge', 'stat-counter', 'dz-device'], function (t) {
                if (t === 'gauge') return { deviceIdx: soc.idx, title: 'Battery charge', min: 0, max: 100, unit: '%',
                    ranges: [{ from: 0, to: 20, color: '#df2d3a' }, { from: 20, to: 50, color: '#ffb300' }, { from: 50, to: 100, color: '#66bb6a' }] };
                return t === 'stat-counter' ? { deviceIdx: soc.idx, label: 'Battery charge', showGraph: false } : { deviceIdx: soc.idx };
            }));
        }
        /* the dashboard and its companions share one row at h4 or more. A companion that cannot take that height or
           its split moves to Consumers (the SoC one first, as a stat-counter), so the dashboard never drops below h4 */
        var feat = top.filter(Boolean), socMoved = null, movedOut = [];
        function featureFits(list) {
            var sp = FEATURE_SPLITS[list.length];
            if (!sp) return false;
            var hs = [bandH('feature', o), FEATURE_MIN_H];
            return sp[0].every(function (w, i) { var L = itemLimits(list[i]); return w >= L.minW && w <= L.maxW; }) &&
                   hs.some(function (h) { return list.every(function (it) { return acceptsH(it, h); }); });
        }
        while (feat.length > 1 && !featureFits(feat)) {
            var out = soc ? feat.filter(function (it) { return it.widget !== 'energy-dashboard' && it.config.deviceIdx === soc.idx; })[0] : null;
            if (out) socMoved = statOr('battery', soc, 'Battery charge', false);
            else { out = feat[feat.length - 1]; if (out.widget === 'energy-dashboard') break; movedOut.unshift(out); }
            feat = feat.filter(function (it) { return it !== out; });
        }
        section('energy-top', 'Energy overview', feat.length ? [{ band: 'feature', items: feat }] : []);

        /* Now: one pair per meter (summary 8 + chart 16); a meter without a chart puts its summary in the kpi / tile band */
        var now = [], pairs = [], p1 = live('p1'), solar = live('solar'), gas = live('gas'), water = live('water');
        function meter(key, chartType, title) {
            var summary = K.summary(key), ch = K.chart(key, chartType, title);
            if (summary && ch) pairs.push({ band: 'pair', items: [summary, ch] });
            else if (summary) now.push(summary);
            else if (ch) now.push(ch);
        }
        meter('p1', 'day', 'Grid, today');
        meter('solar', 'day', 'Solar, today');
        meter('gas', 'week', 'Gas, last 7 days');
        meter('water', 'week', 'Water, last 7 days');
        [p1, solar, gas, water].forEach(function (r) { if (r) placed[r.idx] = 1; });
        section('energy-now', 'Now', grouped(now).concat(pairs));

        /* Consumers: kpi (battery, EV, heat pump), tile (COP, weather), text */
        var cons = [], batW = live('batWatt');
        if (socMoved) cons.push(socMoved);
        movedOut.forEach(function (it) { cons.push(it); });
        if (batW) cons.push(statOr('battery', batW, 'Battery power', true));
        res.extras.forEach(function (r) {
            if (r.excluded) return;
            cons.push(statOr(r.key === 'ev' || r.label === 'EV charging' ? 'ev' : (r.label === 'Heat pump' ? 'heatpump' : 'extra'), r,
                             r.label === 'Other' ? r.name : r.label, true));
        });
        var cop = live('cop');
        if (cop) {
            cons.push(pick('cop', cop, ['gauge', 'stat-counter', 'dz-device'], function (t) {
                if (t === 'gauge') return { deviceIdx: cop.idx, title: 'Heat pump COP', min: 0, max: 8, unit: '' };
                return t === 'stat-counter' ? { deviceIdx: cop.idx, label: 'Heat pump COP', showGraph: true } : { deviceIdx: cop.idx };
            }));
        }
        if (fromSettings('gas') && fromSettings('outside') && has('energy-weather')) {
            cons.push(mk('energy-weather', 'weather', null, { mode: 'heat' }, { name: 'Energy weather' }));
        }
        var txt = live('text');
        if (txt) {
            var ct = pick('text', txt, DD_FILTER.text(txt.dev) ? ['text-sensor', 'dz-device'] : ['dz-device'], function (t) {
                return t === 'text-sensor' ? { deviceIdx: txt.idx, showTitle: true } : { deviceIdx: txt.idx };
            });
            if (ct) { ct.wide = true; cons.push(ct); }
        }
        [batW, cop, txt].forEach(function (r) { if (r) placed[r.idx] = 1; });
        /* kwh-top-consumers ranks the kWh meters it can read, so it is only worth a widget with two or more of them */
        if (has('kwh-top-consumers') && devItems.filter(function (it) { return topConsumerOk(it.dev); }).length >= 2) {
            cons.push(mk('kwh-top-consumers', 'consumers', null, {}, { name: 'Top consumers' }));
        }
        cons = cons.filter(Boolean);
        section('energy-consumers', 'Consumers', grouped(cons));

        /* More: the waterflow sensors and the energy-like devices nobody took */
        var more = [];
        devItems.filter(function (it) { return it.dev.SubType === 'Waterflow' && !placed[it.idx]; }).forEach(function (it) {
            if (has('dz-device')) { more.push(compactTile(mk('dz-device', 'waterflow', { idx: it.idx }, { deviceIdx: it.idx }))); placed[it.idx] = 1; }
        });
        devItems.filter(function (it) {
            return !placed[it.idx] && /^(p1|gas|kwh|meter)$/.test(it.role);
        }).sort(cmpItems).forEach(function (it) { more.push(compactTile(tile('meter', { idx: it.idx }))); });
        section('energy-more', 'Other energy devices', grouped(more), true);   /* small compact tiles: they follow Consumers without a header of their own */

        return secs;
    }

    /* a chart widget for a device the widget's own picker lists (filter); null otherwise */
    function devChart(K, it, widget, filter, config) {
        return it && filter(it.dev) && K.has(widget) ? K.mk(widget, 'chart', { idx: it.idx }, config) : null;
    }
    /* one custom-chart over temperature sensors (at most INSIGHTS_OVERLAY) */
    function overlayConfig(temps, title, period) {
        var cc = { range: PERIOD_MAP.custom[period], title: title, showLegend: true };
        temps.slice(0, INSIGHTS_OVERLAY).forEach(function (it, i) { cc['device' + (i + 1)] = String(it.idx); cc['metric' + (i + 1)] = 'te'; });
        return cc;
    }
    /* the sensors past the chart's limit are not in it: say so (they may still be shown elsewhere) */
    function overlayCapNote(temps, skipped) {
        if (!skipped) return;
        temps.slice(INSIGHTS_OVERLAY).forEach(function (it) { skipped.push({ idx: it.idx, name: it.name, reason: 'Not in the all-rooms chart (' + INSIGHTS_OVERLAY + ' max)' }); });
    }
    function tempOverlay(K, temps, title, period) {
        return K.mk('custom-chart', 'chart', null, overlayConfig(temps, title, period), { name: title });
    }
    /* the temperature sensors in room order (then the unassigned ones); rooms: the first INSIGHTS_ROOMS rooms with a sensor,
       { plan, it } each. accept(it) leaves sensors out. */
    function indoorTemps(devItems, o, plans, accept, maxRooms) {
        var inRoom = {}, rooms = [], temps = [];
        devItems.forEach(function (it) {
            if (!DD_FILTER.temp(it.dev) || !accept(it)) return;
            var sec = sectionOf(it, o);
            if (sec === null) return;
            (inRoom[sec] = inRoom[sec] || []).push(it);
        });
        (plans || []).forEach(function (p) {
            var list = inRoom[p.idx];
            if (!list) return;
            list.forEach(function (it) { temps.push(it); });
            if (rooms.length < (maxRooms || INSIGHTS_ROOMS)) rooms.push({ plan: p, it: list[0] });
        });
        (inRoom.unassigned || []).forEach(function (it) { temps.push(it); });
        return { temps: temps, rooms: rooms };
    }
    /* Room temperature charts (Insights Climate, the Temperature goal's Graphs): one temperature-graph for each of the
       first INSIGHTS_ROOMS rooms that has a temperature sensor, then one chart over the sensors. devItems: sorted
       device items, accept(it) leaves sensors out (Temperature leaves the outdoor ones out). Entries may be null. */
    function roomTempCharts(K, devItems, o, plans, accept, noOverlay, maxRooms, skipped) {
        var period = o.period, ir = indoorTemps(devItems, o, plans, accept, maxRooms), rooms = ir.rooms, temps = ir.temps;
        var out = rooms.map(function (rm) {
            return devChart(K, rm.it, 'temperature-graph', DD_FILTER.temp,
                            { deviceIdx: rm.it.idx, chartType: PERIOD_MAP.temp[period], title: headerText(rm.plan.name, 'Room') });
        });
        if (!noOverlay && temps.length >= 2 && K.has('custom-chart')) overlayCapNote(temps, skipped);
        temps = temps.slice(0, INSIGHTS_OVERLAY);
        if (!noOverlay && temps.length >= 2 && K.has('custom-chart')) out.push(tempOverlay(K, temps, 'Temperatures', period));
        return out;
    }

    function itemsOf(secs) {
        var out = [];
        secs.forEach(function (s) { s.items.forEach(function (it) { out.push(it); }); });
        return out;
    }
    /* Temperature template, post section "Graphs": a temperature-graph for the first rooms with an indoor sensor and one
       chart over the sensors. src is the device list before the combo pairing; returns sections (maybe none). */
    function temperatureGraphs(src, o, registry, plans, outdoor, noOverlay, skipped) {
        var K = baseKit(src, o, registry), devItems = K.devItems.slice().sort(cmpItems);
        var items = roomTempCharts(K, devItems, o, plans, function (it) { return !outdoor[it.idx]; }, noOverlay, undefined, skipped).filter(Boolean);
        if (items.length) K.section('temperature-graphs', 'Graphs', [{ band: 'chart', items: items }]);
        return K.secs.map(function (s) { s.energy = true; return s; });
    }

    /* Insights template: charts to analyse, over the period the user picked (o.period). Sections of bands as
       buildEnergy returns them: Today (kpi), Energy history, Climate, Weather (chart bands). A chart is only
       built for a device the widget's own picker would list (DD_FILTER); empty sections are dropped. */
    function buildInsights(pool, o, registry, esettings, skipped, plans) {
        var K = energyKit(pool, o, registry, esettings, skipped);
        var has = K.has, mk = K.mk, secs = K.secs, section = K.section, period = o.period;   /* o is normalised */
        function charts(items) { items = items.filter(Boolean); return items.length ? [{ band: 'chart', items: items }] : []; }
        function dev(it, widget, filter, config) { return devChart(K, it, widget, filter, config); }
        var devItems = K.devItems.slice().sort(cmpItems);

        /* the meters: energy roles in a fixed order, then the other counters nobody took */
        var meters = [];
        ['p1', 'solar', 'gas', 'water'].forEach(function (k) { if (K.live(k)) meters.push({ r: K.live(k), label: K.live(k).label }); });
        K.res.extras.forEach(function (r) { if (!r.excluded) meters.push({ r: r, label: r.label === 'Other' ? headerText(r.name, 'Meter') : r.label }); });
        devItems.forEach(function (it) {
            if (K.placed[it.idx] || !/^(p1|gas|kwh|meter)$/.test(it.role)) return;
            K.placed[it.idx] = 1;
            meters.push({ r: { idx: it.idx, dev: it.dev, name: it.name }, label: headerText(it.name, 'Meter') });
        });
        /* chartable meters first (stable: role order is kept within each group), then the cap; a meter the chart picker
           would not list still gets its Today kpi while it is within the cap */
        meters = meters.filter(function (m) { return DD_FILTER.counter(m.r.dev); })
            .concat(meters.filter(function (m) { return !DD_FILTER.counter(m.r.dev); }));
        meters.slice(INSIGHTS_METERS).forEach(function (m) {
            skipped.push({ idx: m.r.idx, name: m.r.name, reason: 'Over the meter limit (' + INSIGHTS_METERS + ')' });
        });
        meters = meters.slice(0, INSIGHTS_METERS);

        /* Today: a kpi per meter and the outside temperature */
        var today = meters.map(function (m) {
            var r = m.r;
            if (isKwhMeter(r.dev) && DD_FILTER.kwh(r.dev) && has('kwh-summary')) return mk('kwh-summary', 'kwh', r, { deviceIdx: r.idx, colorToken: energyKwhToken(r.name) });
            if (DD_FILTER.gas(r.dev) && has('gas-summary')) return mk('gas-summary', 'gas', r, { deviceIdx: r.idx });
            /* DD's stat-counter has no device filter, and real meters carry a SwitchType string ('Energy', 'Gas', 'Water') */
            if (has('stat-counter')) return mk('stat-counter', 'meter', r, { deviceIdx: r.idx, label: m.label, showGraph: true });
            if (!(has('energy-chart') && DD_FILTER.counter(r.dev))) skipped.push({ idx: r.idx, name: r.name, reason: 'No widget type available for this meter' });
            return null;
        });
        var outside = K.live('outside'), overKpi = null;
        if (outside && DD_FILTER.temp(outside.dev) && DD_FILTER.numeric(outside.dev) && has('stat-counter')) {
            if (today.filter(Boolean).length < INSIGHTS_KPIS) today.push(mk('stat-counter', 'temp', outside, { deviceIdx: outside.idx, label: 'Outside', showGraph: true }));
            else overKpi = outside;   /* reported below, unless the Climate chart shows it */
        }
        var kpis = assignBands(today.filter(Boolean), 'insights', o, true);

        /* Energy history: the picked period for every meter, the next longer one and the year comparison for the first */
        var types = PERIOD_MAP.energy[period], hist = [], longer = [];
        function energyChart(m, type) {
            var r = m.r;
            return has('energy-chart') && DD_FILTER.counter(r.dev)
                ? mk('energy-chart', 'chart', r, { deviceIdx: r.idx, chartType: type, title: m.label + ', ' + ENERGY_TYPE_LABEL[type] }) : null;
        }
        var main = meters.filter(function (m) { return DD_FILTER.counter(m.r.dev); })[0];
        meters.forEach(function (m) {
            hist.push(energyChart(m, types[0]));
            if (m === main) {
                types.slice(1).forEach(function (t) { longer.push(energyChart(m, t)); });
                longer.push(energyChart(m, PERIOD_MAP.energyCompare));
            }
        });
        /* the KPI row and the history charts share one section (and one header) */
        section('insights-energy', 'Today and history', kpis.concat(charts(hist.concat(longer))));
        if (secs.length && secs[secs.length - 1].key === 'insights-energy') secs[secs.length - 1].cap = INSIGHTS_KPIS + INSIGHTS_METERS + 3;   /* the KPI row and the charts: what two sections held before */

        /* Climate: the temperature graph of the first room that has a sensor, then one chart over the sensors (12 | 12) */
        var climate = roomTempCharts(K, devItems, o, plans, always, false, 1, skipped);
        if (overKpi) {
            /* the Outside reading that found no KPI slot is still in the Climate chart when that chart lists it: then nothing is missing */
            var graphed = climate.some(function (w) { return w && w.widget === 'custom-chart' && w.config && Object.keys(w.config).some(function (k) { return /^device\d+$/.test(k) && String(w.config[k]) === String(overKpi.idx); }); });
            if (!graphed) skipped.push({ idx: overKpi.idx, name: overKpi.name, reason: 'Over the KPI row limit (' + INSIGHTS_KPIS + ')' });
        }

        /* Weather: rain, wind (and its direction), barometer with its 24 hour graph */
        function first(filter) { return devItems.filter(function (it) { return filter(it.dev); })[0] || null; }
        var rain = first(DD_FILTER.rain), wind = first(DD_FILTER.wind), baro = first(DD_FILTER.baro), weather = [];
        weather.push(dev(rain, 'rain-chart', DD_FILTER.rain, rain && { deviceIdx: rain.idx, chartType: PERIOD_MAP.rain[period], title: 'Rain' }));
        weather.push(dev(wind, 'wind-chart', DD_FILTER.wind, wind && { deviceIdx: wind.idx, chartType: PERIOD_MAP.wind[period], title: 'Wind' }));
        weather.push(dev(wind, 'wind-chart', DD_FILTER.wind, wind && { deviceIdx: wind.idx, chartType: PERIOD_MAP.windDirection, title: 'Wind direction' }));
        weather.push(dev(baro, 'baro', DD_FILTER.baro, baro && { deviceIdx: baro.idx, showGraph: true }));
        section('insights-climate', 'Climate and weather', charts(climate.concat(weather)));
        return secs;
    }

    /* ── weather, wall panel, system ───────────────────────────────── */

    var WALL_CAMERAS = 3;
    function nowSpec(type) { return SPEC_BY_TYPE[type]; }
    /* What the weather widgets read: the outdoor temperature (the Energy Dashboard's outside sensor, else the first
       outdoor temperature sensor), the first wind device and a barometer (an outdoor one first: pressure is the same
       indoors). devItems: device items; outdoor: outdoorOf(). Returns { temp, wind, baro, outTemps } (items or null). */
    function weatherPick(devItems, outdoor, esettings) {
        var sorted = devItems.slice().sort(cmpItems);
        function first(filter, only) { return sorted.filter(function (it) { return filter(it.dev) && (!only || only(it)); })[0] || null; }
        var outTemps = sorted.filter(function (it) { return outdoor[it.idx] && DD_FILTER.temp(it.dev) && DD_FILTER.numeric(it.dev); });
        var res = resolveEnergyRoles(devItems.map(function (it) { return it.dev; }), esettings, []);
        var es = res.by.outside && res.by.outside.source === 'settings' ? res.by.outside : null;
        outTemps = outTemps.filter(function (it) { return it.dev.HaveTimeout !== true; }).concat(outTemps.filter(function (it) { return it.dev.HaveTimeout === true; }));
        var temp = es ? sorted.filter(function (it) { return it.idx === es.idx && DD_FILTER.temp(it.dev) && DD_FILTER.numeric(it.dev); })[0] || null : null;
        if (!temp) temp = outTemps[0] || null;
        return { temp: temp, wind: first(DD_FILTER.wind), baro: first(DD_FILTER.baro, function (it) { return outdoor[it.idx]; }) || first(DD_FILTER.baro), outTemps: outTemps };
    }
    /* the weather widget of a pick (null without a temperature sensor) */
    function weatherNow(K, pk) {
        if (!pk.temp || !K.has('weather')) return null;
        return K.mk('weather', 'weather', { idx: pk.temp.idx }, nowSpec('weather').build([pk.temp.idx, pk.wind && pk.wind.idx, pk.baro && pk.baro.idx], {}));
    }

    /* Weather template: one section. The weather, sun, moon and forecast widgets share the first row (a row that cannot
       reach the full width, with no location, takes the next widgets); the outdoor charts follow, with up to three other
       outdoor sensors as tiles among them (fill bands, see packFill); more sensors are tile rows after the charts.
       ctx: { outdoor, location }. A forecast and the sun need a location (the forecast is fetched from Open-Meteo by
       the viewer's browser). */
    var WEATHER_FLOW_TILES = 3, WALL_BLOCK_MAX = 16, WALL_SCENE_TILES = 8;   /* wall panel: scenes in the block at most / as tiles at most */
    function buildWeather(pool, o, registry, esettings, ctx) {
        var K = baseKit(pool, o, registry), has = K.has, mk = K.mk, period = o.period, section = K.section;
        var devItems = K.devItems.slice().sort(cmpItems), pk = weatherPick(devItems, ctx.outdoor, esettings);
        function dev(it, widget, filter, config) { return devChart(K, it, widget, filter, config); }
        /* weather 8 | forecast 8 | sun 4 | moon 4 (the 4 column family: sun and moon are at least 2 wide, but 3 would leave it) */
        var now = [weatherNow(K, pk)];
        if (ctx.location && has('weather-forecast')) now.push(mk('weather-forecast', 'forecast', null, nowSpec('weather-forecast').build([], { days: 7 }), { name: 'Forecast' }));
        if (ctx.location && has('sun-info')) now.push(mk('sun-info', 'sun', null, nowSpec('sun-info').build([], {}), { name: 'Sun' }));
        if (has('moon-phase')) now.push(mk('moon-phase', 'moon', null, nowSpec('moon-phase').build([], {}), { name: 'Moon' }));
        now = now.filter(Boolean);
        /* the other outdoor sensors as tiles: temperature, humidity, UV, lux, visibility (wind and rain have their charts) */
        var others = devItems.filter(function (it) {
            return ctx.outdoor[it.idx] && it !== pk.temp && (it.role === 'temp' || it.role === 'weather') && !DD_FILTER.wind(it.dev) && !DD_FILTER.rain(it.dev);
        }).map(function (it) {
            var t = mk('dz-device', it.role, { idx: it.idx }, { deviceIdx: it.idx });
            t.compact = o.compact !== false;
            return t;
        });
        var charts = [];
        if (pk.temp) charts.push(dev(pk.temp, 'temperature-graph', DD_FILTER.temp, { deviceIdx: pk.temp.idx, chartType: PERIOD_MAP.temp[period], title: 'Outdoor temperature' }));
        if (pk.outTemps.length >= 2 && has('custom-chart')) charts.push(tempOverlay(K, pk.outTemps, 'Outdoor temperatures', period));
        var rain = devItems.filter(function (it) { return DD_FILTER.rain(it.dev); })[0] || null;
        charts.push(dev(rain, 'rain-chart', DD_FILTER.rain, rain && { deviceIdx: rain.idx, chartType: PERIOD_MAP.rain[period], title: 'Rain' }));
        charts.push(dev(pk.wind, 'wind-chart', DD_FILTER.wind, pk.wind && { deviceIdx: pk.wind.idx, chartType: PERIOD_MAP.wind[period], title: 'Wind' }));
        charts.push(dev(pk.baro, 'baro', DD_FILTER.baro, pk.baro && { deviceIdx: pk.baro.idx, showGraph: true }));
        charts = charts.filter(Boolean);
        var few = others.length <= WEATHER_FLOW_TILES, flow = charts.concat(few ? others : []), bands = [];
        if (now.length) bands.push({ band: 'now', items: now });
        if (flow.length) bands.push({ band: 'flow', items: flow });
        if (!few) assignBands(others, 'weather', o, true).forEach(function (b) { bands.push(b); });
        section('weather', 'Weather', bands);
        return K.secs;
    }

    /* Wall panel: the hero row (clock, weather, forecast), up to WALL_CAMERAS cameras, the scenes as a side block of the
       favourites, the favourite devices and, with the panel on, one dz-room section per room. ctx: { outdoor, location,
       cameras (usable, in name order), plans, rooms (rooms wanted) }. Returns { hero, secs, alt, scenes }: alt is secs
       without the scenes block (used when it finds no row to join) and scenes the scenes it holds. */
    function buildWallpanel(pool, o, registry, esettings, ctx, skipped, wm, probe) {
        var K = baseKit(pool, o, registry), has = K.has, mk = K.mk, section = K.section, hero = [];
        var pk = weatherPick(K.devItems, ctx.outdoor, esettings);
        if (has('clock')) hero.push({ kind: 'synthetic', idx: '', name: 'Clock', widget: 'clock', role: 'clock', config: {}, hero: 'clock' });
        var wx = weatherNow(K, pk);
        if (wx) { wx.hero = 'item'; hero.push(wx); }
        if (ctx.location && has('weather-forecast')) {
            var fc = mk('weather-forecast', 'forecast', null, nowSpec('weather-forecast').build([], { days: 7 }), { name: 'Forecast' });
            fc.hero = 'item'; hero.push(fc);
        }
        /* the power meter: the grid reading belongs on a wall panel; with it the hero row is four 6 wide widgets */
        var pw = energyKit(pool, o, registry, esettings, []).summary('p1');
        if (pw) { pw.hero = 'item'; hero.push(pw); }
        var cams = [];
        if (has('camera-feed')) {
            ctx.cameras.forEach(function (c, i) {
                if (i < WALL_CAMERAS) cams.push(mk('camera-feed', 'camera', null, nowSpec('camera-feed').build([c.idx], {}), { name: headerText(c.Name, 'Camera ' + c.idx) }));
                else skipped.push({ idx: String(c.idx), name: headerText(c.Name, 'Camera ' + c.idx), reason: 'Over the camera limit (' + WALL_CAMERAS + ')' });
            });
        }
        var scenes = pool.filter(function (it) { return it.kind === 'scene' && it.role === 'scene'; }).sort(cmpItems), act = null, shown = [], secs = K.secs;
        var at = secs.length;
        var tiles = [];
        if (probe) probe.n = scenes.length;
        if (has('quick-actions') && scenes.length >= ACTIONS_MIN) {
            /* The block joins a row of tiles (h3: actionsFit(3) lines) or a camera row (h4: actionsFit(4)). wm (the caller tries
               several) is how many scenes it holds, 0 for none; the others are scene tiles among the favourites, up to
               WALL_SCENE_TILES, and only the rest is reported (the last resort). */
            var m = wm == null ? Math.min(scenes.length, WALL_BLOCK_MAX) : Math.min(wm, scenes.length);
            if (m >= ACTIONS_MIN) {
                shown = scenes.slice(0, m);
                act = actionsItem(nowSpec('quick-actions').build(shown.map(sceneAction)), 'wall-actions');
                secs.push({ key: 'wall-actions', title: 'Scenes', items: [act], bands: [], side: act, headerless: true });
            }
            /* the section holds ROOM_CAP items in all: the cameras and the favourites keep their places */
            var favCount = pool.filter(function (it) { return it.kind === 'device' && it.fav; }).length;
            tiles = scenes.slice(shown.length, shown.length + Math.max(0, Math.min(WALL_SCENE_TILES, ROOM_CAP - cams.length - favCount)));
            scenes.slice(shown.length + tiles.length).forEach(function (it) { skipped.push({ idx: it.idx, name: it.name, reason: 'Over the scenes limit (' + (shown.length + tiles.length) + ')' }); });
        }
        /* the cameras and the favourites are one section: a camera row that cannot reach the full width (one camera is at most
           12 wide) takes favourite tiles, and the scenes block (a section of its own, before it) joins a favourites row */
        var favs = pool.filter(function (it) { return it.kind === 'device' && it.fav && !(pw && it.idx === pw.idx); }).concat(tiles);
        /* a single tile and nothing beside it (no camera, no block) joins the hero row instead of standing alone */
        if (favs.length === 1 && !cams.length && !act && hero.length) { favs[0].hero = 'item'; hero.push(favs.pop()); }
        /* a lone camera is at most 12 wide: with nothing to share its row (no favourite, no scenes block) it joins the hero row */
        if (cams.length === 1 && !favs.length && !act && hero.length && hero.length < 4) { cams[0].hero = 'item'; hero.push(cams.pop()); }
        section('wall-main', 'Cameras', (cams.length ? [{ band: 'cams', items: cams }] : []).concat(assignBands(favs, 'wallpanel', o, false)));
        if (ctx.rooms && has('dz-room')) {
            var cnt = {};
            pool.forEach(function (it) { if (it.room && it.room !== 'unassigned') cnt[it.room] = (cnt[it.room] || 0) + 1; });
            ctx.plans.forEach(function (pl) {
                if (!cnt[pl.idx]) return;
                var r = { kind: 'synthetic', idx: pl.idx, name: pl.name, dev: null, plans: [], fav: false, widget: 'dz-room', role: 'room', compact: false, wide: false,
                          config: { planIdx: pl.idx }, rank: RANK.room, section: pl.idx, count: cnt[pl.idx] };
                secs.push({ key: pl.idx, title: headerText(pl.name, 'Room'), items: [r], bands: [{ band: 'room', items: [r] }], headerless: false });
            });
        }
        var alt = act ? secs.filter(function (s) { return s.side !== act; }) : null;
        return { hero: hero, secs: secs, alt: alt, scenes: act ? shown : [], actionsAt: at };
    }

    /* System template: one section, two rows. At a glance (h3): status, the top consumers and Activity. Below (h5): the low
       batteries, the timeouts and the Domoticz log (admin accounts only; the log widget needs the rights, for whoever views the
       dashboard too), 6 / 6 / 12 wide. A lone widget in the second row moves up to the first, so no row has a gap. */
    function buildSystem(pool, o, registry, skipped, ctx) {
        var K = baseKit(pool, o, registry), has = K.has, mk = K.mk, section = K.section;
        function syn(type, role, name, o2) { return has(type) ? mk(type, role, null, nowSpec(type).build([], o2 || {}), { name: name }) : null; }
        var glance = [syn('system-status', 'monitor', 'System'), syn('kwh-top-consumers', 'consumers', 'Top consumers'), syn('activity-log', 'log', 'Activity', { maxItems: 15 })];
        if (glance[1] && K.devItems.filter(function (it) { return topConsumerOk(it.dev); }).length < 2) glance[1] = null;
        var logs = [syn('battery-monitor', 'monitor', 'Batteries', { threshold: 40, sortBy: 'level' }), syn('timeout-monitor', 'monitor', 'Timeouts', { sortBy: 'lastUpdate' })];
        if (has('domoticz-log')) {
            if (ctx.isAdmin) logs.push(syn('domoticz-log', 'log', 'Domoticz log', { maxEntries: 50 }));
            else skipped.push({ idx: '', name: 'Domoticz log', reason: 'Needs an admin account' });
        }
        glance = glance.filter(Boolean); logs = logs.filter(Boolean);
        /* a lone widget in the second row goes up to the first one: no row is left with a gap */
        if (logs.length === 1 && glance.length) glance.push(logs.pop());
        section('system', 'System', [{ band: 'health', items: glance }, { band: 'logs', items: logs }].filter(function (b) { return b.items.length; }));
        return K.secs;
    }

    /* ── generator ─────────────────────────────────────────────────── */

    /* Hero items and sections into widgets. sections: [{ key, title, items, bands? }] (bands: energy sections come
       with their own, in section order). The cap counts headers too (there are no spacers); a pair costs 2 and is
       never split (with one slot left the summary goes on alone). A section holding only a dz-room gets no header
       (the room widget shows its own title); in dense mode neighbouring room-only sections share rows.
       Returns { widgets, placed, labels, kinds, bands (widget id to the band of its row), sections, dropped, warnings }. */
    var PANEL_MARGIN = 2;   /* auto: the panel may be this many rows taller than the main area (at the rooms' minimum height) */
    function layoutSections(hero, sections, o, registry, panel) {
        if (!panel) return finishLayout(layoutOnce(hero, sections, o, registry, null));
        var cand = sections.filter(isRoomOnly).length, auto = o.roomPanel !== 'all', r = null, k, reason = '';
        var RLm = limitsFor('dz-room', false, registry);
        if (!cand) reason = 'norooms';
        /* auto: the most rooms (in order) whose minimum heights fit the main area plus a margin; the main area gets
           narrower and shorter or longer with every try, so each count is laid out. all: every room. */
        for (k = cand; k >= 1 && !r; k--) {
            var t = layoutOnce(hero, sections, o, registry, Object.assign({}, panel, { limit: auto ? k : cand }));
            if (t.mainEmpty) { reason = 'main'; if (!auto) break; continue; }
            if (!t.panel) { reason = reason || 'cap'; if (!auto) break; continue; }
            if (auto && t.panelMin > t.mainH + (o.template === 'wallpanel' ? 0 : PANEL_MARGIN)) { reason = 'fit'; continue; }   /* the wall panel grows its main area to the rooms (layoutOnce), so any overflow left is empty space */
            r = t;
            if (!auto) break;
        }
        /* nothing fits (or the budget / main area left no room): no panel, the rooms go full width as with the panel off */
        if (!r) {
            r = layoutOnce(hero, sections, o, registry, null);
            /* auto without a panel stays identical to off (the hint is derived from the result); all says why */
            if (!auto) r.warnings.push({ panelNone: true, mode: 'all', reason: reason || 'cap' });
        }
        return finishLayout(r);
    }
    function finishLayout(r) { delete r.mainEmpty; delete r.panelMin; return r; }
    function isRoomOnly(s) { return s.items.length === 1 && s.items[0].widget === 'dz-room'; }

    /* Room side panel: the heights of the stacked rooms. naturals: the height each room would like. Below mainH the
       spare rows are shared in proportion to the naturals (each capped at maxH) so the panel ends where the main
       area does. Above mainH the rooms shrink towards minH, each in proportion to the rows it has to give, before
       any overflow is reported; overflow is what is left when every room is at minH. Shrinking is fine because the
       list body of a dz-room scrolls in the Dynamic Dashboard (the widget body has overflow: auto). Largest
       fraction first on ties of the remainder, the earlier room first, so the result is deterministic.
       Returns { heights, overflow }. */
    function panelHeights(naturals, mainH, minH, maxH) {
        var hs = naturals.map(function (n) { return clamp(n, minH, maxH); });
        var sum = hs.reduce(function (a, b) { return a + b; }, 0), total = sum;
        if (!hs.length) return { heights: hs, overflow: 0 };
        if (sum > mainH) {
            var room = hs.map(function (h) { return h - minH; }), give = room.reduce(function (a, b) { return a + b; }, 0), need = sum - mainH;
            if (need >= give) return { heights: hs.map(function () { return minH; }), overflow: hs.length * minH - mainH };
            var cut = room.map(function (r) { return Math.floor(need * r / give); }), left0 = need - cut.reduce(function (a, b) { return a + b; }, 0);
            var ord = room.map(function (r, k) { var ex = need * r / give; return { k: k, f: ex - Math.floor(ex) }; })
                .sort(function (a, b) { return (b.f - a.f) || (a.k - b.k); });
            for (var j = 0; left0 > 0 && j < ord.length * 2; j++) {
                var q = ord[j % ord.length].k;
                if (cut[q] < room[q]) { cut[q]++; left0--; }
            }
            return { heights: hs.map(function (h, k) { return h - cut[k]; }), overflow: 0 };
        }
        if (sum === mainH) return { heights: hs, overflow: 0 };
        var extra = mainH - sum, base = hs.slice(), add = hs.map(function () { return 0; }), left = extra, i;
        for (i = 0; i < hs.length; i++) {
            var share = Math.floor(extra * base[i] / total);
            add[i] = Math.min(share, maxH - base[i]);
            left -= add[i];
        }
        /* the rest, one row at a time: largest fractional share first (ties: the earlier), skipping rooms at maxH */
        var order = base.map(function (b, k) { var ex = extra * b / total; return { k: k, f: ex - Math.floor(ex) }; })
            .sort(function (a, b) { return (b.f - a.f) || (a.k - b.k); });
        while (left > 0) {
            var moved = false;
            for (i = 0; i < order.length && left > 0; i++) {
                var kk = order[i].k;
                if (base[kk] + add[kk] < maxH) { add[kk]++; left--; moved = true; }
            }
            if (!moved) break;
        }
        return { heights: base.map(function (b, k) { return b + add[k]; }), overflow: 0 };
    }
    /* provisional: a room widget shows its devices as list rows, about ROOM_PER_ROW to a row; to be tuned once the
       real scroll behaviour of dz-room in a tall column has been checked */
    var ROOM_PER_ROW = 2;
    function roomNaturalH(count) { return clamp(1 + Math.ceil((count || 0) / ROOM_PER_ROW), 4, 20); }

    function layoutOnce(hero, sections, o, registry, panel) {
        var template = o.template, headerOk = !!(o.headers && hasType('text-note', registry));
        var budget = o.cap, widgets = [], placed = [], labels = {}, kinds = {}, bandTag = {}, usedIds = {}, y = 0, ordinal = 0, prevEmitted = false;
        var dropped = [], warnings = [], outSecs = [], sideFailed = false, pending = null;
        var xOff = panel && panel.side === 'left' ? panel.w : 0, mainW = panel ? COLS - panel.w : COLS, mainO = panel ? Object.assign({}, o, { cols: mainW }) : o;
        function pushW(it, x, w, h, secKey, band, cfgOver) {
            var sec = it.widget === 'dz-room' && it.section ? it.section : secKey;
            var id = makeId([template, sec, it.widget, it.idx, ordinal++], usedIds);
            var cfg = cfgOver || it.config;
            if (it.compact && it.widget === 'dz-device') { cfg = {}; Object.keys(it.config).forEach(function (k) { cfg[k] = it.config[k]; }); cfg.compact = true; }
            widgets.push({ id: id, type: it.widget, x: x, y: y, w: w, h: h, config: cfg });
            bandTag[id] = band;
            placed.push({ id: id, type: it.widget, idx: it.idx, name: it.name, role: it.role,
                          kind: it.kind, section: sec, compact: !!it.compact, guessed: !!it.guessed });
            return id;
        }
        function emit(it, x, w, h, secKey, band) { pushW(it, x + xOff, w, h, secKey, band); }
        function note(secKey, text) {
            var L = limitsFor('text-note', false, registry);
            var h = BAND_SPEC.header.h, id = makeId([template, secKey, 'text-note', 'header', ordinal++], usedIds);
            widgets.push({ id: id, type: 'text-note', x: xOff, y: y, w: Math.min(mainW, L.maxW), h: h,
                           config: headerConfig(text) });
            labels[id] = text; kinds[id] = 'header';
            y += h;
        }
        function emitBands(bands, secKey, side) {
            var res = packBands(bands, registry, mainO, side), base = y, hs = [];
            if (side && !res.sideDone) sideFailed = true;
            var cut = -1;
            res.rows.forEach(function (row, ri) {
                if (cut >= 0) return;
                /* a tall section beside the panel: from the first row that would run past the panel's cap (its rooms' maxH) the rest of
                   the section goes the full width, so no empty block is left under the panel (not before the panel's minimum height) */
                if (panelCap && narrowEnd < 0 && !side && ri > 0 && y >= panelMinH && y + row.h > panelCap) { cut = ri; return; }
                hs.push(y);
                row.cells.forEach(function (c) { emit(c.item, c.x, c.w, row.h, secKey, row.band); });
                y += row.h;
            });
            res.warnings.forEach(function (w) { if (cut < 0 || w.row < cut) warnings.push({ y: hs[w.row], band: w.band, gap: w.gap || 0, section: secKey, degraded: !!w.degraded }); });
            if (cut >= 0) {
                var rest = [];
                res.rows.slice(cut).forEach(function (row) {
                    var items = row.cells.map(function (c) { return c.item; }), last = rest[rest.length - 1];
                    if (row.band === 'pair' || !last || last.band !== row.band || last.band === 'pair') rest.push({ band: row.band, items: items });
                    else last.items = last.items.concat(items);
                });
                narrowEnd = y; xOff = 0; mainW = COLS; mainO = o;
                emitBands(rest, secKey, null);
            }
            return y - base;
        }
        function roomOnly(s) { return s.items.length === 1 && s.items[0].widget === 'dz-room'; }
        /* Short sections. A section whose items fit one row of at most 3 (a lone sensor, a small room) does not earn a header
           of its own: consecutive short sections share one header ("Kitchen · Bedroom") while their rows stay within
           SHORT_ROWS, and a group that is still one row of at most 3 widgets gets no header at all (the widgets carry their
           own labels). Energy, custom and side sections keep their own structure. */
        function packedOf(bands) { return packBands(bands, registry, mainO, null).rows; }
        function mergeBandsOf(list) {
            var by = {}, pairs = [], out = [];
            list.forEach(function (sec) {
                (sec.bands && sec.bands.length ? sec.bands : assignBands(sec.items, template, mainO, false)).forEach(function (b) {
                    if (b.band === 'pair') pairs.push({ band: 'pair', items: b.items.slice() });
                    else (by[b.band] = by[b.band] || []).push.apply(by[b.band], b.items);
                });
            });
            BAND_ORDER.forEach(function (b) { if (b === 'pair') pairs.forEach(function (p) { out.push(p); }); else if (by[b]) out.push({ band: b, items: by[b] }); });
            return out;
        }
        /* the sections a merged one was made of (the result lists them one by one) */
        function partsOf(list) { return [].concat.apply([], list.map(function (sec) { return sec.parts || [sec]; })); }
        /* sibling sections (rooms, Unassigned, the scenes block) merge freely; a run that holds any other section ("Today", "Graphs") is at most two sections, so the joined header names all of them */
        function sibling(sec) { return !!(sec.plan || sec.key === 'unassigned' || sec.key === 'scenes'); }
        function mergeOk(secs) { return secs.every(sibling) || partsOf(secs).length <= 2; }
        /* the header of a merged run: every title joined ("Living \u00b7 Graphs"), so merged content is never labelled by the first title alone */
        function mergedTitle(secs) {
            var names = secs.map(function (r) { return r.title; });
            return headerText(names.length > 3 ? names.slice(0, 3).join(' \u00b7 ') + ' +' + (names.length - 3) : names.join(' \u00b7 '), names[0]);
        }
        function groupShort(list) {
            var out = [], run = [];
            function heightOf(secs) { return packedOf(mergeBandsOf(secs)).reduce(function (a, r) { return a + r.h; }, 0); }
            function bandsOf(sec) { return sec.bands && sec.bands.length ? sec.bands : assignBands(sec.items, template, mainO, false); }
            function flush() {
                if (!run.length) return;
                var m = run[0];
                if (run.length > 1) {
                    m = Object.assign({}, run[0], { items: [].concat.apply([], run.map(function (r) { return r.items; })), bands: mergeBandsOf(run), parts: partsOf(run),
                        title: mergedTitle(run) });
                }
                var pk = packedOf(bandsOf(m));
                m = pk.length === 1 && pk[0].cells.length <= SHORT_CELLS ? Object.assign({}, m, { tiny: true }) : m;
                if (m.tiny && wideGaps(pk)) m = Object.assign({}, m, { lone: true });   /* one row with a wide gap: joins a neighbour below */
                out.push(m);
                run = [];
            }
            list.forEach(function (sec) {
                var ok = !sec.side && !sec.custom && !sec.headerless && !(panel && roomOnly(sec)) && !roomOnly(sec) && sec.items.length &&
                         (sec.bands && sec.bands.length ? sec.bands : assignBands(sec.items, template, mainO, false)).every(function (b) { return /^(tile|compact|kpi|chart|text|pair)$/.test(b.band); });
                var rows = ok ? packedOf(bandsOf(sec)) : null;
                var short = ok && rows.length === 1 && rows[0].cells.length <= SHORT_CELLS;
                if (!short) { flush(); out.push(sec); return; }
                if (run.length && (heightOf(run.concat([sec])) > SHORT_ROWS || !mergeOk(run.concat([sec])))) flush();
                run.push(sec);
            });
            flush();
            /* a lone short section whose row leaves a wide gap joins the section after it (else the one before) under a shared
               header; the neighbour must be an ordinary section of the same kind of bands */
            function joinable(sec, tinyOk) {
                return sec && !sec.side && !sec.custom && !roomOnly(sec) && (tinyOk || !(sec.tiny && !sec.lone)) &&
                       (sec.bands && sec.bands.length ? sec.bands : assignBands(sec.items, template, mainO, false)).every(function (b) { return /^(tile|compact|kpi|chart|text|pair)$/.test(b.band); });
            }
            for (var q = 0; q < out.length; q++) {
                if (!out[q].lone) continue;
                var at = joinable(out[q + 1]) && !out[q + 1].headerless ? q + 1 : (q > 0 && joinable(out[q - 1]) ? q - 1 : -1);
                if (at < 0) continue;
                var pair = at > q ? [out[q], out[at]] : [out[at], out[q]];
                if (!mergeOk(pair)) continue;
                var mm = Object.assign({}, pair[0], { items: pair[0].items.concat(pair[1].items), bands: mergeBandsOf(pair), parts: partsOf(pair), lone: false, tiny: false,
                    title: mergedTitle(pair) });
                var mp = packedOf(mm.bands);
                if (mp.length === 1 && mp[0].cells.length <= SHORT_CELLS) mm.tiny = true;
                out.splice(Math.min(q, at), 2, mm);
                q = Math.min(q, at) - 1;
            }
            /* a section that ends in a row with a wide gap takes the short section after it, when that closes the gap */
            for (q = 0; q + 1 < out.length; q++) {
                var A = out[q], B = out[q + 1];
                if (!joinable(A) || !joinable(B, true) || B.headerless || A.lone || B.lone) continue;
                var pa = packedOf(bandsOf(A)), pb = packedOf(bandsOf(B)), hb = pb.reduce(function (a, r) { return a + r.h; }, 0);
                if (!wideGaps(pa) || hb > SHORT_ROWS) continue;
                if (!mergeOk([A, B])) continue;
                var m2 = Object.assign({}, A, { items: A.items.concat(B.items), bands: mergeBandsOf([A, B]), parts: partsOf([A, B]), tiny: false,
                    title: mergedTitle([A, B]) });
                var pm = packedOf(m2.bands);
                if (wideGaps(pm) >= wideGaps(pa) + wideGaps(pb) || pm.length > pa.length + pb.length) continue;
                if (pm.length === 1 && pm[0].cells.length <= SHORT_CELLS) m2.tiny = true;
                out.splice(q, 2, m2);
                q--;
            }
            return out;
        }
        /* a headerless section that follows one whose rows leave a wide gap joins it when that closes the gap (the energy
           "Other energy devices" tiles beside a lone gauge) */
        function wideGaps(rows) {
            return rows.filter(function (r) { return mainW - r.cells.reduce(function (a, c) { return a + c.w; }, 0) >= GAP_MAX; }).length;
        }
        function joinHeaderless(list) {
            var out = [];
            list.forEach(function (sec) {
                var prev = out[out.length - 1], plain = /^(kpi|tile|compact|list|text|chart|pair)$/;
                if (sec.headerless && prev && !sec.side && !prev.side && !sec.custom && !prev.custom && sec.bands && prev.bands &&
                    sec.bands.every(function (b) { return plain.test(b.band); }) && prev.bands.every(function (b) { return plain.test(b.band); })) {
                    var before = wideGaps(packedOf(prev.bands));
                    if (before) {
                        var merged = Object.assign({}, prev, { items: prev.items.concat(sec.items), bands: mergeBandsOf([prev, sec]), parts: partsOf([prev, sec]) });
                        if (wideGaps(packedOf(merged.bands)) < before) { out[out.length - 1] = merged; return; }
                    }
                }
                out.push(sec);
            });
            return out;
        }
        /* scenes and actions come before sensors: the scenes of the Unassigned section lead the page (lights, overview) */
        if (/^(lights|overview)$/.test(template)) {
            var ui = -1, scenes = [];
            sections.forEach(function (sec, k) { if (sec.key === 'unassigned' && !sec.bands) ui = k; });
            if (ui >= 0) {
                scenes = sections[ui].items.filter(function (it) { return it.kind === 'scene'; });
                if (scenes.length) {
                    var rest = sections[ui].items.filter(function (it) { return it.kind !== 'scene'; }), firstRoom = 0;
                    sections = sections.slice();
                    if (rest.length) sections[ui] = Object.assign({}, sections[ui], { items: rest }); else sections.splice(ui, 1);
                    sections.splice(firstRoom, 0, { key: 'scenes', title: 'Scenes', items: scenes });
                }
            }
        }
        sections = groupShort(joinHeaderless(sections));
        var heroKeep = hero.slice(0, budget);
        hero.slice(budget).forEach(function (it) { dropped.push({ item: it, section: 'hero' }); });
        budget -= heroKeep.length;
        if (heroKeep.length) { emitBands([{ band: 'hero', items: heroKeep }], 'hero'); prevEmitted = true; }   /* a headerless section (the "At a glance" list) follows the hero without a header */

        /* with a panel the room-only sections leave the main flow; they take their budget before the main sections */
        var panelRooms = [];
        if (panel) {
            sections.forEach(function (rs) {
                if (!roomOnly(rs) || panelRooms.length >= (panel.limit == null ? Infinity : panel.limit)) return;
                if (budget >= 1) { budget--; panelRooms.push(rs); }
                else dropped.push({ item: rs.items[0], section: rs.key });
            });
        }

        /* The panel is as tall as its rooms can be (their maxH), and no taller: a main section that would end below that goes the full
           width (the panel's columns are empty from there). The switch is made at a section boundary, once the panel has its rooms'
           natural heights; narrowEnd is the row where the main area went wide (-1: it never did). */
        var narrowEnd = -1, panelCap = 0, panelNat = 0, panelMinH = 0;
        if (panel && panelRooms.length && template !== 'wallpanel') {
            var RLw = limitsFor('dz-room', false, registry);
            panelCap = panelRooms.length * RLw.maxH;
            panelRooms.forEach(function (rs) { panelNat += clamp(roomNaturalH(rs.items[0].count), RLw.minH, RLw.maxH); });
            panelMinH = panelRooms.length * RLw.minH;
        }
        for (var si = 0; si < sections.length; si++) {
            var s = sections[si];
            if (panel && panelRooms.indexOf(s) >= 0) continue;
            if (roomOnly(s)) {
                var run = [s];
                while (isDense(o) && si + 1 < sections.length && roomOnly(sections[si + 1])) run.push(sections[++si]);
                var rooms = [];
                run.forEach(function (rs) {
                    if (budget >= 1) { budget--; rooms.push(rs.items[0]); outSecs.push({ key: rs.key, title: rs.title, count: 1 }); }
                    else dropped.push({ item: rs.items[0], section: rs.key });
                });
                if (rooms.length) emitBands([{ band: 'room', items: rooms }], run[0].key);
                prevEmitted = rooms.length > 0;
                continue;
            }
            /* a side item with no bands of its own waits for the next section and joins its first suitable row */
            if (s.side && !(s.bands && s.bands.length)) { pending = s; continue; }
            var bands = s.bands ? s.bands : assignBands(s.items, template, mainO, false);
            /* a headerless section follows the one before it only when that one emitted (else it keeps its header) */
            var showHeader = headerOk && !(s.headerless && prevEmitted) && !s.tiny;
            /* a header shared by merged sections never costs a widget: when the budget cannot hold what is left, the merged section goes without it */
            if (showHeader && s.parts && s.parts.length > 1) {
                var leftNeed = 0;
                sections.slice(si).forEach(function (rest) { if (panelRooms.indexOf(rest) < 0) leftNeed += rest.items.length + (rest.side ? 1 : 0); });
                if (budget - 1 < leftNeed) showHeader = false;
            }
            /* no header over one short row (3 widgets or fewer, no list): the widgets carry their own labels */
            if (showHeader && !s.side && !s.custom && !s.tiny && bands.length && bands.every(function (b) { return /^(tile|compact|kpi|chart|text|pair|hero|now|flow)$/.test(b.band); })) {
                var pr = packedOf(bands);
                if (pr.length === 1 && pr[0].cells.length <= SHORT_CELLS) showHeader = false;
            }
            var fixed = showHeader ? 1 : 0;
            if (budget < fixed + 1) {
                s.items.forEach(function (it) { dropped.push({ item: it, section: s.key }); });
                prevEmitted = false;
                continue;
            }
            budget -= fixed;
            var keep = [];
            bands.forEach(function (b) {
                if (b.band === 'pair' && b.items.length === 2) {
                    if (budget >= 2) { keep.push(b.items[0], b.items[1]); budget -= 2; }
                    else if (budget === 1) { keep.push(b.items[0]); budget = 0; dropped.push({ item: b.items[1], section: s.key }); }
                    else b.items.forEach(function (it) { dropped.push({ item: it, section: s.key }); });
                } else {
                    b.items.forEach(function (it) {
                        if (budget >= 1) { keep.push(it); budget--; } else dropped.push({ item: it, section: s.key });
                    });
                }
            });
            var sideItem = s.side || (pending && pending.side) || null, sideSec = s.side ? s : pending;
            if (sideItem) {
                if (budget >= 1) budget--; else { dropped.push({ item: sideItem, section: sideSec.key }); sideItem = null; }
            }
            /* from the panel's natural height on, or earlier (from its minimum) when the section is so tall that the panel could never reach its end:
               a narrow section that runs past the panel's cap would leave an empty block under the panel */
            if (panelCap && narrowEnd < 0 && y >= panelMinH) {
                var secH = (showHeader ? BAND_SPEC.header.h : 0) + packBands(restrictBands(bands, keep), registry, mainO, sideItem).rows.reduce(function (a, r2) { return a + r2.h; }, 0);
                if (y + secH > panelCap) { narrowEnd = y; xOff = 0; mainW = COLS; mainO = o; }
            }
            if (showHeader) note(s.key, s.title);
            emitBands(restrictBands(bands, keep), s.key, sideItem);
            if (s.parts) s.parts.forEach(function (pt) {
                var n = keep.filter(function (it) { return pt.items.indexOf(it) >= 0; }).length;
                if (n) outSecs.push({ key: pt.key, title: pt.title, count: n });
            });
            else outSecs.push({ key: s.key, title: s.title, count: keep.length });
            if (sideItem && sideSec !== s) outSecs.push({ key: sideSec.key, title: sideSec.title, count: 1 });
            if (sideItem && sideSec === s) outSecs[outSecs.length - 1].count++;
            if (sideSec === pending) pending = null;
            prevEmitted = keep.length > 0;
        }
        if (pending) { dropped.push({ item: pending.side, section: pending.key }); sideFailed = true; }
        var mainH = y, panelInfo = null, mainEmpty = !widgets.length;
        if (panel && panelRooms.length && !mainEmpty) {
            var RL = limitsFor('dz-room', false, registry), px = panel.side === 'left' ? 0 : COLS - panel.w;
            /* Wall panel: rooms at their minimum height that are taller than the main area would leave empty cells under it, so the
               main area grows to meet them: the last rows that can take it (every widget of the row within its maxH) get taller. */
            if (template === 'wallpanel') {
                var need = panelRooms.length * RL.minH - mainH, rowYs = [], mi;
                widgets.forEach(function (w) { if (rowYs.indexOf(w.y) < 0) rowYs.push(w.y); });
                rowYs.sort(function (p1, p2) { return p2 - p1; });
                rowYs.forEach(function (ry) {
                    if (need <= 0) return;
                    var rowW = [], room = Infinity;
                    widgets.forEach(function (w, wi) { if (w.y === ry) { rowW.push(w); room = Math.min(room, limitsFor(w.type, placed[wi].compact, registry).maxH - w.h); } });
                    var add = Math.min(need, room);
                    if (add <= 0) return;
                    rowW.forEach(function (w) { w.h += add; });
                    widgets.forEach(function (w) { if (w.y > ry) w.y += add; });
                    need -= add; mainH += add; y += add;
                });
            }
            var ph = panelHeights(panelRooms.map(function (rs) { return roomNaturalH(rs.items[0].count); }), narrowEnd >= 0 ? narrowEnd : mainH, RL.minH, RL.maxH), ids = [], at = widgets.length, pat = placed.length;
            y = 0;
            panelRooms.forEach(function (rs, i) {
                var it = rs.items[0], cfg = { planIdx: String(it.config && it.config.planIdx != null ? it.config.planIdx : rs.key), layout: true, showTabs: false };
                ids.push(pushW(it, px, panel.w, ph.heights[i], rs.key, 'panel', cfg));
                y += ph.heights[i];
                outSecs.push({ key: rs.key, title: rs.title, count: 1 });
            });
            if (ph.overflow > 0) warnings.push({ panel: true, overflow: ph.overflow });
            /* left: the panel comes first in the widget list */
            if (panel.side === 'left') {
                widgets.unshift.apply(widgets, widgets.splice(at, widgets.length - at));
                placed.unshift.apply(placed, placed.splice(pat, placed.length - pat));
            }
            panelInfo = { side: panel.side, x: px, w: panel.w, ids: ids };
        } else if (panel && panelRooms.length) {
            panelRooms.forEach(function (rs) { dropped.push({ item: rs.items[0], section: rs.key }); });
        }
        return { widgets: widgets, placed: placed, labels: labels, kinds: kinds, bands: bandTag, sections: outSecs, dropped: dropped, warnings: warnings, sideFailed: sideFailed,
                 panel: panelInfo, mainH: mainH, mainEmpty: mainEmpty,
                 panelMin: panelInfo ? panelRooms.length * limitsFor('dz-room', false, registry).minH : 0 };
    }

    /* The hint for a panel that did not work out, or null: res is a generate result, o the options (roomPanel).
       Plain text; the caller escapes it. */
    function panelHintText(res, o) {
        var ws = (res && res.warnings) || [], i, w;
        if (!o || o.roomPanel === 'off' || (o.goal && !defOf(o.goal).panel)) return null;
        for (i = 0; i < ws.length; i++) {
            w = ws[i];
            if (w && w.panel && w.overflow > 2) return 'The room panel is ' + w.overflow + ' rows taller than the rest of the page. Try the \'Room panel\' option or fewer rooms.';
            if (w && w.panelNone) {
                if (o.goal === 'wallpanel') return 'The wall panel has no side panel for rooms: ' + (w.reason === 'norooms' ? 'there is no room to show.' : 'there is no room for it on the page.');
                return w.reason === 'norooms' ? 'There is no room to put in the side panel.'
                     : w.reason === 'main' ? 'The side panel was left out: nothing else would be left on the page.'
                     : 'The side panel was left out: there is no room for it under the widget limit.';
            }
        }
        if (o.roomPanel === 'auto' && res && !res.panel) {
            var rooms = res.layout && res.layout.widgets.some(function (x) { return x.type === 'dz-room'; });
            return rooms ? 'No room fitted the side panel without making the page taller.' : 'No room needed the side panel.';
        }
        return null;
    }

    /* ── summary lists ─────────────────────────────────────────────── */

    var READ_ONLY_SW = /^(Contact|Door Contact|Motion Sensor)$/i;
    var STAT_MIN_OVERVIEW = 3, STAT_MIN_TEMP = 4, STAT_MIN_STRIP = 3, ACTIONS_MIN = 2;
    /* a sensor that only reports (the overview list); the temperature list is temperature and humidity sensors only */
    function isReadOnlySensor(it) {
        if (it.kind !== 'device' || it.widget !== 'dz-device') return false;
        return it.role === 'temp' || it.role === 'weather' || (it.role === 'trigger' && READ_ONLY_SW.test(String(it.dev && it.dev.SwitchType || '')));
    }
    function isTempSensor(it) { return it.kind === 'device' && it.widget === 'dz-device' && it.role === 'temp'; }
    function synthItem(widget, role, name, config, section) {
        return { kind: 'synthetic', idx: '', name: name, dev: null, plans: [], fav: false, widget: widget, role: role,
                 compact: false, wide: false, config: config, rank: RANK.other, section: section };
    }

    /* a scene or group as a quick-actions pick */
    function sceneAction(it) {
        return { kind: /^Group$/i.test(String(it.dev && it.dev.Type || '')) ? 'group' : 'scene', idx: it.idx, label: it.name };
    }
    /* The quick-actions block of a scenes list: a copy of cfg, small (at most ACTIONS_MAX_W columns), up to two actions
       fit a kpi height row, more use the list layout, which needs actionsRows(n) rows (sideH). packBands puts it at the end
       of another row (side) that is at least that high; a candidate with no such row is dropped, the scenes stay tiles. */
    function actionsItem(cfg, sectionKey) {
        cfg = JSON.parse(JSON.stringify(cfg));
        var n = cfg.actions.length;
        if (n >= ACTIONS_LIST_FROM) cfg.layout = true; else delete cfg.layout;
        var it = synthItem('quick-actions', 'actions', 'Scenes', cfg, sectionKey);
        it.sideH = actionsRows(n);   /* attachSide only takes a row at least this high: every action keeps its line */
        return it;
    }

    /* The ways to move sensors (and scenes) out of the rooms into summary widgets. Each candidate is
       { pool: what stays in the rooms, sections: the summary sections that go before them }. The caller lays them
       out and keeps the shortest. pool holds the eligible items without the hero ones. */
    function summaryCandidates(pool, o, registry, prep) {
        var tempTpl = o.template === 'temperature', out = [];
        function secRank(it) { var p = prep.planById[it.section]; return p ? p.rank : 1e9; }
        function ordered(list) {
            return list.slice().sort(function (a, b) { return (secRank(a) - secRank(b)) || cmpItems(a, b); }).slice(0, STAT_CAP);
        }
        var statTitle = tempTpl ? 'Temperatures' : 'At a glance';
        var eligible = pool.filter(tempTpl ? isTempSensor : isReadOnlySensor);
        var sensors = ordered(eligible), statCfg = null, statH = 0;
        if (hasType('quick-stat', registry) && eligible.length >= (tempTpl ? STAT_MIN_TEMP : STAT_MIN_OVERVIEW)) {
            var L = limitsFor('quick-stat', false, registry);
            statCfg = SPEC_BY_TYPE['quick-stat'].build(sensors.map(function (it) { return it.idx; }));
            statH = clamp(Math.ceil(sensors.length / 2), L.minH, L.maxH);
        }
        var scenes = tempTpl ? [] : ordered(pool.filter(function (it) { return it.kind === 'scene' && it.role === 'scene'; })), actCfg = null;
        if (!tempTpl && hasType('quick-actions', registry) && scenes.length >= ACTIONS_MIN) {
            actCfg = SPEC_BY_TYPE['quick-actions'].build(scenes.map(sceneAction));
        }
        /* every candidate gets its own copies; the items and configs are never shared or mutated. folded: the pool items
           the widget stands in for (the caller reports them as shown inside it) */
        function mkStat(sectionKey) {
            var it = synthItem('quick-stat', 'statlist', statTitle, JSON.parse(JSON.stringify(statCfg)), sectionKey);
            it.rowH = statH; it.folded = sensors; it.listTitle = statTitle;
            return it;
        }
        /* the actions are a small block (at most ACTIONS_MAX_W columns) that packBands puts at the end of a row of other
           content (the section's side item). Up to two actions fit a kpi height row; more use the list layout, which
           needs 3 rows. */
        function mkActs(sectionKey, list, cfg) {
            var it = actionsItem(cfg, sectionKey);
            it.folded = list; it.listTitle = 'Scenes';
            return it;
        }
        function without(list) { return pool.filter(function (it) { return list.indexOf(it) < 0; }); }
        function sec(key, title, item, band, headerless) {
            return { key: key, title: title, items: [item], bands: [{ band: band, items: [item] }], headerless: !!headerless };
        }
        /* a section that is only a side item: no header, no row; layoutOnce joins it to the next section's first row */
        function sideSec(a) { return { key: 'summary-actions', title: 'Scenes', items: [a], bands: [], side: a, headerless: true }; }
        /* The block of a list of scenes. With more scenes than a block of a normal row holds (actionsFit), the block that
           holds the first actionsFit(h) of them (h 3 and 4) is a candidate too: the other scenes stay tiles in their rooms,
           and the caller keeps whichever way gives the fewest rows (and the fewest scenes not placed). */
        function actCandidates(list, cfg) {
            if (statCfg) {
                /* in the stat list's row (the list takes the other columns) */
                var st = mkStat('summary-stat'), shared = mkActs('summary-stat', list, cfg);
                out.push({ pool: without(sensors.concat(list)), sections: [{ key: 'summary-stat', title: statTitle, items: [st, shared], bands: [{ band: 'list', items: [st] }], side: shared, headerless: true }] });
                /* or in the first row of whatever follows the stat list */
                out.push({ pool: without(sensors.concat(list)), sections: [sec('summary-stat', statTitle, mkStat('summary-stat'), 'list', true), sideSec(mkActs('summary-actions', list, cfg))] });
            }
        }
        function actOnly(list, cfg) { if (!tempTpl) out.push({ pool: without(list), sections: [sideSec(mkActs('summary-actions', list, cfg))] }); }
        if (actCfg) actCandidates(scenes, actCfg);
        /* Temperature: a stat-counter with a trend graph for each room's sensor, in one strip (from 3 sensors, so a row of
           stat-counters, at most 8 wide, is never left with a wide gap); it replaces the quick-stat list */
        var strip = [];
        if (tempTpl && eligible.length >= STAT_MIN_STRIP && hasType('stat-counter', registry)) {
            strip = sensors.slice(0, STAT_CAP).map(function (it) {
                return Object.assign({}, it, { widget: 'stat-counter', compact: false, wide: false, limits: null, section: 'summary-temps',
                                               config: { deviceIdx: it.idx, label: it.name, showGraph: true } });
            });
            var stripSec = { key: 'summary-temps', title: statTitle, items: strip, bands: [{ band: 'kpi', items: strip }], energy: true, keepOrder: true, cap: STAT_CAP };   /* room order, as indoorTemps and the all-rooms chart list them */
            var kept = sensors.slice(0, STAT_CAP);
            out.push({ pool: without(kept), sections: [stripSec] });
        } else if (statCfg) out.push({ pool: without(sensors), sections: [sec('summary-stat', statTitle, mkStat('summary-stat'), 'list', true)] });
        if (actCfg) {
            actOnly(scenes, actCfg);
            var seenM = {};
            [BAND_SPEC.tile.h, BAND_SPEC.tile.h + 1].forEach(function (h) {
                var m = actionsFit(h);
                if (m < ACTIONS_LIST_FROM || m >= scenes.length || seenM[m]) return;
                seenM[m] = 1;
                var part = scenes.slice(0, m);
                var pcfg = SPEC_BY_TYPE['quick-actions'].build(part.map(sceneAction));
                actCandidates(part, pcfg); actOnly(part, pcfg);
            });
        }
        return out;
    }

    /* The wall panel tries every way to place its scenes (all in one block, a block of what a camera row or a row of tiles
       holds with the others as tiles, or tiles only) and keeps the one that places the most scenes, then has the fewest rows;
       the first (the whole block) wins a tie. */
    function generate(data, opts) {
        var probe = {}, best = generateOnce(data, opts, null, probe);
        if (!probe.n || probe.n < ACTIONS_MIN) return best;
        function rowsOf(r) { return r.layout.widgets.reduce(function (a, w) { return Math.max(a, w.y + w.h); }, 0); }
        var bestRows = rowsOf(best), seen = {};
        [actionsFit(BAND_SPEC.cams.h), actionsFit(BAND_SPEC.tile.h), 0].forEach(function (m) {
            if (seen[m] || m >= Math.min(probe.n, WALL_BLOCK_MAX) || (m > 0 && m < ACTIONS_MIN)) return;
            seen[m] = 1;
            var r = generateOnce(data, opts, m, null), rr = rowsOf(r);
            if (r.skipped.length < best.skipped.length || (r.skipped.length === best.skipped.length && rr < bestRows)) { best = r; bestRows = rr; }
        });
        return best;
    }
    function generateOnce(data, opts, wm, probe) {
        data = data || {};
        var o = normaliseOpts(opts);
        var registry = data.registry || null;
        var prep = prepare(data, o);
        var planById = prep.planById;
        var skipped = o.template === 'custom' ? [] : prep.skipped.slice();   /* custom: a hidden or unused pick is reported as the pick it is */
        var pool = prep.items.filter(function (it) { return !o.favoritesOnly || it.fav; });
        var def = TEMPLATE_DEF[o.template], built = !!def.built;
        var energySecs = null, wall = null;
        var cameras = camerasUsable(data.cameras), location = data.forecastLocation === true, admin = data.isAdmin === true;
        var outdoor = /^(temperature|weather|wallpanel)$/.test(o.template) ? outdoorOf(prep.items, planById, data.energySettings) : {};

        if (!built) {
            pool = pool.filter(function (it) { it.section = sectionOf(it, o); return it.section !== null; });
        } else {
            pool.forEach(function (it) { it.room = sectionOf(it, o); it.section = 'energy'; });
        }

        /* Temperature: outdoor sensors belong to Weather. The graphs are made from the indoor sensors before the
           combo pairing takes some of them. */
        var graphSrc = null;
        if (o.template === 'temperature') {
            graphSrc = pool.filter(function (it) { return it.kind === 'device'; });
            pool = pool.filter(function (it) {
                if (it.kind !== 'device' || it.role !== 'temp' || !outdoor[it.idx]) return true;
                skipped.push({ idx: it.idx, name: it.name, reason: 'Outdoor sensor (see Weather)' });
                return false;
            });
        }

        /* combo-thermostat: a setpoint with exactly one plain Temp sensor in a shared room */
        if (!built && o.template !== 'lights' && hasType('combo-thermostat', registry)) {
            var temps = pool.filter(function (it) { return it.kind === 'device' && String(it.dev.Type) === 'Temp'; });
            var claims = {}, cand = {};
            pool.filter(function (it) { return it.role === 'setpoint'; }).forEach(function (sp) {
                cand[sp.idx] = temps.filter(function (t) {
                    return t.plans.some(function (p) { return sp.plans.indexOf(p) >= 0; });
                });
                cand[sp.idx].forEach(function (t) { claims[t.idx] = (claims[t.idx] || 0) + 1; });
            });
            var consumed = {};
            pool.forEach(function (sp) {
                if (sp.role !== 'setpoint' || !cand[sp.idx] || cand[sp.idx].length !== 1) return;
                var t = cand[sp.idx][0];
                if (claims[t.idx] !== 1) return;
                sp.widget = 'combo-thermostat'; sp.role = 'combo';
                sp.config = { tempDeviceIdx: t.idx, setpointDeviceIdx: sp.idx };
                consumed[t.idx] = 1;
            });
            pool = pool.filter(function (it) { return !(it.kind === 'device' && it.role === 'temp' && consumed[it.idx]); });
        }
        pool.forEach(function (it) {
            /* a Thermostat 6 is a plain tile when the registry has no thermostat6 widget */
            if (it.role === 'thermostat6' && !hasType('thermostat6', registry)) { it.widget = 'dz-device'; it.config = { deviceIdx: it.idx }; }
            /* temperature: a setpoint that found no sensor to pair with is a dial (DD picks the dial mode itself) */
            if (o.template === 'temperature' && it.role === 'setpoint' && it.widget === 'setpoint' && hasType('dial', registry)) { it.widget = 'dial'; it.config = { deviceIdx: it.idx }; }
        });
        pool.forEach(function (it) { it.rank = rankOf(it); });
        var preHero = pool.slice();

        /* hero row (overview only) */
        var hero = [];
        if (o.template === 'overview' && def.hero && o.hero) {
            var OUT = RE_OUT;
            var sorted = pool.slice().sort(cmpItems);
            var outAll = sorted.filter(function (it) {
                return (it.role === 'temp' || it.role === 'weather') && it.widget === 'dz-device' &&
                    (OUT.test(it.name) || it.plans.some(function (p) { return OUT.test(planById[p].name); }));
            });
            function alive(it) { return !(it.dev && it.dev.HaveTimeout === true); }
            function firstAlive(list) { return list.filter(alive)[0] || list[0]; }   /* a timed-out candidate only when there is no other */
            var outItem = firstAlive(outAll);
            var p1 = firstAlive(sorted.filter(function (it) { return it.role === 'p1'; }));
            var combo = firstAlive(sorted.filter(function (it) { return it.role === 'combo'; })
                .sort(function (a, b) {
                    var pa = a.plans.length ? planById[a.plans[0]].rank : 1e9, pb = b.plans.length ? planById[b.plans[0]].rank : 1e9;
                    return (pa - pb) || cmpItems(a, b);
                }));
            var clockOk = hasType('clock', registry);
            var found = (clockOk ? 1 : 0) + (outItem ? 1 : 0) + (p1 ? 1 : 0) + (combo ? 1 : 0);
            if (found >= 2) {
                if (clockOk) hero.push({ kind: 'synthetic', idx: '', name: 'Clock', widget: 'clock', role: 'clock', config: {}, hero: 'clock' });
                [outItem, p1, combo].forEach(function (it) { if (it) { it.hero = 'item'; it.compact = false; hero.push(it); } });
                pool = pool.filter(function (it) { return !it.hero; });
            }
        }

        /* Temperature: the hero row is a combo thermostat beside one chart of every room's temperature (the room graphs below it
           are then three, side by side) */
        var tempHero = false, heroNote = '';
        if (o.template === 'temperature' && def.hero && o.hero && hasType('custom-chart', registry)) {
            var tcombos = pool.filter(function (it) { return it.role === 'combo' && it.widget === 'combo-thermostat'; });
            var tlive = tcombos.filter(function (it) { return !(it.dev && it.dev.HaveTimeout === true); });
            if (tlive.length) tcombos = tlive;   /* a timed-out thermostat is the hero only when it is the only one */
            /* exactly one: a second thermostat would sit 8 wide beside a 12 wide tile and leave a gap of 4 */
            var tcombo = tcombos.length === 1 ? tcombos[0] : null;
            if (!tcombo) heroNote = HERO_NEEDS_ONE;
            var tall = indoorTemps((graphSrc || []).slice().sort(cmpItems), o, prep.plans, function (it) { return !outdoor[it.idx]; }).temps;
            if (tcombo && tall.length >= 2) {
                overlayCapNote(tall, skipped);
                var tchart = synthItem('custom-chart', 'chart', 'Temperatures', overlayConfig(tall, 'Temperatures', o.period), 'hero');
                tcombo.hero = 'item'; tcombo.compact = false; tchart.hero = 'item';
                hero = [tcombo, tchart];
                pool = pool.filter(function (it) { return it !== tcombo; });
                tempHero = true;
            }
        }

        /* template filter */
        var ROLES = {
            lights: { light: 1, dimmer: 1, color: 1, scene: 1 },
            temperature: { setpoint: 1, combo: 1, thermostat6: 1, temp: 1 }
        }[o.template];
        if (ROLES) pool = pool.filter(function (it) { return ROLES[it.role]; });

        /* Room side panel (overview, lights, wall panel): rooms stacked in a column at one edge. 'all' puts every room in
           it and counts a room's devices before the hero row and the summary lists took theirs, so a room whose items
           all moved still gets its widget. */
        var RL = hasType('dz-room', registry) ? limitsFor('dz-room', false, registry) : null;
        var panelOn = !!def.panel && !!RL && o.roomPanel !== 'off';

        if (built) {
            var bctx = { outdoor: outdoor, location: location, cameras: cameras, isAdmin: admin, rooms: panelOn, plans: prep.plans };
            if (o.template === 'energy') energySecs = buildEnergy(pool, o, registry, data.energySettings, skipped);
            else if (o.template === 'insights') energySecs = buildInsights(pool, o, registry, data.energySettings, skipped, prep.plans);
            else if (o.template === 'custom') energySecs = customSections(pool, o, registry, o.selection, skipped, bctx);
            else if (o.template === 'weather') energySecs = buildWeather(pool, o, registry, data.energySettings, bctx);
            else if (o.template === 'system') energySecs = buildSystem(pool, o, registry, skipped, bctx);
            else { wall = buildWallpanel(pool, o, registry, data.energySettings, bctx, skipped, wm, probe); energySecs = wall.secs; hero = wall.hero; }
            pool = itemsOf(energySecs);
        }

        /* widget types the registry does not know */
        var unknownNoted = {};
        function known(it) {
            if (hasType(it.widget, registry)) return true;
            skipped.push({ idx: it.idx, name: it.name, reason: 'Widget type "' + it.widget + '" is not available' });
            unknownNoted[it.widget] = 1;
            return false;
        }
        pool = pool.filter(known);
        hero = hero.filter(function (it) { return it.hero === 'clock' || known(it); });

        var panelCfg = panelOn ? { side: o.panelSide, w: clamp(o.panelW, RL.minW, RL.maxW) } : null;
        var allRooms = panelOn && !built && o.roomPanel === 'all', roomCount = {};
        if (allRooms) {
            preHero.forEach(function (it) {
                if (ROLES && !ROLES[it.role]) return;
                if (it.hero !== 'item' && !hasType(it.widget, registry)) return;
                roomCount[it.section] = (roomCount[it.section] || 0) + 1;
            });
        }

        /* sections, rows and the widget cap for one pool; pre: sections that go before the rooms. Everything it
           reports comes back in the result (nothing is pushed to `skipped` here), so variants can be compared. */
        function arrange(poolV, pre, post, secsV) {
            var sections = [], bySec = {}, addSkipped = [], inRoom = [];
            poolV.forEach(function (it) {
                (bySec[it.section] = bySec[it.section] || []).push(it);
            });
            if (built) {
                (secsV || energySecs).forEach(function (s) {
                    var keep = s.items.filter(function (it) { return poolV.indexOf(it) >= 0; });
                    if (keep.length) sections.push({ key: s.key, title: s.title, items: keep, bands: s.bands, energy: true, headerless: s.headerless, side: s.side, custom: s.custom, cap: s.cap });
                });
            } else {
                (pre || []).forEach(function (ps) { sections.push(ps); });
                prep.plans.forEach(function (p) {
                    if (bySec[p.idx] || (allRooms && roomCount[p.idx])) sections.push({ key: p.idx, title: headerText(p.name, 'Room'), planName: p.name, plan: true, items: bySec[p.idx] || [] });
                });
                if (bySec.unassigned) sections.push({ key: 'unassigned', title: 'Unassigned', items: bySec.unassigned });
                /* sections after the rooms (the Temperature graphs); they carry their own bands */
                (post || []).forEach(function (ps) { sections.push(ps); });
            }
            /* Every section holds at most ROOM_CAP items. A room over the cap collapses into one
               dz-room widget (its items go to inRoomWidget: they are still shown); any other
               section (Unassigned, Energy, or a room when dz-room is unknown) is trimmed and the
               rest is reported as not placed. */
            sections.forEach(function (s) {
                if (!s.keepOrder) s.items.sort(cmpItems);
                if (s.custom) return;   /* custom: the user chose these; only the widget cap applies */
                var forced = allRooms && s.key !== 'unassigned' && !s.energy && s.plan && hasType('dz-room', registry);
                var secCap = s.cap || o.roomCap || ROOM_CAP;
                if (s.items.length <= secCap && !forced) return;
                if (s.key !== 'unassigned' && !s.energy && hasType('dz-room', registry)) {
                    s.items.forEach(function (it) {
                        inRoom.push({ idx: it.idx, name: it.name, kind: it.kind, section: s.key, room: s.planName || s.title });
                    });
                    s.items = [{ kind: 'synthetic', idx: s.key, name: s.planName || s.title, widget: 'dz-room', role: 'room',
                                 config: o.density === 'dense' ? { planIdx: s.key, layout: true } : { planIdx: s.key }, rank: RANK.room, section: s.key,
                                 count: forced ? Math.max(roomCount[s.key] || 0, s.items.length) : s.items.length }];
                } else {
                    s.items.slice(secCap).forEach(function (it) {
                        addSkipped.push({ idx: it.idx, name: it.name, reason: 'Over the section limit (' + secCap + ')' });
                    });
                    s.items = s.items.slice(0, secCap);
                }
            });

            sections.forEach(function (s) { if (s.energy) s.bands = restrictBands(s.bands, s.items); });

            /* headers (text-note) */
            var headerOk = o.headers && hasType('text-note', registry);
            if (o.headers && !headerOk) {
                addSkipped.push({ idx: '', name: 'Section headers', reason: 'Widget type "text-note" is not available' });
            }

            /* bands, widget cap, rows */
            var lay = layoutSections(hero, sections, o, registry, panelCfg);
            lay.dropped.forEach(function (d) {
                var it = d.item;
                if (it.widget === 'dz-room' && !it.custom) {
                    /* the room widget did not fit: what it would have shown is not placed after all */
                    inRoom = inRoom.filter(function (e) {
                        if (e.section !== it.section) return true;
                        addSkipped.push({ idx: e.idx, name: e.name, reason: 'Over the widget limit (' + o.cap + ')' });
                        return false;
                    });
                } else if (!it.folded) addSkipped.push({ idx: it.idx, name: it.name, reason: 'Over the widget limit (' + o.cap + ')' });
            });
            /* sensors and scenes folded into a summary list: shown inside it, or not placed when the list was dropped */
            (pre || []).forEach(function (ps) {
                ps.items.forEach(function (li) {
                    if (!li.folded) return;
                    var gone = lay.dropped.some(function (d) { return d.item === li; });
                    li.folded.forEach(function (f) {
                        if (gone) addSkipped.push({ idx: f.idx, name: f.name, reason: 'Over the widget limit (' + o.cap + ')' });
                        else inRoom.push({ idx: f.idx, name: f.name, kind: f.kind, section: li.section, room: 'in ' + li.listTitle });
                    });
                });
            });
            var rows = lay.widgets.reduce(function (a, w) { return Math.max(a, w.y + w.h); }, 0);
            return { lay: lay, inRoom: inRoom, skipped: addSkipped, rows: rows, mainRows: lay.mainH, failed: !!lay.sideFailed };
        }

        /* Summary lists (overview, temperature): read-only sensors leave their rooms for one quick-stat, the scenes and
           groups (overview) for one quick-actions. Each way of arranging them is laid out and the shortest wins; the
           plain layout stays unless one is strictly shorter. */
        var chosen = null, post = null;
        if (def.post === 'graphs' && hasType('temperature-graph', registry)) {
            post = temperatureGraphs(graphSrc, o, registry, prep.plans, outdoor, tempHero, skipped);
        }
        if (!built && o.summaryLists && def.summary) {
            var cands = summaryCandidates(pool, o, registry, prep);
            var base = arrange(pool, null, post), best = base;
            cands.forEach(function (c) {
                var r = arrange(c.pool, c.sections, post);
                if (r.failed) return;   /* the actions found no row to join: that way is not offered */
                if (r.skipped.length < best.skipped.length || (r.skipped.length === best.skipped.length && r.mainRows < best.mainRows)) { best = r; }
            });
            chosen = best;
        }
        /* wall panel: the scenes block joins a row of the favourites; with no row to join it is left out and its scenes are not placed */
        if (!chosen && wall && wall.alt) {
            chosen = arrange(pool, null, null, energySecs);
            if (chosen.failed) {
                chosen = arrange(itemsOf(wall.alt), null, null, wall.alt);
                wall.scenes.forEach(function (sc) { skipped.push({ idx: sc.idx, name: sc.name, reason: 'No row to place the scenes block in' }); });
            }
        }
        if (!chosen) chosen = arrange(pool, null, post);
        chosen.skipped.forEach(function (e) { skipped.push(e); });
        var inRoom = chosen.inRoom, lay = chosen.lay;
        var widgets = lay.widgets, placed = lay.placed, labels = lay.labels;

        function byName(a, b) { return String(a.name).localeCompare(String(b.name)) || cmpIdx(a.idx, b.idx); }
        skipped.sort(byName); inRoom.sort(byName);
        var out = {
            layout: Object.assign({ version: 2, columns: COLS, rowHeight: ROW_HEIGHT, margin: 8, animate: true, widgets: widgets }, o.target === 'phone' ? { designWidth: PHONE_DESIGN_W } : {}),
            placed: placed, skipped: skipped, inRoomWidget: inRoom, labels: labels,
            sections: lay.sections, warnings: lay.warnings, kinds: lay.kinds, bands: lay.bands, panel: lay.panel
        };
        /* not enumerable: it is for the options step only, and stays out of copies and of the layout hashes */
        Object.defineProperty(out, 'heroNote', { value: heroNote, enumerable: false });
        return out;
    }

    /* ── export / preview ──────────────────────────────────────────── */

    function buildExport(name, revision, layout) {
        return JSON.stringify({ name: name, domoticzRevision: revision || 0, layout: layout }, null, 2);
    }

    var ROLE_ICON = { light: 'fa-lightbulb', dimmer: 'fa-lightbulb', color: 'fa-palette', selector: 'fa-list',
        blinds: 'fa-window-maximize', scene: 'fa-film', combo: 'fa-temperature-half', setpoint: 'fa-temperature-half',
        temp: 'fa-temperature-half', baro: 'fa-gauge', weather: 'fa-cloud-sun', p1: 'fa-bolt', gas: 'fa-fire',
        kwh: 'fa-plug', text: 'fa-font', solar: 'fa-sun', water: 'fa-droplet', battery: 'fa-battery-half', ev: 'fa-charging-station',
        heatpump: 'fa-fan', chart: 'fa-chart-column', cop: 'fa-gauge', trigger: 'fa-toggle-on', room: 'fa-door-open', dash: 'fa-bolt', clock: 'fa-clock',
        thermostat6: 'fa-temperature-half', statlist: 'fa-table-cells-large', actions: 'fa-play', consumers: 'fa-ranking-star' };

    /* ── schematic preview ─────────────────────────────────────────── */

    var FAMILY = {
        'dz-device': 'tile', 'dz-scene': 'scene', 'dz-room': 'room', 'dz-favorites': 'favorites', 'text-note': 'header',
        'clock': 'clock', 'weather': 'weather', 'energy-weather': 'weather', 'weather-forecast': 'forecast',
        'sun-info': 'sunmoon', 'moon-phase': 'sunmoon', 'setpoint': 'setpoint', 'combo-thermostat': 'setpoint', 'gauge': 'gauge',
        'kwh-summary': 'energy-stat', 'gas-summary': 'energy-stat', 'p1-electricity': 'energy-stat', 'stat-counter': 'energy-stat',
        'energy-dashboard': 'energy-dash', 'self-sufficiency': 'energy-dash', 'battery-status': 'energy-dash',
        'energy-chart': 'chart', 'custom-chart': 'chart', 'temperature-graph': 'chart', 'rain-chart': 'chart', 'wind-chart': 'chart', 'baro': 'chart',
        'domoticz-log': 'log', 'activity-log': 'log', 'text-sensor': 'tile',
        'water-summary': 'energy-stat', 'kwh-top-consumers': 'list', 'quick-stat': 'statlist', 'quick-actions': 'actions',
        'camera-feed': 'camera', 'dial': 'dial', 'thermostat6': 'thermostat6',
        'system-status': 'monitor', 'battery-monitor': 'monitor', 'timeout-monitor': 'monitor',
        'google-calendar': 'url', 'rss-feed': 'url', 'html-widget': 'url', 'image-widget': 'url', 'iframe-embed': 'url'
    };
    var TYPE_LABEL = { 'dz-scene': 'Scene', 'dz-room': 'Room', 'dz-favorites': 'Favorites', 'text-note': 'Section', 'clock': 'Clock',
        'weather': 'Weather', 'energy-weather': 'Energy weather', 'weather-forecast': 'Forecast',
        'sun-info': 'Sun', 'moon-phase': 'Moon', 'setpoint': 'Setpoint', 'combo-thermostat': 'Thermostat', 'gauge': 'Gauge',
        'kwh-summary': 'Energy', 'gas-summary': 'Gas', 'p1-electricity': 'Electricity', 'stat-counter': 'Counter',
        'energy-dashboard': 'Energy dashboard', 'self-sufficiency': 'Self-sufficiency', 'battery-status': 'Battery',
        'energy-chart': 'Energy chart', 'custom-chart': 'Chart', 'temperature-graph': 'Temperature graph', 'rain-chart': 'Rain chart',
        'wind-chart': 'Wind chart', 'baro': 'Barometer', 'domoticz-log': 'Log', 'activity-log': 'Activity', 'text-sensor': 'Text',
        'water-summary': 'Water', 'kwh-top-consumers': 'Top consumers', 'quick-stat': 'Stat list', 'quick-actions': 'Actions',
        'camera-feed': 'Camera', 'dial': 'Dial', 'thermostat6': 'Thermostat 6', 'system-status': 'System', 'battery-monitor': 'Batteries',
        'timeout-monitor': 'Timeouts', 'google-calendar': 'Calendar', 'rss-feed': 'RSS feed', 'html-widget': 'HTML', 'image-widget': 'Image',
        'iframe-embed': 'Embed' };
    var CATEGORY = {
        energy: { name: 'Energy', icon: 'fa-bolt' }, climate: { name: 'Climate', icon: 'fa-temperature-half' },
        light: { name: 'Lights and scenes', icon: 'fa-lightbulb' }, info: { name: 'Info', icon: 'fa-circle-info' }
    };
    var CAT_ORDER = ['energy', 'climate', 'light', 'info'];

    /* widget type to preview family; unknown types are 'generic' */
    function familyOf(widgetType, config) {
        var t = String(widgetType == null ? '' : widgetType);
        if (t === 'dz-device') return config && config.compact ? 'pill' : 'tile';
        return Object.prototype.hasOwnProperty.call(FAMILY, t) ? FAMILY[t] : 'generic';
    }
    function devType(d) { return d ? String(d.Type || '') : ''; }
    function categoryOf(widget, device) {
        var t = String((widget && (widget.type || widget.widget)) || ''), cfg = (widget && widget.config) || {}, ty = devType(device);
        var title = String(cfg.title || cfg.label || '');
        if (/^(kwh-summary|gas-summary|p1-electricity|energy-dashboard|self-sufficiency|battery-status|energy-chart|water-summary|kwh-top-consumers)$/.test(t)) return 'energy';
        if (/^(temperature-graph|rain-chart|wind-chart|baro|weather|energy-weather|weather-forecast|sun-info|moon-phase|setpoint|combo-thermostat|thermostat6)$/.test(t)) return 'climate';
        if (t === 'dz-scene' || t === 'quick-actions' || t === 'dz-favorites') return 'light';
        if (t === 'quick-stat') return /temp/i.test(title) ? 'climate' : 'info';
        if (t === 'gauge' || t === 'dial') return /batt|cop|power|energy|kwh|solar|grid/i.test(title) ? 'energy' : (/temp/i.test(title) || /Temp|Thermostat|Setpoint/.test(ty) ? 'climate' : 'info');
        if (t === 'custom-chart') return /temp|rain|wind|humid|baro/i.test(title) ? 'climate' : (/energy|power|kwh/i.test(title) ? 'energy' : 'info');
        if (t === 'dz-device' || t === 'stat-counter' || t === 'text-sensor') {
            if (/Temp|Humidity|Baro|Wind|Rain|Thermostat|Setpoint|UV/.test(ty) || (device && /Temp/.test(String(device.SubType || '')))) return 'climate';
            if (/Energy|Usage|P1|Meter|Current|RFXMeter/.test(ty) || (ty === 'General' && /kWh|Counter|Managed/.test(String(device.SubType || '')))) return 'energy';
            if (/Light|Switch|Color|Blind|Group|Scene/.test(ty) || (device && device.SwitchType)) return 'light';
        }
        return 'info';
    }
    /* short cleaned value of a device, HTML-escaped (safe to place in markup) */
    function valueText(device) {
        if (!device || typeof device !== 'object') return '';
        var raw = device.Data != null && device.Data !== '' ? device.Data : (device.Status != null ? device.Status : '');
        var s = String(raw).replace(/<[^>]*>/g, ' ');
        /* Domoticz Data can carry entities such as &deg;: decode the common ones, then drop any markup the decoding produced; esc() below keeps it safe */
        s = s.replace(/&(deg|amp|lt|gt|quot|apos|nbsp|#\d{1,4}|#x[0-9a-f]{1,4});/gi, function (m, e) {
            var k = e.toLowerCase();
            if (k === 'deg') return '\u00b0'; if (k === 'amp') return '&'; if (k === 'lt') return '<'; if (k === 'gt') return '>';
            if (k === 'quot') return '"'; if (k === 'apos') return "'"; if (k === 'nbsp') return ' ';
            var c = k.charAt(1) === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
            return c >= 32 && c < 0xd800 ? String.fromCharCode(c) : ' ';
        });
        s = s.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim();
        if (s.length > 24) s = s.slice(0, 23) + '…';
        return esc(s);
    }
    /* fill level 0..1 from Level/MaxDimLevel or a percentage in the data; null when there is none */
    function fractionOf(device) {
        if (!device || typeof device !== 'object') return null;
        var f = null, m, lv = parseFloat(device.Level), mx = parseFloat(device.MaxDimLevel);
        if (isFinite(lv) && isFinite(mx) && mx > 0) f = lv / mx;
        else if ((m = /(-?\d+(?:[.,]\d+)?)\s*%/.exec(String(device.Data == null ? '' : device.Data)))) f = parseFloat(m[1].replace(',', '.')) / 100;
        else if (isFinite(parseFloat(device.Percentage))) f = parseFloat(device.Percentage) / 100;
        else if (isFinite(parseFloat(device.BatteryLevel)) && parseFloat(device.BatteryLevel) <= 100) f = parseFloat(device.BatteryLevel) / 100;
        if (f == null || !isFinite(f)) return null;
        return Math.max(0, Math.min(1, f));
    }
    function ariaLabel(categoryName, typeLabel, name, w, h) {
        return [categoryName, typeLabel, name, (w | 0) + ' by ' + (h | 0)].filter(function (x) { return x !== '' && x != null; }).join(', ');
    }
    function plainText(s) { return String(s == null ? '' : s).replace(/<[^>]*>/g, ' ').replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim(); }

    function chartKind(type, cfg) {
        var ct = String((cfg && cfg.chartType) || '');
        if (type === 'rain-chart') return 'bars';
        if (type === 'energy-chart') return 'bars';
        if (type === 'wind-chart' && ct === 'direction') return 'compass';
        return 'line';
    }
    var SVG_OPEN = '<svg class="dzw-pv-svg" viewBox="0 0 48 24" preserveAspectRatio="none" aria-hidden="true" focusable="false">';
    function svgBars() {
        var hs = [8, 14, 10, 18, 12, 20, 15, 9], o = SVG_OPEN;
        hs.forEach(function (v, i) { o += '<rect x="' + (i * 6 + 1) + '" y="' + (24 - v) + '" width="4" height="' + v + '" fill="currentColor"/>'; });
        return o + '</svg>';
    }
    function svgLine(pts) {
        return SVG_OPEN + '<polyline points="' + (pts || '1,18 8,12 15,15 22,6 29,10 36,4 47,9') + '" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>';
    }
    function svgArc(f) {
        var a = Math.PI * (1 - f), x = 24 + 18 * Math.cos(a), y = 22 - 18 * Math.sin(a);
        return '<svg class="dzw-pv-svg dzw-pv-svg--arc" viewBox="0 0 48 26" aria-hidden="true" focusable="false">' +
               '<path d="M6 22 A18 18 0 0 1 42 22" fill="none" stroke="currentColor" stroke-opacity="0.25" stroke-width="4"/>' +
               '<path d="M6 22 A18 18 0 0 1 ' + x.toFixed(1) + ' ' + y.toFixed(1) + '" fill="none" stroke="currentColor" stroke-width="4"/></svg>';
    }
    function svgCompass() {
        return '<svg class="dzw-pv-svg dzw-pv-svg--sq" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="2"/>' +
               '<polygon points="12,4 15,13 12,11.5 9,13" fill="currentColor"/></svg>';
    }
    function svgBattery(f) {
        return '<svg class="dzw-pv-svg dzw-pv-svg--bat" viewBox="0 0 48 24" aria-hidden="true" focusable="false"><rect x="1" y="3" width="42" height="18" rx="3" fill="none" stroke="currentColor" stroke-width="2"/>' +
               '<rect x="44" y="9" width="3" height="6" fill="currentColor"/><rect x="4" y="6" width="' + (36 * f).toFixed(1) + '" height="12" fill="currentColor"/></svg>';
    }
    function barHtml(f) { return '<span class="dzw-pv-bar"><span style="width:' + Math.round(f * 100) + '%"></span></span>'; }
    function lines(n) {
        var o = '<span class="dzw-pv-lines" aria-hidden="true">', i, ws = [90, 70, 82, 60];
        for (i = 0; i < n; i++) o += '<span style="width:' + ws[i % 4] + '%"></span>';
        return o + '</span>';
    }
    /* the readings of a quick-stat as small cells (escaped values from the lookup); at most 8 */
    function statCells(cfg, deviceById) {
        var l = Array.isArray(cfg.devices) ? cfg.devices.slice(0, 8) : [], o = '<span class="dzw-pv-cells" aria-hidden="true">';
        l.forEach(function (e) { o += '<span>' + (valueText(lookup(deviceById, e && e.idx)) || '&middot;') + '</span>'; });
        return o + '</span>';
    }
    function glyph(c) { return '<i class="fa-solid ' + c + '" aria-hidden="true"></i>'; }

    function lookup(deviceById, idx) {
        if (idx == null || idx === '' || !deviceById) return null;
        var d = typeof deviceById === 'function' ? deviceById(String(idx)) : deviceById[String(idx)];
        return d || null;
    }
    function deviceOf(widget, deviceById) {
        var c = (widget && widget.config) || {};
        return lookup(deviceById, c.deviceIdx != null && c.deviceIdx !== '' ? c.deviceIdx : (c.idx != null && c.idx !== '' ? c.idx : c.tempIdx));
    }
    function tileLabel(widget, dev) {
        var sw = dev ? String(dev.SwitchType || '') : '';
        if (/Dimmer/i.test(sw)) return 'Dimmer';
        if (/Selector/i.test(sw)) return 'Selector';
        if (/Blinds/i.test(sw)) return 'Blinds';
        if (/Motion|Contact|Door|Smoke|Push/i.test(sw)) return sw;
        if (sw) return 'Switch';
        return dev ? 'Sensor' : 'Device';
    }
    function typeLabelOf(widget, dev, family) {
        var t = widget.type, cfg = widget.config || {};
        if (family === 'tile' || family === 'pill') return t === 'text-sensor' ? 'Text' : tileLabel(widget, dev);
        var base = TYPE_LABEL[t] || plainText(t) || 'Widget';
        if (t === 'energy-chart' || t === 'temperature-graph' || t === 'rain-chart' || t === 'wind-chart') {
            var ct = String(cfg.chartType || '');
            if (t === 'wind-chart' && ct === 'direction') return 'Wind direction';
            if (ct) return base + ' · ' + plainText(ENERGY_TYPE_LABEL[ct] || ct.replace(/[_-]+/g, ' '));
        }
        return base;
    }
    function controlHint(dev) {
        var sw = dev ? String(dev.SwitchType || '') : '';
        if (/Dimmer/i.test(sw)) return '<span class="dzw-pv-slider" aria-hidden="true"><span></span></span>';
        if (/Selector/i.test(sw)) return '<span class="dzw-pv-seg" aria-hidden="true"><span></span><span></span><span></span></span>';
        if (/Blinds/i.test(sw)) return '<span class="dzw-pv-ctl" aria-hidden="true">' + glyph('fa-chevron-up') + glyph('fa-stop') + glyph('fa-chevron-down') + '</span>';
        if (sw && !/Motion|Contact|Door|Smoke/i.test(sw)) return '<span class="dzw-pv-toggle" aria-hidden="true"><span></span></span>';
        return '';
    }

    /* One schematic card. opts: { esc, icon (class string), pos (style string), label (header text), name, guessed } */
    function previewCardHtml(widget, deviceById, opts) {
        opts = opts || {};
        var E = opts.esc || esc, cfg = widget.config || {}, dev = deviceOf(widget, deviceById);
        var fam = familyOf(widget.type, cfg), cat = categoryOf(widget, dev), ty = widget.type;
        var tl = typeLabelOf(widget, dev, fam);
        var name = String(opts.name != null ? opts.name : (dev && dev.Name) || cfg.title || cfg.label || (fam === 'header' ? opts.label : '') || '');
        var val = fam === 'header' ? '' : valueText(dev);
        var f = fractionOf(dev);
        var icon = opts.icon || ('fa-solid ' + (opts.roleIcon || CATEGORY[cat].icon));
        var sub = '', big = '';
        switch (fam) {
        case 'tile': sub = controlHint(dev); break;
        case 'pill': break;
        case 'scene': sub = glyph('fa-play'); break;
        case 'room': sub = lines(4); break;
        case 'favorites': sub = lines(3); break;
        case 'clock': big = '<span class="dzw-pv-big">12:34</span>'; break;
        case 'weather': sub = '<span class="dzw-pv-ctl" aria-hidden="true">' + glyph('fa-cloud-sun') + glyph('fa-droplet') + '</span>'; break;
        case 'forecast': sub = '<span class="dzw-pv-days" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span></span>'; break;
        case 'sunmoon': sub = '<span class="dzw-pv-ctl" aria-hidden="true">' + glyph(ty === 'moon-phase' ? 'fa-moon' : 'fa-sun') + '</span>'; break;
        case 'setpoint': big = '<span class="dzw-pv-big">' + (val || '21.0') + '</span>'; sub = '<span class="dzw-pv-ctl" aria-hidden="true">' + glyph('fa-minus') + glyph('fa-plus') + '</span>'; break;
        case 'gauge': sub = svgArc(f == null ? 0.6 : f); break;
        case 'energy-stat': sub = svgLine('1,16 8,14 15,17 22,9 29,12 36,6 47,8'); break;
        case 'energy-dash': sub = ty === 'self-sufficiency' ? barHtml(f == null ? 0.65 : f) : svgBattery(f == null ? 0.7 : f); if (ty === 'energy-dashboard') sub = svgBars(); break;
        case 'chart': { var ck = chartKind(ty, cfg); sub = ck === 'bars' ? svgBars() : (ck === 'compass' ? svgCompass() : svgLine()); break; }
        case 'log': sub = lines(4); break;
        case 'list': sub = lines(4); break;
        case 'statlist': sub = statCells(cfg, deviceById); break;
        case 'actions': sub = '<span class="dzw-pv-btns" aria-hidden="true"><span></span><span></span><span></span></span>'; break;
        case 'camera': sub = '<span class="dzw-pv-cam" aria-hidden="true">' + glyph('fa-video') + '</span>'; break;
        case 'dial': sub = svgArc(f == null ? 0.5 : f); break;
        case 'thermostat6': big = '<span class="dzw-pv-big">' + (val || '21.0') + '</span>'; sub = '<span class="dzw-pv-ctl" aria-hidden="true">' + glyph('fa-minus') + glyph('fa-plus') + '</span>'; break;
        case 'monitor': sub = barHtml(0.6) + barHtml(0.35) + barHtml(0.8); break;
        case 'url': sub = '<span class="dzw-pv-frame" aria-hidden="true">' + glyph(ty === 'image-widget' ? 'fa-image' : (ty === 'rss-feed' ? 'fa-rss' : (ty === 'google-calendar' ? 'fa-calendar-days' : (ty === 'html-widget' ? 'fa-code' : 'fa-window-maximize')))) + '</span>'; break;
        case 'header': break;
        default: break;
        }
        var cls = 'dzw-pv dzw-pv--' + fam + ' dzw-pv--c-' + cat;
        var al = ariaLabel(fam === 'header' ? '' : CATEGORY[cat].name, tl, name, widget.w, widget.h);
        var badge = opts.guessed ? '<span class="dzw-pv-badge">Guessed</span>' : '';
        var catIcon = '<i class="fa-solid ' + CATEGORY[cat].icon + '" aria-hidden="true"></i>';
        var body = fam === 'header'
            ? '<span class="dzw-pv-name dzw-pv-name--head">' + E(name) + '</span><span class="dzw-pv-rule" aria-hidden="true"></span>'
            : '<span class="dzw-pv-type">' + catIcon + ' ' + E(tl) + badge + '</span>' +
              '<span class="dzw-pv-row"><i class="dzw-pv-cat fa-solid ' + CATEGORY[cat].icon + '" aria-hidden="true"></i><i class="dzw-pv-ico ' + E(icon) + '" aria-hidden="true"></i>' +
              (name ? '<span class="dzw-pv-name">' + E(name) + '</span>' : (fam === 'generic' ? '<span class="dzw-pv-name">' + E(tl) + '</span>' : '')) +
              (val ? '<span class="dzw-pv-val">' + val + '</span>' : '') + '</span>' +
              (big ? '<span class="dzw-pv-bigwrap">' + big + '</span>' : '') +
              (sub ? '<span class="dzw-pv-sub">' + sub + '</span>' : '');
        if (opts.edit) {
            var ed = opts.edit;
            return '<div class="' + cls + '" style="' + (opts.pos || '') + '" role="button" tabindex="' + (ed.tab ? 0 : -1) + '" aria-pressed="' + (ed.sel ? 'true' : 'false') +
                   '" aria-describedby="dzw-ed-help" data-id="' + E(widget.id) + '" aria-label="' + E(al) +
                   '" data-family="' + fam + '" data-cat="' + cat + '"><span class="dzw-pv-in">' + body + '</span></div>';
        }
        return '<div class="' + cls + '" style="' + (opts.pos || '') + '" role="img" aria-label="' + E(al) + '" data-family="' + fam + '" data-cat="' + cat + '">' +
               '<span class="dzw-pv-in">' + body + '</span></div>';
    }

    /* The legend above the preview grid (the four category glyphs and names) */
    function previewLegendHtml(h) {
        var E = (h && h.esc) || esc;
        return '<div class="dzw-pvl" role="list">' + CAT_ORDER.map(function (c) {
            return '<span class="dzw-pvl-item dzw-pv--c-' + c + '" role="listitem"><i class="fa-solid ' + CATEGORY[c].icon + '" aria-hidden="true"></i> ' + E(CATEGORY[c].name) + '</span>';
        }).join('') + '</div><p class="dzw-hint dzw-pvl-note">Schematic preview, shapes are illustrative.</p>';
    }

    /* h.esc escapes, h.icon(placedEntry) returns a Font Awesome class string, h.devices lists the devices (for names, values, levels) */
    function previewHtml(res, h) {
        h = h || {};
        var map = {};
        (h.devices || []).forEach(function (d) { if (d && d.idx != null) map[String(d.idx)] = d; });
        var meta = {};
        res.placed.forEach(function (p) { meta[p.id] = p; });
        var ed = h.edit || null, tabId = null, selW = null;
        if (ed) {
            selW = ed.sel ? res.layout.widgets.filter(function (w) { return w.id === ed.sel; })[0] || null : null;
            tabId = selW ? selW.id : (res.layout.widgets.slice().sort(cmpYX)[0] || {}).id;
        }
        var html = res.layout.widgets.map(function (w) {
            var pos = 'grid-column:' + ((w.x | 0) + 1) + ' / span ' + (w.w | 0) + ';grid-row:' + ((w.y | 0) + 1) + ' / span ' + (w.h | 0);
            var eo = ed ? { sel: !!selW && selW.id === w.id, tab: w.id === tabId } : null;
            var p = meta[w.id];
            if (!p) {
                if (!res.kinds || res.kinds[w.id] !== 'header') return '';
                return previewCardHtml(w, map, { esc: h.esc, pos: pos, label: (res.labels || {})[w.id] || '', name: (res.labels || {})[w.id] || '', edit: eo });
            }
            var ic = (h.icon && h.icon(p)) || ('fa-solid ' + (ROLE_ICON[p.role] || CATEGORY[categoryOf(w, deviceOf(w, map))].icon));
            return previewCardHtml(w, map, { esc: h.esc, pos: pos, icon: ic, name: p.name, guessed: !!p.guessed, edit: eo });
        }).join('');
        /* the resize handle is its own grid item in the last cell of the selected card, outside the card so its overflow does not clip it */
        if (selW) html += '<span class="dzw-pv-rh" data-id="' + (h.esc || esc)(selW.id) + '" aria-hidden="true" style="grid-column:' + (selW.x + selW.w) + ' / span 1;grid-row:' + (selW.y + selW.h) + ' / span 1"></span>';
        return html;
    }

    /* ── save flow ─────────────────────────────────────────────────── */

    /* Turn a rejection or an error reply into { type, message }. */
    function classifyError(e) {
        if (e == null) return { type: 'refused', message: '' };
        if (typeof e === 'string') return { type: 'refused', message: e };
        var st = e.httpStatus != null ? e.httpStatus : (typeof e.status === 'number' ? e.status : null);
        if (e.error === 'no_helper') return { type: 'nohelper', message: '' };
        if (e.error === 'no_identity' || st === 401 || st === 403) return { type: 'auth', message: '' };
        if (st === 0 || st === -1 || e.name === 'TypeError' || e.error === 'network') return { type: 'network', message: '' };
        var msg = e.message || e.error || '';
        if (/rights|identity|permission|forbidden|not logged|login/i.test(String(msg))) return { type: 'auth', message: '' };
        return { type: 'refused', message: String(msg) };
    }
    function attempt(fn) {
        try {
            return Promise.resolve(fn()).then(function (v) { return { ok: true, value: v }; },
                                              function (e) { return { ok: false, err: classifyError(e) }; });
        } catch (e) { return Promise.resolve({ ok: false, err: classifyError(e) }); }
    }
    function widgetCount(layout) {
        if (typeof layout === 'string') { try { layout = JSON.parse(layout); } catch (e) { return -1; } }
        return layout && Array.isArray(layout.widgets) ? layout.widgets.length : -1;
    }
    function fail(reason, extra) {
        var r = { ok: false, reason: reason };
        Object.keys(extra || {}).forEach(function (k) { r[k] = extra[k]; });
        return r;
    }

    function reasonOf(err, other) {
        return err.type === 'auth' ? 'no_identity' : (err.type === 'network' ? 'network' : (err.type === 'nohelper' ? 'no_helper' : other));
    }

    /* env: { listLayouts(), saveLayout(meta, layout), readBack(id), newId() }.
       One create only (a fresh id, isDefault false): no delete, no copy, no overwrite, no retry. Replacing the
       open dashboard is updateFlow, a separate path with its own checks. */
    function saveFlow(env, name, layout) {
        var nm = String(name == null ? '' : name).trim();
        if (!nm) return Promise.resolve(fail('noname'));
        var count = layout.widgets.length;
        return attempt(function () { return env.listLayouts(); }).then(function (r) {
            if (!r.ok) return fail(reasonOf(r.err, 'precheck'), { detail: r.err.message });
            var list = Array.isArray(r.value) ? r.value : [];
            var names = list.map(function (l) { return l && l.name; });
            if (names.some(function (n) { return String(n).toLowerCase() === nm.toLowerCase(); })) {
                return fail('name_taken', { suggest: uniqueName(nm, names) });
            }
            var ids = list.map(function (l) { return l && l.id; });
            var id = env.newId(), g = 0;
            while (ids.indexOf(id) >= 0 && g++ < 5) id = env.newId();
            if (ids.indexOf(id) >= 0) return fail('id_clash');
            var meta = { id: id, name: nm, isDefault: false };
            return attempt(function () { return env.saveLayout(meta, layout); }).then(function (s) {
                /* a dropped connection on the POST is ambiguous: the server may have created it */
                if (!s.ok && s.err.type === 'network') return fail('create_unknown', { detail: s.err.message });
                if (!s.ok) return fail(reasonOf(s.err, 'refused'), { detail: s.err.message });
                return attempt(function () { return env.readBack(id); }).then(function (b) {
                    if (!b.ok) return fail('readback_failed', { saved: true, id: id, detail: b.err.message });
                    var got = widgetCount(b.value);
                    if (got !== count) return fail('mismatch', { saved: true, id: id, expected: count, got: got });
                    return { ok: true, id: id, name: nm, count: count,
                             meta: { id: id, name: nm, isDefault: false, updated: new Date().toISOString() } };
                });
            });
        });
    }

    /* ── one dashboard per room (pure) ─────────────────────────────── */

    function perRoomAllowed(goal) { return goal === 'overview' || goal === 'lights'; }
    /* the generate options of one room: only that room, no panel, no hero, no headers */
    function perRoomOpts(opts, planIdx) {
        return Object.assign({}, opts || {}, { template: (opts && opts.template) === 'lights' ? 'lights' : 'overview', plans: [String(planIdx)],
                                               unassigned: false, roomPanel: 'off', hero: false, headers: false, roomCap: PER_ROOM_CAP });
    }
    function emptyResult() {
        return { layout: { version: 2, columns: COLS, rowHeight: ROW_HEIGHT, margin: 8, animate: true, widgets: [] },
                 placed: [], skipped: [], inRoomWidget: [], labels: {}, sections: [], warnings: [], kinds: {}, bands: [], panel: null };
    }
    /* One generate() per selected room, in plan order. A room with fewer than 2 placed widgets is skipped (one that collapsed
       into a room widget is kept); at most ROOMS_MAX dashboards. -> { rooms: [{ plan, name, result }], skippedRooms: [{ plan, name, reason }] } */
    function generatePerRoom(data, opts) {
        var o = opts || {}, rooms = [], skippedRooms = [];
        var sel = Array.isArray(o.plans) ? o.plans.map(String) : null;
        normalisePlans(data && data.plans).filter(function (p) { return p.name !== HIDDEN_PLAN && (!sel || sel.indexOf(p.idx) >= 0); }).forEach(function (p) {
            var title = headerText(p.name, 'Room');
            var res = generate(data, perRoomOpts(o, p.idx));
            /* a room over the section limit would collapse into one room widget: that is no dashboard, so it gets the widget cap instead */
            if ((res.inRoomWidget || []).length) res = generate(data, Object.assign(perRoomOpts(o, p.idx), { roomCap: MAX_CAP }));
            if (res.layout.widgets.length < 2 && !(res.inRoomWidget || []).length) {
                skippedRooms.push({ plan: p.idx, name: title, reason: res.layout.widgets.length ? 'Only one widget' : 'No devices to show' });
            } else if (rooms.length >= ROOMS_MAX) {
                skippedRooms.push({ plan: p.idx, name: title, reason: 'Over the limit of ' + ROOMS_MAX + ' dashboards' });
            } else rooms.push({ plan: p.idx, name: title, result: res });
        });
        return { rooms: rooms, skippedRooms: skippedRooms };
    }
    /* prefix + room name, each unique against the existing dashboards and the names already chosen here */
    function batchNames(titles, prefix, existing) {
        var taken = (existing || []).slice(), pre = prefix == null ? DEFAULT_PREFIX : String(prefix);
        return (titles || []).map(function (t) {
            var n = uniqueName((pre + t).trim().slice(0, 80) || 'Room', taken);
            taken.push(n);
            return n;
        });
    }

    /* What the wizard saved a layout from, kept in the layout under ngWizard (DD keeps unknown layout keys): only
       settings, no device lists. Added at save time; generate() never returns it. */
    var STAMP_KEYS = ['period', 'density', 'compact', 'headers', 'hero', 'summaryLists', 'roomPanel', 'panelSide', 'panelW', 'cap', 'plans', 'unassigned',
                      'favoritesOnly', 'order', 'energyExclude', 'roomCap', 'perRoom', 'target'];
    function wizardStamp(template, opts, planIdx) {
        var o = planIdx != null ? Object.assign({}, perRoomOpts(opts, planIdx), { perRoom: true }) : (opts || {}), out = {};
        STAMP_KEYS.forEach(function (k) { if (o[k] !== undefined && o[k] !== null) out[k] = JSON.parse(JSON.stringify(o[k])); });
        if (template === 'custom' && o.selection) out.selection = JSON.parse(JSON.stringify(o.selection));
        var st = { v: 1, template: templateId(template), opts: out };
        if (planIdx != null) st.plan = String(planIdx);
        return st;
    }
    function stampLayout(layout, stamp) { return Object.assign({}, layout, { ngWizard: stamp }); }
    /* the entries saveBatchFlow takes: b = generatePerRoom result, o = { prefix, existing, template, opts } */
    function batchEntries(b, o) {
        var names = batchNames(b.rooms.map(function (r) { return r.name; }), o.prefix, o.existing);
        return b.rooms.map(function (r, i) {
            return { name: names[i], plan: r.plan, layout: stampLayout(r.result.layout, wizardStamp(o.template, o.opts, r.plan)) };
        });
    }

    /* Sequential saveFlow. A name taken meanwhile is retried once with the suggested name; any other failure
       (create_unknown included) stops the batch. -> { saved: [{ name, id, count, meta }], failed: [{ name, reason, text, ... }], notTried: [name] } */
    function saveBatchFlow(env, entries, onProgress) {
        var saved = [], failed = [], list = entries || [];
        function one(i) {
            if (i >= list.length) return Promise.resolve({ saved: saved, failed: failed, notTried: [] });
            var e = list[i];
            if (typeof onProgress === 'function') { try { onProgress(i, list.length, e.name); } catch (x) { /* progress is only a display */ } }
            return saveFlow(env, e.name, e.layout).then(function (r) {
                if (!r.ok && r.reason === 'name_taken' && r.suggest) return saveFlow(env, r.suggest, e.layout).then(function (r2) { return [r2, r.suggest]; });
                return [r, e.name];
            }).then(function (pair) {
                var r = pair[0], nm = pair[1];
                if (r.ok) { saved.push({ name: r.name, id: r.id, count: r.count, meta: r.meta, plan: e.plan }); return one(i + 1); }
                failed.push({ name: nm, reason: r.reason, text: failureText(r, nm), saved: !!r.saved, id: r.id });
                return { saved: saved, failed: failed, notTried: list.slice(i + 1).map(function (x) { return x.name; }) };
            });
        }
        return one(0);
    }

    function batchNamesMarkup(names, esc) {
        return '<ul class="dzw-names" aria-label="Dashboards to create">' + names.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul>';
    }
    /* The Save step of the per-room mode. v: { names, prefix } */
    function batchSaveMarkup(v, esc) {
        var n = v.names.length;
        if (!n) return '<p class="dzw-lead">No room has enough devices for its own dashboard.</p>' +
            '<div class="dzw-actions"><button type="button" class="dzw-btn" data-act="saveall" data-k="saveall" data-off="1" disabled aria-describedby="dzw-nosave">' +
            '<i class="fa-solid fa-floppy-disk" aria-hidden="true"></i> Save 0 new dashboards</button></div>' +
            '<p class="dzw-hint" id="dzw-nosave" role="note">No room has enough devices for its own dashboard. Pick other rooms or another template.</p>';
        return '<p class="dzw-lead">' + n + ' new dashboard' + (n === 1 ? '' : 's') + ' will be created, one per room. Existing dashboards are not touched and none is made your default.</p>' +
            '<div class="dzw-field"><label class="dzw-label" for="dzw-prefix">Name prefix</label>' +
            '<input type="text" id="dzw-prefix" class="dzw-input" maxlength="40" value="' + esc(v.prefix) + '" data-k="prefix"></div>' +
            '<div class="dzw-names-host">' + batchNamesMarkup(v.names, esc) + '</div>' +
            '<p class="dzw-hint" role="note">There is no undo for this. Delete unwanted ones from the Dynamic Dashboard menu.</p>' +
            '<div class="dzw-actions"><button type="button" class="dzw-btn" data-act="saveall" data-k="saveall">' +
            '<i class="fa-solid fa-floppy-disk" aria-hidden="true"></i> Save ' + n + ' new dashboard' + (n === 1 ? '' : 's') + '</button></div>';
    }
    /* The summary after a batch: b = saveBatchFlow result, total = entries tried for */
    function batchSummaryMarkup(b, total, esc) {
        var h = '<div class="dzw-summary" role="group" aria-labelledby="dzw-sum-h"><p class="dzw-lead" id="dzw-sum-h" tabindex="-1" data-k="sum-h">Saved ' + b.saved.length + ' of ' + total + ' dashboard' + (total === 1 ? '' : 's') + '.</p><ul class="dzw-names">';
        b.saved.forEach(function (s, i) {
            h += '<li><span><i class="fa-solid fa-check" aria-hidden="true"></i> ' + esc(s.name) + ' <span class="dzw-hint">(' + (+s.count | 0) + ' widgets)</span></span> ' +
                 '<button type="button" class="dzw-btn dzw-btn--quiet" data-act="open-saved" data-v="' + i + '" data-k="open-' + i + '" aria-label="Open ' + esc(s.name) + '">Open</button></li>';
        });
        b.failed.forEach(function (f) {
            h += '<li><span><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> Not saved: ' + esc(f.name) + '</span> <span class="dzw-hint">' + esc(f.text) + '</span></li>';
        });
        b.notTried.forEach(function (n) { h += '<li><span>Not tried: ' + esc(n) + '</span></li>'; });
        return h + '</ul><p class="dzw-hint" role="note">Delete unwanted ones from the Dynamic Dashboard menu. The wizard never deletes a dashboard.</p>' +
            '<div class="dzw-actions"><button type="button" class="dzw-btn dzw-btn--quiet" data-act="batch-close" data-k="batch-close">Close</button></div></div>';
    }
    /* the room switcher and the notes of the per-room preview */
    function roomChipsMarkup(b, sel, esc) {
        var h = '<div class="dzw-field"><span class="dzw-label" id="dzw-prrooms">Dashboards (one per room)</span><div class="dzw-chips" role="group" aria-labelledby="dzw-prrooms">' +
            b.rooms.map(function (r, i) {
                return '<button type="button" class="dzw-chip' + (i === sel ? ' dzw-chip--on' : '') + '" aria-pressed="' + (i === sel ? 'true' : 'false') + '" data-act="prroom" data-v="' + i + '" data-k="prroom-' + i + '">' +
                       esc(r.name) + ' <span class="dzw-chip-n">' + r.result.layout.widgets.length + '</span></button>';
            }).join('') + '</div></div>';
        if (b.skippedRooms.length) {
            h += '<details class="dzw-skipped"><summary>Rooms without a dashboard (' + b.skippedRooms.length + ')</summary><ul>' + b.skippedRooms.map(function (s) {
                return '<li><span>' + esc(s.name) + '</span> <span class="dzw-hint">' + esc(s.reason) + '</span></li>';
            }).join('') + '</ul></details>';
        }
        return h;
    }

    /* ── replace the open dashboard ────────────────────────────────── */

    function isTrue(v) { return v === true || v === 'true'; }
    /* the same layout whatever the whitespace or key spacing of the stored string */
    function canon(x) {
        try { return JSON.stringify(typeof x === 'string' ? JSON.parse(x) : x); } catch (e) { return String(x); }
    }
    function sameBase(a, b) {
        if (!a || !b) return false;
        if (canon(a.layout) !== canon(b.layout)) return false;
        if (String(a.name) !== String(b.name)) return false;
        if (isTrue(a.isDefault) !== isTrue(b.isDefault)) return false;
        if (a.updated != null && b.updated != null && String(a.updated) !== String(b.updated)) return false;
        return true;
    }
    function repFail(reason, extra) { var r = fail(reason, extra); r.mode = 'replace'; return r; }
    function undoFail(reason, extra) { var r = fail(reason, extra); r.mode = 'undo'; return r; }
    function editingNow(env) { try { return typeof env.isEditing === 'function' && !!env.isEditing(); } catch (e) { return false; } }
    /* Leave DD's edit mode (no save) right before a write, so DD does not keep an old snapshot that Cancel would restore.
       An env without leaveEdit has nothing to leave. */
    function leaveFlow(env) {
        if (typeof env.leaveEdit !== 'function') return Promise.resolve({ ok: true });
        var dirty = false;
        return attempt(function () {
            return Promise.resolve(env.leaveEdit()).catch(function (e) { if (e && e.error === 'dirty') dirty = true; throw e; });
        }).then(function (l) {
            if (l.ok) return { ok: true };
            return dirty ? { dirty: true } : { ok: false };
        });
    }
    /* Browser leaveEdit as a factory so it can be driven with a fake DD scope. getScope() -> DD scope or null,
       getTimeout() -> the injector $timeout or null (the module never uses setTimeout), digest(fn) runs fn in a digest.
       Resolves true once editMode is off; rejects {error:'dirty'|'no_leave'|'stuck'}. Never saves. */
    function makeLeaveEdit(getScope, getTimeout, digest) {
        return function leaveEdit() {
            var sc = getScope();
            if (!sc || !sc.editMode) return Promise.resolve(true);
            if (sc.isDirty) return Promise.reject({ error: 'dirty' });
            var fn = typeof sc.cancelEdit === 'function' ? 'cancelEdit' : (typeof sc.toggleEditMode === 'function' ? 'toggleEditMode' : '');
            if (!fn) return Promise.reject({ error: 'no_leave' });
            return new Promise(function (resolve, reject) {
                try { digest(function () { sc[fn](); }); } catch (e) { reject(e); return; }
                /* cancelEdit clears editMode in $evalAsync, which the digest above drains; the $timeout re-check
                   covers a digest that was already running. */
                if (!sc.editMode) { resolve(true); return; }
                var to = getTimeout();
                if (!to) { reject({ error: 'stuck' }); return; }
                to(function () { if (sc.editMode) reject({ error: 'stuck' }); else resolve(true); }, 50);
            });
        };
    }
    /* Open a saved dashboard in DD's editor. getScope() -> DD scope or null, getTimeout() -> the injector $timeout or null (this module never uses
       the window timers), digest(fn) runs fn in a digest, leaveEdit() is makeLeaveEdit's, show(id) switches to the dashboard (false: it could not).
       DD's switchLayout is asynchronous: it confirms, then loadLayout sets loading and, when the read is back, activeLayout and activeData together.
       So the new dashboard is there when activeLayout.id matches AND loading is off; only then does toggleEditMode snapshot the right data.
       Resolves true with the editor open; rejects { error: 'no_scope' | 'dirty' | 'not_switched' | 'no_toggle' | 'stuck' }. Nothing is written. */
    var OPEN_TICKS = 30, OPEN_MS = 100;
    function makeOpenEditor(getScope, getTimeout, digest, leaveEdit, show) {
        return function openEditor(id) {
            if (!getScope()) return Promise.reject({ error: 'no_scope' });
            return Promise.resolve().then(function () { return leaveEdit(); }).then(null, function (e) {
                throw { error: e && e.error === 'dirty' ? 'dirty' : (e && e.error === 'no_scope' ? 'no_scope' : 'stuck') };
            }).then(function () {
                if (!getScope()) throw { error: 'no_scope' };
                /* A same-id replace: the old activeLayout already matches, so a failed read would look like success. DD replaces both
                   activeLayout and activeData on a good read and sets sc.error on a bad one, so the editor opens only after one of
                   those objects changed (and no new error); a new error is 'stale'. */
                var b0 = getScope(), beforeLayout = b0.activeLayout, beforeData = b0.activeData, beforeError = b0.error;
                var sameId = !!(beforeLayout && String(beforeLayout.id) === String(id));
                if (show(id) === false) throw { error: 'not_switched' };
                return new Promise(function (resolve, reject) {
                    var ticks = 0;
                    function tick(next) {
                        var to = getTimeout();
                        if (!to) { reject({ error: 'stuck' }); return; }
                        to(next, OPEN_MS);
                    }
                    function ready(sc) {
                        if (!(sc.activeLayout && String(sc.activeLayout.id) === String(id)) || sc.loading) return false;
                        if (!sameId) return true;
                        return !sc.error && (sc.activeLayout !== beforeLayout || sc.activeData !== beforeData);
                    }
                    function confirmOn() {
                        var sc = getScope();
                        if (!sc) { reject({ error: 'no_scope' }); return; }
                        if (sc.editMode === true) resolve(true); else reject({ error: 'stuck' });
                    }
                    function poll() {
                        var sc = getScope();
                        if (!sc) { reject({ error: 'no_scope' }); return; }
                        if (sameId && !sc.loading && sc.error && sc.error !== beforeError) { reject({ error: 'stale' }); return; }
                        if (!ready(sc)) {
                            if (++ticks >= OPEN_TICKS) { reject({ error: sameId ? 'stale' : 'not_switched' }); return; }
                            tick(poll); return;
                        }
                        if (sc.editMode) { resolve(true); return; }
                        if (typeof sc.toggleEditMode !== 'function') { reject({ error: 'no_toggle' }); return; }
                        try { digest(function () { sc.toggleEditMode(); }); } catch (e) { reject({ error: 'stuck' }); return; }
                        tick(confirmOn);
                    }
                    poll();
                });
            });
        };
    }
    function rawString(v) { return typeof v === 'string' ? v : JSON.stringify(v); }
    function inList(list, id) {
        return (Array.isArray(list) ? list : []).some(function (l) { return l && String(l.id) === String(id); });
    }

    /* env adds: isEditing(), readLayout(id) -> {id, name, isDefault, updated, layout: raw string},
       updateLayout(meta, layout). One write, never a retry, never an automatic undo.
       target: {id, name, isDefault}; baseline: what readLayout returned when the user reached the save step. */
    function updateFlow(env, target, layout, baseline) {
        if (!target || !target.id) return Promise.resolve(repFail('no_target'));
        if (editingNow(env)) return Promise.resolve(repFail('dd_editing', { target: target }));
        var count;
        try { count = layout.widgets.length; } catch (e) { count = undefined; }
        if (typeof count !== 'number') return Promise.resolve(repFail('bad_layout', { target: target }));
        return attempt(function () { return env.listLayouts(); }).then(function (r) {
            if (!r.ok) return repFail(reasonOf(r.err, 'update_precheck'), { detail: r.err.message, target: target });
            if (!inList(r.value, target.id)) return repFail('target_gone', { target: target });
            return attempt(function () { return env.readLayout(target.id); }).then(function (f) {
                if (!f.ok) return repFail(reasonOf(f.err, 'update_precheck'), { detail: f.err.message, target: target });
                var fresh = f.value;
                if (!sameBase(fresh, baseline)) return repFail('conflict', { fresh: fresh, target: target });
                var backup = { id: target.id, name: fresh.name, isDefault: isTrue(fresh.isDefault), layout: fresh.layout };
                var meta = { id: target.id, name: fresh.name, isDefault: backup.isDefault };
                if (editingNow(env)) return repFail('dd_editing', { target: target });
                var sent = JSON.stringify(layout);
                return leaveFlow(env).then(function (left) {
                    if (left.dirty) return repFail('dd_editing', { target: target });
                    if (!left.ok) return repFail('dd_edit_stuck', { target: target });
                    return attempt(function () { return env.updateLayout(meta, layout); }).then(function (w) {
                        if (!w.ok) {
                            if (w.err.type === 'network') return repFail('update_unknown', { written: 'unknown', backup: backup, target: target, sent: sent, wrote: sent });
                            return repFail(reasonOf(w.err, 'update_refused'), { written: false, detail: w.err.message, target: target });
                        }
                        return attempt(function () { return env.readBack(target.id); }).then(function (b) {
                            if (!b.ok) return repFail('update_readback_failed', { written: true, backup: backup, detail: b.err.message, target: target, sent: sent, wrote: sent });
                            var got = widgetCount(b.value), back = rawString(b.value);
                            if (got !== count) return repFail('update_mismatch', { written: true, backup: backup, expected: count, got: got, target: target, sent: sent, wrote: back });
                            return { ok: true, mode: 'replace', id: target.id, name: fresh.name, count: count, backup: backup,
                                     written: back, wrote: back, sent: sent };
                        });
                    });
                });
            });
        });
    }

    /* Put the backup back. Writes only when the server still holds what the replace wrote. */
    function undoFlow(env, backup, written, sent) {
        if (!backup || !backup.id) return Promise.resolve(undoFail('no_target'));
        if (editingNow(env)) return Promise.resolve(undoFail('dd_editing'));
        return attempt(function () { return env.listLayouts(); }).then(function (r) {
            if (!r.ok) return undoFail(reasonOf(r.err, 'update_precheck'), { detail: r.err.message });
            if (!inList(r.value, backup.id)) return undoFail('target_gone');
            return attempt(function () { return env.readLayout(backup.id); }).then(function (f) {
                if (!f.ok) return undoFail(reasonOf(f.err, 'update_precheck'), { detail: f.err.message });
                var fresh = f.value, now = canon(fresh.layout);
                if (now === canon(backup.layout)) return { ok: true, mode: 'undo', nothing: true, id: backup.id, name: fresh.name };
                if (now !== canon(written) && (sent == null || now !== canon(sent))) return undoFail('undo_conflict');
                var meta = { id: backup.id, name: fresh.name, isDefault: isTrue(fresh.isDefault) };
                if (editingNow(env)) return undoFail('dd_editing');
                return leaveFlow(env).then(function (left) {
                    if (left.dirty) return undoFail('dd_editing');
                    if (!left.ok) return undoFail('dd_edit_stuck');
                    return attempt(function () { return env.updateLayout(meta, backup.layout); }).then(function (w) {
                        if (!w.ok) return undoFail(reasonOf(w.err, 'undo_refused'), { detail: w.err.message });
                        return attempt(function () { return env.readBack(backup.id); }).then(function (b) {
                            if (!b.ok) return undoFail(reasonOf(b.err, 'undo_refused'), { written: true, detail: b.err.message });
                            var want = widgetCount(backup.layout), got = widgetCount(b.value);
                            if (got !== want) return undoFail('undo_refused', { written: true, expected: want, got: got });
                            return { ok: true, mode: 'undo', id: backup.id, name: fresh.name, count: got };
                        });
                    });
                });
            });
        });
    }

    var MESSAGES = {
        noname: 'Give the dashboard a name first.',
        no_identity: 'Sign in with a user account to save; you can still download the JSON.',
        network: 'Could not reach Domoticz. Nothing was saved. Check the connection and try again, or download the JSON.',
        precheck: 'Domoticz did not return the dashboard list, so nothing was saved. You can still download the JSON.',
        refused: 'Domoticz refused to save the dashboard. Nothing was saved.',
        no_helper: 'The theme write helper (ngApiMutate) is not available, so nothing was saved. Reload the page, or download the JSON.',
        name_taken: 'A dashboard with this name already exists. The name was changed; check it and save again.',
        id_clash: 'Could not get a free dashboard id. Nothing was saved. Try again.',
        mismatch: 'The dashboard was saved, but Domoticz stored a different number of widgets than expected. Open it from the dashboard list and check it.',
        readback_failed: 'The dashboard was saved, but it could not be read back to verify it. Open it from the dashboard list and check it.',
        create_unknown: 'The connection dropped while saving. The dashboard may have been created; check the dashboard list before saving again.',
        no_target: 'No dashboard is open, so there is nothing to replace. Save it as a new dashboard instead.',
        dd_editing: 'The dashboard has unsaved edits. Save or cancel them there first. Nothing was written.',
        dd_edit_stuck: "Could not leave the dashboard's edit mode, so nothing was written. Press Done or Cancel in the dashboard and try again.",
        target_gone: 'The dashboard to replace no longer exists. Nothing was written. Save it as a new dashboard instead.',
        update_precheck: 'Could not read the current dashboard, so nothing was written. You can still download the JSON.',
        conflict: 'This dashboard was changed elsewhere after you opened this step. Nothing was written. The widget count below is updated: confirm again to replace it.',
        update_refused: 'Domoticz refused to update the dashboard. Nothing was changed.',
        update_unknown: 'The connection dropped while writing. The dashboard may or may not have been replaced. Its previous layout is kept here: use Undo or download it.',
        update_mismatch: 'The dashboard was replaced, but Domoticz stored a different number of widgets than expected. Use Undo to restore the previous layout.',
        update_readback_failed: 'The dashboard was replaced, but it could not be read back to verify it. Check it, or use Undo.',
        undo_conflict: 'The dashboard changed again after the replace, so Undo wrote nothing. Download the previous layout to keep it.',
        undo_refused: 'Domoticz refused to restore the previous layout. The dashboard still has the new one; download the previous layout to keep it.',
        bad_layout: 'The generated layout is not valid, so nothing was written. Go back and try again.',
        undo_nothing: 'The dashboard already has its previous layout; nothing was written.'
    };

    /* Text for a failed save. When the dashboard was already created (read-back failed
       or did not match) it names the new dashboard, so a retry does not create a duplicate. */
    function failureText(r, name) {
        var t = MESSAGES[r.reason] || 'Saving failed.';
        if (r.reason === 'refused' && r.detail && r.mode !== 'replace' && r.mode !== 'undo') t += ' (' + r.detail + ')';
        if (r.mode === 'replace' || r.mode === 'undo') {
            var tn = (r.target && r.target.name != null) ? r.target.name : name;
            if ((r.reason === 'update_refused' || r.reason === 'undo_refused') && r.detail) t += ' (' + r.detail + ')';
            if (tn) t += ' Dashboard: "' + String(tn) + '".';
            if (r.mode === 'replace' && (r.written === true || r.written === 'unknown')) t += ' Undo is available below.';
            return t;
        }
        if (r.saved) {
            t += ' It was created as "' + String(name == null ? '' : name) + '" (id ' + r.id + '). Do not save again: that would create a second copy.';
        }
        return t;
    }

    /* getversion carries the build as Revision (number) and inside version ("2026.4 (build 18714)") */
    function revisionFrom(d) {
        if (!d || typeof d !== 'object') return 0;
        var keys = Object.keys(d), i, n, m;
        for (i = 0; i < keys.length; i++) {
            if (String(keys[i]).toLowerCase() === 'revision') { n = parseInt(d[keys[i]], 10); if (isFinite(n) && n > 0) return n; }
        }
        for (i = 0; i < keys.length; i++) {
            if (String(keys[i]).toLowerCase() === 'version') {
                m = /build\s*(\d+)/i.exec(String(d[keys[i]]));
                if (m) return parseInt(m[1], 10);
            }
        }
        return 0;
    }

    /* False while a save is running: the wizard must not close then */
    function mayClose(st) { return !(st && st.busy); }

    var PERIOD_NOTE = 'Small counter graphs and the barometer always show the last 24 hours.';
    var PERIOD_LABEL = { day: 'Day', week: 'Week', month: 'Month', year: 'Year' };
    /* the Insights period chips (pure markup; chip is the UI's chip builder) */
    function periodChips(period, chip, esc) {
        return '<div class="dzw-field"><span class="dzw-label" id="dzw-period">Period</span><div class="dzw-chips" role="group" aria-labelledby="dzw-period">' +
            PERIODS.map(function (p) {
                return chip('data-act="period" data-v="' + esc(p) + '" data-k="period-' + esc(p) + '"', p === period, esc(PERIOD_LABEL[p]));
            }).join('') + '</div><span class="dzw-hint">' + esc(PERIOD_NOTE) + '</span></div>';
    }
    /* the period chips belong to Insights only; '' for every other goal */
    function periodChipsFor(goal, period, chip, esc) { return defOf(goal).period ? periodChips(period, chip, esc) : ''; }
    /* step 1 needs a room (or Unassigned) for the goals that group by room; energy and insights do not (Insights
       only uses rooms for its Climate section, which is dropped when none is picked) */
    function roomsRequired(goal) { return !!defOf(goal).rooms; }
    /* the Summary lists option belongs to the Overview and Climate goals */
    /* the room panel setting a goal starts with, until the user picks one: off for the wall panel, auto for the rest */
    function defaultRoomPanel(goal) { return defOf(goal).panelOff ? 'off' : 'auto'; }
    function summaryOptionApplies(goal) { return !!defOf(goal).summary; }
    /* the Hero checkbox of a goal: { applies, fixed, label }; a goal without a hero row has no box to use */
    function heroOption(goal) { var d = defOf(goal); return { applies: !!d.hero && !d.heroFixed, fixed: !!d.heroFixed, label: d.heroLabel || 'Hero row (Overview and Temperature)' }; }
    var HERO_NEEDS_ONE = 'Hero needs exactly one thermostat.';
    /* The Hero checkbox and its reason line, or nothing for a goal without a hero row. st: { goal, on, note }; the wall panel's is checked and locked
       (aria-describedby points at the visible reason), Temperature may carry a note when the hero could not be made. */
    function heroFieldMarkup(st, esc) {
        var o = heroOption(st.goal);
        if (!o.applies && !o.fixed) return '';
        var why = o.fixed ? 'Always on for this goal.' : (st.on && st.note ? st.note : '');
        return '<label class="dzw-check"><input type="checkbox" data-opt="hero" data-k="opt-hero"' + ((o.fixed || st.on) ? ' checked' : '') + (o.fixed ? ' disabled' : '') +
               (why ? ' aria-describedby="dzw-hero-why"' : '') + '> <span>' + esc(o.label) + '</span></label>' +
               (why ? '<span class="dzw-hint" id="dzw-hero-why" role="note">' + esc(why) + '</span>' : '');
    }
    var EMPTY_TEXT = {
        insights: 'There is nothing to chart yet. Insights needs energy meters, temperature sensors or weather sensors (rain, wind, barometer). Go back and pick more rooms or another goal.',
        temperature: 'No indoor temperature sensors or thermostats match these choices. Outdoor sensors are in Weather. Go back and pick more rooms or another goal.',
        weather: 'There is nothing to show yet. Weather needs an outdoor temperature, wind, rain or pressure sensor, or a location set in Domoticz for the sun and the forecast.',
        wallpanel: 'There is nothing for a wall panel yet. It needs favourites, at least two scenes, a camera, an outdoor sensor or a location set in Domoticz.',
        system: 'This Domoticz offers no system widgets, so there is nothing to show.',
        custom: 'Nothing to place yet. Go back and pick widgets and devices.'
    };
    function emptyText(goal) {
        return EMPTY_TEXT[templateId(goal)] || 'Nothing matches these choices. Go back and pick more rooms or another goal.';
    }
    /* a generate result with nothing worth saving: no widget, or (wall panel) only the clock */
    function resultEmpty(res, goal) {
        var ws = (res && res.layout && res.layout.widgets) || [];
        if (templateId(goal) === 'wallpanel') ws = ws.filter(function (w) { return w.type !== 'clock'; });
        return !ws.length;
    }
    /* Goals the data cannot fill are shown disabled with the reason. data: { devices, scenes, plans, cameras, registry,
       energySettings, forecastLocation }. null when the goal is available. */
    var GOAL_OFF = {
        weather: 'No weather sensor and no location set in Domoticz',
        wallpanel: 'No favourites, scenes, cameras or weather to show',
        system: 'This Domoticz has no system status widget'
    };
    var GOAL_OFF_UNREAD = 'Could not read the location setting';   /* weather: forecastLocation null (the read failed) and no weather device */
    /* What goalAvailable needs from the data, worked out once per data set: prepare() and outdoorOf() are not cheap and the
       goal cards ask on every render. The key is the identity of every input (S.data's arrays do not change between loads). */
    var AVAIL_KEYS = ['devices', 'scenes', 'plans', 'cameras', 'registry', 'energySettings', 'forecastLocation'], availMemo = null, availComputes = 0;
    function availFacts(data) {
        if (availMemo && AVAIL_KEYS.every(function (k) { return availMemo.key[k] === data[k]; })) return availMemo.facts;
        availComputes++;
        var prep = prepare(data, { compact: true }), out = outdoorOf(prep.items, prep.planById, data.energySettings), key = {};
        AVAIL_KEYS.forEach(function (k) { key[k] = data[k]; });
        var facts = {
            temp: prep.items.some(function (it) { return it.kind === 'device' && it.role === 'temp' && out[it.idx]; }),
            wx: prep.items.some(function (it) { return it.kind === 'device' && (it.role === 'weather' || it.role === 'baro'); }),
            favs: prep.items.some(function (it) { return it.kind === 'device' && it.fav; }),
            scenes: prep.items.filter(function (it) { return it.kind === 'scene'; }).length >= ACTIONS_MIN,
            cameras: camerasUsable(data.cameras).length > 0
        };
        availMemo = { key: key, facts: facts };
        return facts;
    }
    function goalAvailable(goal, data) {
        goal = templateId(goal);
        if (!GOAL_OFF[goal]) return null;
        data = data || {};
        if (goal === 'system') return hasType('system-status', data.registry) ? null : GOAL_OFF.system;
        var f = availFacts(data), loc = data.forecastLocation === true;
        if (goal === 'weather') return (f.temp || f.wx || loc) ? null : (data.forecastLocation === null ? GOAL_OFF_UNREAD : GOAL_OFF.weather);
        return (f.favs || f.scenes || f.cameras || f.temp || f.wx || loc) ? null : GOAL_OFF.wallpanel;
    }
    /* the goal cards (pure; esc escapes text): an unavailable goal is aria-disabled (not disabled: the card stays focusable and
       the reason is read with it) with its reason in a visible span inside the button (part of its name, so it is read once:
       no aria-describedby), and data-off="1" so the wizard's enable pass and the click handler leave it alone */
    function goalCardsMarkup(current, data, esc) {
        return GOALS.map(function (g) {
            var on = g.id === current, off = goalAvailable(g.id, data);
            return '<button type="button" aria-pressed="' + on + '" class="dzw-goal' + (on ? ' dzw-goal--on' : '') + '"' +
                   (off ? ' aria-disabled="true" data-off="1"' : '') +
                   ' data-act="goal" data-v="' + esc(g.id) + '" data-k="goal-' + esc(g.id) + '"><i class="fa-solid ' + esc(g.icon) + '" aria-hidden="true"></i>' +
                   '<span class="dzw-goal-name">' + esc(g.label) + '</span><span class="dzw-goal-desc">' + esc(g.desc) + '</span>' +
                   (off ? '<span class="dzw-goal-off">' + esc(off) + '</span>' : '') + '</button>';
        }).join('');
    }
    /* ── Custom mode ───────────────────────────────────────────────── */

    /* The steps by id; stepsFor() lists the ones a goal goes through. Custom replaces Rooms with Widgets and Devices. */
    var STEP_DEF = {
        goal:    { label: 'Goal', icon: 'fa-bullseye' },
        widgets: { label: 'Widgets', icon: 'fa-puzzle-piece' },
        devices: { label: 'Devices', icon: 'fa-list-check' },
        rooms:   { label: 'Rooms', icon: 'fa-door-open' },
        options: { label: 'Options', icon: 'fa-sliders' },
        preview: { label: 'Preview', icon: 'fa-eye' },
        save:    { label: 'Save', icon: 'fa-floppy-disk' }
    };
    function stepsFor(goal) {
        return templateId(goal) === 'custom' ? ['goal', 'widgets', 'devices', 'options', 'preview', 'save'] : ['goal', 'rooms', 'options', 'preview', 'save'];
    }

    var CUSTOM_CAT_ORDER = ['devices', 'climate', 'energy', 'info', 'system', 'content'];
    var CUSTOM_CAT_LABEL = { devices: 'Devices', climate: 'Climate', energy: 'Energy', info: 'Info', system: 'System', content: 'Content' };
    var CUSTOM_MAX_SPECS = 64, CUSTOM_MAX_PICKS = 200, PICK_PAGE = 50;
    var PICK_NOUN = { device: 'device', scenes: 'scene', camera: 'camera', plans: 'room' };
    var PICK_KEY_RE = /^(deviceIdx|sceneIdx|devices|actions|layout|cameraIdx|planIdx|tempDeviceIdx|setpointDeviceIdx|tempIdx|windIdx|baroIdx|device\d+|metric\d+)$/;

    /* the keys the Options period drives: a loaded selection must not pin them, the period decides */
    function stripPeriodKeys(cfg, type) {
        var out = {}, drives = Object.keys(periodCfg(type, DEFAULT_PERIOD));
        Object.keys(cfg || {}).forEach(function (k) { if (drives.indexOf(k) < 0) out[k] = cfg[k]; });
        return out;
    }
    function stripPickKeys(cfg) {
        var out = {};
        if (!cfg || typeof cfg !== 'object') return out;
        Object.keys(cfg).forEach(function (k) { if (!PICK_KEY_RE.test(k)) out[k] = cfg[k]; });
        return out;
    }
    /* 'each': one widget per pick (device, scene, camera, room); 'slots': one widget over positional devices; 'one': one
       widget (an aggregate over its picks, or nothing to pick); 'none': not a spec */
    function instanceMode(spec) {
        if (!spec) return 'none';
        if (spec.slots) return 'slots';
        if (/^(device|scenes|camera|plans)$/.test(spec.needs) && spec.max === 1) return 'each';
        return 'one';
    }
    function needsPicks(spec) {
        var m = instanceMode(spec);
        return m === 'each' || m === 'slots' || (m === 'one' && /^(devices|actions)$/.test(spec.needs));
    }
    function pickMaxOf(spec) { return instanceMode(spec) === 'each' ? CUSTOM_MAX_PICKS : spec.max; }
    /* the key a pick is known by: the idx, or kind:idx for an action (a scene and a switch can share an idx) */
    function pickKey(p) { return p && typeof p === 'object' ? String(p.kind || p.type || '') + ':' + String(p.idx) : String(p); }
    function digitsOf(v) {
        var s = v && typeof v === 'object' ? v.idx : v;
        if (typeof s === 'number') s = String(s);
        return typeof s === 'string' && /^\d{1,12}$/.test(s) ? s : '';
    }
    /* The config keys a widget type keeps from a selection, explicitly per type (the pick keys, PICK_KEY_RE, are never kept: the picks
       carry them). A url or content widget is placed empty, so it has none. A type not listed here has no settings to keep. */
    var CHART_KEYS = ['chartType', 'title'];
    var CONFIG_KEYS = {
        'dz-device': ['compact'], 'dz-room': ['showTabs'], 'dz-favorites': ['filter', 'showTabs', 'title'],
        'gauge': ['min', 'max', 'unit', 'title', 'ranges'], 'stat-counter': ['label', 'showGraph'], 'text-sensor': ['showTitle'],
        'p1-electricity': ['showPrice'], 'kwh-summary': ['colorToken'], 'kwh-top-consumers': ['maxDevices'],
        'energy-dashboard': ['refreshInterval', 'showBalance', 'showBattery', 'showGas', 'showHouse', 'showSolar', 'showWater', 'showWeather'],
        'self-sufficiency': ['showGauge'], 'battery-status': ['useEnergyDashboard'], 'energy-weather': ['mode'], 'energy-chart': CHART_KEYS,
        'baro': ['showGraph'], 'temperature-graph': CHART_KEYS, 'rain-chart': CHART_KEYS, 'wind-chart': CHART_KEYS,
        'custom-chart': ['range', 'showLegend', 'title'], 'weather': ['displayStyle'], 'weather-forecast': ['days'],
        'camera-feed': ['refreshInterval', 'showName'], 'activity-log': ['maxItems'], 'domoticz-log': ['maxEntries'],
        'battery-monitor': ['sortBy', 'threshold'], 'timeout-monitor': ['sortBy']
    };
    /* the keys that hold a list: kept as a deep copy of plain objects (numbers and strict #rrggbb colours only), at most 12 entries */
    var ARRAY_KEYS = { ranges: 12 };
    var DEFAULT_ON = { 'p1-electricity': ['showPrice'], 'baro': ['showGraph'] };   /* switches the spec's build writes as true */
    function cleanArray(list, max) {
        var out = [];
        list.slice(0, max).forEach(function (r) {
            if (!r || typeof r !== 'object' || Array.isArray(r)) return;
            var c = {};
            Object.keys(r).forEach(function (k) {
                var v = r[k];
                if (!/^[A-Za-z][A-Za-z0-9_]{0,19}$/.test(k)) return;
                if (typeof v === 'number' && isFinite(v)) c[k] = v;
                else if (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) c[k] = v;
                else if (typeof v === 'string' && /^(label|name|text|title)$/.test(k)) {   /* a short label (a gauge range's name): plain text, markup characters removed, escaped where it is rendered */
                    var t = v.replace(/[<>\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
                    if (t) c[k] = t;
                }
            });
            if (Object.keys(c).length) out.push(c);
        });
        return out;
    }
    function cleanConfig(cfg, type) {
        var out = {}, known = type && !/^(url|content)$/.test((SPEC_BY_TYPE[type] || {}).needs) ? (CONFIG_KEYS[type] || []) : [];
        if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) return out;
        Object.keys(cfg).forEach(function (k) {
            if (known.indexOf(k) < 0 || PICK_KEY_RE.test(k)) return;   /* an unknown key (also constructor, prototype) is dropped */
            var v = cfg[k];
            if (typeof v === 'string') out[k] = v.slice(0, 200);
            else if ((typeof v === 'number' && isFinite(v)) || typeof v === 'boolean') out[k] = v;
            else if (Array.isArray(v) && ARRAY_KEYS[k]) out[k] = cleanArray(v, ARRAY_KEYS[k]);
        });
        return out;
    }
    function cleanPicks(spec, picks) {
        var list = Array.isArray(picks) ? picks : [], out = [], seen = {}, i, a, k, p;
        if (!needsPicks(spec)) return out;
        if (spec.slots) {
            for (i = 0; i < spec.slots.length; i++) out.push(digitsOf(list[i]));
            while (out.length && out[out.length - 1] === '') out.pop();
            return out;
        }
        for (i = 0; i < list.length && out.length < CUSTOM_MAX_PICKS; i++) {
            if (spec.needs === 'actions') {
                a = actionItem(list[i]);
                if (!a || !digitsOf(a.idx)) continue;
                k = a.type + ':' + a.idx;
                if (seen[k]) continue;
                seen[k] = 1;
                p = { kind: a.type, idx: a.idx, label: a.label.slice(0, 200) };
                if (a.type === 'blind') { p.hasStop = !!a.hasStop; p.hasLevel = !!a.hasLevel; }
                if (a.switchcmd) p.switchcmd = a.switchcmd.slice(0, 40);
                out.push(p);
            } else {
                k = digitsOf(list[i]);
                if (!k || seen[k]) continue;
                seen[k] = 1;
                out.push(k);
            }
        }
        return out;
    }
    /* Every entry has a stable uid (in memory only: not enumerable, so it is never serialised, compared or cloned by JSON). The
       pick lists key their search text and paging by it, so they survive a middle widget being unticked. */
    var uidSeq = 0;
    function setUid(o, want, taken) {
        var u = typeof want === 'string' && /^u\d{1,9}$/.test(want) && !taken[want] ? want : 'u' + (++uidSeq);
        taken[u] = 1;
        Object.defineProperty(o, 'uid', { value: u, enumerable: false, writable: true, configurable: true });
        return o;
    }
    /* the key an entry's list state (search, paging, order) is kept under */
    function entryKey(e, i) { return e && e.uid ? e.uid : 'i' + i; }
    /* The selection model: { template, specs: [{ type, picks, config }] }. Everything that comes in goes through here. */
    function normaliseSelection(sel) {
        var out = { template: '', specs: [] }, taken = {};
        if (!sel || typeof sel !== 'object') return out;
        if (typeof sel.template === 'string' && sel.template !== 'custom' && TEMPLATES.indexOf(sel.template) >= 0) out.template = sel.template;
        (Array.isArray(sel.specs) ? sel.specs : []).forEach(function (e) {
            if (out.specs.length >= CUSTOM_MAX_SPECS || !e || typeof e !== 'object') return;
            var type = typeof e.type === 'string' ? e.type : '', spec = Object.prototype.hasOwnProperty.call(SPEC_BY_TYPE, type) ? SPEC_BY_TYPE[type] : null;
            if (!spec || type === 'text-note') return;
            out.specs.push(setUid({ type: type, picks: cleanPicks(spec, e.picks), config: cleanConfig(e.config, type) }, e.uid, taken));
        });
        return out;
    }
    function cloneSel(sel) {
        var c = JSON.parse(JSON.stringify(sel)), taken = {};
        c.specs.forEach(function (e, i) { setUid(e, sel.specs[i] && sel.specs[i].uid, taken); });
        return c;
    }
    /* stash (optional, kept by the caller for the session): the entries of an unticked type wait in stash[type] and come back, with
       their picks, settings and uids, when the type is ticked again */
    function selectionToggleType(sel, type, on, stash) {
        var has = sel.specs.some(function (e) { return e.type === type; });
        if (!!on === has) return sel;
        var back = on && stash && Array.isArray(stash[type]) && stash[type].length ? stash[type] : [{ type: type, picks: [], config: {} }];
        if (!on && stash) stash[type] = sel.specs.filter(function (e) { return e.type === type; });
        return normaliseSelection({ template: sel.template, specs: on ? sel.specs.concat(back) : sel.specs.filter(function (e) { return e.type !== type; }) });
    }
    /* pick: an idx string, or an action object; a pick over the limit of its widget is refused (the selection is returned as it was) */
    function selectionTogglePick(sel, i, pick, on) {
        var e = sel.specs[i], spec = e && SPEC_BY_TYPE[e.type];
        if (!spec) return sel;
        var key = pickKey(pick), rest = e.picks.filter(function (p) { return pickKey(p) !== key; });
        if (on && rest.length >= pickMaxOf(spec)) return sel;
        var specs = cloneSel(sel).specs;
        specs[i].picks = on ? rest.concat([pick]) : rest;
        return normaliseSelection({ template: sel.template, specs: specs });
    }
    function selectionSetSlot(sel, i, j, idx) {
        var e = sel.specs[i], spec = e && SPEC_BY_TYPE[e.type];
        if (!spec || !spec.slots || j < 0 || j >= spec.slots.length) return sel;
        var specs = cloneSel(sel).specs, picks = [];
        for (var k = 0; k < spec.slots.length; k++) picks.push(k === j ? String(idx == null ? '' : idx) : (e.picks[k] || ''));
        specs[i].picks = picks;
        return normaliseSelection({ template: sel.template, specs: specs });
    }
    function customWidgetCount(sel) {
        var n = 0;
        ((sel && sel.specs) || []).forEach(function (e) {
            var spec = SPEC_BY_TYPE[e.type];
            if (!spec) return;
            n += instanceMode(spec) === 'each' ? Math.max(1, (e.picks || []).length) : 1;
        });
        return n;
    }
    /* why a type cannot be placed with this data, or null: not in the registry, no location (forecast, sun, moon), not an
       admin (the Domoticz log), no usable camera */
    function contextReason(type, location, admin) {
        if (/^(weather-forecast|sun-info|moon-phase)$/.test(type) && location !== true) return 'Needs a location set in Domoticz';
        if (type === 'domoticz-log' && admin !== true) return 'Needs an admin account';
        return null;
    }
    function customAvailable(type, data) {
        data = data || {};
        if (!Object.prototype.hasOwnProperty.call(SPEC_BY_TYPE, type) || !hasType(type, data.registry)) return 'Not available in this Domoticz';
        var r = contextReason(type, data.forecastLocation, data.isAdmin === true);
        if (r) return r;
        if (type === 'camera-feed' && !camerasUsable(data.cameras).length) return 'No cameras found';
        return null;
    }
    var CAND_KEYS = ['devices', 'scenes', 'plans', 'cameras'], candMemo = null;
    /* The things a widget type can be given: [{ idx, name, room, kind, key }] in name order (key: the idx, or kind:idx for an
       action). slot: the position of a slot of a widget with slots. Memoised on the identity of the data arrays (the prepared pool) and the type. */
    function customCandidates(data, type, slot) {
        data = data || {};
        var spec = Object.prototype.hasOwnProperty.call(SPEC_BY_TYPE, type) ? SPEC_BY_TYPE[type] : null;
        if (!spec) return [];
        if (!candMemo || !CAND_KEYS.every(function (k) { return candMemo.key[k] === data[k]; })) {
            candMemo = { key: {}, by: {}, prep: null };
            CAND_KEYS.forEach(function (k) { candMemo.key[k] = data[k]; });
        }
        var mk = type + (slot != null ? ':' + slot : '');
        if (candMemo.by[mk]) return candMemo.by[mk];
        var out = [];
        if (spec.needs === 'plans') {
            summarize(data, {}).plans.forEach(function (p) { out.push({ idx: p.idx, name: p.name, room: '', kind: 'plan', key: p.idx, count: p.count }); });
        } else if (spec.needs === 'camera') {
            camerasUsable(data.cameras).forEach(function (c) {
                out.push({ idx: String(c.idx), name: headerText(c.Name, 'Camera ' + c.idx), room: '', kind: 'camera', key: String(c.idx) });
            });
        } else {
            var prep = candMemo.prep || (candMemo.prep = prepare(data, { compact: true }));   /* once per data, not per type */
            var filt = spec.slots && slot != null && spec.slots[slot] ? DD_FILTER[spec.slots[slot].filter] : (spec.filter ? DD_FILTER[spec.filter] : null);
            function room(it) { return it.plans.length ? prep.planById[it.plans[0]].name : ''; }
            prep.items.forEach(function (it) {
                if (spec.needs === 'scenes') {
                    if (it.kind === 'scene') out.push({ idx: it.idx, name: it.name, room: room(it), kind: 'scene', key: it.idx });
                } else if (spec.needs === 'actions') {
                    if (it.kind === 'scene') { var sa = sceneAction(it); out.push({ idx: it.idx, name: it.name, room: room(it), kind: sa.kind, key: sa.kind + ':' + it.idx }); }
                    else if (DD_FILTER['switch'](it.dev)) {
                        out.push({ idx: it.idx, name: it.name, room: room(it), kind: 'switch', key: 'switch:' + it.idx });   /* the widget finds out blinds, dimmers and selectors itself */
                    }
                } else if (it.kind === 'device' && (!filt || filt(it.dev))) {
                    out.push({ idx: it.idx, name: it.name, room: room(it), kind: 'device', key: it.idx });
                }
            });
        }
        out.sort(function (a, b) { return String(a.name).localeCompare(String(b.name)) || cmpIdx(a.idx, b.idx) || (a.kind < b.kind ? -1 : (a.kind > b.kind ? 1 : 0)); });
        candMemo.by[mk] = out;
        return out;
    }
    /* the candidates whose name or room contains q (any case), the picked ones first; limit: how many are returned (total: how many match) */
    function filterCandidates(list, q, picked, limit) {
        var needle = String(q == null ? '' : q).trim().toLowerCase(), pk = {};
        (Array.isArray(picked) ? picked : []).forEach(function (p) { pk[pickKey(p)] = 1; });
        var m = (Array.isArray(list) ? list : []).filter(function (c) {
            return !needle || String(c.name).toLowerCase().indexOf(needle) >= 0 || String(c.room).toLowerCase().indexOf(needle) >= 0;
        });
        var all = m.filter(function (c) { return pk[c.key]; }).concat(m.filter(function (c) { return !pk[c.key]; }));
        return { items: limit > 0 ? all.slice(0, limit) : all, total: all.length };
    }
    /* the period the user picked, as the chart widgets name it (PERIOD_MAP) */
    function periodCfg(type, period) {
        var p = PERIODS.indexOf(period) >= 0 ? period : DEFAULT_PERIOD;
        if (type === 'energy-chart') return { chartType: PERIOD_MAP.energy[p][0] };
        if (type === 'custom-chart') return { range: PERIOD_MAP.custom[p] };
        if (type === 'temperature-graph') return { chartType: PERIOD_MAP.temp[p] };
        if (type === 'rain-chart') return { chartType: PERIOD_MAP.rain[p] };
        if (type === 'wind-chart') return { chartType: PERIOD_MAP.wind[p] };
        return {};
    }
    function pickKeyOf(spec) { return spec.needs === 'plans' ? 'planIdx' : (spec.needs === 'scenes' ? 'sceneIdx' : (spec.needs === 'camera' ? 'cameraIdx' : 'deviceIdx')); }
    /* the picks a widget config stands for (the reverse of spec.build) */
    function configPicks(spec, cfg) {
        var out = [], i;
        if (spec.slots) return spec.slots.map(function (s) { return cfg[s.key] != null ? String(cfg[s.key]) : ''; });
        if (spec.needs === 'actions') {
            (Array.isArray(cfg.actions) ? cfg.actions : []).forEach(function (a) {
                if (a && typeof a === 'object') out.push({ kind: a.type, idx: a.idx, label: a.label, hasStop: a.hasStop, hasLevel: a.hasLevel, switchcmd: a.switchcmd });
            });
        } else if (spec.type === 'quick-stat') {
            (Array.isArray(cfg.devices) ? cfg.devices : []).forEach(function (d) { if (d && typeof d === 'object') out.push(d.idx); });
        } else if (spec.type === 'custom-chart') {
            for (i = 1; i <= INSIGHTS_OVERLAY; i++) if (cfg['device' + i] != null) out.push(cfg['device' + i]);
        }
        return out;
    }
    /* A generate result as a selection ("Start from"): the 'each' types merge into one entry per type, every other widget
       is an entry of its own with the picks read back from its config and the rest of the config kept. Headers are dropped. */
    function selectionFromResult(res, template) {
        var specs = [], byType = {};
        var ws = res && res.layout && Array.isArray(res.layout.widgets) ? res.layout.widgets : [];
        ws.forEach(function (w) {
            var spec = w && Object.prototype.hasOwnProperty.call(SPEC_BY_TYPE, w.type) ? SPEC_BY_TYPE[w.type] : null;
            if (!spec || w.type === 'text-note') return;
            var cfg = w.config && typeof w.config === 'object' ? w.config : {};
            if (instanceMode(spec) === 'each') {
                var v = cfg[pickKeyOf(spec)], e;
                if (v == null || v === '') return;
                v = String(v);
                /* one entry per type; a device that is placed again (the same chart over another period) is an entry of its own, with its settings */
                /* widgets with the same settings share an entry; a tile and a compact pill are entries of their own (compact is kept
                   explicitly, true or false). A label or title is made from the device name, so it is not a setting to keep. */
                var kept = stripPeriodKeys(stripPickKeys(cfg), w.type), ck;
                /* the types whose title is the user's own (a gauge, a favourites list) keep it; any other label or title is the device's or room's name */
                delete kept.label;
                if (!/^(gauge|custom-chart|dz-favorites)$/.test(w.type)) delete kept.title;
                (DEFAULT_ON[w.type] || []).forEach(function (k) { if (kept[k] === undefined) kept[k] = false; });
                if (w.type === 'dz-device') kept.compact = !!cfg.compact;
                ck = JSON.stringify(Object.keys(kept).sort().map(function (k) { return [k, kept[k]]; }));
                e = (byType[w.type] = byType[w.type] || []).filter(function (x) { return x.picks.indexOf(v) < 0 && x.key === ck; })[0];
                if (!e) {
                    e = { type: w.type, picks: [], config: kept };
                    Object.defineProperty(e, 'key', { value: ck, enumerable: false });
                    byType[w.type].push(e); specs.push(e);
                }
                e.picks.push(v);
            } else {
                var one = stripPeriodKeys(stripPickKeys(cfg), w.type);
                /* a switch a spec's build turns on that the template left off stays off */
                (DEFAULT_ON[w.type] || []).forEach(function (k) { if (one[k] === undefined) one[k] = false; });
                specs.push({ type: w.type, picks: configPicks(spec, cfg), config: one });
            }
        });
        return normaliseSelection({ template: template, specs: specs });
    }

    /* The sections of a custom dashboard. selection: the user's choices; each entry becomes widgets in a section per
       category (headers) or one section (no headers). Every pick that cannot be placed is reported in `skipped` (a pick that
       is a part of a widget that is placed has part: true). ctx: { location, isAdmin, cameras, plans }. */
    function customSections(pool, o, registry, selection, skipped, ctx) {
        var K = baseKit(pool, o, registry), sel = normaliseSelection(selection), byCat = {}, all = [], rooms = [], act = null;
        var devBy = {}, sceneBy = {}, planBy = {}, camBy = {}, roomCount = {};
        pool.forEach(function (it) {
            (it.kind === 'scene' ? sceneBy : devBy)[it.idx] = it;
            it.plans.forEach(function (p) { roomCount[p] = (roomCount[p] || 0) + 1; });
        });
        (ctx.plans || []).forEach(function (p) { if (p.name !== HIDDEN_PLAN) planBy[p.idx] = p; });
        (ctx.cameras || []).forEach(function (c) { camBy[String(c.idx)] = c; });
        function skip(idx, name, reason, part) {
            var s = { idx: String(idx), name: name, reason: reason };
            if (part) s.part = true;
            skipped.push(s);
        }
        function add(spec, it) { (byCat[spec.ddCategory] = byCat[spec.ddCategory] || []).push(it); all.push(it); }
        function cfgOf(spec, picks, e, name) {
            var c = spec.build(picks, Object.assign({ name: name }, periodCfg(spec.type, o.period)));
            if (!/^(url|content)$/.test(spec.needs)) Object.assign(c, e.config);   /* a url or content widget is always placed empty */
            return c;
        }
        sel.specs.forEach(function (e) {
            var spec = SPEC_BY_TYPE[e.type], mode = instanceMode(spec), label = spec.label, why = contextReason(e.type, ctx.location, ctx.isAdmin), picks = e.picks, it;
            if (why) { skip('', label, why); return; }
            if (mode === 'each') {
                if (!picks.length) { skip('', label, 'No ' + PICK_NOUN[spec.needs] + ' picked'); return; }
                picks.forEach(function (idx) {
                    var base, cfg;
                    if (spec.needs === 'plans') {
                        var pl = planBy[idx];
                        if (!pl) { skip(idx, '#' + idx, 'Room not available'); return; }
                        cfg = cfgOf(spec, [idx], e, pl.name);
                        if (isDense(o)) cfg.layout = true;
                        it = { kind: 'synthetic', idx: pl.idx, name: pl.name, dev: null, plans: [], fav: false, widget: 'dz-room', role: 'room', compact: false, wide: false,
                               config: cfg, rank: RANK.room, section: pl.idx, count: roomCount[pl.idx] || 0, custom: true };
                        rooms.push(it);
                    } else if (spec.needs === 'camera') {
                        var cam = camBy[idx];
                        if (!cam) { skip(idx, '#' + idx, 'Camera not available'); return; }
                        var cn = headerText(cam.Name, 'Camera ' + idx);
                        add(spec, K.mk(spec.type, 'camera', null, cfgOf(spec, [idx], e, cn), { name: cn }));
                    } else if (spec.needs === 'scenes') {
                        base = sceneBy[idx];
                        if (!base) { skip(idx, '#' + idx, 'Device not available (hidden, unused or removed)'); return; }
                        it = K.mk(spec.type, 'scene', null, cfgOf(spec, [idx], e, base.name), { name: base.name });
                        it.kind = 'scene'; it.idx = idx; it.dev = base.dev;
                        add(spec, it);
                    } else {
                        base = devBy[idx];
                        if (!base) { skip(idx, '#' + idx, 'Device not available (hidden, unused or removed)'); return; }
                        if (spec.filter && !DD_FILTER[spec.filter](base.dev)) { skip(idx, base.name, 'Not a ' + label + ' device'); return; }
                        it = K.mk(spec.type, base.role, { idx: idx }, cfgOf(spec, [idx], e, base.name), { name: base.name });
                        if (spec.type === 'dz-device') {
                            it.compact = typeof e.config.compact === 'boolean' ? e.config.compact : !!base.compact; it.wide = !!base.wide;
                            if (!it.compact) delete it.config.compact;   /* the emitted config carries compact only when true */
                        }
                        add(spec, it);
                    }
                });
                return;
            }
            if (mode === 'slots') {
                if (!picks.some(function (p) { return p; })) { skip('', label, 'No device picked'); return; }
                var vals = [], bad = false, parts = [];
                spec.slots.forEach(function (sl, j) {
                    var idx = picks[j] || '', b = idx ? devBy[idx] : null, why2 = '';
                    if (bad) return;
                    if (idx && !b) why2 = 'Device not available (hidden, unused or removed)';
                    else if (idx && !DD_FILTER[sl.filter](b.dev)) why2 = 'Not a ' + sl.label.toLowerCase() + ' device';
                    else if (!idx && !sl.optional) { skip('', label, 'No ' + sl.label.toLowerCase() + ' picked'); bad = true; return; }
                    if (why2) {
                        if (sl.optional) { parts.push([idx, b ? b.name : '#' + idx, why2]); idx = ''; }
                        else { skip(idx, b ? b.name : '#' + idx, why2); bad = true; return; }
                    }
                    vals.push(idx);
                });
                if (bad) return;
                parts.forEach(function (q) { skip(q[0], q[1], q[2], true); });
                var lead = devBy[vals[0]];
                it = K.mk(spec.type, spec.family, { idx: vals[0] }, Object.assign(spec.build(vals, periodCfg(spec.type, o.period)), e.config), { name: lead ? lead.name : label });
                add(spec, it);
                return;
            }
            /* 'one': an aggregate over its picks, or a widget with nothing to pick */
            var cfg1, okPicks = [];
            if (needsPicks(spec)) {
                if (!picks.length) { skip('', label, 'No device picked'); return; }
                var drops = [];
                picks.forEach(function (p) {
                    var idx = pickIdx(p), isScene = spec.needs === 'actions' && (p.kind === 'scene' || p.kind === 'group'), b = (isScene ? sceneBy : devBy)[idx], nm = b ? b.name : (p && p.label ? String(p.label) : '#' + idx);
                    if (!b) drops.push([idx, nm, 'Device not available (hidden, unused or removed)']);
                    else if (spec.needs === 'devices' && spec.filter && !DD_FILTER[spec.filter](b.dev)) drops.push([idx, nm, 'Not a ' + label + ' device']);
                    else if (okPicks.length >= spec.max) drops.push([idx, nm, 'Over the limit (' + spec.max + ')']);
                    else okPicks.push(p);
                });
                if (!okPicks.length) {
                    drops.forEach(function (d) { skip(d[0], d[1], d[2], true); });
                    skip('', label, 'No usable device picked');
                    return;
                }
                drops.forEach(function (d) { skip(d[0], d[1], d[2], true); });
                cfg1 = spec.build(okPicks, Object.assign({}, periodCfg(spec.type, o.period), e.config));
                if (spec.needs === 'devices') Object.assign(cfg1, e.config);
            } else cfg1 = cfgOf(spec, [], e, label);
            if (spec.needs === 'actions') {
                it = actionsItem(cfg1, 'custom-actions');
                it.name = label;
                if (it.config.layout) it.rowH = it.sideH;
                if (!act) { act = it; return; }
                skip('', label, 'Only one Actions widget is placed'); return;
            }
            it = K.mk(spec.type, spec.family, null, cfg1, { name: label });
            if (spec.type === 'quick-stat') {
                var L = limitsFor('quick-stat', false, registry);
                it.rowH = L ? clamp(Math.ceil(okPicks.length / 2), L.minH, L.maxH) : 4;
            }
            add(spec, it);
        });
        /* sections: a header each for the categories, or one section */
        function bandsOf(list) { return assignBands(list, 'custom', o, false); }
        if (o.headers) {
            CUSTOM_CAT_ORDER.forEach(function (cat) { if (byCat[cat]) K.section('custom-' + cat, CUSTOM_CAT_LABEL[cat], bandsOf(byCat[cat])); });
        } else if (all.length) K.section('custom', 'Custom', bandsOf(all));
        /* the actions block waits as the side of the first section and joins a row of it (packBands puts it in a row of its own
           when no row suits); with no section it goes in a list row of its own */
        if (act) {
            if (K.secs.length) K.secs.unshift({ key: 'custom-actions', title: 'Actions', items: [act], bands: [], side: act, headerless: true });
            else K.section('custom-actions', 'Actions', [{ band: act.rowH ? 'list' : 'kpi', items: [act] }], false);
        }
        rooms.forEach(function (r) {
            K.secs.push({ key: r.idx, title: headerText(r.name, 'Room'), items: [r], bands: [{ band: 'room', items: [r] }], headerless: false });
        });
        K.secs.forEach(function (s) { s.custom = true; });
        return K.secs;
    }
    function buildCustom(data, selection, o) {
        return generate(data, Object.assign({}, o, { template: 'custom', selection: selection }));
    }
    /* url and content widgets are placed empty: what to tell the user (plain text) */
    function customNoteText(sel) {
        var labels = [], types = [];
        ((sel && sel.specs) || []).forEach(function (e) {
            var spec = SPEC_BY_TYPE[e.type];
            if (!spec || !/^(url|content)$/.test(spec.needs) || e.type === 'text-note') return;
            if (labels.indexOf(spec.label) < 0) { labels.push(spec.label); types.push(e.type); }
        });
        if (!labels.length) return '';
        var noun = types.every(function (t) { return t === 'html-widget'; }) ? 'content' : 'address', one = labels.length === 1;
        return labels.join(', ') + (one ? ' is' : ' are') + ' placed empty. Set ' + (one ? 'its' : 'their') + ' ' + noun + ' in the dashboard editor.';
    }
    /* what generate() depends on: the same key means the same layout */
    function genKeyOf(opts, selection) { return JSON.stringify([opts || null, selection || null]); }

    /* ── Custom mode markup (pure; esc escapes text for HTML) ───────── */

    function entryCount(sel, type) {
        var n = 0;
        sel.specs.forEach(function (e) { if (e.type === type) n += e.picks.filter(function (p) { return p !== ''; }).length; });
        return n;
    }
    function widgetHint(spec, n) {
        var m = instanceMode(spec);
        if (/^(url|content)$/.test(spec.needs)) return 'Placed empty; set its address in the dashboard editor';
        if (m === 'each') return 'One per ' + PICK_NOUN[spec.needs] + ' · ' + n + ' picked';
        if (m === 'slots') return 'One widget · needs ' + spec.slots.map(function (s) { return s.label.toLowerCase(); }).join(', ');
        if (needsPicks(spec)) return 'One widget, up to ' + spec.max + ' devices · ' + n + ' picked';
        return 'One widget';
    }
    /* st: { custom: { selection, prev, ui } }; data: { devices, scenes, plans, cameras, registry, energySettings, forecastLocation, isAdmin } */
    function widgetsStepMarkup(st, data, esc) {
        var sel = st.custom.selection, prev = st.custom.prev, present = {}, h, offs = [];
        sel.specs.forEach(function (e) { present[e.type] = 1; });
        var from = GOALS.filter(function (g) { return g.id !== 'custom'; }).map(function (g) {
            var off = goalAvailable(g.id, data);
            if (off) offs.push(g.label + ': ' + off);
            return chip('data-act="wfrom" data-v="' + esc(g.id) + '" data-k="from-' + esc(g.id) + '"' + (off ? ' data-off="1" aria-describedby="dzw-from-off"' : ''), sel.template === g.id, esc(g.label), !!off);
        }).join('');
        h = '<p class="dzw-lead">Tick the widgets you want. The next step asks which devices they show. You can start empty or from a ready made selection.</p>' +
            '<div class="dzw-field"><span class="dzw-label" id="dzw-from">Start from</span><div class="dzw-chips" role="group" aria-labelledby="dzw-from">' +
            chip('data-act="wfrom" data-v="" data-k="from-empty"', sel.template === '', 'Empty') + from + '</div>' +
            (offs.length ? '<span class="dzw-hint" id="dzw-from-off">Not available here: ' + esc(offs.join('; ')) + '</span>' : '') +
            (prev ? '<div class="dzw-actions"><button type="button" class="dzw-btn dzw-btn--quiet" data-act="wundo" data-k="wundo"><i class="fa-solid fa-rotate-left" aria-hidden="true"></i> Undo load</button></div>' : '') + '</div>' +
            '<div class="dzw-wcats">';
        CUSTOM_CAT_ORDER.forEach(function (cat) {
            var specs = WIDGET_SPECS.filter(function (s) { return s.ddCategory === cat && (s.custom || present[s.type]); });
            if (!specs.length) return;
            h += '<fieldset class="dzw-wcat"><legend>' + esc(CUSTOM_CAT_LABEL[cat]) + '</legend>' + specs.map(function (s) {
                var off = customAvailable(s.type, data), on = !!present[s.type], n = entryCount(sel, s.type);
                var hint = off || widgetHint(s, n), id = 'dzw-wh-' + s.type;
                return '<label class="dzw-check"><input type="checkbox" data-act="wtype" data-v="' + esc(s.type) + '" data-k="w-' + esc(s.type) + '" aria-describedby="' + id + '"' +
                       (on ? ' checked' : '') + (off ? ' disabled data-off="1"' : '') + '> <span>' + esc(s.label) + (s.custom ? '' : ' (from template)') + '</span></label>' +
                       '<span class="dzw-hint" id="' + id + '">' + esc(hint) + '</span>';
            }).join('') + '</fieldset>';
        });
        return h + '</div>';
    }
    /* the pieces of a pick list that change while the user types or pages: the checkboxes, the count line, whether "Show more" is wanted */
    function pickParts(st, data, i, esc) {
        var c = st.custom, e = c.selection.specs[i], spec = SPEC_BY_TYPE[e.type], ui = c.ui || {};
        var uk = entryKey(e, i), q = (ui.q && ui.q[uk]) || '', pages = 1 + (((ui.more && ui.more[uk]) | 0)), max = pickMaxOf(spec), full = e.picks.length >= max;
        /* picked ones first, by the picks as they were at the last search or "Show more" (ui.base), so a tick does not move the row */
        var f = filterCandidates(customCandidates(data, e.type), q, ui.base && ui.base[uk] ? ui.base[uk] : e.picks, PICK_PAGE * pages), on = {};
        e.picks.forEach(function (p) { on[pickKey(p)] = 1; });
        var list = f.items.length ? f.items.map(function (cd) {
            var checked = !!on[cd.key], off = !checked && full;
            return '<label class="dzw-check"><input type="checkbox" data-act="pick" data-i="' + i + '" data-v="' + esc(cd.key) + '" data-k="pk-' + i + '-' + esc(cd.key) + '"' +
                   (checked ? ' checked' : '') + (off ? ' disabled data-off="1" aria-describedby="dzw-pc-' + i + '"' : '') + '> <span>' + esc(cd.name) +
                   (cd.room ? ' <span class="dzw-pick-room">' + esc(cd.room) + '</span>' : '') + '</span></label>';
        }).join('') : '<p class="dzw-hint">' + (q ? 'Nothing matches the search.' : 'Nothing to pick: no matching devices.') + '</p>';
        var count = 'Showing ' + f.items.length + ' of ' + f.total + (full && spec.max !== undefined && instanceMode(spec) !== 'each' ? '. The limit of ' + max + ' is reached.' : '');
        return { list: list, count: esc(count), more: f.total > f.items.length, full: full };
    }
    function pickHeadHint(spec, n) {
        var m = instanceMode(spec);
        return (m === 'each' ? 'One per ' + PICK_NOUN[spec.needs] : (m === 'slots' ? 'One widget' : 'One widget, up to ' + spec.max + ' devices')) + ' · ' + n + ' picked';
    }
    /* the line under the pick lists: how many widgets, and a warning when they do not all fit */
    function totalText(sel, cap) {
        var n = customWidgetCount(sel), c = clamp(+cap || MAX_CAP, MIN_CAP, MAX_CAP);
        return n + ' widget' + (n === 1 ? '' : 's') + ' to place.' + (n > c ? ' Only the first ' + c + ' fit; the rest are listed as not placed.' : '');
    }
    function devicesStepMarkup(st, data, esc) {
        var sel = st.custom.selection, h = '', any = false;
        sel.specs.forEach(function (e, i) {
            var spec = SPEC_BY_TYPE[e.type];
            if (!needsPicks(spec)) return;
            any = true;
            var mode = instanceMode(spec), n = e.picks.filter(function (p) { return p !== ''; }).length;
            h += '<section class="dzw-pick" aria-labelledby="dzw-ph-' + i + '"><div class="dzw-pick-head"><h3 class="dzw-pick-title" id="dzw-ph-' + i + '">' + esc(spec.label) + '</h3>' +
                 '<span class="dzw-hint" id="dzw-pn-' + i + '">' + esc(pickHeadHint(spec, n)) + '</span></div>';
            if (mode === 'slots') {
                h += spec.slots.map(function (sl, j) {
                    var cur = e.picks[j] || '', id = 'dzw-sl-' + i + '-' + j;
                    return '<div class="dzw-field"><label class="dzw-label" for="' + id + '">' + esc(sl.label) + (sl.optional ? ' (optional)' : '') + '</label>' +
                        '<select class="dzw-input" id="' + id + '" data-act="slot" data-i="' + i + '" data-j="' + j + '" data-k="sl-' + i + '-' + j + '"><option value="">' + (sl.optional ? 'None' : 'Choose a device') + '</option>' +
                        customCandidates(data, e.type, j).map(function (cd) {
                            return '<option value="' + esc(cd.idx) + '"' + (cd.idx === cur ? ' selected' : '') + '>' + esc(cd.name) + (cd.room ? ' (' + esc(cd.room) + ')' : '') + '</option>';
                        }).join('') + '</select></div>';
                }).join('');
            } else if (spec.needs === 'plans') {
                var on = {};
                e.picks.forEach(function (p) { on[p] = 1; });
                h += '<div class="dzw-chips" role="group" aria-labelledby="dzw-ph-' + i + '">' + customCandidates(data, e.type).map(function (cd) {
                    return chip('data-act="pplan" data-i="' + i + '" data-v="' + esc(cd.idx) + '" data-k="pl-' + i + '-' + esc(cd.idx) + '"', !!on[cd.idx], esc(cd.name) + ' <span class="dzw-chip-n">' + (+cd.count | 0) + '</span>');
                }).join('') + '</div>';
            } else {
                var parts = pickParts(st, data, i, esc), q = (st.custom.ui && st.custom.ui.q && st.custom.ui.q[entryKey(e, i)]) || '';
                h += '<input type="search" class="dzw-input" data-act="psearch" data-i="' + i + '" data-k="ps-' + i + '" aria-label="' + esc('Search devices for ' + spec.label) + '" placeholder="Search" value="' + esc(q) + '">' +
                     '<div class="dzw-pick-list" id="dzw-pl-' + i + '" role="group" aria-labelledby="dzw-ph-' + i + '">' + parts.list + '</div>' +
                     '<div class="dzw-pick-more"><span class="dzw-hint" id="dzw-pc-' + i + '" aria-live="polite">' + parts.count + '</span>' +
                     '<button type="button" class="dzw-btn dzw-btn--quiet" data-act="pmore" data-i="' + i + '" data-k="pm-' + i + '"' + (parts.more ? '' : ' hidden') + '>Show ' + PICK_PAGE + ' more</button></div>';
            }
            h += '</section>';
        });
        if (!any) h += '<p class="dzw-lead">Nothing to pick: the widgets you chose need no devices.</p>';
        var note = customNoteText(sel);
        if (note) h += '<p class="dzw-hint" role="note">' + esc(note) + '</p>';
        return '<p class="dzw-lead">Pick what each widget shows. A widget without a pick is listed as not placed.</p>' + h +
               '<p class="dzw-hint" id="dzw-ptotal">' + totalText(sel, st.cap) + '</p>';
    }

    /* ── save step markup (pure; esc escapes text for HTML) ────────── */

    /* st: { target, saveMode, baseState, baseline, baseErr, editing, count, name }. */
    function replaceAvail(st) {
        if (!st || !st.target) return { shown: false, ok: false, hint: '' };
        if (st.editing) return { shown: true, ok: false, hint: 'Unavailable: the dashboard has unsaved edits. Save or cancel them first.' };
        if (st.baseState === 'failed') return { shown: true, ok: false, hint: st.baseErr || MESSAGES.update_precheck };
        if (st.baseState !== 'ready' || !st.baseline) return { shown: true, ok: false, hint: 'Reading the current dashboard...' };
        var n = widgetCount(st.baseline.layout);
        return { shown: true, ok: true, hint: 'Now ' + (n >= 0 ? n : '?') + ' widgets; becomes ' + st.count + '. Name, link and default setting are kept; edit mode is closed; you can undo.' };
    }
    /* the choice that is really in force: Replace falls back to New while it is not available */
    function saveModeOf(st) {
        if (st && st.saveMode === 'download') return 'download';
        if (st && st.saveMode === 'replace' && replaceAvail(st).ok) return 'replace';
        return 'new';
    }
    function saveChoicesMarkup(st, esc) {
        var mode = saveModeOf(st), ra = replaceAvail(st);
        function row(v, label, hint, disabled) {
            return '<div class="dzw-choice"><label class="dzw-check"><input type="radio" class="dzw-radio" name="dzw-savemode" value="' + v + '" data-act="savemode" data-v="' + v +
                '" data-k="mode-' + v + '" aria-describedby="dzw-mode-' + v + '-hint"' + (mode === v ? ' checked' : '') + (disabled ? ' disabled data-off="1"' : '') + '> ' +
                '<span>' + label + '</span></label><span class="dzw-hint" id="dzw-mode-' + v + '-hint">' + esc(hint) + '</span></div>';
        }
        var h = '<fieldset class="dzw-field dzw-choices" role="radiogroup"><legend class="dzw-label">How to save</legend>' +
            row('new', 'Save as new dashboard', 'Creates a new dashboard. Existing dashboards are not touched, and it is not made your default.', false);
        if (ra.shown) {
            h += row('replace', 'Replace current dashboard &#39;' + esc(st.target.name) + '&#39;', ra.hint, !ra.ok);
        }
        h += row('download', 'Download JSON', 'Saves the layout as a file you can import yourself.', false) + '</fieldset>';
        if (mode === 'new') {
            h += '<div class="dzw-field"><label class="dzw-label" for="dzw-name">Dashboard name</label>' +
                '<input type="text" id="dzw-name" class="dzw-input" maxlength="80" value="' + esc(st.name) + '" data-k="name"></div>';
        }
        return h;
    }
    /* The save buttons of the "new dashboard" mode: save and show, or save and open in DD's editor (off while DD holds unsaved edits). */
    var EDIT_BLOCKED = 'Unavailable: the dashboard has unsaved edits. Save or cancel them first.';
    function saveActionsMarkup(st, esc) {
        var off = !!st.editing;
        return '<div class="dzw-actions"><button type="button" class="dzw-btn" data-act="save" data-v="show" data-k="save">' +
            '<i class="fa-solid fa-floppy-disk" aria-hidden="true"></i> Save as new dashboard</button>' +
            '<button type="button" class="dzw-btn dzw-btn--quiet" data-act="save" data-v="edit" data-k="save-edit"' + (off ? ' disabled data-off="1" aria-describedby="dzw-edit-hint"' : '') + '>' +
            '<i class="fa-solid fa-pen-to-square" aria-hidden="true"></i> Save and edit</button></div>' +
            (off ? '<p class="dzw-hint" id="dzw-edit-hint" role="note">' + esc(EDIT_BLOCKED) + '</p>' : '');
    }
    function replaceConfirmMarkup(st, esc) {
        var n = st.baseline ? widgetCount(st.baseline.layout) : -1, nm = esc(st.target.name);
        return '<div class="dzw-confirm" role="group" aria-labelledby="dzw-confirm-text"><p class="dzw-lead" id="dzw-confirm-text">Replace all ' + (n >= 0 ? n : '?') +
            ' widgets of &#39;' + nm + '&#39; with these ' + st.count + ' widgets? The current layout is kept so you can undo it or download it.</p>' +
            '<div class="dzw-actions"><button type="button" class="dzw-btn dzw-btn--quiet" data-act="replace-cancel" data-k="replace-cancel">Cancel</button>' +
            '<button type="button" class="dzw-btn dzw-btn--danger" data-act="replace-confirm" data-v="show" data-k="replace-confirm"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> Replace &#39;' + nm + '&#39;</button>' +
            '<button type="button" class="dzw-btn dzw-btn--danger" data-act="replace-confirm" data-v="edit" data-k="replace-confirm-edit"' + (st.editing ? ' disabled data-off="1" aria-describedby="dzw-edit-hint"' : '') + '><i class="fa-solid fa-pen-to-square" aria-hidden="true"></i> Replace and edit</button></div>' +
            (st.editing ? '<p class="dzw-hint" id="dzw-edit-hint" role="note">' + esc(EDIT_BLOCKED) + '</p>' : '') + '</div>';
    }
    /* Undo / download of the kept layout. o: { lead, close } (lead is plain text). */
    function undoBlockMarkup(o, esc) {
        return '<div class="dzw-confirm dzw-done" role="group" aria-label="Replaced dashboard"><p class="dzw-lead">' + esc(o.lead) + '</p><div class="dzw-actions">' +
            '<button type="button" class="dzw-btn" data-act="undo" data-k="undo"><i class="fa-solid fa-rotate-left" aria-hidden="true"></i> Undo</button>' +
            '<button type="button" class="dzw-btn dzw-btn--quiet" data-act="download-old" data-k="download-old"><i class="fa-solid fa-download" aria-hidden="true"></i> Download previous layout</button>' +
            (o.close ? '<button type="button" class="dzw-btn dzw-btn--quiet" data-act="done-close" data-k="done-close">Close</button>' : '') + '</div></div>';
    }

    /* ── editable preview (pure) ──────────────────────────────────────
       The preview grid is a plan the user can change before saving: move, resize, remove, undo. Every function here
       returns new arrays and new widget objects (config is shared by reference and never touched), so a caller can keep
       the old array as an undo step. Ops return { widgets, changed, reason?, dim?, limit? }; reason is one of
       'min' | 'max' | 'edge' | 'blocked' | 'invalid'. */
    var EDIT_CAP = 50;
    var EDIT_FALLBACK = { minW: 1, maxW: COLS, minH: 1, maxH: 99 };

    function cloneWs(ws) { return ws.map(function (w) { return Object.assign({}, w); }); }
    function cmpYX(a, b) { return (a.y - b.y) || (a.x - b.x) || (a.id < b.id ? -1 : (a.id > b.id ? 1 : 0)); }
    function hits(a, b) { return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h; }
    function findW(ws, id) { for (var i = 0; i < ws.length; i++) if (ws[i].id === id) return ws[i]; return null; }
    function collides(widgets, rect, ignoreId) {
        return widgets.filter(function (w) { return w.id !== ignoreId && hits(w, rect); });
    }

    /* The limits of one widget in 24 columns. The registry (or FALLBACK_LIMITS) decides; a widget already outside them
       (a generated layout, a hand edit) is allowed its current size so it can always be nudged. */
    function editLimits(widget, registry, compact) {
        var l = limitsFor(widget.type, !!compact, registry), r = l ? { minW: l.minW, maxW: l.maxW, minH: l.minH, maxH: l.maxH } : { minW: EDIT_FALLBACK.minW, maxW: EDIT_FALLBACK.maxW, minH: EDIT_FALLBACK.minH, maxH: EDIT_FALLBACK.maxH };
        if (widget.type === 'quick-actions' && widget.config && Array.isArray(widget.config.actions)) r.minH = Math.max(r.minH, actionsRows(widget.config.actions.length));
        r.minW = Math.min(r.minW, widget.w); r.maxW = Math.min(COLS, Math.max(r.maxW, widget.w));
        r.minH = Math.min(r.minH, widget.h); r.maxH = Math.max(r.maxH, widget.h);
        return r;
    }
    function editLimitsMap(widgets, registry, compact) {
        var m = {};
        widgets.forEach(function (w) { m[w.id] = editLimits(w, registry, compact); });
        return m;
    }
    function layoutValid(widgets, limits) {
        if (!Array.isArray(widgets)) return false;
        var seen = {};
        for (var i = 0; i < widgets.length; i++) {
            var w = widgets[i];
            if (!w || typeof w.id !== 'string' || seen[w.id]) return false;
            seen[w.id] = 1;
            if (!isInt(w.x) || !isInt(w.y) || !isInt(w.w) || !isInt(w.h)) return false;
            if (w.x < 0 || w.y < 0 || w.w < 1 || w.h < 1 || w.x + w.w > COLS) return false;
            var l = limits && limits[w.id];
            if (l && (w.w < l.minW || w.w > l.maxW || w.h < l.minH || w.h > l.maxH)) return false;
        }
        for (var a = 0; a < widgets.length; a++) for (var b = a + 1; b < widgets.length; b++) if (hits(widgets[a], widgets[b])) return false;
        return true;
    }
    function isInt(v) { return typeof v === 'number' && isFinite(v) && Math.floor(v) === v; }

    /* The fixed widget keeps its place; the others, top to bottom, drop below whatever they now overlap. */
    function pushDown(widgets, fixedId) {
        var ws = cloneWs(widgets), fixed = findW(ws, fixedId), placed = fixed ? [fixed] : [];
        ws.filter(function (w) { return w !== fixed; }).sort(cmpYX).forEach(function (w) {
            var c;
            while ((c = placed.filter(function (p) { return hits(w, p); })[0])) w.y = c.y + c.h;
            placed.push(w);
        });
        return ws;
    }
    /* Gravity: every widget rises as far as it can, in (y, x, id) order; repeated to a fixed point. DD's grid floats (float: true,
       ddGrid.directive.js), so it never does this by itself and neither do the edit ops; only the "Tidy up" action calls it. */
    function compactUp(widgets) {
        var ws = cloneWs(widgets);
        for (var pass = 0; pass < 12; pass++) {
            var moved = false, placed = [];
            ws.slice().sort(cmpYX).forEach(function (w) {
                var cand = [0].concat(placed.map(function (p) { return p.y + p.h; })).filter(function (y) { return y < w.y; }).sort(function (a, b) { return a - b; });
                for (var i = 0; i < cand.length; i++) {
                    var probe = { x: w.x, y: cand[i], w: w.w, h: w.h };
                    if (!placed.some(function (p) { return hits(probe, p); })) { w.y = cand[i]; moved = true; break; }
                }
                placed.push(w);
            });
            if (!moved) break;
        }
        return ws;
    }
    function swapWidgets(widgets, idA, idB) {
        var ws = cloneWs(widgets), a = findW(ws, idA), b = findW(ws, idB);
        if (!a || !b) return ws;
        var x = a.x, y = a.y; a.x = b.x; a.y = b.y; b.x = x; b.y = y;
        return ws;
    }
    function samePos(a, b) {
        return a.length === b.length && a.every(function (w, i) { var o = b[i]; return o && o.id === w.id && o.x === w.x && o.y === w.y && o.w === w.w && o.h === w.h; });
    }
    function editSettle(widgets, id, limits, reason) {
        var ws = pushDown(widgets, id);   /* floating grid: only what the edited widget now overlaps moves, down */
        return layoutValid(ws, limits) ? { widgets: ws, changed: true, reason: reason } : null;
    }
    function moveWidget(widgets, id, x, y, limits) {
        var w = findW(widgets, id);
        if (!w || !isInt(x) || !isInt(y)) return { widgets: widgets, changed: false, reason: 'invalid' };
        var maxBottom = widgets.reduce(function (a, o) { return o.id === id ? a : Math.max(a, o.y + o.h); }, 0);
        var nx = clamp(x, 0, COLS - w.w), ny = clamp(y, 0, maxBottom);   /* not far below the content */
        var edge = nx !== x ? 'edge' : undefined;
        if (nx === w.x && ny === w.y) return { widgets: widgets, changed: false, reason: edge || undefined };
        var rect = { x: nx, y: ny, w: w.w, h: w.h }, hit = collides(widgets, rect, id), res;
        if (hit.length === 1 && hit[0].w === w.w && hit[0].h === w.h && hit[0].x === nx && hit[0].y === ny) {
            var sw = swapWidgets(widgets, id, hit[0].id);
            res = layoutValid(sw, limits) ? { widgets: sw, changed: true } : null;
        } else {
            var ws = cloneWs(widgets); var m = findW(ws, id); m.x = nx; m.y = ny;
            res = editSettle(ws, id, limits);
        }
        if (!res) return { widgets: widgets, changed: false, reason: 'invalid' };
        if (samePos(res.widgets, widgets)) return { widgets: widgets, changed: false, reason: edge || 'blocked' };
        if (edge) res.reason = edge;
        return res;
    }
    function resizeTo(widgets, id, w, h, limits) {
        var cur = findW(widgets, id), l = limits && limits[id];
        if (!cur || !l || !isInt(w) || !isInt(h)) return { widgets: widgets, changed: false, reason: 'invalid' };
        var room = COLS - cur.x, reason, dim, limit;
        var maxW = Math.min(l.maxW, room), nw = clamp(w, l.minW, Math.max(l.minW, maxW)), nh = clamp(h, l.minH, l.maxH);
        function why(d, r, lim) { if (!reason) { reason = r; dim = d; limit = lim; } }
        if (w < l.minW) why('w', 'min', l.minW); else if (w > l.maxW) why('w', 'max', l.maxW); else if (w > room) why('w', 'edge', room);
        if (h < l.minH) why('h', 'min', l.minH); else if (h > l.maxH) why('h', 'max', l.maxH);
        if (nw === cur.w && nh === cur.h) return { widgets: widgets, changed: false, reason: reason || 'blocked', dim: dim, limit: limit };
        var ws = cloneWs(widgets), m = findW(ws, id); m.w = nw; m.h = nh;
        var res = editSettle(ws, id, limits);
        if (!res) return { widgets: widgets, changed: false, reason: 'invalid' };
        res.reason = reason; res.dim = dim; res.limit = limit;
        return res;
    }
    function resizeBy(widgets, id, dw, dh, limits) {
        var cur = findW(widgets, id);
        if (!cur) return { widgets: widgets, changed: false, reason: 'invalid' };
        var r = resizeTo(widgets, id, cur.w + dw, cur.h + dh, limits);
        if (!r.changed && !r.reason) r.reason = 'blocked';
        return r;
    }
    /* One step by key or button. Sideways: trade places with the widget next to it (same row, same height) or move a
       column. Up and down: trade places with the adjacent widget (down undoes up), else the first row offset that changes the layout. */
    function nudge(widgets, id, dx, dy, limits) {
        var w = findW(widgets, id);
        if (!w) return { widgets: widgets, changed: false, reason: 'invalid' };
        if (dx) {
            var nb = widgets.filter(function (o) {
                return o.id !== id && o.y === w.y && o.h === w.h && (dx > 0 ? o.x === w.x + w.w : o.x + o.w === w.x);
            })[0];
            if (nb) {
                var ws = cloneWs(widgets), a = findW(ws, id), b = findW(ws, nb.id);
                if (dx > 0) { b.x = w.x; a.x = w.x + nb.w; } else { a.x = nb.x; b.x = nb.x + w.w; }
                if (layoutValid(ws, limits)) return { widgets: ws, changed: true };
            }
            return moveWidget(widgets, id, w.x + dx, w.y, limits);
        }
        if (!dy) return { widgets: widgets, changed: false, reason: 'invalid' };
        /* Up and down are a swap with the ADJACENT widget: the one and only widget that touches this edge and shares columns with
           it. The swap is only taken when it overlaps nothing and the opposite nudge would find the same partner, so down is the
           exact inverse of up and no third widget moves. Otherwise the widget moves by whole rows to the first offset that
           changes the layout (anything in the way is pushed down). */
        function touching(list, me, dir) {
            return list.filter(function (o) {
                return o.id !== me.id && o.x < me.x + me.w && me.x < o.x + o.w && (dir < 0 ? o.y + o.h === me.y : o.y === me.y + me.h);
            });
        }
        var adjs = touching(widgets, w, dy);
        if (adjs.length === 1) {
            var sws = cloneWs(widgets), sa = findW(sws, id), sb = findW(sws, adjs[0].id);
            var top = dy < 0 ? sb : sa, low = dy < 0 ? sa : sb, y0 = top.y;
            low.y = y0; top.y = y0 + low.h;
            var clash = sws.some(function (p, i) { return sws.some(function (q, j) { return j > i && hits(p, q); }); });
            var back = touching(sws, sa, -dy);
            if (!clash && back.length === 1 && back[0].id === sb.id && layoutValid(sws, limits)) return { widgets: sws, changed: true };
        }
        for (var k = 1; k <= 60; k++) {
            var ny = w.y + dy * k;
            if (ny < 0) break;
            var r = moveWidget(widgets, id, w.x, ny, limits);
            if (r.changed) return r;
        }
        return { widgets: widgets, changed: false, reason: dy < 0 && w.y === 0 ? 'edge' : 'blocked' };
    }
    function removeWidget(widgets, id) {
        if (!findW(widgets, id)) return { widgets: widgets, changed: false, reason: 'invalid' };
        return { widgets: widgets.filter(function (w) { return w.id !== id; }).map(function (w) { return Object.assign({}, w); }), changed: true };   /* the hole stays (floating grid) */
    }
    /* "Tidy up": every widget rises into the gaps above it. On demand only; undoable like any edit. */
    function tidyUp(widgets, limits) {
        var ws = compactUp(widgets);
        if (samePos(ws, widgets) || !layoutValid(ws, limits)) return { widgets: widgets, changed: false };
        return { widgets: ws, changed: true };
    }
    /* back to the generated layout */
    function editReset(base, widgets) {
        var ws = cloneWs(base);
        return { widgets: ws, changed: !samePos(ws, widgets) || ws.length !== widgets.length };
    }
    function historyPush(past, widgets, cap) {
        var out = (past || []).concat([widgets]);
        return out.slice(-(cap || EDIT_CAP));
    }
    function historyUndo(past) {
        if (!past || !past.length) return null;
        return { widgets: past[past.length - 1], past: past.slice(0, -1) };
    }
    /* Redo takes the same shape from the future stack: { widgets, future }. */
    function historyRedo(future) {
        if (!future || !future.length) return null;
        return { widgets: future[future.length - 1], future: future.slice(0, -1) };
    }
    /* Which card is next to this one in a direction (arrow keys with nothing selected). Null when there is none. */
    function neighbourOf(widgets, id, dx, dy) {
        var c = findW(widgets, id), best = null, bs = Infinity;
        if (!c) return null;
        var cx = c.x + c.w / 2, cy = c.y + c.h / 2;
        widgets.forEach(function (o) {
            if (o.id === id) return;
            var ox = o.x + o.w / 2 - cx, oy = o.y + o.h / 2 - cy;
            var along = dx ? ox * dx : oy * dy, across = Math.abs(dx ? oy : ox);
            if (along <= 0) return;
            var s = along + across * 2;
            if (s < bs || (s === bs && best && cmpYX(o, best) < 0)) { bs = s; best = o; }
        });
        return best ? best.id : null;
    }
    /* Pointer position to a grid cell. g: { left, top, width (of the scaled box), padL, padR, padT, gap, rowH, cols, scale } */
    function gridCell(px, py, g) {
        var sc = g.scale || 1, cols = g.cols || COLS;
        var pitchX = (g.width / sc - g.padL - g.padR + g.gap) / cols;
        var col = clamp(Math.floor(((px - g.left) / sc - g.padL + g.gap / 2) / pitchX), 0, cols - 1);
        var row = Math.max(0, Math.floor(((py - g.top) / sc - g.padT + g.gap / 2) / (g.rowH + g.gap)));
        return { col: col, row: row };
    }
    /* A key press in the editable preview. ev: { key, shiftKey, ctrlKey, metaKey }; st: { sel, dragging, inCard, focusId, inText }.
       Returns an action object, or null when the key is not ours (Escape then closes the wizard as before). */
    function editKeyAction(ev, st) {
        var k = ev.key, mod = !!(ev.ctrlKey || ev.metaKey);
        if (k === 'Escape') return st.dragging ? { act: 'cancel-drag' } : (st.sel ? { act: 'deselect' } : null);
        if ((k === 'z' || k === 'Z') && mod && !ev.shiftKey) return st.inText ? null : { act: 'undo' };
        if (mod && ((k === 'y' || k === 'Y') || ((k === 'z' || k === 'Z') && ev.shiftKey))) return st.inText ? null : { act: 'redo' };
        if (mod || ev.altKey || st.inText || !st.inCard) return null;
        /* arrows and Delete act on the card that has the focus (and select it); the selection only counts when the focus is not on a card */
        var d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k], at = st.focusId || st.sel;
        if (d) {
            if (!st.sel) return { act: 'focus-move', dx: d[0], dy: d[1] };
            return ev.shiftKey ? { act: 'resize', dw: d[0], dh: d[1], id: at } : { act: 'move', dx: d[0], dy: d[1], id: at };
        }
        if ((k === 'Delete' || k === 'Backspace') && st.sel) return { act: 'remove', id: at };
        if ((k === 'Enter' || k === ' ' || k === 'Spacebar') && st.focusId) return st.sel === st.focusId ? { act: 'deselect' } : { act: 'select', id: st.focusId };
        return null;
    }
    /* The words for a screen reader (aria-live). widget is the widget after the op (or as it is when nothing changed). */
    function editAnnounce(op, widget, res, label) {
        var nm = label || 'Widget', r = res || {};
        if (r.changed === false) {
            var lim = r.limit;
            if (r.reason === 'min') return r.dim === 'h' ? 'Cannot be shorter than ' + lim + ' row' + (lim === 1 ? '' : 's') : 'Cannot be narrower than ' + lim + ' column' + (lim === 1 ? '' : 's');
            if (r.reason === 'max') return r.dim === 'h' ? 'Cannot be taller than ' + lim + ' row' + (lim === 1 ? '' : 's') : 'Cannot be wider than ' + lim + ' column' + (lim === 1 ? '' : 's');
            if (r.reason === 'edge') return r.dim === 'w' ? 'No room to the right for a wider widget' : 'Already at the edge';
            if (r.reason === 'blocked') return 'Cannot go further that way';
            if (r.reason === 'invalid') return 'That change is not possible';
            if (op === 'undo') return 'Nothing to undo';
            if (op === 'redo') return 'Nothing to redo';
            if (op === 'tidy') return 'Nothing to tidy up';
            if (op === 'reset') return 'Already the generated layout';
        }
        var pos = widget ? 'column ' + (widget.x + 1) + ', row ' + (widget.y + 1) : '';
        switch (op) {
        case 'move': return nm + ' moved to ' + pos;
        case 'resize': return nm + ' is now ' + widget.w + ' columns by ' + widget.h + ' rows';
        case 'remove': return 'Removed ' + nm + '. Ctrl+Z undoes';
        case 'undo': return 'Undid the last change';
        case 'redo': return 'Redid the change';
        case 'tidy': return 'Tidied up: widgets moved up into the gaps. Ctrl+Z undoes';
        case 'reset': return 'Layout reset to the generated one. Ctrl+Z undoes';
        case 'cancel': return 'Move cancelled';
        case 'select': return nm + ' selected, ' + pos + ', ' + widget.w + ' by ' + widget.h + '. Arrow keys move it, Shift and arrows resize it';
        case 'deselect': return 'Selection cleared';
        default: return '';
        }
    }
    /* what to do with the edits when the preview opens again: keep them, bring a stashed set back, or start fresh.
       edit/stash: { key, ... } or null; a stash holds { key, edit }. dropped: edits were set aside (tell the user). */
    function editKeyDecision(edit, stash, key) {
        var has = !!(edit && edit.past && edit.past.length);
        if (edit && edit.key === key) return { action: 'keep', stash: stash || null, edit: edit, dropped: false };
        var next = has ? { key: edit.key, edit: edit } : (stash || null);
        if (stash && stash.key === key) return { action: 'restore', stash: has ? next : null, edit: stash.edit, dropped: has };
        return { action: 'fresh', stash: next, edit: null, dropped: has };
    }
    /* a name for the screen reader and the edit bar */
    function editLabel(res, widget) {
        if (!widget) return 'Widget';
        var meta = (res.placed || []).filter(function (p) { return p.id === widget.id; })[0];
        var nm = (meta && meta.name) || (res.labels && res.labels[widget.id]) || (widget.config && (widget.config.title || widget.config.label)) || '';
        return String(nm || TYPE_LABEL[widget.type] || widget.type);
    }
    function editBarMarkup(st, esc) {
        if (st.off) return '<p class="dzw-hint" role="note">This layout cannot be edited here. You can still save it as it is.</p>';
        var sel = !!st.sel, E = esc || escAttr;
        function btn(act, icon, label, on, extra) {
            var off = !on;
            return '<button type="button" class="dzw-ed-btn' + (extra || '') + '" data-act="' + act + '" data-k="' + act + '" aria-label="' + E(label) + '" title="' + E(label) + '"' +
                   (off ? ' aria-disabled="true" data-off="1"' : '') + '><i class="fa-solid ' + icon + '" aria-hidden="true"></i></button>';
        }
        return '<div class="dzw-edbar" role="group" aria-label="Edit the layout">' +
            '<span class="dzw-ed-sel">' + (sel ? 'Selected: ' + E(st.sel.name) + ', ' + st.sel.w + '×' + st.sel.h : 'Select a widget to edit it') + '</span>' +
            '<span class="dzw-ed-grp" role="group" aria-label="Move">' +
              btn('ed-left', 'fa-arrow-left', 'Move left', sel) + btn('ed-right', 'fa-arrow-right', 'Move right', sel) +
              btn('ed-up', 'fa-arrow-up', 'Move up', sel) + btn('ed-down', 'fa-arrow-down', 'Move down', sel) + '</span>' +
            '<span class="dzw-ed-grp" role="group" aria-label="Resize">' +
              btn('ed-wider', 'fa-left-right', 'Wider', sel) + btn('ed-narrower', 'fa-minimize', 'Narrower', sel) +
              btn('ed-taller', 'fa-up-down', 'Taller', sel) + btn('ed-shorter', 'fa-compress', 'Shorter', sel) + '</span>' +
            '<span class="dzw-ed-grp">' + btn('ed-remove', 'fa-trash-can', 'Remove from the layout', sel) +
              btn('ed-undo', 'fa-rotate-left', 'Undo', !!st.canUndo) + btn('ed-redo', 'fa-rotate-right', 'Redo', !!st.canRedo) +
              btn('ed-tidy', 'fa-arrows-up-to-line', 'Tidy up: move widgets up into the gaps', !!st.canTidy) + btn('ed-reset', 'fa-arrow-rotate-right', 'Start over with the generated layout', !!st.canUndo) + '</span>' +
            '<span class="dzw-hint" id="dzw-ed-help">Drag to move, drag the corner to resize; or use arrows, Shift+arrows, Delete, Ctrl+Z to undo, Ctrl+Y to redo.</span></div>';
    }

    var P = {
        normaliseOpts: normaliseOpts, phoneRows: phoneRows, PHONE_DESIGN_W: PHONE_DESIGN_W, BAND_SPEC: BAND_SPEC, SPLITS: SPLITS, SPLIT_SIZES: SPLIT_SIZES, scaleSplit: scaleSplit, splitsFor: splitsFor, panelHeights: panelHeights, panelHintText: panelHintText, roomNaturalH: roomNaturalH, rowCounts: rowCounts, fitRow: fitRow, packBands: packBands, bandOf: bandOf, camerasFrom: camerasFrom,
        assignBands: assignBands, layoutSections: layoutSections, COLS: COLS, MIN_CAP: MIN_CAP, MAX_CAP: MAX_CAP, ROW_HEIGHT: ROW_HEIGHT, ROOM_CAP: ROOM_CAP, GOALS: GOALS, FALLBACK_LIMITS: FALLBACK_LIMITS,
        MESSAGES: MESSAGES, resolveEnergyRoles: resolveEnergyRoles, energyRoles: energyRoles, isUnsetId: isUnsetId,
        classify: classify, generate: generate, summarize: summarize, limitsFor: limitsFor, scaleW: scaleW,
        uniqueName: uniqueName, defaultName: defaultName, headerText: headerText, makeId: makeId, fnv1a: fnv1a,
        buildExport: buildExport, previewHtml: previewHtml, previewCardHtml: previewCardHtml, previewLegendHtml: previewLegendHtml, familyOf: familyOf, categoryOf: categoryOf, valueText: valueText, fractionOf: fractionOf, ariaLabel: ariaLabel, saveFlow: saveFlow, classifyError: classifyError,
        generatePerRoom: generatePerRoom, perRoomAllowed: perRoomAllowed, perRoomOpts: perRoomOpts, emptyResult: emptyResult, batchNames: batchNames, batchEntries: batchEntries, saveBatchFlow: saveBatchFlow,
        newestRef: newestRef, useTier: useTier, wizardStamp: wizardStamp, stampLayout: stampLayout, batchSaveMarkup: batchSaveMarkup, batchSummaryMarkup: batchSummaryMarkup, batchNamesMarkup: batchNamesMarkup, roomChipsMarkup: roomChipsMarkup, ROOMS_MAX: ROOMS_MAX, DEFAULT_PREFIX: DEFAULT_PREFIX,
        guessKwhToken: guessKwhToken, energyKwhToken: energyKwhToken, DD_FILTER: DD_FILTER, energyLoadState: energyLoadState, pruneExclude: pruneExclude, energyRolesMarkup: energyRolesMarkup, failureText: failureText, revisionFrom: revisionFrom, mayClose: mayClose,
        makeLeaveEdit: makeLeaveEdit, makeOpenEditor: makeOpenEditor, saveActionsMarkup: saveActionsMarkup, reasonOf: reasonOf, updateFlow: updateFlow, undoFlow: undoFlow, canon: canon, sameBase: sameBase, replaceAvail: replaceAvail, saveModeOf: saveModeOf,
        saveChoicesMarkup: saveChoicesMarkup, replaceConfirmMarkup: replaceConfirmMarkup, undoBlockMarkup: undoBlockMarkup, widgetCount: widgetCount,
        PERIOD_MAP: PERIOD_MAP, PERIODS: PERIODS, DEFAULT_PERIOD: DEFAULT_PERIOD, TEMPLATES: TEMPLATES, energyKit: energyKit, buildInsights: buildInsights,
        PERIOD_NOTE: PERIOD_NOTE, emptyText: emptyText, periodChips: periodChips, periodChipsFor: periodChipsFor, roomsRequired: roomsRequired,
        WIDGET_SPECS: WIDGET_SPECS, TYPE_LABEL: TYPE_LABEL, summaryOptionApplies: summaryOptionApplies, heroOption: heroOption, heroFieldMarkup: heroFieldMarkup, defaultRoomPanel: defaultRoomPanel,
        outdoorOf: outdoorOf, forecastLocationFrom: forecastLocationFrom, isAdmin: isAdmin, camerasUsable: camerasUsable, goalAvailable: goalAvailable, actionsRows: actionsRows, actionsFit: actionsFit, availComputes: function () { return availComputes; },
        goalCardsMarkup: goalCardsMarkup, TEMPLATE_DEF: TEMPLATE_DEF, resultEmpty: resultEmpty, defOf: defOf,
        STEP_DEF: STEP_DEF, stepsFor: stepsFor, instanceMode: instanceMode, normaliseSelection: normaliseSelection, stripPickKeys: stripPickKeys, PICK_KEY_RE: PICK_KEY_RE, CONFIG_KEYS: CONFIG_KEYS,
        customAvailable: customAvailable, customCandidates: customCandidates, filterCandidates: filterCandidates, customWidgetCount: customWidgetCount,
        selectionFromResult: selectionFromResult, customSections: customSections, periodCfg: periodCfg, buildCustom: buildCustom, customNoteText: customNoteText,
        widgetsStepMarkup: widgetsStepMarkup, pickHeadHint: pickHeadHint, devicesStepMarkup: devicesStepMarkup, pickParts: pickParts, genKeyOf: genKeyOf,
        selectionToggleType: selectionToggleType, entryKey: entryKey, totalText: totalText, selectionTogglePick: selectionTogglePick, selectionSetSlot: selectionSetSlot, PICK_PAGE: PICK_PAGE,
        editLimits: editLimits, editLimitsMap: editLimitsMap, layoutValid: layoutValid, collides: collides, pushDown: pushDown, compactUp: compactUp, swapWidgets: swapWidgets,
        moveWidget: moveWidget, resizeTo: resizeTo, resizeBy: resizeBy, nudge: nudge, removeWidget: removeWidget, editReset: editReset, historyPush: historyPush, historyUndo: historyUndo,
        neighbourOf: neighbourOf, tidyUp: tidyUp, historyRedo: historyRedo, gridCell: gridCell, editKeyAction: editKeyAction, editAnnounce: editAnnounce, editKeyDecision: editKeyDecision, editLabel: editLabel, editBarMarkup: editBarMarkup, EDIT_CAP: EDIT_CAP
    };
    window._ngDashWizardPure = P;
    /* browser-side pieces, exposed so tests can drive them with a stubbed fetch / ngApiMutate */
    P.panelOptionsHtml = panelOptionsHtml;
    P.io = { getResult: getResult, getJson: getJson, makeEnv: makeEnv, getRevision: getRevision };

    /* ══ UI (browser only) ═════════════════════════════════════════════ */

    /* the steps of the goal in use (ids; STEP_DEF has their labels): S.step indexes this list */
    function curSteps() { return stepsFor(S.goal); }
    function curId() { return curSteps()[S.step] || 'goal'; }
    function railHtml(ids) {
        return ids.map(function (id, i) {
            var s = STEP_DEF[id];
            return '<li><button type="button" class="dzw-stop" data-step="' + i + '" data-k="stop-' + id + '" aria-label="Step ' + (i + 1) + ': ' + s.label + '">' +
                   '<i class="fa-solid ' + s.icon + '" aria-hidden="true"></i><span class="dzw-stop-label">' + s.label + '</span></button></li>';
        }).join('');
    }

    var root = null, S = null, restoreFocus = null;

    function el(tag, cls, html) {
        var n = document.createElement(tag);
        if (cls) n.className = cls;
        if (html != null) n.innerHTML = html;
        return n;
    }
    function safeClass(c, fb) {
        if (window.ngSafeClass) return window.ngSafeClass(c, fb);
        return /^[A-Za-z0-9 _-]+$/.test(String(c || '')) ? c : fb;
    }
    function toast(type, icon, title, body) {
        if (typeof window.ngShowToast === 'function') {
            window.ngShowToast({ type: type, icon: icon, title: title, body: body,
                                 color: type === 'error' ? 'var(--dz-danger)' : 'var(--dz-accent)', duration: 8000 });
        }
    }

    /* ── Domoticz access ───────────────────────────────────────────── */

    /* Resolves the parsed reply; a non-JSON or non-2xx reply becomes { status: 'ERR', error, httpStatus }
       so a 403 (no identity) can be told from a network failure (the fetch itself rejects). */
    function getJson(query) {
        return ngFetch(window.ngApiUrl ? window.ngApiUrl(query) : 'json.htm?' + query,
                     { credentials: 'same-origin', cache: 'no-store', headers: { 'X-Requested-With': 'XMLHttpRequest' } })
            .then(function (r) {
                return r.text().then(function (t) {
                    var d = null;
                    try { d = JSON.parse(t); } catch (e) { d = null; }
                    if (!d || typeof d !== 'object') d = { status: 'ERR', error: (r.status === 401 || r.status === 403) ? 'no_identity' : 'http_error' };
                    if (!r.ok && d.httpStatus == null) d.httpStatus = r.status;
                    return d;
                });
            });
    }
    /* getcameras reply to a plain list sorted by Name (it has no order parameter); anything unexpected is no cameras */
    function camerasFrom(resp) {
        var l = Array.isArray(resp) ? resp : [];
        return l.filter(function (c) { return c && typeof c === 'object'; })
            .sort(function (a, b) { return String(a.Name || '').localeCompare(String(b.Name || '')); });
    }
    /* result array of an OK reply; an ERR reply is an error, never an empty list */
    function getResult(query) {
        return getJson(query).then(function (d) {
            if (d && d.status === 'OK') return d.result || [];
            var e = new Error('could not read devices');
            e.reply = d; e.httpStatus = d && d.httpStatus; e.error = d && d.error;
            throw e;
        });
    }
    function injector() {
        try { return window.angular && window.angular.element(document.body).injector(); } catch (e) { return null; }
    }
    function getService(name) {
        try { var inj = injector(); return inj && inj.has(name) ? inj.get(name) : null; } catch (e) { return null; }
    }
    function ddScope() {
        try {
            var page = document.querySelector('.dd-page');
            var sc = page && window.angular && window.angular.element(page).scope();
            return sc && Array.isArray(sc.layouts) && typeof sc.switchLayout === 'function' ? sc : null;
        } catch (e) { return null; }
    }
    function newId() {
        var svc = getService('dashboardDynamicService');
        if (svc && typeof svc.generateId === 'function') return svc.generateId();
        if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
        return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
            var r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16);
        });
    }
    function listExisting() {
        return getJson('type=command&param=getdashboardlayouts').then(function (d) {
            if (d && d.status === 'OK') return d.result || [];
            throw d || {};
        });
    }
    /* The wizard button sits in DD's edit toolbar, so the wizard is normally opened IN edit mode. Edit mode alone is
       harmless (the server copy is what the baseline reads); only unsaved edits (isDirty) would be lost or clash. */
    function isEditing() { var sc = ddScope(); return !!(sc && sc.editMode && sc.isDirty); }
    /* Before a write: if DD is in edit mode (it is clean here, isEditing() was checked), leave it WITHOUT saving.
       DD keeps a snapshot from entering edit mode; Cancel would restore it and a later save would write the old
       layout back over the replace. cancelEdit drops the snapshot and clears editMode/isDirty (it clears them in
       $evalAsync, so wait for editMode to go false). Never saveCurrentLayout. With no cancelEdit, toggleEditMode
       only when not dirty. After this, switchLayout -> confirmIfDirty sees editMode false and shows no prompt. */
    var leaveEdit = makeLeaveEdit(ddScope, function () { var inj = injector(); return inj && inj.get('$timeout'); }, digest);
    var pendingShow = null;   /* the saved dashboard being opened: showLayout adds a new one to DD's list before it switches */
    var openEditor = makeOpenEditor(ddScope, function () { var inj = injector(); return inj && inj.get('$timeout'); }, digest, leaveEdit,
        function (id) { return showLayout(pendingShow && String(pendingShow.id) === String(id) ? pendingShow : { id: id }); });
    function mutate(params) {
        if (typeof window.ngApiMutate !== 'function') {
            return Promise.reject({ error: 'no_helper', message: 'ngApiMutate is not available' });
        }
        return Promise.resolve(window.ngApiMutate(params))
            .then(function (d) { if (d && d.status === 'OK') return d; throw d || {}; });
    }
    /* The only writes: savedashboardlayout through the theme's POST helper. A create uses a new id and
       isDefault 'false'; a replace uses the existing id and passes the dashboard's own isDefault through. */
    function makeEnv() {
        return {
            isEditing: isEditing,
            leaveEdit: leaveEdit,
            readLayout: function (id) {
                return getJson('type=command&param=getdashboardlayout&id=' + encodeURIComponent(id)).then(function (d) {
                    if (!(d && d.status === 'OK' && d.result)) throw d || {};
                    var res = d.result, layout = res.layout;
                    if (layout == null) throw { error: 'no_layout' };
                    var meta = { id: id, name: res.name, isDefault: res.isDefault, updated: res.updated,
                                 layout: typeof layout === 'string' ? layout : JSON.stringify(layout) };
                    if (meta.name != null && meta.isDefault !== undefined) { meta.isDefault = isTrue(meta.isDefault); return meta; }
                    return listExisting().then(function (list) {
                        var e = (list || []).filter(function (l) { return l && String(l.id) === String(id); })[0] || {};
                        if (meta.name == null) meta.name = e.name;
                        if (meta.isDefault === undefined) meta.isDefault = e.isDefault;
                        if (meta.updated === undefined) meta.updated = e.updated;
                        if (meta.name == null || meta.isDefault === undefined) throw { error: 'no_meta' };
                        meta.isDefault = isTrue(meta.isDefault);
                        return meta;
                    });
                });
            },
            updateLayout: function (meta, layout) {
                return mutate({ type: 'command', param: 'savedashboardlayout', id: meta.id, name: meta.name,
                                isDefault: meta.isDefault ? 'true' : 'false', layout: typeof layout === 'string' ? layout : JSON.stringify(layout) });
            },
            listLayouts: listExisting,
            newId: newId,
            saveLayout: function (meta, layout) {
                return mutate({ type: 'command', param: 'savedashboardlayout', id: meta.id, name: meta.name,
                                isDefault: 'false', layout: JSON.stringify(layout) });
            },
            readBack: function (id) {
                return getJson('type=command&param=getdashboardlayout&id=' + encodeURIComponent(id)).then(function (d) {
                    if (d && d.status === 'OK' && d.result) return d.result.layout;
                    throw d || {};
                });
            }
        };
    }
    function getRevision() {
        return getJson('type=command&param=getversion').then(revisionFrom, function () { return 0; });
    }

    /* ── state ─────────────────────────────────────────────────────── */

    function freshState() {
        return { step: 0, reached: 0, genKey: '', railKey: '', custom: { selection: { template: '', specs: [] }, prev: null, ui: { q: {}, more: {}, base: {} }, removed: {} }, load: 'loading', data: null, registry: null, summary: null,
                 goal: 'overview', layoutTarget: 'desktop', plans: null, unassigned: true, favoritesOnly: false, order: 'usage',
                 period: DEFAULT_PERIOD, density: 'dense', compact: true, headers: true, heroByGoal: {}, summaryLists: true, roomPanel: 'auto', panelSide: 'right', panelW: 6, cap: 48, energySettings: null, exclude: [],
                 result: null, genRev: -1, dataRev: 0, edit: null, editStash: null, name: '', nameTouched: false, existing: [], busy: false, msg: null,
                 perRoom: false, prSel: 0, batchRes: null, batch: null, prefix: DEFAULT_PREFIX,
                 target: null, saveMode: 'new', after: 'show', baseline: null, baseState: 'loading', baseErr: '', confirm: false, done: null };
    }
    function heroOn(goal) { return S.heroByGoal[goal] !== false; }   /* the Hero box is remembered per goal, on until unchecked */
    /* Temperature with its hero on: why there may be none (read from a layout made for the current choices, kept until they change) */
    function heroNote() {
        if (S.goal !== 'temperature' || !heroOn('temperature') || !S.data) return '';
        var gk = P.genKeyOf(genOpts(), S.custom.selection);
        if (!S.optGen || S.optGen.key !== gk || S.optGen.rev !== S.dataRev) S.optGen = { key: gk, rev: S.dataRev, res: P.generate(genData(), genOpts()) };
        return S.optGen.res.heroNote || '';
    }
    function prMode() { return !!(S && S.perRoom && P.perRoomAllowed(S.goal)); }
    function prResult() { var r = S.batchRes && S.batchRes.rooms[S.prSel]; return r ? r.result : P.emptyResult(); }
    /* the layout (with the stamp of what it was made from) that is saved or downloaded in the single-dashboard modes */
    function stampedLayout() { return P.stampLayout(currentLayout(), P.wizardStamp(S.goal, genOpts())); }
    function genOpts() {
        var o = genOptsBase();
        if (prMode()) o.perRoom = true;
        return o;
    }
    function genOptsBase() {
        return { template: S.goal, target: S.layoutTarget === 'phone' && S.goal !== 'wallpanel' ? 'phone' : 'desktop', period: S.period, density: S.density, compact: S.compact, headers: S.headers, hero: heroOn(S.goal), summaryLists: S.summaryLists,
                 roomPanel: S.roomPanel, panelSide: S.panelSide, panelW: S.panelW, cap: S.cap, plans: S.plans, unassigned: S.unassigned, favoritesOnly: S.favoritesOnly, order: S.order,
                 energyExclude: S.exclude, selection: S.custom.selection };
    }
    function summaryOpts() { return { favoritesOnly: S.favoritesOnly }; }
    function genData() {
        return { devices: S.data.devices, scenes: S.data.scenes, plans: S.data.plans, cameras: S.data.cameras, forecastLocation: S.data.forecastLocation,
                 isAdmin: S.data.isAdmin === true, registry: S.registry, energySettings: S.energySettings };
    }
    function refreshSummary() {
        S.summary = P.summarize({ devices: S.data.devices, scenes: S.data.scenes, plans: S.data.plans }, summaryOpts());
    }
    function planOn(idx) { return !S.plans || S.plans.indexOf(idx) >= 0; }
    function allPlanIdx() { return S.summary.plans.map(function (p) { return p.idx; }); }

    function loadData() {
        S.load = 'loading'; render();
        Promise.all([
            getResult('type=command&param=getdevices&filter=all&used=true&order=Name'),
            getResult('type=command&param=getscenes'),
            getResult('type=command&param=getplans'),
            /* cameras for the camera widget; read-only, and a failed read is just no cameras */
            getResult('type=command&param=getcameras').then(camerasFrom, function () { return []; }),
            /* is a location set (for the sun and the forecast)? Only a yes or no is kept, never the coordinates */
            getJson('type=command&param=getforecastconfig').then(forecastLocationFrom, function () { return null; }),
            /* Setup > Settings > Energy Dashboard; read-only. A failed read is told apart from empty settings */
            getJson('type=command&param=getenergydashboarddevices').then(function (d) {
                return P.energyLoadState(d, false);
            }, function () { return P.energyLoadState(null, true); })
        ]).then(function (r) {
            if (!S) return;
            S.data = { devices: r[0], scenes: r[1], plans: r[2], cameras: r[3], forecastLocation: r[4], isAdmin: isAdmin(window.my_config) };
            S.energySettings = r[5].settings;
            S.energyState = r[5].state;
            S.dataRev++;   /* the generated layout is made again when the preview next opens */
            /* edits and stashed edits belong to the old data: neither can match the new layout key */
            var lostEdits = editedCount() > 0 || !!(S.editStash && S.editStash.edit && S.editStash.edit.past.length);
            S.edit = null; S.editStash = null; S.optGen = null;
            if (lostEdits) S.msg = { kind: 'info', text: 'The device data was reloaded; your preview edits were dropped' };
            S.registry = getService('widgetRegistry');
            /* a goal this Domoticz cannot fill is not offered */
            var off = P.goalAvailable(S.goal, genData());
            if (off) {
                S.msg = { kind: 'info', text: 'The ' + (P.GOALS.filter(function (g) { return g.id === S.goal; })[0] || { label: S.goal }).label + ' goal is not available here (' + off.charAt(0).toLowerCase() + off.slice(1) + '), so Overview is selected.' };
                S.goal = 'overview';
            }
            refreshSummary();
            S.load = 'ready';
            render();
        }, function (e) { if (S) { S.load = 'error'; S.loadErr = P.classifyError(e).type; render(); } });
    }

    /* ── step markup ───────────────────────────────────────────────── */

    function chip(attrs, on, html, disabled) {
        return '<button type="button" class="dzw-chip' + (on ? ' dzw-chip--on' : '') + '" aria-pressed="' + (on ? 'true' : 'false') + '"' +
               (disabled ? ' disabled' : '') + ' ' + attrs + '>' + html + '</button>';
    }

    function stepWidgets() { return P.widgetsStepMarkup(S, genData(), escUi); }
    function stepDevices() { return P.devicesStepMarkup(S, genData(), escUi); }

    function stepGoal() {
        return '<p class="dzw-lead">What should the dashboard be for? Nothing is saved until the last step. You can save it as a new dashboard, or replace the open one after a confirm (the old layout is kept so you can undo it).</p>' +
            '<div class="dzw-goals" role="group" aria-label="Goal">' + P.goalCardsMarkup(S.goal, genData(), escUi) + '</div>';
    }

    function stepRooms() {
        var sm = S.summary, h = '';
        var noRooms = S.goal === 'energy' || S.goal === 'weather' || S.goal === 'system';
        h += '<p class="dzw-lead">' + (S.goal === 'energy'
            ? 'The energy dashboard uses all your meters, whatever room they are in.'
            : S.goal === 'weather' ? 'The weather dashboard uses your outdoor sensors, whatever room they are in.'
            : S.goal === 'system' ? 'The system dashboard does not depend on rooms.'
            : S.goal === 'wallpanel' ? 'Pick the rooms for the side panel. Favourites, scenes, cameras and the weather do not depend on rooms.'
            : (S.goal === 'insights' ? 'Pick the rooms (plans) to chart temperatures for. Energy and weather charts use all your sensors.'
                : 'Pick the rooms (plans) to include. Devices are grouped by their first selected room.')) + '</p>';
        if (!noRooms) {
            h += '<div class="dzw-chips" role="group" aria-label="Rooms">' + sm.plans.map(function (p) {
                return chip('data-act="plan" data-v="' + escUi(p.idx) + '" data-k="plan-' + escUi(p.idx) + '"', planOn(p.idx),
                            escUi(p.name) + ' <span class="dzw-chip-n">' + (+p.count | 0) + '</span>');
            }).join('') + chip('data-act="unassigned" data-k="unassigned"', S.unassigned,
                'Unassigned <span class="dzw-chip-n">' + (+sm.unassigned | 0) + '</span>') + '</div>';
        }
        h += '<div class="dzw-chips">' + chip('data-act="fav" data-k="fav"', S.favoritesOnly,
            '<i class="fa-solid fa-star" aria-hidden="true"></i> Favourites only') + '</div>';
        if (P.perRoomAllowed(S.goal)) {
            h += '<div class="dzw-field"><label class="dzw-check"><input type="checkbox" data-opt="perRoom" data-k="opt-perRoom"' + (S.perRoom ? ' checked' : '') + ' aria-describedby="dzw-perroom-hint"> ' +
                '<span>One dashboard per room</span></label><span class="dzw-hint" id="dzw-perroom-hint">Makes a separate dashboard for each selected room (at most ' + P.ROOMS_MAX +
                '; rooms with fewer than 2 widgets are skipped). Unassigned devices, the room panel and the hero row are not used.</span></div>';
        }
        return h;
    }

    /* Energy goal: which device each role got, with a checkbox per role to leave it out.
       Pure (no state), so the tests can render it; opt-outs for roles not in the list are kept in S.exclude
       and simply ignored while the role is absent. */
    var INSIGHTS_ROLE_KEYS = ['p1', 'solar', 'gas', 'water', 'outside', 'extra1', 'extra2', 'extra3', 'ev', 'heatpump'];
    function energyRolesMarkup(res, energyState, esc, goal) {
        if (goal === 'insights') {   /* only the roles Insights reads: the meters and the outside temperature */
            res = { configured: res.configured, lost: (res.lost || []).filter(function (l) { return INSIGHTS_ROLE_KEYS.indexOf(l.key) >= 0; }),
                    list: res.list.filter(function (r) { return INSIGHTS_ROLE_KEYS.indexOf(r.key) >= 0; }) };
        }
        var h = '<div class="dzw-field"><span class="dzw-label" id="dzw-roles">' +
            (goal === 'insights' ? 'Using your Energy Dashboard settings for the meters' : 'Using your Energy Dashboard settings') + '</span>';
        var none = !res.list.length;
        if (energyState === 'failed') {
            if (!none) h += '<span class="dzw-hint">Couldn\'t read your Energy Dashboard settings, so the devices below are guessed.</span>';
        } else if (!res.configured && energyState === 'empty') {
            h += '<span class="dzw-hint">No Energy Dashboard settings found. Setup &gt; Settings &gt; Energy Dashboard gives better results.</span>';
        }
        (res.lost || []).forEach(function (l) {
            h += '<span class="dzw-hint">' + esc(l.label) + ': ' + esc(l.note) + '</span>';
        });
        if (none) return h + '<span class="dzw-hint">No energy devices were found.</span></div>';
        h += '<div role="group" aria-labelledby="dzw-roles">' + res.list.map(function (r) {
            return '<label class="dzw-check"><input type="checkbox" data-role="' + esc(r.key) + '" data-k="role-' + esc(r.key) + '"' + (r.excluded ? '' : ' checked') + '> ' +
                   '<span>' + esc(r.label) + ': ' + esc(r.name) + (r.source === 'guessed' ? ' <span class="dzw-hint">(guessed' + (r.note ? ', ' + esc(r.note) : '') + ')</span>' : '') + '</span></label>';
        }).join('') + '</div></div>';
        return h;
    }
    function energyRolesHtml() {
        var res = P.energyRoles({ devices: S.data.devices, scenes: S.data.scenes, plans: S.data.plans, energySettings: S.energySettings },
                                { favoritesOnly: S.favoritesOnly, energyExclude: S.exclude });
        return P.energyRolesMarkup(res, S.energyState, escUi, S.goal);
    }

    /* Room side panel options (overview and lights): chips in labelled groups like the density ones */
    function panelOptionsHtml(st) {
        if (!defOf(st.goal).panel) return '';
        var off = st.roomPanel === 'off';
        function group(id, label, items) {
            return '<div class="dzw-field"><span class="dzw-label" id="dzw-' + id + '">' + escUi(label) + '</span>' +
                   '<div class="dzw-chips" role="group" aria-labelledby="dzw-' + id + '">' + items + '</div></div>';
        }
        return group('rpan', 'Room panel', (st.goal === 'wallpanel' ? [['off', 'No rooms'], ['auto', 'Large rooms as side panel'], ['all', 'All rooms as side panel']] : [['off', 'In the page'], ['auto', 'Large rooms as side panel'], ['all', 'All rooms as side panel']]).map(function (c) {
                   return chip('data-act="rpanel" data-v="' + c[0] + '" data-k="rpan-' + c[0] + '"', st.roomPanel === c[0], escUi(c[1]));
               }).join('')) +
               group('rside', 'Panel side', [['right', 'Right'], ['left', 'Left']].map(function (c) {
                   return chip('data-act="pside" data-v="' + c[0] + '" data-k="pside-' + c[0] + '"', st.panelSide === c[0], escUi(c[1]), off);
               }).join('')) +
               group('rwid', 'Panel width (of 24 columns)', [6, 8].map(function (n) {
                   return chip('data-act="pwidth" data-v="' + n + '" data-k="pwidth-' + n + '"', st.panelW === n, escUi(String(n)), off);
               }).join(''));
    }

    function stepOptions() {
        function check(key, label, on, disabled) {
            return '<label class="dzw-check"><input type="checkbox" data-opt="' + key + '" data-k="opt-' + key + '"' + (on ? ' checked' : '') +
                   (disabled ? ' disabled' : '') + '> <span>' + label + '</span></label>';
        }
        var wall = S.goal === 'wallpanel', phone = !wall && S.layoutTarget === 'phone';
        var h = (wall ? '' : '<div class="dzw-field"><span class="dzw-label" id="dzw-target">Target</span><div class="dzw-chips" role="group" aria-labelledby="dzw-target">' +
            chip('data-act="target" data-v="desktop" data-k="target-d"', !phone, 'Desktop') +
            chip('data-act="target" data-v="phone" data-k="target-p"', phone, 'Phone') + '</div>' +
            '<span class="dzw-hint">Phone packs one or two widgets per row for a 600 px wide design. Dynamic Dashboard zooms it to fit a narrower screen, and a wider one shows it stretched. It has no room side panel.</span></div>') +
            '<div class="dzw-field"><span class="dzw-label" id="dzw-dens">Density</span><div class="dzw-chips" role="group" aria-labelledby="dzw-dens">' +
            chip('data-act="density" data-v="comfortable" data-k="dens-c"', S.density === 'comfortable' || wall, 'Comfortable', wall) +
            chip('data-act="density" data-v="dense" data-k="dens-d"', S.density === 'dense' && !wall, 'Dense', wall) + '</div></div>' +
            (S.goal === 'custom' ? '' : '<div class="dzw-field"><span class="dzw-label" id="dzw-order">Order in rooms</span><div class="dzw-chips" role="group" aria-labelledby="dzw-order">' +
                chip('data-act="order" data-v="usage" data-k="order-u"', S.order !== 'name', 'Most used first') +
                chip('data-act="order" data-v="name" data-k="order-n"', S.order === 'name', 'Name') + '</div>' +
                '<span class="dzw-hint">Most used first puts favourites and recently switched devices first and devices that timed out last.</span></div>') +
            '<div class="dzw-field">' +
            check('compact', 'Compact tiles for plain on/off switches, push buttons, contacts, motion sensors and sensors (temperature, weather, meters)', S.compact) +
            check('headers', 'Section headers (room names)', S.headers && !wall, wall) +
            P.heroFieldMarkup({ goal: S.goal, on: heroOn(S.goal), note: heroNote() }, escUi) +
            check('summaryLists', 'Summary lists (a list of sensors and a scenes block; Overview and Temperature only)', S.summaryLists, !P.summaryOptionApplies(S.goal)) +
            '</div>' + (phone ? '' : panelOptionsHtml(S)) +
            '<div class="dzw-field"><label class="dzw-label" for="dzw-cap">Widget limit (24 to 48)</label>' +
            '<input type="number" id="dzw-cap" class="dzw-input dzw-input--num" min="' + P.MIN_CAP + '" max="' + P.MAX_CAP + '" step="1" value="' + (+S.cap | 0) + '" data-opt="cap" data-k="opt-cap">' +
            '<span class="dzw-hint">A dashboard never has more than ' + P.MAX_CAP + ' widgets and a section never more than ' + P.ROOM_CAP + '. A room over that becomes one room widget; anything else over a limit is listed as not placed.</span></div>';
        h = P.periodChipsFor(S.goal, S.period, chip, escUi) + h;
        if (S.goal === 'energy' || S.goal === 'insights') h += energyRolesHtml();
        if (prMode()) h += '<p class="dzw-hint" role="note">One dashboard per room is on: the room panel, the hero row and section headers are not used.</p>';
        if (S.goal === 'wallpanel') h += '<p class="dzw-hint" role="note">The wall panel always uses large tiles and no headers. The forecast comes from api.open-meteo.com using the location in Domoticz. Cameras need an admin account.</p>';
        /* the location read failed (null, not "not set"): the sun and the forecast are missing because of that, which the page cannot show otherwise */
        if (/^(weather|wallpanel)$/.test(S.goal) && S.data && S.data.forecastLocation === null) h += '<p class="dzw-hint" role="note">The location setting in Domoticz could not be read, so the ' + (S.goal === 'weather' ? 'sun and ' : '') + 'forecast ' + (S.goal === 'weather' ? 'are' : 'is') + ' left out. Reload the wizard to try again.</p>';
        if (S.goal === 'weather') h += '<p class="dzw-hint" role="note">The forecast comes from api.open-meteo.com using the location set in Domoticz (Setup &gt; Settings &gt; Themes / Location).</p>';
        if (S.goal === 'system') h += '<p class="dzw-hint" role="note">The Domoticz log needs an admin account, for you and for whoever views the dashboard.</p>';
        return h;
    }

    function iconFor(p) {
        if (p.kind === 'synthetic' || p.type === 'dz-room') return null;   /* synthetic idx is a plan idx or empty: role icon */
        var dev = null, i, list = S && S.data ? (p.kind === 'scene' ? S.data.scenes : S.data.devices) : [];
        for (i = 0; i < list.length; i++) { if (String(list[i].idx) === String(p.idx)) { dev = list[i]; break; } }
        try {
            if (dev && window._dzIconForDevice) {
                var r = window._dzIconForDevice(dev);
                if (r && r.icon) return safeClass(r.icon, null);
            }
        } catch (e) { /* role icon */ }
        return null;
    }

    /* ── editable preview (browser) ────────────────────────────────── */

    function editKey() { return S.genKey + '|' + S.genRev; }
    /* The layout as it is now: the generated one with the user's preview edits. A fresh object each call, so nothing downstream can change the edit. */
    function currentLayout() {
        var l = S.result.layout;
        if (S.edit && S.edit.key === editKey()) return Object.assign({}, l, { widgets: S.edit.layout.map(function (w) { return Object.assign({}, w); }) });
        return Object.assign({}, l);
    }
    function editOn() { return !!(S && S.edit && !S.edit.off && curId() === 'preview' && S.edit.key === editKey()); }
    function editedCount() { return S && S.edit && S.edit.key === editKey() ? S.edit.past.length : 0; }
    function removedCount() { return S && S.edit && S.edit.key === editKey() ? S.edit.base.length - S.edit.layout.length : 0; }

    /* The edit state for the layout just made. Edits made for other inputs are set aside and come back if the inputs do. Returns a status message or null. */
    function syncEdit() {
        var key = editKey(), d = P.editKeyDecision(S.edit, S.editStash, key);
        S.editStash = d.stash;
        if (d.action === 'keep') return null;
        if (d.action === 'restore') { S.edit = d.edit; S.edit.drag = null; S.edit.noClick = false; return d.edit.past.length ? { kind: 'info', text: 'Your earlier preview edits are back.' } : null; }
        var rl = S.result, base = rl.layout.widgets, limits = P.editLimitsMap(base, S.registry, S.compact);
        S.edit = { key: key, base: base.map(function (w) { return Object.assign({}, w); }), layout: base.map(function (w) { return Object.assign({}, w); }),
                   past: [], future: [], sel: null, limits: limits, drag: null, off: !P.layoutValid(base, limits), focusId: null, noClick: false };
        return d.dropped ? { kind: 'info', text: 'Your choices changed, so the layout was made again; your preview edits were dropped' } : null;
    }

    function previewRes() { return Object.assign({}, S.result, { layout: currentLayout() }); }
    function previewInner() {
        return P.previewHtml(previewRes(), { esc: escUi, icon: iconFor, devices: S.data ? S.data.devices : [], edit: editOn() ? { sel: S.edit.sel } : null });
    }
    function widgetOf(id) { return id && S.edit ? S.edit.layout.filter(function (w) { return w.id === id; })[0] || null : null; }
    function labelOf(id) { return P.editLabel(S.result, widgetOf(id) || S.edit.base.filter(function (w) { return w.id === id; })[0]); }
    function editBarHtml() {
        var E = S.edit, w = widgetOf(E.sel);
        return P.editBarMarkup({ off: E.off, sel: w ? { name: labelOf(w.id), w: w.w, h: w.h } : null, canUndo: E.past.length > 0, canRedo: E.future.length > 0,
                                  canTidy: P.tidyUp(E.layout, E.limits).changed }, escUi);
    }
    function leadText(r, n) {
        var ir = r.inRoomWidget || [], sk = r.skipped.filter(function (s) { return !s.part; }), parts = r.skipped.filter(function (s) { return s.part; }), rm = removedCount();
        return n + ' widget' + (n === 1 ? '' : 's') + ' on a 24 column grid' +
            (ir.length ? ', ' + ir.length + ' shown inside room and list widgets' : '') +
            (sk.length ? ', ' + sk.length + ' not placed' : '') + (parts.length ? ', ' + parts.length + ' pick' + (parts.length === 1 ? '' : 's') + ' not used' : '') +
            (rm > 0 ? ', ' + rm + ' removed in the preview' : '') + '. This is a scaled preview.';
    }

    /* the screen reader line lives in the shell (like .dzw-status) so render() does not remove it; a changing trailing space makes a repeat count as news */
    var srFlip = false;
    function announce(text) {
        var n = root && root.querySelector('.dzw-sr');
        if (!n || !text) return;
        srFlip = !srFlip;
        n.textContent = text + (srFlip ? ' ' : '');
    }

    /* Rewrite only the grid, the edit bar and the lead: keeps the scroll and the focus. */
    function renderPreview() {
        var pv = root && root.querySelector('.dzw-preview');
        if (!pv || !S.edit) return;
        var wrap = root.querySelector('.dzw-preview-wrap'), host = root.querySelector('.dzw-edbar-host'), lead = root.querySelector('#dzw-pv-lead');
        var act = document.activeElement, k = act && act.getAttribute ? act.getAttribute('data-k') : null;
        var onCard = act && act.closest ? act.closest('.dzw-pv[data-id]') : null;
        var fid = S.edit.focusId || (onCard ? onCard.getAttribute('data-id') : null);
        S.edit.focusId = null;
        var top = wrap.scrollTop, left = wrap.scrollLeft;
        if (S.discardArmed) { S.discardArmed = false; S.msg = null; renderStatus(); }
        pv.innerHTML = previewInner();
        if (host) host.innerHTML = editBarHtml();
        if (lead) lead.textContent = leadText(S.result, S.edit.layout.length);
        wrap.scrollTop = top; wrap.scrollLeft = left;
        var target = null;
        if (fid) target = pv.querySelector('.dzw-pv[data-id="' + fid.replace(/"/g, '') + '"]');
        else if (k && host) Array.prototype.forEach.call(host.querySelectorAll('[data-k]'), function (n) { if (!target && n.getAttribute('data-k') === k) target = n; });
        if (target) target.focus({ preventScroll: true });
        applyNav();
    }
    /* one new edit: the undo step, and whatever could have been redone is gone */
    function editCommit(E, widgets) {
        E.past = P.historyPush(E.past, E.layout);
        E.layout = widgets; E.future = [];
    }
    function editApply(res, op, id) {
        var E = S.edit, lab = labelOf(id);
        if (!res.changed) { announce(P.editAnnounce(op, widgetOf(id), res, lab)); return false; }
        editCommit(E, res.widgets);
        renderPreview();
        announce(P.editAnnounce(op, widgetOf(id), res, lab));
        return true;
    }
    function editSelect(id) {
        var E = S.edit;
        E.sel = id; E.focusId = id;
        renderPreview();
        announce(P.editAnnounce(id ? 'select' : 'deselect', widgetOf(id), undefined, id ? labelOf(id) : ''));
    }
    function editUndo() {
        var E = S.edit, u = P.historyUndo(E.past);
        if (!u) { announce(P.editAnnounce('undo', null, { changed: false })); return; }
        E.future = E.future.concat([E.layout]);
        E.layout = u.widgets; E.past = u.past;
        if (E.sel && !widgetOf(E.sel)) E.sel = null;
        E.focusId = E.sel;
        renderPreview();
        announce(P.editAnnounce('undo', null, { changed: true }));
    }
    function editRedo() {
        var E = S.edit, u = P.historyRedo(E.future);
        if (!u) { announce(P.editAnnounce('redo', null, { changed: false })); return; }
        E.past = P.historyPush(E.past, E.layout);
        E.layout = u.widgets; E.future = u.future;
        if (E.sel && !widgetOf(E.sel)) E.sel = null;
        E.focusId = E.sel;
        renderPreview();
        announce(P.editAnnounce('redo', null, { changed: true }));
    }
    function editTidy() {
        var E = S.edit, res = P.tidyUp(E.layout, E.limits);
        if (!res.changed) { announce(P.editAnnounce('tidy', null, { changed: false })); return; }
        editCommit(E, res.widgets);
        E.focusId = E.sel;
        renderPreview();
        announce(P.editAnnounce('tidy', null, { changed: true }));
    }
    function editRemove() {
        var E = S.edit, id = E.sel;
        if (!id) return;
        var order = E.layout.slice().sort(function (a, b) { return (a.y - b.y) || (a.x - b.x); }), at = order.map(function (w) { return w.id; }).indexOf(id);
        var next = order[at + 1] || order[at - 1] || null, lab = labelOf(id), res = P.removeWidget(E.layout, id);
        if (!res.changed) return;
        editCommit(E, res.widgets); E.sel = null; E.focusId = next ? next.id : null;
        renderPreview();
        announce(P.editAnnounce('remove', null, res, lab));
    }
    function editStartOver() {
        var E = S.edit, res = P.editReset(E.base, E.layout);
        if (!res.changed) { announce(P.editAnnounce('reset', null, { changed: false })); return; }
        editCommit(E, res.widgets); if (E.sel && !widgetOf(E.sel)) E.sel = null;
        E.focusId = E.sel;
        renderPreview();
        announce(P.editAnnounce('reset', null, { changed: true }));
    }
    var BAR_OPS = { 'ed-left': ['move', -1, 0], 'ed-right': ['move', 1, 0], 'ed-up': ['move', 0, -1], 'ed-down': ['move', 0, 1],
                    'ed-wider': ['resize', 1, 0], 'ed-narrower': ['resize', -1, 0], 'ed-taller': ['resize', 0, 1], 'ed-shorter': ['resize', 0, -1] };
    function editBar(act) {
        if (!editOn()) return;
        var E = S.edit;
        if (act === 'ed-undo') { editUndo(); return; }
        if (act === 'ed-redo') { editRedo(); return; }
        if (act === 'ed-tidy') { editTidy(); return; }
        if (act === 'ed-reset') { editStartOver(); return; }
        if (!E.sel) { announce('Select a widget first'); return; }
        if (act === 'ed-remove') { editRemove(); return; }
        var op = BAR_OPS[act];
        if (!op) return;
        E.focusId = null;
        editApply(op[0] === 'move' ? P.nudge(E.layout, E.sel, op[1], op[2], E.limits) : P.resizeBy(E.layout, E.sel, op[1], op[2], E.limits), op[0], E.sel);
    }
    function focusMove(dx, dy, fromId) {
        var E = S.edit, pv = root.querySelector('.dzw-preview'), id = fromId || E.sel;
        if (!pv) return;
        var to = id ? P.neighbourOf(E.layout, id, dx, dy) : null;
        if (!to) { if (id) announce('No widget that way'); return; }
        Array.prototype.forEach.call(pv.querySelectorAll('.dzw-pv[data-id]'), function (n) { n.setAttribute('tabindex', n.getAttribute('data-id') === to ? '0' : '-1'); });
        var c = pv.querySelector('.dzw-pv[data-id="' + to.replace(/"/g, '') + '"]');
        if (c) c.focus();
    }
    /* keys in the editable preview; true when handled. Runs before Escape closes the wizard. */
    function editKeys(e) {
        if (!editOn() || S.busy) return false;
        var E = S.edit, t = e.target, card = t && t.closest ? t.closest('.dzw-pv[data-id]') : null;
        var inText = !!(t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || '')));
        var a = P.editKeyAction(e, { sel: E.sel, dragging: !!(E.drag && E.drag.started), inCard: !!(t && t.closest && t.closest('.dzw-preview-wrap')), focusId: card ? card.getAttribute('data-id') : null, inText: inText });
        if (!a) return false;
        e.preventDefault();
        if (a.act === 'cancel-drag') cancelDrag(true);
        else if (a.act === 'deselect') { if (E.drag) cancelDrag(false); editSelect(null); }
        else if (a.act === 'select') editSelect(a.id);
        else if (a.act === 'undo') { if (E.drag) cancelDrag(false); editUndo(); }
        else if (a.act === 'redo') { if (E.drag) cancelDrag(false); editRedo(); }
        else if (a.act === 'remove') { actOn(a.id); editRemove(); }
        else if (a.act === 'focus-move') focusMove(a.dx, a.dy, card ? card.getAttribute('data-id') : null);
        else if (a.act === 'move') { actOn(a.id); E.focusId = E.sel; editApply(P.nudge(E.layout, E.sel, a.dx, a.dy, E.limits), 'move', E.sel); }
        else if (a.act === 'resize') { actOn(a.id); E.focusId = E.sel; editApply(P.resizeBy(E.layout, E.sel, a.dw, a.dh, E.limits), 'resize', E.sel); }
        return true;
    }
    /* a key that acts on the focused card selects it first (no announcement of its own: the result is announced) */
    function actOn(id) { if (id && widgetOf(id)) S.edit.sel = id; }

    /* pointer: a press on a card (or the corner handle) becomes a drag after a few pixels; before that it is a click and selects */
    function previewGeom(el) {
        var r = el.getBoundingClientRect(), cs = window.getComputedStyle(el);
        function f(v) { return parseFloat(v) || 0; }
        return { left: r.left, top: r.top, width: r.width, padL: f(cs.paddingLeft), padR: f(cs.paddingRight), padT: f(cs.paddingTop),
                 gap: f(cs.columnGap), rowH: f(String(cs.gridAutoRows).split(' ')[0]) || 28, cols: COLS, scale: el.offsetWidth ? r.width / el.offsetWidth : 1 };
    }
    function applyPositions(widgets, skipId) {
        var pv = root && root.querySelector('.dzw-preview'), by = {};
        if (!pv) return;
        widgets.forEach(function (w) { by[w.id] = w; });
        Array.prototype.forEach.call(pv.querySelectorAll('[data-id]'), function (n) {
            var id = n.getAttribute('data-id'), w = by[id], rh = n.classList.contains('dzw-pv-rh');
            if (!w || (id === skipId && !rh)) return;
            n.style.gridColumn = rh ? (w.x + w.w) + ' / span 1' : (w.x + 1) + ' / span ' + w.w;
            n.style.gridRow = rh ? (w.y + w.h) + ' / span 1' : (w.y + 1) + ' / span ' + w.h;
        });
    }
    function dragTentative(d) {
        var E = S.edit, pv = root.querySelector('.dzw-preview'), w0 = widgetOf(d.id);
        if (!pv || !w0) return { widgets: E.layout, changed: false };
        var cell = P.gridCell(d.cx, d.cy, previewGeom(pv));
        return d.mode === 'move' ? P.moveWidget(E.layout, d.id, cell.col - d.grabDX, cell.row - d.grabDY, E.limits)
                                 : P.resizeTo(E.layout, d.id, cell.col - d.grabDX - w0.x + 1, cell.row - d.grabDY - w0.y + 1, E.limits);
    }
    function dragTick() {
        var E = S && S.edit, d = E && E.drag;
        if (!d || !d.started || !root) return;
        d.raf = 0;
        var wrap = root.querySelector('.dzw-preview-wrap'), pv = root.querySelector('.dzw-preview');
        if (!wrap || !pv) return;
        /* near an edge of the scrolling box: scroll it, a little more the closer to the edge */
        var wr = wrap.getBoundingClientRect(), EDGE = 24, sx = 0, sy = 0;
        function speed(depth) { return Math.min(18, 2 + depth / 2); }
        if (d.cy < wr.top + EDGE) sy = -speed(wr.top + EDGE - d.cy); else if (d.cy > wr.bottom - EDGE) sy = speed(d.cy - (wr.bottom - EDGE));
        if (d.cx < wr.left + EDGE) sx = -speed(wr.left + EDGE - d.cx); else if (d.cx > wr.right - EDGE) sx = speed(d.cx - (wr.right - EDGE));
        var bt = wrap.scrollTop, bl = wrap.scrollLeft;
        if (sy) wrap.scrollTop = bt + sy;
        if (sx) wrap.scrollLeft = bl + sx;
        var res = dragTentative(d), ws = res.changed ? res.widgets : E.layout;
        d.res = res;
        applyPositions(ws, d.mode === 'move' ? d.id : null);
        var me = ws.filter(function (w) { return w.id === d.id; })[0];
        if (d.mode === 'move') {
            var g = previewGeom(pv), card = pv.querySelector('.dzw-pv[data-id="' + d.id.replace(/"/g, '') + '"]');
            if (card) {
                card.style.setProperty('--dzw-dx', ((d.cx - d.sx + wrap.scrollLeft - d.l0) / g.scale) + 'px');
                card.style.setProperty('--dzw-dy', ((d.cy - d.sy + wrap.scrollTop - d.t0) / g.scale) + 'px');
            }
            if (d.ph && me) { d.ph.style.gridColumn = (me.x + 1) + ' / span ' + me.w; d.ph.style.gridRow = (me.y + 1) + ' / span ' + me.h; }
        }
        if ((wrap.scrollTop !== bt || wrap.scrollLeft !== bl) && typeof requestAnimationFrame === 'function') d.raf = requestAnimationFrame(dragTick);
    }
    function dragSchedule(d) {
        if (d.raf) return;
        if (typeof requestAnimationFrame === 'function') d.raf = requestAnimationFrame(dragTick); else dragTick();
    }
    function dragStart(d) {
        var pv = root.querySelector('.dzw-preview'), wrap = root.querySelector('.dzw-preview-wrap');
        d.started = true; d.l0 = wrap.scrollLeft; d.t0 = wrap.scrollTop;
        try { pv.setPointerCapture(d.pointerId); d.captured = true; } catch (e) { d.captured = false; }
        pv.addEventListener('lostpointercapture', onLostCapture);
        if (d.mode === 'move') {
            var card = pv.querySelector('.dzw-pv[data-id="' + d.id.replace(/"/g, '') + '"]');
            if (card) card.classList.add('dzw-pv--drag');
            var me = widgetOf(d.id), ph = document.createElement('div');
            ph.className = 'dzw-pv-ph'; ph.setAttribute('aria-hidden', 'true');
            if (me) { ph.style.gridColumn = (me.x + 1) + ' / span ' + me.w; ph.style.gridRow = (me.y + 1) + ' / span ' + me.h; }
            pv.appendChild(ph); d.ph = ph;
            pv.classList.add('dzw-preview--moving');
        } else pv.classList.add('dzw-preview--resizing');
    }
    /* put the grid back as committed and drop the drag state; no re-render */
    function dragEnd(d) {
        var pv = root && root.querySelector('.dzw-preview');
        document.removeEventListener('pointermove', onPointerMove, true);
        document.removeEventListener('pointerup', onPointerUp, true);
        document.removeEventListener('pointercancel', onPointerCancel, true);
        if (d.raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(d.raf);
        d.raf = 0;
        if (pv) {
            pv.removeEventListener('lostpointercapture', onLostCapture);
            if (d.captured) { try { pv.releasePointerCapture(d.pointerId); } catch (e) { /* already released */ } }
            pv.classList.remove('dzw-preview--moving'); pv.classList.remove('dzw-preview--resizing');
            if (d.ph && d.ph.parentNode) d.ph.parentNode.removeChild(d.ph);
            var card = pv.querySelector('.dzw-pv--drag');
            if (card) { card.classList.remove('dzw-pv--drag'); card.style.removeProperty('--dzw-dx'); card.style.removeProperty('--dzw-dy'); }
            if (d.started && S && S.edit) applyPositions(S.edit.layout, null);
        }
    }
    function cancelDrag(say) {
        var E = S && S.edit, d = E && E.drag;
        if (!d) return;
        E.drag = null;
        dragEnd(d);
        if (d.started) { E.noClick = true; if (say) announce(P.editAnnounce('cancel')); }
    }
    function onPointerDown(e) {
        if (!editOn() || S.busy || (e.button != null && e.button !== 0) || e.isPrimary === false) return;
        var rh = e.target.closest ? e.target.closest('.dzw-pv-rh') : null, card = !rh && e.target.closest ? e.target.closest('.dzw-pv[data-id]') : null, E = S.edit;
        E.noClick = false;   /* the click that follows this press is a real one */
        var el = rh || card;
        if (!el) return;
        if (E.drag) {
            if (E.drag.started && E.drag.pointerId === e.pointerId) return;
            cancelDrag(false);   /* a lost pointerup must not lock dragging */
        }
        var id = el.getAttribute('data-id'), w = widgetOf(id), pv = root.querySelector('.dzw-preview');
        if (!w || !pv) return;
        if (e.pointerType === 'touch' && !rh && E.sel !== id) return;   /* a finger on an unselected card scrolls; a tap selects */
        var g = previewGeom(pv), cell = P.gridCell(e.clientX, e.clientY, g), mode = rh ? 'resize' : 'move';
        E.drag = { pointerId: e.pointerId, pointerType: e.pointerType || 'mouse', id: id, mode: mode, sx: e.clientX, sy: e.clientY, cx: e.clientX, cy: e.clientY, started: false, captured: false, raf: 0, ph: null, res: null,
                   grabDX: cell.col - (mode === 'move' ? w.x : w.x + w.w - 1), grabDY: cell.row - (mode === 'move' ? w.y : w.y + w.h - 1) };
        document.addEventListener('pointermove', onPointerMove, true);
        document.addEventListener('pointerup', onPointerUp, true);
        document.addEventListener('pointercancel', onPointerCancel, true);
    }
    function onPointerMove(e) {
        var E = S && S.edit, d = E && E.drag;
        if (!d || e.pointerId !== d.pointerId) return;
        d.cx = e.clientX; d.cy = e.clientY;
        if (!d.started) {
            if (Math.sqrt(Math.pow(d.cx - d.sx, 2) + Math.pow(d.cy - d.sy, 2)) < (d.pointerType === 'mouse' ? 4 : 8)) return;
            dragStart(d);
        }
        if (e.cancelable) e.preventDefault();
        dragSchedule(d);
    }
    function onPointerUp(e) {
        var E = S && S.edit, d = E && E.drag;
        if (!d || e.pointerId !== d.pointerId) return;
        if (!d.started) { E.drag = null; dragEnd(d); return; }   /* never moved: the click that follows selects */
        d.cx = e.clientX; d.cy = e.clientY;
        var res = dragTentative(d);
        E.drag = null;
        dragEnd(d);
        E.noClick = true;
        E.sel = d.id; E.focusId = d.id;
        var op = d.mode === 'move' ? 'move' : 'resize';
        if (res.changed) editApply(res, op, d.id);
        else { renderPreview(); announce(P.editAnnounce(op, widgetOf(d.id), res, labelOf(d.id))); }
    }
    function onPointerCancel(e) {
        var E = S && S.edit, d = E && E.drag;
        if (d && e.pointerId === d.pointerId) cancelDrag(true);
    }
    function onLostCapture(e) {
        var E = S && S.edit, d = E && E.drag;
        if (d && d.started && e.pointerId === d.pointerId) cancelDrag(true);
    }
    function onVisibility() { if (document.hidden) cancelDrag(true); }
    /* a click on a card selects it (a second one clears it); the click that ends a drag is ignored */
    function previewClick(e) {
        if (!editOn()) return false;
        var E = S.edit, t = e.target;
        if (!t.closest || !t.closest('.dzw-preview')) return false;
        if (E.noClick) return true;   /* the click that ends a drag; the next press clears this */
        if (t.closest('.dzw-pv-rh')) return true;
        var card = t.closest('.dzw-pv[data-id]');
        if (card) { var id = card.getAttribute('data-id'); editSelect(E.sel === id ? null : id); }
        else if (E.sel) editSelect(null);
        return true;
    }

    function stepPreview() {
        var r = S.result, cl = currentLayout(), n = cl.widgets.length, ir = r.inRoomWidget || [], pr = prMode();
        /* a pick that is only a part of a widget that is placed (a dropped optional slot, an over-limit pick) is not a widget left out */
        var sk = r.skipped.filter(function (s) { return !s.part; }), parts = r.skipped.filter(function (s) { return s.part; });
        var h = '<p class="dzw-lead" id="dzw-pv-lead">' + escUi((pr && S.batchRes.rooms[S.prSel] ? S.batchRes.rooms[S.prSel].name + ': ' : '') + leadText(r, n)) + '</p>';
        if (pr) h = (S.batchRes.rooms.length ? P.roomChipsMarkup(S.batchRes, S.prSel, escUi) : P.roomChipsMarkup(S.batchRes, -1, escUi)) + h;
        if (P.resultEmpty(r, S.goal)) return h + '<p class="dzw-note">' + escUi(pr ? 'No room has two or more widgets to make a dashboard of. Go back and pick more rooms.' : P.emptyText(S.goal)) + '</p>';
        if (pr) h += '<p class="dzw-hint" role="note">Editing is not available when making one dashboard per room. Save them, then edit each in Dynamic Dashboard.</p>';
        var cn = S.goal === 'custom' ? P.customNoteText(S.custom.selection) : '';
        if (cn) h += '<p class="dzw-hint" role="note">' + escUi(cn) + '</p>';
        var ph = pr ? '' : P.panelHintText(r, { roomPanel: S.roomPanel, goal: S.goal });
        if (ph) h += '<p class="dzw-hint" role="note">' + escUi(ph) + '</p>';
        var ed = S.edit && S.edit.key === editKey();
        h += P.previewLegendHtml({ esc: escUi }) + (ed ? '<div class="dzw-edbar-host">' + editBarHtml() + '</div>' : '') +
            (r.layout.designWidth ? '<p class="dzw-hint dzw-pvl-note" role="note">Phone (' + (+r.layout.designWidth | 0) + 'px design width), shown narrower.</p>' : '') +
            '<div class="dzw-preview-wrap" tabindex="0" role="region" aria-label="Dashboard preview"><div class="dzw-preview' + (r.layout.designWidth ? ' dzw-preview--phone' : '') + (ed && !S.edit.off ? ' dzw-preview--edit' : '') + '">' + previewInner() +
            '</div></div>' + (n === 0 ? '<p class="dzw-note" role="note">Every widget was removed. Undo, or start over with the generated layout.</p>' : '');
        function list(title, items, note) {
            return '<details class="dzw-skipped"><summary>' + title + ' (' + items.length + ')</summary><ul>' + items.slice(0, 60).map(function (s) {
                return '<li><span>' + escUi(s.name) + '</span> <span class="dzw-hint">' + escUi(note(s)) + '</span></li>';
            }).join('') + (items.length > 60 ? '<li class="dzw-hint">and ' + (items.length - 60) + ' more</li>' : '') + '</ul></details>';
        }
        if (ir.length) h += list('Shown inside room and list widgets', ir, function (s) { return s.room || ''; });
        if (sk.length) h += list('Not placed', sk, function (s) { return s.reason; });
        if (parts.length) h += list('Picks not used', parts, function (s) { return s.reason; });
        return h;
    }

    /* the last replace of this page session, kept in memory so Undo survives closing the wizard:
       { id, name, backup, written, count }. Never stored. */
    var lastReplace = {};

    function saveView() {
        return { target: S.target, saveMode: S.saveMode, baseState: S.baseState, baseline: S.baseline, baseErr: S.baseErr, editing: isEditing(),
                 count: S.result ? currentLayout().widgets.length : 0, name: S.name };
    }
    function undoOffer() {
        return S.target && lastReplace[S.target.id] ? lastReplace[S.target.id] : null;
    }
    function batchNamesNow() {
        return P.batchEntries(S.batchRes, { prefix: S.prefix, existing: S.existing, template: S.goal, opts: genOpts() }).map(function (e) { return e.name; });
    }
    function stepSave() {
        if (prMode()) {
            if (S.batch) return P.batchSummaryMarkup(S.batch.res, S.batch.total, escUi);
            return P.batchSaveMarkup({ names: batchNamesNow(), prefix: S.prefix }, escUi);
        }
        var v = saveView(), mode = P.saveModeOf(v);
        if (S.done) {
            var d = S.done;
            return P.undoBlockMarkup({ lead: (d.ok ? 'Replaced \'' + d.mem.name + '\' (' + d.mem.count + ' widgets).' : 'The replace did not finish cleanly. Its previous layout is kept here.') + (d.reload ? RELOAD : ''), close: true }, escUi);
        }
        var h = '<p class="dzw-lead">Choose how to save. A new dashboard is never made your default; replacing keeps the open dashboard\'s name, link and default setting.</p>' +
            (editedCount() ? '<p class="dzw-hint" role="note">' + currentLayout().widgets.length + ' widgets, with your preview edits' + (removedCount() > 0 ? ' (' + removedCount() + ' removed in the preview)' : '') + '.</p>' : '') +
            P.saveChoicesMarkup(v, escUi);
        var offer = undoOffer();
        if (S.confirm && mode === 'replace') return h + P.replaceConfirmMarkup(v, escUi);
        if (mode === 'replace') {
            h += '<div class="dzw-actions"><button type="button" class="dzw-btn" data-act="replace" data-k="replace">' +
                '<i class="fa-solid fa-arrows-rotate" aria-hidden="true"></i> Replace current dashboard</button></div>';
        } else if (mode === 'download') {
            h += '<div class="dzw-actions"><button type="button" class="dzw-btn" data-act="download" data-k="download">' +
                '<i class="fa-solid fa-download" aria-hidden="true"></i> Download JSON</button></div>';
        } else {
            h += P.saveActionsMarkup(v, escUi);
        }
        if (offer) h += P.undoBlockMarkup({ lead: 'Undo restores the layout of \'' + offer.name + '\' from before your first replace this session.', close: false }, escUi);
        return h;
    }

    var RENDER = { goal: stepGoal, widgets: stepWidgets, devices: stepDevices, rooms: stepRooms, options: stepOptions, preview: stepPreview, save: stepSave };

    /* ── shell ─────────────────────────────────────────────────────── */

    /* The live region lives in the shell (not in a step), so it survives render(); only its text changes. */
    function renderStatus() {
        var st = root && root.querySelector('.dzw-status');
        if (!st) return;
        var m = S.msg, txt = st.querySelector('.dzw-status-text'), ic = st.querySelector('.dzw-status-icon');
        st.className = 'dzw-status' + (m ? ' dzw-status--' + m.kind : '');
        if (ic) ic.hidden = !(m && m.kind === 'error');
        if (txt && txt.textContent !== (m ? m.text : '')) txt.textContent = m ? m.text : '';
        applyNav();
    }

    /* Disabled state of everything that navigates or closes: all of it is off while a save runs. */
    function applyNav() {
        if (!root || !S) return;
        var ready = S.load === 'ready', busy = !!S.busy;
        Array.prototype.forEach.call(root.querySelectorAll('.dzw-stop'), function (b, i) {
            b.disabled = busy || i > S.reached || !ready;
        });
        var back = root.querySelector('.dzw-back'), next = root.querySelector('.dzw-next'), x = root.querySelector('.dzw-x');
        var id = curId();
        back.disabled = busy || S.step === 0;
        next.hidden = S.step === curSteps().length - 1;
        next.disabled = busy || !ready || (id === 'preview' && (P.resultEmpty(S.result, S.goal) || (S.edit && S.edit.key === editKey() && !S.edit.layout.length))) || (id === 'widgets' && !S.custom.selection.specs.length) ||
                        (id === 'rooms' && P.roomsRequired(S.goal) && !S.summary.plans.some(function (p) { return planOn(p.idx); }) && !S.unassigned);
        if (x) x.disabled = busy;
        /* markup-disabled controls must carry data-off="1" or this pass re-enables them */
        Array.prototype.forEach.call(root.querySelectorAll('[data-act="save"],[data-act="download"],[data-act="replace"],[data-act="replace-confirm"],[data-act="replace-cancel"],[data-act="undo"],[data-act="download-old"],[data-act="done-close"],[data-act="savemode"],[data-act="saveall"],[data-act="open-saved"],[data-act="batch-close"],#dzw-prefix,#dzw-name'), function (b) { b.disabled = busy || b.getAttribute('data-off') === '1'; });
    }

    /* on the steps before the preview: what a change here costs */
    function editHint(id) {
        return editedCount() && id !== 'preview' && id !== 'save' ? '<p class="dzw-hint dzw-ed-drop" role="note">Changing this drops your preview edits.</p>' : '';
    }

    function render() {
        if (!root) return;
        if (S.edit && S.edit.drag) cancelDrag(false);   /* a drag never survives a re-render */
        var active = document.activeElement, key = active && active.getAttribute ? active.getAttribute('data-k') : null;
        var body = root.querySelector('.dzw-body');
        body.setAttribute('aria-busy', S.load === 'loading' ? 'true' : 'false');
        var ids = curSteps(), rail = root.querySelector('.dzw-rail');
        if (S.railKey !== ids.join()) {
            if (S.railKey) S.reached = S.step;   /* the goal changed the list of steps: the ones reached under the old list no longer count */
            rail.innerHTML = railHtml(ids); S.railKey = ids.join();
        }
        root.querySelector('.dzw-title').textContent = STEP_DEF[ids[S.step]].label;
        Array.prototype.forEach.call(root.querySelectorAll('.dzw-stop'), function (b, i) {
            b.classList.toggle('dzw-stop--here', i === S.step);
            b.classList.toggle('dzw-stop--lit', i <= S.reached);
            if (i === S.step) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
        });
        if (S.load === 'loading') body.innerHTML = '<p class="dzw-lead">Loading your devices...</p>';
        else if (S.load === 'error') {
            body.innerHTML = '<p class="dzw-lead">' + (S.loadErr === 'auth' ? 'Could not read your devices: sign in with a user account first.'
                : (S.loadErr === 'network' ? 'Could not read your devices: Domoticz could not be reached.' : 'Could not read your devices from Domoticz.')) + '</p><div class="dzw-actions"><button type="button" class="dzw-btn" data-act="retry" data-k="retry">Try again</button></div>';
        } else {
            var shown = S.step + ':' + ids[S.step], keep = S.shown === shown ? body.scrollTop : 0;   /* the same step again keeps its scroll */
            body.innerHTML = RENDER[ids[S.step]]() + editHint(ids[S.step]);
            body.scrollTop = keep;
            S.shown = shown;
        }
        renderStatus();
        var target = null;
        if (key) {
            Array.prototype.forEach.call(root.querySelectorAll('[data-k]'), function (n) { if (!target && n.getAttribute('data-k') === key) target = n; });
        }
        if (target && !target.disabled) target.focus();
    }

    function go(n) {
        if (!S || S.load !== 'ready' || S.busy) return;
        cancelDrag(false);
        S.discardArmed = false;
        var ids = curSteps();
        n = clamp(n, 0, ids.length - 1);
        if (n > S.step + 1) n = S.step + 1;
        var nid = ids[n], note = null;
        if (nid === 'preview' || nid === 'save') {
            /* the layout is made when the preview opens; the save step keeps it unless a choice changed since */
            var gk = P.genKeyOf(genOpts(), S.custom.selection);
            /* made again when a choice or the loaded data changed, not each time the preview opens: the user's edits live on it */
            if (!S.result || S.genKey !== gk || S.genRev !== S.dataRev) {
                if (prMode()) { S.batchRes = P.generatePerRoom(genData(), genOpts()); S.prSel = 0; S.result = prResult(); }
                else { S.batchRes = null; S.result = P.generate(genData(), genOpts()); }
                S.genKey = gk; S.genRev = S.dataRev;
            }
            note = prMode() ? null : syncEdit();   /* one dashboard per room: no preview editing (the edit state is keyed on one layout) */
            if (nid === 'save' && !prMode() && S.edit && !S.edit.off && !S.edit.layout.length) {
                S.msg = { kind: 'error', text: 'Every widget was removed. Undo or start over before saving.' }; renderStatus(); return;
            }
        }
        S.step = n;
        S.custom.ui.base = {};   /* a pick list opens in the order of its picks as they are now */
        S.reached = Math.max(S.reached, n);
        S.msg = note;
        if (nid !== 'save') { S.confirm = false; S.done = null; S.batch = null; }
        if (nid === 'save') {
            loadBaseline();
            if (!S.nameTouched) S.name = P.defaultName(S.goal, S.existing);
            listExisting().then(function (list) {
                if (!S || curId() !== 'save') return;
                S.existing = list.map(function (l) { return l && l.name; });
                if (!S.nameTouched) {
                    var inp = root.querySelector('#dzw-name');
                    S.name = P.defaultName(S.goal, S.existing);
                    if (inp) inp.value = S.name;
                }
                if (prMode() && !S.batch) { var nh = root.querySelector('.dzw-names-host'); if (nh) nh.innerHTML = P.batchNamesMarkup(batchNamesNow(), escUi); }
            }, function (e) {
                if (!S || curId() !== 'save') return;
                var c = P.classifyError(e);   /* no identity (403), an ERR reply and a rejected request read differently */
                if (c.type === 'auth') S.msg = { kind: 'info', text: P.MESSAGES.no_identity };
                else if (c.type === 'network') S.msg = { kind: 'error', text: P.MESSAGES.network };
                else S.msg = { kind: 'error', text: P.MESSAGES.precheck };
                try { console.warn('[Nightglass] dashboard wizard: could not list dashboards', e); } catch (_) { /* no console */ }
                renderStatus();
            });
        }
        render();
        var h = root.querySelector('.dzw-title');
        if (h) h.focus();
    }

    /* read the open dashboard as it is now; the replace is checked against this copy */
    function loadBaseline() {
        if (!S.target) return;
        var id = S.target.id;
        S.baseState = 'loading'; S.baseline = null; S.baseErr = '';
        makeEnv().readLayout(id).then(function (b) {
            if (!S || !S.target || S.target.id !== id) return;
            S.baseline = b; S.baseState = 'ready'; render();
        }, function (e) {
            if (!S || !S.target || S.target.id !== id) return;
            var c = P.classifyError(e);
            try { console.warn('[Nightglass] dashboard wizard: could not read the dashboard to replace', e); } catch (_) { /* no console */ }
            S.baseState = 'failed';
            S.baseErr = c.type === 'auth' ? P.MESSAGES.no_identity : (c.type === 'network' ? P.MESSAGES.network : P.MESSAGES.update_precheck);
            render();
        });
    }

    function doSave() {
        if (S.busy) return;
        S.busy = true; S.msg = { kind: 'info', text: 'Saving...' }; renderStatus();
        P.saveFlow(makeEnv(), S.name, stampedLayout()).then(function (r) {
            if (!S) return;
            S.busy = false;
            if (r.ok) { finishSaved(r, S.after); return; }
            if (r.reason === 'name_taken' && r.suggest) {
                S.name = r.suggest; S.nameTouched = true;
                var inp = root.querySelector('#dzw-name'); if (inp) inp.value = S.name;
            }
            S.msg = { kind: 'error', text: P.failureText(r, S.name) };
            renderStatus();
        });
    }

    /* Same shape as an entry of getdashboardlayouts (id, name, isDefault, updated), or nothing is added. */
    function entryShapeOk(list) {
        if (!list.length) return true;
        var e = list[0];
        return !!e && typeof e === 'object' && typeof e.id === 'string' && typeof e.name === 'string' && typeof e.isDefault === 'boolean';
    }
    function digest(fn) {
        var inj = injector(), rs = inj && inj.get('$rootScope');
        if (rs && rs.$$phase) fn(); else if (rs) rs.$apply(fn); else fn();
    }
    /* Show the new dashboard: DD's own switchLayout when its scope is reachable, else a route change to
       #/Dashboard?id=<id> (the DD controller opens ?id on init and the route reloads on a search change). */
    /* r.meta is present for a new dashboard (it is added to the list); a replace or undo has none, so
       the list is left alone and switchLayout re-reads the dashboard from the server. */
    function showLayout(r) {
        var sc = ddScope();
        if (sc) {
            try {
                digest(function () {
                    if (r.meta && !sc.layouts.some(function (l) { return l && l.id === r.id; }) && entryShapeOk(sc.layouts)) sc.layouts.push(r.meta);
                    sc.switchLayout(r.id);
                });
                return true;
            } catch (e) { /* try the route */ }
        }
        try {
            var inj = injector(), loc = inj && inj.get('$location');
            if (loc && document.querySelector('.dd-page')) {
                var rt = inj.has('$route') ? inj.get('$route') : null;
                digest(function () { loc.path('/Dashboard'); loc.search({ id: r.id }); if (!r.meta && rt && rt.reload) rt.reload(); });
                return true;
            }
        } catch (e2) { /* reload toast */ }
        return false;
    }

    /* Open the dashboard in DD's editor; on a failure show it anyway and say why. */
    var OPEN_FAIL = {
        dirty: 'The dashboard has unsaved edits, so the editor was not opened.',
        no_scope: 'The dashboard page is not open, so the editor was not opened.',
        not_switched: 'The dashboard did not open in time. Open it and press Edit.',
        no_toggle: 'This Domoticz version has no edit toggle. Open it and press Edit.',
        stale: 'The dashboard could not be read again, so the editor was not opened. Open it and press Edit.',
        stuck: 'The editor did not open. Open the dashboard and press Edit.'
    };
    function startEditing(r, ok) {
        pendingShow = r;
        openEditor(String(r.id)).then(function () { pendingShow = null; ok(); }, function (e) {
            pendingShow = null;
            var why = e && e.error;
            if (why === 'dirty' || why === 'no_scope') showLayout(r);
            toast('device', 'fa-wand-magic-sparkles', 'Saved, editor not opened', OPEN_FAIL[why] || OPEN_FAIL.stuck);
        });
    }
    var RELOAD = ' Reload the page before editing this dashboard.';
    function doSaveAll() {
        if (S.busy || !prMode() || !S.batchRes || !S.batchRes.rooms.length) return;
        var ents = P.batchEntries(S.batchRes, { prefix: S.prefix, existing: S.existing, template: S.goal, opts: genOpts() });
        S.busy = true; S.msg = { kind: 'info', text: 'Saving...' }; renderStatus();
        P.saveBatchFlow(makeEnv(), ents, function (i, n, name) {
            if (!S) return;
            S.msg = { kind: 'info', text: 'Saving dashboard ' + (i + 1) + ' of ' + n + ': ' + name }; renderStatus();
            announce(S.msg.text);
        }).then(function (res) {
            if (!S) return;
            S.busy = false;
            S.batch = { res: res, total: ents.length };
            S.msg = res.failed.length ? { kind: 'error', text: 'Saved ' + res.saved.length + ' of ' + ents.length + '. ' + res.failed[0].text }
                : { kind: 'info', text: 'Saved ' + res.saved.length + ' dashboard' + (res.saved.length === 1 ? '' : 's') + '.' };
            if (res.saved.length && !showLayout(res.saved[0])) toast('device', 'fa-wand-magic-sparkles', 'Reload the page', RELOAD.trim());
            render();
            announce(S.msg.text);
            var hd = root && root.querySelector('[data-k="sum-h"]'); if (hd) hd.focus();
        });
    }
    function doReplace() {
        if (S.busy || !S.target || !S.baseline) return;
        S.busy = true; S.msg = { kind: 'info', text: 'Replacing...' }; renderStatus();
        var layout = stampedLayout(), written = JSON.stringify(layout), tgt = S.target;
        P.updateFlow(makeEnv(), tgt, layout, S.baseline).then(function (r) {
            if (!S) return;
            S.busy = false;
            if (r.reason === 'conflict' && r.fresh) {
                S.baseline = r.fresh; S.confirm = true;
                S.msg = { kind: 'error', text: P.failureText(r, tgt.name) };
                render();
                var cc = root && root.querySelector('[data-k="replace-cancel"]'); if (cc) cc.focus();
                return;
            }
            if (r.ok || r.written === true || r.written === 'unknown') {
                var prev = lastReplace[tgt.id];
                var mem = { id: tgt.id, name: r.ok ? r.name : tgt.name, backup: prev ? prev.backup : r.backup,
                            written: r.wrote || written, sent: r.sent || written, count: layout.widgets.length };
                lastReplace[tgt.id] = mem;
                S.done = { ok: !!r.ok, r: r, mem: mem }; S.confirm = false;
                if (r.ok && S.after === 'edit') {
                    /* close the wizard and open the editor; the undo stays in the wizard's Save step (lastReplace outlives it) */
                    close();
                    startEditing({ id: tgt.id }, function () { toast('device', 'fa-wand-magic-sparkles', 'Dashboard replaced', mem.name + ' is open for editing. Undo is still in the wizard\'s Save step.'); });
                    return;
                }
                var shown = showLayout({ id: tgt.id });
                S.done.reload = !shown;
                S.msg = r.ok ? { kind: shown ? 'info' : 'error', text: shown ? 'Dashboard replaced.' : 'Dashboard replaced.' + RELOAD } : { kind: 'error', text: P.failureText(r, tgt.name) + (shown ? '' : RELOAD) };
                if (!shown) toast('device', 'fa-wand-magic-sparkles', 'Reload the page', RELOAD.trim());
                render();
                var u = root && root.querySelector('[data-k="undo"]'); if (u) u.focus();
                return;
            }
            S.confirm = false;
            S.msg = { kind: 'error', text: P.failureText(r, tgt.name) };
            render();
            var fb = root && (root.querySelector('[data-k="replace"]') || root.querySelector('.dzw-title')); if (fb) fb.focus();
        });
    }

    function doUndo() {
        var mem = undoOffer() || (S.done && S.done.mem);
        if (S.busy || !mem) return;
        S.busy = true; S.msg = { kind: 'info', text: 'Restoring the previous layout...' }; renderStatus();
        P.undoFlow(makeEnv(), mem.backup, mem.written, mem.sent).then(function (r) {
            if (!S) return;
            S.busy = false;
            if (!r.ok) { S.msg = { kind: 'error', text: P.failureText(r, mem.name) }; render(); return; }
            delete lastReplace[mem.id]; S.done = null; S.confirm = false;
            if (r.nothing) S.msg = { kind: 'info', text: P.MESSAGES.undo_nothing };
            else if (showLayout({ id: mem.id })) S.msg = { kind: 'info', text: 'The previous layout was restored.' };
            else { S.msg = { kind: 'error', text: 'The previous layout was restored.' + RELOAD }; toast('device', 'fa-wand-magic-sparkles', 'Reload the page', RELOAD.trim()); }
            loadBaseline();
            render();
        });
    }

    function doDownloadOld() {
        var mem = undoOffer() || (S.done && S.done.mem);
        if (!mem) return;
        getRevision().then(function (rev) {
            var text;
            try { text = P.buildExport(mem.backup.name, rev, JSON.parse(mem.backup.layout)); } catch (e) { text = String(mem.backup.layout); }
            var blob = new Blob([text], { type: 'application/json' }), url = URL.createObjectURL(blob), a = document.createElement('a');
            a.href = url; a.download = String(mem.backup.name || 'dashboard').replace(/[^a-z0-9_\-]/gi, '_') + '_previous.json';
            document.body.appendChild(a); a.click(); document.body.removeChild(a);
            URL.revokeObjectURL(url);
            if (S) { S.msg = { kind: 'info', text: 'Downloaded the previous layout. Import it from the dashboard menu (export / import).' }; renderStatus(); }
        });
    }

    function finishSaved(r, after) {
        close();
        if (after === 'edit') {
            startEditing(r, function () { toast('device', 'fa-wand-magic-sparkles', 'Dashboard created', r.name + ' (' + r.count + ' widgets) is open for editing'); });
            return;
        }
        var switched = showLayout(r);
        if (switched) toast('device', 'fa-wand-magic-sparkles', 'Dashboard created', r.name + ' (' + r.count + ' widgets)');
        else toast('device', 'fa-wand-magic-sparkles', 'Dashboard saved', r.name + ' was saved. Reload the page to open it.');
    }

    function doDownload() {
        var name = String(S.name || '').trim() || P.defaultName(S.goal, S.existing);
        getRevision().then(function (rev) {
            var text = P.buildExport(name, rev, stampedLayout());
            var blob = new Blob([text], { type: 'application/json' });
            var url = URL.createObjectURL(blob);
            var a = document.createElement('a');
            a.href = url; a.download = name.replace(/[^a-z0-9_\-]/gi, '_') + '.json';
            document.body.appendChild(a); a.click(); document.body.removeChild(a);
            URL.revokeObjectURL(url);
            if (S) { S.msg = { kind: 'info', text: 'Downloaded. Import it from the dashboard menu (export / import).' }; renderStatus(); }
        });
    }

    function onClick(e) {
        if (S && !S.busy && e.target.closest && !e.target.closest('[data-act]') && previewClick(e)) return;
        var t = e.target.closest ? e.target.closest('[data-act],[data-step]') : null;
        if (!t || !S || S.busy) return;   /* nothing but the running save reacts while a save is in progress */
        if (t.getAttribute('data-step') != null) { go(+t.getAttribute('data-step')); return; }
        var act = t.getAttribute('data-act'), v = t.getAttribute('data-v');
        if (act && act.indexOf('ed-') === 0) { if (t.getAttribute('data-off') === '1') announce(act === 'ed-undo' || act === 'ed-reset' ? 'Nothing to undo' : 'Select a widget first'); else editBar(act); return; }
        if (act === 'close') { if (P.mayClose(S)) askClose(); }
        else if (act === 'back') go(S.step - 1);
        else if (act === 'next') go(S.step + 1);
        else if (act === 'retry') loadData();
        else if (act === 'goal') { if (t.getAttribute('data-off') === '1' || P.goalAvailable(v, genData())) return; S.goal = v; S.nameTouched = false; if (!S.rpanTouched) S.roomPanel = P.defaultRoomPanel(v); render(); }
        else if (act === 'plan') {
            var all = allPlanIdx(), cur = S.plans ? S.plans.slice() : all.slice(), i = cur.indexOf(v);
            if (i >= 0) cur.splice(i, 1); else cur.push(v);
            S.plans = cur.length === all.length ? null : cur; render();
        }
        else if (act === 'wtype') { S.custom.selection = P.selectionToggleType(S.custom.selection, v, !!t.checked, S.custom.removed); render(); }
        else if (act === 'wfrom') loadPreset(v);
        else if (act === 'wundo') {
            if (S.custom.prev) { S.custom.selection = S.custom.prev; S.custom.prev = null; S.custom.ui = { q: {}, more: {}, base: {} }; S.custom.removed = {}; S.msg = { kind: 'info', text: 'Went back to your earlier selection.' }; }
            render();
        }
        else if (act === 'pick') {
            var pi = +t.getAttribute('data-i'), ent = S.custom.selection.specs[pi];
            if (!ent) return;
            var cd = P.customCandidates(genData(), ent.type).filter(function (c) { return c.key === v; })[0];
            if (!cd) return;
            var pk = ent.type === 'quick-actions' ? { kind: cd.kind, idx: cd.idx, label: cd.name } : cd.idx;
            var pu = S.custom.ui.base = S.custom.ui.base || {}, pkey = P.entryKey(ent, pi);
            if (!pu[pkey]) pu[pkey] = ent.picks.slice();   /* the order stays as it was while the list is open */
            S.custom.selection = P.selectionTogglePick(S.custom.selection, pi, pk, !!t.checked);
            refreshPick(pi, t.getAttribute('data-k'));
        }
        else if (act === 'pplan') {
            var qi = +t.getAttribute('data-i'), ent2 = S.custom.selection.specs[qi];
            if (!ent2) return;
            S.custom.selection = P.selectionTogglePick(S.custom.selection, qi, v, ent2.picks.indexOf(v) < 0);
            render();
        }
        else if (act === 'pmore') {
            var mi = +t.getAttribute('data-i'), mk = P.entryKey(S.custom.selection.specs[mi], mi);
            S.custom.ui.more[mk] = ((S.custom.ui.more[mk] | 0) + 1);
            (S.custom.ui.base = S.custom.ui.base || {})[mk] = (S.custom.selection.specs[mi] ? S.custom.selection.specs[mi].picks : []).slice();
            refreshPick(mi, null);
            var mb = root.querySelector('[data-k="ps-' + mi + '"]'); if (mb) mb.focus();
        }
        else if (act === 'unassigned') { S.unassigned = !S.unassigned; render(); }
        else if (act === 'fav') { S.favoritesOnly = !S.favoritesOnly; refreshSummary(); render(); }
        else if (act === 'period') { S.period = PERIODS.indexOf(v) >= 0 ? v : DEFAULT_PERIOD; render(); }
        else if (act === 'order') { S.order = v === 'name' ? 'name' : 'usage'; render(); }
        else if (act === 'target') { S.layoutTarget = v === 'phone' ? 'phone' : 'desktop'; render(); }
        else if (act === 'density') { S.density = v === 'dense' ? 'dense' : 'comfortable'; render(); }
        else if (act === 'rpanel') { S.roomPanel = v === 'off' || v === 'all' ? v : 'auto'; S.rpanTouched = true; render(); }
        else if (act === 'pside') { S.panelSide = v === 'left' ? 'left' : 'right'; render(); }
        else if (act === 'pwidth') { S.panelW = v === '8' ? 8 : 6; render(); }
        else if (act === 'savemode') {
            if (v === 'replace' && !P.replaceAvail(saveView()).ok) return;   /* an unavailable choice never becomes the mode */
            S.saveMode = v === 'replace' || v === 'download' ? v : 'new'; S.confirm = false; render(); }
        else if (act === 'replace') { S.confirm = true; render(); var cb = root.querySelector('[data-k="replace-cancel"]'); if (cb) cb.focus(); }
        else if (act === 'replace-cancel') { S.confirm = false; render(); var rb = root.querySelector('[data-k="replace"]'); if (rb) rb.focus(); }
        else if (act === 'replace-confirm') { S.after = v === 'edit' ? 'edit' : 'show'; doReplace(); }
        else if (act === 'undo') doUndo();
        else if (act === 'download-old') doDownloadOld();
        else if (act === 'done-close') {
            var nm = S.done && S.done.mem ? S.done.mem.name : '', ok = !!(S.done && S.done.ok);
            if (P.mayClose(S)) { close(); if (ok) toast('device', 'fa-wand-magic-sparkles', 'Dashboard replaced', nm); }
        }
        else if (act === 'prroom') { var ri = +v; if (S.batchRes && S.batchRes.rooms[ri]) { S.prSel = ri; S.result = prResult(); render(); } }
        else if (act === 'saveall') doSaveAll();
        else if (act === 'open-saved') { var sv = S.batch && S.batch.res.saved[+v]; if (sv) showLayout(sv); }
        else if (act === 'batch-close') { if (P.mayClose(S)) close(); }
        else if (act === 'save') { S.after = v === 'edit' ? 'edit' : 'show'; doSave(); }
        else if (act === 'download') doDownload();
    }
    /* Start from: a goal's layout read back as a selection (the earlier one is kept for Undo) */
    function loadPreset(t) {
        if (t && P.goalAvailable(t, genData())) return;
        var sel = { template: '', specs: [] }, n = 0, label = 'Empty';
        if (t) {
            var res = P.generate(genData(), Object.assign(genOpts(), { template: t, hero: heroOn(t), plans: null, favoritesOnly: false, selection: null, cap: P.MAX_CAP }));
            sel = P.selectionFromResult(res, t);
            n = P.customWidgetCount(sel);
            label = (P.GOALS.filter(function (g) { return g.id === t; })[0] || { label: t }).label;
        }
        S.custom.prev = S.custom.selection;
        S.custom.selection = sel;
        S.custom.ui = { q: {}, more: {}, base: {} };
        S.custom.removed = {};
        S.msg = { kind: 'info', text: t ? 'Loaded the ' + label + ' selection (' + n + ' widget' + (n === 1 ? '' : 's') + ').' : 'Started empty.' };
        render();
    }
    /* one pick list again (after a pick, a search or Show more) without touching the rest of the step: keeps the caret and the scroll */
    function refreshPick(i, focusKey) {
        var ent = S.custom.selection.specs[i];
        if (!ent || !root) return;
        var parts = P.pickParts(S, genData(), i, escUi), list = root.querySelector('#dzw-pl-' + i);
        if (list) { var top = list.scrollTop; list.innerHTML = parts.list; list.scrollTop = top; }
        var c = root.querySelector('#dzw-pc-' + i); if (c) c.innerHTML = parts.count;
        var mb = root.querySelector('[data-k="pm-' + i + '"]'); if (mb) mb.hidden = !parts.more;
        var n = root.querySelector('#dzw-pn-' + i);
        if (n) n.textContent = P.pickHeadHint(ent, ent.picks.length);
        var tot = root.querySelector('#dzw-ptotal');
        if (tot) tot.textContent = P.totalText(S.custom.selection, S.cap);
        if (focusKey) { var f = root.querySelector('[data-k="' + focusKey + '"]'); if (f && !f.disabled) f.focus(); }
        renderStatus();
    }
    function onChange(e) {
        var t = e.target;
        if (!S || !t.getAttribute) return;
        if (t.getAttribute('data-act') === 'slot') {
            S.custom.selection = P.selectionSetSlot(S.custom.selection, +t.getAttribute('data-i'), +t.getAttribute('data-j'), t.value);
            render();
            return;
        }
        var opt = t.getAttribute('data-opt');
        if (opt === 'cap') { S.cap = clamp(parseInt(t.value, 10) || P.MAX_CAP, P.MIN_CAP, P.MAX_CAP); render(); }
        else if (opt === 'hero') { S.heroByGoal[S.goal] = !!t.checked; render(); }
        else if (opt) { S[opt] = !!t.checked; render(); }
        else if (t.getAttribute('data-role')) {
            var rk = t.getAttribute('data-role'), at = S.exclude.indexOf(rk);
            if (t.checked && at >= 0) S.exclude.splice(at, 1);
            else if (!t.checked && at < 0) S.exclude.push(rk);
            render();
        }
    }
    function onInput(e) {
        if (S && e.target.id === 'dzw-name') { S.name = e.target.value; S.nameTouched = true; }
        else if (S && e.target.id === 'dzw-prefix') {
            S.prefix = e.target.value;
            var nh = root.querySelector('.dzw-names-host');
            if (nh && S.batchRes) nh.innerHTML = P.batchNamesMarkup(batchNamesNow(), escUi);
        }
        else if (S && e.target.getAttribute && e.target.getAttribute('data-act') === 'psearch') {
            var i = +e.target.getAttribute('data-i');
            var sk2 = P.entryKey(S.custom.selection.specs[i], i);
            S.custom.ui.q[sk2] = e.target.value; S.custom.ui.more[sk2] = 0;
            (S.custom.ui.base = S.custom.ui.base || {})[sk2] = (S.custom.selection.specs[i] ? S.custom.selection.specs[i].picks : []).slice();
            refreshPick(i, null);
        }
    }
    function onKey(e) {
        if (!root) return;
        e.stopPropagation();
        /* in a search box Escape clears the text first; the wizard closes on the next one */
        if (e.key === 'Escape' && e.target && e.target.getAttribute && e.target.getAttribute('data-act') === 'psearch' && e.target.value) {
            e.preventDefault(); e.target.value = ''; onInput({ target: e.target }); return;
        }
        if (editKeys(e)) return;
        if (e.key === 'Escape') { e.preventDefault(); if (P.mayClose(S)) askClose(); return; }
        if (e.key !== 'Tab') return;
        var stops = Array.prototype.filter.call(root.querySelectorAll('button, [href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])'),
            function (n) { return !n.disabled && !n.hidden; });
        if (!stops.length) return;
        var first = stops[0], last = stops[stops.length - 1];
        var inside = root.contains(document.activeElement);
        if (!inside) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }   /* focus got out: pull it back in */
        else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
    function onFocusIn(e) {
        if (!root || root.contains(e.target)) return;
        var t = root.querySelector('.dzw-title');
        if (t) t.focus();
    }

    function open() {
        if (root) return;
        S = freshState();
        var sc = ddScope(), al = sc && sc.activeLayout;
        if (al && al.id != null && String(al.id)) S.target = { id: String(al.id), name: String(al.name == null ? '' : al.name), isDefault: isTrue(al.isDefault) };
        restoreFocus = document.activeElement;
        root = el('div', 'dzw-root');
        root.setAttribute('role', 'dialog');
        root.setAttribute('aria-modal', 'true');
        root.setAttribute('aria-labelledby', 'dzw-heading');
        root.innerHTML =
            '<div class="dzw-panel">' +
              '<div class="dzw-head"><h2 class="dzw-heading" id="dzw-heading"><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i> Dashboard wizard: <span class="dzw-title" tabindex="-1"></span></h2>' +
              '<button type="button" class="dzw-x" data-act="close" aria-label="Close the wizard"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div>' +
              '<ol class="dzw-rail" aria-label="Steps"></ol>' +
              '<div class="dzw-body"></div>' +
              '<div class="dzw-status" role="status" aria-live="polite"><i class="fa-solid fa-triangle-exclamation dzw-status-icon" aria-hidden="true" hidden></i> <span class="dzw-status-text"></span></div>' +
              '<div class="dzw-sr" role="status" aria-live="polite"></div>' +
              '<div class="dzw-foot"><button type="button" class="dzw-btn dzw-btn--quiet dzw-back" data-act="back">Back</button>' +
              '<button type="button" class="dzw-btn dzw-next" data-act="next">Next</button></div>' +
            '</div>';
        root.addEventListener('click', onClick);
        root.addEventListener('change', onChange);
        root.addEventListener('input', onInput);
        root.addEventListener('pointerdown', onPointerDown);
        root.addEventListener('mousedown', function (e) { if (e.target === root && P.mayClose(S)) askClose(); });
        document.body.appendChild(root);
        document.body.classList.add('dzw-open');
        document.addEventListener('keydown', onKey, true);
        document.addEventListener('focusin', onFocusIn, true);
        document.addEventListener('visibilitychange', onVisibility);
        render();
        loadData();
        var t = root.querySelector('.dzw-title'); if (t) t.focus();
    }

    /* closing with layout edits takes a second press; true when the wizard closed */
    function askClose() {
        if (!S || editedCount() === 0 || S.discardArmed || S.done || S.saved) { close(); return true; }
        S.discardArmed = true;
        S.msg = { kind: 'info', text: 'Press Escape or Close again to discard your layout edits.' };
        renderStatus(); announce(S.msg.text);
        return false;
    }
    function close() {
        if (!root) return;
        cancelDrag(false);
        document.removeEventListener('visibilitychange', onVisibility);
        document.removeEventListener('keydown', onKey, true);
        document.removeEventListener('focusin', onFocusIn, true);
        document.body.classList.remove('dzw-open');
        if (root.parentNode) root.parentNode.removeChild(root);
        root = null; S = null;
        if (restoreFocus && restoreFocus.focus) { try { restoreFocus.focus(); } catch (e) { /* gone */ } }
        restoreFocus = null;
    }

    /* ── toolbar button ────────────────────────────────────────────── */

    function enabled() {
        var s = window.dzNightglassSettings;
        return !s || s.get('dashboardWizard') !== false;
    }
    var _obs = null, _hooked = false;
    function stopWatch() { if (_obs) { _obs.disconnect(); _obs = null; } }
    /* True when the button is in place (or intentionally absent because the setting is off). */
    function inject() {
        var tb = document.querySelector('.dd-page .dd-toolbar');
        if (!tb) return false;
        var have = tb.querySelector('.dzw-wand-btn');
        if (!enabled()) { if (have && have.parentNode) have.parentNode.removeChild(have); return true; }
        if (have) return true;
        var host = tb.querySelector('.dd-toolbar-actions') || tb;
        var b = el('button', 'btn btn-default btn-sm dzw-wand-btn',
                   '<i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i><span class="dzw-wand-label">Wizard</span>');
        b.type = 'button';
        b.title = 'Open the dashboard wizard';
        b.setAttribute('aria-label', 'Open the dashboard wizard');
        b.addEventListener('click', open);
        host.insertBefore(b, host.firstChild);
        return true;
    }
    /* The Dynamic Dashboard shares its route (#/Dashboard) with the classic dashboard, so the page is
       recognised by .dd-page. Nothing runs on other pages; no timers. If the toolbar renders after the
       page container, one observer scoped to that container waits for it and then disconnects. */
    function sync() {
        var page = document.querySelector('.dd-page');
        if (!page) { stopWatch(); return; }
        if (inject()) { stopWatch(); return; }
        if (window.MutationObserver && !_obs) {
            _obs = new MutationObserver(function () {
                if (!document.querySelector('.dd-page')) { stopWatch(); return; }
                if (inject()) stopWatch();
            });
            _obs.observe(page, { childList: true, subtree: true });
        }
    }
    function init() {
        sync();
        if (_hooked || typeof window.ngWhenAngular !== 'function') return;
        window.ngWhenAngular(function ($rootScope) {
            if (_hooked) return;
            _hooked = true;
            $rootScope.$on('$routeChangeSuccess', sync);
            $rootScope.$on('$viewContentLoaded', sync);
            sync();
        }, { name: 'dashboard-wizard', immediate: true });
    }

    window.ngDashWizard = { open: open, close: function () { if (P.mayClose(S)) close(); }, refresh: function () { try { sync(); } catch (e) { /* not on DD */ } } };

    if (typeof document !== 'undefined' && document.querySelector) {
        try { init(); } catch (e) { /* no DOM */ }
    }
}());
