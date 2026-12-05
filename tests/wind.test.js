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
console.log('wind tests passed');
