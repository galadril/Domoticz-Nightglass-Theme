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
var ALL = ['overview', 'lights', 'energy', 'climate'];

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
    room40: { plans: PLANS, devices: lights40(), scenes: [] }
};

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
    eq(w(['Setpoint', 'SetPoint']).widget, 'setpoint');
    eq(w(['Baro', '']).widget, 'baro');
    ['Temp', 'Temp + Humidity', 'Temp + Humidity + Baro', 'Wind', 'Rain', 'UV'].forEach(function (t) {
        var r = w([t, 'x']); eq([r.widget, r.h, r.compact, r.wide], ['dz-device', 3, false, false], t);
    });
    ['On/Off', 'Push On Button', 'Push Off Button', 'Contact', 'Door Contact', 'Motion Sensor'].forEach(function (s) {
        var r = w(['Light/Switch', 'Switch', s]); eq([r.widget, r.compact, r.h], ['dz-device', true, 2], s);
        eq(r.config.compact, undefined);
    });
    ['Dimmer', 'Selector'].forEach(function (s) { var r = w(['Light/Switch', 'Switch', s]); eq([r.widget, r.compact, r.h], ['dz-device', false, 3], s); });
    eq(w(['Light/Switch', 'Switch', 'Blinds']).compact, false);
    eq(w(['Color Switch', 'RGBWW', 'Dimmer']).compact, false);
    ['Text', 'Alert'].forEach(function (s) { var r = w(['General', s]); eq([r.widget, r.wide, r.h], ['dz-device', true, 2], s); });
    eq(w(['Group', '']).widget, 'dz-scene');
    eq(w(['Scene', '']).config, { sceneIdx: '1' });
    var o = w(['RFXMeter', 'counter']); eq([o.widget, o.role, o.compact, o.wide, o.h], ['dz-device', 'meter', false, false, 3]);
})();

