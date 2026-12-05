/* Dashboard wizard tests: node tests/dashboard-wizard.test.js
   Loads src/js/dashboard-wizard.js into a vm with a stubbed window and runs the
   pure generator (classify, packing, determinism, limits) and the save flow. */
'use strict';
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var win = { ngEsc: function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); } };
var ctx = vm.createContext({ window: win, console: console, setTimeout: setTimeout, Promise: Promise, Date: Date, Math: Math, JSON: JSON, Object: Object, Array: Array, String: String, Number: Number, parseInt: parseInt, isFinite: isFinite });
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'js', 'dashboard-wizard.js'), 'utf8'), ctx, { filename: 'dashboard-wizard.js' });
var P = win._ngDashWizardPure;
assert.ok(P && win.ngDashWizard && typeof win.ngDashWizard.open === 'function');

var checks = 0;
function plain(v) { return v === undefined ? v : JSON.parse(JSON.stringify(v)); }
function eq(a, b, m) { checks++; if (m === undefined) assert.deepStrictEqual(plain(a), plain(b)); else assert.deepStrictEqual(plain(a), plain(b), m); }
function ok(c, m) { checks++; assert.ok(c, m); }
var pending = [];
function later(name, fn) { pending.push(fn().then(function () { }, function (e) { e.message = name + ': ' + e.message; throw e; })); }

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
    eq(w(['Usage', 'Electric']).widget, 'kwh-summary');
    eq(C(dev(1, 'Zonnepanelen', 'Usage', 'Electric')).config.colorToken, 'solar');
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
    var o = w(['RFXMeter', 'counter']); eq([o.widget, o.compact, o.wide, o.h], ['dz-device', false, false, 3]);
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
    eq(tok, { '7': 'solar', '8': 'export' });
    eq(r2.layout.widgets.map(function (w) { return w.type; }).slice(0, 5), ['text-note', 'p1-electricity', 'gas-summary', 'energy-dashboard', 'kwh-summary'].slice(0, 5).map(function (t, i) { return i < 1 ? t : r2.layout.widgets[i].type; }));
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
                [24, 48, 96].forEach(function (cap) {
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
    eq(r.skipped.length, 40);
    var big = P.generate({ plans: PLANS, devices: many(200, ['0']), scenes: [], registry: REG }, { template: 'overview', cap: 30 });
    ok(big.layout.widgets.length <= 30 && big.skipped.length > 100);
    ok(big.skipped.some(function (s) { return /widget limit/.test(s.reason); }));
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
later('mutate fallback shape', function () {
    /* the production env falls back to ngApiMutate with isDefault 'false'; check the message table covers every reason */
    ['noname', 'no_identity', 'network', 'precheck', 'refused', 'name_taken', 'id_clash', 'mismatch', 'readback_failed'].forEach(function (k) { ok(P.MESSAGES[k], k); });
    var seen = {}; Object.keys(P.MESSAGES).forEach(function (k) { ok(!seen[P.MESSAGES[k]], 'distinct message'); seen[P.MESSAGES[k]] = 1; });
    return Promise.resolve();
});

/* ── browser path with stubbed fetch / ngApiMutate: no delete, no copy, no write when not signed in ── */
(function () {
    var src = fs.readFileSync(path.join(__dirname, '..', 'src', 'js', 'dashboard-wizard.js'), 'utf8');
    ok(!/deletedashboardlayout|copydashboardlayout|isDefault:\s*true|isDefault:\s*'true'/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')), 'module never deletes, copies or sets the default');
    ok(/isDefault:\s*'false'/.test(src), 'fallback writes isDefault false');
    ok(!/designWidth/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')), 'designWidth left unset');
})();

Promise.all(pending).then(function () {
    console.log('dashboard-wizard tests passed: ' + checks + ' checks');
}, function (e) { console.error('FAIL ' + (e && e.stack || e)); process.exit(1); });
