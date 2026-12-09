/* Dashboard wizard tests: node tests/dashboard-wizard.test.js
   Loads src/js/dashboard-wizard.js into a vm with a stubbed window and runs the
   pure generator (classify, packing, determinism, limits) and the save flow. */
'use strict';
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var win = { ngEsc: function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); } };
var fetchImpl = function () { return Promise.reject(new TypeError('no fetch stub')); };
var ctx = vm.createContext({ window: win, fetch: function (u, o) { return fetchImpl(u, o); }, console: console, setTimeout: setTimeout, Promise: Promise, Date: Date, Math: Math, JSON: JSON, Object: Object, Array: Array, String: String, Number: Number, parseInt: parseInt, isFinite: isFinite });
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'js', 'dashboard-wizard.js'), 'utf8'), ctx, { filename: 'dashboard-wizard.js' });
var P = win._ngDashWizardPure;
assert.ok(P && win.ngDashWizard && typeof win.ngDashWizard.open === 'function');

var checks = 0;
function plain(v) { return v === undefined ? v : JSON.parse(JSON.stringify(v)); }
function eq(a, b, m) { checks++; if (m === undefined) assert.deepStrictEqual(plain(a), plain(b)); else assert.deepStrictEqual(plain(a), plain(b), m); }
function ok(c, m) { checks++; assert.ok(c, m); }
var pending = [];
var chain = Promise.resolve();   /* async cases run one after the other: they share the stubbed fetch / ngApiMutate */
function later(name, fn) {
    var p = chain.then(fn).then(function () { }, function (e) { e.message = name + ': ' + e.message; throw e; });
    chain = p.catch(function () { });
    pending.push(p);
}

/* ── registry stub (12-column units, like the served descriptors) ── */
function registryOf(extra, drop) {
    var d = JSON.parse(JSON.stringify(P.FALLBACK_LIMITS));
    Object.keys(extra || {}).forEach(function (k) { d[k] = extra[k]; });
    (drop || []).forEach(function (k) { delete d[k]; });
    return { get: function (t) { return d[t] || null; } };
}
var REG = registryOf();
var ALL = ['overview', 'lights', 'energy', 'temperature', 'weather', 'wallpanel', 'system', 'insights'];

/* ── fixtures ── */
function dev(idx, name, type, sub, sw, plans, extra) {
    var d = { idx: String(idx), Name: name, Type: type, SubType: sub || '', PlanIDs: plans || [0], Favorite: 0 };
    if (sw) d.SwitchType = sw;
    return Object.assign(d, extra || {});
}
var PLANS = [{ idx: '2', Name: 'Living', Order: '1' }, { idx: '3', Name: 'Kitchen', Order: '2' }, { idx: '4', Name: 'Buiten', Order: '3' }, { idx: '9', Name: '$Hidden Devices', Order: '9' }];
function small() {
    return {
        plans: PLANS,
        devices: [
            dev(1, 'Lamp', 'Light/Switch', 'Switch', 'On/Off', [2]),
            dev(2, 'Dimmer', 'Light/Switch', 'Switch', 'Dimmer', [2]),
            dev(3, 'Temp living', 'Temp', 'LaCrosse', null, [2]),
            dev(4, 'Thermostat', 'Setpoint', 'SetPoint', null, [2]),
            dev(5, 'Power', 'P1 Smart Meter', 'Energy', null, [3]),
            dev(6, 'Gas', 'P1 Smart Meter', 'Gas', null, [3]),
            dev(7, 'Solar yield', 'General', 'kWh', null, [3]),
            dev(8, 'Boiler usage', 'Usage', 'Electric', null, [3]),
            dev(9, 'Temp buiten', 'Temp', 'LaCrosse', null, [4]),
            dev(10, 'Wind', 'Wind', 'TFA', null, [4]),
            dev(11, 'Status text', 'General', 'Text', null, [3]),
            dev(12, 'Pressure', 'Baro', '', null, [4]),
            dev(13, 'Door', 'Light/Switch', 'Switch', 'Contact', [3]),
            dev(14, 'Hidden one', 'Light/Switch', 'Switch', 'On/Off', [9]),
            dev(15, '$secret', 'Light/Switch', 'Switch', 'On/Off', [2]),
            dev(16, 'Unused', 'Light/Switch', 'Switch', 'On/Off', [2], { Used: 0 })
        ],
        scenes: [{ idx: '5', Name: 'Movie', Type: 'Scene' }, { idx: '6', Name: 'Group all', Type: 'Group' }]
    };
}
function many(n, plans) {
    var out = [];
    for (var i = 0; i < n; i++) {
        var k = i % 7, p = [plans[i % plans.length]];
        var name = 'Device ' + ((i * 37) % 1000);
        if (k === 0) out.push(dev(100 + i, name, 'Light/Switch', 'Switch', 'Dimmer', p));
        else if (k === 1) out.push(dev(100 + i, name, 'Light/Switch', 'Switch', 'On/Off', p));
        else if (k === 2) out.push(dev(100 + i, name, 'Temp', 'x', null, p));
        else if (k === 3) out.push(dev(100 + i, name, 'General', 'Text', null, p));
        else if (k === 4) out.push(dev(100 + i, name, 'Usage', 'Electric', null, p));
        else if (k === 5) out.push(dev(100 + i, name, 'Light/Switch', 'Selector Switch', 'Selector', p));
        else out.push(dev(100 + i, name, 'Wind', 'TFA', null, p));
    }
    return out;
}
function lights40() {
    var out = [];
    for (var i = 0; i < 40; i++) out.push(dev(300 + i, 'Light ' + i, 'Light/Switch', 'Switch', i % 2 ? 'Dimmer' : 'On/Off', [2]));
    return out;
}
var FIXTURES = {
    empty: { plans: [], devices: [], scenes: [] },
    one: { plans: PLANS, devices: [dev(1, 'Lamp', 'Light/Switch', 'Switch', 'Dimmer', [2])], scenes: [] },
    mixed: small(),
    big: { plans: PLANS, devices: many(200, ['2', '3', '4', '0']), scenes: [{ idx: '1', Name: 'S1', Type: 'Scene' }] },
    room40: { plans: PLANS, devices: lights40(), scenes: [] },
    house: houseFixture(),
    ownerish: { plans: PLANS, devices: ownerDevices(), scenes: [] },
    outdoor: outdoorFixture(),
    outdoorES: Object.assign(outdoorFixture(), { energySettings: { idOutsideTempSensor: '111' }, forecastLocation: false, isAdmin: false })
};
/* what the wizard reads besides the devices: cameras, a configured forecast location, an admin account, ESettings */
function extraOf(fx) { return { cameras: fx.cameras, forecastLocation: fx.forecastLocation, isAdmin: fx.isAdmin, energySettings: fx.energySettings }; }
/* the owner-like energy fixture (shared by the energy tests and Insights); ESettings are passed separately */
function ownerDevices() {
    return [
        dev(1417, 'Power', 'P1 Smart Meter', 'Energy', 'Energy', [0], { SwitchTypeVal: 0 }),
        dev(1434, 'Gas', 'P1 Smart Meter', 'Gas', 'Gas', [0], { SwitchTypeVal: 1 }),
        dev(1661, 'Solar - AC Power + YieldTotal', 'General', 'kWh', 'Energy', [0], { SwitchTypeVal: 4 }),
        dev(1536, 'Watermeter - Total usage', 'RFXMeter', 'RFXMeter counter', 'Water', [0], { SwitchTypeVal: 2 }),
        dev(1535, 'Watermeter - Current usage', 'General', 'Waterflow', null, [0]),
        dev(1452, 'Buiten', 'Temp + Humidity + Baro', 'THB1', null, [4], { Barometer: 1013 }),
        dev(2170, 'Battery State of Charge', 'General', 'Percentage', null, [0]),
        dev(2169, 'Battery Power', 'Usage', 'Electric', null, [0]),
        dev(2174, 'Charging Power', 'Usage', 'Electric', null, [0]),
        dev(1685, 'HP1 Power Electric', 'Usage', 'Electric', null, [0]),
        dev(1672, 'Quatt - Status', 'General', 'Text', null, [0]),
        dev(1686, 'Quatt - HP1 COP', 'General', 'Custom Sensor', null, [0]),
        dev(2218, 'ZonneDimmer - Solar Generation', 'Usage', 'Electric', null, [0]),
        dev(3, 'Lamp', 'Light/Switch', 'Switch', 'On/Off', [2])
    ];
}

/* ── classify: every table row ── */
(function () {
    var C = P.classify;
    function w(d) { return C(dev(1, 'x', d[0], d[1], d[2])); }
    eq(w(['P1 Smart Meter', 'Energy']).widget, 'p1-electricity');
    eq(w(['P1 Smart Meter', 'Gas']).widget, 'gas-summary');
    var k = w(['General', 'kWh']);
    eq([k.widget, k.config.colorToken], ['kwh-summary', 'import']);
    /* kwh-summary reads Usage + CounterToday: only Energy and General/kWh carry both. Usage (Watt only) is a plain tile. */
    eq(w(['Energy', 'CM119 / CM160']).widget, 'kwh-summary');
    var us = w(['Usage', 'Electric']); eq([us.widget, us.role, us.config], ['dz-device', 'meter', { deviceIdx: '1' }]);
    eq(C(dev(1, 'Zonnepanelen', 'General', 'kWh')).config.colorToken, 'solar');
    eq(C(dev(1, 'PV total', 'General', 'kWh')).config.colorToken, 'solar');
    eq(C(dev(1, 'Grid', 'General', 'kWh')).config.colorToken, 'import');
    /* overview/other templates: classify keeps the old rule (export names are import); only the energy path knows 'export' */
    eq(C(dev(1, 'Teruglevering', 'General', 'kWh')).config.colorToken, 'import');
    eq(C(dev(1, 'PV inverter', 'General', 'kWh')).config.colorToken, 'solar');
    eq([P.guessKwhToken('Teruglevering'), P.energyKwhToken('Teruglevering'), P.energyKwhToken('Delivered'), P.energyKwhToken('Inverter 2'), P.energyKwhToken('Grid')],
       ['import', 'export', 'export', 'solar', 'import']);
    eq(w(['Setpoint', 'SetPoint']).widget, 'setpoint');
    eq(w(['Baro', '']).widget, 'baro');
    ['Temp', 'Temp + Humidity', 'Temp + Humidity + Baro', 'Wind', 'Rain', 'UV'].forEach(function (t) {
        var r = w([t, 'x']); eq([r.widget, r.compact, r.wide, 'h' in r], ['dz-device', true, false, false], t);   /* sensors are compact tiles */
    });
    ['On/Off', 'Push On Button', 'Push Off Button', 'Contact', 'Door Contact', 'Motion Sensor'].forEach(function (s) {
        var r = w(['Light/Switch', 'Switch', s]); eq([r.widget, r.compact], ['dz-device', true], s);
        eq(r.config.compact, undefined);
    });
    ['Dimmer', 'Selector'].forEach(function (s) { var r = w(['Light/Switch', 'Switch', s]); eq([r.widget, r.compact], ['dz-device', false], s); });
    eq(w(['Light/Switch', 'Switch', 'Blinds']).compact, false);
    eq(w(['Color Switch', 'RGBWW', 'Dimmer']).compact, false);
    ['Text', 'Alert'].forEach(function (s) { var r = w(['General', s]); eq([r.widget, r.wide], ['dz-device', true], s); });
    eq(w(['Group', '']).widget, 'dz-scene');
    eq(w(['Scene', '']).config, { sceneIdx: '1' });
    var o = w(['RFXMeter', 'counter']); eq([o.widget, o.role, o.compact, o.wide, 'h' in o], ['dz-device', 'meter', true, false, false]);
})();

/* ── skips, compact, headers, cap, hero ── */
(function () {
    var r = P.generate({ plans: PLANS, devices: small().devices, scenes: small().scenes, registry: REG }, { template: 'overview' });
    var names = r.placed.map(function (p) { return p.name; });
    ok(names.indexOf('$secret') < 0 && names.indexOf('Hidden one') < 0 && names.indexOf('Unused') < 0, 'skips');
    eq(r.skipped.map(function (s) { return s.name; }).sort(), ['$secret', 'Hidden one', 'Unused']);
    var lamp = r.layout.widgets.filter(function (w) { return w.config.deviceIdx === '1'; })[0];
    eq([lamp.config.compact, lamp.h], [undefined, 3], 'a lone compact item becomes a normal tile');
    var devs2 = small().devices.concat([dev(30, 'Lamp 2', 'Light/Switch', 'Switch', 'On/Off', [2])]);
    var r2c = P.generate({ plans: PLANS, devices: devs2, scenes: [], registry: REG }, { template: 'overview' });
    var lamps = r2c.layout.widgets.filter(function (w) { return w.config.deviceIdx === '1' || w.config.deviceIdx === '30'; });
    eq(lamps.map(function (w) { return [w.config.compact, w.w, w.h]; }), [[true, 8, 3], [true, 8, 3]], 'two compacts and a dimmer pack into one tile row (merged rows are shorter)');
    var hdr = r.layout.widgets.filter(function (w) { return w.type === 'text-note'; })[0];
    eq([hdr.w, hdr.h, hdr.config.fontSize, hdr.config.textAlign], [24, 1, 14, 'left']);
    ok(!('designWidth' in r.layout)); eq([r.layout.version, r.layout.columns], [2, 24]);
    /* hero: clock, outdoor temp, p1, no combo here (Temp living + Thermostat pair though) */
    var first = r.layout.widgets.filter(function (w) { return w.y === 0; });
    eq(first[0].type, 'clock'); eq(first.length, 4); eq(first.reduce(function (a, w) { return a + w.w; }, 0), 24, 'hero row fills the grid');
    ok(first.some(function (w) { return w.type === 'p1-electricity'; }));
    ok(first.some(function (w) { return w.type === 'combo-thermostat'; }));
    eq(P.generate({ plans: PLANS, devices: small().devices, scenes: [], registry: REG }, { hero: false }).layout.widgets.filter(function (w) { return w.type === 'clock'; }).length, 0);
    /* energy template on the small fixture: no ESettings, heuristics only */
    var r2 = P.generate({ plans: PLANS, devices: small().devices, scenes: [], registry: REG }, { template: 'energy' });
    ok(r2.layout.widgets.every(function (w) { return w.type !== 'energy-dashboard'; }), 'no energy-dashboard without ESettings');
    /* lights template: lights, dimmers, scenes only */
    var r3 = P.generate({ plans: PLANS, devices: small().devices, scenes: small().scenes, registry: REG }, { template: 'lights' });
    eq(r3.placed.map(function (p) { return p.role; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).sort(), ['dimmer', 'light', 'scene']);
    /* temperature */
    var r4 = P.generate({ plans: PLANS, devices: small().devices, scenes: small().scenes, registry: REG }, { template: 'temperature' });
    ok(r4.placed.every(function (p) { return ['combo', 'setpoint', 'temp', 'thermostat6', 'chart'].indexOf(p.role) >= 0; }));
    /* rooms and favourites */
    var r5 = P.generate({ plans: PLANS, devices: small().devices, scenes: small().scenes, registry: REG }, { template: 'lights', plans: ['3'], unassigned: false });
    ok(r5.placed.every(function (p) { return p.section === '3'; }));
    var dv = small().devices; dv[0].Favorite = 1;
    eq(P.generate({ plans: PLANS, devices: dv, scenes: [], registry: REG }, { template: 'lights', favoritesOnly: true }).placed.map(function (p) { return p.idx; }), ['1']);
})();

/* ── combo-thermostat pairing ── */
(function () {
    function gen(devs) { return P.generate({ plans: PLANS, devices: devs, scenes: [], registry: REG }, { template: 'temperature' }); }
    var one = gen([dev(1, 'T', 'Temp', 'x', null, [2]), dev(2, 'SP', 'Setpoint', 'SetPoint', null, [2])]);
    eq(one.layout.widgets.filter(function (w) { return !/^(text-note|temperature-graph|custom-chart)$/.test(w.type); }).map(function (w) { return [w.type, w.config]; }),
       [['combo-thermostat', { tempDeviceIdx: '1', setpointDeviceIdx: '2' }]]);
    var amb = gen([dev(1, 'T1', 'Temp', 'x', null, [2]), dev(3, 'T2', 'Temp', 'x', null, [2]), dev(2, 'SP', 'Setpoint', 'SetPoint', null, [2])]);
    eq(amb.layout.widgets.filter(function (w) { return !/^(text-note|temperature-graph|custom-chart)$/.test(w.type); }).map(function (w) { return w.type; }).sort(), ['dial', 'dz-device', 'dz-device'], 'a lone setpoint (ambiguous temps) is a dial in temperature');
    var other = gen([dev(1, 'T1', 'Temp', 'x', null, [3]), dev(2, 'SP', 'Setpoint', 'SetPoint', null, [2])]);
    var dl = other.layout.widgets.filter(function (w) { return w.type === 'dial'; });
    eq(dl.map(function (w) { return w.config; }), [{ deviceIdx: '2' }], 'a lone setpoint (no combo) becomes a dial');
    ok(!other.layout.widgets.some(function (w) { return w.type === 'setpoint'; }));
    /* without a dial widget in the registry it stays a setpoint */
    var noDial = P.generate({ plans: PLANS, devices: [dev(2, 'SP', 'Setpoint', 'SetPoint', null, [2])], scenes: [], registry: registryOf({}, ['dial']) }, { template: 'temperature' });
    ok(noDial.layout.widgets.some(function (w) { return w.type === 'setpoint'; }), 'setpoint without dial in the registry');
    /* the overview keeps the setpoint widget */
    ok(P.generate({ plans: PLANS, devices: [dev(2, 'SP', 'Setpoint', 'SetPoint', null, [2])], scenes: [], registry: REG }, { template: 'overview' }).layout.widgets.some(function (w) { return w.type === 'setpoint'; }));
    /* Thermostat 6 */
    var t6 = gen([dev(7, 'Heating', 'Thermostat 6', 'Thermostat 6', null, [2])]);
    eq(t6.layout.widgets.filter(function (w) { return !/^(text-note|temperature-graph|custom-chart)$/.test(w.type); }).map(function (w) { return [w.type, w.config]; }), [['thermostat6', { deviceIdx: '7' }]], 'a Thermostat 6 device gets thermostat6');
    eq(P.classify(dev(7, 'H', 'Thermostat 6', 'Thermostat 6')).role, 'thermostat6');
    var t6n = P.generate({ plans: PLANS, devices: [dev(7, 'Heating', 'Thermostat 6', 'Thermostat 6', null, [2])], scenes: [], registry: registryOf({}, ['thermostat6']) }, { template: 'temperature' });
    ok(t6n.layout.widgets.some(function (w) { return w.type === 'dz-device'; }) && !t6n.layout.widgets.some(function (w) { return w.type === 'thermostat6'; }), 'a tile when the registry lacks thermostat6');
    var shared = gen([dev(1, 'T1', 'Temp', 'x', null, [2]), dev(2, 'SP', 'Setpoint', 'SetPoint', null, [2]), dev(3, 'SP2', 'Setpoint', 'SetPoint', null, [2])]);
    eq(shared.layout.widgets.filter(function (w) { return w.type === 'combo-thermostat'; }).length, 0, 'one temp claimed twice stays ambiguous');
})();

/* ── invariants ── */
/* the main area and the room side panel (res.panel) are separate regions: the main one is contiguous from y 0 with gaps only at a row end
   (measured from its left edge), the panel is one column of stacked rooms */
function regionsOf(res) {
    var pan = res.panel || null, inPanel = {};
    if (pan) pan.ids.forEach(function (id) { inPanel[id] = 1; });
    var side = res.layout.widgets.filter(function (w) { return inPanel[w.id]; }), pend = side.reduce(function (a, w) { return Math.max(a, w.y + w.h); }, 0);
    /* below pend (the panel's last row) the main area is the full width: a panel never leaves its column empty for the rest of the page */
    return { pan: pan, xOff: pan && pan.side === 'left' ? pan.w : 0, mainW: pan ? 24 - pan.w : 24, pend: pend,
             main: res.layout.widgets.filter(function (w) { return !inPanel[w.id]; }), side: res.layout.widgets.filter(function (w) { return inPanel[w.id]; }) };
}
function invariants(res, regOrNull, o, label) {
    var ws = res.layout.widgets, ids = {}, R = regionsOf(res);
    ok(ws.length <= o.cap, label + ' cap');
    ws.forEach(function (w, i) {
        ok(!ids[w.id], label + ' unique id'); ids[w.id] = 1;
        ok(/^w-[0-9a-z]{9}$/.test(w.id), label + ' id shape');
        ok(w.x >= 0 && w.y >= 0 && w.w >= 1 && w.h >= 1 && w.x + w.w <= 24, label + ' bounds');
        var L = P.limitsFor(w.type, !!(w.config && w.config.compact), regOrNull);
        ok(L, label + ' known type ' + w.type);
        ok(w.w >= L.minW && w.w <= L.maxW, label + ' w limits ' + w.type + ' ' + w.w);
        ok(w.h >= L.minH && w.h <= L.maxH, label + ' h limits ' + w.type + ' ' + w.h);
        for (var j = i + 1; j < ws.length; j++) {
            var b = ws[j];
            ok(!(w.x < b.x + b.w && b.x < w.x + w.w && w.y < b.y + b.h && b.y < w.y + w.h), label + ' overlap');
        }
    });
    var rows = {};
    R.main.forEach(function (w) {
        ok(w.y >= R.pend && R.pan ? w.x >= 0 && w.x + w.w <= 24 : w.x >= R.xOff && w.x + w.w <= R.xOff + R.mainW, label + ' main widget inside the main area');
        (rows[w.y] = rows[w.y] || []).push(w);
    });
    var ys = Object.keys(rows).map(Number).sort(function (a, b) { return a - b; }), y = 0;
    ys.forEach(function (ry) {
        eq(ry, y, label + ' contiguous y');
        var row = rows[ry].sort(function (a, b) { return a.x - b.x; }), x = R.pan && ry >= R.pend ? 0 : R.xOff;
        row.forEach(function (w) { eq(w.x, x, label + ' gaps only at row end'); x += w.w; eq(w.h, row[0].h, label + ' one h per row'); });
        y += row[0].h;
    });
    if (R.pan) {
        var RL = P.limitsFor('dz-room', false, regOrNull), py = 0;
        ok(R.side.length > 0 && R.main.length > 0, label + ' a panel has rooms and a main area');
        eq(R.pan.x, R.pan.side === 'left' ? 0 : 24 - R.pan.w, label + ' panel x');
        ok(R.pan.w >= 6 && R.pan.w >= RL.minW && (R.pan.w === 6 || R.pan.w === 8), label + ' panel width');
        R.side.forEach(function (w) {
            eq(w.type, 'dz-room', label + ' panel holds rooms'); eq([w.x, w.w], [R.pan.x, R.pan.w], label + ' rooms share one x and w');
            eq(w.y, py, label + ' rooms stack'); py += w.h;
            ok(w.h >= 4 && w.h <= 20, label + ' room h');
            eq([w.config.layout, w.config.showTabs], [true, false], label + ' panel room config');
            eq(res.bands[w.id], 'panel', label + ' panel band tag');
        });
        R.main.forEach(function (w) { if (w.y < R.pend) ok(R.pan.side === 'right' ? w.x + w.w <= 24 - R.pan.w : w.x >= R.pan.w, label + ' main beside the panel'); });
        eq(res.layout.widgets.slice(R.pan.side === 'left' ? 0 : R.main.length).slice(0, R.side.length).map(function (w) { return w.id; }), R.pan.ids, label + ' panel emit order');
    }
    var seen = {};
    res.placed.forEach(function (p) { ok(!seen[p.id], 'placed unique'); seen[p.id] = 1; });
}
eq(P.generate({ plans: [], devices: [], scenes: [], registry: REG }, {}).layout.widgets, []);
/* a room with 40 lights collapses to one dz-room under a header */
(function () {
    var r = P.generate({ plans: PLANS, devices: lights40(), scenes: [], registry: REG }, { template: 'lights' });
    eq(r.layout.widgets.map(function (w) { return w.type; }), ['dz-room'], 'a room-only section has no header (dz-room shows its title)');
    eq(r.layout.widgets[0].config, { planIdx: '2', layout: true });
    eq([r.layout.widgets[0].w, r.layout.widgets[0].h], [24, 4]);
    var rcmf = P.generate({ plans: PLANS, devices: lights40(), scenes: [], registry: REG }, { template: 'lights', density: 'comfortable' }).layout.widgets;
    eq([rcmf.length, rcmf[0].config, rcmf[0].h], [1, { planIdx: '2' }, 8], 'comfortable keeps the tall room without list layout');
    eq(r.skipped.length, 0, 'items inside a room widget are not "not placed"');
    eq(r.inRoomWidget.length, 40);
    ok(r.inRoomWidget.every(function (e) { return e.section === '2' && e.room === 'Living'; }));
    var rooms = [], rd = [];
    for (var ri = 1; ri <= 6; ri++) {
        rooms.push({ idx: String(ri), Name: 'Room ' + ri, Order: String(ri) });
        for (var rj = 0; rj < 10; rj++) rd.push(dev(1000 + ri * 100 + rj, 'R' + ri + ' light ' + rj, 'Light/Switch', 'Switch', 'Dimmer', [ri]));
    }
    var big = P.generate({ plans: rooms, devices: rd, scenes: [], registry: REG }, { template: 'lights', cap: 30 });
    ok(big.layout.widgets.length <= 30 && big.skipped.length > 20, 'rooms of 10 under a 30 widget cap');
    /* the cap is a hard 48 even when asked for more; the minimum is 24 */
    eq(P.generate({ plans: PLANS, devices: many(200, ['0']), scenes: [], registry: REG }, { template: 'overview', cap: 96 }).layout.widgets.length <= 48, true);
    eq([P.MIN_CAP, P.MAX_CAP], [24, 48]);
    ok(P.generate({ plans: PLANS, devices: many(200, ['0']), scenes: [], registry: REG }, { template: 'overview', cap: 5 }).layout.widgets.length <= 24);
    eq(P.generate({ plans: rooms, devices: rd, scenes: [], registry: REG }, { template: 'lights', cap: 96 }).layout.widgets.length <= 48, true);
    ok(big.skipped.some(function (s) { return /widget limit/.test(s.reason); }));
})();

/* ── every section is capped at 12, not only rooms ── */
(function () {
    function sectionCounts(res) {
        var c = {}; res.placed.forEach(function (p) { c[p.section] = (c[p.section] || 0) + 1; }); return c;
    }
    var dimmers = []; for (var i = 0; i < 30; i++) dimmers.push(dev(500 + i, 'Dim ' + i, 'Light/Switch', 'Switch', 'Dimmer', [0]));
    var u = P.generate({ plans: PLANS, devices: dimmers, scenes: [], registry: REG }, { template: 'lights' });
    eq(sectionCounts(u), { unassigned: 12 });
    eq(u.skipped.length, 18); ok(u.skipped.every(function (s) { return /^Over the section limit/.test(s.reason); }));
    eq(u.inRoomWidget, []);
    var kwh = []; for (var j = 0; j < 20; j++) kwh.push(dev(600 + j, 'Meter ' + j, 'General', 'kWh', null, [0]));
    var e = P.generate({ plans: PLANS, devices: kwh, scenes: [], registry: REG }, { template: 'energy' });
    eq(sectionCounts(e)['energy-more'], 12, 'leftover energy section: 12');
    eq(e.skipped.length, 8); ok(e.skipped.every(function (s) { return /^Over the section limit/.test(s.reason); }));
    ok(e.layout.widgets.length <= 13);
    /* a real room still collapses into one room widget; without the widget type it is trimmed like the others */
    var noRoom = registryOf({}, ['dz-room']);
    var nr = P.generate({ plans: PLANS, devices: lights40(), scenes: [], registry: noRoom }, { template: 'lights' });
    eq([nr.placed.length, nr.skipped.length, nr.inRoomWidget.length], [12, 28, 0]);
})();

/* ── room widget: what it shows is reported apart from real drops ── */
(function () {
    var devs = lights40().concat([dev(700, 'Lone', 'Light/Switch', 'Switch', 'Dimmer', [3])]);
    var r = P.generate({ plans: PLANS, devices: devs, scenes: [], registry: REG }, { template: 'lights' });
    eq(r.inRoomWidget.length, 40); eq(r.skipped, []);
    eq(r.placed.filter(function (p) { return p.kind === 'synthetic'; }).length, 1);
    /* when the room widget itself does not fit the cap, its items become real drops */
    var tight = P.generate({ plans: PLANS, devices: devs, scenes: [], registry: REG }, { template: 'lights', cap: 24 });
    eq(tight.inRoomWidget.length, 40);
    var many2 = []; for (var i = 0; i < 12; i++) many2.push(dev(800 + i, 'F' + i, 'Light/Switch', 'Switch', 'Dimmer', [3]));
    var squeeze = P.generate({ plans: [{ idx: '1', Name: 'A', Order: '1' }, { idx: '2', Name: 'B', Order: '2' }, { idx: '3', Name: 'C', Order: '3' }],
        devices: many2.map(function (d) { d.PlanIDs = [1]; return d; }).concat(lights40().map(function (d, i) { d.idx = String(900 + i); d.PlanIDs = [2]; return d; })),
        scenes: [], registry: REG }, { template: 'lights', cap: 24, density: 'dense' });
    ok(squeeze.layout.widgets.length <= 24);
    ok(squeeze.placed.filter(function (p) { return p.kind !== 'synthetic'; }).length + squeeze.skipped.length + squeeze.inRoomWidget.length === 52, 'every item is placed, in a room widget or reported');
})();

/* a room widget that does not fit the cap: its items are real drops, not "shown inside" */
(function () {
    var plans = [], devs = [];
    /* single-device rooms carry no header: 24 sections use the whole 24 */
    for (var p = 1; p <= 25; p++) plans.push({ idx: String(p), Name: 'P' + p, Order: String(p) });
    for (var p2 = 1; p2 <= 24; p2++) devs.push(dev(2000 + p2, 'One ' + p2, 'Light/Switch', 'Switch', 'Dimmer', [p2]));
    for (var k = 0; k < 20; k++) devs.push(dev(2100 + k, 'Crowd ' + k, 'Light/Switch', 'Switch', 'Dimmer', [25]));
    var r = P.generate({ plans: plans, devices: devs, scenes: [], registry: REG }, { template: 'lights', cap: 24, roomPanel: 'off' });
    ok(r.layout.widgets.length <= 24);
    eq(r.inRoomWidget, []);
    /* a merged header never eats the widget budget: all 24 single rooms are placed, the 20 of the crowded room are the ones reported (it never becomes a widget) */
    eq(r.skipped.filter(function (s) { return /^One/.test(s.name); }).length, 0, 'no single room is dropped for a header');
    eq(r.layout.widgets.filter(function (w) { return w.type === 'dz-device'; }).length, 24);
    ok(r.skipped.every(function (s) { return /widget limit/.test(s.reason); }));
    ok(r.skipped.every(function (s) { return /^Crowd/.test(s.name); }), 'only the crowded room is skipped');
    eq(r.skipped.length, 20);
})();

/* ── energy meters reach the energy template ── */
(function () {
    var devs = [
        dev(1, 'CM119', 'Energy', 'CM119 / CM160', null, [0]),
        dev(2, 'Water', 'RFXMeter', 'RFXMeter counter', null, [0]),
        dev(3, 'Solar', 'General', 'kWh', null, [0]),
        dev(4, 'Heat pump', 'Usage', 'Electric', null, [0]),
        dev(5, 'Lamp', 'Light/Switch', 'Switch', 'On/Off', [0])
    ];
    var r = P.generate({ plans: PLANS, devices: devs, scenes: [], registry: REG }, { template: 'energy' });
    var by = {}; r.placed.forEach(function (p) { if (!by[p.idx]) by[p.idx] = p.type + '/' + p.role; });
    /* no ESettings: Solar is guessed from its name, the rest is leftover energy devices as plain tiles */
    eq(by["1"], "dz-device/meter"); eq(by["2"], "stat-counter/water"); eq(by['3'], 'kwh-summary/solar'); eq(by['4'], 'stat-counter/heatpump');
    ok(!by['5'], 'a lamp is not an energy item');
    eq(r.skipped, []);
})();

/* ── energy template: Energy Dashboard settings, heuristics, fallbacks ── */
(function () {
    var ES_FULL = { idP1: 1417, idSolar: '1661', idGas: 1434, idWater: 1536, idOutsideTempSensor: 1452,
        idBatterySoc: 2170, idBatteryWatt: 2169, idBatteryEnergyIn: -1, idBatteryEnergyOut: 0, idBatteryVolt: '',
        idExtra1: 2174, Extra1Icon: 'car', idExtra2: 1685, Extra2Icon: 'heater', idExtra3: -1, idTextSensor: 1672, idAirco: [] };
    function owner() {
        return [
            dev(1417, 'Power', 'P1 Smart Meter', 'Energy', 'Energy', [0], { SwitchTypeVal: 0 }),
            dev(1434, 'Gas', 'P1 Smart Meter', 'Gas', 'Gas', [0], { SwitchTypeVal: 1 }),
            dev(1661, 'Solar - AC Power + YieldTotal', 'General', 'kWh', 'Energy', [0], { SwitchTypeVal: 4 }),
            dev(1536, 'Watermeter - Total usage', 'RFXMeter', 'RFXMeter counter', 'Water', [0], { SwitchTypeVal: 2 }),
            dev(1535, 'Watermeter - Current usage', 'General', 'Waterflow', null, [0]),
            dev(1452, 'Buiten', 'Temp + Humidity + Baro', 'THB1', null, [0]),
            dev(2170, 'Battery State of Charge', 'General', 'Percentage', null, [0]),
            dev(2169, 'Battery Power', 'Usage', 'Electric', null, [0]),
            dev(2174, 'Charging Power', 'Usage', 'Electric', null, [0]),
            dev(1685, 'HP1 Power Electric', 'Usage', 'Electric', null, [0]),
            dev(1672, 'Quatt - Status', 'General', 'Text', null, [0]),
            dev(1686, 'Quatt - HP1 COP', 'General', 'Custom Sensor', null, [0]),
            dev(2218, 'ZonneDimmer - Solar Generation', 'Usage', 'Electric', null, [0]),
            dev(3, 'Lamp', 'Light/Switch', 'Switch', 'On/Off', [2])
        ];
    }
    function gen(devs, es, opts, reg) {
        return P.generate({ plans: PLANS, devices: devs, scenes: [], registry: reg || REG, energySettings: es }, Object.assign({ template: 'energy' }, opts || {}));
    }
    function typesOf(r) { return r.layout.widgets.map(function (w) { return w.type; }); }
    function first(r, type) { return r.layout.widgets.filter(function (w) { return w.type === type; }); }
    function checkInvariants(r, reg, label) {
        /* limits, and no device in two tiles (a trend chart is a second view of a meter, so charts are one per device) */
        var seen = {}, charts = {};
        r.layout.widgets.forEach(function (w) {
            var L = P.limitsFor(w.type, false, reg || REG);
            ok(L && w.w >= L.minW && w.w <= L.maxW && w.h >= L.minH && w.h <= L.maxH, label + ': ' + w.type + ' ' + w.w + 'x' + w.h + ' within limits');
            ok(w.x >= 0 && w.x + w.w <= 24, label + ': inside the grid');
            var d = w.config.deviceIdx;
            if (d == null) return;
            if (w.type === 'energy-chart') { ok(!charts[d], label + ': one chart per device'); charts[d] = 1; }
            else { ok(!seen[d], label + ': device ' + d + ' placed once'); seen[d] = 1; }
        });
        var rows = {};
        r.layout.widgets.forEach(function (w) { (rows[w.y] = rows[w.y] || []).push(w.h); });
        Object.keys(rows).forEach(function (y) { ok(rows[y].every(function (h) { return h === rows[y][0]; }), label + ': one height per row'); });
    }

    /* unset ids */
    ['-1', -1, 0, '0', '', null, undefined, 'abc'].forEach(function (v) { ok(P.isUnsetId(v), 'unset: ' + JSON.stringify(v)); });
    [1, '1', 1417, '1417'].forEach(function (v) { ok(!P.isUnsetId(v), 'set: ' + v); });
    var unsetEs = { idP1: -1, idSolar: 0, idGas: '', idWater: '-1', idOutsideTempSensor: null, idExtra1: '0' };
    var rr = P.resolveEnergyRoles(owner(), unsetEs);
    eq(rr.configured, false);
    ok(rr.list.every(function (r) { return r.source === 'guessed'; }), 'unset ids fall back to heuristics');

    /* owner fixture */
    var res = P.resolveEnergyRoles(owner(), ES_FULL);
    eq(res.configured, true);
    var src = {}; res.list.forEach(function (r) { src[r.key] = r.idx + ':' + r.source; });
    eq(src, { p1: '1417:settings', solar: '1661:settings', gas: '1434:settings', water: '1536:settings', outside: '1452:settings',
              batSoc: '2170:settings', batWatt: '2169:settings', extra1: '2174:settings', extra2: '1685:settings', text: '1672:settings',
              cop: '1686:guessed' });
    eq(res.extras.map(function (e) { return e.label; }), ['EV charging', 'Heat pump']);
    eq(P.resolveEnergyRoles(owner().concat([dev(9, 'Wallbox', 'Usage', 'Electric')]), Object.assign({}, ES_FULL, { idExtra3: 9, Extra3Icon: 'wave' })).extras[2].label, 'Other');

    var r = gen(owner(), ES_FULL);
    var w = r.layout.widgets, by = {};
    r.placed.forEach(function (p) { by[p.id] = p; });
    function at(type, idx) { return w.filter(function (x) { return x.type === type && (idx == null || x.config.deviceIdx === idx); })[0]; }
    var dash = at('energy-dashboard');
    eq([dash.w, dash.h], [8, 4], 'energy-dashboard shares an h4 feature row');
    eq(dash.config, { showWeather: true, showSolar: true, showGas: true, showHouse: true, showWater: true, showBattery: true, showBalance: true, refreshInterval: 60 });
    eq(at('battery-status').config, { useEnergyDashboard: true });
    eq(at('self-sufficiency').config, { showGauge: true });
    var soc = at('gauge', '2170');
    eq([soc.config.min, soc.config.max, soc.config.unit, soc.config.ranges.length], [0, 100, '%', 3]);
    var topRow = w.filter(function (x) { return x.y === soc.y; });
    eq(topRow.map(function (x) { return x.type + ':' + x.w + 'x' + x.h; }), ['energy-dashboard:8x4', 'self-sufficiency:8x4', 'battery-status:4x4', 'gauge:4x4'], 'feature row [8,8,4,4] (edges on the 4 family)');
    eq(topRow.reduce(function (a, x) { return a + x.w; }, 0), 24, 'top row fills the 24 columns');
    eq(at('p1-electricity').config, { deviceIdx: '1417', showPrice: true });
    eq(at('kwh-summary', '1661').config, { deviceIdx: '1661', colorToken: 'solar' });
    eq(at('gas-summary').config, { deviceIdx: '1434' });
    eq(at('water-summary', '1536').config, { deviceIdx: '1536' }, 'water meter that DD_FILTER.water lists gets water-summary');
    ok(!at('stat-counter', '1536'), 'no stat-counter for it');
    ok(at('dz-device', '1535'), 'waterflow device is a tile');
    eq(at('stat-counter', '2174').config, { deviceIdx: '2174', label: 'EV charging', showGraph: true });
    eq(at('stat-counter', '1685').config, { deviceIdx: '1685', label: 'Heat pump', showGraph: true });
    eq(at('stat-counter', '2169').config.label, 'Battery power');
    eq(at('text-sensor').config, { deviceIdx: '1672', showTitle: true });
    var cop = at('gauge', '1686'); eq([cop.config.min, cop.config.max], [0, 8]);
    eq(at('energy-weather').config, { mode: 'heat' });
    var ch = {}; first(r, 'energy-chart').forEach(function (c) { ch[c.config.deviceIdx] = c.config.chartType + ' ' + c.w + 'x' + c.h; });
    eq(ch, { '1417': 'day 8x3', '1661': 'day 8x3', '1434': 'week 8x3', '1536': 'week 8x3' }, 'dense: a chart is 8 wide next to its 4 wide summary, two pairs per h3 row');
    ok(at('dz-device', '2218'), 'leftover Usage meter is a tile');
    ok(!w.some(function (x) { return x.config.deviceIdx === '3'; }), 'a lamp is not energy');
    eq(r.skipped, []);
    checkInvariants(r, REG, 'owner');
    ok(totalRows(r) <= 20, 'owner energy dashboard is compact: ' + totalRows(r) + ' rows');
    ok(first(r, 'text-sensor')[0].y === at('gauge', '1686').y && first(r, 'text-sensor')[0].w === 16, 'the text sensor fills the gap beside the gauge');
    /* the SoC gauge cannot share the feature row with only the dashboard: it moves to Consumers as a stat-counter */
    var rf = gen(owner(), { idBatterySoc: 2170 }, {}, registryOf({}, ['battery-status']));
    var rfd = first(rf, 'energy-dashboard')[0];
    eq([rfd.w, rfd.h], [24, 4], 'dashboard alone in the feature row');
    eq(rf.layout.widgets.filter(function (x) { return x.config.deviceIdx === '2170'; }).map(function (x) { return x.type; }), ['stat-counter']);
    checkInvariants(rf, registryOf({}, ['battery-status']), 'feature fallback');
    /* section order: top, now (pairs), consumers, other (headerless); there are no spacers */
    eq(w.filter(function (x) { return x.type === 'text-note' && r.labels[x.id]; }).map(function (x) { return r.labels[x.id]; }), ['Energy overview', 'Now', 'Consumers'], 'the leftover energy devices follow Consumers without a header');
    /* placed entries do not have a device twice outside the charts */
    eq(gen(owner(), ES_FULL), r, 'deterministic');
    eq(gen(owner().reverse(), ES_FULL), r, 'input order does not matter');

    /* export-named kWh meter used as P1 gets the export token; the heuristic token never asks */
    var kw = [dev(5, 'Teruglevering', 'General', 'kWh')];
    eq(gen(kw, { idP1: 5 }).layout.widgets.filter(function (x) { return x.type === 'kwh-summary'; })[0].config.colorToken, 'export');

    /* empty ESettings: heuristics, marked guessed, no energy-dashboard */
    var devs = [
        dev(10, 'Power', 'P1 Smart Meter', 'Energy'), dev(11, 'Gas', 'P1 Smart Meter', 'Gas', null, [0], { SwitchTypeVal: 1 }),
        dev(12, 'PV inverter', 'General', 'kWh'), dev(13, 'Wallbox power', 'Usage', 'Electric'),
        dev(14, 'Warmtepomp', 'Usage', 'Electric'), dev(15, 'Accu level', 'General', 'Percentage'),
        dev(16, 'Accu power', 'Usage', 'Electric'), dev(17, 'Quatt COP', 'General', 'Custom Sensor'),
        dev(18, 'Kitchen counter', 'Usage', 'Electric')
    ];
    [null, {}, { idP1: -1 }].forEach(function (es) {
        var g = P.resolveEnergyRoles(devs, es), m = {};
        g.list.forEach(function (x) { m[x.key] = x.idx + ':' + x.source; });
        eq(m, { p1: '10:guessed', gas: '11:guessed', solar: '12:guessed', batSoc: '15:guessed', batWatt: '16:guessed', cop: '17:guessed', ev: '13:guessed', heatpump: '14:guessed' });
        var rg = gen(devs, es);
        ok(typesOf(rg).indexOf('energy-dashboard') < 0 && typesOf(rg).indexOf('battery-status') < 0 && typesOf(rg).indexOf('self-sufficiency') < 0);
        ok(typesOf(rg).indexOf('gauge') >= 0 && typesOf(rg).indexOf('energy-weather') < 0);
        ok(rg.layout.widgets.some(function (x) { return x.config.deviceIdx === '18'; }), 'unmatched Usage meter lands in the leftover section');
        checkInvariants(rg, REG, 'guessed');
    });

    /* an id that is missing, not used, or of the wrong type is dropped (the heuristic may still fill the role) */
    var broken = Object.assign({}, ES_FULL, { idP1: 99999, idSolar: 1434, idGas: 3, idBatterySoc: 1417 });
    var br = P.resolveEnergyRoles(owner(), broken), bm = {};
    br.list.forEach(function (x) { bm[x.key] = x.idx + ':' + x.source; });
    eq(bm.p1, '1417:guessed', 'missing id: heuristic'); eq(bm.solar, '1661:guessed', 'a gas meter is not solar: heuristic'); eq(bm.gas, '1434:guessed', 'a lamp is not gas'); eq(bm.batSoc, '2170:guessed', 'a P1 is not a percentage: heuristic');
    var gone = owner().filter(function (d) { return d.idx !== '1661'; });
    ok(!P.resolveEnergyRoles(gone, ES_FULL).by.solar, 'ESettings id not among the devices: dropped');
    var unused = owner(); unused[2].Used = 0;
    var ru = gen(unused, ES_FULL);
    ok(!ru.layout.widgets.some(function (x) { return x.config.deviceIdx === '1661'; }), 'unused device is not placed');
    eq(first(ru, 'energy-dashboard')[0].config.showSolar, false);
    checkInvariants(ru, REG, 'unused');

    /* excluded roles */
    var rx = gen(owner(), ES_FULL, { energyExclude: ['solar', 'extra1', 'text', 'cop'] });
    var ids = rx.layout.widgets.map(function (x) { return x.config.deviceIdx; });
    ['1661', '2174', '1672', '1686'].forEach(function (i) { ok(ids.indexOf(i) < 0, i + ' left out'); });
    eq(first(rx, 'energy-dashboard')[0].config.showSolar, false);
    ok(typesOf(rx).indexOf('self-sufficiency') < 0, 'no self-sufficiency without solar');
    ok(rx.skipped.some(function (s) { return s.idx === '1661'; }), 'left out is reported');
    ok(P.resolveEnergyRoles(owner(), ES_FULL, ['solar']).by.solar.excluded);
    var allOff = gen(owner(), ES_FULL, { energyExclude: res.list.map(function (x) { return x.key; }) });
    ok(typesOf(allOff).indexOf('energy-dashboard') < 0 && typesOf(allOff).indexOf('battery-status') < 0);
    checkInvariants(rx, REG, 'excluded');

    /* registry without water-summary: the water counter is a stat-counter as before */
    var noWs = gen(owner(), ES_FULL, {}, registryOf({}, ['water-summary']));
    eq(noWs.layout.widgets.filter(function (x) { return x.config.deviceIdx === '1536' && x.type !== 'energy-chart'; }).map(function (x) { return [x.type, x.config]; }),
       [['stat-counter', { deviceIdx: '1536', label: 'Water', showGraph: false }]], 'water-summary missing from the registry: stat-counter fallback');
    /* a water counter (RFXMeter, SwitchTypeVal 0) DD's water picker would not list stays a stat-counter */
    var oddWater = owner().map(function (d) { return d.idx === '1536' ? Object.assign({}, d, { SwitchTypeVal: 0 }) : d; });
    ok(gen(oddWater, ES_FULL).layout.widgets.some(function (x) { return x.type === 'stat-counter' && x.config.deviceIdx === '1536'; }), 'DD_FILTER.water gate');
    /* registry without battery-status, stat-counter, gauge and water-summary */
    var lean = registryOf({}, ['battery-status', 'stat-counter', 'gauge', 'water-summary']);
    var rl = gen(owner(), ES_FULL, {}, lean);
    ok(['battery-status', 'stat-counter', 'gauge', 'water-summary'].every(function (t) { return typesOf(rl).indexOf(t) < 0; }));
    ['2170', '2169', '2174', '1685', '1686', '1536'].forEach(function (i) {
        var t = rl.layout.widgets.filter(function (x) { return x.config.deviceIdx === i && x.type !== 'energy-chart'; });
        ok(t.length === 1 && t[0].type === 'dz-device', i + ' falls back to a device tile');
    });
    eq(rl.skipped, []);
    checkInvariants(rl, lean, 'lean');
    /* with stat-counter but no gauge the SoC becomes a stat-counter */
    var noGauge = gen(owner(), ES_FULL, {}, registryOf({}, ['gauge']));
    eq(noGauge.layout.widgets.filter(function (x) { return x.config.deviceIdx === '2170'; })[0].type, 'stat-counter');
    /* the dashboard never drops below h4 when the SoC companion cannot take it (stat-counter maxH 3) */
    [['gauge'], ['gauge', 'battery-status'], ['gauge', 'battery-status', 'self-sufficiency']].forEach(function (drop) {
        ['dense', 'comfortable'].forEach(function (dens) {
            var rg = registryOf({}, drop), rr = gen(owner(), ES_FULL, { density: dens }, rg);
            var dd = rr.layout.widgets.filter(function (x) { return x.type === 'energy-dashboard'; })[0];
            ok(dd && dd.h >= 4, 'no ' + drop.join('+') + ' ' + dens + ': energy-dashboard ' + dd.w + 'x' + dd.h);
            var sc = rr.layout.widgets.filter(function (x) { return x.config.deviceIdx === '2170'; });
            eq(sc.length, 1, 'the SoC is placed once'); eq(sc[0].type, 'stat-counter');
            ok(sc[0].y > dd.y, 'the SoC stat-counter moved to Consumers');
            ok(rr.layout.widgets.every(function (x) { return x.y !== dd.y || x.h === dd.h; }), 'one height in the dashboard row');
            eq(rr.skipped, []);
            checkInvariants(rr, rg, 'no ' + drop.join('+'));
        });
    });
    eq(gen(owner(), ES_FULL, {}, registryOf({}, ['gauge'])).layout.widgets.filter(function (x) { return x.type === 'energy-dashboard'; })[0].h, 4);
    /* a companion whose limits reject h4 moves out whatever its type (not tied to the gauge) */
    var narrow = registryOf({ 'battery-status': { minW: 2, maxW: 6, minH: 2, maxH: 3 } });
    var rn = gen(owner(), ES_FULL, {}, narrow);
    eq(rn.layout.widgets.filter(function (x) { return x.type === 'energy-dashboard'; })[0].h, 4, 'energy-dashboard h4 with an h3-only battery-status');
    ok(rn.layout.widgets.some(function (x) { return x.type === 'battery-status'; }), 'battery-status is still placed');
    checkInvariants(rn, narrow, 'narrow battery');
    /* a bare registry: nothing unknown is emitted */
    var bare = registryOf({}, ['energy-dashboard', 'self-sufficiency', 'energy-chart', 'energy-weather', 'text-sensor', 'text-note', 'p1-electricity', 'kwh-summary', 'gas-summary']);
    var rb = gen(owner(), ES_FULL, {}, bare);
    ok(rb.layout.widgets.every(function (x) { return P.limitsFor(x.type, false, bare); }), 'only known types');
    checkInvariants(rb, bare, 'bare');

    /* no energy devices at all */
    eq(gen([], null).layout.widgets, []);
    /* widget cap still holds */
    ok(gen(owner(), ES_FULL, { cap: 24 }).layout.widgets.length <= 24);
    ok(gen(owner(), ES_FULL, { cap: 1000 }).layout.widgets.length <= P.MAX_CAP);
    /* the other templates ignore ESettings */
    eq(P.generate({ plans: PLANS, devices: small().devices, scenes: [], registry: REG, energySettings: ES_FULL }, { template: 'lights' }),
       P.generate({ plans: PLANS, devices: small().devices, scenes: [], registry: REG }, { template: 'lights' }));
    /* pairs: summary 8 + chart 16 for the same device, never split; a meter without a chart goes unpaired */
    (function () {
        var rp = gen(owner(), ES_FULL), ws = rp.layout.widgets;
        function rowsOf(res) { var m = {}; res.layout.widgets.forEach(function (x) { (m[x.y] = m[x.y] || []).push(x); }); return Object.keys(m).map(Number).sort(function (a, b) { return a - b; }).map(function (y) { return m[y].sort(function (a, b) { return a.x - b.x; }); }); }
        var pairRows = rowsOf(rp).filter(function (r) { return r.some(function (x) { return x.type === 'energy-chart'; }); });
        eq(pairRows.length, 2, 'dense: two pairs per row');
        pairRows.forEach(function (r) {
            eq(r.map(function (x) { return x.w; }), [4, 8, 4, 8]); eq(r[0].config.deviceIdx, r[1].config.deviceIdx); eq(r[2].config.deviceIdx, r[3].config.deviceIdx);
            eq(r.map(function (x) { return x.h; }), [3, 3, 3, 3]);
        });
        eq(pairRows.map(function (r) { return [r[0].config.deviceIdx, r[2].config.deviceIdx]; }), [['1417', '1661'], ['1434', '1536']]);
        /* comfortable: one pair per row, summary 8 + chart 16 */
        var cmf = rowsOf(gen(owner(), ES_FULL, { density: 'comfortable' })).filter(function (r) { return r.some(function (x) { return x.type === 'energy-chart'; }); });
        eq(cmf.length, 4);
        cmf.forEach(function (r) { eq(r.map(function (x) { return x.w; }), [8, 16]); ok(r[0].h === 4 || r[0].h === 3); eq(r[0].config.deviceIdx, r[1].config.deviceIdx); });
        function yOf(type, idx) { return ws.filter(function (x) { return x.type === type && (idx == null || x.config.deviceIdx === idx); })[0].y; }
        ok(yOf('stat-counter', '2174') < yOf('gauge', '1686') && yOf('gauge', '1686') <= yOf('text-sensor'), 'consumers: kpi, tile, text (text may fill the tile row gap)');
        ok(yOf('battery-status') < yOf('p1-electricity') && yOf('energy-dashboard') === yOf('battery-status'), 'top before pairs');
        /* cap 24: a pair is never split, a lone summary may remain */
        var tight = gen(owner(), ES_FULL, { cap: 24 }), tws = tight.layout.widgets;
        ok(tws.length <= 24);
        tws.filter(function (x) { return x.type === 'energy-chart'; }).forEach(function (c) {
            var sm = tws.filter(function (x) { return x.y === c.y && x.x + x.w === c.x && x.type !== 'energy-chart' && x.config.deviceIdx === c.config.deviceIdx; });
            eq([sm.length, c.w], [1, c.x === 4 || c.x === 16 ? 8 : 16], 'a chart always sits next to its summary');
        });
        for (var cp = 24; cp <= 48; cp++) {
            var rc = gen(owner(), ES_FULL, { cap: cp });
            rc.layout.widgets.filter(function (x) { return x.type === 'energy-chart'; }).forEach(function (c) {
                ok(rc.layout.widgets.some(function (x) { return x.y === c.y && x.x + x.w === c.x && x.type !== 'energy-chart' && x.config.deviceIdx === c.config.deviceIdx; }), 'cap ' + cp + ': chart keeps its summary');
            });
        }
        /* a meter whose chart the picker rejects (Type "Gas" is not a counter) appears once, unpaired, in the kpi band */
        var dv = owner(); dv[1] = dev(1434, 'Gas', 'Gas', 'Gas', null, [0]);
        var rg = gen(dv, ES_FULL);
        eq(rg.layout.widgets.filter(function (x) { return x.config.deviceIdx === '1434'; }).map(function (x) { return x.type; }), ['stat-counter']);
        var gx = rg.layout.widgets.filter(function (x) { return x.config.deviceIdx === '1434'; })[0];
        eq(rowsOf(rg).filter(function (r) { return r[0].y === gx.y; })[0].every(function (x) { return x.h === 2; }), true, 'kpi row is h2');
        eq(rg.layout.widgets.filter(function (x) { return x.type === 'energy-chart'; }).length, 3);
    })();
    /* escaping: names with markup never reach a config */
    var evil = gen([dev(70, '<img src=x onerror=1>', 'P1 Smart Meter', 'Energy')], null);
    ok(JSON.stringify(evil.layout.widgets.filter(function (x) { return x.type !== 'text-note'; }).map(function (x) { return x.config; })).indexOf('<') < 0);
})();

/* ── determinism ── */
(function () {
    var f = FIXTURES.mixed, g = JSON.parse(JSON.stringify(f));
    g.devices.reverse(); g.scenes.reverse(); g.plans.reverse();
    ALL.forEach(function (tpl) {
        var a = P.generate({ plans: f.plans, devices: f.devices, scenes: f.scenes, registry: REG }, { template: tpl });
        var a2 = P.generate({ plans: f.plans, devices: f.devices, scenes: f.scenes, registry: REG }, { template: tpl });
        var b = P.generate({ plans: g.plans, devices: g.devices, scenes: g.scenes, registry: REG }, { template: tpl });
        eq(a2, a, tpl + ' same input'); eq(b, a, tpl + ' shuffled input');
    });
    var big = FIXTURES.big, bs = JSON.parse(JSON.stringify(big)); bs.devices.sort(function () { return 0; }).reverse();
    eq(P.generate({ plans: bs.plans, devices: bs.devices, scenes: bs.scenes, registry: REG }, {}), P.generate({ plans: big.plans, devices: big.devices, scenes: big.scenes, registry: REG }, {}));
})();

/* ── limits: registry vs fallback, 12 to 24 column conversion ── */
(function () {
    eq(P.scaleW(6), 12); eq(P.scaleW(1), 2); eq(P.scaleW(12), 24);
    var d = P.limitsFor('dz-device', false, null), c = P.limitsFor('dz-device', true, null);
    eq([d.minW, d.maxW, c.minW], [4, 12, 2]);
    eq(P.limitsFor('energy-dashboard', false, null).maxW, 24);
    ['dz-device', 'dz-scene', 'dz-room', 'text-note', 'clock', 'p1-electricity', 'gas-summary', 'kwh-summary', 'setpoint', 'combo-thermostat', 'baro', 'energy-dashboard',
     'self-sufficiency', 'battery-status', 'gauge', 'stat-counter', 'text-sensor', 'energy-chart', 'energy-weather'].forEach(function (t) {
        eq(P.limitsFor(t, false, REG), P.limitsFor(t, false, null), t + ' registry == fallback');
    });
    eq(P.limitsFor('nope', false, null), null);
    /* a registry with different limits wins over the fallback */
    var wide = registryOf({ 'dz-device': { minW: 3, maxW: 4, minH: 2, maxH: 3 } });
    var r = P.generate({ plans: PLANS, devices: FIXTURES.one.devices, scenes: [], registry: wide }, { template: 'lights' });
    r.layout.widgets.filter(function (w) { return w.type === 'dz-device'; }).forEach(function (w) { ok(w.w >= 6 && w.w <= 8 && w.h <= 3); });
    /* unknown types are skipped and reported */
    var noCombo = registryOf({}, ['combo-thermostat', 'kwh-summary', 'text-note']);
    var rr = P.generate({ plans: PLANS, devices: small().devices, scenes: [], registry: noCombo }, { template: 'overview' });
    ok(rr.layout.widgets.every(function (w) { return w.type !== 'combo-thermostat' && w.type !== 'kwh-summary' && w.type !== 'text-note'; }));
    ok(rr.layout.widgets.some(function (w) { return w.type === 'setpoint'; }), 'setpoint stays when combo is unknown');
    ok(rr.skipped.some(function (s) { return /kwh-summary/.test(s.reason); }));
    ok(rr.skipped.some(function (s) { return /text-note/.test(s.reason); }));
})();

/* ── names ── */
(function () {
    var base = 'Nightglass – Overview';
    eq(P.uniqueName(base, []), base);
    eq(P.uniqueName(base, [base]), base + ' (2)');
    eq(P.uniqueName(base, [base.toUpperCase(), base + ' (2)']), base + ' (3)');
    eq(P.defaultName('lights', ['nightglass – lights per room']), 'Nightglass – Lights per room (2)');
    eq(P.defaultName('energy', ['x']), 'Nightglass – Energy');
})();

/* ── escaping ── */
(function () {
    var evil = '<img src=x onerror=1>';
    /* four lights: a room with one row of at most 3 tiles gets no header (short section), this one does */
    var devs = [dev(1, evil, 'Light/Switch', 'Switch', 'Dimmer', [2]), dev(2, 'ok', 'Temp', 'x', null, [2]), dev(3, 'l3', 'Light/Switch', 'Switch', 'Dimmer', [2]), dev(4, 'l4', 'Light/Switch', 'Switch', 'Dimmer', [2])];
    var plans = [{ idx: '2', Name: evil + 'Room <b>x</b>', Order: '1' }];
    var r = P.generate({ plans: plans, devices: devs, scenes: [], registry: REG }, {});
    var html = P.previewHtml(r, { esc: win.ngEsc });
    ok(html.indexOf('<img') < 0 && html.indexOf('&lt;img') >= 0, 'preview escapes names');
    var hdr = r.layout.widgets.filter(function (w) { return w.type === 'text-note'; })[0];
    var inner = hdr.config.content.replace(/^<span style="[^"]*">/, '').replace(/<\/span>$/, '');
    eq(inner, 'Room x', 'header text has no markup: ' + hdr.config.content);
    eq(P.headerText('<img src=x onerror=1>', 'Room'), 'Room');
    eq(P.headerText('A & B', 'Room'), 'A & B');
    /* & and quotes: escaped once in the text-note content, and they decode back to the original text */
    var nm = 'Tom & Jerry\'s "den"';
    eq(P.headerText(nm, 'Room'), nm);
    var r2 = P.generate({ plans: [{ idx: '2', Name: nm, Order: '1' }], devices: [dev(1, 'x', 'Temp', 'x', null, [2]), dev(2, 'y', 'Temp', 'x', null, [2]), dev(3, 'z', 'Temp', 'x', null, [2]), dev(4, 'w', 'Temp', 'x', null, [2])], scenes: [], registry: REG }, {});
    var h2 = r2.layout.widgets.filter(function (w) { return w.type === 'text-note'; })[0];
    var c2 = h2.config.content.replace(/^<span style="[^"]*">/, '').replace(/<\/span>$/, '');
    eq(c2, 'Tom &amp; Jerry&#39;s &quot;den&quot;');
    eq(c2.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'), nm);
    ok(!/[<>]/.test(c2));
})();

/* ── band engine: rowCounts, fitRow ── */
(function () {
    var TABLE = {
        4: [[1], [2], [3], [4], [3, 2], [3, 3], [4, 3], [4, 4], [3, 3, 3], [4, 3, 3], [4, 4, 3], [4, 4, 4], [4, 3, 3, 3]],
        6: [[1], [2], [3], [4], [5], [6], [4, 3], [4, 4], [5, 4], [5, 5], [6, 5], [6, 6], [5, 4, 4]]
    };
    [4, 6].forEach(function (per) {
        for (var n = 1; n <= 13; n++) {
            var c = P.rowCounts(n, per);
            eq(c.reduce(function (a, b) { return a + b; }, 0), n, 'sums to n ' + n + '/' + per);
            ok(c.every(function (v) { return [6, 5, 4, 3, 2, 1].indexOf(v) >= 0 && v <= per; }), 'sizes ' + n + '/' + per);
            if (n > 1) ok(c.indexOf(1) < 0, 'no row of one ' + n + '/' + per);
            ok(c.every(function (v, i) { return i === 0 || c[i - 1] >= v; }), 'largest first');
            eq(c, TABLE[per][n - 1], 'rowCounts ' + n + '/' + per);
        }
    });
    eq(P.rowCounts(5, 4), [3, 2]); eq(P.rowCounts(7, 4), [4, 3]); eq(P.rowCounts(11, 6), [6, 5]); eq(P.rowCounts(1, 4), [1]);
    eq(P.rowCounts(6, 6), [6]); eq(P.rowCounts(0, 4), []); eq(P.rowCounts(3, 2), [2, 1], 'unavoidable single at 2 per row');
    eq(P.rowCounts(9, 4), [3, 3, 3]); eq(P.rowCounts(13, 4), [4, 3, 3, 3]);

    function it(minW, maxW, minH, maxH) { return { limits: { minW: minW, maxW: maxW, minH: minH || 1, maxH: maxH || 8 } }; }
    eq(P.fitRow([it(4, 24), it(4, 24)], 3), { widths: [12, 12], gap: 0 });
    eq(P.fitRow([it(4, 24), it(4, 24), it(4, 24)], 3), { widths: [8, 8, 8], gap: 0 });
    eq(P.fitRow([it(4, 8), it(4, 24)], 3), { widths: [8, 16], gap: 0 }, 'cap on the first falls back to 8+16');
    eq(P.fitRow([it(4, 24), it(4, 8)], 3), { widths: [16, 8], gap: 0 }, 'cap on the second falls back to 16+8');
    var capped = P.fitRow([it(4, 8), it(4, 8)], 3);
    eq(capped.widths.reduce(function (a, b) { return a + b; }, 0) + capped.gap, 24); ok(capped.gap > 0, 'clamped row leaves a gap at the end');
    eq(P.fitRow([it(4, 6)], 3), { widths: [6], gap: 18 });
    eq(P.fitRow([it(4, 24), it(4, 24)], 3, [[8, 16], [12, 12]]), { widths: [8, 16], gap: 0 }, 'custom split order');
    /* self-sufficiency has minW 6: it never gets 4 */
    var ss = { limits: P.limitsFor('self-sufficiency', false, null) }, tl = { limits: P.limitsFor('dz-device', false, null) };
    eq(ss.limits.minW, 6);
    ok(P.fitRow([tl, tl, tl, tl, tl, ss], 3) === null, 'six across would need a 4 for self-sufficiency');
    var f4 = P.fitRow([ss, tl, tl, tl], 3); ok(f4.widths[0] >= 6);
    eq(P.fitRow([ss, tl, tl], 3).widths, [8, 8, 8]);
    eq(P.fitRow([tl, tl, tl, tl, tl], 3), { widths: [4, 4, 4, 4, 4], gap: 4 }, 'five across: the 4 family, 4 columns left');
    ok(P.fitRow([tl, tl, tl, tl, tl, tl, tl], 3) === null, 'no row of seven');
    ok(P.fitRow([it(4, 24, 3, 3)], 2) === null, 'item rejects h');
    eq(Object.keys(P.SPLITS).map(Number), [1, 2, 3, 4, 5, 6]);
    eq(P.SPLITS[5], [[4, 4, 4, 4, 4]]);
    eq(P.SPLITS[4], [[6, 6, 6, 6]]); eq(P.SPLITS[3], [[8, 8, 8]]); eq(P.SPLITS[2][0], [12, 12]);
    /* row plans: column edges on the 6/12/18 or 8/16 family (no 5/5/5/5/4); 5 items are one row of 4-wide tiles (gap 4), 7 are 4 + 3 */
    eq(P.SPLIT_SIZES, [6, 5, 4, 3, 2, 1]);
    [[5, 6, [5]], [7, 6, [4, 3]], [8, 6, [4, 4]], [9, 6, [5, 4]], [11, 6, [6, 5]], [5, 4, [3, 2]], [10, 4, [4, 3, 3]]].forEach(function (c) { eq(P.rowCounts(c[0], c[1], P.SPLIT_SIZES), c[2], 'SPLIT_SIZES rowCounts ' + c[0] + '/' + c[1]); });
    /* beside a 6 wide panel the main area is 18: rows of 3 at most (6/6/6), 6/12 for unequal items and 9/9 for two of one type, 4/4/4/6 for four, never 5/5/4/4 */
    eq(P.fitRow([tl, tl], 3, null, 18).widths, [9, 9]); eq(P.fitRow([tl, { widget: 'gauge', limits: tl.limits }], 3, null, 18).widths, [12, 6]); eq(P.fitRow([tl, tl, tl, tl], 3, null, 18).widths, [4, 4, 4, 6]); eq(P.fitRow([tl, tl, tl], 3, null, 18).widths, [6, 6, 6]);
    eq(P.fitRow([tl, tl], 3, null, 16).widths, [8, 8]); eq(P.fitRow([tl, tl, tl, tl], 3, null, 16).widths, [4, 4, 4, 4]);
    eq(P.BAND_SPEC.pair, { h: 4, hFallback: 3, hDense: 3 });
    ok(!('spacer' in P.BAND_SPEC), 'no spacer band');
    eq(P.BAND_SPEC.header.h, 1);
})();

/* ── invariants over fixtures x templates x density x compact x cap x registry (one matrix) ── */
(function () {
    var checked = 0, SPEC = P.BAND_SPEC;
    function specH(band, dens) { var s = SPEC[band]; return dens === 'dense' && s.hDense != null ? s.hDense : s.h; }
    /* heights a band may have for the active density; res.bands tags every widget with the band of its row */
    function bandHs(band, dens) {
        if (band === 'hero') return dens === 'dense' ? [specH('hero', dens), SPEC.hero.hTall] : [SPEC.hero.h];
        if (band === 'feature') return [specH('feature', dens), 4];            /* never below h4 (energy-dashboard floor) */
        if (band === 'pair') return [specH('pair', dens), SPEC.pair.hFallback];
        if (band === 'list') return [specH('list', dens), 2, 3, 4, 5, 6, 7, 8];   /* a quick-stat row is ceil(n / 2) high, clamped to 2..8 */
        return [specH(band, dens)];
    }
    Object.keys(FIXTURES).forEach(function (fx) {
        ALL.forEach(function (tpl) {
            ['comfortable', 'dense'].forEach(function (dens) {
                [true, false].forEach(function (compact) {
                    [24, 48].forEach(function (cap) {
                        [REG, null].forEach(function (reg) {
                          [['off', 'right'], ['auto', 'right'], ['auto', 'left'], ['all', 'right'], ['all', 'left']].forEach(function (rp) {
                            var label = fx + '/' + tpl + '/' + dens + '/' + compact + '/' + cap + (reg ? '/reg' : '/fb') + '/' + rp.join('-');
                            var input = Object.assign({ plans: FIXTURES[fx].plans, devices: FIXTURES[fx].devices, scenes: FIXTURES[fx].scenes, registry: reg }, extraOf(FIXTURES[fx]));
                            var opts = { template: tpl, density: dens, compact: compact, cap: cap, roomPanel: rp[0], panelSide: rp[1] };
                            var res = P.generate(input, opts);
                            eq(P.generate(input, opts), res, label + ' deterministic');
                            invariants(res, reg, { cap: cap }, label);
                            if (rp[0] === 'off' || /^(energy|insights|temperature|weather|system)$/.test(tpl)) eq(res.panel, null, label + ' no panel');
                            var R = regionsOf(res), ws = R.main, rows = {};
                            ws.forEach(function (w) { (rows[w.y] = rows[w.y] || []).push(w); });
                            ws.forEach(function (w) {
                                if (w.type === 'text-note') ok(res.labels[w.id], label + ' no empty text-note');
                                /* quick-actions is a small block, at most 6 of 24 columns, and never alone in a row with empty columns */
                                if (w.type === 'quick-actions') {
                                    ok(w.w <= 6, label + ' quick-actions at most 6 wide: ' + w.w);
                                    var qrow = rows[w.y], qsum = qrow.reduce(function (a, x) { return a + x.w; }, 0);
                                    ok(qrow.length > 1 && qsum > R.mainW - 6, label + ' quick-actions shares a full row (' + qrow.length + ' cells, ' + qsum + '/' + R.mainW + ')');
                                }
                                /* a pair is never split: the chart and the summary of one device share a row */
                                if (tpl !== 'insights' && w.type === 'energy-chart' && w.config.deviceIdx != null) {
                                    var mates = ws.filter(function (x) { return x !== w && x.type !== 'energy-chart' && x.config.deviceIdx === w.config.deviceIdx; });
                                    mates.forEach(function (x) { eq(x.y, w.y, label + ' pair split'); });
                                }
                            });
                            Object.keys(rows).forEach(function (y) {
                                var row = rows[y], sum = row.reduce(function (a, w) { return a + w.w; }, 0), h = row[0].h;
                                if (sum < R.mainW) ok(res.warnings.some(function (w) { return w.y === +y && w.gap === R.mainW - sum; }), label + ' gap is in warnings (y ' + y + ')');
                                if (row[0].type === 'text-note') { eq(h, SPEC.header.h, label + ' header h'); eq(row.length, 1); eq(row[0].w, R.mainW); }
                                else {
                                    var degraded = res.warnings.some(function (w) { return w.y === +y && w.degraded; });
                                    var tags = row.map(function (w) { return res.bands[w.id]; });
                                    ok(tags.every(function (t) { return t && t === tags[0]; }), label + ' one band per row: ' + tags.join());
                                    var bhs = bandHs(tags[0], tpl === 'wallpanel' ? 'comfortable' : dens);
                                    /* wall panel with rooms: the main area grows to the panel's minimum height, so a row may be taller than its band */
                                    /* a short band's row (tile, kpi, text) may take the height of a chart row it pulled a chart from (healGaps) */
                                    ok(degraded || bhs.indexOf(h) >= 0 || (/^(tile|compact|kpi|text)$/.test(tags[0]) && bandHs('chart', dens).indexOf(h) >= 0) || (tpl === 'wallpanel' && res.panel && h > Math.min.apply(null, bhs)), label + ' band ' + tags[0] + ' height ' + h + ' ' + row.map(function (w) { return w.type; }).join());
                                    if (row.some(function (w) { return w.type === 'energy-dashboard'; })) ok(h >= 4, label + ' energy-dashboard at h4 or more');
                                }
                                checked++;
                            });
                            res.warnings.forEach(function (w) { ok(w.panel || w.panelNone || rows[w.y], label + ' warning points at a row'); });
                          });
                        });
                    });
                });
            });
        });
    });
    ok(checked > 500, 'property loop checked rows: ' + checked);
    /* density sets the tile row size: 4 per row w6 comfortable, 6 per row w4 dense */
    var six = []; for (var i = 0; i < 12; i++) six.push(dev(3000 + i, 'Dim ' + i, 'Light/Switch', 'Switch', 'Dimmer', [2]));
    var d1 = P.generate({ plans: PLANS, devices: six, scenes: [], registry: REG }, { template: 'lights', density: 'comfortable' });
    var d2 = P.generate({ plans: PLANS, devices: six, scenes: [], registry: REG }, { template: 'lights', density: 'dense' });
    eq(d1.layout.widgets.filter(function (w) { return w.type === 'dz-device'; }).map(function (w) { return w.w; }), [6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6]);
    eq(d2.layout.widgets.filter(function (w) { return w.type === 'dz-device'; }).map(function (w) { return w.w; }), [4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4]);
    ok(d1.layout.widgets.every(function (w) { return w.h === 3 || w.type === 'text-note'; }));
})();

/* ── headers, spacers, cap, order ── */
(function () {
    var plans = [{ idx: '2', Name: 'Living', Order: '1' }, { idx: '3', Name: '<script>alert(1)</script>Kitchen', Order: '2' }];
    /* four lights per room: a section of one row of at most 3 widgets has no header of its own (see "short sections") */
    var devs = [dev(1, 'A', 'Light/Switch', 'Switch', 'Dimmer', [2]), dev(2, 'B', 'Light/Switch', 'Switch', 'Dimmer', [3])];
    for (var e = 0; e < 3; e++) devs.push(dev(10 + e, 'A' + e, 'Light/Switch', 'Switch', 'Dimmer', [2]), dev(20 + e, 'B' + e, 'Light/Switch', 'Switch', 'Dimmer', [3]));
    var r = P.generate({ plans: plans, devices: devs, scenes: [], registry: REG }, { template: 'lights' });
    var notes = r.layout.widgets.filter(function (w) { return w.type === 'text-note'; });
    eq(notes.length, 2, 'two headers, no spacer');
    eq(notes[0].config, { content: '<span style="font-variant:small-caps;letter-spacing:.06em;font-weight:600">Living</span>', fontSize: 14, textAlign: 'left', verticalAlign: 'bottom', showDivider: true });
    ok(!('textColor' in notes[0].config));
    eq([notes[0].w, notes[0].h], [24, 1]);
    eq(notes[1].config.content, '<span style="font-variant:small-caps;letter-spacing:.06em;font-weight:600">alert(1) Kitchen</span>');
    ok(notes[1].config.content.indexOf('<script') < 0, 'script neutralised');
    eq(notes[1].y, notes[0].y + 1 + 3, 'the next section follows the first one directly');
    ok(r.layout.widgets.every(function (w) { return w.type !== 'text-note' || r.labels[w.id]; }), 'no empty text-note');
    eq(P.generate({ plans: plans, devices: devs, scenes: [], registry: REG }, { template: 'lights', headers: false }).layout.widgets.filter(function (w) { return w.type === 'text-note'; }), [], 'no spacer without headers');
    /* spacers count toward the cap */
    var plans2 = [], devs2 = [];
    for (var i = 1; i <= 5; i++) { plans2.push({ idx: String(i), Name: 'R' + i, Order: String(i) }); for (var q = 0; q < 4; q++) devs2.push(dev(100 * i + q, 'D' + i + q, 'Light/Switch', 'Switch', 'Dimmer', [i])); }
    var rc = P.generate({ plans: plans2, devices: devs2, scenes: [], registry: REG }, { template: 'lights', cap: 24, roomPanel: 'off' });
    eq(rc.layout.widgets.length, 24, '5 sections of a header and 4 devices: the 24th widget is the last one that fits');
    eq(rc.skipped.length, 1);
    /* order: kpi before tile before compact before text before charts */
    var mix = [];
    for (var k = 0; k < 4; k++) mix.push(dev(200 + k, 'Lamp ' + k, 'Light/Switch', 'Switch', 'On/Off', [2]));
    mix.push(dev(210, 'Dim', 'Light/Switch', 'Switch', 'Dimmer', [2]), dev(211, 'Txt', 'General', 'Text', null, [2]), dev(212, 'Temp', 'Temp', 'x', null, [2]), dev(213, 'Pwr', 'P1 Smart Meter', 'Energy', null, [2]));
    var ro = P.generate({ plans: plans, devices: mix, scenes: [], registry: REG }, { template: 'overview', hero: false });
    var seq = ro.layout.widgets.filter(function (w) { return w.type !== 'text-note'; }).map(function (w) { return w.type + ':' + w.h; });
    var firstOf = function (t) { return seq.findIndex(function (x) { return x.indexOf(t) === 0; }); };
    ok(firstOf('dz-device:3') >= 0 && firstOf('dz-device:2') > firstOf('dz-device:3'), 'tiles before compact: ' + seq.join());
    ok(seq.join().indexOf('dz-device:2') < seq.join().lastIndexOf('dz-device:2') + 1);
    var last = seq[seq.length - 1]; eq(last, 'dz-device:2', 'compact / text after the tiles');
    /* the energy template: kpi rows come before tile rows, pairs after */
    var en = P.generate({ plans: PLANS, devices: [dev(1, 'Power', 'P1 Smart Meter', 'Energy'), dev(2, 'Solar', 'General', 'kWh'), dev(3, 'Heat pump', 'Usage', 'Electric'), dev(4, 'Cop', 'General', 'Custom Sensor')], scenes: [], registry: REG }, { template: 'energy' });
    ok(en.layout.widgets.length > 0);
    /* determinism */
    eq(JSON.stringify(P.generate({ plans: plans2, devices: devs2, scenes: [], registry: REG }, { template: 'lights', cap: 30 })),
       JSON.stringify(P.generate({ plans: plans2, devices: devs2.slice().reverse(), scenes: [], registry: REG }, { template: 'lights', cap: 30 })));
})();

/* ── compact dashboards: dense default, band heights, merged rows, hero, sensors, feature row ── */
/* a house with the outdoor sensors a weather station and an indoor Netatmo-style sensor bring: Living has a Temp+Humidity+Baro
   (indoor), 700 is an unnamed 'Temperature' with no plan on Buienradar hardware 7, shared with a Wind device (outdoor by hardware),
   UV, a Baro, an indoor lux sensor, favourites, four cameras (one disabled), two kWh plugs, batteries */
function outdoorFixture() {
    var plans = [{ idx: '2', Name: 'Living', Order: '1' }, { idx: '3', Name: 'Kitchen', Order: '2' }, { idx: '6', Name: 'Hall', Order: '3' }];
    var devs = [
        dev(101, 'Living lamp', 'Light/Switch', 'Switch', 'Dimmer', [2], { Favorite: 1 }),
        dev(102, 'Living sofa', 'Light/Switch', 'Switch', 'On/Off', [2], { Favorite: 1 }),
        dev(103, 'Kitchen lamp', 'Light/Switch', 'Switch', 'Dimmer', [3]),
        dev(104, 'Kitchen plug', 'Light/Switch', 'Switch', 'On/Off', [3], { Favorite: 1 }),
        dev(110, 'Living climate', 'Temp + Humidity + Baro', 'THB1 - BTHR918', null, [2]),
        dev(111, 'Kitchen temp', 'Temp', 'LaCrosse TX3', null, [3]),
        dev(112, 'Living setpoint', 'Setpoint', 'SetPoint', null, [2]),
        dev(120, 'Hall lux', 'Lux', 'Lux', null, [6]),
        dev(700, 'Temperature', 'Temp', 'LaCrosse TX3', null, [0], { HardwareType: 'Buienradar', HardwareID: 7 }),
        dev(701, 'Wind', 'Wind', 'TFA', null, [0], { HardwareType: 'Buienradar', HardwareID: 7 }),
        dev(702, 'UV', 'UV', 'UVN800', null, [0], { HardwareType: 'Buienradar', HardwareID: 7 }),
        dev(703, 'Barometer', 'General', 'Barometer', null, [0], { HardwareType: 'Buienradar', HardwareID: 7 }),
        dev(704, 'Rain', 'Rain', 'TFA', null, [0], { HardwareType: 'Buienradar', HardwareID: 7 }),
        dev(710, 'Plug A', 'General', 'kWh', 'Energy', [0], { SwitchTypeVal: 0, CounterToday: '1.2 kWh' }),
        dev(711, 'Plug B', 'General', 'kWh', 'Energy', [0], { SwitchTypeVal: 0, CounterToday: '0.4 kWh' }),
        dev(720, 'Door sensor', 'Light/Switch', 'Switch', 'Contact', [2], { BatteryLevel: 20 }),
        dev(721, 'Motion', 'Light/Switch', 'Switch', 'Motion Sensor', [3], { BatteryLevel: 90, HaveTimeout: true })
    ];
    return { plans: plans, devices: devs, scenes: [{ idx: '1', Name: 'Movie', Type: 'Scene' }, { idx: '2', Name: 'Night', Type: 'Scene' }, { idx: '3', Name: 'Away', Type: 'Group' }],
             cameras: [{ idx: '4', Name: 'Garage', Enabled: 'true' }, { idx: '1', Name: 'Door', Enabled: 'true' }, { idx: '3', Name: 'Old', Enabled: 'false' }, { idx: '2', Name: 'Back', Enabled: 'true' }, { idx: '5', Name: 'Zed', Enabled: 'true' }],
             forecastLocation: true, isAdmin: true };
}
function houseFixture() {
    var plans = [{ idx: '2', Name: 'Living', Order: '1' }, { idx: '3', Name: 'Kitchen', Order: '2' }, { idx: '4', Name: 'Bedroom', Order: '3' },
                 { idx: '5', Name: 'Buiten', Order: '4' }, { idx: '6', Name: 'Office', Order: '5' }], devs = [], n = 1;
    function add(name, type, sub, sw, p) { devs.push(dev(n++, name, type, sub, sw, [p])); }
    ['Ceiling', 'Sofa', 'TV'].forEach(function (x) { add('Living ' + x, 'Light/Switch', 'Switch', 'Dimmer', 2); });
    add('Living mode', 'Light/Switch', 'Switch', 'Selector', 2);
    ['Lamp', 'Plug', 'Window', 'Motion'].forEach(function (x, i) { add('Living ' + x, 'Light/Switch', 'Switch', ['On/Off', 'On/Off', 'Contact', 'Motion Sensor'][i], 2); });
    add('Living temp', 'Temp', 'LaCrosse', null, 2); add('Living setpoint', 'Setpoint', 'SetPoint', null, 2);
    ['Counter', 'Hood'].forEach(function (x) { add('Kitchen ' + x, 'Light/Switch', 'Switch', 'Dimmer', 3); });
    ['Plug', 'Coffee', 'Fridge door'].forEach(function (x, i) { add('Kitchen ' + x, 'Light/Switch', 'Switch', i === 2 ? 'Contact' : 'On/Off', 3); });
    add('Kitchen temp', 'Temp', 'LaCrosse', null, 3);
    add('Bedroom light', 'Light/Switch', 'Switch', 'Dimmer', 4); add('Bedroom lamp', 'Light/Switch', 'Switch', 'On/Off', 4);
    add('Bedroom blinds', 'Light/Switch', 'Switch', 'Blinds', 4); add('Bedroom temp', 'Temp', 'LaCrosse', null, 4);
    add('Buiten temp', 'Temp', 'LaCrosse', null, 5); add('Wind', 'Wind', 'TFA', null, 5); add('Rain', 'Rain', 'TFA', null, 5);
    add('Power', 'P1 Smart Meter', 'Energy', null, 2);
    for (var i = 0; i < 13; i++) add('Office thing ' + i, 'Light/Switch', 'Switch', 'On/Off', 6);
    return { plans: plans, devices: devs, scenes: [{ idx: '1', Name: 'Movie', Type: 'Scene' }, { idx: '2', Name: 'Night', Type: 'Scene' }] };
}
function totalRows(res) { return res.layout.widgets.reduce(function (a, w) { return Math.max(a, w.y + w.h); }, 0); }
(function () {
    var hf = houseFixture(), input = { plans: hf.plans, devices: hf.devices, scenes: hf.scenes, registry: REG };
    /* no density option means dense */
    /* the pre-summary layout: Summary lists off (the new default adds an "At a glance" row, tested below) */
    function g(o) { return P.generate(input, Object.assign({ summaryLists: false, roomPanel: 'off' }, o)); }
    eq(g({}), g({ density: 'dense' }), 'dense is the default');
    ok(JSON.stringify(g({})) !== JSON.stringify(g({ density: 'comfortable' })), 'comfortable differs');
    var dflt = g({}), ws = dflt.layout.widgets;
    var top = ws.filter(function (w) { return w.y === 0; });
    eq(top.length, 4, 'hero row of 4');
    eq(top.map(function (w) { return w.h; }), [3, 3, 3, 3], 'hero with p1 and a combo is h3');
    /* no empty text-note, no header over a room widget, rooms of 13 collapse into a list-layout dz-room */
    ok(ws.every(function (w) { return w.type !== 'text-note' || dflt.labels[w.id]; }), 'no empty text-note');
    var room = ws.filter(function (w) { return w.type === 'dz-room'; });
    eq(room.length, 1); eq([room[0].h, room[0].config.layout, room[0].config.planIdx], [4, true, '6']);
    ok(!ws.some(function (w) { return w.type === 'text-note' && dflt.labels[w.id] === 'Office'; }), 'a room-only section has no header');
    eq(dflt.layout.widgets.filter(function (w) { return w.type === 'text-note'; }).map(function (w) { return dflt.labels[w.id]; }), ['Living', 'Kitchen', 'Bedroom'],
       'headers for the rooms with more than one row of 3; the short sections (Buiten, Unassigned) have none');
    eq(dflt.sections.map(function (s) { return s.key; }), ['scenes', '2', '3', '4', '5', '6'], 'the scenes lead the page');
    ok(totalRows(dflt) <= 30, 'a typical house stays compact: ' + totalRows(dflt));
    ok(totalRows(dflt) < totalRows(g({ density: 'comfortable' })));
    /* hero height: h2 without combo / setpoint / gauge / p1, h3 with one of them */
    var plain = [dev(1, 'Buiten temp', 'Temp', 'x', null, [4]), dev(2, 'Lamp', 'Light/Switch', 'Switch', 'Dimmer', [2]), dev(3, 'Dim 2', 'Light/Switch', 'Switch', 'Dimmer', [2])];
    function heroOf(devs, o) { var r = P.generate({ plans: PLANS, devices: devs, scenes: [], registry: REG }, o || {}); return r.layout.widgets.filter(function (w) { return w.y === 0; }); }
    var h2 = heroOf(plain); eq(h2.map(function (w) { return w.type; }), ['clock', 'dz-device']); eq(h2.map(function (w) { return w.h; }), [2, 2], 'hero h2');
    eq(heroOf(plain, { density: 'comfortable' }).map(function (w) { return w.h; }), [3, 3], 'comfortable hero h3');
    var withP1 = heroOf(plain.concat([dev(4, 'Power', 'P1 Smart Meter', 'Energy', null, [2])]));
    eq(withP1.map(function (w) { return w.h; }), [3, 3, 3], 'hero with p1 is h3');
    /* sensors are compact tiles only when the compact option is on */
    var sens = [dev(1, 'T1', 'Temp', 'x', null, [2]), dev(2, 'T2', 'Temp', 'x', null, [2]), dev(3, 'Wind', 'Wind', 'TFA', null, [2]), dev(4, 'Meter', 'RFXMeter', 'counter', null, [2])];
    function sensOf(o) { return P.generate({ plans: PLANS, devices: sens, scenes: [], registry: REG }, Object.assign({ hero: false }, o)).layout.widgets.filter(function (w) { return w.type === 'dz-device'; }); }
    var on = sensOf({}), off = sensOf({ compact: false });
    ok(on.length === 4 && on.every(function (w) { return w.config.compact === true && w.h === 2; }), 'sensors compact h2');
    ok(off.length === 4 && off.every(function (w) { return w.config.compact === undefined && w.h === 3; }), 'sensors are normal tiles without the compact option');
    eq(P.classify(dev(1, 'T', 'Temp', 'x')).compact, true);
    /* merged-row rule: tiles and compacts together when that is shorter, separate rows otherwise */
    function rowsOf(res) { var m = {}; res.layout.widgets.filter(function (w) { return w.type !== 'text-note'; }).forEach(function (w) { (m[w.y] = m[w.y] || []).push(w); }); return Object.keys(m).map(Number).sort(function (a, b) { return a - b; }).map(function (y) { return m[y]; }); }
    function mix(nDim, nSw) {
        var d = [], i;
        for (i = 0; i < nDim; i++) d.push(dev(10 + i, 'Dim ' + i, 'Light/Switch', 'Switch', 'Dimmer', [2]));
        for (i = 0; i < nSw; i++) d.push(dev(50 + i, 'Sw ' + i, 'Light/Switch', 'Switch', 'On/Off', [2]));
        return rowsOf(P.generate({ plans: PLANS, devices: d, scenes: [], registry: REG }, { template: 'lights' }));
    }
    var m1 = mix(1, 2);
    eq(m1.length, 1, 'one dimmer and two switches: one merged tile row'); eq(m1[0].map(function (w) { return [w.h, !!w.config.compact]; }), [[3, false], [3, true], [3, true]]);
    var m2 = mix(4, 6);
    eq(m2.map(function (r) { return [r.length, r[0].h]; }), [[4, 3], [6, 2]], 'separate tile and compact rows when merging would be taller');
    eq(m2[1].every(function (w) { return w.config.compact === true; }), true, 'compact items keep compact: true');
    /* two room-only sections side by side share a row (3 per row), a lone one is full width */
    var rp = [], rd = [];
    for (var ri = 1; ri <= 4; ri++) { rp.push({ idx: String(ri), Name: 'R' + ri, Order: String(ri) }); for (var rj = 0; rj < 13; rj++) rd.push(dev(ri * 100 + rj, 'x' + ri + '_' + rj, 'Light/Switch', 'Switch', 'Dimmer', [ri])); }
    eq(rowsOf(P.generate({ plans: rp, devices: rd, scenes: [], registry: REG }, { template: 'lights', roomPanel: 'off' })).map(function (r) { return r.map(function (w) { return w.w; }); }), [[12, 12], [12, 12]], 'four rooms: 2 + 2');
    eq(rowsOf(P.generate({ plans: rp.slice(0, 3), devices: rd.slice(0, 39), scenes: [], registry: REG }, { template: 'lights', roomPanel: 'off' })).map(function (r) { return r.map(function (w) { return w.w; }); }), [[8, 8, 8]], 'three rooms in a row of w8');
    eq(rowsOf(P.generate({ plans: rp.slice(0, 1), devices: rd.slice(0, 13), scenes: [], registry: REG }, { template: 'lights', roomPanel: 'off' })).map(function (r) { return r.map(function (w) { return w.w; }); }), [[24]]);
    /* a room between normal sections keeps its place */
    var mixed = rd.slice(0, 13).concat([dev(900, 'Solo', 'Light/Switch', 'Switch', 'Dimmer', [2])]);
    eq(P.generate({ plans: rp, devices: mixed, scenes: [], registry: REG }, { template: 'lights', roomPanel: 'off' }).layout.widgets.map(function (w) { return w.type; }), ['dz-room', 'dz-device']);   /* a lone single-tile section has no header */
    /* comfortable: no spacers either, old heights */
    var cmf = g({ density: 'comfortable' });
    ok(cmf.layout.widgets.every(function (w) { return w.type !== 'text-note' || cmf.labels[w.id]; }), 'comfortable has no spacers');
    eq(cmf.layout.widgets.filter(function (w) { return w.type === 'dz-room'; })[0].h, 8);
    /* the preview shows headers and skips nothing else */
    var html = P.previewHtml(dflt, { esc: win.ngEsc });
    var nHead = dflt.layout.widgets.filter(function (w) { return dflt.kinds && dflt.kinds[w.id] === 'header'; }).length;
    ok(nHead > 0 && html.split('dzw-pv--header').length - 1 === nHead, 'one header card per res.kinds header: ' + nHead);
    ok((html.match(/class="dzw-pv /g) || []).length === dflt.layout.widgets.length, 'every widget is previewed');
})();

/* ── headerless sections keep their header when the section before them was cut by the cap ── */
(function () {
    function items(prefix, n) { var out = []; for (var i = 0; i < n; i++) out.push({ kind: 'device', idx: prefix + i, name: prefix + i, widget: 'dz-device', role: 'other', compact: false, wide: false, config: { deviceIdx: prefix + i }, rank: i }); return out; }
    function lay(cap, secs) { return P.layoutSections([], secs, { template: 'energy', density: 'dense', headers: true, cap: cap }, REG); }
    function texts(r) { return Object.keys(r.labels).map(function (k) { return r.labels[k]; }); }
    /* four items each: a section of one row of at most 3 widgets has no header of its own */
    var a = items('a', 4), b = items('b', 4), c = items('c', 4);
    var full = lay(20, [{ key: 'x', title: 'X', items: a }, { key: 'y', title: 'Y', items: b, headerless: true }]);
    eq(texts(full), ['X'], 'headerless follows a section that emitted');
    eq(full.widgets.length, 9);
    var first = lay(20, [{ key: 'y', title: 'Y', items: b, headerless: true }]);
    eq(texts(first), ['Y'], 'a headerless first section keeps its header');
    /* cap 5: X takes header + 4 items; the middle section is cut (no slot left); the headerless one is not placed headerless */
    var cut = lay(5, [{ key: 'x', title: 'X', items: a }, { key: 'm', title: 'M', items: b }, { key: 'y', title: 'Y', items: c, headerless: true }]);
    eq(texts(cut), ['X']); eq(cut.widgets.length, 5, 'nothing is placed without its header');
    eq(cut.dropped.map(function (d) { return d.item.idx; }), ['b0', 'b1', 'b2', 'b3', 'c0', 'c1', 'c2', 'c3']);
})();

/* ── export ── */
(function () {
    var j = JSON.parse(P.buildExport('N', 18714, { version: 2, widgets: [] }));
    eq(Object.keys(j), ['name', 'domoticzRevision', 'layout']); eq(j.domoticzRevision, 18714);
})();

/* ── save flow ── */
function makeEnv(o) {
    o = o || {};
    var calls = [], store = (o.list || []).slice(), n = 0;
    var env = {
        calls: calls, store: store,
        listLayouts: function () { calls.push('list'); return o.listFail ? Promise.reject(o.listFail) : Promise.resolve(store.slice()); },
        newId: function () { return o.ids ? o.ids[n++] : 'id-new-' + (n++); },
        saveLayout: function (meta, layout) {
            calls.push('save'); env.meta = meta; env.layout = layout;
            if (o.saveFail) return Promise.reject(o.saveFail);
            store.push({ id: meta.id, name: meta.name }); return Promise.resolve({ status: 'OK' });
        },
        readBack: function (id) { calls.push('read'); return Promise.resolve(JSON.stringify({ widgets: new Array(o.readCount == null ? env.layout.widgets.length : o.readCount).fill({}) })); },
        deleteLayout: function () { calls.push('DELETE'); }, copyLayout: function () { calls.push('COPY'); }
    };
    return env;
}
var LAY = P.generate({ plans: PLANS, devices: small().devices, scenes: [], registry: REG }, {}).layout;
later('save ok', function () {
    var env = makeEnv({ list: [{ id: 'old1', name: 'Home', isDefault: true }], ids: ['old1', 'fresh-1'] });
    return P.saveFlow(env, 'My board', LAY).then(function (r) {
        ok(r.ok && r.id === 'fresh-1' && r.count === LAY.widgets.length);
        eq(env.meta, { id: 'fresh-1', name: 'My board', isDefault: false });
        eq(env.calls, ['list', 'save', 'read']);
        eq(env.store.map(function (l) { return l.id; }), ['old1', 'fresh-1']);
    });
});
later('save mismatch', function () {
    var env = makeEnv({ readCount: LAY.widgets.length - 1 });
    return P.saveFlow(env, 'B', LAY).then(function (r) { eq([r.ok, r.reason, r.saved, r.expected, r.got], [false, 'mismatch', true, LAY.widgets.length, LAY.widgets.length - 1]); ok(env.calls.indexOf('DELETE') < 0); eq(env.calls.filter(function (c) { return c === 'save'; }).length, 1, 'no retry'); });
});
later('no identity (pre-check)', function () {
    var env = makeEnv({ listFail: { status: 'ERR', error: 'no_identity' } });
    return P.saveFlow(env, 'B', LAY).then(function (r) { eq([r.ok, r.reason], [false, 'no_identity']); eq(env.calls, ['list']); ok(/Sign in with a user account to save; you can still download the JSON/.test(P.MESSAGES.no_identity)); });
});
later('no identity (save)', function () {
    var env = makeEnv({ saveFail: { httpStatus: 403 } });
    return P.saveFlow(env, 'B', LAY).then(function (r) { eq(r.reason, 'no_identity'); eq(env.store.length, 0); });
});
later('name taken', function () {
    var env = makeEnv({ list: [{ id: 'a', name: 'Nightglass – Overview' }] });
    return P.saveFlow(env, 'nightglass – overview', LAY).then(function (r) { eq([r.reason, r.suggest], ['name_taken', 'nightglass – overview (2)']); eq(env.calls, ['list']); });
});
later('other errors', function () {
    return Promise.all([
        P.saveFlow(makeEnv({ saveFail: 'Boom' }), 'B', LAY), P.saveFlow(makeEnv({ saveFail: new TypeError('x') }), 'B', LAY),
        P.saveFlow(makeEnv({ ids: ['a', 'a', 'a', 'a', 'a', 'a', 'a'], list: [{ id: 'a', name: 'z' }] }), 'B', LAY), P.saveFlow(makeEnv(), '  ', LAY)
    ]).then(function (r) { eq(r.map(function (x) { return x.reason; }), ['refused', 'create_unknown', 'id_clash', 'noname']); });
});

/* ── replace the open dashboard ── */
var OLD_LAYOUT = JSON.stringify({ widgets: [{ id: 'a', type: 'x' }, { id: 'b', type: 'y' }, { id: 'c', type: 'z' }] });
function makeUpdateEnv(o) {
    o = o || {};
    var calls = [];
    var server = o.server || { id: 'dash-1', name: 'Home', isDefault: false, updated: 't1', layout: OLD_LAYOUT };
    var list = o.list || [{ id: 'dash-1', name: 'Home', isDefault: server.isDefault }, { id: 'other', name: 'Other', isDefault: false }];
    var env = {
        calls: calls, server: server, updates: [],
        isEditing: function () { return !!o.editing; },
        leaveEdit: function () { calls.push('leave'); return o.leaveFail ? Promise.reject(o.leaveFail) : Promise.resolve(true); },
        listLayouts: function () { calls.push('list'); return Promise.resolve(list.slice()); },
        readLayout: function (id) {
            calls.push('read');
            if (o.readFail && calls.filter(function (c) { return c === 'read'; }).length >= (o.readFailAt || 1)) return Promise.reject(o.readFail);
            return Promise.resolve({ id: id, name: server.name, isDefault: server.isDefault, updated: server.updated, layout: server.layout });
        },
        updateLayout: function (meta, layout) {
            calls.push('update'); env.updates.push({ meta: meta, layout: layout });
            if (o.updateFail) return Promise.reject(o.updateFail);
            server.layout = typeof layout === 'string' ? layout : JSON.stringify(layout);
            return Promise.resolve({ status: 'OK' });
        },
        readBack: function () {
            calls.push('read');
            if (o.readBackFail) return Promise.reject(o.readBackFail);
            return Promise.resolve(o.readCount != null ? JSON.stringify({ widgets: new Array(o.readCount).fill({}) }) : server.layout);
        },
        deleteLayout: function () { calls.push('DELETE'); }, copyLayout: function () { calls.push('COPY'); }
    };
    if (o.mutateBetween) {   /* someone else saves between the baseline read and the precheck */
        var first = env.listLayouts;
        env.listLayouts = function () { o.mutateBetween(server); return first(); };
    }
    return env;
}
var TARGET = { id: 'dash-1', name: 'Home', isDefault: false };
function baselineOf(env) { return { id: 'dash-1', name: env.server.name, isDefault: env.server.isDefault, updated: env.server.updated, layout: env.server.layout }; }
later('update: success', function () {
    var env = makeUpdateEnv();
    return P.updateFlow(env, TARGET, LAY, baselineOf(env)).then(function (r) {
        ok(r.ok && r.mode === 'replace' && r.id === 'dash-1' && r.count === LAY.widgets.length);
        eq(env.calls, ['list', 'read', 'leave', 'update', 'read']);
        eq(env.updates[0].meta, { id: 'dash-1', name: 'Home', isDefault: false });
        eq(r.backup.layout, OLD_LAYOUT); eq(r.backup.name, 'Home'); eq(r.written, JSON.stringify(LAY)); eq(r.sent, JSON.stringify(LAY));
        eq(env.calls.indexOf('DELETE') + env.calls.indexOf('COPY'), -2);
    });
});
later('update: default target keeps isDefault and the server name', function () {
    var env = makeUpdateEnv({ server: { id: 'dash-1', name: 'Server name', isDefault: true, updated: 't1', layout: OLD_LAYOUT } });
    return P.updateFlow(env, { id: 'dash-1', name: 'Stale', isDefault: false }, LAY, baselineOf(env)).then(function (r) {
        ok(r.ok); eq(env.updates[0].meta, { id: 'dash-1', name: 'Server name', isDefault: true }); eq(r.name, 'Server name'); eq(r.backup.isDefault, true);
    });
});
later('update: conflict on layout, name and updated', function () {
    var cases = [function (s) { s.layout = JSON.stringify({ widgets: [] }); }, function (s) { s.name = 'Renamed'; }, function (s) { s.updated = 't2'; }, function (s) { s.isDefault = true; }];
    return cases.reduce(function (p, mut) {
        return p.then(function () {
            var env = makeUpdateEnv(), base = baselineOf(env);
            return P.updateFlow(makeUpdateEnvWith(env, mut), TARGET, LAY, base).then(function (r) {
                eq([r.ok, r.reason], [false, 'conflict']); ok(r.fresh && r.fresh.layout); eq(env.updates.length, 0); eq(env.calls, ['list', 'read']);
            });
        });
    }, Promise.resolve());
});
function makeUpdateEnvWith(env, mut) { var l = env.listLayouts; env.listLayouts = function () { mut(env.server); return l(); }; return env; }
later('update: key spacing alone is not a conflict', function () {
    var env = makeUpdateEnv();
    var base = baselineOf(env); base.layout = JSON.stringify(JSON.parse(OLD_LAYOUT), null, 2);
    return P.updateFlow(env, TARGET, LAY, base).then(function (r) { ok(r.ok); });
});
later('update: write failures', function () {
    var env1 = makeUpdateEnv({ updateFail: { status: 'ERR', message: 'db locked' } });
    return P.updateFlow(env1, TARGET, LAY, baselineOf(env1)).then(function (r) {
        eq([r.ok, r.reason, r.written], [false, 'update_refused', false]); eq(env1.calls, ['list', 'read', 'leave', 'update']);
        var env2 = makeUpdateEnv({ updateFail: { httpStatus: 403 } });
        return P.updateFlow(env2, TARGET, LAY, baselineOf(env2));
    }).then(function (r) {
        eq([r.reason, r.written], ['no_identity', false]);
        var env3 = makeUpdateEnv({ updateFail: { error: 'no_helper' } });
        return P.updateFlow(env3, TARGET, LAY, baselineOf(env3));
    }).then(function (r) {
        eq([r.reason, r.written], ['no_helper', false]);
        var env4 = makeUpdateEnv({ updateFail: new TypeError('Failed to fetch') });
        return P.updateFlow(env4, TARGET, LAY, baselineOf(env4)).then(function (r4) {
            eq([r4.reason, r4.written], ['update_unknown', 'unknown']); eq(r4.backup.layout, OLD_LAYOUT); eq(env4.calls, ['list', 'read', 'leave', 'update']);
            ok(/Undo is available below/.test(P.failureText(r4, 'Home')) && /Home/.test(P.failureText(r4, 'Home')));
        });
    });
});
later('update: read-back mismatch and failure keep the backup, no auto undo', function () {
    var env = makeUpdateEnv({ readCount: 1 });
    return P.updateFlow(env, TARGET, LAY, baselineOf(env)).then(function (r) {
        eq([r.ok, r.reason, r.written, r.expected, r.got], [false, 'update_mismatch', true, LAY.widgets.length, 1]); eq(r.backup.layout, OLD_LAYOUT);
        eq(env.updates.length, 1); eq(env.calls, ['list', 'read', 'leave', 'update', 'read']);
        ok(/Undo is available below/.test(P.failureText(r, 'Home')));
        var env2 = makeUpdateEnv({ readBackFail: new TypeError('x') });
        return P.updateFlow(env2, TARGET, LAY, baselineOf(env2)).then(function (r2) { eq([r2.reason, r2.written], ['update_readback_failed', true]); eq(env2.updates.length, 1); });
    });
});
later('update and undo: edit mode is left before the write, or nothing is written', function () {
    var env = makeUpdateEnv();
    return P.updateFlow(env, TARGET, LAY, baselineOf(env)).then(function (r) {
        ok(r.ok); eq(env.calls, ['list', 'read', 'leave', 'update', 'read']);
        var e2 = makeUpdateEnv({ leaveFail: { error: 'stuck' } });
        return P.updateFlow(e2, TARGET, LAY, baselineOf(e2)).then(function (r2) {
            eq([r2.ok, r2.reason, r2.mode], [false, 'dd_edit_stuck', 'replace']); eq(e2.updates.length, 0); eq(e2.calls, ['list', 'read', 'leave']);
            ok(/Could not leave the dashboard's edit mode, so nothing was written\. Press Done or Cancel in the dashboard and try again\./.test(P.MESSAGES.dd_edit_stuck));
            ok(P.MESSAGES.dd_edit_stuck !== P.MESSAGES.dd_editing);
        });
    }).then(function () {
        var e3 = makeUpdateEnv({ editing: true });
        return P.updateFlow(e3, TARGET, LAY, baselineOf(e3)).then(function (r3) { eq(r3.reason, 'dd_editing'); eq(e3.calls.indexOf('leave'), -1); eq(e3.updates.length, 0); });
    }).then(function () {
        var e4 = makeUpdateEnv(); e4.server.layout = JSON.stringify(LAY);
        return P.undoFlow(e4, { id: 'dash-1', name: 'Home', isDefault: false, layout: OLD_LAYOUT }, JSON.stringify(LAY), null).then(function (u) {
            ok(u.ok); eq(e4.calls, ['list', 'read', 'leave', 'update', 'read']);
            var e5 = makeUpdateEnv({ leaveFail: { error: 'stuck' } }); e5.server.layout = JSON.stringify(LAY);
            return P.undoFlow(e5, { id: 'dash-1', name: 'Home', isDefault: false, layout: OLD_LAYOUT }, JSON.stringify(LAY), null);
        }).then(function (u2) { eq([u2.reason, u2.mode], ['dd_edit_stuck', 'undo']); });
    });
});
later('update and undo: a dirty flip before leaveEdit reports dd_editing and writes nothing', function () {
    var e1 = makeUpdateEnv({ leaveFail: { error: 'dirty' } });
    return P.updateFlow(e1, TARGET, LAY, baselineOf(e1)).then(function (r) {
        eq([r.reason, r.mode], ['dd_editing', 'replace']); eq(e1.updates.length, 0);
        var e2 = makeUpdateEnv({ leaveFail: { error: 'dirty' } }); e2.server.layout = JSON.stringify(LAY);
        return P.undoFlow(e2, { id: 'dash-1', name: 'Home', isDefault: false, layout: OLD_LAYOUT }, JSON.stringify(LAY), null).then(function (u) {
            eq([u.reason, u.mode], ['dd_editing', 'undo']); eq(e2.updates.length, 0);
        });
    });
});
later('makeLeaveEdit drives a fake DD scope', function () {
    function mk(sc, opts) {
        opts = opts || {};
        var timers = [];
        var fn = P.makeLeaveEdit(function () { return sc; }, function () { return opts.noTimeout ? null : function (f) { timers.push(f); }; }, function (f) { f(); });
        return { run: fn, timers: timers };
    }
    function res(p) { return p.then(function (v) { return { ok: true, v: v }; }, function (e) { return { ok: false, e: e }; }); }
    var log;
    function scope(o) {
        log = [];
        var sc = { editMode: true, isDirty: false, saveCurrentLayout: function () { log.push('save'); } };
        if (o.cancel) sc.cancelEdit = function () { log.push('cancel'); if (o.cancel === 'sync') sc.editMode = false; };
        if (o.toggle) sc.toggleEditMode = function () { log.push('toggle'); sc.editMode = false; };
        if (o.dirty) sc.isDirty = true;
        if (o.off) sc.editMode = false;
        return sc;
    }
    var m;
    var m0 = mk(scope({ cancel: 'sync' })), p0 = m0.run();
    eq(m0.timers.length, 0, 'a cancel that clears editMode at once schedules no timer');
    return res(p0).then(function (r) {
        ok(r.ok && r.v === true); eq(log, ['cancel']);
        var sc = scope({ cancel: 'defer' }); m = mk(sc);
        var p = res(m.run()); eq(m.timers.length, 1); sc.editMode = false; m.timers[0]();
        return p;
    }).then(function (r) {
        ok(r.ok); eq(log, ['cancel']);
        var sc = scope({ cancel: 'defer' }); m = mk(sc);
        var p = res(m.run()); m.timers[0]();
        return p;
    }).then(function (r) {
        ok(!r.ok); eq(r.e.error, 'stuck');
        return res(mk(scope({ cancel: 'defer' }), { noTimeout: true }).run());
    }).then(function (r) {
        eq(r.e.error, 'stuck');
        return res(mk(scope({ toggle: true })).run());
    }).then(function (r) {
        ok(r.ok); eq(log, ['toggle']);
        return res(mk(scope({ cancel: 'sync', toggle: true, dirty: true })).run());
    }).then(function (r) {
        eq(r.e.error, 'dirty'); eq(log, []);
        return res(mk(scope({ off: true, cancel: 'sync' })).run());
    }).then(function (r) {
        ok(r.ok && r.v === true); eq(log, []);
        return res(mk(null).run());
    }).then(function (r) {
        ok(r.ok); return res(mk(scope({})).run());
    }).then(function (r) { eq(r.e.error, 'no_leave'); eq(log, []); });
});
later('makeOpenEditor: a same-id replace needs a fresh read', function () {
    function flush() { return new Promise(function (r) { setImmediate(r); }); }
    function res(p) { return p.then(function (v) { return { ok: true, v: v }; }, function (e) { return { ok: false, e: e }; }); }
    function run(onShow, steps) {
        var queue = [], sc = { editMode: false, isDirty: false, activeLayout: { id: 'L1' }, activeData: { v: 1 }, loading: false, error: null };
        sc.toggleEditMode = function () { sc.editMode = !sc.editMode; };
        var leave = function () { return Promise.resolve(true); };
        var fn = P.makeOpenEditor(function () { return sc; }, function () { return function (f) { queue.push(f); }; }, function (f) { f(); }, leave, function (id) { onShow(sc, id); });
        var p = res(fn('L1')), done = false; p.then(function () { done = true; });
        function step(i) { return flush().then(function () { if (done) return p; if (steps && steps[i]) steps[i](sc); var f = queue.shift(); if (f) f(); return step(i + 1); }); }
        return step(0).then(function (r) { r.sc = sc; return r; });
    }
    /* the read fails: loading goes true then false with sc.error set and the old layout left in place */
    return run(function (sc) { sc.loading = true; sc.error = null; }, [function (sc) { sc.loading = false; sc.error = { status: 500 }; }]).then(function (r) {
        eq([r.ok, r.e && r.e.error], [false, 'stale'], 'failed read rejects stale'); eq(r.sc.editMode, false, 'editor not opened');
        /* nothing ever happens (the $location route did not change anything): times out as stale, not opened */
        return run(function () { /* no-op show */ }, null);
    }).then(function (r) {
        eq([r.ok, r.e && r.e.error], [false, 'stale'], 'no fresh read at all is stale'); eq(r.sc.editMode, false);
        /* a good read replaces activeLayout and activeData */
        return run(function (sc) { sc.loading = true; }, [function (sc) { sc.activeLayout = { id: 'L1' }; sc.activeData = { v: 2 }; sc.loading = false; }]);
    }).then(function (r) { ok(r.ok && r.v === true && r.sc.editMode === true, 'a fresh read opens the editor'); });
});
later('makeOpenEditor drives a fake DD scope', function () {
    /* a fake scope and a fake $timeout queue: tick() runs the oldest queued callback */
    function mk(o) {
        o = o || {};
        var log = [], queue = [];
        var sc = o.noScope ? null : { editMode: !!o.editMode, isDirty: !!o.dirty, activeLayout: { id: o.active || 'old' }, loading: false };
        if (sc) sc.cancelEdit = function () { log.push('cancel'); sc.editMode = false; };
        if (sc && !o.noToggle) sc.toggleEditMode = function () { log.push('toggle'); if (!o.sticky) sc.editMode = !sc.editMode; };
        if (sc) sc.saveCurrentLayout = function () { log.push('SAVE'); };
        var leave = P.makeLeaveEdit(function () { return sc; }, function () { return function (f) { queue.push(f); }; }, function (f) { f(); });
        var scopeReads = 0;
        var fn = P.makeOpenEditor(function () { scopeReads++; return sc; }, function () { return o.noTimeout ? null : function (f, ms) { eq(ms === 100, true, 'polls every 100 ms'); queue.push(f); }; }, function (f) { f(); }, leave,
            function (id) { log.push('show ' + id); if (o.switchAt === 0) sc.activeLayout = { id: id }; return o.showFalse ? false : undefined; });
        function tick() { var f = queue.shift(); if (f) f(); return !!f; }
        return { run: fn, sc: sc, log: log, tick: tick, reads: function () { return scopeReads; } };
    }
    function res(p) { return p.then(function (v) { return { ok: true, v: v }; }, function (e) { return { ok: false, e: e }; }); }
    function flush() { return new Promise(function (r) { setImmediate(r); }); }
    /* run the queued ticks until the promise settles */
    function drive(m, p) {
        var done = false; p.then(function () { done = true; }, function () { done = true; });
        function step() { return flush().then(function () { if (done) return p; m.tick(); return step(); }); }
        return res(step());
    }
    var m1 = mk({ switchAt: 0 });
    return drive(m1, m1.run('new1')).then(function (r) {
        ok(r.ok && r.v === true, 'opens'); eq(m1.log, ['show new1', 'toggle']); eq(m1.sc.editMode, true);
        /* the activeLayout changes only on tick 3 (and is loading for one more); the editor is toggled after it and confirmed on the next tick */
        var m2 = mk(), p2 = res(m2.run('n2'));
        return flush().then(function () {
            eq(m2.log, ['show n2'], 'shown once, not toggled yet');
            m2.tick(); m2.tick(); eq(m2.log, ['show n2'], 'two ticks: still the old dashboard');
            m2.sc.activeLayout = { id: 'n2' }; m2.sc.loading = true; m2.tick(); eq(m2.log, ['show n2'], 'matching id but still loading: wait');
            m2.sc.loading = false; m2.tick(); eq(m2.log, ['show n2', 'toggle'], 'toggled once it is loaded');
            m2.tick();
            return p2;
        });
    }).then(function (r) {
        ok(r.ok && r.v === true);
        var m = mk({ switchAt: 0 }); m.sc.activeLayout = { id: 7 };   /* a numeric id from DD against a string */
        m.sc.activeLayout = { id: 7 };
        var run = P.makeOpenEditor(function () { return m.sc; }, function () { return function (f) { setImmediate(f); }; }, function (f) { f(); }, function () { return Promise.resolve(true); }, function () { m.sc.activeLayout = { id: 7 }; });
        return res(run('7')).then(function (r2) { ok(r2.ok, 'ids compare as strings'); });
    }).then(function () {
        var m = mk(), p = res(m.run('x')), ticks = 0;
        return flush().then(function () {
            while (m.tick()) ticks++;
            return p;
        }).then(function (r) { eq(r.e.error, 'not_switched'); eq(ticks, 29, 'at most 30 polls'); eq(m.log, ['show x'], 'never toggled'); ok(m.reads() > 30, 'the scope is read on each tick'); });
    }).then(function () {
        var m = mk({ showFalse: true }); return res(m.run('x')).then(function (r) { eq(r.e.error, 'not_switched', 'show says no'); });
    }).then(function () {
        var m = mk({ switchAt: 0, noToggle: true }); return res(m.run('x')).then(function (r) { eq(r.e.error, 'no_toggle'); eq(m.log, ['show x']); });
    }).then(function () {
        var m = mk({ editMode: true, dirty: true, switchAt: 0 }); return res(m.run('x')).then(function (r) { eq(r.e.error, 'dirty'); eq(m.log, [], 'show is never called'); });
    }).then(function () {
        var m = mk({ editMode: true, switchAt: 0 }); return drive(m, m.run('x')).then(function (r) { ok(r.ok); eq(m.log, ['cancel', 'show x', 'toggle'], 'clean edit mode is left first; nothing is saved'); });
    }).then(function () {
        var m = mk({ switchAt: 0, sticky: true }); return drive(m, m.run('x')).then(function (r) { eq(r.e.error, 'stuck', 'the toggle did not stick'); });
    }).then(function () {
        var m = mk({ noScope: true }); return res(m.run('x')).then(function (r2) { eq(r2.e.error, 'no_scope'); eq(m.log, []); });
    }).then(function () {
        var m = mk({ noTimeout: true }); return res(m.run('y')).then(function (r) { eq(r.e.error, 'stuck', 'no $timeout while waiting'); });
    });
});
later('save and edit: markup, source rules', function () {
    var esc = win.ngEsc, base = { target: { id: 'd', name: 'Home', isDefault: false }, saveMode: 'replace', baseState: 'ready', baseline: { layout: OLD_LAYOUT }, editing: false, count: 7, name: 'N' };
    var a = P.saveActionsMarkup(base, esc);
    ok(/data-act="save" data-v="show"/.test(a) && /data-act="save" data-v="edit"[^>]*>/.test(a) && /Save and edit/.test(a) && !/disabled/.test(a) && !/dzw-edit-hint/.test(a), 'both buttons, enabled');
    var ae = P.saveActionsMarkup(Object.assign({}, base, { editing: true }), esc);
    ok(/data-v="edit"[^>]* disabled data-off="1" aria-describedby="dzw-edit-hint"/.test(ae) && /id="dzw-edit-hint"[^>]*>Unavailable: the dashboard has unsaved edits/.test(ae) && !/data-v="show"[^>]* disabled/.test(ae), 'edit is off with a hint while DD holds edits; plain save is not');
    var c = P.replaceConfirmMarkup(base, esc);
    ok(/data-act="replace-confirm" data-v="edit"[^>]*>[^]*Replace and edit/.test(c) && !/data-off/.test(c), 'replace and edit button');
    var ce = P.replaceConfirmMarkup(Object.assign({}, base, { editing: true }), esc);
    ok(/data-v="edit"[^>]* disabled data-off="1"/.test(ce) && /dzw-edit-hint/.test(ce), 'replace and edit is off while editing');
    var src = fs.readFileSync(path.join(__dirname, '..', 'src', 'js', 'dashboard-wizard.js'), 'utf8');
    var oe = src.slice(src.indexOf('function makeOpenEditor('), src.indexOf('function rawString('));
    ok(oe.length > 200 && !/setTimeout/.test(oe) && !/saveCurrentLayout/.test(oe) && /\.loading/.test(oe), 'makeOpenEditor: no timers, never saves, waits for loading');
    ok(!/setTimeout\s*\(/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')), 'no setTimeout in the module');
    ok(/var openEditor = makeOpenEditor\(ddScope,/.test(src), 'browser openEditor built from the factory');
    ok(/S\.after = v === 'edit' \? 'edit' : 'show'; doSave\(\)/.test(src) && /S\.after = v === 'edit' \? 'edit' : 'show'; doReplace\(\)/.test(src) && /after: 'show'/.test(src), 'S.after is set from the button');
    ok(/finishSaved\(r, S\.after\)/.test(src) && /if \(r\.ok && S\.after === 'edit'\)/.test(src) && /Undo is still in the wizard/.test(src), 'save and replace open the editor; the replace toast names Undo');
    ok(/if \(why === 'dirty' \|\| why === 'no_scope'\) showLayout\(r\)/.test(src) && /Saved, editor not opened/.test(src), 'a failure shows the dashboard and says why');
    return Promise.resolve();
});
later('update: no target, editing, target gone and precheck errors', function () {
    var env = makeUpdateEnv();
    return P.updateFlow(env, null, LAY, null).then(function (r) {
        eq(r.reason, 'no_target'); eq(env.calls, []);
        var e2 = makeUpdateEnv({ editing: true });
        return P.updateFlow(e2, TARGET, LAY, baselineOf(e2)).then(function (r2) { eq(r2.reason, 'dd_editing'); eq(e2.calls, []); });
    }).then(function () {
        var e3 = makeUpdateEnv({ list: [{ id: 'other', name: 'Other', isDefault: false }] });
        return P.updateFlow(e3, TARGET, LAY, baselineOf(e3)).then(function (r3) { eq(r3.reason, 'target_gone'); eq(e3.calls, ['list']); });
    }).then(function () {
        var e4 = makeUpdateEnv({ readFail: { status: 'ERR' } });
        return P.updateFlow(e4, TARGET, LAY, baselineOf(e4)).then(function (r4) { eq([r4.reason, r4.written], ['update_precheck', undefined]); eq(e4.updates.length, 0); });
    });
});
later('undo: restores verbatim and keeps isDefault', function () {
    var env = makeUpdateEnv({ server: { id: 'dash-1', name: 'Home', isDefault: true, updated: 't1', layout: OLD_LAYOUT } });
    var oldRaw = '{ "widgets": [ {"id":"a"}, {"id":"b"}, {"id":"c"} ] }';
    env.server.layout = oldRaw;
    return P.updateFlow(env, TARGET, LAY, baselineOf(env)).then(function (r) {
        ok(r.ok); env.calls.length = 0; env.updates.length = 0;
        return P.undoFlow(env, r.backup, r.written, r.sent).then(function (u) {
            ok(u.ok && !u.nothing); eq(env.calls, ['list', 'read', 'leave', 'update', 'read']);
            eq(env.updates[0].layout, oldRaw); eq(env.updates[0].meta, { id: 'dash-1', name: 'Home', isDefault: true }); eq(u.count, 3);
        });
    });
});
later('undo: nothing, conflict and refused', function () {
    var env = makeUpdateEnv();
    return P.updateFlow(env, TARGET, LAY, baselineOf(env)).then(function (r) {
        env.server.layout = OLD_LAYOUT; env.calls.length = 0; env.updates.length = 0;
        return P.undoFlow(env, r.backup, r.written).then(function (u) {
            ok(u.ok && u.nothing); eq(env.updates.length, 0); ok(/nothing was written/.test(P.MESSAGES.undo_nothing));
            env.server.layout = JSON.stringify({ widgets: [{ id: 'third' }] });
            return P.undoFlow(env, r.backup, r.written);
        }).then(function (u2) {
            eq([u2.ok, u2.reason], [false, 'undo_conflict']); eq(env.updates.length, 0);
            env.server.layout = r.written;
            env.updateLayout = function () { return Promise.reject({ status: 'ERR' }); };
            return P.undoFlow(env, r.backup, r.written);
        }).then(function (u3) { eq(u3.reason, 'undo_refused'); eq(u3.mode, 'undo'); });
    });
});
later('undo: server normalises the layout on save, undo still restores', function () {
    var env = makeUpdateEnv(), upd = env.updateLayout;
    env.updateLayout = function (m, l) {   /* the server reorders keys and adds one */
        return upd(m, l).then(function (x) { var o = JSON.parse(env.server.layout); o.extra = 1; o.widgets = o.widgets.reverse(); env.server.layout = JSON.stringify(o); return x; });
    };
    return P.updateFlow(env, TARGET, LAY, baselineOf(env)).then(function (r) {
        ok(r.ok); ok(r.written !== r.sent, 'read-back differs from what was sent'); eq(r.written, env.server.layout);
        env.updates.length = 0;
        return P.undoFlow(env, r.backup, r.written, r.sent).then(function (u) { ok(u.ok && !u.nothing); eq(env.updates.length, 1); eq(env.updates[0].layout, OLD_LAYOUT); });
    });
});
later('undo: accepts either the read-back or the sent layout', function () {
    var env = makeUpdateEnv();
    return P.updateFlow(env, TARGET, LAY, baselineOf(env)).then(function (r) {
        env.server.layout = JSON.stringify({ other: 1, widgets: [] });
        return P.undoFlow(env, r.backup, 'zzz', JSON.stringify(env.server.layout && JSON.parse(env.server.layout))).then(function (u) { ok(u.ok); eq(env.server.layout, OLD_LAYOUT); });
    });
});
later('undo: after update_unknown (server holds the sent layout, or the old one)', function () {
    var env = makeUpdateEnv(), upd = env.updateLayout;
    var dropped = false;
    env.updateLayout = function (m, l) { if (dropped) return upd(m, l); dropped = true; return upd(m, l).then(function () { return Promise.reject(new TypeError('Failed to fetch')); }); };
    return P.updateFlow(env, TARGET, LAY, baselineOf(env)).then(function (r) {
        eq([r.reason, r.written], ['update_unknown', 'unknown']); eq(r.sent, JSON.stringify(LAY));
        return P.undoFlow(env, r.backup, r.wrote, r.sent).then(function (u) {
            ok(u.ok && !u.nothing); eq(env.server.layout, OLD_LAYOUT);
            return P.undoFlow(env, r.backup, r.wrote, r.sent);   /* the old layout is already there */
        }).then(function (u2) { ok(u2.ok && u2.nothing); });
    });
});
later('undo and update: edit mode flips after the read, nothing is written', function () {
    var env = makeUpdateEnv(), rl = env.readLayout, st = { e: false };
    env.isEditing = function () { return st.e; };
    env.readLayout = function (id) { return rl(id).then(function (x) { st.e = true; return x; }); };
    return P.updateFlow(env, TARGET, LAY, baselineOf(env)).then(function (r) {
        eq(r.reason, 'dd_editing'); eq(env.updates.length, 0);
        var e2 = makeUpdateEnv(), rl2 = e2.readLayout, s2 = { e: false };
        e2.isEditing = function () { return s2.e; };
        e2.readLayout = function (id) { return rl2(id).then(function (x) { s2.e = true; return x; }); };
        e2.server.layout = JSON.stringify(LAY);
        return P.undoFlow(e2, { id: 'dash-1', name: 'Home', isDefault: false, layout: OLD_LAYOUT }, JSON.stringify(LAY), null).then(function (u) {
            eq([u.reason, u.mode], ['dd_editing', 'undo']); eq(e2.updates.length, 0);
            return P.undoFlow(makeUpdateEnv({ editing: true }), { id: 'dash-1', layout: OLD_LAYOUT }, 'x');
        }).then(function (u2) { eq(u2.reason, 'dd_editing'); });
    });
});
later('update: an unparsable layout fails without throwing', function () {
    var env = makeUpdateEnv();
    return Promise.all([P.updateFlow(env, TARGET, null, baselineOf(env)), P.updateFlow(env, TARGET, {}, baselineOf(env)), P.updateFlow(env, TARGET, 'x', baselineOf(env))]).then(function (rs) {
        rs.forEach(function (r) { eq([r.ok, r.reason, r.mode], [false, 'bad_layout', 'replace']); });
        eq(env.updates.length, 0); eq(env.calls, []);
    });
});
later('readLayout: no meta anywhere rejects, string isDefault is read as true', function () {
    var w = updateWorld({ list: [{ id: 'dash-1', name: 'Home', isDefault: 'true', updated: 'u0', layout: OLD_LAYOUT }] }), env = P.io.makeEnv();
    return env.readLayout('dash-1').then(function (b) {
        eq([b.name, b.isDefault], ['Home', true]);
        fetchImpl = function (u) { return /param=getdashboardlayout&/.test(u) ? reply(200, { status: 'OK', result: { id: 'dash-1', layout: OLD_LAYOUT } }) : reply(200, { status: 'OK', result: [{ id: 'dash-1' }] }); };
        return env.readLayout('dash-1').then(function () { throw new Error('should reject'); }, function (e) {
            eq(e.error, 'no_meta');
            return P.updateFlow(env, TARGET, LAY, b);
        });
    }).then(function (r) { eq(r.reason, 'update_precheck'); ok(!w.writes); });
});
later('replace markup: choices, confirm, escaping', function () {
    var esc = win.ngEsc, hostile = '<img src=x onerror=1> "q" \'s\'';
    var base = { target: { id: 'd', name: hostile, isDefault: false }, saveMode: 'replace', baseState: 'ready', baseline: { layout: OLD_LAYOUT }, editing: false, count: 7, name: 'N' };
    var h = P.saveChoicesMarkup(base, esc);
    ok(!/<img/.test(h) && h.indexOf('&lt;img') > 0, 'name escaped in the choice');
    ok(/Now 3 widgets; becomes 7\. Name, link and default setting are kept; edit mode is closed; you can undo\./.test(h));
    ok(/role="radiogroup"/.test(h) && /How to save/.test(h)); ok(!/id="dzw-name"/.test(h), 'name field only for new');
    ok(/value="replace"[^>]* checked/.test(h));
    var c = P.replaceConfirmMarkup(base, esc);
    ok(!/<img/.test(c) && c.indexOf('&lt;img') > 0 && !/onerror=1> /.test(c));
    ok(/Replace all 3 widgets of .* with these 7 widgets\? The current layout is kept so you can undo it or download it\./.test(c));
    ok(/dzw-btn--danger/.test(c) && /data-act="replace-cancel"/.test(c));
    ok(!/<img/.test(P.undoBlockMarkup({ lead: 'Replaced ' + hostile, close: true }, esc)));
    var nt = P.saveChoicesMarkup({ target: null, saveMode: 'replace', name: 'N', count: 2 }, esc);
    ok(!/value="replace"/.test(nt) && /id="dzw-name"/.test(nt)); eq(P.saveModeOf({ target: null, saveMode: 'replace' }), 'new');
    var ed = P.saveChoicesMarkup(Object.assign({}, base, { editing: true }), esc);
    ok(/value="replace"[^>]* disabled/.test(ed) && /unsaved edits/.test(ed) && /data-off="1"/.test(ed)); eq(P.saveModeOf(Object.assign({}, base, { editing: true })), 'new');
    ok(/value="replace"[^>]* disabled/.test(P.saveChoicesMarkup(Object.assign({}, base, { baseState: 'loading' }), esc)));
    ok(/value="replace"[^>]* disabled/.test(P.saveChoicesMarkup(Object.assign({}, base, { baseState: 'failed', baseErr: 'Boom' }), esc)));
    return Promise.resolve();
});
function updateWorld(extra) {
    var w = world(Object.assign({ list: [{ id: 'dash-1', name: 'Home', isDefault: true, updated: 'u0', layout: OLD_LAYOUT }, { id: 'other', name: 'Other', isDefault: false, updated: 'o', layout: OLD_LAYOUT }] }, extra || {}));
    return w;
}
function onlyTargetWrites(w, target, isDefault, name) {
    ok(w.posts.length === 0, 'no POST outside ngApiMutate');
    w.gets.forEach(function (g) { ok(['getdashboardlayouts', 'getdashboardlayout'].indexOf(g) >= 0, 'read-only fetch ' + g); });
    (w.writes || []).forEach(function (p) {
        eq(p.param, 'savedashboardlayout'); eq(p.type, 'command'); eq(p.id, target); eq(p.isDefault, isDefault); eq(p.name, name);
        eq(Object.keys(p).sort(), ['id', 'isDefault', 'layout', 'name', 'param', 'type']);
    });
}
later('replace through the fake Domoticz: in place, default kept', function () {
    var w = updateWorld(), env = P.io.makeEnv();
    return env.readLayout('dash-1').then(function (base) {
        eq([base.name, base.isDefault, base.updated], ['Home', true, 'u0']);
        return P.updateFlow(env, { id: 'dash-1', name: 'Home', isDefault: true }, LAY, base);
    }).then(function (r) {
        ok(r.ok, JSON.stringify(r)); eq(w.writes.length, 1); onlyTargetWrites(w, 'dash-1', 'true', 'Home');
        eq(w.store.length, 2); eq(w.store[0].isDefault, true); eq(JSON.parse(w.store[0].layout).widgets.length, LAY.widgets.length);
        eq(w.store[1].layout, OLD_LAYOUT);
        return P.undoFlow(env, r.backup, r.written);
    }).then(function (u) {
        ok(u.ok); eq(w.writes.length, 2); onlyTargetWrites(w, 'dash-1', 'true', 'Home'); eq(w.store[0].layout, OLD_LAYOUT); eq(w.store.length, 2);
    });
});
later('replace through the fake Domoticz: list entry fills a bare read, non-default stays false', function () {
    var w = updateWorld({ list: [{ id: 'dash-1', name: 'Plain', isDefault: false, updated: 'u0', layout: OLD_LAYOUT }] }), env = P.io.makeEnv();
    var bare = 1;
    fetchImpl = (function (inner) { return function (u, o) {
        if (bare-- > 0 && /param=getdashboardlayout&/.test(u)) return reply(200, { status: 'OK', result: { id: 'dash-1', layout: OLD_LAYOUT } });
        return inner(u, o);
    }; }(fetchImpl));
    return env.readLayout('dash-1').then(function (base) {
        eq([base.name, base.isDefault, base.updated], ['Plain', false, 'u0']);
        return P.updateFlow(env, { id: 'dash-1', name: 'Plain', isDefault: false }, LAY, base);
    }).then(function (r) { ok(r.ok, JSON.stringify(r)); onlyTargetWrites(w, 'dash-1', 'false', 'Plain'); });
});
later('replace through the fake Domoticz: missing helper', function () {
    var w = updateWorld({ noMutate: true }), env = P.io.makeEnv();
    return env.readLayout('dash-1').then(function (base) { return P.updateFlow(env, { id: 'dash-1', name: 'Home', isDefault: true }, LAY, base); }).then(function (r) {
        eq([r.reason, r.written], ['no_helper', false]); ok(!w.writes);
    });
});
later('wiring: per-id undo memory, conflict keeps the confirm, toast only on success', function () {
    var src = fs.readFileSync(path.join(__dirname, '..', 'src', 'js', 'dashboard-wizard.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    ok(/var lastReplace = \{\};/.test(src) && /lastReplace\[tgt\.id\]/.test(src) && /delete lastReplace\[mem\.id\]/.test(src), 'undo memory keyed by id');
    ok(/backup: prev \? prev\.backup : r\.backup/.test(src), 'first backup kept');
    ok(/S\.baseline = r\.fresh; S\.confirm = true;/.test(src), 'conflict keeps the confirm open');
    ok(/if \(ok\) toast\(/.test(src), 'close toast only after a clean replace');
    ok(/if \(S\.busy \|\| !S\.target \|\| !S\.baseline\) return;/.test(src), 'double submit guarded');
    return Promise.resolve();
});
later('message table', function () {
    ['noname', 'no_identity', 'network', 'precheck', 'refused', 'no_helper', 'name_taken', 'id_clash', 'mismatch', 'readback_failed', 'create_unknown', 'no_target', 'dd_editing', 'dd_edit_stuck', 'target_gone', 'update_precheck', 'conflict', 'update_refused', 'update_unknown', 'update_mismatch', 'update_readback_failed', 'undo_conflict', 'undo_refused', 'undo_nothing'].forEach(function (k) { ok(P.MESSAGES[k], k); });
    var seen = {}; Object.keys(P.MESSAGES).forEach(function (k) { ok(!seen[P.MESSAGES[k]], 'distinct message'); seen[P.MESSAGES[k]] = 1; });
    return Promise.resolve();
});

/* ── browser path: stubbed fetch and ngApiMutate, the full save flow ── */
(function () {
    var src = fs.readFileSync(path.join(__dirname, '..', 'src', 'js', 'dashboard-wizard.js'), 'utf8');
    var code = src.replace(/\/\*[\s\S]*?\*\//g, '');
    ok(!/deletedashboardlayout|copydashboardlayout|isDefault:\s*true|isDefault:\s*'true'/.test(code), 'module never deletes, copies or sets the default');
    /* the create path always sends 'false'; the replace path passes the dashboard's own value through */
    ok(/isDefault: 'false', layout: JSON\.stringify\(layout\)/.test(code), 'create sends isDefault false');
    ok(/isDefault: meta\.isDefault \? 'true' : 'false'/.test(code), 'replace sends the server isDefault');
    ok((code.match(/param: 'savedashboardlayout'/g) || []).length === 2, 'exactly two savedashboardlayout call sites');
    ok(!/designWidth\s*[:=](?!=)/.test(code.replace(/designWidth: PHONE_DESIGN_W/g, '')) && /o\.target === 'phone' \? \{ designWidth: PHONE_DESIGN_W \}/.test(code), 'designWidth is set only for the phone target');
    ok(!/svc\.saveLayout|\.saveLayout\(/.test(code.replace(/env\.saveLayout\(meta, layout\)/g, '')), 'the DD service is not used to save');
    /* every close path goes through mayClose */
    ok(/act === 'close'\) \{ if \(P\.mayClose\(S\)\)/.test(code), 'close button guarded');
    ok(/e\.key === 'Escape'\) \{ e\.preventDefault\(\); if \(P\.mayClose\(S\)\)/.test(code), 'Esc guarded');
    ok(/e\.target === root && P\.mayClose\(S\)/.test(code), 'backdrop guarded');
    ok(/if \(!t \|\| !S \|\| S\.busy\) return;/.test(code), 'clicks ignored while busy');
    ok(!/setTimeout\s*\(/.test(code), 'no timers (ngWhenAngular only)');
    ok(!/\/dashboard\/i/.test(code), 'no loose route regex');
    eq(P.mayClose({ busy: true }), false); eq(P.mayClose({ busy: false }), true); eq(P.mayClose(null), true);
})();

function reply(status, body) {
    return Promise.resolve({ ok: status >= 200 && status < 300, status: status, text: function () { return Promise.resolve(typeof body === 'string' ? body : JSON.stringify(body)); } });
}
/* a fake Domoticz: records every fetch and every ngApiMutate call */
function world(cfg) {
    var w = { gets: [], posts: [], store: (cfg.list || [{ id: 'old-1', name: 'Home', isDefault: true }]).slice(), saved: null };
    fetchImpl = function (url, opts) {
        if (opts && opts.method && opts.method !== 'GET') w.posts.push(url);
        var q = String(url).split('?')[1] || '', m = /param=([a-z]+)/.exec(q), param = m ? m[1] : '';
        w.gets.push(param);
        if (param === 'getdashboardlayouts') return cfg.listReply ? cfg.listReply() : reply(200, { status: 'OK', result: w.store });
        if (param === 'getdashboardlayout') {
            if (cfg.readReply) return cfg.readReply(w);
            var rid = decodeURIComponent((/[?&]id=([^&]*)/.exec(q) || [])[1] || ''), ent = w.store.filter(function (l) { return l.id === rid && l.layout != null; })[0];
            if (ent) return reply(200, { status: 'OK', result: { id: ent.id, name: ent.name, isDefault: ent.isDefault, updated: ent.updated, layout: ent.layout } });
            return reply(200, { status: 'OK', result: { id: w.saved && w.saved.id, layout: w.saved && w.saved.layout } });
        }
        if (param === 'getversion') return reply(200, { status: 'OK', Revision: 18714, version: '2026.4 (build 18714)' });
        return reply(200, { status: 'OK', result: [] });
    };
    if (cfg.noMutate) delete win.ngApiMutate;
    else win.ngApiMutate = function (p) {
        w.writes = w.writes || []; w.writes.push(JSON.parse(JSON.stringify(p)));
        if (cfg.mutate) return cfg.mutate(p, w);
        var at = -1; w.store.forEach(function (l, i) { if (l.id === p.id) at = i; });
        if (at >= 0) { w.store[at] = { id: p.id, name: p.name, isDefault: p.isDefault === 'true', updated: 'u' + (w.writes.length), layout: p.layout }; w.saved = { id: p.id, layout: p.layout }; return Promise.resolve({ status: 'OK' }); }
        w.saved = { id: p.id, layout: p.layout }; w.store.push({ id: p.id, name: p.name, isDefault: false });
        return Promise.resolve({ status: 'OK', title: 'SaveDashboardLayout' });
    };
    return w;
}
function runSave(cfg, name) {
    var w = world(cfg);
    return P.saveFlow(P.io.makeEnv(), name || 'Wizard board', LAY).then(function (r) { return { r: r, w: w }; });
}
function onlySafeWrites(w, existingIds) {
    ok(w.posts.length === 0, 'no POST outside ngApiMutate');
    w.gets.forEach(function (g) { ok(['getdashboardlayouts', 'getdashboardlayout', 'getversion', 'getdevices', 'getscenes', 'getplans'].indexOf(g) >= 0, 'read-only fetch ' + g); });
    (w.writes || []).forEach(function (p) {
        eq(p.param, 'savedashboardlayout'); eq(p.isDefault, 'false'); eq(p.type, 'command');
        ok(typeof p.id === 'string' && p.id && existingIds.indexOf(p.id) < 0, 'fresh id ' + p.id);
        eq(Object.keys(p).sort(), ['id', 'isDefault', 'layout', 'name', 'param', 'type']);
        eq(JSON.parse(p.layout).widgets.length, LAY.widgets.length);
    });
}
later('flow: success', function () {
    return runSave({}).then(function (x) {
        ok(x.r.ok && x.r.name === 'Wizard board'); eq(x.w.writes.length, 1); onlySafeWrites(x.w, ['old-1']);
        eq(x.w.store.length, 2); eq(x.w.store[0].id, 'old-1');
    });
});
later('flow: ERR reply', function () {
    return runSave({ mutate: function () { return Promise.resolve({ status: 'ERR', message: 'db locked' }); } }).then(function (x) {
        eq([x.r.ok, x.r.reason, x.r.detail], [false, 'refused', 'db locked']); eq(x.w.store.length, 1); onlySafeWrites(x.w, ['old-1']);
        ok(!x.w.gets.some(function (g) { return g === 'getdashboardlayout'; }), 'no read-back after a refused save');
    });
});
later('flow: no_identity (403 on the list)', function () {
    return runSave({ listReply: function () { return reply(403, { status: 'ERR', title: 'GetDashboardLayouts' }); } }).then(function (x) {
        eq(x.r.reason, 'no_identity'); ok(!x.w.writes, 'nothing written'); onlySafeWrites(x.w, []);
    });
});
later('flow: no_identity (403 on a non-JSON body)', function () {
    return runSave({ listReply: function () { return reply(403, '<html>forbidden</html>'); } }).then(function (x) { eq(x.r.reason, 'no_identity'); ok(!x.w.writes); });
});
later('flow: no_identity on the save', function () {
    return runSave({ mutate: function () { return Promise.resolve({ status: 'ERR', error: 'no_identity', httpStatus: 403 }); } }).then(function (x) {
        eq(x.r.reason, 'no_identity'); eq(x.w.writes.length, 1); onlySafeWrites(x.w, ['old-1']);
    });
});
later('flow: ERR on the list is not a network error', function () {
    return runSave({ listReply: function () { return reply(200, { status: 'ERR' }); } }).then(function (x) { eq(x.r.reason, 'precheck'); ok(!x.w.writes); });
});
later('flow: network failures', function () {
    return runSave({ listReply: function () { return Promise.reject(new TypeError('Failed to fetch')); } }).then(function (x) {
        eq(x.r.reason, 'network'); ok(!x.w.writes);
        return runSave({ mutate: function () { return Promise.reject(new TypeError('Failed to fetch')); } });
    }).then(function (x) { eq(x.r.reason, 'create_unknown'); eq(x.w.store.length, 1); onlySafeWrites(x.w, ['old-1']);
        ok(/may have been created/.test(P.MESSAGES.create_unknown) && !/Nothing was saved/.test(P.MESSAGES.create_unknown));
        ok(/may have been created/.test(P.failureText(x.r, 'B')));
    });
});
later('flow: missing ngApiMutate', function () {
    return runSave({ noMutate: true }).then(function (x) {
        eq(x.r.reason, 'no_helper'); ok(/ngApiMutate/.test(P.MESSAGES.no_helper)); ok(!/network|reach/i.test(P.MESSAGES.no_helper));
        eq(x.w.store.length, 1);
    });
});
later('flow: read-back mismatch and failure name the new dashboard', function () {
    return runSave({ readReply: function (w) { return reply(200, { status: 'OK', result: { layout: JSON.stringify({ widgets: [{}] }) } }); } }, 'Board X').then(function (x) {
        eq([x.r.ok, x.r.reason, x.r.saved], [false, 'mismatch', true]);
        var t = P.failureText(x.r, 'Board X');
        ok(t.indexOf('"Board X"') >= 0 && t.indexOf(x.r.id) >= 0 && /Do not save again/.test(t), t);
        eq(x.w.writes.length, 1); onlySafeWrites(x.w, ['old-1']);
        return runSave({ readReply: function () { return Promise.reject(new TypeError('Failed to fetch')); } }, 'Board Y');
    }).then(function (x) {
        eq([x.r.reason, x.r.saved], ['readback_failed', true]);
        var t = P.failureText(x.r, 'Board Y'); ok(t.indexOf('Board Y') >= 0 && t.indexOf(x.r.id) >= 0);
        eq(x.w.writes.length, 1, 'no automatic retry');
        /* a retry with the same name is stopped by the name check, not by creating a second copy */
        return P.saveFlow(P.io.makeEnv(), 'Board Y', LAY).then(function (again) { eq(again.reason, 'name_taken'); eq(x.w.writes.length, 1); });
    });
});
later('flow: name taken sends nothing', function () {
    return runSave({ list: [{ id: 'a', name: 'Wizard board' }] }).then(function (x) { eq(x.r.reason, 'name_taken'); ok(!x.w.writes); });
});
later('reads: ERR is an error, not an empty list', function () {
    world({ listReply: null });
    fetchImpl = function () { return reply(200, { status: 'ERR' }); };
    return P.io.getResult('type=command&param=getdevices').then(function () { throw new Error('should reject'); }, function (e) {
        ok(/could not read devices/.test(e.message));
        fetchImpl = function () { return reply(200, { status: 'OK' }); };
        return P.io.getResult('type=command&param=getdevices');
    }).then(function (v) { eq(v, [], 'OK without result is an empty list'); });
});
later('revision', function () {
    eq(P.revisionFrom({ Revision: 18714, version: '2026.4 (build 18714)' }), 18714);
    eq(P.revisionFrom({ version: '2026.4 (build 18714)' }), 18714);
    eq(P.revisionFrom({ revision: '18714' }), 18714);
    eq(P.revisionFrom({}), 0); eq(P.revisionFrom(null), 0);
    return P.io.getRevision ? (world({}), P.io.getRevision().then(function (v) { eq(v, 18714); })) : Promise.resolve();
});

Promise.all(pending).then(function () {
    /* ── energy template: widget keys and device filters verified against Domoticz's dd widget sources ──
   Verified (Dynamic Dashboard widget modules + ddWidgetSettings.controller):
   gauge: deviceIdx, title, min, max, unit, ranges [{from,to,color}] - no deviceFilter (any device)
   stat-counter: deviceIdx, label, showGraph - no deviceFilter
   energy-chart: deviceIdx, chartType (shortlog|day|week|month|year|compare), title; filter 'counter'
   energy-dashboard: showWeather/Solar/Gas/House/Water/Battery/Balance, refreshInterval
   battery-status: useEnergyDashboard; self-sufficiency: showGauge; energy-weather: mode heat|hp|cool
   text-sensor: deviceIdx, showTitle; filter 'text' (SubType Text only)
   p1-electricity: deviceIdx, showPrice; filter 'p1'; kwh-summary: deviceIdx, colorToken; filter 'kwh'; gas-summary: filter 'gas' */
(function () {
    var F = P.DD_FILTER;
    function d(type, sub, extra) { return Object.assign({ Type: type, SubType: sub }, extra || {}); }
    ok(F.p1(d('P1 Smart Meter', 'Energy')) && !F.p1(d('General', 'kWh')));
    ok(F.kwh(d('General', 'kWh')) && !F.kwh(d('Energy', 'CM119')), 'kwh picker rejects Type Energy');
    ok(F.gas(d('P1 Smart Meter', 'Gas', { SwitchTypeVal: 1 })) && !F.gas(d('P1 Smart Meter', 'Gas')) && !F.gas(d('Gas', '')));
    ok(F.text(d('General', 'Text')) && !F.text(d('General', 'Alert')));
    ok(F.counter(d('RFXMeter', 'RFXMeter counter')) && F.counter(d('General', 'Managed Counter')) && !F.counter(d('Energy', 'CM119')) && !F.counter(d('Usage', 'Electric')));

    var devs = [
        dev(1, 'CM119', 'Energy', 'CM119 / CM160'), dev(2, 'Alerts', 'General', 'Alert'),
        dev(3, 'Gas old', 'Gas', ''), dev(4, 'Water', 'RFXMeter', 'RFXMeter counter', null, [0], { SwitchTypeVal: 2 })
    ];
    var r = P.generate({ plans: PLANS, devices: devs, scenes: [], registry: REG, energySettings: { idP1: 1, idGas: 3, idWater: 4, idTextSensor: 2 } }, { template: 'energy' });
    var by = {}; r.layout.widgets.forEach(function (w) { if (w.config.deviceIdx) by[w.config.deviceIdx + w.type] = w.config; });
    ok(!by['1kwh-summary'] && by['1stat-counter'], 'Energy type: kwh picker would reject it, stat-counter instead');
    ok(!by['3gas-summary'] && by['3stat-counter'], 'Type Gas: gas picker rejects it, stat-counter instead');
    ok(!by['2text-sensor'] && by['2dz-device'], 'Alert: text-sensor rejects it, device tile instead');
    ok(by['4water-summary'] && !by['4stat-counter'] && by['4energy-chart'], 'water counter: water-summary and chart');
    ok(!by['1energy-chart'] && !by['3energy-chart'], 'chart picker lists counters only');

    /* a grid meter of Type Energy: kwh picker rejects it, stat-counter instead */
    var rE = P.generate({ plans: PLANS, devices: [dev(21, 'Grid', 'Energy', 'CM119 / CM160')], scenes: [], registry: REG, energySettings: { idP1: 21 } }, { template: 'energy' });
    var tE = rE.layout.widgets.filter(function (w) { return w.config.deviceIdx === '21' || w.config.deviceIdx === 21; }).map(function (w) { return w.type; });
    ok(tE.indexOf('stat-counter') >= 0 && tE.indexOf('kwh-summary') < 0 && tE.indexOf('p1-electricity') < 0, 'Type Energy grid meter -> stat-counter: ' + tE);
    /* energyKwhToken through generate: a General kWh grid meter named like an export meter */
    function kwhTok(name) {
        var g = P.generate({ plans: PLANS, devices: [dev(22, name, 'General', 'kWh')], scenes: [], registry: REG, energySettings: { idP1: 22 } }, { template: 'energy' });
        var w = g.layout.widgets.filter(function (x) { return x.type === 'kwh-summary'; })[0];
        return w && w.config.colorToken;
    }
    eq(kwhTok('Grid export'), 'export'); eq(kwhTok('Grid'), 'import'); eq(kwhTok('Solar PV'), 'solar');
})();

/* ── loader feedback: failed read vs no settings ── */
(function () {
    var L = P.energyLoadState;
    eq(L(null, true), { settings: null, state: 'failed' }, 'network error');
    eq(L({ status: 'ERR' }, false).state, 'failed', 'ERR');
    eq(L({ status: 'ERR', error: 'no_identity', httpStatus: 403 }, false).state, 'failed', '403');
    eq(L('x', false).state, 'failed');
    eq(L({ status: 'OK', result: {} }, false).state, 'empty');
    eq(L({ status: 'OK', result: { ESettings: { idP1: -1, idSolar: '' } } }, false).state, 'empty');
    var ok1 = L({ status: 'OK', result: { ESettings: { idP1: 5 } } }, false);
    eq([ok1.state, ok1.settings.idP1], ['ok', 5]);
    /* the options step wording */
    var M = P.energyRolesMarkup, E = win.ngEsc;
    var some = { configured: false, list: [{ key: 'p1', label: 'Grid', name: 'Meter', source: 'guessed', excluded: false }], lost: [] };
    var none = { configured: false, list: [], lost: [] };
    ok(/Couldn't read your Energy Dashboard settings/.test(M(some, 'failed', E).replace(/&#39;/g, "'")), 'failed message with devices');
    ok(!/No Energy Dashboard settings found/.test(M(some, 'failed', E)));
    ok(/No Energy Dashboard settings found/.test(M(some, 'empty', E)), 'empty message');
    ok(!/read your Energy|No Energy Dashboard settings found/.test(M(some, 'ok', E)), 'ok shows neither');
    var nf = M(none, 'failed', E);
    ok(/No energy devices were found/.test(nf) && !/guessed/.test(nf), 'failed + empty list: no guessed hint');
})();

/* ── mismatched settings device: note on the guessed role ── */
(function () {
    var devs = [dev(10, 'Power', 'P1 Smart Meter', 'Energy'), dev(11, 'Gas', 'P1 Smart Meter', 'Gas', null, [0], { SwitchTypeVal: 1 }), dev(12, 'Lamp', 'Light/Switch', 'Switch', 'On/Off'),
                dev(13, 'Solar', 'General', 'kWh'), dev(14, 'Hidden', 'General', 'Percentage')];
    var res = P.resolveEnergyRoles(devs, { idP1: 99, idGas: 12, idSolar: 10, idBatterySoc: 14 });
    ok(/settings device 99 not usable/.test(res.by.p1.note) && res.by.p1.source === 'guessed', 'missing id');
    ok(/settings device 12 not usable/.test(res.by.gas.note), 'lamp is not gas');
    eq(res.by.solar.idx, '13'); ok(/settings device 10 not usable/.test(res.by.solar.note), 'device taken by another role');
    ok(res.by.batSoc.source === 'settings' && !res.by.batSoc.note, 'a good settings device has no note');
    /* nothing to guess: the note survives in lost */
    var r2 = P.resolveEnergyRoles([devs[2]], { idWater: 12 });
    eq(r2.lost.map(function (l) { return l.key; }), ['water']); ok(/not usable/.test(r2.lost[0].note));
    /* escaped in the options markup */
    var evil = '<img src=x onerror=alert(1)>';
    var html = P.energyRolesMarkup({ configured: true, list: [{ key: 'p1', label: evil, name: evil, source: 'guessed', note: evil, excluded: false }],
                                     lost: [{ key: 'water', label: evil, note: evil }] }, 'ok', win.ngEsc);
    ok(html.indexOf('<img') < 0 && html.indexOf('&lt;img') >= 0, 'hostile names and notes are escaped');
})();

/* ── stale opt-outs are pruned ── */
eq(P.pruneExclude(['solar', 'gone', 'text'], ['solar', 'p1', 'text']), ['solar', 'text']);
eq(P.pruneExclude(null, ['p1']), []);

/* an opt-out survives its role disappearing (favourites only) and coming back: the state is never pruned while rendering */
(function () {
    var devs = [dev(31, 'Grid', 'P1 Smart Meter', 'Energy'), dev(32, 'Solar', 'General', 'kWh', null, [0], { Favorite: 1 })];
    var data = { plans: PLANS, devices: devs, scenes: [], registry: REG, energySettings: { idP1: 31, idSolar: 32 } };
    var exclude = ['p1'];
    var keys = function (o) { return P.energyRoles(data, o).list.map(function (r) { return r.key + (r.excluded ? '!' : ''); }); };
    ok(keys({ energyExclude: exclude }).indexOf('p1!') >= 0, 'p1 opted out');
    ok(keys({ favoritesOnly: true, energyExclude: exclude }).indexOf('p1!') < 0 && keys({ favoritesOnly: true, energyExclude: exclude }).indexOf('p1') < 0, 'p1 gone with favourites only');
    eq(exclude, ['p1'], 'exclude array untouched');
    ok(keys({ favoritesOnly: false, energyExclude: exclude }).indexOf('p1!') >= 0, 'opt-out is back');
})();

/* ── Insights: filters, PERIOD_MAP, template, escaping ── */
(function () {
    var F = P.DD_FILTER;
    /* PERIOD_MAP: the period each chart widget calls it (DD widget sources) */
    eq(P.PERIODS, ['day', 'week', 'month', 'year']); eq(P.DEFAULT_PERIOD, 'month');
    eq(P.PERIOD_MAP.energy, { day: ['day', 'week'], week: ['week', 'month'], month: ['month', 'year'], year: ['year'] });
    eq(P.PERIOD_MAP.custom, { day: 'day', week: 'week', month: 'month', year: 'year' });
    eq(P.PERIOD_MAP.temp, { day: 'last24h', week: 'last7days', month: 'last_month', year: 'last_year' });
    eq(P.PERIOD_MAP.rain, { day: 'day', week: 'week', month: 'month', year: 'year' });
    eq(P.PERIOD_MAP.wind, { day: 'shortlog', week: 'week', month: 'month', year: 'year' });
    eq([P.PERIOD_MAP.energyCompare, P.PERIOD_MAP.windDirection], ['compare', 'direction']);
    eq(P.GOALS.filter(function (g) { return g.id === 'insights'; }).map(function (g) { return [g.label, g.icon]; }), [['Insights', 'fa-chart-line']]);
    ok(/last 24 hours/.test(P.PERIOD_NOTE) && P.PERIOD_NOTE === 'Small counter graphs and the barometer always show the last 24 hours.');

    /* filters mirror the DD pickers: rejections */
    ok(F.temp({ Type: 'Temp' }) && F.temp({ Type: 'Temp + Humidity + Baro' }) && !F.temp({ Type: 'Humidity' }) && !F.temp({ Type: 'Wind' }) && !F.temp({}));
    ok(F.wind({ Type: 'Wind' }) && !F.wind({ Type: 'Rain' }) && !F.wind({ Type: 'Temp' }));
    ok(F.rain({ Type: 'Rain' }) && !F.rain({ Type: 'Wind' }) && !F.rain({ Type: 'Temp' }));
    ok(F.baro({ Type: 'Baro' }) && F.baro({ Type: 'Temp', Barometer: 1000 }) && F.baro({ Type: 'General', SubType: 'Barometer' }) && !F.baro({ Type: 'Temp' }) && !F.baro({ Type: 'Light/Switch' }));
    ok(F.numeric({ Type: 'Temp' }) && F.numeric({ Type: 'General', SubType: 'Percentage', SwitchType: '' }) && !F.numeric({ Type: 'Light/Switch', SwitchType: 'On/Off' }) &&
       !F.numeric({ Type: 'Lighting 2' }) && !F.numeric({ Type: 'Color Switch' }) && !F.numeric({ Type: 'Blinds' }) && !F.numeric({ Type: 'Security' }) && !F.numeric({ Type: 'Temp', SwitchType: 'Dimmer' }));
    ok(F.water({ Type: 'RFXMeter', SwitchTypeVal: 2 }) && F.water({ Type: 'General', SubType: 'Counter Incremental', SwitchTypeVal: 2 }) && F.water({ Type: 'General', SubType: 'Managed Counter', SwitchTypeVal: 2 }) &&
       !F.water({ Type: 'RFXMeter', SwitchTypeVal: 1 }) && !F.water({ Type: 'General', SubType: 'kWh', SwitchTypeVal: 2 }) && !F.water({ Type: 'Temp', SwitchTypeVal: 2 }));

    var INS = ['day', 'week', 'month', 'year'];
    var ES = { idP1: 1417, idSolar: 1661, idGas: 1434, idWater: 1536, idOutsideTempSensor: 1452 };
    function gen(fx, o, reg, es) {
        var f = FIXTURES[fx];
        return P.generate({ plans: f.plans, devices: f.devices, scenes: f.scenes, registry: reg === undefined ? REG : reg, energySettings: es }, Object.assign({ template: 'insights' }, o || {}));
    }
    function byType(r, t) { return r.layout.widgets.filter(function (w) { return w.type === t; }); }
    function heads(r) { return r.layout.widgets.filter(function (w) { return w.type === 'text-note'; }).map(function (w) { return r.labels[w.id]; }); }

    INS.forEach(function (per) {
        ['dense', 'comfortable'].forEach(function (dens) {
            ['house', 'ownerish', 'mixed'].forEach(function (fx) {
                var r = gen(fx, { period: per, density: dens }, REG, fx === 'ownerish' ? ES : undefined), label = 'insights/' + fx + '/' + per + '/' + dens;
                invariants(r, REG, { cap: 48 }, label);
                eq(gen(fx, { period: per, density: dens }, REG, fx === 'ownerish' ? ES : undefined), r, label + ' deterministic');
                var ch = r.layout.widgets.filter(function (w) { return /-chart$|^temperature-graph$|^baro$/.test(w.type); });
                ch.forEach(function (w) {
                    if (w.type === 'baro') eq(w.h, dens === 'dense' ? 3 : 4, label + ' baro height');
                    else eq(w.h, dens === 'dense' ? 3 : 4, label + ' chart height');
                });
                /* per row: 3 (w8) dense when the row is full, 2 comfortable */
                var rows = {};
                ch.forEach(function (w) { (rows[w.y] = rows[w.y] || []).push(w); });
                Object.keys(rows).forEach(function (y) { ok(rows[y].length <= (dens === 'dense' ? 3 : 2), label + ' charts per row'); if (dens === 'dense' && rows[y].length === 3) eq(rows[y].map(function (w) { return w.w; }), [8, 8, 8]); });
                /* config keys and values the DD widgets read */
                byType(r, 'energy-chart').forEach(function (w) { ok(P.PERIOD_MAP.energy[per].concat(['compare']).indexOf(w.config.chartType) >= 0, label + ' energy chartType ' + w.config.chartType); ok(F.counter(devOf(fx, w.config.deviceIdx)), label + ' energy device passes the filter'); });
                byType(r, 'temperature-graph').forEach(function (w) { eq(w.config.chartType, P.PERIOD_MAP.temp[per]); ok(F.temp(devOf(fx, w.config.deviceIdx))); });
                byType(r, 'rain-chart').forEach(function (w) { eq(w.config.chartType, P.PERIOD_MAP.rain[per]); ok(F.rain(devOf(fx, w.config.deviceIdx))); });
                byType(r, 'wind-chart').forEach(function (w) { ok([P.PERIOD_MAP.wind[per], 'direction'].indexOf(w.config.chartType) >= 0); ok(F.wind(devOf(fx, w.config.deviceIdx))); });
                byType(r, 'baro').forEach(function (w) { eq(w.config.showGraph, true); ok(F.baro(devOf(fx, w.config.deviceIdx))); });
                byType(r, 'custom-chart').forEach(function (w) {
                    eq(w.config.range, P.PERIOD_MAP.custom[per]); eq(w.config.showLegend, true);
                    var n = 0; while (w.config['device' + (n + 1)] != null) { n++; ok(F.temp(devOf(fx, w.config['device' + n])), label + ' overlay device is a temp'); eq(w.config['metric' + n], 'te'); }
                    ok(n >= 2 && n <= 10, label + ' overlay devices ' + n); ok(w.config['device' + (n + 1)] == null);
                });
                byType(r, 'stat-counter').forEach(function (w) { eq(w.config.showGraph, true); if (w.config.label === 'Outside') ok(F.numeric(devOf(fx, w.config.deviceIdx))); });   /* meters: DD has no filter on stat-counter */
            });
        });
    });
    function devOf(fx, idx) { return FIXTURES[fx].devices.filter(function (d) { return d.idx === String(idx); })[0] || {}; }

    /* owner-like energy fixture, month, dense: layout */
    var ro = gen('ownerish', {}, REG, ES);
    eq(heads(ro), ['Today and history']);   /* design cycle 2: the KPI row and the history charts share one header; at most two headers */
    eq(ro.sections.map(function (s) { return s.key; }), ['insights-energy', 'insights-climate']);
    var eh = byType(ro, 'energy-chart').map(function (w) { return w.config.deviceIdx + ':' + w.config.chartType; });
    eq(eh, ['1417:month', '1661:month', '1434:month', '1536:month', '1417:year', '1417:compare']);   /* grid, solar, gas, water; the first meter gets the longer period and the comparison */
    ok(byType(ro, 'kwh-summary').length === 1 && byType(ro, 'gas-summary').length === 1, 'kwh and gas kpis');
    ok(ro.layout.widgets.every(function (w) { return w.type !== 'energy-chart' || w.config.title; }), 'chart titles');
    /* energy template golden snapshot: the owner-like fixture with full ESettings, dense and comfortable (locks the energy output against refactors) */
    var ES_GOLD = { idP1: 1417, idSolar: '1661', idGas: 1434, idWater: 1536, idOutsideTempSensor: 1452, idBatterySoc: 2170, idBatteryWatt: 2169, idBatteryEnergyIn: -1, idBatteryEnergyOut: 0, idBatteryVolt: '',
                    idExtra1: 2174, Extra1Icon: 'car', idExtra2: 1685, Extra2Icon: 'heater', idExtra3: -1, idTextSensor: 1672, idAirco: [] };
    /* design cycle 1: the overview/lights/temperature/weather/system/wallpanel/insights goldens and the OFF_GOLD hashes were re-recorded for the 6/12/18 edge family, merged short sections, headerless tiny sections and scenes-first */
    /* deliberate golden update (commit a): the water meter is a water-summary now (DD_FILTER.water matches); nothing else moved */
    var GOLDEN_DENSE = {
            version: 2, columns: 24, rowHeight: 60, margin: 8, animate: true,
            widgets: [
                {"id": "w-001awtsuo", "type": "text-note", "x": 0, "y": 0, "w": 24, "h": 1, "config": {"content": "<span style=\"font-variant:small-caps;letter-spacing:.06em;font-weight:600\">Energy overview</span>", "fontSize": 14, "textAlign": "left", "verticalAlign": "bottom", "showDivider": true}},
                {"id": "w-0017x008p", "type": "energy-dashboard", "x": 0, "y": 1, "w": 8, "h": 4, "config": {"showWeather": true, "showSolar": true, "showGas": true, "showHouse": true, "showWater": true, "showBattery": true, "showBalance": true, "refreshInterval": 60}},
                {"id": "w-000m4ibee", "type": "self-sufficiency", "x": 8, "y": 1, "w": 8, "h": 4, "config": {"showGauge": true}},
                {"id": "w-001y70bq2", "type": "battery-status", "x": 16, "y": 1, "w": 4, "h": 4, "config": {"useEnergyDashboard": true}},
                {"id": "w-001wnrxns", "type": "gauge", "x": 20, "y": 1, "w": 4, "h": 4, "config": {"deviceIdx": "2170", "title": "Battery charge", "min": 0, "max": 100, "unit": "%", "ranges": [{"from": 0, "to": 20, "color": "#df2d3a"}, {"from": 20, "to": 50, "color": "#ffb300"}, {"from": 50, "to": 100, "color": "#66bb6a"}]}},
                {"id": "w-001oh87ky", "type": "text-note", "x": 0, "y": 5, "w": 24, "h": 1, "config": {"content": "<span style=\"font-variant:small-caps;letter-spacing:.06em;font-weight:600\">Now</span>", "fontSize": 14, "textAlign": "left", "verticalAlign": "bottom", "showDivider": true}},
                {"id": "w-000uw0fuo", "type": "p1-electricity", "x": 0, "y": 6, "w": 4, "h": 3, "config": {"deviceIdx": "1417", "showPrice": true}},
                {"id": "w-000by6vn5", "type": "energy-chart", "x": 4, "y": 6, "w": 8, "h": 3, "config": {"deviceIdx": "1417", "chartType": "day", "title": "Grid, today"}},
                {"id": "w-001shoyft", "type": "kwh-summary", "x": 12, "y": 6, "w": 4, "h": 3, "config": {"deviceIdx": "1661", "colorToken": "solar"}},
                {"id": "w-0006syrwg", "type": "energy-chart", "x": 16, "y": 6, "w": 8, "h": 3, "config": {"deviceIdx": "1661", "chartType": "day", "title": "Solar, today"}},
                {"id": "w-0008iswxp", "type": "gas-summary", "x": 0, "y": 9, "w": 4, "h": 3, "config": {"deviceIdx": "1434"}},
                {"id": "w-00065n9v3", "type": "energy-chart", "x": 4, "y": 9, "w": 8, "h": 3, "config": {"deviceIdx": "1434", "chartType": "week", "title": "Gas, last 7 days"}},
                {"id": "w-0014w0vb2", "type": "water-summary", "x": 12, "y": 9, "w": 4, "h": 3, "config": {"deviceIdx": "1536"}},
                {"id": "w-000ecsa3m", "type": "energy-chart", "x": 16, "y": 9, "w": 8, "h": 3, "config": {"deviceIdx": "1536", "chartType": "week", "title": "Water, last 7 days"}},
                {"id": "w-000oi8tgn", "type": "text-note", "x": 0, "y": 12, "w": 24, "h": 1, "config": {"content": "<span style=\"font-variant:small-caps;letter-spacing:.06em;font-weight:600\">Consumers</span>", "fontSize": 14, "textAlign": "left", "verticalAlign": "bottom", "showDivider": true}},
                {"id": "w-001273rng", "type": "stat-counter", "x": 0, "y": 13, "w": 6, "h": 2, "config": {"deviceIdx": "2169", "label": "Battery power", "showGraph": true}},
                {"id": "w-001nzhb77", "type": "stat-counter", "x": 6, "y": 13, "w": 6, "h": 2, "config": {"deviceIdx": "2174", "label": "EV charging", "showGraph": true}},
                {"id": "w-00179mm1i", "type": "stat-counter", "x": 12, "y": 13, "w": 6, "h": 2, "config": {"deviceIdx": "1685", "label": "Heat pump", "showGraph": true}},
                {"id": "w-001snhiqp", "type": "energy-weather", "x": 18, "y": 13, "w": 6, "h": 2, "config": {"mode": "heat"}},
                {"id": "w-000b2j535", "type": "gauge", "x": 0, "y": 15, "w": 8, "h": 3, "config": {"deviceIdx": "1686", "title": "Heat pump COP", "min": 0, "max": 8, "unit": ""}},
                {"id": "w-000nxsqwn", "type": "text-sensor", "x": 8, "y": 15, "w": 16, "h": 3, "config": {"deviceIdx": "1672", "showTitle": true}},
                {"id": "w-001l8inkf", "type": "dz-device", "x": 0, "y": 18, "w": 12, "h": 2, "config": {"deviceIdx": "1535", "compact": true}},
                {"id": "w-0010wd2xj", "type": "dz-device", "x": 12, "y": 18, "w": 12, "h": 2, "config": {"deviceIdx": "2218", "compact": true}}
            ]
    };
    var GOLDEN_COMFORTABLE = {
            version: 2, columns: 24, rowHeight: 60, margin: 8, animate: true,
            widgets: [
                {"id": "w-001awtsuo", "type": "text-note", "x": 0, "y": 0, "w": 24, "h": 1, "config": {"content": "<span style=\"font-variant:small-caps;letter-spacing:.06em;font-weight:600\">Energy overview</span>", "fontSize": 14, "textAlign": "left", "verticalAlign": "bottom", "showDivider": true}},
                {"id": "w-0017x008p", "type": "energy-dashboard", "x": 0, "y": 1, "w": 8, "h": 4, "config": {"showWeather": true, "showSolar": true, "showGas": true, "showHouse": true, "showWater": true, "showBattery": true, "showBalance": true, "refreshInterval": 60}},
                {"id": "w-000m4ibee", "type": "self-sufficiency", "x": 8, "y": 1, "w": 8, "h": 4, "config": {"showGauge": true}},
                {"id": "w-001y70bq2", "type": "battery-status", "x": 16, "y": 1, "w": 4, "h": 4, "config": {"useEnergyDashboard": true}},
                {"id": "w-001wnrxns", "type": "gauge", "x": 20, "y": 1, "w": 4, "h": 4, "config": {"deviceIdx": "2170", "title": "Battery charge", "min": 0, "max": 100, "unit": "%", "ranges": [{"from": 0, "to": 20, "color": "#df2d3a"}, {"from": 20, "to": 50, "color": "#ffb300"}, {"from": 50, "to": 100, "color": "#66bb6a"}]}},
                {"id": "w-001oh87ky", "type": "text-note", "x": 0, "y": 5, "w": 24, "h": 1, "config": {"content": "<span style=\"font-variant:small-caps;letter-spacing:.06em;font-weight:600\">Now</span>", "fontSize": 14, "textAlign": "left", "verticalAlign": "bottom", "showDivider": true}},
                {"id": "w-000uw0fuo", "type": "p1-electricity", "x": 0, "y": 6, "w": 8, "h": 4, "config": {"deviceIdx": "1417", "showPrice": true}},
                {"id": "w-000by6vn5", "type": "energy-chart", "x": 8, "y": 6, "w": 16, "h": 4, "config": {"deviceIdx": "1417", "chartType": "day", "title": "Grid, today"}},
                {"id": "w-001shoyft", "type": "kwh-summary", "x": 0, "y": 10, "w": 8, "h": 3, "config": {"deviceIdx": "1661", "colorToken": "solar"}},
                {"id": "w-0006syrwg", "type": "energy-chart", "x": 8, "y": 10, "w": 16, "h": 3, "config": {"deviceIdx": "1661", "chartType": "day", "title": "Solar, today"}},
                {"id": "w-0008iswxp", "type": "gas-summary", "x": 0, "y": 13, "w": 8, "h": 3, "config": {"deviceIdx": "1434"}},
                {"id": "w-00065n9v3", "type": "energy-chart", "x": 8, "y": 13, "w": 16, "h": 3, "config": {"deviceIdx": "1434", "chartType": "week", "title": "Gas, last 7 days"}},
                {"id": "w-0014w0vb2", "type": "water-summary", "x": 0, "y": 16, "w": 8, "h": 3, "config": {"deviceIdx": "1536"}},
                {"id": "w-000ecsa3m", "type": "energy-chart", "x": 8, "y": 16, "w": 16, "h": 3, "config": {"deviceIdx": "1536", "chartType": "week", "title": "Water, last 7 days"}},
                {"id": "w-000oi8tgn", "type": "text-note", "x": 0, "y": 19, "w": 24, "h": 1, "config": {"content": "<span style=\"font-variant:small-caps;letter-spacing:.06em;font-weight:600\">Consumers</span>", "fontSize": 14, "textAlign": "left", "verticalAlign": "bottom", "showDivider": true}},
                {"id": "w-001273rng", "type": "stat-counter", "x": 0, "y": 20, "w": 6, "h": 2, "config": {"deviceIdx": "2169", "label": "Battery power", "showGraph": true}},
                {"id": "w-001nzhb77", "type": "stat-counter", "x": 6, "y": 20, "w": 6, "h": 2, "config": {"deviceIdx": "2174", "label": "EV charging", "showGraph": true}},
                {"id": "w-00179mm1i", "type": "stat-counter", "x": 12, "y": 20, "w": 6, "h": 2, "config": {"deviceIdx": "1685", "label": "Heat pump", "showGraph": true}},
                {"id": "w-001snhiqp", "type": "energy-weather", "x": 18, "y": 20, "w": 6, "h": 2, "config": {"mode": "heat"}},
                {"id": "w-000b2j535", "type": "gauge", "x": 0, "y": 22, "w": 8, "h": 3, "config": {"deviceIdx": "1686", "title": "Heat pump COP", "min": 0, "max": 8, "unit": ""}},
                {"id": "w-000nxsqwn", "type": "text-sensor", "x": 8, "y": 22, "w": 16, "h": 3, "config": {"deviceIdx": "1672", "showTitle": true}},
                {"id": "w-001l8inkf", "type": "dz-device", "x": 0, "y": 25, "w": 12, "h": 2, "config": {"deviceIdx": "1535", "compact": true}},
                {"id": "w-0010wd2xj", "type": "dz-device", "x": 12, "y": 25, "w": 12, "h": 2, "config": {"deviceIdx": "2218", "compact": true}}
            ]
    };
    eq(P.generate({ plans: PLANS, devices: ownerDevices(), scenes: [], registry: REG, energySettings: ES_GOLD }, { template: 'energy', density: 'dense' }).layout, GOLDEN_DENSE, 'energy golden, dense');
    eq(P.generate({ plans: PLANS, devices: ownerDevices(), scenes: [], registry: REG, energySettings: ES_GOLD }, { template: 'energy', density: 'comfortable' }).layout, GOLDEN_COMFORTABLE, 'energy golden, comfortable');
    ok(!P.generate({ plans: PLANS, devices: ownerDevices(), scenes: [], registry: REG, energySettings: ES }, { template: 'energy' }).layout.widgets.some(function (w) { return w.type === 'custom-chart' || w.type === 'temperature-graph' || w.type === 'wind-chart'; }), 'energy template has no Insights charts');

    /* Today: realistic meters carry a SwitchType string and still get their kpi (DD's stat-counter has no filter) */
    var realMeters = [
        dev(1, 'Power', 'P1 Smart Meter', 'Energy', 'Energy', [0], { SwitchTypeVal: 0 }),
        dev(2, 'Gasmeter', 'P1 Smart Meter', 'Gas', 'Gas', [0], { SwitchTypeVal: 1 }),
        dev(3, 'Watermeter', 'RFXMeter', 'RFXMeter counter', 'Water', [0], { SwitchTypeVal: 2 }),
        dev(4, 'Garage meter', 'RFXMeter', 'RFXMeter counter', 'Energy', [0], { SwitchTypeVal: 0 }),
        dev(5, 'Pool meter', 'RFXMeter', 'RFXMeter counter', 'Counter', [0], { SwitchTypeVal: 3 })
    ];
    var rm = P.generate({ plans: PLANS, devices: realMeters, scenes: [], registry: REG }, { template: 'insights' });
    var todayIdx = rm.layout.widgets.filter(function (w) { return /summary$|^stat-counter$|^p1-electricity$/.test(w.type); }).map(function (w) { return w.config.deviceIdx; }).sort();
    eq(todayIdx, ['1', '2', '3', '4', '5'], 'every meter with a SwitchType is in Today');
    ok(byType(rm, 'stat-counter').some(function (w) { return w.config.deviceIdx === '3'; }), 'water meter is a stat-counter kpi');
    ok(rm.sections.filter(function (x) { return x.key === 'insights-energy'; })[0].count >= 5);

    /* meter cap: chartable meters first (role order kept), the rest listed as skipped */
    var capDevs = [dev(10, 'Heater', 'Usage', 'Electric', null, [0])];
    for (var mi = 0; mi < 7; mi++) capDevs.push(dev(20 + mi, 'Counter ' + mi, 'RFXMeter', 'RFXMeter counter', 'Energy', [0], { SwitchTypeVal: 0 }));
    var rcap = P.generate({ plans: PLANS, devices: capDevs, scenes: [], registry: REG }, { template: 'insights', cap: 48 });
    var capMain = rcap.layout.widgets.filter(function (w) { return w.type === 'energy-chart' && w.config.chartType === 'month'; }).map(function (w) { return w.config.deviceIdx; });
    eq(capMain, ['20', '21', '22', '23', '24', '25'], 'six chartable meters before the non-chartable one, in order');
    ok(rcap.skipped.some(function (s) { return s.idx === '10' && /meter limit/.test(s.reason); }) && rcap.skipped.some(function (s) { return s.idx === '26' && /meter limit/.test(s.reason); }), 'meters over the cap are skipped with a reason');
    /* a lone non-chartable meter within the cap keeps its Today kpi */
    var rlone = P.generate({ plans: PLANS, devices: capDevs.slice(0, 3), scenes: [], registry: REG }, { template: 'insights' });
    ok(rlone.layout.widgets.some(function (w) { return w.config.deviceIdx === '10'; }), 'non-chartable meter within the cap has its kpi');
    /* a meter nothing can show (no stat-counter, no chart) is skipped, not lost */
    var noStat = registryOf({}, ['stat-counter', 'energy-chart']);
    var rns = P.generate({ plans: PLANS, devices: [dev(10, 'Heater', 'Usage', 'Electric', null, [0])], scenes: [], registry: noStat }, { template: 'insights' });
    ok(rns.skipped.some(function (s) { return s.idx === '10' && s.reason; }), 'unshowable meter is listed as skipped');

    /* step 1: Insights needs no room; without rooms Climate is dropped */
    ok(P.roomsRequired('overview') && P.roomsRequired('lights') && P.roomsRequired('temperature') && !P.roomsRequired('energy') && !P.roomsRequired('insights'));
    var rnr = P.generate({ plans: FIXTURES.house.plans, devices: FIXTURES.house.devices, scenes: [], registry: REG }, { template: 'insights', plans: [], unassigned: false });
    ok(rnr.layout.widgets.length > 0, 'no rooms: the room charts are dropped, the rest stays');
    ok(byType(rnr, 'temperature-graph').length === 0 && byType(rnr, 'custom-chart').length === 0);

    /* energy roles list: Insights shows only the meters and outside temperature, with its own heading */
    var resR = P.resolveEnergyRoles(ownerDevices(), ES_GOLD);
    var mAll = P.energyRolesMarkup(resR, 'ok', win.ngEsc), mIns = P.energyRolesMarkup(resR, 'ok', win.ngEsc, 'insights');
    ok(/>Using your Energy Dashboard settings</.test(mAll) && /data-role="batSoc"/.test(mAll) && /data-role="text"/.test(mAll));
    ok(/>Using your Energy Dashboard settings for the meters</.test(mIns), 'insights heading');
    ['p1', 'solar', 'gas', 'water', 'outside', 'extra1', 'extra2'].forEach(function (k) { ok(mIns.indexOf('data-role="' + k + '"') > 0, 'insights lists ' + k); });
    ['batSoc', 'batWatt', 'text', 'cop'].forEach(function (k) { ok(mIns.indexOf('data-role="' + k + '"') < 0, 'insights hides ' + k); });
    ok(/No energy devices were found/.test(P.energyRolesMarkup(P.resolveEnergyRoles([], null), 'empty', win.ngEsc, 'insights')));

    /* the period chips are for Insights, Temperature and Weather */
    var chipF = function (a, on, h) { return '[' + a + '|' + on + '|' + h + ']'; };
    ['overview', 'lights', 'energy', 'wallpanel', 'system'].forEach(function (g) { eq(P.periodChipsFor(g, 'month', chipF, win.ngEsc), '', g + ' has no period chips'); });
    ['temperature', 'weather', 'insights'].forEach(function (g) { ok(P.periodChipsFor(g, 'month', chipF, win.ngEsc).indexOf('data-act="period"') >= 0, g + ' has period chips'); });
    var pci = P.periodChipsFor('insights', 'year', chipF, win.ngEsc);
    ok(/data-v="year"[^\]]*\|true\|Year/.test(pci) && /data-v="day"[^\]]*\|false\|Day/.test(pci) && pci === P.periodChips('year', chipF, win.ngEsc));

    /* house fixture: rooms and weather */
    var rh = gen('house', {});
    eq(heads(rh), ['Today and history', 'Climate and weather']);
    var tg = byType(rh, 'temperature-graph');
    ok(tg.length === 1 && tg.map(function (w) { return w.config.title; }).join() === 'Living', 'design cycle 2: one room graph beside the overlay (12 | 12): ' + tg.map(function (w) { return w.config.title; }));
    var cc = byType(rh, 'custom-chart')[0];
    eq([cc.config.device1, cc.config.device2, cc.config.device3, cc.config.device4], ['9', '16', '20', '21'], 'overlay lists every temperature sensor, in room order');
    ok(byType(rh, 'rain-chart').length === 1 && byType(rh, 'wind-chart').length === 2 && byType(rh, 'baro').length === 0);
    var nm = P.generate({ plans: FIXTURES.house.plans, devices: FIXTURES.house.devices.filter(function (d) { return d.Type !== 'P1 Smart Meter'; }), scenes: [], registry: REG }, { template: 'insights' });
    eq(nm.sections.map(function (x) { return x.key; }), ['insights-energy', 'insights-climate'], 'a house without meters has no history charts (the first section keeps the outside temperature)');
    /* room selection limits the room charts */
    var rk = P.generate({ plans: FIXTURES.house.plans, devices: FIXTURES.house.devices, scenes: [], registry: REG }, { template: 'insights', plans: ['3'], unassigned: false });
    eq(byType(rk, 'temperature-graph').map(function (w) { return w.config.title; }), ['Kitchen']);
    ok(byType(rk, 'custom-chart').length === 0, 'one sensor is not an overlay');

    /* excluded role: no Today kpi nor chart for it */
    var rx = P.generate({ plans: PLANS, devices: ownerDevices(), scenes: [], registry: REG, energySettings: ES }, { template: 'insights', energyExclude: ['p1'] });
    ok(!rx.layout.widgets.some(function (w) { return w.config.deviceIdx === '1417' || w.config.deviceIdx === 1417; }), 'left-out role is gone');
    ok(rx.skipped.some(function (s) { return s.idx === '1417'; }));

    /* registry without chart widgets: sections drop, nothing crashes */
    var bare = registryOf({}, ['energy-chart', 'custom-chart', 'temperature-graph', 'rain-chart', 'wind-chart', 'baro']);
    var rb = gen('ownerish', {}, bare, ES);
    ok(!rb.layout.widgets.some(function (w) { return /chart$|graph$|^baro$/.test(w.type); }), 'unknown chart types are not used');
    invariants(rb, bare, { cap: 48 }, 'insights/bare');
    /* cap */
    var rc = gen('house', { cap: 24 }); ok(rc.layout.widgets.length <= 24);
    var rc2 = P.generate({ plans: FIXTURES.house.plans, devices: FIXTURES.house.devices, scenes: [], registry: REG }, { template: 'insights', cap: 5 });
    ok(rc2.layout.widgets.length <= 24, 'cap is clamped');

    /* empty house: friendly empty state, no crash */
    var re = gen('empty', {}); eq(re.layout.widgets, []); eq(re.placed, []);
    ok(/nothing to chart/i.test(P.emptyText('insights')) && /Nothing matches/.test(P.emptyText('overview')));
    eq(P.generate({}, { template: 'insights' }).layout.widgets, []);
    eq(P.generate({ plans: null, devices: null, scenes: null }, { template: 'insights', period: 'bogus' }).layout.widgets, []);
    /* an unknown period falls back to month */
    eq(byType(gen('house', { period: 'decade' }), 'temperature-graph')[0].config.chartType, 'last_month');

    /* the period chips */
    var chip = function (a, on, h) { return '[' + a + '|' + on + '|' + h + ']'; };
    var pc = P.periodChips('week', chip, win.ngEsc);
    ok(/data-v="week"[^\]]*\|true\|Week/.test(pc) && /data-v="month"[^\]]*\|false\|Month/.test(pc) && pc.indexOf('last 24 hours') > 0);

    /* hostile device and room names */
    var HOSTILE = '<img src=x onerror=alert(1)>"\'&';
    var hp = [{ idx: '2', Name: HOSTILE + 'Room', Order: '1' }, { idx: '3', Name: 'B', Order: '2' }];
    var hd = [dev(1, HOSTILE + 'T1', 'Temp', 'LaCrosse', null, [2]), dev(2, HOSTILE + 'T2', 'Temp', 'LaCrosse', null, [3]),
              dev(3, HOSTILE + 'Wind', 'Wind', 'TFA', null, [2]), dev(4, HOSTILE + 'Rain', 'Rain', 'TFA', null, [2]),
              dev(5, HOSTILE + 'Meter', 'RFXMeter', 'RFXMeter counter', null, [2], { SwitchTypeVal: 0 }), dev(6, HOSTILE + 'Baro', 'Baro', 'x', null, [2])];
    var rhs = P.generate({ plans: hp, devices: hd, scenes: [], registry: REG }, { template: 'insights' });
    ok(rhs.layout.widgets.length > 4, 'hostile fixture builds charts');
    rhs.layout.widgets.forEach(function (w) {
        Object.keys(w.config).forEach(function (k) {
            var v = w.config[k];
            if (w.type === 'text-note' && k === 'content') ok(v.indexOf('<img') < 0 && v.indexOf('onerror') < 0 || v.indexOf('&lt;') >= 0, 'header text escaped');
            else if (k === 'title' || k === 'label') ok(!/[<>]/.test(v), 'title has no markup: ' + v);
        });
    });
    var html = P.previewHtml(rhs, { esc: win.ngEsc });
    ok(html.indexOf('<img') < 0 && html.indexOf('onerror=alert') < 0 || html.indexOf('&lt;img') >= 0);
    ok(html.indexOf('<img') < 0, 'preview escapes names');
})();

/* ── schematic preview cards ── */
(function () {
    var hostile = '<img src=x onerror=alert(1)>';
    /* familyOf: every type the generator emits, over every template, is a known family */
    var big = [dev(1, 'Lamp', 'Light/Switch', 'Switch', 'On/Off', [2]), dev(2, 'Dimmer', 'Light/Switch', 'Switch', 'Dimmer', [2], { Level: 50, MaxDimLevel: 100, Data: 'Set Level: 50 %' }),
        dev(3, 'Temp', 'Temp', 'LaCrosse', null, [2], { Data: '21.5 C' }), dev(4, 'Thermostat', 'Setpoint', 'SetPoint', null, [2]), dev(5, 'Power', 'P1 Smart Meter', 'Energy', null, [3]),
        dev(6, 'Gas', 'P1 Smart Meter', 'Gas', null, [3]), dev(7, 'Solar', 'General', 'kWh', null, [3]), dev(8, 'Usage', 'Usage', 'Electric', null, [3]),
        dev(9, 'Outside', 'Temp', 'LaCrosse', null, [4]), dev(10, 'Wind', 'Wind', 'TFA', null, [4]), dev(11, 'Rain', 'Rain', 'TFA', null, [4]), dev(12, 'Baro', 'General', 'Barometer', null, [4]),
        dev(13, 'Kitchen temp', 'Temp', 'LaCrosse', null, [3]), dev(14, 'Meter', 'RFXMeter', 'Counter', 'Energy', [3], { SwitchTypeVal: 0 }), dev(15, 'Battery', 'General', 'Percentage', null, [3], { Data: '80 %' })];
    var seen = {};
    ['overview', 'lights', 'energy', 'temperature', 'insights'].forEach(function (t) {
        var r = P.generate({ plans: PLANS, devices: big, scenes: [{ idx: '1', Name: 'Movie', Type: 'Scene', PlanIDs: [2] }], registry: REG, energySettings: { idP1: 5, idGas: 6, idSolar: 7, idBatteryLevel: 15 } }, { template: t });
        var html = P.previewHtml(r, { esc: win.ngEsc, devices: big });
        var cards = html.match(/<div class="dzw-pv /g) || [];
        var nonSpacer = r.layout.widgets.filter(function (w) { return r.placed.some(function (p) { return p.id === w.id; }) || (r.kinds && r.kinds[w.id] === 'header'); });
        eq(cards.length, nonSpacer.length, t + ': one card per non-spacer widget');
        r.layout.widgets.forEach(function (w) {
            var f = P.familyOf(w.type, w.config, null); seen[w.type] = f;
            ok(f !== 'generic', t + ': known family for ' + w.type);
            if (nonSpacer.indexOf(w) >= 0) ok(html.indexOf('dzw-pv--' + f) >= 0, t + ': card of family ' + f);
        });
        ok(html.indexOf('<img') < 0);
    });
    ok(Object.keys(seen).length >= 8, 'several widget types generated: ' + Object.keys(seen).join(','));
    Object.keys(P.FALLBACK_LIMITS).forEach(function (t) { ok(P.familyOf(t, {}, null) !== 'generic', 'fallback type ' + t); });
    eq(P.familyOf('dz-device', { compact: true }), 'pill'); eq(P.familyOf('dz-device', {}), 'tile');
    eq(['dz-scene', 'dz-room', 'dz-favorites', 'text-note', 'clock', 'weather', 'weather-forecast', 'sun-info', 'moon-phase', 'combo-thermostat', 'gauge', 'kwh-summary', 'gas-summary', 'p1-electricity', 'stat-counter', 'energy-dashboard', 'self-sufficiency', 'battery-status', 'energy-chart', 'custom-chart', 'temperature-graph', 'rain-chart', 'wind-chart', 'baro', 'domoticz-log', 'activity-log'].map(function (t) { return P.familyOf(t, {}); }),
       ['scene', 'room', 'favorites', 'header', 'clock', 'weather', 'forecast', 'sunmoon', 'sunmoon', 'setpoint', 'gauge', 'energy-stat', 'energy-stat', 'energy-stat', 'energy-stat', 'energy-dash', 'energy-dash', 'energy-dash', 'chart', 'chart', 'chart', 'chart', 'chart', 'chart', 'log', 'log']);
    /* the real DD ids resolve; the old short keys never matched a widget */
    eq([P.familyOf('favorites', {}), P.familyOf('forecast', {})], ['generic', 'generic'], 'no stale favorites / forecast keys');
    ['dz-favorites', 'weather-forecast'].forEach(function (t) {
        ok(P.TYPE_LABEL[t], 'label for ' + t);
        var c = P.previewCardHtml({ id: 'a', type: t, x: 0, y: 0, w: 6, h: 4, config: {} }, {}, { esc: win.ngEsc });
        ok(c.indexOf('dzw-pv--generic') < 0 && c.indexOf('>' + P.TYPE_LABEL[t] + '<') >= 0 || c.indexOf(P.TYPE_LABEL[t]) >= 0, t + ' card shows its label');
    });
    eq(P.categoryOf({ type: 'weather-forecast' }, null), 'climate');
    eq(P.categoryOf({ type: 'dz-favorites' }, null), 'light');
    eq(P.familyOf('nope', {}), 'generic');
    var g = P.previewCardHtml({ id: 'a', type: 'nope', x: 0, y: 0, w: 3, h: 2, config: {} }, {}, { esc: win.ngEsc });
    ok(g.indexOf('dzw-pv--generic') >= 0 && g.indexOf('>nope<') >= 0, 'generic card shows the type label');
    /* categoryOf */
    eq(P.categoryOf({ type: 'kwh-summary' }, null), 'energy'); eq(P.categoryOf({ type: 'temperature-graph' }, null), 'climate');
    eq(P.categoryOf({ type: 'dz-scene' }, null), 'light'); eq(P.categoryOf({ type: 'dz-device', config: {} }, dev(1, 'L', 'Light/Switch', 'Switch', 'Dimmer')), 'light');
    eq(P.categoryOf({ type: 'dz-device', config: {} }, dev(1, 'T', 'Temp', 'x')), 'climate'); eq(P.categoryOf({ type: 'dz-device', config: {} }, dev(1, 'U', 'Usage', 'Electric')), 'energy');
    eq(P.categoryOf({ type: 'clock' }, null), 'info'); eq(P.categoryOf({ type: 'gauge', config: { title: 'Battery charge' } }, null), 'energy');
    /* valueText */
    eq(P.valueText(dev(1, 'x', 'Temp', 'x', null, null, { Data: '21.5 C' })), '21.5 C'); eq(P.valueText(dev(1, 'x', 'Light/Switch', 'x', null, null, { Status: 'On' })), 'On');
    eq(P.valueText(null), ''); eq(P.valueText(dev(1, 'x', 'T', 'x', null, null, { Data: 'a & b' })), 'a &amp; b');
    var hv = P.valueText(dev(1, 'x', 'T', 'x', null, null, { Data: hostile + '5 W' }));
    ok(hv.indexOf('<') < 0 && hv.indexOf('>') < 0, 'value has no markup: ' + hv);
    ok(P.valueText(dev(1, 'x', 'T', 'x', null, null, { Data: new Array(80).join('z') })).length <= 30, 'value is short');
    /* fractionOf clamps */
    eq(P.fractionOf({ Level: 50, MaxDimLevel: 100 }), 0.5); eq(P.fractionOf({ Level: 500, MaxDimLevel: 100 }), 1); eq(P.fractionOf({ Data: '150 %' }), 1);
    eq(P.fractionOf({ Data: '-5 %' }), 0); eq(P.fractionOf({ Data: '37,5 %' }), 0.375); eq(P.fractionOf({ Data: '1.2 kW' }), null); eq(P.fractionOf(null), null);
    /* ariaLabel */
    eq(P.ariaLabel('Energy', 'Dimmer', 'Lamp', 3, 2), 'Energy, Dimmer, Lamp, 3 by 2'); eq(P.ariaLabel('Info', 'Gauge', '', 2, 3), 'Info, Gauge, 2 by 3'); eq(P.ariaLabel('', 'Header', 'X', 24, 1), 'Header, X, 24 by 1');
    /* entities in Data are decoded, then escaped */
    eq(P.valueText(dev(1, 'x', 'T', 'x', null, null, { Data: '21.5 &deg;C' })), '21.5 \u00b0C');
    eq(P.valueText(dev(1, 'x', 'T', 'x', null, null, { Data: '&lt;b&gt;1' })).indexOf('<'), -1);
    /* numeric entities decode too (decimal and hex), then markup characters are dropped and quotes escaped */
    eq(P.valueText(dev(1, 'x', 'T', 'x', null, null, { Data: '&#60;b&#62;1' })), 'b 1', 'decimal entities for < and >');
    eq(P.valueText(dev(1, 'x', 'T', 'x', null, null, { Data: '&#x3c;i&#x3E;2' })), 'i 2', 'hex entities for < and >');
    eq(P.valueText(dev(1, 'x', 'T', 'x', null, null, { Data: '5&#x22;' })), '5&quot;', 'a numeric quote is escaped, not left raw');
    /* a double-encoded payload is decoded once only: it never turns into markup */
    var dbl = P.valueText(dev(1, 'x', 'T', 'x', null, null, { Data: '&amp;lt;img src=x&amp;gt;' }));
    ok(dbl.indexOf('<') < 0 && dbl.indexOf('>') < 0 && dbl === '&amp;lt;img src=x&amp;gt;', 'double encoding stays text: ' + dbl);
    /* quote-breaking name stays inside the aria-label; category name is in it; role img, no title */
    var qn = '" onmouseover="alert(1)" x="';
    var qc = P.previewCardHtml({ id: 'w', type: 'dz-device', w: 4, h: 3, config: { deviceIdx: '7' } }, { '7': { idx: '7', Name: qn, Type: 'Temp', SubType: 'x', Data: '1' } }, { esc: win.ngEsc, name: qn });
    ok(qc.indexOf('" onmouseover=') < 0 && qc.indexOf('&quot; onmouseover=') >= 0, 'quote escaped in aria-label: ' + qc);
    ok(/aria-label="Climate, /.test(qc) && qc.indexOf('role="img"') >= 0 && qc.indexOf(' title=') < 0, 'category in label, role img, no title');
    ok(qc.indexOf('dzw-pv-cat') >= 0, 'category glyph beside the icon');
    /* the scrolling wrap is keyboard reachable (the step renderer is not exposed, so check the source) */
    var wrapTag = /<div class="dzw-preview-wrap"[^>]*>/.exec(fs.readFileSync(path.join(__dirname, '..', 'src', 'js', 'dashboard-wizard.js'), 'utf8'));
    ok(wrapTag && /tabindex="0"/.test(wrapTag[0]) && /role="region"/.test(wrapTag[0]) && /aria-label="Dashboard preview"/.test(wrapTag[0]), 'preview wrap has tabindex, role, aria-label');
    /* hostile names and values in the card */
    var d = { idx: '7', Name: hostile, Type: 'Temp', SubType: 'x', Data: hostile };
    var card = P.previewCardHtml({ id: 'w', type: 'dz-device', x: 0, y: 0, w: 4, h: 3, config: { deviceIdx: '7' } }, { '7': d }, { esc: win.ngEsc, name: hostile });
    ok(card.indexOf('<img') < 0 && card.indexOf('&lt;img') >= 0, 'card escapes name and value');
    var card2 = P.previewCardHtml({ id: 'w', type: 'dz-device', x: 0, y: 0, w: 4, h: 3, config: { idx: '7' } }, function (i) { return i === '7' ? d : null; }, { esc: win.ngEsc });
    ok(card2.indexOf('<img') < 0, 'idx key and a lookup function work');
    ok(card.indexOf('aria-label="') >= 0 && card.indexOf('dzw-pv--c-climate') >= 0);
    /* guessed badge and legend */
    ok(P.previewCardHtml({ id: 'w', type: 'gauge', w: 2, h: 3, config: {} }, {}, { esc: win.ngEsc, guessed: true }).indexOf('Guessed') >= 0);
    ok(P.previewCardHtml({ id: 'w', type: 'gauge', w: 2, h: 3, config: {} }, {}, { esc: win.ngEsc }).indexOf('Guessed') < 0);
    var lg = P.previewLegendHtml({ esc: win.ngEsc });
    ok(/Energy/.test(lg) && /Climate/.test(lg) && /Lights/.test(lg) && /Info/.test(lg) && lg.indexOf('Schematic preview, shapes are illustrative.') >= 0);
    /* the energy template marks guessed roles */
    var rg = P.generate({ plans: PLANS, devices: [dev(5, 'Power', 'P1 Smart Meter', 'Energy', null, [3])], scenes: [], registry: REG }, { template: 'energy' });
    ok(rg.placed.some(function (p) { return p.guessed === true; }), 'guessed roles flagged');
    ok(P.previewHtml(rg, { esc: win.ngEsc, devices: [] }).indexOf('Guessed') >= 0);
})();

/* ── WIDGET_SPECS, summary lists, new energy / climate behaviour ── */
(function () {
    var SPECS = P.WIDGET_SPECS, BANDS = ['hero', 'kpi', 'tile', 'text', 'chart', 'list', 'feature', 'room', 'header'];
    var DD = {   /* the registry descriptors of the DD types added after the wizard (12-column units, from the DD widget sources; no maxH means unbounded) */
        'dz-favorites': { minW: 3, maxW: 12, minH: 4, maxH: 20 }, 'quick-actions': { minW: 2, maxW: 12, minH: 2 },
        'quick-stat': { minW: 2, maxW: 12, minH: 2, maxH: 8 }, 'water-summary': { minW: 2, maxW: 4, minH: 2, maxH: 3 },
        'kwh-top-consumers': { minW: 2, maxW: 6, minH: 3, maxH: 10 }, 'weather-forecast': { minW: 3, maxW: 12, minH: 2, maxH: 6 },
        'sun-info': { minW: 1, maxW: 4, minH: 2, maxH: 3 }, 'moon-phase': { minW: 1, maxW: 4, minH: 2, maxH: 4 },
        'camera-feed': { minW: 2, maxW: 6, minH: 2, maxH: 6 }, 'dial': { minW: 1, maxW: 4, minH: 2, maxH: 5 },
        'thermostat6': { minW: 2, maxW: 6, minH: 2, maxH: 5 }, 'activity-log': { minW: 2, maxW: 8, minH: 3, maxH: 12 },
        'domoticz-log': { minW: 4, maxW: 12, minH: 3, maxH: 10 }, 'system-status': { minW: 2, maxW: 6, minH: 2, maxH: 4 },
        'battery-monitor': { minW: 2, maxW: 6, minH: 3, maxH: 10 }, 'timeout-monitor': { minW: 2, maxW: 6, minH: 3, maxH: 10 },
        'google-calendar': { minW: 3, maxW: 8, minH: 3, maxH: 8 }, 'rss-feed': { minW: 3, maxW: 12, minH: 2, maxH: 10 },
        'html-widget': { minW: 2, maxW: 12, minH: 2, maxH: 12 }, 'image-widget': { minW: 2, maxW: 12, minH: 2, maxH: 12 },
        'iframe-embed': { minW: 2, maxW: 12, minH: 2, maxH: 16 }
    };
    eq(Object.keys(DD).length, 21);
    eq(SPECS.map(function (s) { return s.type; }).filter(function (t, i, a) { return a.indexOf(t) !== i; }), [], 'spec types are unique');
    SPECS.forEach(function (s) {
        var t = s.type;
        ok(P.FALLBACK_LIMITS[t], t + ' has a fallback limit');
        var L = P.limitsFor(t, false, REG), F = P.FALLBACK_LIMITS[t];
        eq([L.minW, L.maxW, L.minH, L.maxH], [P.scaleW(F.minW), P.scaleW(F.maxW), F.minH, F.maxH || 20], t + ' limits double the registry widths');
        ok(BANDS.indexOf(s.band) >= 0, t + ' band');
        ok(typeof s.needs === 'string' && s.needs, t + ' needs');
        ok(s.filter === null || typeof P.DD_FILTER[s.filter] === 'function', t + ' filter is a DD_FILTER key or null');
        ok(typeof s.ddCategory === 'string' && s.ddCategory && typeof s.label === 'string' && s.label, t + ' category and label');
        ok(typeof s.build === 'function' && typeof s.max === 'number' && typeof s.custom === 'boolean', t + ' build, max, custom');
        if (s.family !== 'generic') eq(P.familyOf(t, {}), s.family, t + ' preview family matches the spec');
        eq(plain(s.build([], {})) !== undefined, true, t + ' builds from nothing');
    });
    Object.keys(DD).forEach(function (t) { eq(P.FALLBACK_LIMITS[t], DD[t], t + ' fallback equals the DD descriptor'); });
    ok(SPECS.some(function (s) { return s.band === 'list'; }), 'a list band exists');
    eq(SPECS.filter(function (s) { return s.band === 'list'; }).map(function (s) { return s.type; }).sort(),
       ['activity-log', 'battery-monitor', 'domoticz-log', 'google-calendar', 'kwh-top-consumers', 'quick-stat', 'rss-feed', 'timeout-monitor']);
    function spec(t) { return SPECS.filter(function (s) { return s.type === t; })[0]; }

    /* build() shapes: values only, serialisable */
    eq(spec('quick-actions').build([
        { kind: 'scene', idx: 5, label: 'Movie' }, { kind: 'group', idx: '6', label: 'All' }, { kind: 'security', idx: '7', label: 'Alarm' },
        { kind: 'selector', idx: '8', label: 'Mode' }, { kind: 'blind', idx: '9', label: 'Blind', hasStop: true, hasLevel: false },
        { kind: 'dimmer', idx: '10', label: 'Dim' }, { kind: 'switch', idx: '11', label: 'Plug', switchcmd: 'Toggle' }, { kind: 'bogus', idx: '1' }, { kind: 'scene' }], {}),
       { actions: [
           { type: 'scene', idx: '5', label: 'Movie', icon: 'fa-solid fa-play' }, { type: 'group', idx: '6', label: 'All', icon: 'fa-solid fa-toggle-on' },
           { type: 'security', idx: '7', label: 'Alarm', icon: 'fa-solid fa-shield-halved' }, { type: 'selector', idx: '8', label: 'Mode' },
           { type: 'blind', idx: '9', label: 'Blind', hasStop: true, hasLevel: false },
           { type: 'dimmer', idx: '10', label: 'Dim', icon: 'fa-solid fa-power-off' },
           { type: 'switch', idx: '11', label: 'Plug', icon: 'fa-solid fa-power-off', switchcmd: 'Toggle' }], layout: true });
    eq(spec('quick-actions').build([{ kind: 'scene', idx: '1', label: 'A' }], {}), { actions: [{ type: 'scene', idx: '1', label: 'A', icon: 'fa-solid fa-play' }] });
    eq(spec('quick-actions').build([{ kind: 'scene', idx: '1', label: 'A' }], { layout: true }).layout, true);
    eq(spec('quick-stat').build([{ idx: 4 }, '5'], {}), { devices: [{ idx: '4', label: '', icon: '' }, { idx: '5', label: '', icon: '' }] });
    eq(spec('quick-stat').build(new Array(20).fill(0).map(function (_, i) { return String(i + 1); }), {}).devices.length, 16, 'capped at 16');
    ['water-summary', 'dial', 'thermostat6', 'setpoint'].forEach(function (t) { eq(spec(t).build([{ idx: 9 }], {}), { deviceIdx: '9' }, t); });
    ['google-calendar', 'rss-feed', 'image-widget', 'iframe-embed'].forEach(function (t) { eq(spec(t).build([], {}), {}, t + ' with no url is empty'); });
    eq(spec('dz-scene').build([], {}), {}); eq(spec('combo-thermostat').build(['1'], {}), {});

    /* DD pickers */
    ok(P.DD_FILTER.setpoint({ SubType: 'SetPoint' }) && P.DD_FILTER.setpoint({ SubType: 'Set point' }) && !P.DD_FILTER.setpoint({ SubType: 'Temp' }));
    ok(P.DD_FILTER.thermostat6({ Type: 'Thermostat 6' }) && !P.DD_FILTER.thermostat6({ Type: 'Thermostat' }));
    ok(P.DD_FILTER['switch']({ SwitchType: 'On/Off' }) && !P.DD_FILTER['switch']({ SwitchType: '' }) && !P.DD_FILTER['switch']({ Type: 'Temp' }));
    eq(P.classify(dev(7, 'Heat', 'Thermostat 6', 'Thermostat 6')).role, 'thermostat6');

    /* every generated widget type has a spec, in every template */
    var known = {}; SPECS.forEach(function (s) { known[s.type] = 1; });
    var hf = houseFixture(), hin = { plans: hf.plans, devices: hf.devices, scenes: hf.scenes, registry: REG };
    ['overview', 'lights', 'energy', 'temperature', 'insights'].forEach(function (tpl) {
        [{}, { density: 'comfortable' }, { summaryLists: false }].forEach(function (o) {
            P.generate(hin, Object.assign({ template: tpl }, o)).layout.widgets.forEach(function (w) { ok(known[w.type], tpl + ' emits a known type: ' + w.type); });
        });
    });
    P.generate({ plans: PLANS, devices: ownerDevices(), scenes: [], registry: REG }, { template: 'energy' }).layout.widgets.forEach(function (w) { ok(known[w.type], 'energy: ' + w.type); });

    /* the preview keys are the real DD ids */
    eq([P.TYPE_LABEL['dz-favorites'], P.TYPE_LABEL['weather-forecast']].every(Boolean), true);

    /* Overview: summary lists */
    function rowsOf(r) { return r.layout.widgets.reduce(function (a, w) { return Math.max(a, w.y + w.h); }, 0); }
    function sigOf(r) { return P.fnv1a(JSON.stringify(r.layout.widgets.map(function (w) { return [w.type, w.x, w.y, w.w, w.h]; })) + JSON.stringify(r.labels)); }
    var on = P.generate(hin, { roomPanel: 'off' }), off = P.generate(hin, { summaryLists: false, roomPanel: 'off' });
    var stat = on.layout.widgets.filter(function (w) { return w.type === 'quick-stat'; }), acts = on.layout.widgets.filter(function (w) { return w.type === 'quick-actions'; });
    eq([stat.length, acts.length], [1, 1], 'At a glance and the scenes block');
    ok(stat[0].config.devices.length >= 3 && stat[0].config.devices.length <= 16, 'stat list size');
    eq(acts[0].config.actions.map(function (a) { return a.type; }), ['scene', 'scene']);
    var heroUp = on.layout.widgets.some(function (w) { return w.type === 'clock' && w.y === 0; });
    ok(Object.keys(on.labels).some(function (k) { return on.labels[k] === 'At a glance'; }) === !heroUp, 'header (design cycle 2: the list follows the hero row without one)');
    ok(rowsOf(on) <= 24 && rowsOf(on) < rowsOf(off), 'summary lowers the rows: ' + rowsOf(on) + ' vs ' + rowsOf(off));
    eq(rowsOf(off), 26);
    /* a sensor listed in the summary is no longer a tile */
    var inStat = {}; stat[0].config.devices.forEach(function (d) { inStat[d.idx] = 1; });
    ok(on.layout.widgets.every(function (w) { return w.type === 'quick-stat' || !(w.config && inStat[w.config.deviceIdx]); }), 'no sensor twice');
    ['dense', 'comfortable'].forEach(function (d) {
        var r = P.generate(hin, { density: d }), ws = r.layout.widgets;
        ws.forEach(function (w, i) {
            var L = P.limitsFor(w.type, !!(w.config && w.config.compact), REG);
            ok(w.w >= L.minW && w.w <= L.maxW && w.h >= L.minH && w.h <= L.maxH, d + ' ' + w.type + ' within limits');
            ok(w.x >= 0 && w.x + w.w <= 24, d + ' inside the grid');
            ws.slice(i + 1).forEach(function (v) { ok(w.x + w.w <= v.x || v.x + v.w <= w.x || w.y + w.h <= v.y || v.y + v.h <= w.y, d + ' no overlap ' + w.type + '/' + v.type); });
        });
    });
    /* option off equals the layout from before the option existed (hash of the pre-change generator's output) */
    eq(sigOf(P.generate(hin, { summaryLists: false, roomPanel: 'off' })), 2440891681, 'dense output unchanged with the option off');
    eq(sigOf(P.generate(hin, { summaryLists: false, density: 'comfortable', roomPanel: 'off' })), 1109226132, 'comfortable output unchanged with the option off');
    /* a registry without the two widgets gives the same result as the option off */
    var bare = { plans: hf.plans, devices: hf.devices, scenes: hf.scenes, registry: registryOf({}, ['quick-stat', 'quick-actions']) };
    eq(sigOf(P.generate(bare, { roomPanel: 'off' })), 2440891681, 'no quick-stat / quick-actions in the registry: today\'s layout');
    /* too few sensors: nothing is added */
    var few = P.generate({ plans: PLANS, devices: small().devices, scenes: [], registry: REG }, {});
    ok(!few.layout.widgets.some(function (w) { return w.type === 'quick-stat'; }), 'no stat list under 3 sensors');
    /* the actions block: 6 columns at most, in the stat list's row or at the end of the first row after it; never a row of its own.
       Its height holds a line per action (actionsRows), so a host row that is too short is not used. */
    (function () {
        function sc(n) { var l = []; for (var i = 0; i < n; i++) l.push({ idx: String(100 + i), Name: 'Scene ' + i, Type: i % 3 === 2 ? 'Group' : 'Scene' }); return l; }
        eq([2, 3, 5, 6, 7, 12, 16].map(P.actionsRows), [2, 3, 3, 4, 4, 6, 8], 'rows an actions block needs');
        eq([3, 4, 6, 8].map(P.actionsFit), [5, 7, 12, 16], 'actions a block of that height holds');
        for (var an = 3; an <= 16; an++) ok(P.actionsFit(P.actionsRows(an)) >= an, an + ' actions fit their rows');
        var many = hf.devices.slice(); for (var mi = 0; mi < 16; mi++) many.push(dev(900 + mi, 'Extra temp ' + mi, 'Temp', 'LaCrosse', null, [2 + (mi % 4)], { Temp: 15 + mi }));
        var sources = [['house', hin], ['sensors', { plans: hf.plans, devices: many, registry: REG }],
            ['bare', { plans: hf.plans, devices: hf.devices.filter(function (x) { return !/Temp|Wind|Rain/.test(x.Type + x.Name); }), registry: REG }]];
        [2, 3, 7, 12, 16].forEach(function (n) {
            ['dense', 'comfortable'].forEach(function (d) {
                ['off', 'auto', 'all'].forEach(function (rp) {
                    sources.forEach(function (src) {
                        var label = n + ' actions ' + d + ' roomPanel ' + rp + ' ' + src[0];
                        var r = P.generate(Object.assign({}, src[1], { scenes: sc(n) }), { density: d, roomPanel: rp }), ws = r.layout.widgets;
                        var q = ws.filter(function (w) { return w.type === 'quick-actions'; });
                        if (!q.length) { ok(!r.skipped.some(function (x) { return /Scene/.test(x.name) && /block/.test(x.reason || ''); }), label + ' no scene lost to a missing block'); return; }
                        eq(q.length, 1, label + ' one block');
                        var row = ws.filter(function (w) { return w.y === q[0].y && w.x < q[0].x + q[0].w && q[0].x < w.x + w.w || w.y === q[0].y; });
                        ok(q[0].w <= 6 && q[0].w >= 4, label + ' width ' + q[0].w);
                        ok(row.length > 1, label + ' shares its row');
                        var inBlock = q[0].config.actions.length;
                        eq(!!q[0].config.layout, inBlock >= 3, label + ' list layout from three actions');
                        ok(q[0].h >= P.actionsRows(inBlock), label + ' height ' + q[0].h + ' holds ' + inBlock + ' lines (needs ' + P.actionsRows(inBlock) + ')');
                        /* a block that is split holds what a row of 3 or 4 holds; the other scenes are tiles */
                        ok(inBlock === n || inBlock === P.actionsFit(3) || inBlock === P.actionsFit(4), label + ' the block holds every action or a row-sized part (' + inBlock + ')');
                        eq(r.skipped.filter(function (x) { return /Scene/.test(x.name); }), [], label + ' every scene is shown inside it');
                    });
                });
            });
        });
        [2, 3, 7, 12, 16].forEach(function (n) {
            ['dense', 'comfortable'].forEach(function (d) {
                var r = P.generate({ plans: hf.plans, devices: many, scenes: sc(n), registry: REG }, { density: d, roomPanel: 'off' });
                var nq = r.layout.widgets.filter(function (w) { return w.type === 'quick-actions'; }).length;
                /* the sensor house has a row beside which the block fits at every count: exactly one block, no scene lost (recorded, per n and density) */
                eq([nq, r.skipped.length], [1, 0], n + ' actions ' + d + ': one block, nothing lost');
            });
        });
        /* nothing to join (only rooms follow): the actions stay in the rooms instead of a lone block with 18 empty columns */
        var only = P.generate({ plans: PLANS, devices: [], scenes: sc(3), registry: REG }, { roomPanel: 'off' });
        ok(!only.layout.widgets.some(function (w) { return w.type === 'quick-actions'; }), 'no lone actions block');
        /* a pending side item skips room-only sections: the block lands in the first section after the rooms with a row to take it */
        var bigRoom = [], ri;
        for (ri = 0; ri < 30; ri++) bigRoom.push(dev(300 + ri, 'Big ' + ri, 'Light/Switch', 'Switch', 'Dimmer', [2]));
        for (ri = 0; ri < 4; ri++) bigRoom.push(dev(400 + ri, 'Small ' + ri, 'Light/Switch', 'Switch', 'Dimmer', [3]));
        ['dense', 'comfortable'].forEach(function (d) {
            var rr = P.generate({ plans: [{ idx: '2', Name: 'Big', Order: '1' }, { idx: '3', Name: 'Small', Order: '2' }], devices: bigRoom, scenes: sc(3), registry: REG }, { density: d, roomPanel: 'off' });
            var room = rr.layout.widgets.filter(function (w) { return w.type === 'dz-room'; })[0], qa = rr.layout.widgets.filter(function (w) { return w.type === 'quick-actions'; })[0];
            ok(room && qa, d + ' room widget and block');
            if (room && qa) ok(qa.y >= room.y + room.h, d + ' the block is below the room-only section');
        });
    })();
    ok(P.summaryOptionApplies('overview') && P.summaryOptionApplies('temperature') && !P.summaryOptionApplies('lights'));
    /* lights template ignores the option */
    eq(sigOf(P.generate(hin, { template: 'lights' })), sigOf(P.generate(hin, { template: 'lights', summaryLists: false })));

    /* Energy: top consumers need two qualifying kWh meters */
    function plug(i, today, extra) { return dev(i, 'Plug ' + i, 'General', 'kWh', 'Energy', [0], Object.assign({ SwitchTypeVal: 0, CounterToday: today }, extra || {})); }
    function en(extra) { return P.generate({ plans: PLANS, devices: ownerDevices().concat(extra), scenes: [], registry: REG }, { template: 'energy' }); }
    function tops(r) { return r.layout.widgets.filter(function (w) { return w.type === 'kwh-top-consumers'; }); }
    eq(tops(en([])).length, 0, 'none without plugs');
    eq(tops(en([plug(901, '1.2 kWh')])).length, 0, 'one plug is not enough');
    eq(tops(en([plug(901, '1.2 kWh'), plug(902, '0.4 kWh')])).length, 1, 'two plugs');
    eq(tops(en([plug(901, '1.2 kWh'), plug(902, '0 kWh')])).length, 0, 'a plug with nothing counted today does not qualify');
    eq(tops(en([plug(901, '1.2 kWh'), plug(902, '1 kWh', { HaveTimeout: true })])).length, 0, 'timed out');
    eq(tops(en([plug(901, '1.2 kWh'), plug(902, '1 kWh', { SwitchTypeVal: 4 })])).length, 0, 'a return meter');
    eq(tops(en([plug(901, '1.2 kWh'), plug(902, '1 kWh', { HardwareTypeVal: 4 })])).length, 0, 'P1 hardware');
    var t2 = tops(en([plug(901, '1.2 kWh'), plug(902, '0.4 kWh')]))[0];
    eq(t2.config, {}); ok(t2.h >= 3 && t2.h <= 5, 'list band height: ' + t2.h);
    eq(tops(P.generate({ plans: PLANS, devices: ownerDevices().concat([plug(901, '1 kWh'), plug(902, '1 kWh')]), scenes: [], registry: registryOf({}, ['kwh-top-consumers']) }, { template: 'energy' })).length, 0, 'registry without it');

    /* Climate: from three temperature sensors they become one Temperatures strip of stat-counters with a trend graph (design cycle 2) */
    var PLANS4 = [2, 3, 4, 5].map(function (i) { return { idx: String(i), Name: 'R' + i, Order: String(i) }; });
    function cl(devs, o) { return P.generate({ plans: (o && o.p4) || PLANS, devices: devs, scenes: [], registry: REG }, Object.assign({ template: 'temperature' }, o || {})); }
    var temps = [1, 2, 3, 4].map(function (i) { return dev(i, 'T' + i, 'Temp', 'x', null, [1 + i]); });   /* spread over rooms: the list is shorter */
    var cw = cl(temps, { p4: PLANS4 }), cs = cw.layout.widgets.filter(function (w) { return w.type === 'stat-counter'; });
    eq(cs.length, 4); eq(cs.map(function (w) { return w.config.deviceIdx; }).sort(), ['1', '2', '3', '4']);
    ok(cs.every(function (w) { return w.config.showGraph === true && w.y === cs[0].y && w.w >= 4 && w.w <= 8; }), 'one row of stat-counters with a graph');
    ok(!cw.layout.widgets.some(function (w) { return w.type === 'quick-stat'; }), 'the strip replaces the quick-stat list');
    ok(Object.keys(cw.labels).some(function (k) { return cw.labels[k] === 'Temperatures'; }), 'titled Temperatures');
    ok(!cw.layout.widgets.some(function (w) { return w.type === 'dz-device'; }), 'it replaces the compact tiles');
    ok(!cl(temps, { summaryLists: false }).layout.widgets.some(function (w) { return w.type === 'stat-counter'; }), 'option off');
    ok(cl(temps.slice(0, 2), { p4: PLANS4 }).layout.widgets.every(function (w) { return w.type !== 'stat-counter'; }), 'two sensors stay tiles (a row of two stat-counters would leave a wide gap)');
    var oneRoom = [1, 2, 3, 4].map(function (i) { return dev(i, 'T' + i, 'Temp', 'x', null, [2]); }), c1 = cl(oneRoom), c0 = cl(oneRoom, { summaryLists: false });
    eq(totalRows(c1), totalRows(c0), 'four sensors in one room: both layouts are equally long');
    ok(!c1.layout.widgets.some(function (w) { return w.type === 'quick-stat'; }), 'equal length keeps the plain layout');
    eq(c1, c0, 'and it is the plain layout, key for key');

    /* Option off: a snapshot of the CURRENT output with summaryLists off (a hash of the whole result: layout, ids, placed, skipped,
       labels) per template / fixture / density / hero. It was recorded from the generator before the summary lists (3a499ba^) and has
       been re-recorded whenever the layout rules changed on purpose (design cycles 1 and 1b), so it pins the option-off path against
       drifting; it no longer proves equality with that old generator. Energy for ownerish is left out:
       its water widget changed type on purpose (golden above). dial / thermostat6 apply with or without summaryLists and no
       fixture has a lone setpoint or a Thermostat 6, so they are not part of this comparison. */
    var OFF_ES = { idP1: 1417, idSolar: '1661', idGas: 1434, idWater: 1536, idOutsideTempSensor: 1452, idBatterySoc: 2170, idBatteryWatt: 2169, idBatteryEnergyIn: -1, idBatteryEnergyOut: 0, idBatteryVolt: '' };
    var OFF_GOLD = {
        'temperature/house/comfortable/hero': 3771156488,
        'temperature/house/comfortable/nohero': 3341323613,
        'temperature/house/dense/hero': 2999916997,
        'temperature/house/dense/nohero': 3161696075,
        'temperature/mixed/comfortable/hero': 4040103572,
        'temperature/mixed/comfortable/nohero': 4040103572,
        'temperature/mixed/dense/hero': 1049041664,
        'temperature/mixed/dense/nohero': 1049041664,
        'temperature/ownerish/comfortable/hero': 940309088,
        'temperature/ownerish/comfortable/nohero': 940309088,
        'temperature/ownerish/dense/hero': 940309088,
        'temperature/ownerish/dense/nohero': 940309088,
        'energy/house/comfortable/hero': 2926074975,
        'energy/house/comfortable/nohero': 2926074975,
        'energy/house/dense/hero': 2715555905,
        'energy/house/dense/nohero': 2715555905,
        'energy/mixed/comfortable/hero': 2756446523,
        'energy/mixed/comfortable/nohero': 2756446523,
        'energy/mixed/dense/hero': 3797992713,
        'energy/mixed/dense/nohero': 3797992713,
        'insights/house/comfortable/hero': 2140799129,
        'insights/house/comfortable/nohero': 2140799129,
        'insights/house/dense/hero': 423810151,
        'insights/house/dense/nohero': 423810151,
        'insights/mixed/comfortable/hero': 3459363771,
        'insights/mixed/comfortable/nohero': 3459363771,
        'insights/mixed/dense/hero': 3646561566,
        'insights/mixed/dense/nohero': 3646561566,
        'insights/ownerish/comfortable/hero': 3598435640,
        'insights/ownerish/comfortable/nohero': 3598435640,
        'insights/ownerish/dense/hero': 3978252042,
        'insights/ownerish/dense/nohero': 3978252042,
        'lights/house/comfortable/hero': 1881516155,
        'lights/house/comfortable/nohero': 1881516155,
        'lights/house/dense/hero': 2931963127,
        'lights/house/dense/nohero': 2931963127,
        'lights/mixed/comfortable/hero': 3871340996,
        'lights/mixed/comfortable/nohero': 3871340996,
        'lights/mixed/dense/hero': 3871340996,
        'lights/mixed/dense/nohero': 3871340996,
        'lights/ownerish/comfortable/hero': 106843194,
        'lights/ownerish/comfortable/nohero': 106843194,
        'lights/ownerish/dense/hero': 106843194,
        'lights/ownerish/dense/nohero': 106843194,
        'overview/house/comfortable/hero': 2682496189,
        'overview/house/comfortable/nohero': 2626450251,
        'overview/house/dense/hero': 3609064002,
        'overview/house/dense/nohero': 2031016697,
        'overview/mixed/comfortable/hero': 2762200849,
        'overview/mixed/comfortable/nohero': 2913101882,
        'overview/mixed/dense/hero': 2762200849,
        'overview/mixed/dense/nohero': 2219746363,
        'overview/ownerish/comfortable/hero': 1067780279,
        'overview/ownerish/comfortable/nohero': 1927714375,
        'overview/ownerish/dense/hero': 1067780279,
        'overview/ownerish/dense/nohero': 1927714375
    };
    Object.keys(OFF_GOLD).forEach(function (key) {
        var k = key.split('/'), fx = FIXTURES[k[1]];
        var r = P.generate({ plans: fx.plans, devices: JSON.parse(JSON.stringify(fx.devices)), scenes: fx.scenes, registry: REG, energySettings: k[1] === 'ownerish' ? OFF_ES : undefined },
                           { template: k[0], density: k[2], hero: k[3] === 'hero', summaryLists: false, roomPanel: 'off' });
        ok(r.panel === null, 'no panel with the option off'); delete r.panel;   /* the hashes are from before the panel key existed */
        eq(P.fnv1a(JSON.stringify(r)), OFF_GOLD[key], 'summaryLists off equals the old generator: ' + key);
    });

    /* Climate: the Temperatures list only wins when strictly shorter (the big fixture collapses rooms; the list would not) */
    function rowsMax(r) { return r.layout.widgets.reduce(function (a, w) { return Math.max(a, w.y + w.h); }, 0); }
    var bigIn = { plans: FIXTURES.big.plans, devices: FIXTURES.big.devices, scenes: FIXTURES.big.scenes, registry: REG };
    var bigOn = P.generate(bigIn, { template: 'temperature', density: 'dense' }), bigOff = P.generate(bigIn, { template: 'temperature', density: 'dense', summaryLists: false });
    ok(rowsMax(bigOn) <= rowsMax(bigOff), 'temperature big: ' + rowsMax(bigOn) + ' vs ' + rowsMax(bigOff));
    eq([rowsMax(bigOn), rowsMax(bigOff)], [13, 18], 'temperature big: the strip is shorter (it holds up to 16 sensors), so it wins (the graphs add the same rows to both)');
    ok(bigOn.layout.widgets.some(function (w) { return w.type === 'stat-counter'; }), 'the stat-counter strip is taken when strictly shorter');

    /* sensors and scenes folded into a list are reported, with the list named; the invariant holds */
    var fh = FIXTURES.house, fin = { plans: fh.plans, devices: fh.devices, scenes: fh.scenes, registry: REG };
    var fr = P.generate(fin, {}), fst = fr.layout.widgets.filter(function (w) { return w.type === 'quick-stat'; })[0];
    ok(fst, 'house overview has the At a glance list');
    var foldedIn = fr.inRoomWidget.filter(function (e) { return e.room === 'in At a glance'; });
    eq(foldedIn.map(function (e) { return e.idx; }).sort(), fst.config.devices.map(function (d) { return d.idx; }).sort(), 'every listed sensor is reported');
    ok(foldedIn.every(function (e) { return e.room === 'in At a glance' && e.name; }), 'note names the list');
    ok(fr.inRoomWidget.some(function (e) { return e.room === 'in Scenes'; }), 'scenes reported');
    var seenIdx = {};
    function kk(e) { return (e.kind === 'scene' ? 's' : 'd') + e.idx; }
    fr.placed.forEach(function (p) { if (p.idx && p.kind !== 'synthetic') seenIdx[kk(p)] = (seenIdx[kk(p)] || 0) + 1; });
    fr.inRoomWidget.concat(fr.skipped).forEach(function (e) { if (e.idx) seenIdx[kk(e)] = (seenIdx[kk(e)] || 0) + 1; });
    ok(Object.keys(seenIdx).every(function (i) { return seenIdx[i] === 1; }), 'each device appears once across placed, in-list and skipped');
    eq(P.generate(fin, { summaryLists: false }).inRoomWidget.filter(function (e) { return /^in /.test(e.room); }), [], 'nothing folded with the option off');
    var cwF = P.generate({ plans: PLANS4, devices: temps, scenes: [], registry: REG }, { template: 'temperature' });
    ok(cwF.inRoomWidget.length === 0 && cwF.placed.filter(function (p) { return p.type === 'stat-counter'; }).length === 4, 'the strip stat-counters are placed widgets of their own, nothing is folded');

    /* getcameras: sorted by Name client-side, a bad reply is no cameras */
    eq(P.camerasFrom([{ Name: 'b', idx: '2' }, { Name: 'A', idx: '1' }, null, 5]).map(function (c) { return c.idx; }), ['1', '2']);
    eq(P.camerasFrom(undefined), []); eq(P.camerasFrom({ status: 'ERR' }), []); eq(P.camerasFrom(null), []);
    /* html-widget never carries raw HTML from the wizard */
    eq(P.WIDGET_SPECS.filter(function (x) { return x.type === 'html-widget'; })[0].build(['<script>alert(1)</script>']), {});

    /* preview cards of the new families render and escape */
    ['quick-stat', 'quick-actions', 'dial', 'thermostat6', 'setpoint', 'water-summary', 'kwh-top-consumers', 'camera-feed', 'system-status',
     'battery-monitor', 'timeout-monitor', 'activity-log', 'domoticz-log', 'rss-feed', 'google-calendar', 'image-widget', 'iframe-embed', 'html-widget'].forEach(function (t) {
        var html = P.previewCardHtml({ id: 'w', type: t, x: 0, y: 0, w: 8, h: 4, config: { devices: [{ idx: '1' }], actions: [{ type: 'scene', label: '<img src=x>' }] } }, {}, { esc: win.ngEsc });
        ok(html.indexOf('dzw-pv') >= 0 && html.indexOf('<img') < 0, t + ' card renders without raw markup');
    });
})();

/* ── room side panel ── */
(function () {
    function gen(fx, o, reg) { return P.generate({ plans: fx.plans, devices: JSON.parse(JSON.stringify(fx.devices)), scenes: fx.scenes || [], registry: reg === undefined ? REG : reg }, o); }
    var hf = houseFixture();

    /* panelHeights: stretches to the main area, shrinks towards minH when taller, reports overflow only after that, deterministic */
    [[[8, 4, 6], 30], [[4], 20], [[4, 4], 12], [[10, 12, 6], 40], [[5, 7], 9], [[4, 4, 4, 4], 15], [[10, 12, 6], 20], [[9, 9, 9], 14], [[20, 20], 10]].forEach(function (c) {
        var r = P.panelHeights(c[0], c[1], 4, 20), sum = r.heights.reduce(function (a, b) { return a + b; }, 0), nat = c[0].reduce(function (a, b) { return a + b; }, 0);
        eq(P.panelHeights(c[0], c[1], 4, 20), r, 'panelHeights is deterministic');
        r.heights.forEach(function (h) { ok(h >= 4 && h <= 20, 'between minH and maxH: ' + h); });
        if (nat <= c[1]) r.heights.forEach(function (h, i) { ok(h >= c[0][i], 'never below natural when it fits: ' + h); });
        if (nat < c[1] && c[0].length * 20 >= c[1]) { eq(sum, c[1], 'stretches to the main height ' + c[1]); eq(r.overflow, 0); }
        if (nat > c[1]) {
            r.heights.forEach(function (h, i) { ok(h <= c[0][i], 'shrinking never grows a room'); });
            if (c[0].length * 4 <= c[1]) { eq(sum, c[1], 'shrinks to the main height'); eq(r.overflow, 0); }
            else { eq(r.heights, c[0].map(function () { return 4; }), 'all at minH'); eq(r.overflow, c[0].length * 4 - c[1]); }
        }
    });
    eq(P.panelHeights([10, 12, 6], 20, 4, 20), { heights: [7, 8, 5], overflow: 0 }, 'shrunk in proportion to the rows each room can give');
    eq(P.panelHeights([9, 9, 9], 14, 4, 20), { heights: [4, 5, 5], overflow: 0 }, 'on a tie the earlier room gives the spare row');
    eq(P.panelHeights([8, 8, 8], 12, 4, 20), { heights: [4, 4, 4], overflow: 0 }, 'exactly minH each');
    eq(P.panelHeights([8, 8, 8], 8, 4, 20), { heights: [4, 4, 4], overflow: 4 }, 'overflow after shrinking to minH');
    eq(P.panelHeights([6, 6], 12, 4, 20), { heights: [6, 6], overflow: 0 }, 'equal: unchanged');
    eq(P.panelHeights([4], 30, 4, 20), { heights: [20], overflow: 0 }, 'capped at maxH (the panel then ends above the main area)');
    eq(P.panelHeights([4, 8], 24, 4, 20).heights, [8, 16], 'in proportion to the naturals');
    eq(P.panelHeights([], 10, 4, 20), { heights: [], overflow: 0 });
    eq([P.roomNaturalH(0), P.roomNaturalH(13), P.roomNaturalH(100)], [4, 8, 20]);

    /* scaleSplit / fitRow on a narrower area */
    eq(P.scaleSplit([5, 5, 5, 5, 4], 24), [5, 5, 5, 5, 4], 'at 24 the split is unchanged');
    [18, 16].forEach(function (cols) {
        Object.keys(P.SPLITS).forEach(function (n) {
            P.SPLITS[n].forEach(function (sp) {
                var sc = P.scaleSplit(sp, cols);
                eq(sc.length, sp.length); eq(sc.reduce(function (a, b) { return a + b; }, 0), cols, 'split ' + sp + ' at ' + cols);
                ok(sc.every(function (w) { return w >= 1; }));
            });
        });
        var tl = { limits: P.limitsFor('dz-device', false, null) }, row = P.fitRow([tl, tl, tl], 3, null, cols);
        eq(row.widths.reduce(function (a, b) { return a + b; }, 0) + row.gap, cols, 'fitRow fills ' + cols);
        eq(row.gap, 0);
    });
    eq(P.splitsFor(P.SPLITS, 24), P.SPLITS); eq(P.splitsFor([[12, 12]], 18), [[9, 9]]);
    var tl3 = { limits: P.limitsFor('dz-device', false, null) };
    eq(P.fitRow([tl3, tl3, tl3], 3), P.fitRow([tl3, tl3, tl3], 3, null, 24), 'cols defaults to 24');

    /* off, or auto with nothing collapsed: today's output, key for key (the golden hashes cover the rest) */
    Object.keys(FIXTURES).forEach(function (fx) {
        ALL.forEach(function (tpl) {
            ['dense', 'comfortable'].forEach(function (d) {
                var off = gen(FIXTURES[fx], { template: tpl, density: d, roomPanel: 'off' }), auto = gen(FIXTURES[fx], { template: tpl, density: d });
                eq(off.panel, null);
                if (!auto.panel) eq(auto, off, fx + '/' + tpl + '/' + d + ': auto without a panel equals off');
            });
        });
    });
    var small1 = gen({ plans: PLANS, devices: small().devices }, {}), small0 = gen({ plans: PLANS, devices: small().devices }, { roomPanel: 'off' });
    eq(small1, small0, 'no room collapses: auto is off'); eq(small1.panel, null);

    /* house overview, auto: one room, x18 w6, h from panelHeights, the main area is 18 wide */
    ['dense', 'comfortable'].forEach(function (d) {
        var a = gen(hf, { density: d, summaryLists: false }), R = regionsOf(a), room = R.side[0];
        eq(a.panel.ids, [room.id]); eq([a.panel.side, a.panel.x, a.panel.w], ['right', 18, 6]);
        eq([room.x, room.y, room.w], [18, 0, 6]);
        var mainH = R.main.reduce(function (m, w) { return Math.max(m, w.y + w.h); }, 0);
        /* the panel ends where the main area's rows allow (a row boundary), or at the main area's end; panelHeights sizes it for that end */
        eq(room.h, P.panelHeights([P.roomNaturalH(13)], R.pend, 4, 20).heights[0], 'room h from panelHeights');
        eq(room.config, { planIdx: '6', layout: true, showTabs: false }, d + ' panel room config');
        ok(totalRows(a) <= 30, 'house with a panel stays compact: ' + totalRows(a));
        ok(!a.layout.widgets.some(function (w) { return w.type === 'text-note' && a.labels[w.id] === 'Office'; }));
        invariants(a, REG, { cap: 48 }, 'house panel ' + d);
        eq(a.inRoomWidget.filter(function (e) { return e.section === '6'; }).length, 13);
        var pv = P.previewHtml(a, { esc: win.ngEsc });
        ok(pv.indexOf('grid-column:19 / span 6') >= 0, 'preview places the panel at column 19');
    });
    var left = gen(hf, { roomPanel: 'auto', panelSide: 'left', panelW: 8, summaryLists: false });
    eq([left.panel.side, left.panel.x, left.panel.w], ['left', 0, 8]);
    ok(left.layout.widgets.filter(function (w) { return w.type !== 'dz-room' && w.y < regionsOf(left).pend; }).every(function (w) { return w.x >= 8 && w.x + w.w <= 24; }), 'main starts after a left panel');
    eq(left.layout.widgets[0].type, 'dz-room', 'left panel first in the list');
    ok(P.previewHtml(left, { esc: win.ngEsc }).indexOf('grid-column:1 / span 8') >= 0);
    eq(gen(hf, { panelW: 7 }).panel.w, 6, 'panelW is 6 or 8'); eq(gen(hf, { panelSide: 'up' }).panel.side, 'right');
    ['energy', 'insights', 'temperature'].forEach(function (t) { eq(gen(hf, { template: t, roomPanel: 'all' }).panel, null, t + ' never gets a panel'); });

    /* a registry without dz-room, or the main area empty (one big room): no panel */
    eq(gen(hf, {}, registryOf({}, ['dz-room'])).panel, null);
    var l40 = P.generate({ plans: PLANS, devices: lights40(), scenes: [], registry: REG }, { template: 'lights' });
    eq(l40.panel, null); eq([l40.layout.widgets.length, l40.layout.widgets[0].w, l40.layout.widgets[0].config], [1, 24, { planIdx: '2', layout: true }], 'main area empty: full-width room as before');
    eq(P.generate({ plans: PLANS, devices: lights40(), scenes: [], registry: REG }, { template: 'lights', roomPanel: 'all', panelSide: 'left' }).panel, null);

    /* all: every room, also one whose items moved to the hero row; devices of a room go to the room */
    var noWR = JSON.parse(JSON.stringify(hf)); noWR.devices = noWR.devices.filter(function (d) { return d.Name !== 'Wind' && d.Name !== 'Rain'; });
    var all = gen(noWR, { roomPanel: 'all', panelSide: 'left' });
    var rooms = all.layout.widgets.filter(function (w) { return w.type === 'dz-room'; });
    eq(rooms.map(function (w) { return w.config.planIdx; }), ['2', '3', '4', '5', '6'], 'every room, Buiten included (its only device is in the hero row)');
    eq(all.panel.ids.length, 5); invariants(all, REG, { cap: 48 }, 'all/left');
    eq(all.warnings.filter(function (w) { return w.panel; }), [{ panel: true, overflow: 14 }], 'a panel taller than the main area, after shrinking, is a warning');
    eq(all.skipped, []);
    var offAll = gen(noWR, { roomPanel: 'off' });
    ok(offAll.layout.widgets.filter(function (w) { return w.type === 'dz-room'; }).length === 1, 'off keeps only the big room');

    /* auto keeps the page short: the big fixture, overview and lights, at most 2 rows over the panel-off page */
    var bigRows = {};
    ['overview', 'lights'].forEach(function (t) {
        var o = gen(FIXTURES.big, { template: t, roomPanel: 'off' }), a = gen(FIXTURES.big, { template: t }), al = gen(FIXTURES.big, { template: t, roomPanel: 'all' });
        bigRows[t] = [totalRows(o), totalRows(a), totalRows(al)];
        ok(totalRows(a) <= totalRows(o) + 2, 'big ' + t + ' auto ' + totalRows(a) + ' vs off ' + totalRows(o));
        invariants(a, REG, { cap: 48 }, 'big auto ' + t); invariants(al, REG, { cap: 48 }, 'big all ' + t);
        eq(a.skipped.length, o.skipped.length, 'auto drops nothing more than off');
    });
    /* auto with no room that fits: exactly off */
    (function () {
        /* one big room next to a short main area; a dz-room that cannot go below 10 rows does not fit beside 3 rows */
        var plans = [{ idx: '90', Name: 'Buiten', Order: '0' }, { idx: '1', Name: 'Big', Order: '1' }], devs = [dev(8000, 'Buiten temp', 'Temp', 'x', null, [90])];
        for (var k = 0; k < 13; k++) devs.push(dev(100 + k, 'A' + k, 'Light/Switch', 'Switch', 'On/Off', [1]));
        var tall = registryOf({ 'dz-room': { minW: 3, maxW: 12, minH: 10, maxH: 20 } });
        ['dense', 'comfortable'].forEach(function (d) {
            var inp = { plans: plans, devices: devs, scenes: [], registry: tall };
            var a = P.generate(inp, { template: 'lights', density: d }), off = P.generate(inp, { template: 'lights', density: d, roomPanel: 'off' });
            eq(a, off, 'no room fits beside the main area: auto is off, ' + d);
            eq(a.panel, null);
            ok(a.layout.widgets.some(function (w) { return w.type === 'dz-room' && w.w === 24; }), 'the room is full width');
        });
    })();
    var hfa = gen(hf, { summaryLists: false });
    ok(hfa.panel && hfa.layout.widgets.filter(function (w) { return w.type === 'dz-room' && w.config.planIdx === '6'; }).length === 1, 'house: the Office room is in the panel');

    /* a long main section beside a small panel: 30 unassigned devices (a section keeps 12, the rest is listed as skipped) and an Office that goes in the panel.
       The panel ends with the main area or the rest of the page goes the full width: no empty block under the panel */
    (function () {
        var devs = [];
        for (var i = 0; i < 30; i++) devs.push(dev(300 + i, 'Hall lamp ' + i, 'Light/Switch', 'Switch', 'On/Off', [0]));
        for (i = 0; i < 13; i++) devs.push(dev(400 + i, 'Office thing ' + i, 'Light/Switch', 'Switch', 'On/Off', [6]));
        var tall = { plans: [{ idx: '2', Name: 'Hall', Order: '1' }, { idx: '6', Name: 'Office', Order: '2' }], devices: devs, scenes: [] };
        ['dense', 'comfortable'].forEach(function (d) {
            var a = gen(tall, { template: 'lights', density: d, roomPanel: 'auto', cap: 60, summaryLists: false }), R = regionsOf(a);
            invariants(a, REG, { cap: 60 }, 'tall section ' + d);
            if (!a.panel) return;
            var mainEnd = R.main.reduce(function (m, w) { return Math.max(m, w.y + w.h); }, 0), under = R.main.filter(function (w) { return w.y >= R.pend; });
            ok(R.pend <= mainEnd, d + ': the panel does not end below the page');
            ok(under.every(function (w) { return w.x === 0 || w.x >= 0; }) && R.main.every(function (w) { return w.y < R.pend ? w.x + w.w <= 18 : true; }), d + ': narrow rows only beside the panel');
            /* nothing is left empty: every row below the panel's end is as wide as the page (a row of tiles may end short only by its gap) */
            ok(under.length === 0 || under.some(function (w) { return w.x + w.w > 18; }), d + ': the rest of the page uses the panel columns');
            ok(R.pend >= (R.side.length ? R.side[0].h : 0), d + ': panel height');
        });
    })();
    /* hints */
    var HR = function (w, extra) { return Object.assign({ warnings: w || [], panel: null, layout: { widgets: [] } }, extra || {}); };
    eq(P.panelHintText(HR([{ panel: true, overflow: 3 }], { panel: {} }), { roomPanel: 'auto' }), 'The room panel is 3 rows taller than the rest of the page. Try the \'Room panel\' option or fewer rooms.');
    eq(P.panelHintText(HR([{ panel: true, overflow: 2 }], { panel: {} }), { roomPanel: 'all' }), null, 'two rows over is fine');
    eq(P.panelHintText(HR(), { roomPanel: 'auto' }), 'No room needed the side panel.');
    eq(P.panelHintText(HR([], { layout: { widgets: [{ type: 'dz-room' }] } }), { roomPanel: 'auto' }), 'No room fitted the side panel without making the page taller.');
    eq(P.panelHintText(HR([{ panelNone: true, mode: 'all', reason: 'main' }]), { roomPanel: 'all' }), 'The side panel was left out: nothing else would be left on the page.');
    eq(P.panelHintText(HR([{ panelNone: true, mode: 'all', reason: 'norooms' }]), { roomPanel: 'all' }), 'There is no room to put in the side panel.');
    eq(P.panelHintText(HR([{ panelNone: true, mode: 'all', reason: 'cap' }]), { roomPanel: 'all' }), 'The side panel was left out: there is no room for it under the widget limit.');
    eq(P.panelHintText(HR(), { roomPanel: 'off' }), null); eq(P.panelHintText(HR(), { roomPanel: 'auto', goal: 'energy' }), null);
    eq(P.panelHintText(HR([{ panel: true, overflow: 9 }], { panel: {} }), { roomPanel: 'off' }), null, 'off: no hint');
    eq(P.panelHintText(null, { roomPanel: 'all' }), null);
    var lt = gen(hf, { roomPanel: 'all' }), ltAll = gen({ plans: PLANS, devices: lights40(), scenes: [] }, { template: 'lights', roomPanel: 'all' });
    ok(/rows taller/.test(P.panelHintText(lt, { roomPanel: 'all' }) || '') === lt.warnings.some(function (w) { return w.panel && w.overflow > 2; }));
    ok(/left out/.test(P.panelHintText(ltAll, { roomPanel: 'all' }) || ''), 'all with no usable panel says why');

    /* options markup */
    (function () {
        var st = { goal: 'overview', roomPanel: 'auto', panelSide: 'right', panelW: 6 }, h = P.panelOptionsHtml(st);
        eq((h.match(/role="group" aria-labelledby="dzw-(rpan|rside|rwid)"/g) || []).length, 3, 'three labelled groups');
        ['rpan', 'rside', 'rwid'].forEach(function (id) { ok(h.indexOf('id="dzw-' + id + '"') >= 0 && h.indexOf('aria-labelledby="dzw-' + id + '"') >= 0, id + ' label id'); });
        ok(h.indexOf('>Room panel<') >= 0 && h.indexOf('>Rooms<') < 0, 'group named Room panel');
        eq((h.match(/<button /g) || []).length, 7, 'seven chips');
        eq((h.match(/aria-pressed="true"/g) || []).length, 3, 'one pressed chip per group');
        ok(/aria-pressed="true"[^>]*data-k="rpan-auto"|data-k="rpan-auto"[^>]*/.test(h) && /class="dzw-chip dzw-chip--on" aria-pressed="true" data-act="rpanel" data-v="auto"/.test(h), 'auto pressed');
        ok(h.indexOf(' disabled') < 0, 'nothing disabled while on');
        var off = P.panelOptionsHtml({ goal: 'lights', roomPanel: 'off', panelSide: 'left', panelW: 8 });
        eq((off.match(/ disabled/g) || []).length, 4, 'side and width chips disabled when off');
        ok(/disabled data-act="pside"/.test(off) && /disabled data-act="pwidth"/.test(off) && !/disabled data-act="rpanel"/.test(off));
        ['energy', 'temperature', 'insights'].forEach(function (g) { eq(P.panelOptionsHtml({ goal: g, roomPanel: 'auto', panelSide: 'right', panelW: 6 }), '', g + ' has no panel options'); });
    })();

    /* scaleSplit / fitRow at 18 and 16 columns: sums, and every widget at least its minW */
    [18, 16].forEach(function (cols) {
        var dv = P.limitsFor('dz-device', false, REG), ldv = { limits: dv };
        [1, 2, 3, 4, 5, 6].forEach(function (n) {
            var items = []; for (var i = 0; i < n; i++) items.push(ldv);
            var row = P.fitRow(items, 3, null, cols);
            if (row) { eq(row.widths.length, n); row.widths.forEach(function (w) { ok(w >= dv.minW, n + ' tiles at ' + cols + ': ' + w + ' >= minW ' + dv.minW); }); eq(row.widths.reduce(function (a, b) { return a + b; }, 0) + row.gap, cols); }
        });
        /* five and six tiles: a row only when every tile gets its minW (the loop above), else no row and the packer splits the tiles over two rows */
        eq(P.fitRow([ldv, ldv, ldv, ldv, ldv, ldv], 3, null, cols) === null, 6 * dv.minW > cols, 'six tiles at ' + cols + ' columns');
        eq(P.fitRow([ldv, ldv, ldv, ldv, ldv], 3, null, cols) === null, 5 * dv.minW > cols, 'five tiles at ' + cols + ' columns');
        /* pairs and the feature row */
        var big = { limits: P.limitsFor('chart-line', false, REG) || dv }, small = ldv;
        var pair = P.fitRow([small, big], 3, P.splitsFor([[8, 16], [16, 8], [12, 12]], cols), cols);
        ok(pair && pair.widths.every(function (w, i) { return w >= [small, big][i].limits.minW; }), 'pair at ' + cols + ': ' + JSON.stringify(pair));
        var fe = { limits: P.limitsFor('energy-dashboard', false, REG) }, feat = P.fitRow([fe, small, small], 4, P.splitsFor([[12, 6, 6]], cols), cols);
        ok(feat && feat.widths.every(function (w, i) { return w >= [fe, small, small][i].limits.minW; }) && feat.widths.reduce(function (a, b) { return a + b; }, 0) === cols, 'feature row at ' + cols + ': ' + JSON.stringify(feat));
    });

    /* cap: the panel rooms are budgeted before the main sections; a room that does not fit leaves its devices in skipped */
    (function () {
        var plans = [{ idx: '90', Name: 'Buiten', Order: '0' }], devs = [dev(8000, 'Buiten temp', 'Temp', 'x', null, [90])];
        for (var p = 1; p <= 30; p++) {
            plans.push({ idx: String(p), Name: 'R' + p, Order: String(p) });
            for (var k = 0; k < 13; k++) devs.push(dev(p * 100 + k, 'D' + p + '_' + k, 'Light/Switch', 'Switch', 'Dimmer', [p]));
        }
        var r = P.generate({ plans: plans, devices: devs, scenes: [], registry: REG }, { cap: 24, summaryLists: false });
        ok(r.panel, 'hero keeps the main area alive'); invariants(r, REG, { cap: 24 }, 'cap 24 panel');
        var nRooms = r.layout.widgets.filter(function (w) { return w.type === 'dz-room'; }).length, nHero = r.layout.widgets.length - nRooms;
        eq(nRooms + nHero, 24); ok(nRooms > 0 && nRooms < 30, 'some rooms dropped: ' + nRooms);
        eq(r.skipped.length, (30 - nRooms) * 13, 'a dropped room puts its 13 devices into skipped');
        ok(r.skipped.every(function (e) { return /widget limit/.test(e.reason); }));
        ok(r.panel.ids.length < nRooms && !r.warnings.some(function (w) { return w.panel && w.overflow > 2; }), 'auto keeps only the rooms that fit; the others stay in the page');
        ok(P.generate({ plans: plans, devices: devs, scenes: [], registry: REG }, { cap: 24, summaryLists: false, roomPanel: 'all' }).warnings.some(function (w) { return w.panel && w.overflow > 0; }), 'all with many rooms: a very tall panel is a warning');
        /* rooms first: with room-only sections plus a plain one, the plain section is what loses its budget */
        var r2 = P.generate({ plans: plans.slice(0, 4).concat([{ idx: '77', Name: 'Small', Order: '9' }]), devices: devs.filter(function (d) { return d.Name === 'Buiten temp' || d.Name.indexOf('D1_') === 0 || d.Name.indexOf('D2_') === 0 || d.Name.indexOf('D3_') === 0; }).concat([dev(7700, 'Solo', 'Light/Switch', 'Switch', 'Dimmer', [77])]), scenes: [], registry: REG }, { cap: 24, summaryLists: false });
        eq(r2.layout.widgets.filter(function (w) { return w.type === 'dz-room'; }).length, 3);
        eq(r2.skipped, []);
    })();
})();

later('readLayout: the real Domoticz reply shape (result is an object, layout a string, isDefault a boolean)', function () {
    /* shape read from Cmd_GetDashboardLayout / GetDashboardLayout in domoticz main/: id, name, isDefault (bool), layout (string), updated (string) */
    var lay = JSON.stringify({ version: 1, widgets: [{ id: 'a' }, { id: 'b' }] }), seen = [];
    fetchImpl = function (u) { seen.push(u); return reply(200, { status: 'OK', title: 'GetDashboardLayout', result: { id: 'dash-1', name: 'Home', isDefault: false, layout: lay, updated: '2026-12-05 19:00:00' } }); };
    return P.io.makeEnv().readLayout('dash-1').then(function (b) {
        eq([b.id, b.name, b.isDefault, b.updated, b.layout], ['dash-1', 'Home', false, '2026-12-05 19:00:00', lay]);
        eq(seen.length, 1, 'no list round trip needed');
        eq(P.widgetCount(b.layout), 2);
        eq(P.replaceAvail({ target: { id: 'dash-1', name: 'Home' }, baseState: 'ready', baseline: b, editing: false, count: 5 }).ok, true);
        fetchImpl = function () { return reply(200, { status: 'OK', result: { id: 'dash-1', name: 'Home', isDefault: true, layout: { version: 1, widgets: [] }, updated: 'u' } }); };
        return P.io.makeEnv().readLayout('dash-1');
    }).then(function (b2) { eq([b2.isDefault, typeof b2.layout], [true, 'string']); });
});
(function () {
    var esc = win.ngEsc, base = { target: { id: 'd', name: 'N', isDefault: false }, saveMode: 'replace', baseState: 'loading', baseline: null, editing: false, count: 4, name: 'N' };
    var h = P.saveChoicesMarkup(base, esc);
    ok(/value="replace"[^>]* disabled data-off="1"/.test(h) && /Reading the current dashboard/.test(h)); eq(P.saveModeOf(base), 'new');
    ok(!/value="new"[^>]* data-off/.test(h) && !/value="download"[^>]* data-off/.test(h));
    ok(!/value="replace"[^>]* disabled/.test(P.saveChoicesMarkup(Object.assign({}, base, { baseState: 'ready', baseline: { layout: '{"widgets":[]}' } }), esc)));
    var src = fs.readFileSync(path.join(__dirname, '..', 'src', 'js', 'dashboard-wizard.js'), 'utf8');
    var nav = src.slice(src.indexOf('function applyNav()'), src.indexOf('function render()'));
    ok(/data-act="savemode"/.test(nav) && /getAttribute\('data-off'\)/.test(nav) && !/b\.disabled = busy; \}\);/.test(nav), 'applyNav keeps markup-disabled controls off');
    ok(/act === 'savemode'\) \{\s*if \(v === 'replace' && !P\.replaceAvail\(saveView\(\)\)\.ok\) return;/.test(src), 'an unavailable radio never sets the mode');
    ok(/sc\.editMode && sc\.isDirty/.test(src), 'edit mode alone does not block a replace');
    var le = src.slice(src.indexOf('function makeLeaveEdit('), src.indexOf('function rawString('));
    ok(/cancelEdit/.test(le) && !/saveCurrentLayout/.test(le) && /isDirty/.test(le) && !/setTimeout/.test(le), 'leaveEdit cancels, never saves');
    ok(/var leaveEdit = makeLeaveEdit\(ddScope,/.test(src), 'browser leaveEdit built from the factory');
    /* a showLayout failure after a write tells the user to reload, in replace and in undo */
    var RELOAD_TEXT = /var RELOAD = ' Reload the page before editing this dashboard\.';/;
    ok(RELOAD_TEXT.test(src), 'RELOAD text');
    var dRep = src.slice(src.indexOf('function doReplace()'), src.indexOf('function doUndo()')), dUndo = src.slice(src.indexOf('function doUndo()'));
    dUndo = dUndo.slice(0, dUndo.indexOf('\n    }\n'));
    ok(/var shown = showLayout\(/.test(dRep) && /'Dashboard replaced\.' \+ RELOAD/.test(dRep) && /\(shown \? '' : RELOAD\)/.test(dRep) && /S\.done\.reload = !shown/.test(dRep), 'doReplace: RELOAD when showLayout fails');
    ok(/else if \(showLayout\(\{ id: mem\.id \}\)\)[^\n]*\n\s*else \{ S\.msg = \{ kind: 'error', text: [^\n]*\+ RELOAD \}/.test(dUndo), 'doUndo: RELOAD when showLayout fails');
    ok(/leaveEdit: leaveEdit/.test(src) && !/saveCurrentLayout/.test(src.slice(src.indexOf('function showLayout'), src.indexOf('function doReplace'))), 'env exposes leaveEdit');
})();

/* ── Temperature, Weather, Wall panel and System goals ── */
(function () {
    function gen(fx, o, reg) { return P.generate(Object.assign({ plans: fx.plans, devices: JSON.parse(JSON.stringify(fx.devices)), scenes: fx.scenes || [], registry: reg === undefined ? REG : reg }, extraOf(fx)), o || {}); }
    function types(r) { return r.layout.widgets.map(function (w) { return w.type; }); }
    function count(r, t) { return types(r).filter(function (x) { return x === t; }).length; }
    function boxes(r) { return r.layout.widgets.map(function (w) { return [w.type, w.x, w.y, w.w, w.h]; }); }
    function idxOf(r) {   /* every device index a widget refers to */
        var out = [];
        r.layout.widgets.forEach(function (w) {
            var c = w.config || {};
            ['deviceIdx', 'tempIdx', 'windIdx', 'baroIdx', 'tempDeviceIdx', 'setpointDeviceIdx'].forEach(function (k) { if (c[k] != null) out.push(String(c[k])); });
            Object.keys(c).forEach(function (k) { if (/^device\d+$/.test(k)) out.push(String(c[k])); });
            (c.devices || []).forEach(function (d) { out.push(String(d.idx)); });
        });
        return out;
    }
    var OX = FIXTURES.outdoor, OES = FIXTURES.outdoorES;

    /* the goal list */
    eq(P.GOALS.map(function (g) { return g.id; }), ['overview', 'lights', 'energy', 'temperature', 'weather', 'wallpanel', 'system', 'insights', 'custom']);
    eq(P.TEMPLATES, ['overview', 'lights', 'energy', 'temperature', 'weather', 'wallpanel', 'system', 'insights', 'custom']);
    eq(P.TEMPLATES.indexOf('climate'), -1, 'Temperature replaces Climate');
    eq(gen(OX, { template: 'climate' }), gen(OX, { template: 'temperature' }), 'the old template name is an alias');

    /* outdoorOf: one table of devices and why they are outdoor */
    (function () {
        var planById = { '4': { name: 'Buiten' }, '2': { name: 'Living' } };
        function it(idx, name, d, plans) { return { kind: 'device', idx: String(idx), name: name, plans: plans || [], dev: d }; }
        var items = [
            it(1, 'Garden temp', dev(1, 'Garden temp', 'Temp', 'x')),
            it(2, 'Probe', dev(2, 'Probe', 'Temp', 'x'), ['4']),
            it(3, 'Wind', dev(3, 'Wind', 'Wind', 'TFA')),
            it(4, 'Rain', dev(4, 'Rain', 'Rain', 'TFA')),
            it(5, 'UV', dev(5, 'UV', 'UV', 'UVN800')),
            it(6, 'Visibility', dev(6, 'Visibility', 'General', 'Visibility')),
            it(7, 'Solar', dev(7, 'Solar', 'General', 'Solar Radiation')),
            it(8, 'Temperature', dev(8, 'Temperature', 'Temp', 'x', null, null, { HardwareType: 'OpenWeatherMap' })),
            it(9, 'Temperature', dev(9, 'Temperature', 'Temp', 'x', null, null, { HardwareID: 12 })),
            it(10, 'Gust', dev(10, 'Gust', 'Wind', 'TFA', null, null, { HardwareID: 12 })),
            it(11, 'Living climate', dev(11, 'Living climate', 'Temp + Humidity + Baro', 'THB1 - BTHR918'), ['2']),
            it(12, 'Hall lux', dev(12, 'Hall lux', 'Lux', 'Lux')),
            it(13, 'Study temp', dev(13, 'Study temp', 'Temp', 'x', null, null, { HardwareID: 99 })),
            it(14, 'Probe 2', dev(14, 'Probe 2', 'Temp', 'x', null, null, { HardwareID: '' })),
            { kind: 'scene', idx: '15', name: 'Garden scene', plans: [], dev: { Name: 'Garden scene' } }
        ];
        var res = P.outdoorOf(items, planById, null);
        eq(Object.keys(res).sort(function (a, b) { return a - b; }), ['1', '2', '3', '4', '5', '6', '7', '8', '10'], 'a plain Temp on the hardware of a Wind device is not outdoor by that alone');
        ok(/name/i.test(res['1']) && /name/i.test(res['2']) && /type/i.test(res['3']) && /hardware/i.test(res['8']) && res['9'] === undefined, 'reasons: ' + JSON.stringify(res));
        eq(P.outdoorOf(items, planById, { idOutsideTempSensor: '13' })['13'] != null, true, 'the Energy Dashboard outside sensor');
        eq(P.outdoorOf(items, planById, { idOutsideTempSensor: '999' })['999'], undefined, 'an ESettings id that is no device is ignored');
        eq(P.outdoorOf(null, null, null), {}); eq(P.outdoorOf([], {}, {}), {}); eq(P.outdoorOf([null, {}], undefined, undefined), {});

        /* RFXtrx / Netatmo: an indoor sensor on the hardware of a Wind device stays indoor (only the Wind device is outdoor) */
        var rfx = [it(21, 'Living temp', dev(21, 'Living temp', 'Temp', 'x', null, [2], { HardwareID: 5, HardwareType: 'RFXtrx433' }), ['2']),
                   it(22, 'TFA Wind', dev(22, 'TFA Wind', 'Wind', 'TFA', null, [0], { HardwareID: 5, HardwareType: 'RFXtrx433' })),
                   it(23, 'Living humidity', dev(23, 'Living humidity', 'Temp + Humidity', 'x', null, [2], { HardwareID: 5, HardwareType: 'RFXtrx433' }), ['2'])];
        eq(Object.keys(P.outdoorOf(rfx, planById, null)), ['22'], 'Living temp stays indoor next to a TFA Wind on the same HardwareID');
        eq(Object.keys(P.outdoorOf([it(24, 'Temperature', dev(24, 'Temperature', 'Temp', 'x', null, [0], { HardwareID: 7, HardwareType: 'Buienradar' }))], planById, null)), ['24'], 'a weather service Temp is outdoor by its hardware type');

        /* more outdoor words, whole-word starts, room words */
        function outOf(name, plans, pmap) { return P.outdoorOf([it(30, name, dev(30, name, 'Temp', 'x', null, null), plans || [])], pmap || planById, null)['30'] !== undefined; }
        ['Exterior sensor', 'Terrace temp', 'Terras temp', 'Balcony temp', 'Balkon temp', 'Patio temp', 'Veranda temp', 'Buitenlamp temp', 'Tuinlamp', 'Aussen Temp', 'Außen Temp', 'Exterieur', 'Dehors', 'Garden', 'garden-temp', 'Temp_buiten', 'Achtertuin', 'Voortuin', 'Hoftuin', 'Dakterras', 'Zonneterras', 'Outdoor_temp', 'Gardens'].forEach(function (n) { ok(outOf(n), n + ' is outdoor'); });
        ['Tuinkamer temp', 'Garden room temp', 'Garden-room', 'Buitenkamer', 'Outdoor Room', 'Living temp', 'Houtuin', 'Hall', 'Subtuin2', 'outsider', 'Gardener', 'Tuinhuiskamer', 'Garden Rooms', 'Tuinkamers', 'Buitenkamers'].forEach(function (n) { ok(!outOf(n), n + ' is not outdoor'); });
        /* the plan name: the same words; a device in an outdoor plan and an indoor plan counts as indoor, in outdoor plans only as outdoor */
        var pm = { '4': { name: 'Buiten' }, '5': { name: 'Terras' }, '2': { name: 'Living' }, '7': { name: 'Tuinkamer' } };
        ok(outOf('Probe', ['4'], pm) && outOf('Probe', ['4', '5'], pm), 'every plan outdoor');
        ok(!outOf('Probe', ['4', '2'], pm) && !outOf('Probe', ['2', '4'], pm), 'one indoor plan makes it indoor');
        ok(!outOf('Probe', ['7'], pm) && !outOf('Probe', ['4', '7'], pm), 'a garden room plan is indoor');
        ok(outOf('Probe', ['4', '99'], pm) && !outOf('Probe', ['99'], pm) && !outOf('Probe', [], pm), 'unknown plans are ignored, no plan is not outdoor');
        pm['8'] = { name: 'Balcony / Upstairs bedroom' };
        ok(!outOf('Probe', ['8'], pm), 'a plan with an outdoor and an indoor word is indoor');
        ok(outOf('Garden probe', ['2'], pm), 'an outdoor name wins over an indoor plan');
    })();

    /* forecastLocationFrom keeps a yes or no, never the coordinates */
    eq([{ Latitude: '52.1', Longitude: '4.3' }, { Latitude: 52.1, Longitude: 4.3 }].map(P.forecastLocationFrom), [true, true]);
    eq([null, undefined, 'x', 5, [], {}, { status: 'ERR' }, { Latitude: '', Longitude: '4' }, { Latitude: '1', Longitude: '1' }, { Latitude: 'a', Longitude: '4' }, { Latitude: '52', Longitude: 'NaN' }].map(P.forecastLocationFrom),
       [null, null, null, null, false, false, null, false, false, false, false], 'an unusable reply or ERR is null (could not read), a reply without a location is false');
    eq(P.forecastLocationFrom({ Latitude: '0', Longitude: '0' }), true, '0,0 is a set location (only a missing value, NaN and 1,1 are not)');
    eq(typeof P.forecastLocationFrom({ Latitude: '52.1', Longitude: '4.3' }), 'boolean');
    eq(P.forecastLocationFrom({ status: 'OK' }), false, 'a readable reply without coordinates is "not set"');
    eq(P.isAdmin({ userrights: 2 }), true); eq(P.isAdmin({ userrights: '2' }), true);
    eq([{ userrights: 1 }, { userrights: 0 }, {}, null, undefined, 'x', { userrights: 'a' }].map(P.isAdmin), [false, false, false, false, false, false, false]);
    eq(P.camerasUsable([{ idx: '2', Name: 'b' }, { idx: '1', Name: 'A' }, { idx: '3', Name: 'c', Enabled: 'false' }, { idx: '4', Name: 'd', Enabled: 'true' }, null, 5, {}]).map(function (c) { return c.idx; }), ['1', '2', '4']);
    eq(P.camerasUsable(undefined), []); eq(P.camerasUsable({ status: 'ERR' }), []);

    /* goalAvailable and the goal cards */
    function dataOf(fx, extra) { return Object.assign({ plans: fx.plans, devices: fx.devices, scenes: fx.scenes || [], registry: REG }, extraOf(fx), extra || {}); }
    ['overview', 'lights', 'energy', 'temperature', 'insights'].forEach(function (g) { eq(P.goalAvailable(g, dataOf(FIXTURES.empty)), null, g + ' is always offered'); });
    ok(P.goalAvailable('weather', dataOf(FIXTURES.empty)), 'weather needs something');
    eq(P.goalAvailable('weather', dataOf(FIXTURES.empty, { forecastLocation: true })), null, 'a location is enough');
    eq(P.goalAvailable('weather', dataOf(OX)), null);
    eq(P.goalAvailable('weather', dataOf({ plans: [], devices: [dev(1, 'Pressure', 'General', 'Barometer')], scenes: [] })), null, 'a barometer is enough');
    ok(P.goalAvailable('weather', dataOf({ plans: PLANS, devices: [dev(1, 'Living temp', 'Temp', 'x', null, [2]), dev(2, 'Lamp', 'Light/Switch', 'Switch', 'Dimmer', [2])], scenes: [] })), 'an indoor sensor is not weather');
    ok(P.goalAvailable('wallpanel', dataOf(FIXTURES.empty)), 'wall panel on nothing');
    ok(P.goalAvailable('wallpanel', dataOf({ plans: PLANS, devices: [dev(1, 'Lamp', 'Light/Switch', 'Switch', 'Dimmer', [2])], scenes: [{ idx: '1', Name: 'S', Type: 'Scene' }] })), 'one scene is not enough');
    eq(P.goalAvailable('wallpanel', dataOf({ plans: PLANS, devices: [dev(1, 'Lamp', 'Light/Switch', 'Switch', 'Dimmer', [2], { Favorite: 1 })], scenes: [] })), null, 'a favourite');
    eq(P.goalAvailable('wallpanel', dataOf({ plans: PLANS, devices: [], scenes: [{ idx: '1', Name: 'S', Type: 'Scene' }, { idx: '2', Name: 'T', Type: 'Group' }] })), null, 'two scenes');
    eq(P.goalAvailable('wallpanel', dataOf({ plans: [], devices: [], scenes: [], cameras: [{ idx: '1', Name: 'c' }] })), null, 'a camera');
    ok(P.goalAvailable('wallpanel', dataOf({ plans: [], devices: [], scenes: [], cameras: [{ idx: '1', Name: 'c', Enabled: 'false' }] })), 'a disabled camera does not count');
    eq(P.goalAvailable('system', dataOf(FIXTURES.empty)), null);
    ok(P.goalAvailable('system', dataOf(FIXTURES.empty, { registry: registryOf({}, ['system-status']) })), 'no system-status in the registry');
    var cards = P.goalCardsMarkup('weather', dataOf(FIXTURES.empty, { registry: registryOf({}, ['system-status']) }), win.ngEsc);
    eq((cards.match(/<button/g) || []).length, 9, 'a card per goal');
    ok(/<button[^>]*aria-pressed="false"[^>]*aria-disabled="true" data-off="1"[^>]*data-v="system"/.test(cards), 'system card aria-disabled with data-off');
    ok(cards.indexOf('aria-describedby') < 0, 'the reason is inside the button (its name), not also its description: read once');
    ok(/<button[^>]*aria-pressed="false"[^>]*aria-disabled="true" data-off="1"[^>]*data-v="weather"/.test(P.goalCardsMarkup('overview', dataOf(FIXTURES.empty), win.ngEsc)), 'weather card aria-disabled');
    ok(cards.indexOf('<span class="dzw-goal-off">This Domoticz has no system status widget</span>') >= 0, 'the reason is shown in a span inside the card');
    /* the click handler leaves a disabled card (data-off) alone: it returns before it sets the goal */
    var wizSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'js', 'dashboard-wizard.js'), 'utf8');
    ok(/act === 'goal'\) \{ if \(t\.getAttribute\('data-off'\) === '1' \|\| P\.goalAvailable\(v, genData\(\)\)\) return; S\.goal = v;/.test(wizSrc), 'a click on a data-off goal card returns before S.goal is set');
    ok(!/<button[^>]*\sdisabled[\s>]/.test(cards), 'no native disabled: a disabled card stays focusable');
    /* a failed location read (null) is not "no location": weather stays on with a device, and says so without one */
    eq(P.goalAvailable('weather', dataOf(OX, { forecastLocation: null })), null, 'weather devices keep the goal on when the location read failed');
    eq(P.goalAvailable('weather', dataOf(FIXTURES.empty, { forecastLocation: null })), 'Could not read the location setting');
    eq(P.goalAvailable('weather', dataOf(FIXTURES.empty, { forecastLocation: false })), 'No weather sensor and no location set in Domoticz');
    eq(count(gen(Object.assign({}, OX, { forecastLocation: null }), { template: 'weather' }), 'weather-forecast'), 0, 'no forecast unless the location is known to be set');
    eq(count(gen(Object.assign({}, OX, { forecastLocation: null }), { template: 'weather' }), 'sun-info'), 0, 'no sun either');
    /* goalAvailable is worked out once per data set */
    (function () {
        var d = dataOf(OX), before = P.availComputes();
        for (var i = 0; i < 4; i++) P.goalCardsMarkup('overview', Object.assign({}, d), win.ngEsc);
        P.goalAvailable('weather', d); P.goalAvailable('wallpanel', d);
        ok(P.availComputes() - before <= 1, 'one computation for the same data: ' + (P.availComputes() - before));
        var d2 = dataOf(OX, { devices: OX.devices.slice() }), b2 = P.availComputes();
        P.goalAvailable('weather', d2); P.goalAvailable('weather', d2);
        eq(P.availComputes() - b2, 1, 'new data is computed again, once');
    })();
    P.GOALS.forEach(function (g) { ok(P.goalCardsMarkup('overview', dataOf(OX), win.ngEsc).indexOf('data-k="goal-' + g.id + '"') >= 0); });
    eq(P.goalCardsMarkup('overview', dataOf(OX), win.ngEsc).indexOf('disabled'), -1, 'nothing disabled on the outdoor house');

    /* an empty result */
    eq([P.resultEmpty({ layout: { widgets: [] } }, 'overview'), P.resultEmpty({ layout: { widgets: [{ type: 'clock' }] } }, 'overview'),
        P.resultEmpty({ layout: { widgets: [{ type: 'clock' }] } }, 'wallpanel'), P.resultEmpty({ layout: { widgets: [{ type: 'clock' }, { type: 'weather' }] } }, 'wallpanel'), P.resultEmpty(null, 'weather')], [true, false, true, false, true]);
    P.TEMPLATES.forEach(function (t) { ok(/\S/.test(P.emptyText(t)), 'empty text ' + t); });
    ok(P.emptyText('weather') !== P.emptyText('lights') && P.emptyText('wallpanel') !== P.emptyText('system') && P.emptyText('temperature') !== P.emptyText('insights'));

    /* option rules per goal */
    eq(P.TEMPLATES.map(function (t) { return P.roomsRequired(t); }), [true, true, false, true, false, false, false, false, false]);
    eq(P.TEMPLATES.map(function (t) { return P.periodChipsFor(t, 'month', function (a) { return a; }, win.ngEsc) !== ''; }), [false, false, false, true, true, false, false, true, true]);
    eq(P.TEMPLATES.map(function (t) { return P.summaryOptionApplies(t); }), [true, false, false, true, false, false, false, false, false]);
    eq(P.TEMPLATES.map(function (t) { return P.panelOptionsHtml({ goal: t, roomPanel: 'auto', panelSide: 'right', panelW: 6 }) !== ''; }), [true, true, false, false, false, true, false, false, true]);
    ok(P.panelOptionsHtml({ goal: 'wallpanel', roomPanel: 'off', panelSide: 'right', panelW: 6 }).indexOf('No rooms') >= 0 && P.panelOptionsHtml({ goal: 'overview', roomPanel: 'off', panelSide: 'right', panelW: 6 }).indexOf('No rooms') < 0);

    /* forbidden widget types and outdoor sensors, over every fixture, template and option */
    Object.keys(FIXTURES).forEach(function (fx) {
        P.TEMPLATES.forEach(function (t) {
            [{}, { density: 'comfortable' }, { density: 'dense', compact: false }, { cap: 24 }, { roomPanel: 'all' }, { roomPanel: 'off', headers: false }].forEach(function (o) {
                var f = FIXTURES[fx], variants = [f, Object.assign({}, f, { forecastLocation: true, isAdmin: true }), Object.assign({}, f, { forecastLocation: false, isAdmin: false, cameras: [] })];
                variants.forEach(function (v, vi) {
                    var r = gen(v, Object.assign({ template: t }, o)), ts = types(r), label = fx + '/' + t + '/' + JSON.stringify(o) + '/' + vi;
                    if (!/^(weather|wallpanel)$/.test(t)) ok(ts.indexOf('weather-forecast') < 0, label + ' no forecast');
                    if (t !== 'system') ok(ts.indexOf('domoticz-log') < 0, label + ' no log');
                    if (t !== 'wallpanel') ok(ts.indexOf('camera-feed') < 0, label + ' no cameras');
                    if (t === 'weather' || t === 'system') ok(ts.indexOf('dz-room') < 0, label + ' no rooms');
                    if (t === 'weather' || t === 'system') ok(r.panel === null, label + ' no panel');
                    if (vi === 2) { ok(ts.indexOf('weather-forecast') < 0, label + ' no location, no forecast'); ok(ts.indexOf('domoticz-log') < 0, label + ' not admin, no log'); ok(ts.indexOf('camera-feed') < 0, label + ' no cameras'); }
                    if (t === 'temperature') {
                        var out = P.outdoorOf(prepItems(v), planMap(v), v.energySettings || null);
                        idxOf(r).forEach(function (i) { ok(!out[i], label + ' outdoor sensor ' + i + ' in Temperature'); });
                    }
                    if (t === 'overview') ok(ts.indexOf('sun-info') < 0 && ts.indexOf('moon-phase') < 0 && ts.indexOf('camera-feed') < 0, label + ' overview untouched');
                });
            });
        });
    });
    function prepItems(fx) {
        var pb = planMap(fx);
        return fx.devices.map(function (d) { return { kind: 'device', idx: String(d.idx), name: d.Name, plans: (d.PlanIDs || []).map(String).filter(function (p) { return pb[p]; }), dev: d }; });
    }
    function planMap(fx) { var m = {}; fx.plans.forEach(function (p) { m[p.idx] = { name: p.Name }; }); return m; }
})();

/* Temperature, Weather, Wall panel, System: what each one builds on the outdoor house */
(function () {
    function gen(fx, o, reg) { return P.generate(Object.assign({ plans: fx.plans, devices: JSON.parse(JSON.stringify(fx.devices)), scenes: fx.scenes || [], registry: reg === undefined ? REG : reg }, extraOf(fx)), o || {}); }
    function types(r) { return r.layout.widgets.map(function (w) { return w.type; }); }
    function count(r, t) { return types(r).filter(function (x) { return x === t; }).length; }
    function boxes(r) { return r.layout.widgets.map(function (w) { return [w.type, w.x, w.y, w.w, w.h]; }); }
    function noNotes(r) { return boxes(r).filter(function (b) { return b[0] !== 'text-note'; }); }
    function of(r, t) { return r.layout.widgets.filter(function (w) { return w.type === t; }); }
    var OX = FIXTURES.outdoor, OES = FIXTURES.outdoorES;
    var RE = { registry: REG };

    /* ── Temperature ── */
    var tm = gen(OX, { template: 'temperature' });
    ok(tm.skipped.some(function (s) { return s.idx === '700' && s.reason === 'Outdoor sensor (see Weather)'; }), 'the outdoor sensor is skipped with its reason');
    ok(!tm.layout.widgets.some(function (w) { return ['700', '701', '702', '703', '704'].indexOf(String(w.config.deviceIdx)) >= 0; }), 'no outdoor device');
    eq(of(tm, 'dial').map(function (w) { return w.config.deviceIdx; }), ['112'], 'a setpoint without a sensor to pair with is a dial');
    var tg = of(tm, 'temperature-graph');
    eq(tg.map(function (w) { return [w.config.deviceIdx, w.config.title]; }), [['110', 'Living'], ['111', 'Kitchen']], 'a graph per room with an indoor sensor');
    var cc = of(tm, 'custom-chart')[0];
    eq([cc.config.device1, cc.config.device2, cc.config.title, cc.config.device3], ['110', '111', 'Temperatures', undefined], 'one chart over the indoor sensors');
    ok(!tm.skipped.some(function (s) { return s.idx === '110' || s.idx === '111'; }));
    var sec = tm.sections.map(function (s) { return s.key; });
    eq(sec[sec.length - 1], 'temperature-graphs', 'the graphs come after the rooms');
    eq(tm.layout.widgets.filter(function (w) { return w.type === 'text-note'; }).map(function (w) { return tm.labels[w.id]; }), [], 'a short room is not merged with the unrelated Graphs section: no header rather than "Living" over the graphs');
    ok(of(tm, 'temperature-graph').concat(of(tm, 'custom-chart')).every(function (w) { return w.h === 3; }), 'chart band height');
    /* period chips drive the charts */
    eq(of(gen(OX, { template: 'temperature', period: 'week' }), 'temperature-graph')[0].config.chartType, P.PERIOD_MAP.temp.week);
    eq(of(gen(OX, { template: 'temperature', period: 'week' }), 'custom-chart')[0].config.range, P.PERIOD_MAP.custom.week);
    /* one sensor: no overlay; no sensor: no Graphs section; no registry entry: no graphs */
    var one = { plans: OX.plans, devices: [dev(1, 'Living temp', 'Temp', 'x', null, [2])], scenes: [] };
    eq(count(gen(one, { template: 'temperature' }), 'temperature-graph'), 1); eq(count(gen(one, { template: 'temperature' }), 'custom-chart'), 0);
    eq(gen({ plans: OX.plans, devices: [dev(1, 'Lamp', 'Light/Switch', 'Switch', 'Dimmer', [2])], scenes: [] }, { template: 'temperature' }).layout.widgets, [], 'nothing to show');
    eq(count(gen(OX, { template: 'temperature' }, registryOf({}, ['temperature-graph'])), 'temperature-graph'), 0);
    /* a room filter keeps graphs to the picked rooms */
    eq(of(gen(OX, { template: 'temperature', plans: ['3'], unassigned: false }), 'temperature-graph').map(function (w) { return w.config.deviceIdx; }), ['111']);
    /* a plain Temp and a setpoint in one room still pair into a combo, and the pair is not an outdoor sensor */
    var pair = gen({ plans: OX.plans, devices: [dev(1, 'T', 'Temp', 'x', null, [2]), dev(2, 'SP', 'Setpoint', 'SetPoint', null, [2])], scenes: [] }, { template: 'temperature' });
    eq(of(pair, 'combo-thermostat').map(function (w) { return w.config; }), [{ tempDeviceIdx: '1', setpointDeviceIdx: '2' }]);
    eq(P.generate({ plans: OX.plans, devices: [dev(1, 'Buiten T', 'Temp', 'x', null, [2]), dev(2, 'SP', 'Setpoint', 'SetPoint', null, [2])], scenes: [], registry: REG }, { template: 'temperature' }).layout.widgets.filter(function (w) { return w.type === 'combo-thermostat'; }), [], 'an outdoor sensor is not paired');

    /* ── Weather ── */
    var wx = gen(OX, { template: 'weather' });
    /* one header; weather 8 | forecast 8 | sun 4 | moon 4 in one row (design cycle 2: the 4 column family); the charts and the one sensor tile in full rows (10 rows, was 18) */
    eq(boxes(wx), [
        ['text-note', 0, 0, 24, 1], ['weather', 0, 1, 8, 3], ['weather-forecast', 8, 1, 8, 3], ['sun-info', 16, 1, 4, 3], ['moon-phase', 20, 1, 4, 3],
        ['temperature-graph', 0, 4, 8, 3], ['rain-chart', 8, 4, 8, 3], ['wind-chart', 16, 4, 8, 3],
        ['baro', 0, 7, 12, 3], ['dz-device', 12, 7, 12, 3]
    ], 'weather layout (dense, the default)');
    /* comfortable: the same rows, the chart rows h4 (12 rows, was 21) */
    eq(boxes(gen(OX, { template: 'weather', density: 'comfortable' })), [
        ['text-note', 0, 0, 24, 1], ['weather', 0, 1, 8, 3], ['weather-forecast', 8, 1, 8, 3], ['sun-info', 16, 1, 4, 3], ['moon-phase', 20, 1, 4, 3],
        ['temperature-graph', 0, 4, 8, 4], ['rain-chart', 8, 4, 8, 4], ['wind-chart', 16, 4, 8, 4],
        ['baro', 0, 8, 12, 4], ['dz-device', 12, 8, 12, 4]
    ], 'weather layout (comfortable)');
    eq(of(wx, 'dz-device').map(function (w) { return w.config.deviceIdx; }), ['702'], 'the UV tile sits among the charts, with no header of its own');
    eq(of(wx, 'weather')[0].config, { tempIdx: '700', windIdx: '701', baroIdx: '703', displayStyle: 'compact' });
    eq(of(wx, 'weather-forecast')[0].config, { days: 7 });
    eq(of(wx, 'baro')[0].config.showGraph, true);
    eq(wx.layout.widgets.filter(function (w) { return w.type === 'text-note'; }).map(function (w) { return wx.labels[w.id]; }), ['Weather']);
    ok(!wx.layout.widgets.some(function (w) { return w.type === 'dz-room'; }) && wx.panel === null, 'no rooms');
    ok(!wx.layout.widgets.some(function (w) { return ['110', '111', '120', '101'].indexOf(String(w.config.deviceIdx)) >= 0; }), 'only outdoor devices');
    /* no location: no sun, no forecast */
    var nl = gen(Object.assign({}, OX, { forecastLocation: false }), { template: 'weather' });
    ok(count(nl, 'weather-forecast') === 0 && count(nl, 'sun-info') === 0 && count(nl, 'moon-phase') === 1 && count(nl, 'weather') === 1, 'no location');
    /* no location: the row of weather and moon reaches 20 columns at most, so it takes the sensor tile; no gap */
    eq(boxes(nl).slice(0, 4), [['text-note', 0, 0, 24, 1], ['weather', 0, 1, 12, 3], ['moon-phase', 12, 1, 6, 3], ['dz-device', 18, 1, 6, 3]], 'no location: the tile fills the first row');
    ok(!nl.warnings.some(function (w) { return w.gap >= 6; }), 'no gap without a location');
    /* more than three other sensors: tile rows after the charts, still no gaps and no extra header */
    var six = Object.assign({}, OX, { devices: OX.devices.concat([1, 2, 3, 4].map(function (k) { return dev(800 + k, 'Buiten extra ' + k, 'Temp', 'x', null, [0]); })) });
    var w6 = gen(six, { template: 'weather' });
    eq(of(w6, 'dz-device').length, 5, 'five sensor tiles'); eq(count(w6, 'text-note'), 1, 'still one header');
    ok(!w6.warnings.some(function (w) { return w.gap >= 6; }), 'no gap with many sensors');
    /* the Energy Dashboard outside sensor wins */
    eq(of(gen(OES, { template: 'weather' }), 'weather')[0].config.tempIdx, '111', 'the ESettings outside sensor is the weather temperature');
    /* nothing outdoor and no location: nothing */
    eq(gen(FIXTURES.house, { template: 'weather' }).layout.widgets.some(function (w) { return w.type === 'weather-forecast'; }), false);
    eq(gen({ plans: [], devices: [dev(1, 'Lamp', 'Light/Switch', 'Switch', 'Dimmer')], scenes: [] }, { template: 'weather' }).layout.widgets.filter(function (w) { return !/^(moon-phase|text-note)$/.test(w.type); }), []);
    /* two outdoor temperature sensors: an overlay chart */
    var two = Object.assign({}, OX, { devices: OX.devices.concat([dev(705, 'Garden temp', 'Temp', 'x', null, [0])]) });
    eq(of(gen(two, { template: 'weather' }), 'custom-chart').map(function (w) { return w.config.title; }), ['Outdoor temperatures']);
    eq(of(gen(OX, { template: 'weather', period: 'year' }), 'rain-chart')[0].config.chartType, P.PERIOD_MAP.rain.year);

    /* ── Wall panel ── */
    var wp = gen(OX, { template: 'wallpanel', roomPanel: 'auto' });
    eq(boxes(wp), [
        ['clock', 0, 0, 6, 3], ['weather', 6, 0, 6, 3], ['weather-forecast', 12, 0, 6, 3],
        ['camera-feed', 0, 3, 6, 4], ['camera-feed', 6, 3, 6, 4], ['camera-feed', 12, 3, 6, 4],
        ['dz-device', 0, 7, 4, 5], ['dz-device', 4, 7, 4, 5], ['dz-device', 8, 7, 4, 5], ['quick-actions', 12, 7, 6, 5],
        ['dz-room', 18, 0, 6, 4], ['dz-room', 18, 4, 6, 4], ['dz-room', 18, 8, 6, 4]
    ], 'wall panel layout');
    ok(count(wp, 'text-note') === 0, 'no headers');
    eq(of(wp, 'camera-feed').map(function (w) { return w.config; }), [{ cameraIdx: '2', refreshInterval: 5, showName: true }, { cameraIdx: '1', refreshInterval: 5, showName: true }, { cameraIdx: '4', refreshInterval: 5, showName: true }]);
    ok(wp.skipped.some(function (s) { return s.name === 'Zed' && s.reason === 'Over the camera limit (3)'; }) && !wp.skipped.some(function (s) { return s.name === 'Old'; }), 'the fourth camera is over the limit, the disabled one is not offered');
    eq(wp.layout.widgets.filter(function (w) { return w.type !== 'dz-room'; }).map(function (w) { return w.h; }).filter(function (h) { return h < 3; }), [], 'big tiles');
    /* comfortable whatever the density, no headers whatever the option */
    eq(gen(OX, { template: 'wallpanel', roomPanel: 'auto', density: 'dense', headers: true }), wp);
    eq(gen(OX, { template: 'wallpanel', roomPanel: 'auto', density: 'comfortable', headers: false }), wp);
    /* one camera (a camera is at most 12 wide): the row takes a favourite tile, no gap */
    var c1 = gen(Object.assign({}, OX, { cameras: OX.cameras.slice(0, 1) }), { template: 'wallpanel', roomPanel: 'auto' });
    eq(boxes(c1).slice(3, 5), [['camera-feed', 0, 3, 12, 4], ['dz-device', 12, 3, 6, 4]], 'a lone camera shares its row with a favourite');
    ok(!c1.warnings.some(function (w) { return w.gap >= 6; }), 'no gap beside a lone camera');
    eq(boxes(gen(Object.assign({}, OX, { cameras: OX.cameras.slice(0, 2) }), { template: 'wallpanel', roomPanel: 'auto' })).slice(3, 5), [['camera-feed', 0, 3, 9, 4], ['camera-feed', 9, 3, 9, 4]], 'two cameras fill the row, equal weight: 9/9');
    eq(boxes(gen(Object.assign({}, OX, { cameras: OX.cameras.slice(0, 1) }), { template: 'wallpanel', roomPanel: 'off' })).slice(3, 5), [['camera-feed', 0, 3, 12, 4], ['dz-device', 12, 3, 12, 4]], 'without the panel');
    /* a lone camera and nothing to put beside it: the gap stays (the registry caps a camera at 12 columns) and is reported */
    var c1n = gen(Object.assign({}, OX, { devices: OX.devices.map(function (d) { return Object.assign({}, d, { Favorite: 0 }); }), cameras: OX.cameras.slice(0, 1), scenes: [] }), { template: 'wallpanel', roomPanel: 'off' });
    ok(!c1n.warnings.some(function (w) { return w.gap; }), 'a lone camera joins the hero row, no gap');
    /* the panel overflow is the rooms' minimum height (4 each) against a main area that is shorter: two rooms against hero + camera row (7) is 1 row over */
    var two2 = gen(Object.assign({}, OX, { plans: OX.plans.slice(0, 2), devices: OX.devices.map(function (d) { return Object.assign({}, d, { Favorite: 0 }); }), cameras: OX.cameras.slice(0, 2), scenes: [] }), { template: 'wallpanel', roomPanel: 'all' });
    eq(two2.warnings.filter(function (w) { return w.panel; }), [], 'two rooms (8) over a 7 row main area: the main area grows a row, no overflow');
    eq(two2.layout.widgets.filter(function (w) { return w.type === 'camera-feed'; }).map(function (w) { return w.h; }), [5, 5], 'the camera row took the extra row');
    eq(two2.layout.widgets.filter(function (w) { return w.type === 'dz-room'; }).map(function (w) { return w.h; }), [4, 4]);
    /* no rooms */
    var wn = gen(OX, { template: 'wallpanel', roomPanel: 'off' });
    ok(count(wn, 'dz-room') === 0 && wn.panel === null, 'no rooms with the panel off');
    eq(wn.layout.widgets.length, wp.layout.widgets.length - 3);
    /* no location, no cameras, no admin: the hero is a clock and the weather */
    var bare = gen(Object.assign({}, OX, { forecastLocation: false, cameras: [] }), { template: 'wallpanel', roomPanel: 'auto' });
    ok(count(bare, 'weather-forecast') === 0 && count(bare, 'camera-feed') === 0 && count(bare, 'clock') === 1 && count(bare, 'weather') === 1);
    eq(count(gen(OX, { template: 'wallpanel', roomPanel: 'auto' }, registryOf({}, ['camera-feed'])), 'camera-feed'), 0);
    /* the scenes block is placed on a row of favourites, never alone, at most 6 wide; two scenes are enough, one is not */
    eq(of(wp, 'quick-actions').map(function (w) { return w.config.actions.length; }), [3]);
    var s2 = gen(Object.assign({}, OX, { scenes: OX.scenes.slice(0, 1) }), { template: 'wallpanel', roomPanel: 'auto' });
    eq(count(s2, 'quick-actions'), 0, 'one scene is not a block');
    /* scenes and no favourites: the block has no row to join and its scenes are reported */
    var nf = gen({ plans: OX.plans, devices: OX.devices.map(function (d) { return Object.assign({}, d, { Favorite: 0 }); }), scenes: OX.scenes, cameras: [], forecastLocation: false, isAdmin: false }, { template: 'wallpanel', roomPanel: 'off' });
    eq(count(nf, 'quick-actions'), 0, 'no row for a block'); eq(count(nf, 'dz-scene'), 3, 'the scenes are tiles instead'); eq(nf.skipped.filter(function (x) { return /Away|Movie|Night/.test(x.name); }), [], 'no scene is lost');
    ok(!nf.warnings.some(function (w) { return w.gap >= 6; }), 'the scene tiles leave no gap');
    /* ── review fixes: lone tiles, panel fit, scenes ── */
    function favN(n) { var seen = 0; return OX.devices.map(function (d) { return d.Favorite ? Object.assign({}, d, { Favorite: ++seen <= n ? 1 : 0 }) : d; }); }
    function wpv(nf, nc, ns, panel) { return gen(Object.assign({}, OX, { devices: favN(nf), cameras: OX.cameras.slice(0, nc), scenes: OX.scenes.slice(0, ns) }), { template: 'wallpanel', roomPanel: panel }); }
    function gaps(r) { return r.warnings.filter(function (w) { return w.gap >= 6; }); }
    /* a lone tile (one camera and two favourites, a single favourite, a camera pair and one favourite) finds a partner or joins a row: no gap */
    [[2, 1, 0], [1, 0, 0], [1, 2, 0], [1, 3, 2], [2, 0, 0], [1, 1, 0], [3, 2, 3], [1, 0, 3], [2, 1, 3]].forEach(function (a) {
        ['off', 'auto', 'all'].forEach(function (panel) { eq(gaps(wpv(a[0], a[1], a[2], panel)), [], 'wall panel favs ' + a[0] + ' cameras ' + a[1] + ' scenes ' + a[2] + ' panel ' + panel + ' has no gap'); });
    });
    eq(boxes(wpv(1, 1, 0, 'off')).slice(3), [['camera-feed', 0, 3, 12, 4], ['dz-device', 12, 3, 12, 4]], 'one camera and one favourite share the row');
    ok(wpv(1, 0, 0, 'off').layout.widgets.filter(function (w) { return w.type === 'dz-device'; }).every(function (w) { return w.y === 0; }), 'a single favourite joins the hero row');
    /* the room panel and the main area end on the same row: three rooms need 12 rows, the main area grows to them */
    ['auto', 'all'].forEach(function (panel) {
        var r = gen(OX, { template: 'wallpanel', roomPanel: panel }), ws = r.layout.widgets;
        var rooms = ws.filter(function (w) { return w.type === 'dz-room'; }), rest = ws.filter(function (w) { return w.type !== 'dz-room'; });
        eq(r.warnings.filter(function (w) { return w.panel; }), [], 'panel ' + panel + ' reports no overflow');
        eq(rooms.length, 3, 'panel ' + panel + ' all three rooms');
        eq(rooms.reduce(function (a, w) { return a + w.h; }, 0), rest.reduce(function (a, w) { return Math.max(a, w.y + w.h); }, 0), 'panel ' + panel + ' ends where the main area ends (no empty cells)');
    });
    var wpPanel = gen(OX, { template: 'wallpanel', roomPanel: 'auto' });
    eq(wpPanel.layout.widgets.reduce(function (a, w) { return Math.max(a, w.y + w.h); }, 0), 12, 'wall panel: 12 rows (was 10 main rows beside a 12 row panel with 2 rows of empty cells)');
    /* scenes: all in one block while a row holds it, then a block in a camera row plus tiles, the cap only as the last resort */
    function scs(n) { var l = []; for (var i = 0; i < n; i++) l.push({ idx: String(300 + i), Name: 'Sc' + (i < 10 ? '0' : '') + i, Type: 'Scene' }); return l; }
    function wpScenes(n) { return gen(Object.assign({}, OX, { scenes: scs(n) }), { template: 'wallpanel', roomPanel: 'auto' }); }
    function sceneSkips(r) { return r.skipped.filter(function (x) { return /^Sc\d/.test(x.name); }); }
    [[5, 5, 0, 0, 12], [6, 6, 0, 0, 12], [12, 7, 5, 0, 13], [30, 7, 6, 17, 15]].forEach(function (c) {
        var r = wpScenes(c[0]), q = of(r, 'quick-actions');
        eq(q.length, 1, c[0] + ' scenes: one block');
        eq(q[0].config.actions.length, c[1], c[0] + ' scenes: ' + c[1] + ' in the block');
        eq(count(r, 'dz-scene'), c[2], c[0] + ' scenes: ' + c[2] + ' tiles');
        eq(sceneSkips(r).length, c[3], c[0] + ' scenes: ' + c[3] + ' not placed');
        if (c[3]) ok(sceneSkips(r).every(function (x) { return x.reason === 'Over the scenes limit (13)'; }), c[0] + ' scenes: the reason is the limit (' + c[1] + ' + ' + c[2] + ')');
        eq(r.layout.widgets.reduce(function (a, w) { return Math.max(a, w.y + w.h); }, 0), c[4], c[0] + ' scenes: rows');
        eq(gaps(r), [], c[0] + ' scenes: no gap');
        eq(r.warnings.filter(function (w) { return w.panel; }), [], c[0] + ' scenes: no panel overflow');
    });
    eq(of(wpScenes(6), 'quick-actions')[0].h, 4, '6 scenes need a taller host row than the favourites (the camera row)');
    /* 12 scenes with no cameras: the block is in a favourites row (5), the rest are tiles; none is lost */
    var s12 = gen(Object.assign({}, OX, { scenes: scs(12), cameras: [] }), { template: 'wallpanel', roomPanel: 'off' });
    eq(sceneSkips(s12), [], 'no scene lost without cameras'); eq(of(s12, 'quick-actions')[0].config.actions.length + count(s12, 'dz-scene'), 12, 'block + tiles are the 12 scenes');
    /* the tiles leave room for the favourites and cameras (a section holds 12 items): scene tiles are the ones cut */
    ok(count(wpScenes(30), 'camera-feed') === 3 && count(wpScenes(30), 'dz-device') === 3, 'cameras and favourites keep their places');

    /* summary lists: 7 actions where no row is 4 high: a block of 5 plus the other scenes as tiles beats no block (fewer rows) */
    (function () {
        var mx = FIXTURES.mixed;
        function sc7(n) { var l = []; for (var i = 0; i < n; i++) l.push({ idx: String(100 + i), Name: 'Scene ' + i, Type: i % 3 === 2 ? 'Group' : 'Scene' }); return l; }
        ['dense', 'comfortable'].forEach(function (d) {
            function run(sl) { return P.generate({ plans: mx.plans, devices: mx.devices, scenes: sc7(7), registry: REG }, { density: d, roomPanel: 'off', summaryLists: sl }); }
            function rows(r) { return r.layout.widgets.reduce(function (a, w) { return Math.max(a, w.y + w.h); }, 0); }
            var withL = run(true), without = run(false), q = withL.layout.widgets.filter(function (w) { return w.type === 'quick-actions'; });
            eq(q.length, 1, d + ' 7 actions: a block');
            eq(q[0].config.actions.length, 5, d + ' 7 actions: the block holds what its h3 row holds');
            eq(withL.layout.widgets.filter(function (w) { return w.type === 'dz-scene'; }).length, 2, d + ' 7 actions: the other two are tiles');
            ok(withL.skipped.every(function (x) { return !/^Scene/.test(x.name); }), d + ' 7 actions: no scene lost');
            ok(rows(withL) < rows(without), d + ' 7 actions: fewer rows with the split block (' + rows(withL) + ' against ' + rows(without) + ')');
        });
    })();

    /* comfortable row counts of the outdoor fixture */
    function rowsOfGen(t) { return gen(OX, { template: t, density: 'comfortable' }).layout.widgets.reduce(function (a, w) { return Math.max(a, w.y + w.h); }, 0); }
    eq(rowsOfGen('system'), 9, 'System: 9 rows (comfortable)'); eq(rowsOfGen('weather'), 12, 'Weather: 12 rows (comfortable)');

    /* the location read failed: the options say why the sun and forecast are missing */
    var wizSrc2 = fs.readFileSync(path.join(__dirname, '..', 'src', 'js', 'dashboard-wizard.js'), 'utf8');
    ok(/forecastLocation === null[\s\S]{0,300}could not be read/.test(wizSrc2), 'a note when the location could not be read');

    /* registry fuzz (seeded, 200 runs): fill bands, the wall panel and System under random limits stay inside them and never overlap */
    (function () {
        var seed = 12345;
        function rnd(n) { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; return seed % n; }   /* xorshift32: the low bits of the old LCG alternate */
        var TYPES = ['dz-device', 'dz-scene', 'clock', 'weather', 'weather-forecast', 'sun-info', 'moon-phase', 'camera-feed', 'quick-actions', 'temperature-graph', 'rain-chart', 'wind-chart', 'baro', 'custom-chart', 'system-status', 'battery-monitor', 'timeout-monitor', 'activity-log', 'domoticz-log', 'kwh-top-consumers', 'dz-room'];
        for (var run = 0; run < 200; run++) {
            var extra = {};
            TYPES.forEach(function (ty) { if (rnd(2)) return; var minW = 1 + rnd(4), minH = 2 + rnd(3); extra[ty] = { minW: minW, maxW: minW + rnd(10), minH: minH, maxH: minH + rnd(6) }; });
            var reg = registryOf(extra);
            ['weather', 'system', 'wallpanel'].forEach(function (tpl) {
                var o = { template: tpl, density: rnd(2) ? 'dense' : 'comfortable', roomPanel: ['off', 'auto', 'all'][rnd(3)] };
                var ns = [0, 2, 3, 6, 12][rnd(5)], sc = []; for (var i = 0; i < ns; i++) sc.push({ idx: String(300 + i), Name: 'S' + i, Type: 'Scene' });
                var r = gen(Object.assign({}, OX, { scenes: sc, cameras: OX.cameras.slice(0, rnd(4)) }), o, reg), ws = r.layout.widgets, lab = 'fuzz ' + run + ' ' + JSON.stringify(o);
                ws.forEach(function (w, k) {
                    var L = P.limitsFor(w.type, !!(w.config && w.config.compact), reg);
                    ok(w.w >= L.minW && w.w <= L.maxW && w.h >= L.minH && w.h <= L.maxH && w.x >= 0 && w.x + w.w <= 24, lab + ' ' + w.type + ' ' + w.w + 'x' + w.h + ' within limits');
                    for (var j = k + 1; j < ws.length; j++) { var b = ws[j]; ok(!(w.x < b.x + b.w && b.x < w.x + w.w && w.y < b.y + b.h && b.y < w.y + w.h), lab + ' overlap'); }
                });
            });
        }
    })();

    /* only a clock is an empty result */
    var only = gen({ plans: [], devices: [], scenes: [], cameras: [], forecastLocation: false, isAdmin: false }, { template: 'wallpanel' });
    ok(P.resultEmpty(only, 'wallpanel'), 'a clock alone is empty');

    /* ── System ── */
    var sy = gen(OX, { template: 'system' });
    /* one header; Health h4, then Activity, top consumers and the log side by side (9 rows dense, was 15) */
    eq(boxes(sy), [
        ['text-note', 0, 0, 24, 1], ['system-status', 0, 1, 8, 3], ['kwh-top-consumers', 8, 1, 8, 3], ['activity-log', 16, 1, 8, 3],
        ['battery-monitor', 0, 4, 6, 5], ['timeout-monitor', 6, 4, 6, 5], ['domoticz-log', 12, 4, 12, 5]
    ], 'system layout (dense)');
    /* comfortable: the Health row is h4 as well (system-status is at most 4 high), the second row h5 (10 rows, was 22, with an empty half) */
    eq(boxes(gen(OX, { template: 'system', density: 'comfortable' })), [
        ['text-note', 0, 0, 24, 1], ['system-status', 0, 1, 8, 3], ['kwh-top-consumers', 8, 1, 8, 3], ['activity-log', 16, 1, 8, 3],
        ['battery-monitor', 0, 4, 6, 5], ['timeout-monitor', 6, 4, 6, 5], ['domoticz-log', 12, 4, 12, 5]
    ], 'system layout (comfortable)');
    /* non-admin: Activity and the consumers share the row; no consumers either: Activity joins the Health row */
    eq(boxes(gen(Object.assign({}, OX, { isAdmin: false }), { template: 'system' })).slice(4), [['battery-monitor', 0, 4, 12, 5], ['timeout-monitor', 12, 4, 12, 5]], 'non-admin');
    var nc = gen(Object.assign({}, OX, { isAdmin: false, devices: OX.devices.filter(function (d) { return d.idx !== '711'; }) }), { template: 'system' });
    eq(boxes(nc), [['text-note', 0, 0, 24, 1], ['system-status', 0, 1, 12, 3], ['activity-log', 12, 1, 12, 3], ['battery-monitor', 0, 4, 12, 5], ['timeout-monitor', 12, 4, 12, 5]], 'a lone Activity joins the Health row');
    eq(boxes(gen(Object.assign({}, OX, { devices: OX.devices.filter(function (d) { return d.idx !== '711'; }) }), { template: 'system' })).slice(3), [['battery-monitor', 0, 4, 6, 5], ['timeout-monitor', 6, 4, 6, 5], ['domoticz-log', 12, 4, 12, 5]], 'admin without consumers: Activity and the log');
    eq(of(sy, 'battery-monitor')[0].config, { threshold: 40, sortBy: 'level' });
    eq(of(sy, 'timeout-monitor')[0].config, { sortBy: 'lastUpdate' });
    eq(of(sy, 'activity-log')[0].config, { maxItems: 15 });
    eq(of(sy, 'domoticz-log')[0].config, { maxEntries: 50 });
    var na = gen(Object.assign({}, OX, { isAdmin: false }), { template: 'system' });
    eq(count(na, 'domoticz-log'), 0); ok(na.skipped.some(function (s) { return s.reason === 'Needs an admin account'; }), 'the log needs an admin');
    eq(count(gen(FIXTURES.empty, { template: 'system' }), 'kwh-top-consumers'), 0, 'no consumers without plugs');
    eq(count(gen(Object.assign({}, OX, { devices: OX.devices.filter(function (d) { return d.idx !== '711'; }) }), { template: 'system' }), 'kwh-top-consumers'), 0, 'one plug is not enough');
    eq(count(gen(OX, { template: 'system' }, registryOf({}, ['system-status'])), 'system-status'), 0);
    eq(types(gen(OX, { template: 'system', density: 'comfortable' })).filter(function (t) { return t !== 'text-note'; }).length, 6, 'comfortable keeps the widgets');

    /* no gap warnings in Weather, System or Wall panel, over every fixture, density, panel mode and location / admin / camera variant,
       except where there is too little to fill a row: a moon alone, a clock alone (an empty result) or a lone clock beside the panel */
    (function () {
        var rows = 0;
        ['weather', 'system', 'wallpanel'].forEach(function (t) {
            Object.keys(FIXTURES).forEach(function (fx) {
                ['dense', 'comfortable'].forEach(function (d) {
                    ['off', 'auto', 'all'].forEach(function (rp) {
                        [{}, { forecastLocation: true, isAdmin: true }, { forecastLocation: false, isAdmin: false, cameras: [] }, { forecastLocation: null }, { cameras: [] }].forEach(function (ex, vi) {
                            var f0 = Object.assign({}, FIXTURES[fx], ex), r = gen(f0, { template: t, density: d, roomPanel: rp }), label = t + '/' + fx + '/' + d + '/' + rp + '/' + vi;
                            var thin = t === 'weather' ? r.layout.widgets.filter(function (w) { return !/^(text-note|moon-phase)$/.test(w.type); }).length === 0
                                     : t === 'wallpanel' ? r.layout.widgets.filter(function (w) { return !/^(clock|dz-room)$/.test(w.type); }).length === 0 : false;
                            if (thin) return;
                            rows++;
                            r.warnings.forEach(function (w) { ok(!(w.gap >= 6), label + ' gap ' + JSON.stringify(w)); });
                        });
                    });
                });
            });
        });
        ok(rows > 300, 'gap check ran: ' + rows);
    })();
    eq(P.WIDGET_SPECS.filter(function (x) { return x.type === 'activity-log'; })[0].build([], { maxItems: 1 }), { maxItems: 5 }, 'activity-log maxItems is at least 5');
    eq(P.WIDGET_SPECS.filter(function (x) { return x.type === 'activity-log'; })[0].build([], { maxItems: 500 }), { maxItems: 50 });

    /* ── goldens: one hash per template on the outdoor house, comfortable and dense ── */
    var rec = {};
    ['temperature', 'weather', 'wallpanel', 'system'].forEach(function (t) {
        ['comfortable', 'dense'].forEach(function (d) {
            [['outdoor', OX], ['outdoorES', OES]].forEach(function (p) {
                var r = gen(p[1], { template: t, density: d, order: 'name' });
                rec[t + '/' + p[0] + '/' + d] = P.fnv1a(JSON.stringify(r));
            });
        });
    });
    var GOLD_NEW = {
        'temperature/outdoor/comfortable': 3903973400,
        'temperature/outdoorES/comfortable': 264189814,
        'temperature/outdoor/dense': 3406393071,
        'temperature/outdoorES/dense': 1422454299,
        'weather/outdoor/comfortable': 2179350298,
        'weather/outdoorES/comfortable': 3306359628,
        'weather/outdoor/dense': 2485852639,
        'weather/outdoorES/dense': 2940931551,
        'wallpanel/outdoor/comfortable': 746016185,
        'wallpanel/outdoorES/comfortable': 2914747339,
        'wallpanel/outdoor/dense': 746016185,
        'wallpanel/outdoorES/dense': 2914747339,
        'system/outdoor/comfortable': 1020216008,
        'system/outdoorES/comfortable': 4076744474,
        'system/outdoor/dense': 1020216008,
        'system/outdoorES/dense': 4076744474
    };
    Object.keys(GOLD_NEW).forEach(function (k) { eq(rec[k], GOLD_NEW[k], 'golden ' + k); });
    eq(Object.keys(rec).sort(), Object.keys(GOLD_NEW).sort());
})();

/* ── layout lint: every template x fixture x density x panel mode (design cycles 1 and 1b) ──
   - no row leaves 6 or more columns empty (the width is the main area beside the panel, the full width below the panel's end),
     the last row included; the only exceptions are the explicit GAP_ALLOW signatures below, and their total is capped
   - every row's cumulative column edges are on one family: all multiples of 6 (6/12/18) or all multiples of 4 (4/8/12/16), counted
     from the row's left edge (so 6/12/18 and 8/16 beside a panel, and the 4/8/12 mixes of the energy pairs, pass; 5/5/4/4 does not)
   - heights are 2, 3 or 4; h5 and more only for lists, logs, rooms and (wall panel) its big tiles
   - at most one header row per 6 content rows (plus 6); no header over one row of 3 widgets or fewer (except over a list)
   - one height per row; h5+ is never mixed with h3 or less in a row
   - scenes come before any device in the lights and overview templates */
(function () {
    var TPLS = ['overview', 'lights', 'energy', 'temperature', 'weather', 'wallpanel', 'system', 'insights'];
    var ES_L = { idP1: 1417, idSolar: '1661', idGas: 1434, idWater: 1536, idOutsideTempSensor: 1452, idBatterySoc: 2170, idBatteryWatt: 2169, idBatteryEnergyIn: -1, idBatteryEnergyOut: 0, idBatteryVolt: '', idExtra1: 2174, Extra1Icon: 'car', idExtra2: 1685, Extra2Icon: 'heater', idExtra3: -1, idTextSensor: 1672, idAirco: [] };
    var scenesChecked = 0, fxs = ['mixed', 'big', 'house', 'ownerish', 'outdoor'], checked = 0, gaps = [], exempt = {}, exemptTotal = 0;
    /* The rows that may leave 6+ columns empty, by signature "type:WxH ... " and the number of rows (of all runs below) that carry it. Each is a
       row nothing can fill: the widgets are at their maxW and nothing else is left to put beside them. */
    var GAP_ALLOW = {
        'dz-device:12x2': 6,                        /* mixed energy: the last tile ("Other energy devices"), nothing after it to share the row with */
        'dz-scene:12x3': 6,                         /* big lights: the one scene above full-width room widgets (a scene is at most 12 wide) */
        'kwh-top-consumers:12x4': 3,                /* outdoor energy: the list is at most 12 wide, the plugs below stay in their rows */
        'kwh-top-consumers:12x5': 3,
        'stat-counter:8x2 stat-counter:8x2': 3,     /* insights, comfortable: two counters (8 wide at most) left over from a row of three, a 12x4 chart pair below (a counter is at most h3) */
        'kwh-summary:8x2 kwh-summary:8x2': 3        /* the same for two kWh summaries (outdoor insights, comfortable) */
    };
    var FUZZ_ALLOW = { 'clock:12x3': 1 };   /* the wall panel's clock alone (no location, no favourites): a clock is at most 12 wide */
    var GAP_ALLOW_TOTAL = 24;   /* of 240 runs; a page of one widget is not counted (nothing can share its row) */
    var H5_OK = /^(dz-room|quick-stat|quick-actions|kwh-top-consumers|activity-log|domoticz-log|battery-monitor|timeout-monitor|google-calendar|rss-feed|html-widget|iframe-embed|image-widget)$/;
    function lint(res, label, tpl, allow) {
        var R = regionsOf(res), rowsEnd = 0, ys = {}, rowsAt = [];
        R.main.forEach(function (w) { rowsEnd = Math.max(rowsEnd, w.y + w.h); (ys[w.y] = ys[w.y] || []).push(w); });
        var starts = Object.keys(ys).map(Number).sort(function (a, b) { return a - b; });
        starts.forEach(function (y, qi) {
            var row = ys[y].sort(function (a, b) { return a.x - b.x; }), isHdr = row.length === 1 && row[0].type === 'text-note' && row[0].h === 1;
            var W = R.pan && y < R.pend ? R.mainW : 24, x0 = R.pan && y < R.pend ? R.xOff : 0, sum = row.reduce(function (a, w) { return a + w.w; }, 0), e = 0, six = true, four = true;
            row.forEach(function (w) { e += w.w; if (e % 6) six = false; if (e % 4) four = false; });
            /* beside the panel (18 wide) a symmetric 9/9 and a 4-grid row that closes on edge 18 (4/4/4/6) are valid too */
            if (!six && !four && e === 18 && row.length >= 2) { var ce = 0, hd = true; row.forEach(function (w, i) { ce += w.w; if (i < row.length - 1 && ce % 4) hd = false; }); if (hd || (row.length === 2 && row[0].w === row[1].w)) six = true; }
            ok(six || four, label + ' row ' + y + ' edges are on the 6 or the 4 family: ' + row.map(function (w) { return w.w; }).join('/'));
            row.forEach(function (w) { ok(w.x >= x0, label + ' row start'); });
            if (!isHdr && W - sum >= 6 && R.main.filter(function (w) { return w.type !== 'text-note'; }).length > 1) {
                var sig = row.map(function (w) { return w.type + ':' + w.w + 'x' + w.h; }).join(' ');
                if (allow && (GAP_ALLOW[sig] || (allow === 'fuzz' && FUZZ_ALLOW[sig]))) { if (allow === true) { exempt[sig] = (exempt[sig] || 0) + 1; exemptTotal++; } }   /* 'fuzz': allowed, not counted */
                else gaps.push(label + ' gap at row ' + y + ': ' + (W - sum) + ' (' + sig + ')');
            }
            row.forEach(function (w) {
                ok(w.type === 'text-note' ? w.h === 1 : (w.h >= 2 && w.h <= 4) || H5_OK.test(w.type) || (tpl === 'wallpanel' && /^(dz-device|dz-scene)$/.test(w.type)), label + ' height ' + w.h + ' of ' + w.type);
            });
            if (isHdr) {
                var nx = ys[starts[qi + 1]], nn = ys[starts[qi + 2]];
                if (nx && nx.length <= 3 && (!nn || (nn.length === 1 && nn[0].type === 'text-note')) && !nx.some(function (w) { return H5_OK.test(w.type); }))
                    ok(false, label + ' a header over one row of ' + nx.length + ' widgets');
            }
        });
        Object.keys(ys).forEach(function (y0) {
            var hs = {}; ys[y0].forEach(function (w) { if (w.type !== 'text-note') hs[w.h] = 1; });
            var k = Object.keys(hs).map(Number);
            ok(!(k.some(function (h) { return h >= 5; }) && k.some(function (h) { return h <= 3; })), label + ' h5+ mixed with h3 in row ' + y0);
        });
        var hdr = R.main.filter(function (w) { return w.type === 'text-note' && w.h === 1; }).length;
        ok(hdr * 6 <= rowsEnd - hdr + 6, label + ' header ratio ' + hdr + ' headers over ' + (rowsEnd - hdr) + ' rows');
        checked++;
    }
    fxs.forEach(function (fx) {
        TPLS.forEach(function (t) {
            ['dense', 'comfortable'].forEach(function (d) {
                ['off', 'auto', 'all'].forEach(function (rp) {
                    var f = FIXTURES[fx], res = P.generate({ plans: f.plans, devices: JSON.parse(JSON.stringify(f.devices)), scenes: f.scenes || [], registry: REG, cameras: f.cameras, forecastLocation: f.forecastLocation, isAdmin: f.isAdmin, energySettings: fx === 'ownerish' ? ES_L : f.energySettings },
                                           { template: t, density: d, roomPanel: rp });
                    lint(res, fx + '/' + t + '/' + d + '/' + rp, t, true);
                });
            });
        });
    });
    ok(checked >= 200, 'layout lint ran: ' + checked);
    /* usage order: favourites, recent switching and timeouts spread over the fixtures; the same lints hold */
    var usageRuns = 0;
    fxs.forEach(function (fx) {
        TPLS.forEach(function (t) {
            ['dense', 'comfortable'].forEach(function (d) {
                var f = FIXTURES[fx], n = 0;
                var devs = JSON.parse(JSON.stringify(f.devices)).map(function (x) {
                    n++;
                    if (n % 3 === 0) x.Favorite = 1;
                    if (n % 7 === 0) x.HaveTimeout = true;
                    x.LastUpdate = '2026-12-0' + (1 + n % 6) + ' 1' + (n % 10) + ':00:00';
                    return x;
                });
                var res = P.generate({ plans: f.plans, devices: devs, scenes: f.scenes || [], registry: REG, cameras: f.cameras, forecastLocation: f.forecastLocation, isAdmin: f.isAdmin, energySettings: fx === 'ownerish' ? ES_L : f.energySettings },
                                     { template: t, density: d, order: 'usage' });
                lint(res, 'usage ' + fx + '/' + t + '/' + d, t, 'fuzz');
                usageRuns++;
            });
        });
    });
    ok(usageRuns === 80, 'usage-mode lint ran: ' + usageRuns);
    /* dense is never taller than comfortable for the same input (template x fixture x panel mode) */
    /* a header names every section under it: its " \u00b7 " parts include the title of each of the (up to three) sections it covers; a part may name a section that kept no
       widget (all of its devices went to the panel or were skipped), but never fewer titles than the sections it covers */
    var hdrBad = [];
    function headersNamed(res, label) {
        var T = res.sections.map(function (x) { return x.title; });
        res.layout.widgets.filter(function (w) { return w.type === 'text-note' && w.h === 1; }).forEach(function (w) {
            var h = res.labels[w.id], parts = h.split(' \u00b7 '), found = false;
            for (var i = 0; i < T.length && !found; i++) for (var j = i; j < Math.min(T.length, i + 3) && !found; j++) {
                var names = T.slice(i, j + 1).map(function (n) { return n.slice(0, 80); });
                if (names.every(function (n) { return h.indexOf(n) >= 0; }) && parts.length >= names.length) found = true;
            }
            if (!found) hdrBad.push(label + ': "' + h + '" does not name the sections under it (' + T.join(', ') + ')');
        });
    }
    var tallDense = [];
    fxs.forEach(function (fx) {
        TPLS.forEach(function (t) {
            ['off', 'auto', 'all'].forEach(function (rp) {
                var h = {};
                ['dense', 'comfortable'].forEach(function (d) {
                    var f = FIXTURES[fx], res = P.generate({ plans: f.plans, devices: JSON.parse(JSON.stringify(f.devices)), scenes: f.scenes || [], registry: REG, cameras: f.cameras, forecastLocation: f.forecastLocation, isAdmin: f.isAdmin, energySettings: fx === 'ownerish' ? ES_L : undefined },
                                           { template: t, density: d, roomPanel: rp });
                    h[d] = res.layout.widgets.reduce(function (m, w) { return Math.max(m, w.y + w.h); }, 0);
                    headersNamed(res, fx + '/' + t + '/' + d + '/' + rp);
                });
                if (h.dense > h.comfortable) tallDense.push(fx + '/' + t + '/' + rp + ': dense ' + h.dense + ' > comfortable ' + h.comfortable);
            });
        });
    });
    eq(tallDense, [], 'dense rows <= comfortable rows');
    eq(hdrBad, [], 'every header names the sections under it');
    eq(gaps, [], 'no row leaves 6 columns empty');
    eq(exempt, GAP_ALLOW, 'every allowed signature is used exactly as often as recorded (a fix must lower the record)');
    ok(exemptTotal <= GAP_ALLOW_TOTAL, 'exempted rows: ' + exemptTotal);
    /* scenes before sensors: in the lights and overview templates every scene tile is above every device tile and room (the hero row of the overview aside),
       with the panel off and on; a scene that would lead the page is never pushed below a device */
    ['house', 'big', 'mixed', 'outdoor'].forEach(function (fx) {
        ['lights', 'overview'].forEach(function (t) {
            ['off', 'auto'].forEach(function (rp) {
                var f = FIXTURES[fx], res = P.generate({ plans: f.plans, devices: JSON.parse(JSON.stringify(f.devices)), scenes: f.scenes || [], registry: REG }, { template: t, roomPanel: rp });
                var sc = res.layout.widgets.filter(function (w) { return w.type === 'dz-scene'; });
                var dv = res.layout.widgets.filter(function (w) { return (w.type === 'dz-device' || w.type === 'dz-room') && res.bands[w.id] !== 'hero' && res.bands[w.id] !== 'panel'; });
                if (sc.length && dv.length) ok(Math.max.apply(null, sc.map(function (w) { return w.y; })) <= Math.min.apply(null, dv.map(function (w) { return w.y; })), fx + ' ' + t + ' ' + rp + ': scenes come first');
                scenesChecked += sc.length && dv.length ? 1 : 0;
            });
        });
    });
    ok(scenesChecked >= 8, 'scenes-first ran: ' + scenesChecked);
    /* fuzz (xorshift32, fixed seed): random device counts in random rooms keep the invariants and the lint */
    var seed = 2463534242;
    function rnd(n) { seed ^= seed << 13; seed >>>= 0; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; return seed % n; }
    /* devices of every kind the templates look at: switches and dimmers, temperature, kWh, P1 energy and gas, text; and scenes */
    function fuzzDev(i, room) {
        var k = rnd(10), id = 5000 + i;
        if (k < 4) return dev(id, 'Fz ' + i, 'Light/Switch', 'Switch', rnd(2) ? 'Dimmer' : 'On/Off', [room]);
        if (k < 6) return dev(id, 'Fz temp ' + i, 'Temp', 'x', null, [room]);
        if (k === 6) return dev(id, 'Fz kWh ' + i, 'General', 'kWh', 'Energy', [room], { SwitchTypeVal: 0, CounterToday: (1 + rnd(5)) + ' kWh' });
        if (k === 7) return dev(id, 'Fz P1 ' + i, 'P1 Smart Meter', rnd(2) ? 'Energy' : 'Gas', null, [room]);
        if (k === 8) return dev(id, 'Fz text ' + i, 'General', 'Text', null, [room]);
        return dev(id, 'Fz sensor ' + i, 'Light/Switch', 'Switch', 'Contact', [room]);
    }
    var fuzzTpls = ['lights', 'overview', 'insights', 'temperature', 'energy', 'weather', 'system', 'wallpanel'], fuzzRuns = 0;
    for (var it = 0; it < 120; it++) {
        var devs = [], nn = 1 + rnd(40), scn = [];
        for (var i = 0; i < nn; i++) devs.push(fuzzDev(i, [2, 3, 4][rnd(3)]));
        for (var si = rnd(5); si > 0; si--) scn.push({ idx: String(700 + si), Name: 'Fz scene ' + si, Type: 'Scene' });
        var tplF = fuzzTpls[rnd(fuzzTpls.length)], denF = ['dense', 'comfortable'][rnd(2)], rpF = ['off', 'auto'][rnd(2)];
        var inF = { plans: PLANS, devices: devs, scenes: scn, registry: REG }, oF = { template: tplF, density: denF, roomPanel: rpF };
        var rf = P.generate(inF, oF);
        eq(P.generate(inF, oF), rf, 'fuzz ' + it + ' is deterministic (two runs deep-equal)');
        invariants(rf, REG, { cap: 48 }, 'fuzz ' + it + ' ' + tplF + ' ' + denF);
        lint(rf, 'fuzz ' + it + ' ' + nn + ' ' + tplF + ' ' + denF + ' ' + rpF, tplF, 'fuzz');
        fuzzRuns++;
    }
    ok(fuzzRuns === 120);
    eq(gaps, [], 'fuzz: no row leaves 6 columns empty');
})();

/* ── Custom mode ──────────────────────────────────────────────────── */
(function () {
    var F = P.DD_FILTER, SPECS = P.WIDGET_SPECS;
    function cd(fx, extra) { return Object.assign({ plans: fx.plans, devices: JSON.parse(JSON.stringify(fx.devices)), scenes: fx.scenes || [], registry: REG }, extraOf(fx), extra || {}); }
    function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
    function sel(specs) { return P.normaliseSelection({ template: '', specs: specs }); }
    function of(r, t) { return r.layout.widgets.filter(function (w) { return w.type === t; }); }
    var BASE = { density: 'dense', headers: true, roomPanel: 'auto', cap: 48 };
    function build(fx, specs, o, extra) { return P.buildCustom(cd(fx, extra), sel(specs), Object.assign({}, BASE, o || {})); }

    /* the goal, the steps */
    eq(P.GOALS[P.GOALS.length - 1].id, 'custom');
    eq(P.stepsFor('custom'), ['goal', 'widgets', 'devices', 'options', 'preview', 'save']);
    eq(P.stepsFor('overview'), ['goal', 'rooms', 'options', 'preview', 'save']);
    eq(P.stepsFor('climate'), P.stepsFor('temperature'));
    P.stepsFor('custom').concat(P.stepsFor('energy')).forEach(function (id) { ok(P.STEP_DEF[id] && P.STEP_DEF[id].label && P.STEP_DEF[id].icon, 'step ' + id); });
    eq(P.defaultName('custom', []), 'Nightglass – Custom');
    ok(/Nothing to place yet/.test(P.emptyText('custom')));
    eq(P.defOf('custom').custom, 1);
    ok(P.goalAvailable('custom', cd(FIXTURES.empty)) === null, 'custom is never off');
    ok(P.goalCardsMarkup('custom', cd(FIXTURES.empty), win.ngEsc).indexOf('data-k="goal-custom"') >= 0);

    /* the specs */
    var modes = {};
    SPECS.forEach(function (s) {
        var m = P.instanceMode(s); modes[s.type] = m;
        ok(/^(each|one|slots)$/.test(m), s.type + ' mode');
        if (s.slots) s.slots.forEach(function (sl) { ok(F[sl.filter], s.type + ' slot filter'); ok(typeof sl.key === 'string' && sl.label, s.type + ' slot key'); });
        if (!s.custom) ok(['text-note', 'energy-dashboard', 'self-sufficiency', 'battery-status', 'energy-weather'].indexOf(s.type) >= 0, s.type + ' is not offered');
    });
    eq([modes['dz-device'], modes['dz-room'], modes['weather'], modes['combo-thermostat'], modes['quick-actions'], modes['custom-chart'], modes['clock'], modes['google-calendar']], ['each', 'each', 'slots', 'slots', 'one', 'one', 'one', 'one']);
    eq(P.instanceMode(null), 'none');
    eq(SPECS.filter(function (s) { return s.type === 'dz-room'; })[0].build(['7'], {}), { planIdx: '7' });
    eq(SPECS.filter(function (s) { return s.type === 'dz-room'; })[0].build([], { planIdx: 3 }), { planIdx: '3' });

    /* stripPickKeys, normaliseSelection */
    /* the explicit per-type allowlist: every spec has a known type, nothing leaks, pick keys are never settings, ranges survive as a clean deep copy */
    Object.keys(P.CONFIG_KEYS).forEach(function (t) { ok(SPECS.some(function (s) { return s.type === t; }), 'CONFIG_KEYS names a real type ' + t); P.CONFIG_KEYS[t].forEach(function (k) { ok(!P.PICK_KEY_RE.test(k), 'a setting key is not a pick key: ' + t + '.' + k); }); });
    var gcfg = { min: 0, max: 100, unit: '%', ranges: [{ from: 0, to: 20, color: '#df2d3a' }, { from: 20, to: 'x', color: 'red', evil: { a: 1 } }, 5, null], constructor: 'x', deviceIdx: '9', layout: true };
    var gsel = P.normaliseSelection({ specs: [{ type: 'gauge', picks: ['1'], config: gcfg }, { type: 'dz-room', picks: ['1'], config: { layout: true, showTabs: true } }, { type: 'url', config: {} }] });
    eq(gsel.specs[0].config, { min: 0, max: 100, unit: '%', ranges: [{ from: 0, to: 20, color: '#df2d3a' }, { from: 20 }] });
    ok(gsel.specs[0].config.ranges !== gcfg.ranges && gsel.specs[0].config.ranges[0] !== gcfg.ranges[0], 'ranges are a deep copy');
    eq(gsel.specs[1].config, { showTabs: true }, 'layout is not a setting (PICK_KEY_RE strips it)');
    eq(P.stripPickKeys({ deviceIdx: '1', layout: true, devices: [], actions: [], device3: 'x', metric2: 'te', title: 'T', range: 'month', planIdx: '1', tempIdx: '2' }), { title: 'T', range: 'month' });
    eq(P.normaliseSelection(null), { template: '', specs: [] });
    eq(P.normaliseSelection('x'), { template: '', specs: [] });
    var dirty = { template: 'energy', specs: [
        { type: 'dz-device', picks: ['1', 1, '1', 'x', '2;3', '', null, {}, ' 4'], config: { compact: true, f: function () {}, o: { a: 1 }, deviceIdx: '9', nan: NaN, title: 'dropped: not a dz-device key' } },
        { type: 'text-note', picks: ['1'], config: {} }, { type: 'nope', picks: [] }, null, 5, { type: 'hasOwnProperty' },
        { type: 'quick-actions', picks: [{ kind: 'scene', idx: '5', label: 'S' }, { kind: 'bogus', idx: '6' }, { kind: 'switch', idx: 'x' }, { kind: 'scene', idx: '5', label: 'dup' }, '7'] },
        { type: 'weather', picks: ['1', '', '3', '4', '5'] }, { type: 'clock', picks: ['1'], config: { __proto__: { x: 1 } } }
    ] };
    var ns = P.normaliseSelection(dirty);
    eq(ns.template, 'energy');
    eq(ns.specs.map(function (e) { return e.type; }), ['dz-device', 'quick-actions', 'weather', 'clock']);
    eq(ns.specs[0].picks, ['1'], 'bad idx and duplicates dropped');
    eq(ns.specs[0].config, { compact: true }, 'only the keys of the type, primitives, no pick keys');
    var gc = P.normaliseSelection({ specs: [{ type: 'gauge', picks: ['1'], config: { title: new Array(300).join('x'), min: 1, showGraph: true, f: function () {}, nan: NaN, deviceIdx: '9' } }] }).specs[0].config;
    eq(gc.title.length, 200); eq(gc.min, 1); ok(!('f' in gc) && !('nan' in gc) && !('deviceIdx' in gc), 'gauge: primitives only');
    eq(ns.specs[1].picks.map(function (p) { return p.idx; }), ['5']);
    eq(ns.specs[2].picks, ['1', '', '3']);
    eq(ns.specs[3].picks, [], 'a widget with nothing to pick has no picks');
    eq(P.normaliseSelection(ns), ns, 'idempotent');
    eq(P.normaliseSelection({ template: 'custom', specs: [] }).template, '');
    var many = []; for (var mi = 0; mi < 100; mi++) many.push({ type: 'clock' });
    eq(P.normaliseSelection({ specs: many }).specs.length, 64);
    var pk = []; for (mi = 0; mi < 300; mi++) pk.push(String(mi));
    eq(P.normaliseSelection({ specs: [{ type: 'dz-device', picks: pk }] }).specs[0].picks.length, 200);
    eq(P.customWidgetCount(P.normaliseSelection({ specs: [{ type: 'dz-device', picks: ['1', '2', '3'] }, { type: 'clock' }, { type: 'dz-scene', picks: [] }, { type: 'weather', picks: ['1'] }] })), 3 + 1 + 1 + 1);
    eq(P.customWidgetCount(null), 0);

    /* selection edits */
    var s0 = sel([]), s1 = P.selectionToggleType(s0, 'clock', true);
    eq(s1.specs.map(function (e) { return e.type; }), ['clock']);
    eq(P.selectionToggleType(s1, 'clock', true), s1);
    eq(P.selectionToggleType(s1, 'clock', false).specs, []);
    var s2 = P.selectionToggleType(s0, 'dz-device', true);
    s2 = P.selectionTogglePick(s2, 0, '5', true); s2 = P.selectionTogglePick(s2, 0, '6', true);
    eq(s2.specs[0].picks, ['5', '6']);
    eq(P.selectionTogglePick(s2, 0, '5', false).specs[0].picks, ['6']);
    var s3 = P.selectionToggleType(s0, 'custom-chart', true);
    for (mi = 1; mi <= 12; mi++) s3 = P.selectionTogglePick(s3, 0, String(mi), true);
    eq(s3.specs[0].picks.length, 10, 'an aggregate stops at its limit');
    var s4 = P.selectionSetSlot(P.selectionToggleType(s0, 'weather', true), 0, 2, '8');
    eq(s4.specs[0].picks, ['', '', '8']);
    eq(P.selectionSetSlot(s4, 0, 5, '1'), s4, 'no such slot');

    /* availability */
    var OXd = cd(FIXTURES.outdoor);
    eq(P.customAvailable('clock', OXd), null);
    ok(/Not available/.test(P.customAvailable('clock', cd(FIXTURES.outdoor, { registry: registryOf({}, ['clock']) }))));
    ok(/Not available/.test(P.customAvailable('nope', OXd)));
    ok(/location/.test(P.customAvailable('weather-forecast', Object.assign({}, OXd, { forecastLocation: false }))));
    ok(/location/.test(P.customAvailable('sun-info', Object.assign({}, OXd, { forecastLocation: null }))));
    eq(P.customAvailable('moon-phase', Object.assign({}, OXd, { forecastLocation: true })), null);
    ok(/admin/.test(P.customAvailable('domoticz-log', Object.assign({}, OXd, { isAdmin: false }))));
    eq(P.customAvailable('domoticz-log', Object.assign({}, OXd, { isAdmin: true })), null);
    ok(/camera/i.test(P.customAvailable('camera-feed', Object.assign({}, OXd, { cameras: [] }))));

    /* candidates */
    var CX = cd(FIXTURES.mixed), cands = P.customCandidates(CX, 'dz-device');
    ok(cands.length >= 10 && cands.every(function (c) { return c.idx && c.name && c.kind === 'device' && c.key === c.idx; }), 'devices');
    eq(cands.map(function (c) { return c.name; }), cands.map(function (c) { return c.name; }).slice().sort(function (a, b) { return a.localeCompare(b); }), 'sorted by name');
    eq(P.customCandidates(CX, 'dz-device'), cands); ok(P.customCandidates(CX, 'dz-device') === cands, 'memoised on the data');
    ok(!P.customCandidates(cd(FIXTURES.mixed), 'dz-device').some(function (c) { return /Hidden|^\$/.test(c.name); }), 'no hidden device');
    eq(P.customCandidates(CX, 'temperature-graph').map(function (c) { return c.idx; }).every(function (i) { return F.temp(CX.devices.filter(function (d) { return d.idx === i; })[0]); }), true);
    eq(P.customCandidates(CX, 'nope'), []);
    var withScenes = cd(FIXTURES.big);
    eq(P.customCandidates(withScenes, 'dz-scene').map(function (c) { return c.kind; }).filter(function (k, i, a) { return a.indexOf(k) === i; }), ['scene']);
    var qa = P.customCandidates(withScenes, 'quick-actions');
    ok(qa.some(function (c) { return c.kind === 'scene'; }) && qa.some(function (c) { return c.kind === 'switch'; }), 'actions: scenes and switches');
    ok(qa.every(function (c) { return c.key === c.kind + ':' + c.idx; }));
    eq(P.customCandidates(OXd, 'camera-feed').length, P.camerasUsable(OXd.cameras).length);
    eq(P.customCandidates(cd(FIXTURES.mixed), 'dz-room').map(function (c) { return c.name; }).sort(), ['Buiten', 'Kitchen', 'Living']);
    eq(P.customCandidates(CX, 'weather', 0).every(function (c) { return F.temp(CX.devices.filter(function (d) { return d.idx === c.idx; })[0]); }), true);

    /* filterCandidates */
    var L = [{ idx: '1', key: '1', name: 'Alpha lamp', room: 'Living' }, { idx: '2', key: '2', name: 'beta', room: 'Kitchen' }, { idx: '3', key: '3', name: 'Gamma', room: 'LIVING room' }];
    eq(P.filterCandidates(L, '', [], 50), { items: L, total: 3 });
    eq(P.filterCandidates(L, 'LIV', [], 50).items.map(function (c) { return c.idx; }), ['1', '3']);
    eq(P.filterCandidates(L, 'BETA', [], 50).items.map(function (c) { return c.idx; }), ['2']);
    eq(P.filterCandidates(L, '', ['3'], 50).items.map(function (c) { return c.idx; }), ['3', '1', '2'], 'picked first');
    eq(P.filterCandidates(L, '', [], 2), { items: L.slice(0, 2), total: 3 });
    eq(P.filterCandidates(L, 'zzz', [], 5), { items: [], total: 0 });
    eq(P.filterCandidates(null, null, null, 5), { items: [], total: 0 });

    /* a preset read back and placed again (every template, every fixture) */
    function multiset(r, d) {
        var out = [];
        r.layout.widgets.forEach(function (w) {
            if (w.type === 'text-note') return;
            var c = w.config || {}, k = [w.type], sp = SPECS.filter(function (x) { return x.type === w.type; })[0];
            /* a template may guess a device the Dynamic Dashboard picker would not offer (a gas meter with no SwitchTypeVal): Custom refuses those */
            if (d && sp && sp.filter && sp.needs === 'device' && c.deviceIdx != null && !F[sp.filter](d.devices.filter(function (x) { return String(x.idx) === String(c.deviceIdx); })[0])) return;
            ['deviceIdx', 'sceneIdx', 'planIdx', 'cameraIdx', 'tempDeviceIdx', 'setpointDeviceIdx', 'tempIdx', 'windIdx', 'baroIdx'].forEach(function (key) { if (c[key] != null) k.push(key + '=' + c[key]); });
            (c.devices || []).forEach(function (d) { k.push('d=' + d.idx); });
            (c.actions || []).forEach(function (a) { k.push('a=' + a.type + a.idx); });
            for (var i = 1; i <= 10; i++) if (c['device' + i] != null) k.push('c' + i + '=' + c['device' + i]);
            /* every other config key too (settings, ranges, compact), not only the picks */
            /* (false and '' are the same as absent: a spec's build writes its defaults, a template leaves them out; the Options period drives chartType / range / days, a title is made from the device name: neither is a setting to keep) */
            var drv = Object.keys(P.periodCfg(w.type, P.DEFAULT_PERIOD)).concat(['title', 'label']);
            Object.keys(c).sort().forEach(function (key) { if (!P.PICK_KEY_RE.test(key) && drv.indexOf(key) < 0 && c[key] !== false && c[key] !== '') k.push(key + '=' + JSON.stringify(c[key])); });
            out.push(k.join('|'));
        });
        return out.sort();
    }
    var rt = 0;
    Object.keys(FIXTURES).forEach(function (fx) {
        ALL.forEach(function (t) {
            [{}, { density: 'comfortable' }].forEach(function (oo) {
                var d = cd(FIXTURES[fx], { forecastLocation: true, isAdmin: true }), o = Object.assign({ cap: 48, headers: true }, oo), orig = P.generate(d, Object.assign({ template: t }, o));
                var s = P.selectionFromResult(orig, t), again = P.buildCustom(d, s, Object.assign({}, o));
                var left = orig.layout.widgets.filter(function (w) { return w.type !== 'text-note'; }).length, lab = fx + '/' + t + '/' + JSON.stringify(oo);
                if (left >= 48) return;
                /* a template can place a widget Custom does not take (an energy widget that is not offered): those come through the selection too */
                eq(multiset(again, d), multiset(orig, d), 'round trip ' + lab);
                invariants(again, REG, { cap: 48 }, 'custom round trip ' + lab);
                rt++;
            });
        });
    });
    ok(rt > 40, 'round trips ran: ' + rt);
    /* the phone target: the same round trip, and the widgets built from the selection are the ones the template placed */
    var rtp = 0;
    ['mixed', 'big', 'house'].forEach(function (fx) {
        ALL.forEach(function (t) {
            if (t === 'wallpanel') return;
            var d = cd(FIXTURES[fx], { forecastLocation: true, isAdmin: true }), o = { cap: 48, headers: true, target: 'phone' }, orig = P.generate(d, Object.assign({ template: t }, o));
            var s = P.selectionFromResult(orig, t), again = P.buildCustom(d, s, Object.assign({}, o)), lab = fx + '/' + t;
            if (orig.layout.widgets.filter(function (w) { return w.type !== 'text-note'; }).length >= 48) return;
            eq(multiset(again, d), multiset(orig, d), 'phone round trip ' + lab);
            eq(again.layout.designWidth, 600, 'phone custom build carries designWidth ' + lab);
            invariants(again, REG, { cap: 48 }, 'phone custom round trip ' + lab);
            rtp++;
        });
    });
    ok(rtp > 10, 'phone round trips ran: ' + rtp);
    eq(P.selectionFromResult(null, 'overview'), { template: 'overview', specs: [] });
    eq(P.selectionFromResult({ layout: { widgets: [{ type: 'text-note', config: {} }, { type: 'nope', config: {} }] } }, 'x').specs, []);
    /* a title the user set on a gauge, a custom chart or a favourites list survives Start from; a title made from a device or room name does not */
    (function () {
        var r0 = { layout: { widgets: [
            { type: 'gauge', config: { deviceIdx: '9', title: 'Battery level', min: 0, max: 100, unit: '%' } },
            { type: 'custom-chart', config: { device1: '1', device2: '2', title: 'My overlay' } },
            { type: 'dz-favorites', config: { title: 'Quick picks', filter: '', showTabs: false } },
            { type: 'temperature-graph', config: { deviceIdx: '3', title: 'Living' } },
            { type: 'stat-counter', config: { deviceIdx: '4', label: 'Gas' } }] } };
        var sp = P.selectionFromResult(r0, 'overview').specs, by = {};
        sp.forEach(function (e) { by[e.type] = e; });
        eq([by.gauge.config.title, by['custom-chart'].config.title, by['dz-favorites'].config.title], ['Battery level', 'My overlay', 'Quick picks'], 'user titles survive');
        eq([by['temperature-graph'].config.title, by['stat-counter'].config.label], [undefined, undefined], 'titles made from names do not');
    })();
    /* several entries of one type (a tile and a compact pill) survive picking and the unticked-type stash */
    (function () {
        var two = P.normaliseSelection({ template: 'x', specs: [{ type: 'dz-device', picks: ['1', '2'], config: { compact: true } }, { type: 'dz-device', picks: ['3'], config: { compact: false } }, { type: 'clock', picks: [], config: {} }] });
        eq(two.specs.filter(function (e) { return e.type === 'dz-device'; }).length, 2, 'two device entries');
        var st = {}, off = P.selectionToggleType(two, 'dz-device', false, st), on = P.selectionToggleType(off, 'dz-device', true, st);
        eq(off.specs.map(function (e) { return e.type; }), ['clock'], 'unticked');
        eq(on.specs.filter(function (e) { return e.type === 'dz-device'; }).map(function (e) { return [e.picks, e.config.compact, e.uid]; }),
           two.specs.filter(function (e) { return e.type === 'dz-device'; }).map(function (e) { return [e.picks, e.config.compact, e.uid]; }), 'both entries come back with picks, settings and uids');
        var i2 = on.specs.findIndex(function (e) { return e.type === 'dz-device' && !e.config.compact; });
        var more = P.selectionTogglePick(on, i2, '7', true);
        eq(more.specs.filter(function (e) { return e.type === 'dz-device'; }).map(function (e) { return e.picks.join(); }).sort(), ['1,2', '3,7'], 'a pick lands on its own entry only');
    })();
    /* a gauge range keeps a short plain label */
    (function () {
        var g = P.selectionFromResult({ layout: { widgets: [{ type: 'gauge', config: { deviceIdx: '9', ranges: [{ from: 0, to: 20, color: '#df2d3a', label: '<b>Low</b>' }, { from: 20, to: 50, label: new Array(80).join('x') }] } }] } }, 'x').specs[0].config.ranges;
        ok(g[0].label.indexOf('<') < 0 && g[0].label.indexOf('>') < 0 && /Low/.test(g[0].label), 'label sanitised: ' + g[0].label);
        eq(g[1].label.length, 40, 'label capped at 40');
    })();

    /* placing */
    var M = FIXTURES.mixed, r1 = build(M, [{ type: 'dz-device', picks: ['1', '2', '999', '3'] }]);
    eq(of(r1, 'dz-device').map(function (w) { return w.config.deviceIdx; }).sort(), ['1', '2', '3'], 'the picks are placed (the bands order them: tiles before compact tiles)');
    eq(r1.skipped.filter(function (s) { return !s.part; }).map(function (s) { return [s.idx, s.reason]; }), [['999', 'Device not available (hidden, unused or removed)']]);
    eq(of(r1, 'text-note').length, 1, 'one header (Devices)');
    eq(of(build(M, [{ type: 'dz-device', picks: ['1', '2'] }], { headers: false }), 'text-note').length, 0);
    var hid = JSON.parse(JSON.stringify(M.devices)); hid[0].Used = 0; hid[1].PlanIDs = [9];
    var r2 = P.buildCustom(Object.assign(cd(M), { devices: hid }), sel([{ type: 'dz-device', picks: [hid[0].idx, hid[1].idx, hid[2].idx] }]), BASE);
    eq(of(r2, 'dz-device').length, 1, 'unused and hidden picks are not placed');
    eq(r2.skipped.length, 2, 'each reported once');
    eq(r2.skipped.map(function (s) { return s.reason; }), ['Device not available (hidden, unused or removed)', 'Device not available (hidden, unused or removed)']);
    var r3 = build(M, [{ type: 'temperature-graph', picks: ['1', '3'] }]);
    eq(r3.skipped.map(function (s) { return [s.idx, s.reason]; }), [['1', 'Not a Temperature graph device']]);
    eq(of(r3, 'temperature-graph').length, 1);
    var r4 = build(M, [{ type: 'dz-device', picks: [] }]);
    eq([r4.layout.widgets.length, r4.skipped.length, r4.skipped[0].reason], [0, 1, 'No device picked']);
    eq(build(M, []).layout.widgets, []);
    eq(P.resultEmpty(build(M, []), 'custom'), true);
    /* 20 devices all placed */
    var big = FIXTURES.big, ids = P.customCandidates(cd(big), 'dz-device').slice(0, 20).map(function (c) { return c.idx; });
    var rb = build(big, [{ type: 'dz-device', picks: ids }]);
    eq(of(rb, 'dz-device').map(function (w) { return w.config.deviceIdx; }).sort(), ids.slice().sort(), '20 picks, 20 widgets');
    eq(rb.skipped.length, 0); invariants(rb, REG, { cap: 48 }, '20 devices');
    ok(of(rb, 'text-note').length === 1, 'a header');
    /* one section without headers */
    var rb2 = build(big, [{ type: 'dz-device', picks: ids }, { type: 'clock' }, { type: 'system-status' }], { headers: false });
    eq(of(rb2, 'text-note').length, 0);
    var rb3 = build(big, [{ type: 'dz-device', picks: ids }, { type: 'clock' }, { type: 'system-status' }]);
    eq(of(rb3, 'text-note').length, 3, 'a header per category: devices, info, system');
    /* each pick is a widget of its own with the name; entry config wins */
    var rc = build(M, [{ type: 'gauge', picks: ['3'], config: { title: 'Mine', min: 5, max: 30 } }]);
    eq([of(rc, 'gauge')[0].config.title, of(rc, 'gauge')[0].config.min, of(rc, 'gauge')[0].config.max, of(rc, 'gauge')[0].config.deviceIdx], ['Mine', 5, 30, '3']);
    /* url and content widgets are empty, listed in the note */
    var ru = build(M, [{ type: 'google-calendar', config: { calendarUrl: 'https://x.test/c.ics' } }, { type: 'rss-feed' }, { type: 'html-widget' }, { type: 'iframe-embed' }, { type: 'image-widget' }]);
    ['google-calendar', 'rss-feed', 'html-widget', 'iframe-embed', 'image-widget'].forEach(function (t) { eq(of(ru, t).map(function (w) { return w.config; }), [{}], t + ' is placed empty'); });
    eq(ru.skipped.length, 0);
    var note = P.customNoteText(sel([{ type: 'google-calendar' }, { type: 'rss-feed' }]));
    ok(/Calendar, RSS feed are placed empty\. Set their address in the dashboard editor\./.test(note), note);
    ok(/^HTML is placed empty\. Set its content/.test(P.customNoteText(sel([{ type: 'html-widget' }]))));
    eq(P.customNoteText(sel([{ type: 'clock' }])), '');
    eq(P.customNoteText(null), '');
    /* period */
    ['day', 'week', 'month', 'year'].forEach(function (p) {
        var rp = build(FIXTURES.outdoor, [{ type: 'energy-chart', picks: [P.customCandidates(cd(FIXTURES.outdoor), 'energy-chart')[0].idx] }, { type: 'rain-chart', picks: [P.customCandidates(cd(FIXTURES.outdoor), 'rain-chart')[0].idx] },
            { type: 'wind-chart', picks: [P.customCandidates(cd(FIXTURES.outdoor), 'wind-chart')[0].idx] }, { type: 'temperature-graph', picks: [P.customCandidates(cd(FIXTURES.outdoor), 'temperature-graph')[0].idx] },
            { type: 'custom-chart', picks: [P.customCandidates(cd(FIXTURES.outdoor), 'custom-chart')[0].idx] }], { period: p });
        eq(of(rp, 'energy-chart')[0].config.chartType, P.PERIOD_MAP.energy[p][0]);
        eq(of(rp, 'rain-chart')[0].config.chartType, P.PERIOD_MAP.rain[p]);
        eq(of(rp, 'wind-chart')[0].config.chartType, P.PERIOD_MAP.wind[p]);
        eq(of(rp, 'temperature-graph')[0].config.chartType, P.PERIOD_MAP.temp[p]);
        eq(of(rp, 'custom-chart')[0].config.range, P.PERIOD_MAP.custom[p]);
    });
    var tg = P.customCandidates(cd(FIXTURES.outdoor), 'temperature-graph')[0].idx;
    eq(of(build(FIXTURES.outdoor, [{ type: 'temperature-graph', picks: [tg], config: { chartType: 'last_year' } }], { period: 'day' }), 'temperature-graph')[0].config.chartType, 'last_year', 'the entry config wins');
    eq(P.periodCfg('clock', 'day'), {});
    /* quick-actions */
    var sc6 = []; for (var si = 0; si < 6; si++) sc6.push({ idx: String(500 + si), Name: 'Scene ' + si, Type: 'Scene' });
    var qd = Object.assign({}, FIXTURES.mixed, { scenes: sc6 });
    var qacts = P.customCandidates(cd(qd), 'quick-actions').filter(function (c) { return c.kind === 'scene'; }).map(function (c) { return { kind: c.kind, idx: c.idx, label: c.name }; });
    eq(qacts.length, 6);
    var rq = build(qd, [{ type: 'quick-actions', picks: qacts }, { type: 'dz-device', picks: ['1', '2', '3', '4'] }]);
    var qw = of(rq, 'quick-actions')[0];
    ok(qw && qw.h >= P.actionsRows(6), 'actions block is as tall as its list: ' + (qw && qw.h));
    eq(qw.config.actions.length, 6); eq(rq.skipped.length, 0);
    invariants(rq, REG, { cap: 48 }, 'quick-actions');
    var rq2 = build(qd, [{ type: 'quick-actions', picks: qacts }]);
    ok(of(rq2, 'quick-actions')[0].h >= P.actionsRows(6), 'actions alone: a row of its own'); eq(of(rq2, 'quick-actions')[0].config.actions.length, 6);
    invariants(rq2, REG, { cap: 48 }, 'quick-actions alone');
    var rq3 = build(qd, [{ type: 'quick-actions', picks: qacts.slice(0, 2) }, { type: 'clock' }]);
    eq(of(rq3, 'quick-actions').length, 1); invariants(rq3, REG, { cap: 48 }, 'two actions');
    var rq4 = build(qd, [{ type: 'quick-actions', picks: [{ kind: 'scene', idx: '9999', label: 'gone' }] }]);
    eq(rq4.layout.widgets.length, 0); eq(rq4.skipped.length > 0, true);
    /* slots */
    var OXs = FIXTURES.outdoor, tmp = P.customCandidates(cd(OXs), 'weather', 0), wnd = P.customCandidates(cd(OXs), 'weather', 1), bar = P.customCandidates(cd(OXs), 'weather', 2);
    ok(tmp.length && wnd.length, 'outdoor has temp and wind');
    var rw = build(OXs, [{ type: 'weather', picks: [tmp[0].idx, wnd[0].idx, bar.length ? bar[0].idx : ''] }]);
    eq(of(rw, 'weather')[0].config.tempIdx, tmp[0].idx); eq(of(rw, 'weather')[0].config.windIdx, wnd[0].idx);
    var rw2 = build(OXs, [{ type: 'weather', picks: ['', wnd[0].idx] }]);
    eq(of(rw2, 'weather').length, 0); eq(rw2.skipped[0].reason, 'No temperature picked');
    var rw3 = build(OXs, [{ type: 'weather', picks: [tmp[0].idx, tmp[0].idx] }]);
    eq(of(rw3, 'weather').length, 1); eq(rw3.skipped.length, 1); eq(rw3.skipped[0].part, true); eq(rw3.skipped[0].reason, 'Not a wind device'); ok(!('windIdx' in of(rw3, 'weather')[0].config));
    var rw4 = build(OXs, [{ type: 'weather', picks: [] }]); eq(rw4.skipped.map(function (s) { return s.reason; }), ['No device picked']);
    var th = P.customCandidates(cd(FIXTURES.mixed), 'combo-thermostat', 1)[0], tt = P.customCandidates(cd(FIXTURES.mixed), 'combo-thermostat', 0)[0];
    var rt2 = build(FIXTURES.mixed, [{ type: 'combo-thermostat', picks: [tt.idx, th.idx] }]);
    eq(of(rt2, 'combo-thermostat')[0].config, { tempDeviceIdx: tt.idx, setpointDeviceIdx: th.idx });
    eq(build(FIXTURES.mixed, [{ type: 'combo-thermostat', picks: [tt.idx] }]).skipped[0].reason, 'No setpoint picked');
    /* a type the registry does not know is reported */
    var rn = P.buildCustom(cd(M, { registry: registryOf({}, ['gauge']) }), sel([{ type: 'gauge', picks: ['3'] }, { type: 'dz-device', picks: ['1'] }]), BASE);
    eq(of(rn, 'gauge').length, 0); ok(rn.skipped.some(function (s) { return /not available/.test(s.reason); }));
    /* forecast and log without their context */
    var rf = P.buildCustom(cd(M, { forecastLocation: false, isAdmin: false }), sel([{ type: 'weather-forecast' }, { type: 'domoticz-log' }, { type: 'clock' }]), BASE);
    eq(rf.layout.widgets.filter(function (w) { return w.type !== 'text-note'; }).map(function (w) { return w.type; }), ['clock']);
    eq(rf.skipped.map(function (s) { return s.reason; }).sort(), ['Needs a location set in Domoticz', 'Needs an admin account']);
    /* rooms */
    var rm = FIXTURES.house, rcs = P.customCandidates(cd(rm), 'dz-room'), rids = rcs.map(function (c) { return c.idx; });
    ok(rids.length >= 2, 'the house has rooms');
    var devPicks = P.customCandidates(cd(rm), 'dz-device').slice(0, 12).map(function (c) { return c.idx; });
    var rr = build(rm, [{ type: 'dz-device', picks: devPicks }, { type: 'dz-room', picks: rids }], { roomPanel: 'all' });
    eq(of(rr, 'dz-room').map(function (w) { return w.config.planIdx; }).sort(), rids.slice().sort());
    eq(rr.panel ? rr.panel.ids.length : -1, rids.length, 'panel ids equal the rooms'); invariants(rr, REG, { cap: 48 }, 'rooms all');
    var rr2 = build(rm, [{ type: 'dz-device', picks: devPicks }, { type: 'dz-room', picks: rids }], { roomPanel: 'off' });
    eq(of(rr2, 'dz-room').length, rids.length); eq(rr2.panel, null); invariants(rr2, REG, { cap: 48 }, 'rooms off');
    eq(build(rm, [{ type: 'dz-room', picks: ['9999'] }]).skipped[0].reason, 'Room not available');
    /* the cap */
    var rcap = build(big, [{ type: 'dz-device', picks: P.customCandidates(cd(big), 'dz-device').slice(0, 60).map(function (c) { return c.idx; }) }], { cap: 24 });
    eq(rcap.layout.widgets.filter(function (w) { return w.type !== 'text-note'; }).length + rcap.skipped.length, 60, 'placed and not placed make up the picks');
    ok(rcap.layout.widgets.length <= 24 && rcap.skipped.every(function (s) { return /Over the widget limit \(24\)/.test(s.reason); }));
    /* the model is not changed */
    var frozen = sel([{ type: 'dz-device', picks: ['1', '2'], config: { title: 'x' } }]), before = JSON.stringify(frozen);
    P.buildCustom(cd(M), frozen, BASE); eq(JSON.stringify(frozen), before, 'buildCustom leaves the selection alone');
    /* determinism */
    eq(build(M, [{ type: 'dz-device', picks: ['1', '2', '3'] }]), build(M, [{ type: 'dz-device', picks: ['1', '2', '3'] }]));
    /* the template goals ignore a selection */
    eq(P.generate(cd(M), { template: 'overview', selection: sel([{ type: 'clock' }]) }), P.generate(cd(M), { template: 'overview' }));
    eq(P.genKeyOf({ a: 1 }, sel([])), P.genKeyOf({ a: 1 }, sel([]))); ok(P.genKeyOf({ a: 1 }, sel([])) !== P.genKeyOf({ a: 2 }, sel([])));
    ok(P.genKeyOf({ a: 1 }, sel([])) !== P.genKeyOf({ a: 1 }, sel([{ type: 'clock' }])));

    /* random selections over every fixture and option: nothing outside the picks is placed, every pick is placed or reported */
    function pickIdxs(p) { return typeof p === 'object' ? p.idx : p; }
    function refsOf(w) {
        var c = w.config || {}, out = [];
        ['deviceIdx', 'sceneIdx', 'planIdx', 'cameraIdx', 'tempDeviceIdx', 'setpointDeviceIdx', 'tempIdx', 'windIdx', 'baroIdx'].forEach(function (k) { if (c[k] != null && c[k] !== '') out.push(String(c[k])); });
        (c.devices || []).forEach(function (d) { out.push(String(d.idx)); });
        (c.actions || []).forEach(function (a) { out.push(String(a.idx)); });
        for (var i = 1; i <= 10; i++) if (c['device' + i] != null) out.push(String(c['device' + i]));
        return out;
    }
    var runs = 0, placedTotal = 0, rnd = mulberry32(20240607);
    function pickN(list, n) { var l = list.slice(), out = []; while (l.length && out.length < n) out.push(l.splice(Math.floor(rnd() * l.length), 1)[0]); return out; }
    var OPTS = [{ density: 'dense' }, { density: 'comfortable' }, { headers: false }, { roomPanel: 'off' }, { roomPanel: 'all' }, { roomPanel: 'auto', cap: 24 }, { cap: 48, density: 'comfortable', headers: false }];
    Object.keys(FIXTURES).forEach(function (fx) {
        var d = cd(FIXTURES[fx], { forecastLocation: true, isAdmin: true });
        if (!d.cameras) d.cameras = [{ idx: 1, Name: 'Door', Enabled: 'true', ImageURL: 'x' }];
        var offered = SPECS.filter(function (s) { return s.custom; });
        for (var run = 0; run < 14; run++) {
            var o = Object.assign({}, BASE, OPTS[run % OPTS.length]), specs = [];
            pickN(offered, 2 + Math.floor(rnd() * 9)).forEach(function (s) {
                var cdl, picks = [];
                if (s.slots) { picks = s.slots.map(function (sl, j) { var c = P.customCandidates(d, s.type, j); return c.length && rnd() < 0.8 ? c[Math.floor(rnd() * c.length)].idx : ''; }); }
                else if (P.instanceMode(s) === 'each' || s.needs === 'devices' || s.needs === 'actions') {
                    cdl = P.customCandidates(d, s.type);
                    var n = P.instanceMode(s) === 'each' ? Math.floor(rnd() * 5) : Math.floor(rnd() * 6);
                    picks = pickN(cdl, n).map(function (c) { return s.needs === 'actions' ? { kind: c.kind, idx: c.idx, label: c.name } : c.idx; });
                    if (rnd() < 0.2) picks.push('99999');
                }
                specs.push({ type: s.type, picks: picks, config: {} });
            });
            var sl = sel(specs), res = P.buildCustom(d, sl, o), lab = 'custom ' + fx + ' ' + run + ' ' + JSON.stringify(o);
            invariants(res, REG, o, lab);
            var picked = {};
            sl.specs.forEach(function (e) { e.picks.forEach(function (p) { if (p !== '') picked[pickIdxs(p)] = 1; }); });
            res.layout.widgets.forEach(function (w) {
                refsOf(w).forEach(function (r) { ok(picked[r], lab + ' ' + w.type + ' references the unselected ' + r); });
                var s = P.WIDGET_SPECS.filter(function (x) { return x.type === w.type; })[0];
                if (s && s.filter && s.needs === 'device' && w.config.deviceIdx) ok(F[s.filter](d.devices.filter(function (x) { return String(x.idx) === w.config.deviceIdx; })[0]), lab + ' ' + w.type + ' passes its filter');
            });
            var placed = res.layout.widgets.filter(function (w) { return w.type !== 'text-note'; }).length, own = res.skipped.filter(function (s) { return !s.part; }).length;
            eq(placed + own, P.customWidgetCount(sl), lab + ' placed plus not placed is what was asked');
            /* a device picked for an each type is placed once per pick or reported */
            sl.specs.forEach(function (e) {
                if (P.instanceMode(P.WIDGET_SPECS.filter(function (x) { return x.type === e.type; })[0]) !== 'each') return;
                e.picks.forEach(function (p) {
                    var n1 = res.layout.widgets.filter(function (w) { return w.type === e.type && refsOf(w).indexOf(p) >= 0; }).length;
                    var n2 = res.skipped.filter(function (s) { return s.idx === p; }).length;
                    ok(n1 + n2 >= 1 && n1 <= sl.specs.filter(function (z) { return z.type === e.type; }).length, lab + ' ' + e.type + ' pick ' + p + ' placed ' + n1 + ' reported ' + n2);
                });
            });
            runs++; placedTotal += placed;
        }
    });
    ok(runs >= 100 && placedTotal > 300, 'random runs: ' + runs + ' placed ' + placedTotal);
})();

/* ── Custom mode markup ── */
(function () {
    var esc = win.ngEsc;
    function cd(fx, extra) { return Object.assign({ plans: fx.plans, devices: JSON.parse(JSON.stringify(fx.devices)), scenes: fx.scenes || [], registry: REG }, extraOf(fx), extra || {}); }
    /* ui is written by spec index here; the list state is kept by the entry's uid, so the keys are mapped */
    function st(specs, template, prev, ui) {
        var selection = P.normaliseSelection({ template: template || '', specs: specs }), u = { q: {}, more: {}, base: {} };
        ['q', 'more', 'base'].forEach(function (f) {
            Object.keys((ui && ui[f]) || {}).forEach(function (k) { u[f][selection.specs[+k] ? P.entryKey(selection.specs[+k], +k) : k] = ui[f][k]; });
        });
        return { custom: { selection: selection, prev: prev || null, ui: u } };
    }
    function keys(h) { var m = h.match(/data-k="[^"]*"/g) || []; return m; }
    function unique(h, label) { var k = keys(h); eq(k.length, k.filter(function (x, i) { return k.indexOf(x) === i; }).length, label + ' unique data-k'); }
    function labelled(h, label) {
        var inputs = h.match(/<input [^>]*>/g) || [];
        inputs.forEach(function (i) {
            if (/type="checkbox"/.test(i)) { var at = h.indexOf(i); ok(/<label[^>]*>$/.test(h.slice(Math.max(0, at - 60), at).replace(/[\s\S]*(<label[^>]*>)$/, '$1')) || h.lastIndexOf('<label', at) > h.lastIndexOf('</label>', at), label + ' checkbox inside a label'); }
            else ok(/aria-label="/.test(i), label + ' input labelled');
        });
    }
    var D = cd(FIXTURES.mixed), W = P.widgetsStepMarkup(st([{ type: 'dz-device', picks: ['1', '2'] }, { type: 'clock' }]), D, esc);
    unique(W, 'widgets'); labelled(W, 'widgets');
    ok(/<fieldset class="dzw-wcat"><legend>Devices<\/legend>/.test(W), 'a fieldset per category');
    ok(/data-act="wtype" data-v="dz-device" data-k="w-dz-device" aria-describedby="dzw-wh-dz-device" checked/.test(W), 'checked and described');
    ok(/id="dzw-wh-dz-device">One per device · 2 picked</.test(W), 'the hint carries the count');
    ok(/aria-labelledby="dzw-from"/.test(W) && /data-k="from-empty"/.test(W) && /data-k="from-energy"/.test(W));
    ok(W.indexOf('wundo') < 0, 'no undo before a load');
    ok(W.indexOf('(from template)') < 0, 'energy widgets are not offered');
    ok(/Energy dashboard\(from template\)|Energy dashboard \(from template\)/.test(P.widgetsStepMarkup(st([{ type: 'energy-dashboard' }]), D, esc)), 'a preset type is shown while present');
    ok(P.widgetsStepMarkup(st([], '', sel0()), D, esc).indexOf('data-act="wundo"') >= 0, 'undo after a load');
    function sel0() { return { template: '', specs: [] }; }
    var off = P.widgetsStepMarkup(st([]), cd(FIXTURES.mixed, { forecastLocation: false, isAdmin: false, cameras: [] }), esc);
    ok(/data-k="w-weather-forecast"[^>]*disabled data-off="1"/.test(off), 'unavailable types are disabled with data-off');
    ok(/Needs a location set in Domoticz/.test(off) && /Needs an admin account/.test(off) && /No cameras found/.test(off), 'the reasons are visible');
    unique(off, 'widgets off');
    var weatherOnly = P.widgetsStepMarkup(st([], 'energy'), cd(FIXTURES.empty), esc);
    ok(/data-act="wfrom" data-v="weather" data-k="from-weather"[^>]*data-off="1"/.test(weatherOnly) || /disabled/.test(weatherOnly), 'a goal the data cannot fill is disabled');
    ok(/aria-pressed="true"[^>]*data-k="from-energy"/.test(weatherOnly), 'the loaded template is pressed');

    var DV = P.devicesStepMarkup(st([{ type: 'dz-device', picks: ['1'] }, { type: 'weather', picks: ['3'] }, { type: 'dz-room', picks: ['2'] }, { type: 'clock' }, { type: 'google-calendar' }]), D, esc);
    unique(DV, 'devices'); labelled(DV, 'devices');
    ok(/<section class="dzw-pick" aria-labelledby="dzw-ph-0">/.test(DV) && /id="dzw-ph-0">Device</.test(DV));
    ok(/data-act="psearch" data-i="0" data-k="ps-0" aria-label="Search devices for Device"/.test(DV), 'search input labelled');
    ok(/aria-live="polite">Showing \d+ of \d+/.test(DV), 'count line');
    ok(/<select class="dzw-input" id="dzw-sl-1-0"[^>]*data-act="slot"/.test(DV) && /for="dzw-sl-1-0"/.test(DV), 'slot select');
    ok(/Wind \(optional\)/.test(DV) && /<option value="">None<\/option>/.test(DV));
    ok(/data-act="pplan" data-i="2" data-v="2" data-k="pl-2-2"/.test(DV) && /aria-pressed="true"[^>]*data-act="pplan"/.test(DV), 'room chips');
    ok(/Google|Calendar is placed empty/.test(DV) && /placed empty/.test(DV), 'the note');
    ok(/\d+ widgets? to place\./.test(DV));
    ok(!/data-i="3"/.test(DV) && !/data-i="4"/.test(DV), 'no pick list for clock or calendar');
    eq(P.devicesStepMarkup(st([{ type: 'clock' }]), D, esc).indexOf('Nothing to pick') >= 0, true);
    /* paging and search */
    var BIG = cd(FIXTURES.big), bigAll = P.customCandidates(BIG, 'dz-device').length;
    ok(bigAll > 50, 'big has more than a page');
    var pg1 = P.devicesStepMarkup(st([{ type: 'dz-device', picks: [] }]), BIG, esc);
    ok(new RegExp('Showing 50 of ' + bigAll).test(pg1) && !/data-k="pm-0"[^>]* hidden/.test(pg1), 'a page of 50, more offered');
    var pg2 = P.devicesStepMarkup(st([{ type: 'dz-device', picks: [] }], '', null, { q: {}, more: { 0: 1 } }), BIG, esc);
    ok(/Showing 100 of /.test(pg2));
    var pg3 = P.devicesStepMarkup(st([{ type: 'dz-device', picks: [] }], '', null, { q: { 0: 'zzzzz' }, more: {} }), BIG, esc);
    ok(/Nothing matches the search/.test(pg3) && /Showing 0 of 0/.test(pg3) && /data-k="pm-0"[^>]* hidden/.test(pg3));
    var pg4 = P.pickParts(st([{ type: 'dz-device', picks: [] }], '', null, { q: { 0: 'Light 1' }, more: {} }), D, 0, esc);
    ok(typeof pg4.list === 'string' && pg4.more === false);
    /* an aggregate at its limit: the rest is disabled with the reason */
    var tenIds = P.customCandidates(BIG, 'custom-chart').slice(0, 10).map(function (c) { return c.idx; });
    var full = P.devicesStepMarkup(st([{ type: 'custom-chart', picks: tenIds }]), BIG, esc);
    ok(/disabled data-off="1" aria-describedby="dzw-pc-0"/.test(full) && /The limit of 10 is reached/.test(full), 'unchecked boxes disabled at the limit');
    ok(tenIds.every(function (i) { return new RegExp('data-v="' + i + '"[^>]* checked').test(full); }), 'the picked stay enabled');
    /* a hostile name is escaped */
    var hostile = cd(FIXTURES.mixed); hostile.devices[0].Name = '<img src=x onerror=alert(1)>"\'&'; hostile.plans[0].Name = '<b>room</b>';
    var hm = P.devicesStepMarkup(st([{ type: 'dz-device', picks: ['1'] }, { type: 'dz-room', picks: [] }]), hostile, esc);
    ok(hm.indexOf('<img') < 0 && hm.indexOf('<b>room') < 0 && /&lt;img src=x/.test(hm), 'names are escaped');
    var hq = P.devicesStepMarkup(st([{ type: 'dz-device', picks: [] }], '', null, { q: { 0: '"><script>' }, more: {} }), hostile, esc);
    ok(hq.indexOf('<script>') < 0, 'the search text is escaped');
    /* quick-actions pick keys */
    var QA = cd(Object.assign({}, FIXTURES.mixed, { scenes: [{ idx: '1', Name: 'Scene 1', Type: 'Scene' }] }));
    var qm = P.devicesStepMarkup(st([{ type: 'quick-actions', picks: [{ kind: 'scene', idx: '1', label: 'Scene 1' }] }]), QA, esc);
    ok(/data-v="scene:1"[^>]* checked/.test(qm) && /data-v="switch:1"/.test(qm), 'actions are keyed by kind and idx so a scene and a switch with one idx stay apart');
    unique(qm, 'actions');
})();

/* ── review fixes: hidden button, period, uids, stash, hostile names, pollution ── */
(function () {
    var esc = win.ngEsc;
    function cd(fx, extra) { return Object.assign({ plans: fx.plans, devices: JSON.parse(JSON.stringify(fx.devices)), scenes: fx.scenes || [], registry: REG }, extraOf(fx), extra || {}); }
    /* [hidden] must win over .dzw-btn's display */
    var css = fs.readFileSync(path.join(__dirname, '..', 'src', 'css', 'dashboard-wizard.css'), 'utf8');
    ok(/\.dzw-btn\[hidden\]\s*\{\s*display:\s*none/.test(css), '.dzw-btn[hidden] is display:none');
    /* the period decides for a loaded selection */
    var o0 = { density: 'dense', headers: true, roomPanel: 'auto', cap: 48 };
    var d = cd(FIXTURES.ownerish);
    var orig = P.generate(d, Object.assign({ template: 'insights', period: 'day' }, o0));
    var loaded = P.selectionFromResult(orig, 'insights');
    ok(loaded.specs.length > 0, 'insights loads');
    loaded.specs.forEach(function (e) { ['chartType', 'range'].forEach(function (k) { ok(!(k in e.config), 'period key ' + k + ' stripped from ' + e.type); }); });
    var rb = P.buildCustom(d, loaded, Object.assign({ period: 'year' }, o0)), charts = rb.layout.widgets.filter(function (w) { return w.config && (w.type === 'energy-chart' || w.type === 'custom-chart' || w.type === 'temperature-graph'); });
    ok(charts.length > 0, 'charts present');
    charts.forEach(function (w) {
        var want = P.periodCfg(w.type, 'year');
        Object.keys(want).forEach(function (k) { eq(w.config[k], want[k], 'period year drives ' + w.type + '.' + k); });
    });
    /* uids: stable, not serialised, kept through toggles and clones */
    var s3 = P.normaliseSelection({ specs: [{ type: 'dz-device', picks: ['1'] }, { type: 'gauge', picks: ['2'] }, { type: 'clock', picks: [] }] });
    var u = s3.specs.map(function (e) { return e.uid; });
    ok(u.every(Boolean) && new Set(u).size === 3, 'unique uids');
    ok(JSON.stringify(s3).indexOf('uid') < 0, 'uid is not serialised');
    var s4 = P.selectionToggleType(s3, 'gauge', false);
    eq(s4.specs.map(function (e) { return e.uid; }), [u[0], u[2]], 'uids survive removing a middle widget');
    eq(P.selectionTogglePick(s4, 1, '5', true).specs[1].uid, u[2], 'uid survives a pick');
    eq(P.entryKey(s4.specs[1], 1), u[2]);
    var stState = { custom: { selection: s4, prev: null, ui: { q: {}, more: {}, base: {} } } };
    stState.custom.ui.q[u[2]] = 'zz';
    ok(/value="zz"/.test(P.devicesStepMarkup({ custom: Object.assign({}, stState.custom, { selection: P.normaliseSelection({ specs: [{ type: 'dz-device' }] }) }) }, cd(FIXTURES.mixed), esc)) === false, 'a query belongs to its entry, not to an index');
    /* unticked entries come back with their picks */
    var stash = {}, s5 = P.normaliseSelection({ specs: [{ type: 'dz-device', picks: ['1'] }, { type: 'dz-device', picks: ['2'], config: { compact: true } }] });
    var s6 = P.selectionToggleType(s5, 'dz-device', false, stash);
    eq(s6.specs.length, 0);
    var s7 = P.selectionToggleType(s6, 'dz-device', true, stash);
    eq(s7.specs.map(function (e) { return e.picks.join(); }), ['1', '2']); eq(s7.specs[1].config, { compact: true });
    /* the cap warning */
    ok(P.totalText(P.normaliseSelection({ specs: [{ type: 'dz-device', picks: Array.apply(null, Array(60)).map(function (_, i) { return String(i + 1); }) }] }), 48).indexOf('Only the first 48 fit') > 0, 'warns above the cap');
    ok(P.totalText(P.normaliseSelection({ specs: [{ type: 'dz-device', picks: ['1'] }] }), 48).indexOf('Only') < 0, 'no warning under the cap');
    /* hostile names */
    var hostile = cd(FIXTURES.mixed); hostile.devices[0].Name = '<img src=x onerror=1>'; hostile.plans[0].Name = '<img src=x onerror=1>';
    var hs = { custom: { selection: P.normaliseSelection({ specs: [{ type: 'dz-device', picks: [hostile.devices[0].idx] }, { type: 'dz-room', picks: [] }] }), prev: null, ui: { q: {}, more: {}, base: {} } } };
    ['widgetsStepMarkup', 'devicesStepMarkup'].forEach(function (f) {
        var m = P[f](hs, hostile, esc);
        ok(m.indexOf('<img') < 0 && m.indexOf('onerror=1>') < 0 || /&lt;img src=x onerror=1&gt;/.test(m), f + ' escapes');
        ok(m.indexOf('<img') < 0, f + ' has no raw tag');
    });
    var pp = P.pickParts(hs, hostile, 0, esc);
    ok(pp.list.indexOf('<img') < 0 && /&lt;img/.test(pp.list), 'pickParts escapes');
    /* no prototype pollution */
    var evil = JSON.parse('{"specs":[{"type":"dz-device","picks":["1"],"config":{"__proto__":{"polluted":1},"constructor":"x","prototype":"y","compact":true}}],"__proto__":{"polluted2":1}}');
    var ne = P.normaliseSelection(evil);
    eq(Object.keys(ne.specs[0].config), ['compact']);
    ok(({}).polluted === undefined && ({}).polluted2 === undefined && ne.specs[0].config.polluted === undefined, 'no pollution');
    ok(!Object.prototype.hasOwnProperty.call(ne.specs[0].config, 'constructor') && !Object.prototype.hasOwnProperty.call(ne.specs[0].config, 'prototype'), 'constructor/prototype dropped');
})();

/* ── review fixes after design cycle 2: the hero flag, one thermostat lifted, the chart cap note, strip order and fill, Insights KPIs ── */
(function () {
    function gen(fx, o, extra) { return P.generate(Object.assign({ plans: fx.plans, devices: JSON.parse(JSON.stringify(fx.devices)), scenes: fx.scenes || [], registry: REG }, extraOf(fx), extra || {}), o || {}); }
    function boxes(r) { return r.layout.widgets.map(function (w) { return [w.type, w.x, w.y, w.w, w.h]; }); }
    function of(r, t) { return r.layout.widgets.filter(function (w) { return w.type === t; }); }
    function gaps(r) { return r.warnings.filter(function (w) { return w.gap; }); }
    var TP = [{ idx: '2', Name: 'Living', Order: '1' }, { idx: '3', Name: 'Kitchen', Order: '2' }, { idx: '4', Name: 'Bedroom', Order: '3' }];
    function tdev(idx, name, plan) { return dev(idx, name, 'Temp', 'LaCrosse', null, [plan]); }
    function sp(idx, name, plan) { return dev(idx, name, 'Setpoint', 'SetPoint', null, [plan]); }
    var T3 = [tdev(1, 'Living temp', 2), sp(2, 'Living setpoint', 2), tdev(3, 'Kitchen temp', 3), tdev(4, 'Bedroom temp', 4)];

    /* the Hero option is a property of the template */
    eq(['overview', 'temperature', 'wallpanel', 'lights', 'energy', 'custom'].map(function (g) { var h = P.heroOption(g); return [g, h.applies, h.fixed]; }),
       [['overview', true, false], ['temperature', true, false], ['wallpanel', false, true], ['lights', false, false], ['energy', false, false], ['custom', false, false]], 'which goals own a Hero box');
    ok(/thermostat and all-rooms chart/.test(P.heroOption('temperature').label) && /clock, outdoor temperature, power, thermostat/.test(P.heroOption('overview').label) && /clock, weather, forecast, power/.test(P.heroOption('wallpanel').label), 'the label names what the hero row holds');
    ok(P.TEMPLATE_DEF.temperature.hero === 1 && P.TEMPLATE_DEF.overview.hero === 1 && !P.TEMPLATE_DEF.lights.hero, 'TEMPLATE_DEF carries the hero flag');

    /* Temperature hero: the thermostat 8 beside the all-rooms chart 16, the three room graphs 8 / 8 / 8 below, and nothing else */
    var th = gen({ plans: TP, devices: T3 }, { template: 'temperature', density: 'dense' });
    eq(boxes(th), [["combo-thermostat",0,0,8,3],["custom-chart",8,0,16,3],["dz-device",0,3,12,3],["dz-device",12,3,12,3],["temperature-graph",0,6,8,3],["temperature-graph",8,6,8,3],["temperature-graph",16,6,8,3]], 'temperature hero and three graphs');
    eq(gaps(th), [], 'temperature hero: no gap');
    var thOff = gen({ plans: TP, devices: T3 }, { template: 'temperature', density: 'dense', hero: false });
    ok(of(thOff, 'custom-chart')[0].y > 0, 'hero off: the chart is not in the top row');
    eq(boxes(thOff), [["combo-thermostat",0,0,8,3],["dz-device",8,0,8,3],["dz-device",16,0,8,3],["text-note",0,3,24,1],["temperature-graph",0,4,12,3],["temperature-graph",12,4,12,3],["temperature-graph",0,7,12,3],["custom-chart",12,7,12,3]], 'temperature hero off');

    /* two thermostats: none is lifted into the hero row (it would leave a gap of 4 beside a 12 wide tile) */
    var T4 = T3.concat([sp(5, 'Bedroom setpoint', 4)]);
    ['dense', 'comfortable'].forEach(function (d) {
        var r2 = gen({ plans: TP, devices: T4 }, { template: 'temperature', density: d });
        eq(gaps(r2), [], 'two thermostats, ' + d + ': no gap warning');
        ok(of(r2, 'combo-thermostat').length === 2 && of(r2, 'custom-chart').every(function (w) { return w.y > 0; }), 'two thermostats, ' + d + ': both stay in their rooms, the chart is not lifted');
    });
    eq(boxes(gen({ plans: TP, devices: T4 }, { template: 'temperature', density: 'dense' })), [["combo-thermostat",0,0,8,3],["dz-device",8,0,8,3],["combo-thermostat",16,0,8,3],["text-note",0,3,24,1],["temperature-graph",0,4,12,3],["temperature-graph",12,4,12,3],["temperature-graph",0,7,12,3],["custom-chart",12,7,12,3]], 'two thermostats layout');

    /* the all-rooms chart holds 10 sensors; the others are reported */
    var many = []; for (var i = 0; i < 12; i++) many.push(tdev(20 + i, 'Probe ' + String.fromCharCode(65 + i), 2 + (i % 3)));
    var cap = gen({ plans: TP, devices: many }, { template: 'temperature' });
    eq(cap.skipped.filter(function (s) { return /all-rooms chart/.test(s.reason); }).map(function (s) { return [s.idx, s.reason]; }), [["28","Not in the all-rooms chart (10 max)"],["31","Not in the all-rooms chart (10 max)"]], 'sensors past the chart limit are listed');
    eq(gen({ plans: TP, devices: many.slice(0, 10) }, { template: 'temperature' }).skipped.filter(function (s) { return /all-rooms chart/.test(s.reason); }), [], 'ten sensors: nothing to report');

    /* the strip is in room order and fills its last row on the column family */
    var strip = [];
    for (i = 0; i < 14; i++) strip.push(tdev(40 + i, 'Sensor ' + String.fromCharCode(90 - i), 2 + (i % 3)));
    ['dense', 'comfortable'].forEach(function (d) {
        var r = gen({ plans: TP, devices: strip }, { template: 'temperature', density: d }), cs = of(r, 'stat-counter');
        eq(cs.length, 14, '14 sensors, ' + d + ': all in the strip');
        eq(cs.map(function (w) { return +w.config.deviceIdx; }), [52,49,46,43,40,53,50,47,44,41,51,48,45,42], '14 sensors, ' + d + ': room order (Living, Kitchen, Bedroom), then name');
        eq(gaps(r), [], '14 sensors, ' + d + ': no gap warning');
    });
    for (var n = 3; n <= 16; n++) {
        var ds = []; for (i = 0; i < n; i++) ds.push(tdev(60 + i, 'S' + (i < 10 ? '0' : '') + i, 2 + (i % 3)));
        eq(gaps(gen({ plans: TP, devices: ds }, { template: 'temperature' })), [], n + ' sensors: the strip leaves no gap');
    }

    /* wall panel: hero of clock, weather, forecast and the P1 power, four 6 wide; the box is locked on */
    var WX = FIXTURES.outdoorES;
    var wpe = gen(Object.assign({}, WX, { devices: WX.devices.concat([dev(900, 'Power', 'P1 Smart Meter', 'Energy', null, [0])]), forecastLocation: true }), { template: 'wallpanel' });
    eq(boxes(wpe).slice(0, 4), [["clock",0,0,6,3],["weather",6,0,6,3],["weather-forecast",12,0,6,3],["p1-electricity",18,0,6,3]], 'wall panel hero with P1 power');
    eq(boxes(gen(Object.assign({}, WX, { forecastLocation: true }), { template: 'wallpanel', hero: false })).slice(0, 3), boxes(gen(Object.assign({}, WX, { forecastLocation: true }), { template: 'wallpanel' })).slice(0, 3), 'the wall panel hero does not depend on the option');

    /* wall panel, default (panel off), 16 scenes: no row holds a 16 line block, so the block holds what the favourites row does and the rest are
       tiles; every scene is placed or reported with the limit, none is lost silently */
    var W16 = [
        [["clock",0,0,8,3],["weather",8,0,8,3],["weather-forecast",16,0,8,3],["dz-device",0,3,4,3],["dz-scene",4,3,4,3],["dz-scene",8,3,4,3],["dz-scene",12,3,4,3],["quick-actions",16,3,4,3],["dz-scene",0,6,6,3],["dz-scene",6,6,6,3],["dz-scene",12,6,6,3],["dz-scene",18,6,6,3],["dz-scene",0,9,8,3],["dz-device",8,9,8,3],["dz-device",16,9,8,3]],
        [["clock",0,0,8,3],["weather",8,0,8,3],["weather-forecast",16,0,8,3],["camera-feed",0,3,6,4],["camera-feed",6,3,6,4],["camera-feed",12,3,6,4],["quick-actions",18,3,6,4],["dz-device",0,7,6,3],["dz-scene",6,7,6,3],["dz-scene",12,7,6,3],["dz-scene",18,7,6,3],["dz-scene",0,10,8,3],["dz-scene",8,10,8,3],["dz-scene",16,10,8,3],["dz-device",0,13,12,2],["dz-device",12,13,12,2]]
    ];
    var sc16 = []; for (i = 0; i < 16; i++) sc16.push({ idx: String(300 + i), Name: 'Sc' + (i < 10 ? '0' : '') + i, Type: 'Scene' });
    [[], null].forEach(function (cams, ci) {
        var w16 = gen(Object.assign({}, FIXTURES.outdoor, cams ? { scenes: sc16, cameras: cams } : { scenes: sc16 }), { template: 'wallpanel' });
        var lost = w16.skipped.filter(function (s) { return /^Sc\d/.test(s.name); }), placed = of(w16, 'quick-actions').reduce(function (a, w) { return a + w.config.actions.length; }, 0) + of(w16, 'dz-scene').length;
        eq([placed, lost.length, placed + lost.length], [13,3,16], '16 scenes: placed, reported, total');
        ok(lost.every(function (s) { return /^Over the scenes limit \(\d+\)$/.test(s.reason); }), '16 scenes: the reason is the limit');
        eq(gaps(w16).filter(function (g) { return g.gap >= 6; }), [], '16 scenes: no wide gap');
        eq(boxes(w16), W16[ci], '16 scenes boxes');
    });

    /* Insights: six KPIs at most; Outside is in the Climate chart, so it is not reported as missing */
    var OWN = FIXTURES.ownerish, ES = { idP1: 1417, idSolar: '1661', idGas: 1434, idWater: 1536, idOutsideTempSensor: 1452 };
    var ins = P.generate({ plans: OWN.plans, devices: JSON.parse(JSON.stringify(OWN.devices)), scenes: [], registry: REG, energySettings: ES }, { template: 'insights' });
    eq(boxes(ins), [["text-note",0,0,24,1],["stat-counter",0,1,4,2],["kwh-summary",4,1,4,2],["gas-summary",8,1,4,2],["stat-counter",12,1,4,2],["stat-counter",16,1,4,2],["stat-counter",20,1,4,2],["energy-chart",0,3,12,3],["energy-chart",12,3,12,3],["energy-chart",0,6,12,3],["energy-chart",12,6,12,3],["energy-chart",0,9,12,3],["energy-chart",12,9,12,3],["temperature-graph",0,12,12,3],["baro",12,12,12,3]], 'insights boxes');
    eq(of(ins, 'stat-counter').concat(of(ins, 'kwh-summary'), of(ins, 'gas-summary'), of(ins, 'p1-electricity'), of(ins, 'water-summary')).filter(function (w) { return w.y === of(ins, 'stat-counter')[0].y; }).length <= 6, true, 'at most 6 KPIs in the row');
    eq(boxes(ins).filter(function (x) { return x[2] === 1 && x[0] !== 'text-note'; }).length, 6, 'the KPI row holds six (the cap), one of them the Outside counter');
    eq(ins.skipped.filter(function (s) { return /KPI row/.test(s.reason); }), [{"idx":"1452","name":"Buiten","reason":"Over the KPI row limit (6)"}], 'Outside with no second sensor: it has no chart, so it is reported');
    var insT = P.generate({ plans: OWN.plans, devices: JSON.parse(JSON.stringify(OWN.devices)).concat([tdev(3000, 'Living temp', 2)]), scenes: [], registry: REG, energySettings: ES }, { template: 'insights' });
    eq(of(insT, 'custom-chart').length, 1, 'with a second sensor the Climate chart lists the sensors');
    ok(of(insT, 'custom-chart')[0].config.device1 === '3000' || of(insT, 'custom-chart')[0].config.device2 === '3000', 'the chart lists the indoor sensor');
    eq(insT.skipped.filter(function (s) { return /KPI row/.test(s.reason); }), [], 'Outside is in the Climate chart: not listed as left out');

    /* Custom round trip of the new configs: the all-rooms chart and the stat-counter strip load into Custom and build back as they were */
    var rtData = { plans: TP, devices: JSON.parse(JSON.stringify(T3.concat(strip))), scenes: [], registry: REG };
    var rtO = { density: 'dense', headers: true, roomPanel: 'auto', cap: 48, period: 'month' };
    var rtGen = P.generate(rtData, Object.assign({ template: 'temperature' }, rtO));
    var rtSel = P.selectionFromResult(rtGen, 'temperature');
    var rtBack = P.buildCustom(rtData, rtSel, rtO);
    function cfgs(r, t) { return of(r, t).map(function (w) { return w.config; }).sort(function (a, b) { return JSON.stringify(a) < JSON.stringify(b) ? -1 : 1; }); }
    ok(of(rtGen, 'custom-chart').length >= 1 && of(rtGen, 'stat-counter').length >= 3, 'the round trip has a chart and a strip to carry');
    eq(cfgs(rtBack, 'custom-chart'), cfgs(rtGen, 'custom-chart'), 'custom-chart config round trip (device1..N, metric te, range, title, showLegend)');
    /* the strip's label is the device name, which Custom does not keep as a setting: an empty label shows the name in DD */
    eq(cfgs(rtBack, 'stat-counter'), cfgs(rtGen, 'stat-counter').map(function (c) { return Object.assign({}, c, { label: '' }); }), 'stat-counter config round trip (device, showGraph; the name label stays the device name)');
    ok(cfgs(rtBack, 'stat-counter').every(function (c) { return c.showGraph === true && c.deviceIdx; }), 'stat-counters keep showGraph');
    var rtChart = cfgs(rtBack, 'custom-chart')[0];
    ok(rtChart.metric1 === 'te' && rtChart.range === 'month' && rtChart.showLegend === true && rtChart.device1, 'the chart keeps its metric, range and legend');
    /* the hero chart too (a loaded hero chart is a plain chart in Custom) */
    var rtH = P.generate({ plans: TP, devices: JSON.parse(JSON.stringify(T3)), scenes: [], registry: REG }, { template: 'temperature', density: 'dense' });
    var rtHb = P.buildCustom({ plans: TP, devices: JSON.parse(JSON.stringify(T3)), scenes: [], registry: REG }, P.selectionFromResult(rtH, 'temperature'), rtO);
    eq(cfgs(rtHb, 'custom-chart'), cfgs(rtH, 'custom-chart'), 'the hero chart round trips');

    /* goal switch: the room panel default follows the goal until the user picks one */
    eq(['overview', 'lights', 'temperature', 'wallpanel', 'custom'].map(P.defaultRoomPanel), ['auto', 'auto', 'auto', 'off', 'auto'], 'the default room panel per goal');
    eq(gen(WX, { template: 'wallpanel' }).panel, null, 'wall panel: no room panel by default');
    ok(gen(WX, { template: 'wallpanel', roomPanel: P.defaultRoomPanel('wallpanel') }).layout.widgets.every(function (w) { return w.type !== 'dz-room'; }), 'the default for the wall panel has no rooms');
    ok(gen(FIXTURES.house, { template: 'overview', roomPanel: P.defaultRoomPanel('overview') }).panel !== null, 'overview default: the panel is on');
})();

/* ── editable preview: pure ops, keys, markup, history ── */
(function () {
    var TPLS = ['overview', 'lights', 'energy', 'temperature', 'weather', 'wallpanel', 'system', 'insights'];
    function genAll(cb) {
        Object.keys(FIXTURES).forEach(function (fx) {
            TPLS.forEach(function (t) {
                ['dense', 'comfortable'].forEach(function (d) {
                    ['off', 'auto', 'all'].forEach(function (rp) {
                        var f = FIXTURES[fx], res = P.generate(Object.assign({ plans: f.plans, devices: JSON.parse(JSON.stringify(f.devices)), scenes: f.scenes || [], registry: REG }, extraOf(f)), { template: t, density: d, roomPanel: rp });
                        cb(res, fx + '/' + t + '/' + d + '/' + rp);
                    });
                });
            });
        });
    }
    function W(id, x, y, w, h, type) { return { id: id, type: type || 'dz-device', x: x, y: y, w: w, h: h, config: { id: id } }; }
    function pos(ws) { return ws.map(function (w) { return w.id + '@' + w.x + ',' + w.y + ' ' + w.w + 'x' + w.h; }).sort(); }
    function lim(ws) { return P.editLimitsMap(ws, REG, false); }

    /* DD's grid floats (float: true), so the edit ops never compact: an edit moves only the widget itself and what it now overlaps.
       compactUp is kept for the Tidy up action (P.tidyUp) only. */
    var n = 0, moved = [];
    genAll(function (res, label) {
        var ws = res.layout.widgets, c = P.compactUp(ws);
        n++;
        if (JSON.stringify(pos(c)) !== JSON.stringify(pos(ws))) moved.push(label);
        eq(pos(P.compactUp(c)), pos(c), label + ' compactUp is idempotent');
        eq(P.tidyUp(ws, P.editLimitsMap(ws, REG, true)).changed, JSON.stringify(pos(c)) !== JSON.stringify(pos(ws)), label + ' tidy changes exactly the layouts with gaps');
        /* nothing moves unless it is pushed: removing a widget or making one smaller leaves every other one where it was */
        if (ws.length > 1) {
            var rm = P.removeWidget(ws, ws[0].id);
            eq(pos(rm.widgets), pos(ws.slice(1)), label + ' remove leaves the hole');
            var lm = P.editLimitsMap(ws, REG, true), sm = ws.filter(function (w) { return w.h > lm[w.id].minH; })[0];
            if (sm) {
                var rs = P.resizeBy(ws, sm.id, 0, -1, lm);
                ok(rs.changed, label + ' shrinks');
                eq(pos(rs.widgets.filter(function (w) { return w.id !== sm.id; })), pos(ws.filter(function (w) { return w.id !== sm.id; })), label + ' unrelated widgets stay on a resize');
            }
        }
        ok(P.layoutValid(ws, P.editLimitsMap(ws, REG, true)), label + ' generated layout is valid for editing');
    });
    ok(n >= 200, 'edit scan ran: ' + n);
    /* Four fixture and template pairs (all density and panel modes) have vertical holes by design (a 12 wide list beside a taller chart, a lone 12 wide tile; see GAP_ALLOW
       in the layout lint): Tidy up would pull the rows below up into them; an edit never does. */
    var movedPairs = {}; moved.forEach(function (l) { movedPairs[l.split('/').slice(0, 2).join('/')] = (movedPairs[l.split('/').slice(0, 2).join('/')] || 0) + 1; });
    eq(Object.keys(movedPairs).sort(), ['big/lights', 'outdoor/energy', 'outdoorES/energy', 'ownerish/energy'], 'compactUp (Tidy up) changes only the known generated layouts');

    /* layoutValid */
    var A = [W('a', 0, 0, 6, 2), W('b', 6, 0, 6, 2)];
    ok(P.layoutValid(A, lim(A)));
    ok(!P.layoutValid([W('a', 0, 0, 6, 2), W('a', 6, 0, 6, 2)], null), 'duplicate id');
    ok(!P.layoutValid([W('a', 0, 0, 6, 2), W('b', 5, 1, 6, 2)], null), 'overlap');
    ok(!P.layoutValid([W('a', 20, 0, 6, 2)], null), 'past the right edge');
    ok(!P.layoutValid([W('a', -1, 0, 6, 2)], null) && !P.layoutValid([W('a', 0, -1, 6, 2)], null), 'negative');
    ok(!P.layoutValid([W('a', 0.5, 0, 6, 2)], null) && !P.layoutValid([W('a', 0, 0, 0, 2)], null), 'fraction and zero size');
    ok(!P.layoutValid([W('a', 0, 0, 20, 2)], { a: { minW: 2, maxW: 6, minH: 1, maxH: 9 } }), 'over the limit');
    ok(!P.layoutValid(null, null));

    /* editLimits */
    eq(P.editLimits(W('a', 0, 0, 6, 2, 'dz-device'), REG, false), { minW: 4, maxW: 12, minH: 2, maxH: 6 }, 'registry values (x2)');
    eq(P.editLimits(W('a', 0, 0, 6, 2, 'dz-device'), REG, true).minW, 2, 'compact min width');
    eq(P.editLimits(W('a', 0, 0, 6, 2, 'dz-device'), null, false), { minW: 4, maxW: 12, minH: 2, maxH: 6 }, 'FALLBACK values with no registry');
    eq(P.editLimits(W('a', 0, 0, 6, 2, 'no-such'), REG, false), { minW: 1, maxW: 24, minH: 1, maxH: 99 }, 'unknown type');
    eq(P.editLimits(W('a', 0, 0, 24, 9, 'dz-device'), REG, false), { minW: 4, maxW: 24, minH: 2, maxH: 9 }, 'an oversize start is widened to include itself');
    var qa = W('q', 0, 0, 6, 3, 'quick-actions'); qa.config = { actions: new Array(12).join('x').split('x') };
    eq(P.editLimits(qa, REG, false).minH, 3, 'quick-actions needs its list rows (clamped to the current height)');
    qa.h = 8; eq(P.editLimits(qa, REG, false).minH, P.actionsRows(11), 'quick-actions minH from the action count');
    eq(P.editLimits(W('q', 0, 0, 6, 5, 'quick-actions'), REG, false).maxH, 20, 'quick-actions maxH 20');

    /* pushDown, compactUp, swap */
    var chain = [W('a', 0, 0, 6, 2), W('b', 0, 2, 6, 2), W('c', 0, 4, 6, 2)];
    var fixedB = chain.map(function (w) { return Object.assign({}, w); }); fixedB[0].y = 1;   /* a now overlaps b */
    eq(pos(P.pushDown(fixedB, 'a')), ['a@0,1 6x2', 'b@0,3 6x2', 'c@0,5 6x2'], 'a chain is pushed down, the fixed one wins');
    eq(P.pushDown(fixedB, 'b').filter(function (w) { return w.id === 'b'; })[0].y, 2, 'b is fixed');
    eq(P.pushDown(fixedB, 'b').filter(function (w) { return w.id === 'a'; })[0].y, 4, 'a (above, overlapping) goes under b');
    eq(chain[0].y, 0, 'inputs are not mutated');
    eq(pos(P.compactUp([W('a', 0, 3, 6, 2), W('b', 6, 5, 6, 2)])), ['a@0,0 6x2', 'b@6,0 6x2'], 'gravity (Tidy up only)');
    var tdy = P.tidyUp([W('a', 0, 3, 6, 2), W('b', 6, 5, 6, 2)], null); ok(tdy.changed, 'tidy changes a layout with gaps');
    eq(P.tidyUp(A, lim(A)).changed, false, 'tidy of a compact layout is no change');
    eq(pos(P.swapWidgets(A, 'a', 'b')), ['a@6,0 6x2', 'b@0,0 6x2']);

    /* moveWidget */
    var L = lim(chain);
    eq(P.moveWidget(chain, 'a', 99, 0, L).widgets.filter(function (w) { return w.id === 'a'; })[0].x, 18, 'x is clamped to the last column that fits');
    eq(P.moveWidget(chain, 'a', 99, 0, L).reason, 'edge');
    eq(P.moveWidget(chain, 'a', 0, 0, L).changed, false, 'no move');
    var sw = P.moveWidget(chain, 'a', 0, 2, L);
    eq(pos(sw.widgets), ['a@0,2 6x2', 'b@0,0 6x2', 'c@0,4 6x2'], 'same size at the exact spot swaps'); ok(sw.changed);
    var tall = [W('a', 0, 0, 6, 2), W('b', 0, 2, 6, 3)];
    eq(pos(P.moveWidget(tall, 'a', 0, 3, lim(tall)).widgets), ['a@0,3 6x2', 'b@0,5 6x3'], 'a card dropped onto a neighbour pushes it down (and no hole is closed)');
    eq(pos(P.moveWidget(tall, 'a', 0, 5, lim(tall)).widgets), ['a@0,5 6x2', 'b@0,2 6x3'], 'past the neighbour: it lands below it, the other stays');
    /* holes: a card placed into one stays there, nothing else moves; the target row is clamped to the content */
    var holey = [W('a', 0, 0, 6, 2), W('b', 6, 0, 6, 2), W('c', 0, 2, 6, 2), W('d', 0, 4, 6, 2)];
    var hm = P.moveWidget(holey, 'd', 6, 2, lim(holey));
    eq(pos(hm.widgets), ['a@0,0 6x2', 'b@6,0 6x2', 'c@0,2 6x2', 'd@6,2 6x2'], 'a card moves into a hole and nothing else moves');
    eq(pos(P.moveWidget(hm.widgets, 'a', 12, 0, lim(holey)).widgets.filter(function (w) { return w.id === 'd'; }).map(function (w) { return w; })), ['d@6,2 6x2'], 'it stays after another edit');
    eq(pos(P.moveWidget(holey, 'b', 6, 99, lim(holey)).widgets), ['a@0,0 6x2', 'b@6,6 6x2', 'c@0,2 6x2', 'd@0,4 6x2'], 'a drop far below lands just under the content');
    eq(pos(P.nudge(holey, 'b', 0, 1, lim(holey)).widgets), ['a@0,0 6x2', 'b@6,1 6x2', 'c@0,2 6x2', 'd@0,4 6x2'], 'nudge down leaves the rest');
    var rmh = P.removeWidget(holey, 'a'); eq(pos(rmh.widgets), ['b@6,0 6x2', 'c@0,2 6x2', 'd@0,4 6x2'], 'remove leaves a hole');
    eq(P.moveWidget(chain, 'zz', 0, 0, L).reason, 'invalid');
    /* the same widget objects (config) are kept */
    ok(P.moveWidget(chain, 'a', 6, 0, L).widgets.every(function (w) { return w.config === chain.filter(function (o) { return o.id === w.id; })[0].config; }), 'config is shared by reference');

    /* nudge */
    var row = [W('a', 0, 0, 6, 2), W('b', 6, 0, 6, 2), W('c', 12, 0, 12, 2), W('d', 0, 2, 6, 2)];
    var Lr = lim(row);
    eq(pos(P.nudge(row, 'a', 1, 0, Lr).widgets).slice(0, 2), ['a@6,0 6x2', 'b@0,0 6x2'], 'right swaps with the next one');
    eq(pos(P.nudge(row, 'b', -1, 0, Lr).widgets).slice(0, 2), ['a@6,0 6x2', 'b@0,0 6x2'], 'left swaps too');
    var uneven = [W('a', 0, 0, 6, 2), W('b', 6, 0, 8, 2)];
    eq(pos(P.nudge(uneven, 'a', 1, 0, lim(uneven)).widgets), ['a@8,0 6x2', 'b@0,0 8x2'], 'unequal widths stay side by side');
    eq(P.nudge(row, 'c', 1, 0, Lr).changed, false); eq(P.nudge(row, 'c', 1, 0, Lr).reason, 'edge');
    eq(P.nudge(row, 'd', 0, -1, Lr).widgets.filter(function (w) { return w.id === 'd'; })[0].y, 0, 'up trades places with the one above');
    eq(P.nudge(row, 'd', 0, -1, Lr).widgets.filter(function (w) { return w.id === 'a'; })[0].y, 2, 'the one above went down');
    var dn = P.nudge(tall, 'a', 0, 1, lim(tall));
    eq(pos(dn.widgets), ['a@0,3 6x2', 'b@0,0 6x3'], 'down swaps with the adjacent neighbour: it takes the top, the taller one rises');
    /* vertical nudge is a swap with the adjacent widget only, and down undoes up */
    var stk = [W('a', 0, 0, 6, 2), W('b', 0, 2, 6, 2), W('c', 0, 4, 6, 2)], Ls = lim(stk);
    eq(pos(P.nudge(stk, 'b', 0, 1, Ls).widgets), ['a@0,0 6x2', 'b@0,4 6x2', 'c@0,2 6x2'], 'b down trades with c only');
    eq(pos(P.nudge(stk, 'a', 0, 1, Ls).widgets), ['a@0,2 6x2', 'b@0,0 6x2', 'c@0,4 6x2'], 'a down trades with b only, c stays');
    eq(pos(P.nudge(stk, 'b', 0, -1, Ls).widgets), ['a@0,2 6x2', 'b@0,0 6x2', 'c@0,4 6x2'], 'b up trades with a only');
    var mix = [W('a', 0, 0, 6, 2), W('b', 0, 2, 6, 3), W('c', 0, 5, 6, 2), W('d', 0, 7, 6, 4)], Lm = lim(mix);
    [stk, mix].forEach(function (st, si) {
        var Lx = lim(st);
        st.forEach(function (w) {
            [[-1, 1], [1, -1]].forEach(function (d) {
                var r1 = P.nudge(st, w.id, 0, d[0], Lx);
                if (!r1.changed) return;
                var r2 = P.nudge(r1.widgets, w.id, 0, d[1], Lx);
                eq(pos(r2.widgets), pos(st), 'stack ' + si + ' ' + w.id + ' nudge ' + d[0] + ' then ' + d[1] + ' round trip');
            });
        });
    });
    eq(pos(P.nudge(mix, 'c', 0, -1, Lm).widgets), ['a@0,0 6x2', 'b@0,4 6x3', 'c@0,2 6x2', 'd@0,7 6x4'], 'mixed heights: c up, b drops below it, d stays');
    var stuck = P.nudge([W('a', 0, 0, 6, 2)], 'a', 0, 1, lim([W('a', 0, 0, 6, 2)]));
    eq([stuck.changed, stuck.reason], [false, 'blocked']);
    eq(P.nudge([W('a', 0, 0, 6, 2)], 'a', 0, -1, lim([W('a', 0, 0, 6, 2)])).reason, 'edge');

    /* resize */
    var one = [W('a', 0, 0, 6, 2), W('b', 6, 0, 6, 2), W('c', 0, 2, 12, 2)];
    var Lo = lim(one);
    eq([P.resizeBy(one, 'a', -3, 0, Lo).reason, P.resizeBy(one, 'a', -3, 0, Lo).dim, P.resizeBy(one, 'a', -3, 0, Lo).limit], ['min', 'w', 4], 'narrower than the minimum');
    eq(P.resizeBy(one, 'a', 0, -1, Lo).reason, 'min');
    eq(P.resizeTo(one, 'a', 30, 2, Lo).reason, 'max');
    var wide = P.resizeBy(one, 'a', 1, 0, Lo);
    ok(wide.changed, 'wider pushes the neighbour down'); eq(wide.widgets.filter(function (w) { return w.id === 'b'; })[0].y > 0, true);
    ok(P.layoutValid(wide.widgets, Lo));
    eq(P.resizeTo([W('a', 20, 0, 4, 2)], 'a', 8, 2, lim([W('a', 20, 0, 4, 2)])).reason, 'edge', 'no room to the right');
    var qh = [W('q', 0, 0, 6, 5, 'quick-actions')];
    eq(P.resizeTo(qh, 'q', 6, 20, lim(qh)).changed, true, 'quick-actions up to 20 rows');
    eq(P.resizeTo(qh, 'q', 6, 21, lim(qh)).reason, 'max');

    /* remove, history */
    var rm = P.removeWidget(chain, 'b');
    eq(pos(rm.widgets), ['a@0,0 6x2', 'c@0,4 6x2'], 'the rest stays (a hole)'); eq(P.removeWidget(chain, 'x').changed, false);
    var past = [];
    for (var i = 0; i < 60; i++) past = P.historyPush(past, [W('w' + i, 0, 0, 6, 2)]);
    eq(past.length, 50, 'history is capped'); eq(past[0][0].id, 'w10'); eq(past[49][0].id, 'w59');
    var u = P.historyUndo(past); eq(u.widgets[0].id, 'w59'); eq(u.past.length, 49); eq(P.historyUndo([]), null);
    eq(P.editReset(A, A).changed, false); eq(P.editReset(A, [A[0]]).changed, true);

    /* property test: random moves and resizes keep the layout valid, the ids and the config references */
    var seed = 2463534242;
    function rnd(k) { seed ^= seed << 13; seed >>>= 0; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; return seed % k; }
    var checkedProp = 0;
    ['house', 'big', 'mixed'].forEach(function (fx) {
        var f = FIXTURES[fx], res = P.generate(Object.assign({ plans: f.plans, devices: JSON.parse(JSON.stringify(f.devices)), scenes: f.scenes || [], registry: REG }, extraOf(f)), { template: 'overview' });
        var ws = res.layout.widgets, LM = P.editLimitsMap(ws, REG, false), ids = ws.map(function (w) { return w.id; }).sort(), cfgs = {};
        ws.forEach(function (w) { cfgs[w.id] = w.config; });
        for (var s = 0; s < 70; s++) {
            var id = ws[rnd(ws.length)].id, r;
            var kind = rnd(4);
            if (kind === 0) r = P.moveWidget(ws, id, rnd(30) - 3, rnd(60) - 5, LM);
            else if (kind === 1) r = P.resizeTo(ws, id, rnd(30), rnd(12), LM);
            else if (kind === 2) r = P.nudge(ws, id, rnd(3) - 1, rnd(3) - 1, LM);
            else r = P.resizeBy(ws, id, rnd(3) - 1, rnd(3) - 1, LM);
            var prevWs = ws, lastId = id;
            ws = r.widgets;
            ok(P.layoutValid(ws, LM), fx + ' step ' + s + ' stays valid');
            eq(ws.map(function (w) { return w.id; }).sort(), ids, 'same ids');
            ok(ws.every(function (w) { return w.config === cfgs[w.id]; }), 'same config references');
            /* an edit that touches nothing else moves nothing else; whatever else moved was pushed down (a swap trades places) */
            var before = prevWs, after = ws;
            after.forEach(function (w) {
                var o = before.filter(function (b) { return b.id === w.id; })[0];
                if (w.id === lastId || (o.x === w.x && o.y === w.y && o.w === w.w && o.h === w.h)) return;
                ok((o.x === w.x && o.w === w.w && o.h === w.h && w.y > o.y) || kind === 0 || kind === 2, fx + ' step ' + s + ' ' + w.id + ' moved only by being pushed down');
            });
            checkedProp++;
        }
    });
    ok(checkedProp === 210);

    /* fuzz: a vertical nudge that was a pure swap (two widgets, same columns and sizes) is undone by the opposite nudge */
    var rtChecked = 0;
    ['house', 'big', 'mixed'].forEach(function (fx) {
        var f = FIXTURES[fx], res = P.generate(Object.assign({ plans: f.plans, devices: JSON.parse(JSON.stringify(f.devices)), scenes: f.scenes || [], registry: REG }, extraOf(f)), { template: 'overview' });
        var ws = res.layout.widgets, LM = P.editLimitsMap(ws, REG, false);
        for (var s = 0; s < 120; s++) {
            var id = ws[rnd(ws.length)].id, dy = rnd(2) ? 1 : -1, r = P.nudge(ws, id, 0, dy, LM);
            if (!r.changed) continue;
            var moved = r.widgets.filter(function (w) { var o = ws.filter(function (b) { return b.id === w.id; })[0]; return o.x !== w.x || o.y !== w.y; });
            var same = moved.every(function (w) { var o = ws.filter(function (b) { return b.id === w.id; })[0]; return o.x === w.x && o.w === w.w && o.h === w.h; });
            function at(list, i) { return list.filter(function (w) { return w.id === i; })[0]; }
            var other = moved.filter(function (w) { return w.id !== id; })[0];
            var swapped = moved.length === 2 && same && other && (dy < 0 ? at(r.widgets, id).y === at(ws, other.id).y && other.y === at(ws, other.id).y + at(ws, id).h
                : other.y === at(ws, id).y && at(r.widgets, id).y === at(ws, id).y + at(ws, other.id).h);
            if (swapped) {
                var back = P.nudge(r.widgets, id, 0, -dy, LM);
                eq(pos(back.widgets), pos(ws), fx + ' step ' + s + ' swap nudge restored');
                rtChecked++;
            }
            ws = r.widgets;
        }
    });
    ok(rtChecked > 20, 'swap round trips were exercised: ' + rtChecked);

    /* gridCell */
    var g = { left: 100, top: 50, width: 580, padL: 8, padR: 8, padT: 8, gap: 4, rowH: 28, cols: 24, scale: 1 };
    /* pitch = (580 - 16 + 4) / 24 = 23.667 */
    eq(P.gridCell(100, 50, g), { col: 0, row: 0 }, 'top left corner');
    eq(P.gridCell(100 + 8 + 23.667 * 3 + 1, 50 + 8 + 32 * 2 + 1, g), { col: 3, row: 2 });
    eq(P.gridCell(100 + 8 + 21.667 - 1, 50 + 8, g).col, 0, 'inside column 0');
    eq(P.gridCell(100 + 8 + 21.667 + 1.5, 50 + 8, g).col, 1, 'past the middle of the gap: column 1');
    eq(P.gridCell(9999, 50, g).col, 23, 'clamped to the last column');
    eq(P.gridCell(-500, -500, g), { col: 0, row: 0 }, 'negative coordinates');
    eq(P.gridCell(100 + 8 + 28 * 5, 50 + 8 + 32 * 5 - 2 - 1, g).row, 4, 'the half gap belongs to the cell above');
    eq(P.gridCell(100 + 8 + 28 * 5, 50 + 8 + 32 * 5 - 2 + 1, g).row, 5, 'and below the middle of the gap to the next');
    var g2 = Object.assign({}, g, { scale: 0.5, width: 290 });
    eq(P.gridCell(100 + (8 + 23.667 * 3 + 1) / 2, 50 + (8 + 32 * 2 + 1) / 2, g2), { col: 3, row: 2 }, 'scale 0.5');

    /* editKeyAction */
    var K = P.editKeyAction;
    function ev(k, o) { return Object.assign({ key: k }, o || {}); }
    var sel = { sel: 'a', dragging: false, inCard: true, focusId: 'a', inText: false }, none = Object.assign({}, sel, { sel: null });
    eq(K(ev('ArrowLeft'), sel), { act: 'move', dx: -1, dy: 0, id: 'a' }); eq(K(ev('ArrowDown'), sel), { act: 'move', dx: 0, dy: 1, id: 'a' });
    eq(K(ev('ArrowRight', { shiftKey: true }), sel), { act: 'resize', dw: 1, dh: 0, id: 'a' }); eq(K(ev('ArrowUp', { shiftKey: true }), sel), { act: 'resize', dw: 0, dh: -1, id: 'a' });
    var other = Object.assign({}, sel, { focusId: 'b' });
    eq(K(ev('ArrowLeft'), other), { act: 'move', dx: -1, dy: 0, id: 'b' }, 'arrows act on the focused card, not the selected one');
    eq(K(ev('ArrowRight', { shiftKey: true }), other).id, 'b'); eq(K(ev('Delete'), other).id, 'b');
    eq(K(ev('ArrowLeft'), Object.assign({}, sel, { focusId: null })).id, 'a', 'focus off the cards: the selection');
    eq(K(ev('ArrowRight'), none), { act: 'focus-move', dx: 1, dy: 0 }, 'arrows with nothing selected move the focus');
    eq(K(ev('Delete'), sel), { act: 'remove', id: 'a' }); eq(K(ev('Backspace'), sel), { act: 'remove', id: 'a' }); eq(K(ev('Delete'), none), null);
    eq(K(ev('z', { ctrlKey: true }), sel), { act: 'undo' }); eq(K(ev('Z', { metaKey: true }), none), { act: 'undo' });
    eq(K(ev('z', { ctrlKey: true }), Object.assign({}, sel, { inText: true })), null, 'Ctrl+Z belongs to a text box');
    eq(K(ev('z', { ctrlKey: true, shiftKey: true }), sel), { act: 'redo' }); eq(K(ev('Z', { metaKey: true, shiftKey: true }), none), { act: 'redo' });
    eq(K(ev('y', { ctrlKey: true }), sel), { act: 'redo' }, 'Ctrl+Y redoes');
    eq(K(ev('y', { ctrlKey: true }), Object.assign({}, sel, { inText: true })), null); eq(K(ev('y'), sel), null, 'a plain y is nothing');
    eq(K(ev('Enter'), none), { act: 'select', id: 'a' }); eq(K(ev(' '), none), { act: 'select', id: 'a' }); eq(K(ev('Enter'), sel), { act: 'deselect' });
    eq(K(ev('Enter'), Object.assign({}, none, { focusId: null })), null, 'Enter on a button is the browser\'s');
    eq(K(ev('ArrowLeft'), Object.assign({}, sel, { inCard: false })), null, 'arrows on the edit bar are the browser\'s');
    eq(K(ev('Escape'), Object.assign({}, sel, { dragging: true })), { act: 'cancel-drag' }, 'Escape cancels a drag first');
    eq(K(ev('Escape'), sel), { act: 'deselect' }, 'then deselects');
    eq(K(ev('Escape'), none), null, 'then the wizard closes as before');
    eq(K(ev('a'), sel), null);

    /* neighbours (focus moves) */
    var nb = [W('a', 0, 0, 6, 2), W('b', 6, 0, 6, 2), W('c', 0, 2, 12, 2)];
    eq([P.neighbourOf(nb, 'a', 1, 0), P.neighbourOf(nb, 'a', 0, 1), P.neighbourOf(nb, 'b', -1, 0), P.neighbourOf(nb, 'c', 0, -1), P.neighbourOf(nb, 'a', -1, 0), P.neighbourOf(nb, 'zz', 1, 0)], ['b', 'c', 'a', 'a', null, null]);

    /* announce */
    var wa = W('a', 4, 2, 6, 2);
    eq(P.editAnnounce('move', wa, { changed: true }, 'Kitchen light'), 'Kitchen light moved to column 5, row 3');
    eq(P.editAnnounce('resize', wa, { changed: false, reason: 'min', dim: 'w', limit: 4 }, 'X'), 'Cannot be narrower than 4 columns');
    eq(P.editAnnounce('resize', wa, { changed: false, reason: 'max', dim: 'h', limit: 6 }, 'X'), 'Cannot be taller than 6 rows');
    eq(P.editAnnounce('resize', wa, { changed: false, reason: 'min', dim: 'h', limit: 2 }, 'X'), 'Cannot be shorter than 2 rows');
    eq(P.editAnnounce('remove', null, { changed: true }, 'Kitchen light'), 'Removed Kitchen light. Ctrl+Z undoes');
    eq(P.editAnnounce('cancel'), 'Move cancelled');
    eq(P.editAnnounce('move', wa, { changed: false, reason: 'edge' }, 'X'), 'Already at the edge');
    eq(P.editAnnounce('move', wa, { changed: false, reason: 'blocked' }, 'X'), 'Cannot go further that way');
    ok(/column 5, row 3/.test(P.editAnnounce('select', wa, undefined, 'X')));
    eq(P.editAnnounce('undo', null, { changed: false }), 'Nothing to undo');
    eq(P.editAnnounce('redo', null, { changed: false }), 'Nothing to redo'); eq(P.editAnnounce('redo', null, { changed: true }), 'Redid the change');
    eq(P.editAnnounce('tidy', null, { changed: false }), 'Nothing to tidy up'); ok(/Tidied up/.test(P.editAnnounce('tidy', null, { changed: true })));
    var hs = P.historyRedo([[1], [2]]); eq([hs.widgets, hs.future], [[2], [[1]]], 'redo pops the future'); eq(P.historyRedo([]), null);

    /* stash and restore of the edits */
    var D = P.editKeyDecision, e1 = { key: 'k1', past: [[]] }, e0 = { key: 'k1', past: [] };
    eq(D(e1, null, 'k1').action, 'keep');
    var d2 = D(e1, null, 'k2'); eq([d2.action, d2.dropped, d2.stash.key], ['fresh', true, 'k1']);
    var d3 = D(null, d2.stash, 'k1'); eq([d3.action, d3.dropped, d3.edit === e1], ['restore', false, true]);
    eq(D(e0, null, 'k2').dropped, false, 'no edits, nothing to tell');
    eq(D(e0, { key: 'k0', edit: e1 }, 'k2').stash.key, 'k0', 'an older stash survives an edit-free visit');
    var d4 = D({ key: 'k2', past: [[1]] }, { key: 'k1', edit: e1 }, 'k1'); eq([d4.action, d4.dropped, d4.stash.key], ['restore', true, 'k2'], 'switch back and forth');
    /* the preview round trip as the wizard drives it: preview, edit, back, change a choice, preview (stash), revert the choice, preview (restored) */
    var ed0 = null, stash0 = null, st1 = D(ed0, stash0, 'kA');   /* first preview: fresh */
    eq(st1.action, 'fresh'); ed0 = { key: 'kA', past: [[1]], future: [] }; stash0 = st1.stash;   /* an edit is made */
    var st2 = D(ed0, stash0, 'kA'); eq(st2.action, 'keep', 'back and forth with the same choices keeps the edits');
    var st3 = D(ed0, stash0, 'kB');   /* a choice changed */
    eq([st3.action, st3.dropped, st3.stash.key], ['fresh', true, 'kA'], 'new choices: fresh, the old edits set aside'); var edB = { key: 'kB', past: [], future: [] };
    var st4 = D(edB, st3.stash, 'kA');   /* the choice was reverted */
    eq([st4.action, st4.edit === ed0, st4.dropped, st4.stash], ['restore', true, false, null], 'reverting the choice brings the edits back; an edit-free visit is not a drop');
    var st5 = D(st4.edit, st4.stash, 'kA'); eq(st5.action, 'keep');

    /* markup */
    var res = P.generate(Object.assign({ plans: FIXTURES.mixed.plans, devices: JSON.parse(JSON.stringify(FIXTURES.mixed.devices)), scenes: FIXTURES.mixed.scenes || [], registry: REG }, extraOf(FIXTURES.mixed)), { template: 'overview' });
    var h0 = { esc: win.ngEsc, devices: FIXTURES.mixed.devices };
    var plainHtml = P.previewHtml(res, h0);
    eq(P.previewHtml(res, Object.assign({}, h0, { edit: null })), plainHtml, 'without edit the output is the same');
    ok(!/data-id|role="button"|dzw-pv-rh/.test(plainHtml), 'the plain preview has no edit markup');
    var first = res.layout.widgets[1].id;
    var eh = P.previewHtml(res, Object.assign({}, h0, { edit: { sel: first } }));
    ok((eh.match(/role="button"/g) || []).length === res.layout.widgets.filter(function (w) { return res.kinds && res.kinds[w.id] === 'header' || res.placed.some(function (p) { return p.id === w.id; }); }).length, 'every card is a button');
    ok((eh.match(/aria-pressed="true"/g) || []).length === 1 && eh.indexOf('data-id="' + first + '"') >= 0, 'one card is pressed');
    ok((eh.match(/tabindex="0"/g) || []).length === 1 && (eh.match(/tabindex="-1"/g) || []).length === res.layout.widgets.length - 1, 'roving tabindex');
    ok(/aria-describedby="dzw-ed-help"/.test(eh) && !/ at column \d+, row \d+"/.test(eh), 'help in the description; no live-changing position in the label (the live region says it)');
    var sw1 = res.layout.widgets[1];
    ok(eh.indexOf('<span class="dzw-pv-rh" data-id="' + first + '" aria-hidden="true" style="grid-column:' + (sw1.x + sw1.w) + ' / span 1;grid-row:' + (sw1.y + sw1.h) + ' / span 1">') >= 0, 'the handle is in the last cell');
    var nosel = P.previewHtml(res, Object.assign({}, h0, { edit: { sel: null } }));
    ok(!/dzw-pv-rh/.test(nosel) && (nosel.match(/tabindex="0"/g) || []).length === 1, 'no handle without a selection; one tab stop');
    var bar = P.editBarMarkup({ sel: null, canUndo: false }, win.ngEsc);
    ok(/role="group" aria-label="Edit the layout"/.test(bar) && !/role="toolbar"/.test(bar) && /id="dzw-ed-help"/.test(bar), 'a group, not a toolbar');
    ok(!/aria-live/.test(bar), 'no useless aria-live');
    ok((bar.match(/data-off="1"/g) || []).length === 13, 'everything is off with nothing selected and no history');
    var bar2 = P.editBarMarkup({ sel: { name: 'Lamp <b>', w: 6, h: 2 }, canUndo: true, canRedo: true, canTidy: true }, win.ngEsc);
    ok(!/data-off/.test(bar2) && /Selected: Lamp &lt;b&gt;, 6×2/.test(bar2), 'enabled, escaped');
    ok(/data-act="ed-undo" data-k="ed-undo"/.test(bar2) && /ed-reset/.test(bar2) && /ed-remove/.test(bar2));
    ok(/data-act="ed-redo" data-k="ed-redo"/.test(bar2) && /data-act="ed-tidy" data-k="ed-tidy"/.test(bar2), 'redo and tidy buttons');
    ok(/data-act="ed-redo"[^>]*data-off="1"/.test(bar) && /data-act="ed-tidy"[^>]*data-off="1"/.test(bar), 'both are off when there is nothing to redo or tidy');
    ok(/cannot be edited/.test(P.editBarMarkup({ off: true }, win.ngEsc)), 'edit off');

    /* the Hero checkbox: one per goal, hidden where the goal has no hero row, locked and explained on the wall panel */
    var HF = function (goal, on, note) { return P.heroFieldMarkup({ goal: goal, on: on, note: note || '' }, win.ngEsc); };
    ['lights', 'energy', 'custom', 'weather', 'system', 'insights'].forEach(function (g) { eq(HF(g, true), '', g + ' has no hero box'); });
    var hov = HF('overview', true), hovOff = HF('overview', false), htmp = HF('temperature', true), hwall = HF('wallpanel', false);
    ok(/data-opt="hero"/.test(hov) && / checked/.test(hov) && !/disabled/.test(hov) && !/aria-describedby/.test(hov), 'overview: checked, enabled, no description');
    ok(!/ checked/.test(hovOff) && !/disabled/.test(hovOff), 'overview: unchecked when off');
    ok(/ checked/.test(htmp) && !/disabled/.test(htmp) && /thermostat and all-rooms chart/.test(htmp), 'temperature: its own label');
    ok(/ checked disabled aria-describedby="dzw-hero-why"/.test(hwall) && /id="dzw-hero-why"[^>]*>Always on for this goal\./.test(hwall), 'wall panel: checked, locked, described by a visible reason');
    ok(/aria-describedby="dzw-hero-why"/.test(HF('temperature', true, 'Hero needs exactly one thermostat.')) && /id="dzw-hero-why"[^>]*>Hero needs exactly one thermostat\./.test(HF('temperature', true, 'Hero needs exactly one thermostat.')), 'the note is described');
    ok(!/dzw-hero-why/.test(HF('temperature', false, 'Hero needs exactly one thermostat.')), 'no note while the hero is off');
    ok(!/<script/.test(HF('overview', true, '<script>')), 'escaped');

    /* Temperature: the hero needs exactly one thermostat; with one setpoint and 12 sensors the overlay cap is noted once per sensor, no duplicates */
    var tsens = []; for (var ti = 0; ti < 12; ti++) tsens.push(dev(100 + ti, 'Sensor ' + (ti < 10 ? '0' : '') + ti, 'Temp', 'LaCrosse', null, [3]));
    tsens.unshift(dev(99, 'Temp living', 'Temp', 'LaCrosse', null, [2]));   /* the setpoint's room has exactly one sensor, so they pair into one thermostat */
    var tsp = dev(200, 'Thermostat', 'Setpoint', 'SetPoint', null, [2]);
    function tgen(devs, hero) { return P.generate({ plans: PLANS, devices: devs, scenes: [], registry: REG }, { template: 'temperature', hero: hero }); }
    var t1 = tgen([tsp].concat(tsens), true), capNotes = t1.skipped.filter(function (s) { return /all-rooms chart/.test(s.reason); });
    var capNames = capNotes.map(function (s) { return s.name; });
    eq(capNames.slice().sort(), ['Sensor 09', 'Sensor 10', 'Sensor 11'], 'only the sensors past the chart limit (10) are noted');
    eq(capNames.length, 3, 'one thermostat + 13 sensors with the hero on: exactly three cap notes');
    ok(t1.layout.widgets.some(function (w) { return w.type === 'custom-chart'; }), 'the hero chart is there');
    eq(capNames.length, new Set(capNames).size, 'no duplicate cap notes');
    eq(t1.heroNote || '', '', 'one thermostat: no hero note');
    var t0 = tgen(tsens, true); eq(t0.heroNote, 'Hero needs exactly one thermostat.', 'no thermostat: the note');
    eq(tgen([tsp].concat(tsens), false).heroNote, '', 'hero off: no note');
    eq(Object.keys(t1).indexOf('heroNote'), -1, 'the note stays out of the enumerable result');

    /* the UI source: edits flow into save, replace and download through currentLayout() */
    var src2 = fs.readFileSync(path.join(__dirname, '..', 'src', 'js', 'dashboard-wizard.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    ok(!/setTimeout\s*\(/.test(src2), 'still no timers');
    eq(src2.match(/S\.result\.layout/g).length, 1, 'S.result.layout is read once (in currentLayout)');
    ok(/P\.saveFlow\(makeEnv\(\), S\.name, stampedLayout\(\)\)/.test(src2) && /var layout = stampedLayout\(\), written = JSON\.stringify\(layout\)/.test(src2) && /P\.buildExport\(name, rev, stampedLayout\(\)\)/.test(src2) && /function stampedLayout\(\) \{ return P\.stampLayout\(currentLayout\(\)/.test(src2), 'save, replace and download use the edited layout (with the stamp)');
    ok(/e\.key === 'Escape'\) \{ e\.preventDefault\(\); if \(P\.mayClose\(S\)\)/.test(src2), 'the Escape line is intact');
    ok(src2.indexOf('editKeys(e)') < src2.indexOf("e.key === 'Escape') { e.preventDefault(); if (P.mayClose(S))"), 'edit keys are handled before Escape closes');
    /* review minors of the editable preview */
    var goSrc = src2.slice(src2.indexOf('function go(n)'), src2.indexOf('function go(n)') + 260);
    ok(/function go\(n\) \{\s*if \(!S \|\| S\.load !== 'ready' \|\| S\.busy\) return;\s*cancelDrag\(false\);/.test(goSrc), 'go() drops a drag first');
    var pd = src2.slice(src2.indexOf('function onPointerDown('), src2.indexOf('function onPointerMove('));
    ok(/E\.drag\.started && E\.drag\.pointerId === e\.pointerId\) return;\s*cancelDrag\(false\)/.test(pd), 'a stale drag is discarded by the next press');
    ok(/E\.noClick = false/.test(pd) && !/NO_CLICK_MS/.test(src2) && /if \(E\.noClick\) return true/.test(src2) && !/E\.noClick = Date/.test(src2), 'the click after a cancelled drag is ignored until the next press (no timer)');
    ok(/target\.focus\(\{ preventScroll: true \}\)/.test(src2), 'renderPreview focuses without scrolling');
    ok(/function askClose\(\)/.test(src2) && /act === 'close'\) \{ if \(P\.mayClose\(S\)\) askClose\(\)/.test(src2) && /e\.target === root && P\.mayClose\(S\)\) askClose\(\)/.test(src2) && /editedCount\(\) === 0 \|\| S\.discardArmed/.test(src2) && /Press Escape or Close again to discard your layout edits/.test(src2), 'closing with edits takes a second press');
    ok(/editedCount\(\) === 0 \|\| S\.discardArmed \|\| S\.done \|\| S\.saved\) \{ close\(\)/.test(src2), 'askClose does not arm the discard prompt after a save or replace');
    var ld = src2.slice(src2.indexOf('function loadData()'), src2.indexOf('function loadData()') + 2600);
    ok(/S\.editStash = null/.test(ld) && /The device data was reloaded; your preview edits were dropped/.test(ld), 'a data reload clears the stash and says so');
    ok(/function editRedo\(\)/.test(src2) && /E\.future = \[\]/.test(src2) && /act === 'ed-redo'/.test(src2) && /act === 'ed-tidy'/.test(src2), 'redo and tidy are wired');
    var cssW = fs.readFileSync(path.join(__dirname, '..', 'src', 'css', 'dashboard-wizard.css'), 'utf8');
    ok(!/prefers-reduced-motion[^}]*dzw-pv--drag/.test(cssW), 'no dead reduced-motion rule for a drag that has no transition');
    ok(!/compactUp\(/.test(src2.slice(src2.indexOf('function editSettle('), src2.indexOf('function resizeTo('))) && !/compactUp\(/.test(src2.slice(src2.indexOf('function removeWidget('), src2.indexOf('function tidyUp('))), 'the edit ops do not compact');
    ok(/function heroOn\(goal\)/.test(src2) && !/S\.hero\b/.test(src2) && /S\.heroByGoal\[S\.goal\] = !!t\.checked/.test(src2), 'the hero choice is per goal');
})();

/* ── order: 'usage' (favourites, recently switched, timed-out last) ── */
(function () {
    var PL = [{ idx: '2', Name: 'Living', Order: '1' }, { idx: '4', Name: 'Buiten', Order: '2' }];
    function run(devs, o, scenes) { return P.generate({ plans: PL, devices: JSON.parse(JSON.stringify(devs)), scenes: scenes || [], registry: REG }, o); }
    function idxs(res) {
        return res.layout.widgets.slice().sort(function (a, b) { return (a.y - b.y) || (a.x - b.x); })
            .map(function (w) { return w.config && w.config.deviceIdx; }).filter(Boolean);
    }
    function dim(i, n, ex) { return dev(i, n, 'Light/Switch', 'Switch', 'Dimmer', [2], ex); }
    /* no usage data: name mode equals usage mode, and name mode ignores the usage data */
    var plainD = [dim(1, 'A'), dim(2, 'B'), dim(3, 'C'), dim(4, 'D')];
    var useD = [dim(1, 'A', { LastUpdate: '2026-10-01 08:00:00' }), dim(2, 'B', { LastUpdate: '2026-12-01 08:00:00' }), dim(3, 'C', { Favorite: 1, LastUpdate: '2026-09-01 08:00:00' }),
                dim(4, 'D', { LastUpdate: '2026-12-06 07:00:00' })];
    eq(idxs(run(useD, { template: 'lights', order: 'name' })), ['1', '2', '3', '4'], 'name order ignores usage');
    eq(run(useD, { template: 'lights', order: 'name' }), run(plainD, { template: 'lights', order: 'usage' }), 'name mode = a data set without usage');
    eq(idxs(run(useD, { template: 'lights', order: 'usage' })), ['3', '4', '2', '1'], 'favourite, then switched within a day, then within a week, then the rest');
    eq(idxs(run(useD, { template: 'lights' })), ['3', '4', '2', '1'], 'usage is the default');
    eq(idxs(run(useD, { template: 'lights', order: 'bogus' })), ['3', '4', '2', '1'], 'an unknown value is usage');
    ok(P.genKeyOf({ order: 'name' }, null) !== P.genKeyOf({ order: 'usage' }, null), 'the option is part of the generation key');
    /* name order is unchanged for every template over the fixtures when the usage fields are absent */
    ['mixed', 'big', 'house', 'outdoor'].forEach(function (fx) {
        ['overview', 'lights', 'temperature', 'weather'].forEach(function (t) {
            var f = FIXTURES[fx], bare = f.devices.map(function (d) { var c = Object.assign({}, d); delete c.Favorite; delete c.HaveTimeout; delete c.LastUpdate; return c; });
            var a = P.generate(Object.assign({ plans: f.plans, devices: JSON.parse(JSON.stringify(f.devices)), scenes: f.scenes || [], registry: REG }, extraOf(f)), { template: t, order: 'name' });
            var b = P.generate(Object.assign({ plans: f.plans, devices: bare, scenes: f.scenes || [], registry: REG }, extraOf(f)), { template: t, order: 'usage' });
            eq(a, b, 'name mode = no usage data: ' + fx + '/' + t);
        });
    });
    /* garbage stamps count as nothing and never throw */
    var junk = ['', 'yesterday', 5, null, {}, [], '2026-12-06', '2026-12-06T07:00:00', ' 2026-12-06 07:00:00', '12-06-2026 07:00:00'];
    junk.forEach(function (j) {
        var d2 = plainD.map(function (d) { return Object.assign({}, d, { LastUpdate: j }); });
        eq(run(d2, { template: 'lights', order: 'usage' }), run(plainD, { template: 'lights', order: 'usage' }), 'garbage LastUpdate ' + JSON.stringify(j));
    });
    /* a scene counts as an actuator */
    var sc = [{ idx: '70', Name: 'Z scene', Type: 'Scene', PlanIDs: ['2'], Favorite: 0, LastUpdate: '2026-12-06 06:00:00' }, { idx: '71', Name: 'A scene', Type: 'Scene', PlanIDs: ['2'], Favorite: 0, LastUpdate: '2026-01-01 06:00:00' }];
    var sres = run([dim(1, 'A', { LastUpdate: '2026-12-06 05:00:00' })], { template: 'lights', order: 'usage' }, sc);
    ok(JSON.stringify(sres.layout.widgets).indexOf('"70"') < JSON.stringify(sres.layout.widgets).indexOf('"71"'), 'a recently switched scene comes first');
    /* a sensor's LastUpdate (a reading) does not reorder it */
    var temps = [dev(11, 'A temp', 'Temp', 'LaCrosse', null, [2], { LastUpdate: '2026-01-01 00:00:00' }), dev(12, 'B temp', 'Temp', 'LaCrosse', null, [2], { LastUpdate: '2026-12-06 00:00:00' }),
                 dev(13, 'C temp', 'Temp', 'LaCrosse', null, [2], { LastUpdate: '2026-06-06 00:00:00' })];
    eq(idxs(run(temps, { template: 'overview', order: 'usage', hero: false })), idxs(run(temps, { template: 'overview', order: 'name', hero: false })), 'sensor readings do not reorder');
    /* a timed-out outdoor sensor is not the hero while another exists */
    var outs = [dev(21, 'A outdoor', 'Temp', 'LaCrosse', null, [4], { HaveTimeout: true }), dev(22, 'B outdoor', 'Temp', 'LaCrosse', null, [4])];
    function heroOf(devs) { var r = run(devs, { template: 'overview', order: 'usage' }); return r.layout.widgets.filter(function (w) { return w.y === 0 && w.config && w.config.deviceIdx; }).map(function (w) { return w.config.deviceIdx; }); }
    ok(heroOf(outs).indexOf('22') >= 0 && heroOf(outs).indexOf('21') < 0, 'hero skips the timed-out sensor: ' + heroOf(outs));
    ok(heroOf([outs[0]]).indexOf('21') >= 0, 'a lone timed-out sensor is still the hero');
    /* the STAT_CAP cut keeps favourites */
    var many = []; for (var i = 0; i < 20; i++) many.push(dev(100 + i, 'Room ' + (i < 10 ? '0' : '') + i, 'Temp', 'LaCrosse', null, [2], i === 19 ? { Favorite: 1 } : {}));
    var cut = function (o) { return JSON.stringify(run(many, Object.assign({ template: 'temperature', hero: false }, o)).layout.widgets).indexOf('"119"') >= 0; };
    ok(cut({ order: 'usage' }), 'the favourite is kept by the cap in usage order');
    ok(!cut({ order: 'name' }), 'name order drops it (the last by name)');

    /* exact boundaries: 24 h and 7 d are inclusive, one second more drops a tier */
    var ref = Date.UTC(2026, 11, 6, 8, 0, 0), SEC = 1000, DAY = 864e5;
    function stampAt(ms) { var d = new Date(ms), p2 = function (n) { return (n < 10 ? '0' : '') + n; };
        return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()) + ' ' + p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes()) + ':' + p2(d.getUTCSeconds()); }
    function tierAt(age, extra) { return P.useTier(Object.assign({ role: 'dimmer', fav: false, dev: { LastUpdate: stampAt(ref - age) } }, extra || {}), ref); }
    eq(tierAt(0), 1, 'newest is tier 1');
    eq(tierAt(DAY), 1, 'exactly 24 h is still tier 1');
    eq(tierAt(DAY + SEC), 0.5, '24 h and 1 s is 0.5');
    eq(tierAt(7 * DAY), 0.5, 'exactly 7 d is still 0.5');
    eq(tierAt(7 * DAY + SEC), 0, '7 d and 1 s is 0');
    /* favourite with a timeout nets -1 and sorts below a plain device; a timed-out device is last in its room */
    eq(P.useTier({ role: 'dimmer', fav: true, dev: { HaveTimeout: true } }, null), -1, 'favourite + timeout = -1');
    var fto = run([dim(1, 'A', { Favorite: 1, HaveTimeout: true }), dim(2, 'B')], { template: 'lights', order: 'usage' });
    eq(idxs(fto), ['2', '1'], 'a favourite with a timeout sorts below a plain device');
    eq(idxs(run([dim(1, 'A', { HaveTimeout: true }), dim(2, 'B'), dim(3, 'C')], { template: 'lights', order: 'usage' })), ['2', '3', '1'], 'a timed-out device is last');
    /* Custom has tier 0 */
    var cu = function (o) { return run(useD, Object.assign({ template: 'custom' }, o)); };
    eq(cu({ order: 'usage' }), cu({ order: 'name' }), 'custom ignores usage');
    /* a door lock is an actuator; a door contact is not */
    var lock = { role: 'light', fav: false, dev: { SwitchType: 'Door Lock', LastUpdate: stampAt(ref) } };
    eq(P.useTier(lock, ref), 1, 'door lock counts as an actuator');
    eq(P.useTier({ role: 'light', fav: false, dev: { SwitchType: 'Door Contact', LastUpdate: stampAt(ref) } }, ref), 0, 'door contact does not');
    eq(P.useTier({ role: 'light', fav: false, dev: { SwitchType: 'Doorbell', LastUpdate: stampAt(ref) } }, ref), 0, 'doorbell does not');
    /* an outlier stamp does not zero the tiers */
    var odd = []; for (var oi = 0; oi < 10; oi++) odd.push(dim(10 + oi, 'N' + oi, { LastUpdate: '2026-12-06 0' + oi + ':00:00' }));
    var oddItems = function (extra) { return odd.concat(extra || []).map(function (d) { return { dev: d }; }); };
    eq(P.newestRef(oddItems()), Date.UTC(2026, 11, 6, 9, 0, 0), 'ten devices: the newest is the reference');
    eq(P.newestRef(oddItems([dim(99, 'Z', { LastUpdate: '2031-01-01 00:00:00' })])), Date.UTC(2026, 11, 6, 9, 0, 0), 'a future stamp is ignored by the reference');
    ok(P.useTier({ role: 'dimmer', fav: false, dev: odd[0] }, P.newestRef(oddItems([dim(99, 'Z', { LastUpdate: '2031-01-01 00:00:00' })]))) === 1, 'an outlier does not zero the tiers');
    eq(P.newestRef([{ dev: dim(1, 'A', { LastUpdate: '2031-01-01 00:00:00' }) }]), Date.UTC(2031, 0, 1), 'a single stamp is the reference');
    /* temperature hero prefers a live thermostat */
    function thermo(t, sp, plan, extra) { return [dev(t, 'T' + t, 'Temp', 'x', null, [plan], extra), dev(sp, 'SP' + sp, 'Setpoint', 'SetPoint', null, [plan], extra)]; }
    var tl = P.generate({ plans: PLANS, devices: thermo(1, 2, 2, { HaveTimeout: true }).concat(thermo(3, 4, 3)), scenes: [], registry: REG }, { template: 'temperature' });
    var combos = tl.layout.widgets.filter(function (w) { return w.type === 'combo-thermostat'; });
    ok(combos.length >= 1 && combos[0].y === 0 && combos[0].config.setpointDeviceIdx === '4', 'the hero thermostat is the live one: ' + JSON.stringify(combos.map(function (w) { return w.config; })));
})();

/* ── one dashboard per room (batch save, summary, ngWizard stamp) ── */
(function () {
    var DATA = function (f) { return { plans: f.plans, devices: JSON.parse(JSON.stringify(f.devices)), scenes: f.scenes || [], registry: REG }; };
    function devIdxOf(res) { var ids = []; res.layout.widgets.forEach(function (w) { if (w.config && w.config.deviceIdx != null) ids.push(String(w.config.deviceIdx)); }); return ids; }
    var data = DATA(FIXTURES.big), pr = P.generatePerRoom(data, { template: 'overview' });
    ok(pr.rooms.length >= 2, 'big fixture gives several room dashboards: ' + pr.rooms.length);
    /* one layout per room, holding only that room's devices; no panel, no hero, no headers */
    pr.rooms.forEach(function (r) {
        var inRoom = FIXTURES.big.devices.filter(function (d) { return (d.PlanIDs || []).map(String).indexOf(r.plan) >= 0; }).map(function (d) { return String(d.idx); });
        devIdxOf(r.result).forEach(function (i) { ok(inRoom.indexOf(i) >= 0, 'room ' + r.name + ' only holds its own devices (' + i + ')'); });
        eq(r.result.panel || null, null, 'no room panel');
        ok(!r.result.layout.widgets.some(function (w) { return w.type === 'text-note'; }), 'no headers');
        ok(r.result.layout.widgets.length >= 2 || (r.result.inRoomWidget || []).length);
        ok(P.layoutValid(r.result.layout.widgets, null), r.name + ' is a valid layout');
    });
    var order = FIXTURES.big.plans.map(function (p) { return p.idx; });
    var got = pr.rooms.map(function (r) { return order.indexOf(r.plan); });
    eq(got, got.slice().sort(function (a, b) { return a - b; }), 'plan order');
    ok(!pr.rooms.some(function (r) { return r.name === '$Hidden Devices'; }), 'the hidden plan is never a room');
    /* a busy room does not collapse into a room widget (cap 24) */
    var r40 = P.generatePerRoom(DATA(FIXTURES.room40), { template: 'lights' });
    ok(r40.rooms.length >= 1 && r40.rooms[0].result.layout.widgets.length > 12, 'room of 24+ shows devices, not one room widget: ' + (r40.rooms[0] && r40.rooms[0].result.layout.widgets.length));
    /* selection, the empty and the small rooms */
    var sel = P.generatePerRoom(data, { template: 'overview', plans: ['2'] });
    eq(sel.rooms.map(function (r) { return r.plan; }), ['2']);
    var tiny = { plans: PLANS, devices: [dev(1, 'Lamp', 'Light/Switch', 'Switch', 'On/Off', [2]), dev(2, 'A', 'Light/Switch', 'Switch', 'On/Off', [3]), dev(3, 'B', 'Light/Switch', 'Switch', 'On/Off', [3])], scenes: [], registry: REG };
    var ts = P.generatePerRoom(tiny, { template: 'lights' });
    eq(ts.rooms.map(function (r) { return r.name; }), ['Kitchen']);
    ok(ts.skippedRooms.some(function (s) { return s.plan === '2' && /one widget/i.test(s.reason); }), 'one widget is skipped with a reason');
    ok(ts.skippedRooms.some(function (s) { return s.plan === '4' && /no devices/i.test(s.reason); }), 'an empty room is skipped with a reason');
    /* the cap of 12 dashboards */
    var plans20 = [], devs20 = [];
    for (var i = 0; i < 20; i++) { plans20.push({ idx: String(100 + i), Name: 'Room ' + i, Order: String(i) }); devs20.push(dev(500 + 2 * i, 'L' + i, 'Light/Switch', 'Switch', 'On/Off', [100 + i]), dev(501 + 2 * i, 'M' + i, 'Light/Switch', 'Switch', 'On/Off', [100 + i])); }
    var big20 = P.generatePerRoom({ plans: plans20, devices: devs20, scenes: [], registry: REG }, { template: 'lights' });
    eq(big20.rooms.length, P.ROOMS_MAX); eq(P.ROOMS_MAX, 12);
    eq(big20.skippedRooms.length, 8); ok(/limit of 12/.test(big20.skippedRooms[0].reason));
    /* generate stays free of the stamp and of the new option unless asked */
    ok(!('ngWizard' in P.generate(data, { template: 'overview' }).layout), 'no stamp in a generated layout');
    ok(!pr.rooms.some(function (r) { return 'ngWizard' in r.result.layout; }));
    /* names */
    eq(P.batchNames(['A', 'B'], undefined, []), ['Nightglass – A', 'Nightglass – B']);
    eq(P.batchNames(['A', 'A', 'B'], 'X ', ['x a', 'X B']), ['X A (2)', 'X A (3)', 'X B (2)'], 'unique against existing and within the batch');
    eq(P.batchNames(['A'], '', []), ['A'], 'an empty prefix is allowed');
    /* layout lints over every per-room layout of the fixtures */
    var linted = 0;
    ['mixed', 'big', 'house', 'ownerish', 'outdoor', 'room40'].forEach(function (fx) {
        ['overview', 'lights'].forEach(function (t) {
            var rowsBy = {};
            ['dense', 'comfortable'].forEach(function (d) {
                var b = P.generatePerRoom(DATA(FIXTURES[fx]), { template: t, density: d });
                b.rooms.forEach(function (r) {
                    var res = r.result, ws = res.layout.widgets, label = fx + '/' + t + '/' + d + '/' + r.name, rows = {};
                    ok(P.layoutValid(ws, null), label + ' valid');
                    ws.forEach(function (w) { (rows[w.y] = rows[w.y] || []).push(w); });
                    var end = 0;
                    Object.keys(rows).forEach(function (y) {
                        var row = rows[y].sort(function (a, b2) { return a.x - b2.x; }), e = 0, six = true, four = true, sum = 0;
                        row.forEach(function (w) { e += w.w; sum += w.w; if (e % 6) six = false; if (e % 4) four = false; end = Math.max(end, w.y + w.h); });
                        ok(six || four || e === 24 && row.length === 2, label + ' row ' + y + ' edges: ' + row.map(function (w) { return w.w; }).join('/'));
                        if (sum < 24) ok(res.warnings.some(function (w) { return w.y === +y && w.gap === 24 - sum; }), label + ' gap is in warnings (y ' + y + ')');
                    });
                    ok(!ws.some(function (w) { return w.type === 'text-note' && w.h === 1; }), label + ' no header (header ratio 0)');
                    rowsBy[d + '|' + r.plan] = end; linted++;
                });
            });
            Object.keys(rowsBy).filter(function (k) { return /^dense/.test(k); }).forEach(function (k) {
                var c = rowsBy[k.replace('dense', 'comfortable')];
                if (c != null) ok(rowsBy[k] <= c, fx + '/' + t + ' ' + k + ': dense (' + rowsBy[k] + ') is not taller than comfortable (' + c + ')');
            });
        });
    });
    ok(linted >= 20, 'per-room lints ran: ' + linted);

    /* batch save */
    function batchEnv(o) {
        o = o || {};
        var env = { calls: [], store: (o.list || []).slice(), n: 0, saves: [] };
        env.listLayouts = function () { env.calls.push('list'); return Promise.resolve(env.store.slice()); };
        env.newId = function () { return 'id-' + (env.n++); };
        env.saveLayout = function (meta, layout) {
            env.calls.push('save:' + meta.name); env.saves.push({ meta: meta, layout: layout }); env.last = layout;
            var k = env.saves.length;
            if (o.failAt === k) return Promise.reject(o.failWith || 'Boom');
            if (o.takeAt === k && !env.taken) { env.taken = true; env.store.push({ id: 'x', name: meta.name }); }
            env.store.push({ id: meta.id, name: meta.name }); return Promise.resolve({ status: 'OK' });
        };
        env.readBack = function () { return Promise.resolve(JSON.stringify(env.last)); };
        return env;
    }
    var entries = P.batchEntries(pr, { prefix: 'NG ', existing: [], template: 'overview', opts: { template: 'overview', density: 'dense' } });
    ok(entries.length === pr.rooms.length && entries.length >= 3, 'entries: ' + entries.length);
    entries.forEach(function (e, i) {
        eq(e.layout.ngWizard.v, 1); eq(e.layout.ngWizard.template, 'overview'); eq(e.layout.ngWizard.plan, pr.rooms[i].plan);
        eq(e.layout.ngWizard.opts.plans, [pr.rooms[i].plan]); eq(e.layout.ngWizard.opts.perRoom, true); eq(e.layout.ngWizard.opts.hero, false);
        ok(e.name.indexOf('NG ') === 0);
    });
    later('batch: all saved, with progress and the stamp', function () {
        var env = batchEnv(), prog = [];
        return P.saveBatchFlow(env, entries, function (i, n, name) { prog.push([i, n, name]); }).then(function (r) {
            eq(r.saved.length, entries.length); eq(r.failed, []); eq(r.notTried, []);
            eq(prog.map(function (p) { return p[0]; }), entries.map(function (e, i) { return i; })); eq(prog[0][1], entries.length); eq(prog[0][2], entries[0].name);
            ok(r.saved.every(function (s) { return s.id && s.meta && s.meta.id === s.id; }));
            env.saves.forEach(function (s) { eq(s.meta.isDefault, false); ok(s.layout.ngWizard && s.layout.ngWizard.v === 1, 'stamp is sent'); });
        });
    });
    later('batch: a failure stops the rest', function () {
        var env = batchEnv({ failAt: 2 });
        return P.saveBatchFlow(env, entries).then(function (r) {
            eq(r.saved.length, 1); eq(r.failed.length, 1); eq(r.failed[0].name, entries[1].name); eq(r.failed[0].reason, 'refused');
            ok(r.failed[0].text.length > 5);
            eq(r.notTried, entries.slice(2).map(function (e) { return e.name; })); eq(env.saves.length, 2);
        });
    });
    later('batch: name_taken is retried once with the suggested name', function () {
        var env = batchEnv({ takeAt: 1 });
        return P.saveBatchFlow(env, entries.slice(0, 2)).then(function (r) {
            eq(r.saved.length, 2); eq(r.saved[0].name, entries[0].name + ' (2)'); eq(r.saved[1].name, entries[1].name); eq(r.failed, []);
        });
    });
    later('batch: create_unknown stops', function () {
        var env = batchEnv({ failAt: 1, failWith: new TypeError('net') });
        return P.saveBatchFlow(env, entries).then(function (r) {
            eq(r.saved.length, 0); eq(r.failed[0].reason, 'create_unknown'); eq(r.notTried.length, entries.length - 1); eq(env.saves.length, 1);
        });
    });
    later('batch: a name taken twice is a failure', function () {
        var env = batchEnv(), calls = 0;
        env.listLayouts = function () { calls++; return Promise.resolve([{ id: 'a', name: entries[0].name }, { id: 'b', name: entries[0].name + ' (2)' }].slice(0, calls === 1 ? 1 : 2)); };
        return P.saveBatchFlow(env, entries.slice(0, 2)).then(function (r) { eq(r.saved.length, 0); eq(r.failed[0].reason, 'name_taken'); eq(r.notTried.length, 1); });
    });
    /* the summary lists saved and failed names with an Open button each, and says nothing is deleted */
    var sm = P.batchSummaryMarkup({ saved: [{ name: 'A <b>', count: 4 }], failed: [{ name: 'B', text: 'It failed.' }], notTried: ['C'] }, 3, win.ngEsc);
    ok(/Saved 1 of 3/.test(sm) && /data-act="open-saved" data-v="0"/.test(sm) && /A &lt;b&gt;/.test(sm) && !/<b>/.test(sm), 'summary escapes and has an Open button');
    ok(/Not saved: B/.test(sm) && /Not tried: C/.test(sm) && /Delete unwanted ones from the Dynamic Dashboard menu/.test(sm));
    var sv = P.batchSaveMarkup({ names: ['A', 'B'], prefix: 'P"' }, win.ngEsc);
    ok(/Save 2 new dashboards/.test(sv) && !/data-act="(replace|download|undo)"/.test(sv) && !/Save and edit/.test(sv) && /P&quot;/.test(sv) && /no undo/i.test(sv), 'batch save step: only Save N');
    var sv0 = P.batchSaveMarkup({ names: [], prefix: 'P' }, win.ngEsc);
    ok(/No room has enough devices for its own dashboard/.test(sv0) && /data-act="saveall"[^>]*data-off="1"[^>]*disabled/.test(sv0) && /aria-describedby="dzw-nosave"/.test(sv0) && /id="dzw-nosave"/.test(sv0), 'zero rooms: the Save button is disabled and a hint says why');
    ok(!/<button[^>]*data-act="saveall"(?![^>]*disabled)/.test(sv0), 'zero rooms: no live save button');
    ok(!/disabled/.test(sv), 'one or more rooms: the Save button is live');
    ok(/aria-pressed="true"[^>]*data-act="prroom" data-v="0"/.test(P.roomChipsMarkup(pr, 0, win.ngEsc)), 'room chips are toggle buttons');

    /* the stamp: single saves, the read-back, replace/undo, export, and Custom ignores it */
    var single = P.generate(data, { template: 'overview' }), st = P.wizardStamp('overview', { template: 'overview', density: 'dense', plans: null, cap: 48, selection: { a: 1 } });
    eq(st.v, 1); eq(st.template, 'overview'); eq('plan' in st, false); eq('selection' in st.opts, false, 'only custom keeps its selection'); eq(st.opts.density, 'dense');
    eq(P.wizardStamp('climate', {}).template, 'temperature');
    var stamped = P.stampLayout(single.layout, st);
    ok(!('ngWizard' in single.layout), 'stampLayout copies'); eq(stamped.widgets, single.layout.widgets);
    ok(P.layoutValid(stamped.widgets, null));
    eq(JSON.parse(P.buildExport('n', 1, stamped)).layout.ngWizard, st, 'download keeps the stamp');
    eq(P.selectionFromResult({ layout: stamped }, 'custom'), P.selectionFromResult({ layout: single.layout }, 'custom'), 'Custom ignores the stamp');
    later('stamp: saved layout reads back with the key', function () {
        var env = batchEnv();
        return P.saveFlow(env, 'Stamped', stamped).then(function (r) { ok(r.ok); eq(JSON.parse(JSON.stringify(env.last)).ngWizard, st); });
    });
    later('stamp: replace and undo compare the stamped layout', function () {
        var env = makeUpdateEnv();
        return P.updateFlow(env, TARGET, stamped, baselineOf(env)).then(function (r) {
            ok(r.ok, 'replace ok: ' + r.reason); eq(r.written, JSON.stringify(stamped)); ok(JSON.parse(env.server.layout).ngWizard);
            return P.undoFlow(env, r.backup, r.written, r.sent).then(function (u) { ok(u.ok, 'undo ok: ' + u.reason); eq(env.server.layout, OLD_LAYOUT); });
        });
    });
})();

/* ── phone target (two-column packing, designWidth 600) ── */
(function () {
    var TPLS = ['overview', 'lights', 'energy', 'temperature', 'weather', 'system', 'insights', 'custom'];
    var ES_L = { idP1: 1417, idSolar: '1661', idGas: 1434, idWater: 1536, idOutsideTempSensor: 1452, idBatterySoc: 2170, idBatteryWatt: 2169, idBatteryEnergyIn: -1, idBatteryEnergyOut: 0, idBatteryVolt: '', idExtra1: 2174, Extra1Icon: 'car', idExtra2: 1685, Extra2Icon: 'heater', idExtra3: -1, idTextSensor: 1672, idAirco: [] };
    var H5_OK = /^(dz-room|quick-stat|quick-actions|kwh-top-consumers|activity-log|domoticz-log|battery-monitor|timeout-monitor|google-calendar|rss-feed|html-widget|iframe-embed|image-widget|dz-favorites)$/;
    function dataOf(fx) { var f = FIXTURES[fx]; return { plans: f.plans, devices: JSON.parse(JSON.stringify(f.devices)), scenes: f.scenes || [], registry: REG, cameras: f.cameras, forecastLocation: f.forecastLocation, isAdmin: f.isAdmin, energySettings: fx === 'ownerish' ? ES_L : f.energySettings }; }
    function rowsOf(res) {
        var ys = {};
        res.layout.widgets.forEach(function (w) { (ys[w.y] = ys[w.y] || []).push(w); });
        return Object.keys(ys).map(Number).sort(function (a, b) { return a - b; }).map(function (y) { return ys[y].sort(function (a, b) { return a.x - b.x; }); });
    }
    function height(res) { return res.layout.widgets.reduce(function (a, w) { return Math.max(a, w.y + w.h); }, 0); }
    var runs = 0, rowTotal = 0, forced = 0;
    function lint(res, label, tpl) {
        var rows = rowsOf(res), hdr = 0, content = 0;
        ok(!res.panel, label + ' no side panel');
        eq(res.layout.designWidth, 600, label + ' designWidth');
        invariants(res, REG, { cap: 200 }, label);
        rows.forEach(function (row, ri) {
            var isHdr = row.length === 1 && row[0].type === 'text-note' && row[0].h === 1;
            if (isHdr) { hdr++; eq(row[0].w, 24, label + ' header is full width'); return; }
            content++; rowTotal++;
            var atMax = row.every(function (w) { var L = P.limitsFor(w.type, !!(w.config && w.config.compact), REG); return w.w === L.maxW; });
            var edges = [], e = 0, sum = 0;
            row.forEach(function (w) { e += w.w; edges.push(e); sum += w.w; });
            var okEdges = row.length <= 2 && edges.every(function (v) { return v === 12 || v === 24; });
            if (!okEdges) { ok(atMax, label + ' row ' + ri + ' is 1-2 cells on 0/12/24 or every cell at its maxW: ' + row.map(function (w) { return w.type + ':' + w.w; }).join(' ')); forced++; }
            if (24 - sum >= 6) ok(atMax, label + ' gap ' + (24 - sum) + ' only where every cell is at its maxW: ' + row.map(function (w) { return w.type + ':' + w.w; }).join(' '));
            row.forEach(function (w) {
                var L = P.limitsFor(w.type, !!(w.config && w.config.compact), REG);
                if (L.minW > 12) eq(w.w, Math.min(24, Math.max(L.minW, w.w)), label + ' minW-forced');
                ok((w.h >= 2 && w.h <= 4) || H5_OK.test(w.type), label + ' height ' + w.h + ' of ' + w.type);
            });
        });
        ok(hdr * 6 <= height(res) - hdr + 6, label + ' header ratio ' + hdr + ' headers over ' + (height(res) - hdr));
        runs++;
    }
    var tallies = {};
    ['mixed', 'big', 'house', 'ownerish', 'outdoor'].forEach(function (fx) {
        TPLS.forEach(function (t) {
            if (t === 'custom') return;
            var hs = {};
            ['dense', 'comfortable'].forEach(function (d) {
                var ph = P.generate(dataOf(fx), { template: t, density: d, target: 'phone' }), de = P.generate(dataOf(fx), { template: t, density: d });
                lint(ph, fx + '/' + t + '/' + d, t);
                /* the desktop output is untouched by the option: an explicit desktop target, an unknown one and none are the same layout */
                eq(P.generate(dataOf(fx), { template: t, density: d, target: 'desktop' }), de, fx + '/' + t + '/' + d + ' desktop target is the default');
                eq(P.generate(dataOf(fx), { template: t, density: d, target: 'tablet' }), de, fx + '/' + t + '/' + d + ' unknown target is desktop');
                ok(!('designWidth' in de.layout), 'no designWidth on the desktop');
                eq(ph.placed.length, de.placed.length, fx + '/' + t + '/' + d + ' the same widgets are placed');
                hs[d] = height(ph);
                tallies[fx + '/' + t + '/' + d] = [rowsOf(ph).length, rowsOf(de).length];
            });
            ok(hs.dense <= hs.comfortable, fx + '/' + t + ' phone: dense is not taller than comfortable (' + hs.dense + ' vs ' + hs.comfortable + ')');
        });
    });
    ok(runs >= 70, 'phone lint ran: ' + runs);
    ok(rowTotal > 300, 'phone rows checked: ' + rowTotal);
    /* a phone layout has more rows than the desktop one */
    ok(tallies['mixed/overview/dense'][0] > tallies['mixed/overview/dense'][1], 'overview: more rows on the phone ' + JSON.stringify(tallies['mixed/overview/dense']));
    /* the wall panel has no phone target; the room panel is off whatever the option says */
    var wp = P.generate(dataOf('mixed'), { template: 'wallpanel', target: 'phone' });
    ok(!('designWidth' in wp.layout), 'wall panel ignores the phone target');
    eq(wp, P.generate(dataOf('mixed'), { template: 'wallpanel' }), 'wall panel is the same with the phone target');
    eq(P.normaliseOpts({ template: 'overview', target: 'phone', roomPanel: 'all' }).roomPanel, 'off', 'phone forces the room panel off');
    eq(P.normaliseOpts({ template: 'overview', target: 'phone' }).target, 'phone');
    eq(P.normaliseOpts({ template: 'wallpanel', target: 'phone' }).target, 'desktop');
    eq(P.normaliseOpts({}).target, 'desktop');
    var big = P.generate(dataOf('big'), { template: 'overview', target: 'phone', roomPanel: 'all' });
    ok(!big.panel && big.layout.widgets.every(function (w) { return w.x + w.w <= 24; }), 'phone with the panel option: no side panel');
    /* a widget whose minW is over 12 goes full width; one with a maxW under 12 stays within it */
    var one = P.generate({ plans: [], devices: [{ idx: '1', Name: 'Lamp', Type: 'Lighting 2', SubType: 'AC', SwitchType: 'On/Off', Used: 1, Status: 'On' }, { idx: '2', Name: 'Lamp 2', Type: 'Lighting 2', SubType: 'AC', SwitchType: 'On/Off', Used: 1, Status: 'On' }], scenes: [], registry: REG }, { template: 'lights', target: 'phone', hero: false, headers: false });
    eq(one.layout.widgets.map(function (w) { return w.x + ':' + w.w; }), ['0:12', '12:12'], 'two tiles are [12,12]');
    var wide = P.generate({ plans: [], devices: [{ idx: '1', Name: 'Lamp', Type: 'Lighting 2', SubType: 'AC', SwitchType: 'On/Off', Used: 1, Status: 'On' }], scenes: [], registry: REG }, { template: 'lights', target: 'phone', hero: false, headers: false });
    eq(wide.layout.widgets.length, 1); ok(wide.layout.widgets[0].w <= 24);
    var tallMin = { get: function (t) { var d = REG.get(t); return t === 'dz-device' ? Object.assign({}, d, { minW: 7, maxW: 12 }) : d; } };
    var forcedRes = P.generate({ plans: [], devices: one.placed.length ? [{ idx: '1', Name: 'Lamp', Type: 'Lighting 2', SubType: 'AC', SwitchType: 'On/Off', Used: 1, Status: 'On' }, { idx: '2', Name: 'Lamp 2', Type: 'Lighting 2', SubType: 'AC', SwitchType: 'On/Off', Used: 1, Status: 'On' }] : [], scenes: [], registry: tallMin }, { template: 'lights', target: 'phone', hero: false, headers: false });
    eq(forcedRes.layout.widgets.map(function (w) { return w.x + ':' + w.w; }), ['0:24', '0:24'], 'a widget with minW over 12 goes full width');
    /* the options reach the saved stamp and the generate key */
    eq(P.wizardStamp('overview', { template: 'overview', target: 'phone' }).opts.target, 'phone', 'the stamp carries the target');
    ok(P.genKeyOf({ target: 'phone' }, null) !== P.genKeyOf({ target: 'desktop' }, null), 'the generate key covers the target');
    /* per room: every room's dashboard is a phone layout */
    var pr = P.generatePerRoom(dataOf('big'), { template: 'overview', target: 'phone', cap: 48 });
    ok(pr.rooms.length > 0 && pr.rooms.every(function (r) { return r.result.layout.designWidth === 600 && !r.result.panel; }), 'per room: phone layouts');
    var stp = P.batchEntries(pr, { prefix: 'P', existing: [], template: 'overview', opts: { template: 'overview', target: 'phone' } });
    ok(stp.every(function (e) { return e.layout.ngWizard.opts.target === 'phone'; }), 'per room: the stamp carries the target');
    /* a sample, for the report */
    if (process.env.DZW_SAMPLE) console.log(JSON.stringify(P.generate(dataOf('mixed'), { template: process.env.DZW_SAMPLE, density: 'dense', target: 'phone' }).layout.widgets.map(function (w) { return [w.type, w.x, w.y, w.w, w.h].join(' '); }), null, 1), JSON.stringify(tallies));
})();

console.log('dashboard-wizard tests passed: ' + checks + ' checks');
}, function (e) { console.error('FAIL ' + (e && e.stack || e)); process.exit(1); });