/* ── skips, compact, headers, cap, hero ── */
(function () {
    var r = P.generate({ plans: PLANS, devices: small().devices, scenes: small().scenes, registry: REG }, { template: 'overview' });
    var names = r.placed.map(function (p) { return p.name; });
    ok(names.indexOf('$secret') < 0 && names.indexOf('Hidden one') < 0 && names.indexOf('Unused') < 0, 'skips');
    eq(r.skipped.map(function (s) { return s.name; }).sort(), ['$secret', 'Hidden one', 'Unused']);
    var lamp = r.layout.widgets.filter(function (w) { return w.config.deviceIdx === '1'; })[0];
    eq([lamp.config.compact, lamp.w, lamp.h], [true, 2, 2]);
    var hdr = r.layout.widgets.filter(function (w) { return w.type === 'text-note'; })[0];
    eq([hdr.w, hdr.h, hdr.config.fontSize, hdr.config.textAlign], [24, 1, 16, 'left']);
    ok(!('designWidth' in r.layout)); eq([r.layout.version, r.layout.columns], [2, 24]);
    /* hero: clock, outdoor temp, p1, no combo here (Temp living + Thermostat pair though) */
    var first = r.layout.widgets.filter(function (w) { return w.y === 0; });
    eq(first[0].type, 'clock'); eq(first[0].w, 4);
    ok(first.some(function (w) { return w.type === 'p1-electricity'; }));
    ok(first.some(function (w) { return w.type === 'combo-thermostat'; }));
    eq(P.generate({ plans: PLANS, devices: small().devices, scenes: [], registry: REG }, { hero: false }).layout.widgets.filter(function (w) { return w.type === 'clock'; }).length, 0);
    /* kWh token override */
    var r2 = P.generate({ plans: PLANS, devices: small().devices, scenes: [], registry: REG }, { template: 'energy', kwhTokens: { '8': 'export', '7': 'bogus' } });
    var tok = {}; r2.layout.widgets.forEach(function (w) { if (w.type === 'kwh-summary') tok[w.config.deviceIdx] = w.config.colorToken; });
    eq(tok, { '7': 'solar' }, 'only the kWh meter is a kwh-summary; a bogus token is ignored');
    eq(r2.layout.widgets.map(function (w) { return w.type; }), ['text-note', 'p1-electricity', 'gas-summary', 'energy-dashboard', 'kwh-summary', 'dz-device']);
    eq(r2.layout.widgets[5].config, { deviceIdx: '8' }, 'Usage meter is a normal device tile');
    var order = r2.placed.map(function (p) { return p.type; });
    ok(order.indexOf('p1-electricity') < order.indexOf('gas-summary') && order.indexOf('gas-summary') < order.indexOf('energy-dashboard') && order.indexOf('energy-dashboard') < order.indexOf('kwh-summary'), 'energy order');
    /* lights template: lights, dimmers, scenes only */
    var r3 = P.generate({ plans: PLANS, devices: small().devices, scenes: small().scenes, registry: REG }, { template: 'lights' });
    eq(r3.placed.map(function (p) { return p.role; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).sort(), ['dimmer', 'light', 'scene']);
    /* climate */
    var r4 = P.generate({ plans: PLANS, devices: small().devices, scenes: small().scenes, registry: REG }, { template: 'climate' });
    ok(r4.placed.every(function (p) { return ['combo', 'setpoint', 'temp', 'weather', 'baro'].indexOf(p.role) >= 0; }));
    /* rooms and favourites */
    var r5 = P.generate({ plans: PLANS, devices: small().devices, scenes: small().scenes, registry: REG }, { template: 'lights', plans: ['3'], unassigned: false });
    ok(r5.placed.every(function (p) { return p.section === '3'; }));
    var dv = small().devices; dv[0].Favorite = 1;
    eq(P.generate({ plans: PLANS, devices: dv, scenes: [], registry: REG }, { template: 'lights', favoritesOnly: true }).placed.map(function (p) { return p.idx; }), ['1']);
})();

/* ── combo-thermostat pairing ── */
(function () {
    function gen(devs) { return P.generate({ plans: PLANS, devices: devs, scenes: [], registry: REG }, { template: 'climate' }); }
    var one = gen([dev(1, 'T', 'Temp', 'x', null, [2]), dev(2, 'SP', 'Setpoint', 'SetPoint', null, [2])]);
    eq(one.layout.widgets.filter(function (w) { return w.type !== 'text-note'; }).map(function (w) { return [w.type, w.config]; }),
       [['combo-thermostat', { tempDeviceIdx: '1', setpointDeviceIdx: '2' }]]);
    var amb = gen([dev(1, 'T1', 'Temp', 'x', null, [2]), dev(3, 'T2', 'Temp', 'x', null, [2]), dev(2, 'SP', 'Setpoint', 'SetPoint', null, [2])]);
    eq(amb.layout.widgets.filter(function (w) { return w.type !== 'text-note'; }).map(function (w) { return w.type; }).sort(), ['dz-device', 'dz-device', 'setpoint']);
    var other = gen([dev(1, 'T1', 'Temp', 'x', null, [3]), dev(2, 'SP', 'Setpoint', 'SetPoint', null, [2])]);
    ok(other.layout.widgets.some(function (w) { return w.type === 'setpoint'; }));
    var shared = gen([dev(1, 'T1', 'Temp', 'x', null, [2]), dev(2, 'SP', 'Setpoint', 'SetPoint', null, [2]), dev(3, 'SP2', 'Setpoint', 'SetPoint', null, [2])]);
    eq(shared.layout.widgets.filter(function (w) { return w.type === 'combo-thermostat'; }).length, 0, 'one temp claimed twice stays ambiguous');
})();

/* ── invariants ── */
function invariants(res, regOrNull, o, label) {
    var ws = res.layout.widgets, ids = {};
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
    ws.forEach(function (w) { (rows[w.y] = rows[w.y] || []).push(w); });
    var ys = Object.keys(rows).map(Number).sort(function (a, b) { return a - b; }), y = 0;
    ys.forEach(function (ry) {
        eq(ry, y, label + ' contiguous y');
        var row = rows[ry].sort(function (a, b) { return a.x - b.x; }), x = 0;
        row.forEach(function (w) { eq(w.x, x, label + ' gaps only at row end'); x += w.w; eq(w.h, row[0].h, label + ' one h per row'); });
        y += row[0].h;
    });
    var seen = {};
    res.placed.forEach(function (p) { ok(!seen[p.id], 'placed unique'); seen[p.id] = 1; });
}
Object.keys(FIXTURES).forEach(function (fx) {
    ALL.forEach(function (tpl) {
        ['comfortable', 'dense'].forEach(function (dens) {
            [true, false].forEach(function (compact) {
                [24, 48].forEach(function (cap) {
                    [REG, null].forEach(function (reg) {
                        var o = { template: tpl, density: dens, compact: compact, cap: cap };
                        var res = P.generate({ plans: FIXTURES[fx].plans, devices: FIXTURES[fx].devices, scenes: FIXTURES[fx].scenes, registry: reg }, o);
                        invariants(res, reg, { cap: cap }, fx + '/' + tpl + '/' + dens + '/' + cap + (reg ? '/reg' : '/fb'));
                    });
                });
            });
        });
    });
});
eq(P.generate({ plans: [], devices: [], scenes: [], registry: REG }, {}).layout.widgets, []);
/* a room with 40 lights collapses to one dz-room under a header */
(function () {
    var r = P.generate({ plans: PLANS, devices: lights40(), scenes: [], registry: REG }, { template: 'lights' });
    eq(r.layout.widgets.map(function (w) { return w.type; }), ['text-note', 'dz-room']);
    eq(r.layout.widgets[1].config, { planIdx: '2' });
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
    eq(sectionCounts(e).energy, 12, 'energy section: 12 incl. the energy dashboard');
    eq(e.skipped.length, 9); ok(e.skipped.every(function (s) { return /^Over the section limit/.test(s.reason); }));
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
    for (var p = 1; p <= 13; p++) plans.push({ idx: String(p), Name: 'P' + p, Order: String(p) });
    for (var p2 = 1; p2 <= 12; p2++) devs.push(dev(2000 + p2, 'One ' + p2, 'Light/Switch', 'Switch', 'Dimmer', [p2]));
    for (var k = 0; k < 20; k++) devs.push(dev(2100 + k, 'Crowd ' + k, 'Light/Switch', 'Switch', 'Dimmer', [13]));
    var r = P.generate({ plans: plans, devices: devs, scenes: [], registry: REG }, { template: 'lights', cap: 24 });
    ok(r.layout.widgets.length <= 24);
    eq(r.inRoomWidget, []); eq(r.skipped.length, 20);
    ok(r.skipped.every(function (s) { return /widget limit/.test(s.reason) && /^Crowd/.test(s.name); }));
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
    var by = {}; r.placed.forEach(function (p) { by[p.idx] = p.type + '/' + p.role; });
    eq(by['1'], 'kwh-summary/kwh'); eq(by['2'], 'dz-device/meter'); eq(by['3'], 'kwh-summary/kwh'); eq(by['4'], 'dz-device/meter');
    ok(!by['5'], 'a lamp is not an energy item');
    eq(r.skipped, []);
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
    ['dz-device', 'dz-scene', 'dz-room', 'text-note', 'clock', 'p1-electricity', 'gas-summary', 'kwh-summary', 'setpoint', 'combo-thermostat', 'baro', 'energy-dashboard'].forEach(function (t) {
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
    var devs = [dev(1, evil, 'Light/Switch', 'Switch', 'Dimmer', [2]), dev(2, 'ok', 'Temp', 'x', null, [2])];
    var plans = [{ idx: '2', Name: evil + 'Room <b>x</b>', Order: '1' }];
    var r = P.generate({ plans: plans, devices: devs, scenes: [], registry: REG }, {});
    var html = P.previewHtml(r, { esc: win.ngEsc });
    ok(html.indexOf('<img') < 0 && html.indexOf('&lt;img') >= 0, 'preview escapes names');
    var hdr = r.layout.widgets.filter(function (w) { return w.type === 'text-note'; })[0];
    ok(!/[<>]/.test(hdr.config.content), 'header text has no markup: ' + hdr.config.content);
    eq(P.headerText('<img src=x onerror=1>', 'Room'), 'Room');
    eq(P.headerText('A & B', 'Room'), 'A & B');
    /* & and quotes: escaped once in the text-note content, and they decode back to the original text */
    var nm = 'Tom & Jerry\'s "den"';
    eq(P.headerText(nm, 'Room'), nm);
    var r2 = P.generate({ plans: [{ idx: '2', Name: nm, Order: '1' }], devices: [dev(1, 'x', 'Temp', 'x', null, [2])], scenes: [], registry: REG }, {});
    var h2 = r2.layout.widgets.filter(function (w) { return w.type === 'text-note'; })[0];
    eq(h2.config.content, 'Tom &amp; Jerry&#39;s &quot;den&quot;');
    eq(h2.config.content.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'), nm);
    ok(!/[<>]/.test(h2.config.content));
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
    ]).then(function (r) { eq(r.map(function (x) { return x.reason; }), ['refused', 'network', 'id_clash', 'noname']); });
});
later('message table', function () {
    ['noname', 'no_identity', 'network', 'precheck', 'refused', 'no_helper', 'name_taken', 'id_clash', 'mismatch', 'readback_failed'].forEach(function (k) { ok(P.MESSAGES[k], k); });
    var seen = {}; Object.keys(P.MESSAGES).forEach(function (k) { ok(!seen[P.MESSAGES[k]], 'distinct message'); seen[P.MESSAGES[k]] = 1; });
    return Promise.resolve();
});

/* ── browser path: stubbed fetch and ngApiMutate, the full save flow ── */
(function () {
    var src = fs.readFileSync(path.join(__dirname, '..', 'src', 'js', 'dashboard-wizard.js'), 'utf8');
    var code = src.replace(/\/\*[\s\S]*?\*\//g, '');
    ok(!/deletedashboardlayout|copydashboardlayout|isDefault:\s*true|isDefault:\s*'true'/.test(code), 'module never deletes, copies or sets the default');
    ok(!/designWidth/.test(code), 'designWidth left unset');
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
            return reply(200, { status: 'OK', result: { id: w.saved && w.saved.id, layout: w.saved && w.saved.layout } });
        }
        if (param === 'getversion') return reply(200, { status: 'OK', Revision: 18714, version: '2026.4 (build 18714)' });
        return reply(200, { status: 'OK', result: [] });
    };
    if (cfg.noMutate) delete win.ngApiMutate;
    else win.ngApiMutate = function (p) {
        w.writes = w.writes || []; w.writes.push(JSON.parse(JSON.stringify(p)));
        if (cfg.mutate) return cfg.mutate(p, w);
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
    }).then(function (x) { eq(x.r.reason, 'network'); eq(x.w.store.length, 1); onlySafeWrites(x.w, ['old-1']); });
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
    console.log('dashboard-wizard tests passed: ' + checks + ' checks');
}, function (e) { console.error('FAIL ' + (e && e.stack || e)); process.exit(1); });
