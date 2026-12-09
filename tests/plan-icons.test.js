/* Floorplan icons with "Device Icons" off (#318): node tests/plan-icons.test.js */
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
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'js', 'icons.js'), 'utf8'), ctx);
var proc = win._dzWindPure && win._dzWindPure.processSVGImageEl;
assert.ok(proc, 'processSVGImageEl exposed');

function fakeImage(href) {
    var attrs = { href: href, width: '32', height: '32' };
    return {
        nodeName: 'image', style: {}, attrs: attrs,
        getAttribute: function (k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
        getAttributeNS: function () { return null; },
        setAttribute: function (k, v) { attrs[k] = String(v); }
    };
}
/* off: the plan keeps Domoticz's own icon: no attribute, no hidden <image> */
win.dzNightglassSettings = { get: function (k) { return k === 'deviceIcons' ? false : undefined; } };
var off = fakeImage('images/Light48_On.png');
assert.strictEqual(proc(off), false);
assert.strictEqual(off.style.opacity, undefined, 'original <image> not hidden');
assert.strictEqual(off.attrs['data-dz-replaced'], undefined);
assert.strictEqual(off.attrs['data-dz-skipped'], undefined, 'not marked skipped, so turning the setting on later still replaces it');

/* the injected off-state CSS also undoes an already replaced <image> */
var search = fs.readFileSync(path.join(__dirname, '..', 'src', 'js', 'search.js'), 'utf8');
assert.ok(/image\[data-dz-replaced\] \{ opacity: 1 !important/.test(search), 'off CSS restores replaced <image>');
assert.ok(/\.dz-fp-icon-wrap \{ display: none !important/.test(search), 'off CSS hides the foreignObject');
console.log('plan-icons tests passed');
