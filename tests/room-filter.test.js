/* Room filter type-label tests: node tests/room-filter.test.js
   Extracts getDeviceTypeLabel from src/js/room-filter.js and checks that all
   counter-style meters land in one 'Counter' group whatever their SwitchType. */
'use strict';
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var src = fs.readFileSync(path.join(__dirname, '..', 'src/js/room-filter.js'), 'utf8');
var m = /function getDeviceTypeLabel\(device\) \{[\s\S]*?\r?\n    \}\r?\n/.exec(src);
assert(m, 'getDeviceTypeLabel not found');
var label = new Function(m[0] + '; return getDeviceTypeLabel;')();

assert.strictEqual(label({ Type: 'RFXMeter', SubType: 'RFXMeter counter', SwitchType: 'Energy' }), 'Counter');
assert.strictEqual(label({ Type: 'RFXMeter', SubType: 'RFXMeter counter', SwitchType: 'Gas' }), 'Counter');
assert.strictEqual(label({ Type: 'RFXMeter', SubType: 'RFXMeter counter' }), 'Counter');
assert.strictEqual(label({ Type: 'General', SubType: 'Counter Incremental', SwitchType: 'Counter Incremental' }), 'Counter');
assert.strictEqual(label({ Type: 'Managed Counter', SubType: 'Managed Counter' }), 'Counter');
assert.strictEqual(label({ Type: 'Lighting 2', SubType: 'AC', SwitchType: 'Dimmer' }), 'Dimmer');
assert.strictEqual(label({ Type: 'General', SubType: 'Pressure' }), 'Pressure');
assert.strictEqual(label({ Type: 'Energy', SubType: 'kWh' }), 'Energy');
/* #171: scope of the plain Dashboard. DD on/off x room selected/not x favourites default. */
var ms = /function dashboardScope\(s\) \{[\s\S]*?\r?\n    \}\r?\n/.exec(src);
assert(ms, 'dashboardScope not found');
var mo = /function shouldLoadAllDevices\(dd, path, routeScoped\) \{[\s\S]*?\r?\n    \}\r?\n/.exec(src);
assert(mo, 'shouldLoadAllDevices not found');
var fns = new Function(ms[0] + mo[0] + '; return { scope: dashboardScope, load: shouldLoadAllDevices };')();
function sc(dd, rooms, fav, expl) {
    return fns.scope({ dd: dd, onDashboard: true, roomsActive: rooms, favorites: fav, favExplicit: !!expl });
}
/* DD off, no filter: favourites only (Domoticz default) */
assert.strictEqual(sc(false, false, true).favoritesApplied, true);
/* DD off, room selected: all devices of the room, favourites default bypassed */
assert.strictEqual(sc(false, true, true).favoritesApplied, false);
/* ... unless the user asked for favourites explicitly */
assert.strictEqual(sc(false, true, true, true).favoritesApplied, true);
/* room cleared again: default returns */
assert.strictEqual(sc(false, false, true).favoritesApplied, true);
/* user chose "All": stays all */
assert.strictEqual(sc(false, false, false).favoritesApplied, false);
assert.strictEqual(sc(false, true, false).favoritesApplied, false);
/* DD on: unchanged, the flag is applied as is */
assert.strictEqual(sc(true, false, true).favoritesApplied, true);
assert.strictEqual(sc(true, true, true).favoritesApplied, true);
assert.strictEqual(sc(true, true, false).favoritesApplied, false);
/* off the Dashboard the flag is a plain user filter */
assert.strictEqual(fns.scope({ dd: false, onDashboard: false, roomsActive: true, favorites: true }).favoritesApplied, true);
/* loading: Dashboard loads all used devices with DD on or off; other routes untouched */
['dashboard', ''].forEach(function (p) {
    assert.strictEqual(fns.load(false, p, true), true);
    assert.strictEqual(fns.load(true, p, true), true);
    assert.strictEqual(fns.load(false, p, false), true);
});
['lightswitches', 'utility', 'temperature', 'weather', 'scenes'].forEach(function (p) {
    assert.strictEqual(fns.load(false, p, true), false);
    assert.strictEqual(fns.load(false, p, false), false);
    assert.strictEqual(fns.load(true, p, true), false);
    assert.strictEqual(fns.load(true, p, false), true, 'DD on: service patch stays unconditional');
});
assert.strictEqual(fns.scope({ dd: false, onDashboard: true }).loadAll, true);
assert.strictEqual(fns.scope({ dd: false, onDashboard: false }).loadAll, false);
/* Clear all / chip removal: DD off on the Dashboard the favourites default is the baseline */
var mb = /function favoritesBaseline\(dd, onDashboard\) \{[\s\S]*?\r?\n    \}\r?\n/.exec(src);
assert(mb, 'favoritesBaseline not found');
var baseline = new Function(mb[0] + '; return favoritesBaseline;')();
assert.strictEqual(baseline(false, true), true, 'DD off Dashboard: clear returns to favourites');
assert.strictEqual(baseline(true, true), false, 'DD on: clear means no favourites filter');
assert.strictEqual(baseline(false, false), false, 'other routes: favourites is a plain filter');
assert.strictEqual(baseline(true, false), false);
/* the baseline state is not an active user filter, but is still applied */
assert.strictEqual(sc(false, false, baseline(false, true)).favoritesApplied, true);
assert.strictEqual(sc(false, true, baseline(false, true)).favoritesApplied, false, 'room selected, not explicit');

/* The route-scoped argument is load-bearing: per-request patches (sendRequest,
   getJson) pass true, the loadFavorites service patches pass false. */
function firstScopeArg(anchor) {
    var out = [], re = new RegExp(anchor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), hit;
    while ((hit = re.exec(src))) {
        var tail = src.slice(hit.index, hit.index + 900);
        var a = /shouldLoadAllDevices\([^;]*?,\s*(true|false)\s*\)/.exec(tail);
        assert(a, 'no shouldLoadAllDevices call after ' + anchor);
        out.push(a[1]);
    }
    assert(out.length > 0, 'anchor not found: ' + anchor);
    return out;
}
firstScopeArg('api.sendRequest = function').forEach(function (v) { assert.strictEqual(v, 'true', 'sendRequest patch must be route-scoped'); });
firstScopeArg('ls.getJson = function').forEach(function (v) { assert.strictEqual(v, 'true', 'getJson patch must be route-scoped'); });
firstScopeArg('svc.loadFavorites = function').forEach(function (v) { assert.strictEqual(v, 'false', 'loadFavorites patch must not be route-scoped'); });
console.log('room-filter tests passed');
