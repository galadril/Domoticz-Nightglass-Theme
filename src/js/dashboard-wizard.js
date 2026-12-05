/*
 *  Nightglass - src/js/dashboard-wizard.js
 *  Dashboard wizard: generates a NEW Dynamic Dashboard (DD) from the user's
 *  devices, previews it, then saves it as a new dashboard or downloads it as
 *  import JSON. It never overwrites, deletes or copies an existing dashboard
 *  and never sets isDefault. Entry point: a wand button in .dd-toolbar.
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

    var COLS = 24;
    var ROW_HEIGHT = 60;
    var HIDDEN_PLAN = '$Hidden Devices';
    var ROOM_CAP = 12;
    var DEFAULT_CAP = 48, MIN_CAP = 24, MAX_CAP = 48;   /* MAX_CAP is a hard maximum for the whole dashboard */

    var GOALS = [
        { id: 'overview', label: 'Overview', icon: 'fa-table-columns',
          desc: 'Everything, grouped by room, with a hero row of clock, outdoor temperature, power and thermostat.' },
        { id: 'lights', label: 'Lights per room', icon: 'fa-lightbulb',
          desc: 'Lights, dimmers and scenes, room by room.' },
        { id: 'energy', label: 'Energy', icon: 'fa-bolt',
          desc: 'Power, gas and kWh meters, plus the energy dashboard.' },
        { id: 'climate', label: 'Climate', icon: 'fa-temperature-half',
          desc: 'Thermostats, temperature and weather sensors by room.' }
    ];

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
        'energy-weather':   { minW: 2, maxW: 4, minH: 2, maxH: 3 }
    };

    var RANK = { dimmer: 10, color: 10, selector: 11, blinds: 11, scene: 12, light: 15, trigger: 16,
                 combo: 20, setpoint: 21, temp: 22, baro: 23, weather: 24,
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
        return (a.rank - b.rank) || String(a.name).localeCompare(String(b.name)) ||
               cmpIdx(a.idx, b.idx) || (a.kind < b.kind ? -1 : (a.kind > b.kind ? 1 : 0));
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
       gauge and stat-counter have no deviceFilter: any device. */
    var DD_FILTER = {
        kwh: function (d) {
            var t = String(d.Type || ''), st = String(d.SubType || '');
            return (t === 'General' && st === 'kWh') || (t.indexOf('Meter') >= 0 && (d.SwitchTypeVal === 0 || d.SwitchTypeVal === 4));
        },
        gas: function (d) { return String(d.Type || '').indexOf('Meter') >= 0 && d.SwitchTypeVal === 1; },
        p1: function (d) { return d.Type === 'P1 Smart Meter'; },
        text: function (d) { return String(d.SubType || '') === 'Text'; },
        counter: function (d) {
            var t = String(d.Type || ''), st = String(d.SubType || '');
            return t.indexOf('Meter') >= 0 || t === 'Cube Electric' ||
                   (t === 'General' && (st === 'kWh' || st === 'Counter Incremental' || st === 'Managed Counter'));
        }
    };

    function classify(d) {
        d = d || {};
        var type = String(d.Type || ''), sub = String(d.SubType || ''), sw = String(d.SwitchType || '');
        var idx = String(d.idx);
        var out = { widget: 'dz-device', role: 'other', h: 3, compact: false, wide: false, config: { deviceIdx: idx } };
        if (/^(Group|Scene)$/i.test(type)) {
            out.widget = 'dz-scene'; out.role = 'scene'; out.config = { sceneIdx: idx };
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
            out.role = 'meter';
        } else if (type === 'Setpoint' || sub === 'SetPoint') {
            out.widget = 'setpoint'; out.role = 'setpoint';
        } else if (type === 'Baro' || sub === 'Barometer') {
            out.widget = 'baro'; out.role = 'baro';
        } else if (/^Temp/.test(type) || /^Humidity/.test(type) || type === 'Heating') {
            out.role = 'temp';
        } else if (/^(Wind|Rain|UV|Lux)$/.test(type) || /^(Visibility|Solar Radiation)$/.test(sub)) {
            out.role = 'weather';
        } else if (type === 'Color Switch') {
            out.role = 'color';
        } else if (type === 'General' && /^(Text|Alert)$/.test(sub)) {
            out.role = 'text'; out.wide = true; out.h = 2;
        } else if (sw) {
            if (sw === 'Dimmer') out.role = 'dimmer';
            else if (sw === 'Selector') out.role = 'selector';
            else if (/Blind|Venetian|Curtain|Shutter/i.test(sw)) out.role = 'blinds';
            else if (ON_OFF_LIKE.test(sw)) {
                out.role = TRIGGER_LIKE.test(sw) ? 'trigger' : 'light';
                out.compact = true; out.h = 2;
            }
        }
        return out;
    }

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
        return {
            template: ['overview', 'lights', 'energy', 'climate'].indexOf(opts.template) >= 0 ? opts.template : 'overview',
            density: opts.density === 'dense' ? 'dense' : 'comfortable',
            compact: opts.compact !== false,
            headers: opts.headers !== false,
            hero: opts.hero !== false,
            cap: clamp(cap, MIN_CAP, MAX_CAP),
            plans: Array.isArray(opts.plans) ? opts.plans.map(String) : null,
            unassigned: opts.unassigned !== false,
            favoritesOnly: !!opts.favoritesOnly,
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
                         fav: +d.Favorite === 1, widget: c.widget, role: c.role, compact: c.compact,
                         wide: c.wide, h: c.h, config: c.config });
        });
        return { plans: plans, planById: planById, items: items, skipped: skipped };
    }

    function rankOf(it) {
        if (it.compact) return RANK_COMPACT;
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

    /* ── packing ───────────────────────────────────────────────────── */

    /* Fill rows left to right while the sum of the minimum widths fits, then
       hand the leftover out round-robin up to each item's maxW. Any gap that
       cannot be filled stays at the right end of the row. */
    function packRows(items) {
        var rows = [], i = 0;
        while (i < items.length) {
            var row = [], sum = 0;
            while (i < items.length && (!row.length || sum + items[i].minW <= COLS)) {
                items[i].w = items[i].minW;
                sum += items[i].minW;
                row.push(items[i]);
                i++;
            }
            var left = COLS - sum, grew = true;
            while (left > 0 && grew) {
                grew = false;
                for (var k = 0; k < row.length && left > 0; k++) {
                    if (row[k].w < row[k].maxW) { row[k].w++; left--; grew = true; }
                }
            }
            rows.push(row);
        }
        return rows;
    }

    function rowHeight(row, desired) {
        var minOfMax = 1e9, maxOfMin = 1;
        row.forEach(function (it) {
            minOfMax = Math.min(minOfMax, it.limits.maxH);
            maxOfMin = Math.max(maxOfMin, it.limits.minH);
        });
        return Math.max(maxOfMin, Math.min(desired, minOfMax));
    }

    function specify(it, o, registry) {
        var L = limitsFor(it.widget, it.compact, registry);
        var comfy = o.density !== 'dense';
        var pref, h;
        it.limits = L;
        it.rowClass = 'std';
        if (it.compact) {
            it.rowClass = 'compact'; pref = L.minW; h = 2;
        } else if (it.wide) {
            it.rowClass = 'wide'; pref = comfy ? 12 : 8; h = 2;
        } else if (it.widget === 'energy-dashboard') {
            it.rowClass = 'full'; pref = COLS; h = 6;
        } else if (it.widget === 'dz-room') {
            it.rowClass = 'room'; pref = 12; h = comfy ? 8 : 6;
        } else {
            pref = comfy ? 6 : 4; h = comfy ? 3 : 2;
        }
        it.minW = clamp(pref, L.minW, L.maxW);
        it.maxW = it.compact ? it.minW : L.maxW;
        it.hDesired = h;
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
    function isCustomSensor(d) { return d.Type === 'General' && d.SubType === 'Custom Sensor'; }
    function always() { return true; }

    var RE_BATT = /batt|accu|soc/i, RE_EV = /\bev\b|laad|charg|wallbox/i,
        RE_HP = /heat ?pump|warmtepomp|\bhp\d?\b|cop/i, RE_COP = /\bcop\b/i,
        RE_WATER = /water|wasser|\beau\b/i, RE_OUTSIDE = /buiten|outdoor|outside|garden|tuin/i;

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

    /* Energy template: sections of rows, built from the resolved roles. Returns
       [{ key, title, items, groups }]; groups are packed one block at a time. */
    function buildEnergy(pool, o, registry, esettings, skipped) {
        var devItems = pool.filter(function (it) { return it.kind === 'device'; });
        var itemOf = {};
        devItems.forEach(function (it) { itemOf[it.idx] = it; });
        var res = resolveEnergyRoles(devItems.map(function (it) { return it.dev; }), esettings, o.energyExclude);
        var by = res.by, placed = {}, rank = 0, secs = [];
        res.list.forEach(function (r) {
            placed[r.idx] = 1;   /* a role's device is never offered again, also when the role is left out */
            if (r.excluded) skipped.push({ idx: r.idx, name: r.name, reason: 'Left out (' + r.label + ')' });
        });
        function live(key) { return by[key] && !by[key].excluded ? by[key] : null; }
        function fromSettings(key) { var r = live(key); return r && r.source === 'settings' ? r : null; }
        function has(t) { return hasType(t, registry); }

        function mk(widget, role, r, config, h, extra) {
            var base = r ? itemOf[r.idx] : null;
            var it = { kind: base ? 'device' : 'synthetic', idx: base ? base.idx : '', name: base ? base.name : (extra && extra.name) || widget,
                       dev: base ? base.dev : null, plans: [], fav: base ? base.fav : false, widget: widget, role: role,
                       compact: false, wide: false, h: h, config: config, rank: rank++, section: 'energy', hDesired: h };
            it.limits = limitsFor(widget, false, registry);
            return it;
        }
        function size(it, pref) {
            var L = it.limits;
            it.minW = clamp(pref, L.minW, L.maxW);
            it.maxW = L.maxW;
        }
        /* n items over rows of at most perRow, as even as possible; each starts at its share of 24 and packRows widens */
        function rowsOf(items, perRow) {
            var n = items.length, groups = [];
            if (!n) return groups;
            var k = Math.ceil(n / perRow), at = 0;
            for (var g = 0; g < k; g++) {
                var cnt = Math.floor(n / k) + (g < n % k ? 1 : 0), grp = items.slice(at, at + cnt);
                at += cnt;
                grp.forEach(function (it) { size(it, Math.floor(COLS / grp.length)); });
                groups.push(grp);
            }
            return groups;
        }
        /* first widget type the registry knows */
        function pick(role, r, types, mkConfig, h) {
            for (var i = 0; i < types.length; i++) if (has(types[i])) return mk(types[i], role, r, mkConfig(types[i]), h);
            return null;
        }
        function tile(role, r, h) {
            return mk('dz-device', role, r, { deviceIdx: r.idx }, h || 3);
        }
        function statOr(role, r, label, graph) {
            return pick(role, r, ['stat-counter', 'dz-device'], function (t) {
                return t === 'stat-counter' ? { deviceIdx: r.idx, label: label, showGraph: !!graph } : { deviceIdx: r.idx };
            }, 3);
        }
        function section(key, title, groups) {
            groups = groups.filter(function (g) { return g.length; });
            var items = [];
            groups.forEach(function (g) { g.forEach(function (it) { items.push(it); }); });
            items.forEach(function (it) { it.section = key; });
            if (items.length) secs.push({ key: key, title: title, items: items, groups: groups });
        }

        /* Top: the Energy Dashboard widget (it reads ESettings itself), then self-sufficiency, battery, SoC gauge */
        var top = [];
        var cfg = res.list.filter(function (r) { return r.source === 'settings' && !r.excluded; });
        if (cfg.length && has('energy-dashboard')) {
            var any = function (keys) { return keys.some(function (k) { return fromSettings(k); }); };
            var dash = mk('energy-dashboard', 'dash', null, {
                showWeather: !!fromSettings('outside'), showSolar: !!fromSettings('solar'), showGas: !!fromSettings('gas'),
                showHouse: !!fromSettings('p1'), showWater: !!fromSettings('water'), showBattery: any(BATTERY_KEYS),
                showBalance: !!(fromSettings('p1') || fromSettings('solar')), refreshInterval: 60
            }, 5, { name: 'Energy dashboard' });
            size(dash, COLS);
            top.push([dash]);
        }
        var row = [];
        if (fromSettings('p1') && fromSettings('solar') && has('self-sufficiency')) {
            row.push(mk('self-sufficiency', 'balance', null, { showGauge: true }, 3, { name: 'Self-sufficiency' }));
        }
        if (BATTERY_KEYS.some(function (k) { return fromSettings(k); }) && has('battery-status')) {
            row.push(mk('battery-status', 'battery', null, { useEnergyDashboard: true }, 3, { name: 'Battery' }));
        }
        var soc = live('batSoc');
        if (soc) {
            var g = pick('battery', soc, ['gauge', 'stat-counter', 'dz-device'], function (t) {
                if (t === 'gauge') return { deviceIdx: soc.idx, title: 'Battery charge', min: 0, max: 100, unit: '%',
                    ranges: [{ from: 0, to: 20, color: '#df2d3a' }, { from: 20, to: 50, color: '#ffb300' }, { from: 50, to: 100, color: '#66bb6a' }] };
                return t === 'stat-counter' ? { deviceIdx: soc.idx, label: 'Battery charge', showGraph: false } : { deviceIdx: soc.idx };
            }, 3);
            if (g) row.push(g);
        }
        rowsOf(row, 4).forEach(function (grp) { top.push(grp); });
        section('energy-top', 'Energy overview', top);

        /* Now */
        var now = [], p1 = live('p1'), solar = live('solar'), gas = live('gas'), water = live('water');
        if (p1) {
            var it1 = null;
            if (isP1Energy(p1.dev) && DD_FILTER.p1(p1.dev) && has('p1-electricity')) it1 = mk('p1-electricity', 'p1', p1, { deviceIdx: p1.idx, showPrice: true }, 3);
            else if (isKwhMeter(p1.dev) && DD_FILTER.kwh(p1.dev) && has('kwh-summary')) it1 = mk('kwh-summary', 'p1', p1, { deviceIdx: p1.idx, colorToken: energyKwhToken(p1.name) }, 3);
            else it1 = statOr('p1', p1, 'Grid', false);
            if (it1) now.push(it1);
        }
        if (solar) {
            var it2 = DD_FILTER.kwh(solar.dev) && has('kwh-summary') ? mk('kwh-summary', 'solar', solar, { deviceIdx: solar.idx, colorToken: 'solar' }, 3) : statOr('solar', solar, 'Solar', false);
            if (it2) now.push(it2);
        }
        if (gas) {
            var it3 = DD_FILTER.gas(gas.dev) && has('gas-summary') ? mk('gas-summary', 'gas', gas, { deviceIdx: gas.idx }, 3) : statOr('gas', gas, 'Gas', false);
            if (it3) now.push(it3);
        }
        if (water) {
            var it4 = statOr('water', water, 'Water', false);
            if (it4) now.push(it4);
        }
        devItems.filter(function (it) { return it.dev.SubType === 'Waterflow' && !placed[it.idx]; }).forEach(function (it) {
            if (has('dz-device')) { now.push(mk('dz-device', 'waterflow', { idx: it.idx }, { deviceIdx: it.idx }, 3)); placed[it.idx] = 1; }
        });
        now.forEach(function (it) { if (it.idx) placed[it.idx] = 1; });
        section('energy-now', 'Now', rowsOf(now, 4));

        /* Consumers */
        var cons = [], batW = live('batWatt');
        if (batW) { var c0 = statOr('battery', batW, 'Battery power', true); if (c0) cons.push(c0); }
        res.extras.forEach(function (r) {
            if (r.excluded) return;
            var c = statOr(r.key === 'ev' || r.label === 'EV charging' ? 'ev' : (r.label === 'Heat pump' ? 'heatpump' : 'extra'), r,
                           r.label === 'Other' ? r.name : r.label, true);
            if (c) cons.push(c);
        });
        var cop = live('cop');
        if (cop) {
            var c1 = pick('cop', cop, ['gauge', 'stat-counter', 'dz-device'], function (t) {
                if (t === 'gauge') return { deviceIdx: cop.idx, title: 'Heat pump COP', min: 0, max: 8, unit: '' };
                return t === 'stat-counter' ? { deviceIdx: cop.idx, label: 'Heat pump COP', showGraph: true } : { deviceIdx: cop.idx };
            }, 3);
            if (c1) cons.push(c1);
        }
        if (fromSettings('gas') && fromSettings('outside') && has('energy-weather')) {
            cons.push(mk('energy-weather', 'weather', null, { mode: 'heat' }, 3, { name: 'Energy weather' }));
        }
        var consGroups = rowsOf(cons, 4);
        var txt = live('text');
        if (txt) {
            var ct = pick('text', txt, DD_FILTER.text(txt.dev) ? ['text-sensor', 'dz-device'] : ['dz-device'], function (t) {
                return t === 'text-sensor' ? { deviceIdx: txt.idx, showTitle: true } : { deviceIdx: txt.idx };
            }, 2);
            if (ct) { size(ct, COLS); consGroups.push([ct]); }
        }
        [batW, cop, txt].forEach(function (r) { if (r) placed[r.idx] = 1; });
        section('energy-consumers', 'Consumers', consGroups);

        /* Trends: one chart per main meter, two to a row */
        var charts = [];
        if (has('energy-chart')) {
            [['p1', p1, 'day', 'Grid, today'], ['solar', solar, 'day', 'Solar, today'],
             ['gas', gas, 'week', 'Gas, last 7 days'], ['water', water, 'week', 'Water, last 7 days']].forEach(function (c) {
                if (!c[1] || !DD_FILTER.counter(c[1].dev)) return;   /* the chart's picker only lists counters */
                var ch = mk('energy-chart', 'chart', c[1], { deviceIdx: c[1].idx, chartType: c[2], title: c[3] }, 4);
                charts.push(ch);
            });
        }
        section('energy-trends', 'Trends', rowsOf(charts, 2).map(function (grp) {
            grp.forEach(function (it) { size(it, 12); });
            return grp;
        }));

        /* Remaining energy-like devices nobody took */
        var rest = devItems.filter(function (it) {
            return !placed[it.idx] && /^(p1|gas|kwh|meter)$/.test(it.role);
        }).sort(cmpItems).map(function (it) { return tile('meter', { idx: it.idx }, 3); });
        section('energy-more', 'Other energy devices', rowsOf(rest, 4));

        return secs;
    }

    /* ── generator ─────────────────────────────────────────────────── */

    function generate(data, opts) {
        data = data || {};
        var o = normaliseOpts(opts);
        var registry = data.registry || null;
        var prep = prepare(data, o);
        var planById = prep.planById;
        var skipped = prep.skipped.slice();
        var pool = prep.items.filter(function (it) { return !o.favoritesOnly || it.fav; });
        var energy = o.template === 'energy';
        var energySecs = null;

        if (!energy) {
            pool = pool.filter(function (it) { it.section = sectionOf(it, o); return it.section !== null; });
        } else {
            pool.forEach(function (it) { it.section = 'energy'; });
        }

        /* combo-thermostat: a setpoint with exactly one plain Temp sensor in a shared room */
        if (!energy && o.template !== 'lights' && hasType('combo-thermostat', registry)) {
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
        pool.forEach(function (it) { it.rank = rankOf(it); });

        /* hero row (overview only) */
        var hero = [];
        if (o.template === 'overview' && o.hero) {
            var OUT = /buiten|outdoor|outside|garden|tuin|exterieur|aussen|außen|dehors/i;
            var sorted = pool.slice().sort(cmpItems);
            var outdoor = sorted.filter(function (it) {
                return (it.role === 'temp' || it.role === 'weather') && it.widget === 'dz-device' &&
                    (OUT.test(it.name) || it.plans.some(function (p) { return OUT.test(planById[p].name); }));
            })[0];
            var p1 = sorted.filter(function (it) { return it.role === 'p1'; })[0];
            var combo = sorted.filter(function (it) { return it.role === 'combo'; })
                .sort(function (a, b) {
                    var pa = a.plans.length ? planById[a.plans[0]].rank : 1e9, pb = b.plans.length ? planById[b.plans[0]].rank : 1e9;
                    return (pa - pb) || cmpItems(a, b);
                })[0];
            var clockOk = hasType('clock', registry);
            var found = (clockOk ? 1 : 0) + (outdoor ? 1 : 0) + (p1 ? 1 : 0) + (combo ? 1 : 0);
            if (found >= 2) {
                if (clockOk) hero.push({ kind: 'synthetic', idx: '', name: 'Clock', widget: 'clock', role: 'clock', config: {}, hero: 'clock' });
                [outdoor, p1, combo].forEach(function (it) { if (it) { it.hero = 'item'; hero.push(it); } });
                pool = pool.filter(function (it) { return !it.hero; });
            }
        }

        /* template filter */
        var ROLES = {
            lights: { light: 1, dimmer: 1, color: 1, scene: 1 },
            climate: { setpoint: 1, combo: 1, temp: 1, weather: 1, baro: 1 }
        }[o.template];
        if (ROLES) pool = pool.filter(function (it) { return ROLES[it.role]; });
        if (energy) {
            energySecs = buildEnergy(pool, o, registry, data.energySettings, skipped);
            pool = [];
            energySecs.forEach(function (s) { s.items.forEach(function (it) { pool.push(it); }); });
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

        /* sections */
        var sections = [], bySec = {};
        pool.forEach(function (it) {
            (bySec[it.section] = bySec[it.section] || []).push(it);
        });
        if (energy) {
            energySecs.forEach(function (s) {
                var keep = s.items.filter(function (it) { return pool.indexOf(it) >= 0; });
                if (keep.length) sections.push({ key: s.key, title: s.title, items: keep, groups: s.groups, energy: true });
            });
        } else {
            prep.plans.forEach(function (p) {
                if (bySec[p.idx]) sections.push({ key: p.idx, title: headerText(p.name, 'Room'), planName: p.name, items: bySec[p.idx] });
            });
            if (bySec.unassigned) sections.push({ key: 'unassigned', title: 'Unassigned', items: bySec.unassigned });
        }
        /* Every section holds at most ROOM_CAP items. A room over the cap collapses into one
           dz-room widget (its items go to inRoomWidget: they are still shown); any other
           section (Unassigned, Energy, or a room when dz-room is unknown) is trimmed and the
           rest is reported as not placed. */
        var inRoom = [];
        sections.forEach(function (s) {
            s.items.sort(cmpItems);
            if (s.items.length <= ROOM_CAP) return;
            if (s.key !== 'unassigned' && !s.energy && hasType('dz-room', registry)) {
                s.items.forEach(function (it) {
                    inRoom.push({ idx: it.idx, name: it.name, kind: it.kind, section: s.key, room: s.planName || s.title });
                });
                s.items = [{ kind: 'synthetic', idx: s.key, name: s.planName || s.title, widget: 'dz-room', role: 'room',
                             config: { planIdx: s.key }, rank: RANK.room, section: s.key }];
            } else {
                s.items.slice(ROOM_CAP).forEach(function (it) {
                    skipped.push({ idx: it.idx, name: it.name, reason: 'Over the section limit (' + ROOM_CAP + ')' });
                });
                s.items = s.items.slice(0, ROOM_CAP);
            }
        });

        /* headers (text-note) */
        var headerOk = o.headers && hasType('text-note', registry);
        if (o.headers && !headerOk) {
            skipped.push({ idx: '', name: 'Section headers', reason: 'Widget type "text-note" is not available' });
        }

        /* widget cap */
        var budget = o.cap;
        hero.slice(budget).forEach(function (it) {
            skipped.push({ idx: it.idx, name: it.name, reason: 'Over the widget limit (' + o.cap + ')' });
        });
        hero = hero.slice(0, budget); budget -= hero.length;
        sections.forEach(function (s) {
            var keep = [];
            s.items.forEach(function (it) {
                var need = (!keep.length && headerOk) ? 2 : 1;
                if (budget >= need) { keep.push(it); budget -= need; }
                else if (it.widget === 'dz-room') {
                    /* the room widget did not fit: what it would have shown is not placed after all */
                    inRoom = inRoom.filter(function (e) {
                        if (e.section !== it.section) return true;
                        skipped.push({ idx: e.idx, name: e.name, reason: 'Over the widget limit (' + o.cap + ')' });
                        return false;
                    });
                }
                else skipped.push({ idx: it.idx, name: it.name, reason: 'Over the widget limit (' + o.cap + ')' });
            });
            s.items = keep;
        });
        sections = sections.filter(function (s) { return s.items.length; });

        /* pack and emit */
        var widgets = [], placed = [], labels = {}, usedIds = {}, y = 0, ordinal = 0;
        function emit(it, x, w, h, secKey) {
            var id = makeId([o.template, secKey, it.widget, it.idx, ordinal++], usedIds);
            var cfg = it.config;
            if (it.compact && it.widget === 'dz-device') { cfg = {}; Object.keys(it.config).forEach(function (k) { cfg[k] = it.config[k]; }); cfg.compact = true; }
            widgets.push({ id: id, type: it.widget, x: x, y: y, w: w, h: h, config: cfg });
            placed.push({ id: id, type: it.widget, idx: it.idx, name: it.name, role: it.role,
                          kind: it.kind, section: secKey, compact: !!it.compact });
        }
        function emitRows(rows, secKey, forcedH) {
            rows.forEach(function (row) {
                var h = rowHeight(row, forcedH || row[0].hDesired);
                var x = 0;
                row.forEach(function (it) { emit(it, x, it.w, h, secKey); x += it.w; });
                y += h;
            });
        }
        function runs(items) {
            var out = [], cur = null;
            items.forEach(function (it) {
                if (!cur || cur.cls !== it.rowClass || it.rowClass === 'full') { cur = { cls: it.rowClass, items: [] }; out.push(cur); }
                cur.items.push(it);
            });
            return out;
        }
        if (hero.length) {
            hero.forEach(function (it) {
                specify(it, o, registry);
                it.minW = clamp(it.hero === 'clock' ? 4 : 6, it.limits.minW, it.limits.maxW);
                it.maxW = it.hero === 'clock' ? it.minW : it.limits.maxW;
                it.hDesired = 3;
                it.rowClass = 'hero';
            });
            emitRows(packRows(hero), 'hero');
        }
        sections.forEach(function (s) {
            if (headerOk) {
                var HL = limitsFor('text-note', false, registry);
                var hh = clamp(1, HL.minH, HL.maxH), hw = Math.min(COLS, HL.maxW);
                var hid = makeId([o.template, s.key, 'text-note', 'header', ordinal++], usedIds);
                widgets.push({ id: hid, type: 'text-note', x: 0, y: y, w: hw, h: hh,
                               config: { content: esc(s.title), fontSize: 16, textAlign: 'left' } });
                labels[hid] = s.title;
                y += hh;
            }
            if (s.energy) {
                /* sizes were set by buildEnergy; one packed block per group, whatever survived the caps */
                s.groups.forEach(function (g) {
                    var rest = g.filter(function (it) { return s.items.indexOf(it) >= 0; });
                    if (rest.length) emitRows(packRows(rest), s.key);
                });
                return;
            }
            s.items.forEach(function (it) { specify(it, o, registry); });
            runs(s.items).forEach(function (r) {
                if (r.cls === 'full') r.items.forEach(function (it) { emitRows(packRows([it]), s.key); });
                else emitRows(packRows(r.items), s.key);
            });
        });

        function byName(a, b) { return String(a.name).localeCompare(String(b.name)) || cmpIdx(a.idx, b.idx); }
        skipped.sort(byName); inRoom.sort(byName);
        return {
            layout: { version: 2, columns: COLS, rowHeight: ROW_HEIGHT, margin: 8, animate: true, widgets: widgets },
            placed: placed, skipped: skipped, inRoomWidget: inRoom, labels: labels,
            sections: sections.map(function (s) { return { key: s.key, title: s.title, count: s.items.length }; })
        };
    }

    /* ── export / preview ──────────────────────────────────────────── */

    function buildExport(name, revision, layout) {
        return JSON.stringify({ name: name, domoticzRevision: revision || 0, layout: layout }, null, 2);
    }

    var ROLE_ICON = { light: 'fa-lightbulb', dimmer: 'fa-lightbulb', color: 'fa-palette', selector: 'fa-list',
        blinds: 'fa-window-maximize', scene: 'fa-film', combo: 'fa-temperature-half', setpoint: 'fa-temperature-half',
        temp: 'fa-temperature-half', baro: 'fa-gauge', weather: 'fa-cloud-sun', p1: 'fa-bolt', gas: 'fa-fire',
        kwh: 'fa-plug', text: 'fa-font', solar: 'fa-sun', water: 'fa-droplet', battery: 'fa-battery-half', ev: 'fa-charging-station',
        heatpump: 'fa-fan', chart: 'fa-chart-column', cop: 'fa-gauge', trigger: 'fa-toggle-on', room: 'fa-door-open', dash: 'fa-bolt', clock: 'fa-clock' };

    /* h.esc escapes, h.icon(placedEntry) returns a Font Awesome class string */
    function previewHtml(res, h) {
        h = h || {};
        var E = h.esc || esc;
        var meta = {};
        res.placed.forEach(function (p) { meta[p.id] = p; });
        return res.layout.widgets.map(function (w) {
            var pos = 'grid-column:' + ((w.x | 0) + 1) + ' / span ' + (w.w | 0) + ';grid-row:' + ((w.y | 0) + 1) + ' / span ' + (w.h | 0);
            var p = meta[w.id];
            if (!p) {
                return '<div class="dzw-mini dzw-mini--head" style="' + pos + '"><span class="dzw-mini-name">' +
                       E(res.labels[w.id] || '') + '</span></div>';
            }
            var icon = (h.icon && h.icon(p)) || ('fa-solid ' + (ROLE_ICON[p.role] || 'fa-cube'));
            return '<div class="dzw-mini' + (w.w < 4 ? ' dzw-mini--narrow' : '') + '" style="' + pos + '" title="' +
                   E(p.name + ' (' + p.type + ')') + '"><i class="' + E(icon) + '" aria-hidden="true"></i>' +
                   '<span class="dzw-mini-name">' + E(p.name) + '</span>' +
                   '<span class="dzw-mini-type">' + E(p.type) + '</span></div>';
        }).join('');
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
       One create only: no delete, no copy, no overwrite, no retry. */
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
        readback_failed: 'The dashboard was saved, but it could not be read back to verify it. Open it from the dashboard list and check it.'
    };

    /* Text for a failed save. When the dashboard was already created (read-back failed
       or did not match) it names the new dashboard, so a retry does not create a duplicate. */
    function failureText(r, name) {
        var t = MESSAGES[r.reason] || 'Saving failed.';
        if (r.reason === 'refused' && r.detail) t += ' (' + r.detail + ')';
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

    var P = {
        COLS: COLS, MIN_CAP: MIN_CAP, MAX_CAP: MAX_CAP, ROW_HEIGHT: ROW_HEIGHT, ROOM_CAP: ROOM_CAP, GOALS: GOALS, FALLBACK_LIMITS: FALLBACK_LIMITS,
        MESSAGES: MESSAGES, resolveEnergyRoles: resolveEnergyRoles, energyRoles: energyRoles, isUnsetId: isUnsetId,
        classify: classify, generate: generate, summarize: summarize, limitsFor: limitsFor, scaleW: scaleW,
        uniqueName: uniqueName, defaultName: defaultName, headerText: headerText, makeId: makeId, fnv1a: fnv1a,
        buildExport: buildExport, previewHtml: previewHtml, saveFlow: saveFlow, classifyError: classifyError,
        guessKwhToken: guessKwhToken, energyKwhToken: energyKwhToken, DD_FILTER: DD_FILTER, energyLoadState: energyLoadState, pruneExclude: pruneExclude, energyRolesMarkup: energyRolesMarkup, failureText: failureText, revisionFrom: revisionFrom, mayClose: mayClose,
        reasonOf: reasonOf
    };
    window._ngDashWizardPure = P;
    /* browser-side pieces, exposed so tests can drive them with a stubbed fetch / ngApiMutate */
    P.io = { getResult: getResult, getJson: getJson, makeEnv: makeEnv, getRevision: getRevision };

    /* ══ UI (browser only) ═════════════════════════════════════════════ */

    var STEPS = [
        { id: 'goal', label: 'Goal', icon: 'fa-bullseye' },
        { id: 'rooms', label: 'Rooms', icon: 'fa-door-open' },
        { id: 'options', label: 'Options', icon: 'fa-sliders' },
        { id: 'preview', label: 'Preview', icon: 'fa-eye' },
        { id: 'save', label: 'Save', icon: 'fa-floppy-disk' }
    ];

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
        return fetch(window.ngApiUrl ? window.ngApiUrl(query) : 'json.htm?' + query,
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
    /* The only write: savedashboardlayout, a new id, isDefault 'false', through the theme's POST helper. */
    function makeEnv() {
        return {
            listLayouts: listExisting,
            newId: newId,
            saveLayout: function (meta, layout) {
                if (typeof window.ngApiMutate !== 'function') {
                    return Promise.reject({ error: 'no_helper', message: 'ngApiMutate is not available' });
                }
                return Promise.resolve(window.ngApiMutate({ type: 'command', param: 'savedashboardlayout', id: meta.id, name: meta.name,
                                                            isDefault: 'false', layout: JSON.stringify(layout) }))
                    .then(function (d) { if (d && d.status === 'OK') return d; throw d || {}; });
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
        return { step: 0, reached: 0, load: 'loading', data: null, registry: null, summary: null,
                 goal: 'overview', plans: null, unassigned: true, favoritesOnly: false,
                 density: 'comfortable', compact: true, headers: true, hero: true, cap: 48, energySettings: null, exclude: [],
                 result: null, name: '', nameTouched: false, existing: [], busy: false, msg: null };
    }
    function genOpts() {
        return { template: S.goal, density: S.density, compact: S.compact, headers: S.headers, hero: S.hero,
                 cap: S.cap, plans: S.plans, unassigned: S.unassigned, favoritesOnly: S.favoritesOnly,
                 energyExclude: S.exclude };
    }
    function summaryOpts() { return { favoritesOnly: S.favoritesOnly }; }
    function genData() {
        return { devices: S.data.devices, scenes: S.data.scenes, plans: S.data.plans, registry: S.registry, energySettings: S.energySettings };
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
            /* Setup > Settings > Energy Dashboard; read-only. A failed read is told apart from empty settings */
            getJson('type=command&param=getenergydashboarddevices').then(function (d) {
                return P.energyLoadState(d, false);
            }, function () { return P.energyLoadState(null, true); })
        ]).then(function (r) {
            if (!S) return;
            S.data = { devices: r[0], scenes: r[1], plans: r[2] };
            S.energySettings = r[3].settings;
            S.energyState = r[3].state;
            S.registry = getService('widgetRegistry');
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

    function stepGoal() {
        return '<p class="dzw-lead">What should the new dashboard be for? Nothing is saved until the last step, and an existing dashboard is never changed.</p>' +
            '<div class="dzw-goals" role="group" aria-label="Goal">' + P.GOALS.map(function (g) {
                var on = g.id === S.goal;
                return '<button type="button" aria-pressed="' + on + '" class="dzw-goal' + (on ? ' dzw-goal--on' : '') +
                       '" data-act="goal" data-v="' + escUi(g.id) + '" data-k="goal-' + escUi(g.id) + '"><i class="fa-solid ' + g.icon + '" aria-hidden="true"></i>' +
                       '<span class="dzw-goal-name">' + escUi(g.label) + '</span><span class="dzw-goal-desc">' + escUi(g.desc) + '</span></button>';
            }).join('') + '</div>';
    }

    function stepRooms() {
        var sm = S.summary, h = '';
        h += '<p class="dzw-lead">' + (S.goal === 'energy'
            ? 'The energy dashboard uses all your meters, whatever room they are in.'
            : 'Pick the rooms (plans) to include. Devices are grouped by their first selected room.') + '</p>';
        if (S.goal !== 'energy') {
            h += '<div class="dzw-chips" role="group" aria-label="Rooms">' + sm.plans.map(function (p) {
                return chip('data-act="plan" data-v="' + escUi(p.idx) + '" data-k="plan-' + escUi(p.idx) + '"', planOn(p.idx),
                            escUi(p.name) + ' <span class="dzw-chip-n">' + (+p.count | 0) + '</span>');
            }).join('') + chip('data-act="unassigned" data-k="unassigned"', S.unassigned,
                'Unassigned <span class="dzw-chip-n">' + (+sm.unassigned | 0) + '</span>') + '</div>';
        }
        h += '<div class="dzw-chips">' + chip('data-act="fav" data-k="fav"', S.favoritesOnly,
            '<i class="fa-solid fa-star" aria-hidden="true"></i> Favourites only') + '</div>';
        return h;
    }

    /* Energy goal: which device each role got, with a checkbox per role to leave it out.
       Pure (no state), so the tests can render it; opt-outs for roles not in the list are kept in S.exclude
       and simply ignored while the role is absent. */
    function energyRolesMarkup(res, energyState, esc) {
        var h = '<div class="dzw-field"><span class="dzw-label" id="dzw-roles">Using your Energy Dashboard settings</span>';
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
        return P.energyRolesMarkup(res, S.energyState, escUi);
    }

    function stepOptions() {
        function check(key, label, on, disabled) {
            return '<label class="dzw-check"><input type="checkbox" data-opt="' + key + '" data-k="opt-' + key + '"' + (on ? ' checked' : '') +
                   (disabled ? ' disabled' : '') + '> <span>' + label + '</span></label>';
        }
        var h = '<div class="dzw-field"><span class="dzw-label" id="dzw-dens">Density</span><div class="dzw-chips" role="group" aria-labelledby="dzw-dens">' +
            chip('data-act="density" data-v="comfortable" data-k="dens-c"', S.density === 'comfortable', 'Comfortable') +
            chip('data-act="density" data-v="dense" data-k="dens-d"', S.density === 'dense', 'Dense') + '</div></div>' +
            '<div class="dzw-field">' +
            check('compact', 'Compact tiles for plain on/off switches, push buttons, contacts and motion sensors', S.compact) +
            check('headers', 'Section headers (room names)', S.headers) +
            check('hero', 'Hero row (clock, outdoor temperature, power, thermostat; Overview only)', S.hero, S.goal !== 'overview') +
            '</div>' +
            '<div class="dzw-field"><label class="dzw-label" for="dzw-cap">Widget limit (24 to 48)</label>' +
            '<input type="number" id="dzw-cap" class="dzw-input dzw-input--num" min="' + P.MIN_CAP + '" max="' + P.MAX_CAP + '" step="1" value="' + (+S.cap | 0) + '" data-opt="cap" data-k="opt-cap">' +
            '<span class="dzw-hint">A dashboard never has more than ' + P.MAX_CAP + ' widgets and a section never more than ' + P.ROOM_CAP + '. A room over that becomes one room widget; anything else over a limit is listed as not placed.</span></div>';
        if (S.goal === 'energy') h += energyRolesHtml();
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

    function stepPreview() {
        var r = S.result, n = r.layout.widgets.length, sk = r.skipped, ir = r.inRoomWidget || [];
        var h = '<p class="dzw-lead">' + n + ' widget' + (n === 1 ? '' : 's') + ' on a 24 column grid' +
            (ir.length ? ', ' + ir.length + ' shown inside room widgets' : '') +
            (sk.length ? ', ' + sk.length + ' not placed' : '') + '. This is a scaled preview.</p>';
        if (!n) return h + '<p class="dzw-note">Nothing matches these choices. Go back and pick more rooms or another goal.</p>';
        h += '<div class="dzw-preview" role="group" aria-label="Dashboard preview">' + P.previewHtml(r, { esc: escUi, icon: iconFor }) + '</div>';
        function list(title, items, note) {
            return '<details class="dzw-skipped"><summary>' + title + ' (' + items.length + ')</summary><ul>' + items.slice(0, 60).map(function (s) {
                return '<li><span>' + escUi(s.name) + '</span> <span class="dzw-hint">' + escUi(note(s)) + '</span></li>';
            }).join('') + (items.length > 60 ? '<li class="dzw-hint">and ' + (items.length - 60) + ' more</li>' : '') + '</ul></details>';
        }
        if (ir.length) h += list('Shown inside room widgets', ir, function (s) { return s.room || ''; });
        if (sk.length) h += list('Not placed', sk, function (s) { return s.reason; });
        return h;
    }

    function stepSave() {
        return '<p class="dzw-lead">Saving creates a new dashboard. Existing dashboards are not touched, and it is not made your default.</p>' +
            '<div class="dzw-field"><label class="dzw-label" for="dzw-name">Dashboard name</label>' +
            '<input type="text" id="dzw-name" class="dzw-input" maxlength="80" value="' + escUi(S.name) + '" data-k="name"></div>' +
            '<div class="dzw-actions"><button type="button" class="dzw-btn" data-act="save" data-k="save">' +
            '<i class="fa-solid fa-floppy-disk" aria-hidden="true"></i> Save as new dashboard</button>' +
            '<button type="button" class="dzw-btn dzw-btn--quiet" data-act="download" data-k="download">' +
            '<i class="fa-solid fa-download" aria-hidden="true"></i> Download JSON</button></div>';
    }

    var RENDER = [stepGoal, stepRooms, stepOptions, stepPreview, stepSave];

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
        back.disabled = busy || S.step === 0;
        next.hidden = S.step === STEPS.length - 1;
        next.disabled = busy || !ready || (S.step === 3 && !S.result.layout.widgets.length) ||
                        (S.step === 1 && S.goal !== 'energy' && !S.summary.plans.some(function (p) { return planOn(p.idx); }) && !S.unassigned);
        if (x) x.disabled = busy;
        Array.prototype.forEach.call(root.querySelectorAll('[data-act="save"],[data-act="download"],#dzw-name'), function (b) { b.disabled = busy; });
    }

    function render() {
        if (!root) return;
        var active = document.activeElement, key = active && active.getAttribute ? active.getAttribute('data-k') : null;
        var body = root.querySelector('.dzw-body');
        body.setAttribute('aria-busy', S.load === 'loading' ? 'true' : 'false');
        root.querySelector('.dzw-title').textContent = STEPS[S.step].label;
        Array.prototype.forEach.call(root.querySelectorAll('.dzw-stop'), function (b, i) {
            b.classList.toggle('dzw-stop--here', i === S.step);
            b.classList.toggle('dzw-stop--lit', i <= S.reached);
            if (i === S.step) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
        });
        if (S.load === 'loading') body.innerHTML = '<p class="dzw-lead">Loading your devices...</p>';
        else if (S.load === 'error') {
            body.innerHTML = '<p class="dzw-lead">' + (S.loadErr === 'auth' ? 'Could not read your devices: sign in with a user account first.'
                : (S.loadErr === 'network' ? 'Could not read your devices: Domoticz could not be reached.' : 'Could not read your devices from Domoticz.')) + '</p><div class="dzw-actions"><button type="button" class="dzw-btn" data-act="retry" data-k="retry">Try again</button></div>';
        } else body.innerHTML = RENDER[S.step]();
        renderStatus();
        var target = null;
        if (key) {
            Array.prototype.forEach.call(root.querySelectorAll('[data-k]'), function (n) { if (!target && n.getAttribute('data-k') === key) target = n; });
        }
        if (target && !target.disabled) target.focus();
    }

    function go(n) {
        if (!S || S.load !== 'ready' || S.busy) return;
        n = clamp(n, 0, STEPS.length - 1);
        if (n > S.step + 1) n = S.step + 1;
        if (n === 3 || n === 4) {
            S.result = P.generate(genData(), genOpts());
        }
        S.step = n;
        S.reached = Math.max(S.reached, n);
        S.msg = null;
        if (n === 4) {
            if (!S.nameTouched) S.name = P.defaultName(S.goal, S.existing);
            listExisting().then(function (list) {
                if (!S || S.step !== 4) return;
                S.existing = list.map(function (l) { return l && l.name; });
                if (!S.nameTouched) {
                    var inp = root.querySelector('#dzw-name');
                    S.name = P.defaultName(S.goal, S.existing);
                    if (inp) inp.value = S.name;
                }
            }, function (e) {
                if (!S || S.step !== 4) return;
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

    function doSave() {
        if (S.busy) return;
        S.busy = true; S.msg = { kind: 'info', text: 'Saving...' }; renderStatus();
        P.saveFlow(makeEnv(), S.name, S.result.layout).then(function (r) {
            if (!S) return;
            S.busy = false;
            if (r.ok) { finishSaved(r); return; }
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
    function switchToNew(r) {
        var sc = ddScope();
        if (sc) {
            try {
                digest(function () {
                    if (!sc.layouts.some(function (l) { return l && l.id === r.id; }) && entryShapeOk(sc.layouts)) sc.layouts.push(r.meta);
                    sc.switchLayout(r.id);
                });
                return true;
            } catch (e) { /* try the route */ }
        }
        try {
            var inj = injector(), loc = inj && inj.get('$location');
            if (loc && document.querySelector('.dd-page')) {
                digest(function () { loc.path('/Dashboard'); loc.search({ id: r.id }); });
                return true;
            }
        } catch (e2) { /* reload toast */ }
        return false;
    }

    function finishSaved(r) {
        close();
        var switched = switchToNew(r);
        if (switched) toast('device', 'fa-wand-magic-sparkles', 'Dashboard created', r.name + ' (' + r.count + ' widgets)');
        else toast('device', 'fa-wand-magic-sparkles', 'Dashboard saved', r.name + ' was saved. Reload the page to open it.');
    }

    function doDownload() {
        var name = String(S.name || '').trim() || P.defaultName(S.goal, S.existing);
        getRevision().then(function (rev) {
            var text = P.buildExport(name, rev, S.result.layout);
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
        var t = e.target.closest ? e.target.closest('[data-act],[data-step]') : null;
        if (!t || !S || S.busy) return;   /* nothing but the running save reacts while a save is in progress */
        if (t.getAttribute('data-step') != null) { go(+t.getAttribute('data-step')); return; }
        var act = t.getAttribute('data-act'), v = t.getAttribute('data-v');
        if (act === 'close') { if (P.mayClose(S)) close(); }
        else if (act === 'back') go(S.step - 1);
        else if (act === 'next') go(S.step + 1);
        else if (act === 'retry') loadData();
        else if (act === 'goal') { S.goal = v; S.nameTouched = false; render(); }
        else if (act === 'plan') {
            var all = allPlanIdx(), cur = S.plans ? S.plans.slice() : all.slice(), i = cur.indexOf(v);
            if (i >= 0) cur.splice(i, 1); else cur.push(v);
            S.plans = cur.length === all.length ? null : cur; render();
        }
        else if (act === 'unassigned') { S.unassigned = !S.unassigned; render(); }
        else if (act === 'fav') { S.favoritesOnly = !S.favoritesOnly; refreshSummary(); render(); }
        else if (act === 'density') { S.density = v === 'dense' ? 'dense' : 'comfortable'; render(); }
        else if (act === 'save') doSave();
        else if (act === 'download') doDownload();
    }
    function onChange(e) {
        var t = e.target;
        if (!S || !t.getAttribute) return;
        var opt = t.getAttribute('data-opt');
        if (opt === 'cap') { S.cap = clamp(parseInt(t.value, 10) || P.MAX_CAP, P.MIN_CAP, P.MAX_CAP); render(); }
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
    }
    function onKey(e) {
        if (!root) return;
        e.stopPropagation();
        if (e.key === 'Escape') { e.preventDefault(); if (P.mayClose(S)) close(); return; }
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
        restoreFocus = document.activeElement;
        root = el('div', 'dzw-root');
        root.setAttribute('role', 'dialog');
        root.setAttribute('aria-modal', 'true');
        root.setAttribute('aria-labelledby', 'dzw-heading');
        root.innerHTML =
            '<div class="dzw-panel">' +
              '<div class="dzw-head"><h2 class="dzw-heading" id="dzw-heading"><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i> Dashboard wizard: <span class="dzw-title" tabindex="-1"></span></h2>' +
              '<button type="button" class="dzw-x" data-act="close" aria-label="Close the wizard"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div>' +
              '<ol class="dzw-rail" aria-label="Steps">' + STEPS.map(function (s, i) {
                  return '<li><button type="button" class="dzw-stop" data-step="' + i + '" aria-label="Step ' + (i + 1) + ': ' + s.label + '">' +
                         '<i class="fa-solid ' + s.icon + '" aria-hidden="true"></i><span class="dzw-stop-label">' + s.label + '</span></button></li>';
              }).join('') + '</ol>' +
              '<div class="dzw-body"></div>' +
              '<div class="dzw-status" role="status" aria-live="polite"><i class="fa-solid fa-triangle-exclamation dzw-status-icon" aria-hidden="true" hidden></i> <span class="dzw-status-text"></span></div>' +
              '<div class="dzw-foot"><button type="button" class="dzw-btn dzw-btn--quiet dzw-back" data-act="back">Back</button>' +
              '<button type="button" class="dzw-btn dzw-next" data-act="next">Next</button></div>' +
            '</div>';
        root.addEventListener('click', onClick);
        root.addEventListener('change', onChange);
        root.addEventListener('input', onInput);
        root.addEventListener('mousedown', function (e) { if (e.target === root && P.mayClose(S)) close(); });
        document.body.appendChild(root);
        document.body.classList.add('dzw-open');
        document.addEventListener('keydown', onKey, true);
        document.addEventListener('focusin', onFocusIn, true);
        render();
        loadData();
        var t = root.querySelector('.dzw-title'); if (t) t.focus();
    }

    function close() {
        if (!root) return;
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
        b.title = 'Create a new dashboard with the wizard';
        b.setAttribute('aria-label', 'Create a new dashboard with the wizard');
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
