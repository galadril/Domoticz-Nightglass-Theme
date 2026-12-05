/* Wind glyph tests: node tests/wind.test.js */
'use strict';
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var vm = require('vm');
var win = { addEventListener: function () {}, _dzExtraProcessors: [] };
var noop = function () {};
var doc = { addEventListener: noop, readyState: 'loading', documentElement: { classList: { add: noop, contains: function () { return false; } } },
    body: null, hidden: false, querySelector: function () { return null; }, querySelectorAll: function () { return []; }, getElementById: function () { return null; } };
win.MutationObserver = function () { this.observe = noop; this.disconnect = noop; };
win.IntersectionObserver = win.MutationObserver;
win.requestAnimationFrame = noop;
win.setTimeout = noop; win.setInterval = noop; win.clearTimeout = noop;
win.localStorage = { getItem: function () { return null; }, setItem: noop };
win.ngWhenAngular = noop; win.jQuery = win.$ = undefined;
win.navigator = { language: 'en-US' };
win.window = win; win.document = doc;
var ctx = vm.createContext(win);
try {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'js', 'icons.js'), 'utf8'), ctx);
} catch (e) { console.log("load err:", e.message); }
var f = win._dzWindPure && win._dzWindPure.windGlyphTransform;
assert.ok(f, 'windGlyphTransform exposed');
var cases = { 0: 'rotate(90deg)', 45: 'rotate(-45deg) scaleX(-1)', 90: 'rotate(0deg) scaleX(-1)',
    135: 'rotate(45deg) scaleX(-1)', 180: 'rotate(270deg)', 225: 'rotate(315deg)', 270: 'rotate(0deg)', 315: 'rotate(45deg)' };
Object.keys(cases).forEach(function (k) { assert.strictEqual(f(+k), cases[k], 'bearing ' + k); });
assert.strictEqual(f(360), 'rotate(90deg)');
assert.strictEqual(f(-90), 'rotate(0deg)');
assert.strictEqual(f('90'), 'rotate(0deg) scaleX(-1)');
[NaN, 'x', null, undefined, '', Infinity].forEach(function (v) { assert.strictEqual(f(v), null); });
/* PNG path (dashboard, Dynamic Dashboard, floorplan): fa-wind, same transform as the native path */
var parse = win._dzWindPure.resolveIcon, fromStr = win._dzWindPure.windRotationFromStr;
assert.ok(parse && fromStr, 'resolveIcon / windRotationFromStr exposed');
var ese = parse('images/WindESE.png');
assert.strictEqual(ese.type, 'wind');
assert.strictEqual(ese.cls, 'fa-solid fa-wind dz-fa-device dz-wind');
assert.strictEqual(ese.dir, 'ESE');
[['N', 0], ['E', 90], ['ESE', 112], ['S', 180], ['W', 270], ['NNW', 337]].forEach(function (c) {
    var r = parse('images/Wind' + c[0] + '.png');
    assert.strictEqual(r.cls, 'fa-solid fa-wind dz-fa-device dz-wind', c[0]);
    assert.strictEqual(fromStr(r.dir), c[1], 'letters ' + c[0]);
    assert.strictEqual(f(fromStr(r.dir)), f(c[1]), 'same transform as native for ' + c[0]);
});
assert.strictEqual(f(112), 'rotate(22deg) scaleX(-1)');
assert.strictEqual(f(112.5), 'rotate(22.5deg) scaleX(-1)');
assert.strictEqual(fromStr('XYZ'), null);
/* windTransformForIcon: the device's own bearing wins over the letters; O follows the UI language */
var wi = win._dzWindPure.windTransformForIcon;
assert.ok(wi, 'windTransformForIcon exposed');
win.angular = { element: function () { return { scope: function () { return { device: { Type: 'Wind', Direction: '90' } }; } }; } };
assert.strictEqual(wi({}, 'W'), f(90), 'device bearing beats letters');
win.angular = undefined;
assert.strictEqual(wi({}, 'E'), f(90), 'no device: letters');
assert.strictEqual(wi({}, 'O'), f(90), 'en: O = East');
win.navigator.language = 'fr-FR';
assert.strictEqual(wi({}, 'O'), f(270), 'fr: O = West');
assert.strictEqual(wi({}, 'NO'), f(315), 'fr: NO = NW');
win.navigator.language = 'en-US';
console.log('wind tests passed');
