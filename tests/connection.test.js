/* Connection banner tests: node tests/connection.test.js
   Loads src/js/connection-banner.js into a vm with no document (so only the
   pure state machine is exported) and drives it with fake timers. */
'use strict';
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var win = {};
var ctx = vm.createContext({ window: win, setTimeout: setTimeout, clearTimeout: clearTimeout });
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'js', 'connection-banner.js'), 'utf8'), ctx);
var P = win._ngConnPure;
assert.ok(P && typeof P.createMonitor === 'function', 'pure API exported');

function harness() {
    var now = 0, timers = [], id = 0, views = [];
    var m = P.createMonitor({
        setTimer: function (fn, ms) { id++; timers.push({ id: id, at: now + ms, fn: fn }); return id; },
        clearTimer: function (i) { timers = timers.filter(function (t) { return t.id !== i; }); },
        onChange: function (v) { views.push(v.visible + ':' + v.kind); }
    });
    return {
        m: m, views: views,
        advance: function (ms) {
            now += ms;
            var due;
            while ((due = timers.filter(function (t) { return t.at <= now; }).sort(function (a, b) { return a.at - b.at; })[0])) {
                timers = timers.filter(function (t) { return t !== due; });
                due.fn();
            }
        },
        pending: function () { return timers.length; }
    };
}

/* nothing happens before any socket resolved */
var h = harness();
h.advance(60000);
assert.deepStrictEqual(h.views, [], 'no banner before the first attempt resolves');
h.m.socketOpened();
h.advance(60000);
assert.deepStrictEqual(h.views, [], 'healthy connection: no banner');

/* brief reconnect (< 3 s) never flashes */
h.m.socketClosed(true);
h.advance(2900);
h.m.socketOpened();
h.advance(10000);
assert.deepStrictEqual(h.views, [], 'reconnect under 3 s stays silent');

/* a sustained loss shows after the delay, then confirms and hides */
h.m.socketClosed(true);
h.advance(2999);
assert.strictEqual(h.m.view().visible, false);
h.advance(1);
assert.deepStrictEqual(h.views, ['true:lost']);
h.m.socketOpened();
assert.deepStrictEqual(h.views, ['true:lost', 'true:restored']);
h.advance(P.DONE_MS);
assert.deepStrictEqual(h.views, ['true:lost', 'true:restored', 'false:lost']);

/* hidden tab / unload never show */
h = harness();
h.m.socketOpened();
h.m.setHidden(true);
h.m.socketClosed(true);
h.advance(20000);
assert.deepStrictEqual(h.views, [], 'hidden tab: no banner');
h.m.setHidden(false);
h.advance(2999);
assert.deepStrictEqual(h.views, [], 'visible again: delay restarts');
h.advance(1);
assert.deepStrictEqual(h.views, ['true:lost']);
h = harness();
h.m.socketOpened();
h.m.socketClosed(true);
h.m.unload();
h.advance(20000);
assert.deepStrictEqual(h.views, [], 'unloading page: no banner');
h.m.unload(false);

/* a failed first attempt counts as lost; offline/online */
h = harness();
h.m.socketClosed(false);
h.advance(3000);
assert.deepStrictEqual(h.views, ['true:lost'], 'first attempt failed');
h.m.alive();
assert.strictEqual(h.m.view().kind, 'restored', 'a live update clears the loss');
h = harness();
h.m.socketOpened();
h.m.setOffline(true);
h.advance(3000);
assert.deepStrictEqual(h.views, ['true:lost'], 'offline shows the banner');
h.m.setOffline(false);
assert.strictEqual(h.m.view().kind, 'restored');

/* a second socket keeps the connection alive */
h = harness();
h.m.socketOpened(); h.m.socketOpened();
h.m.socketClosed(true);
h.advance(10000);
assert.deepStrictEqual(h.views, [], 'one of two sockets still open');

/* setting off hides and suppresses */
h = harness();
h.m.socketOpened(); h.m.socketClosed(true);
h.m.setEnabled(false);
h.advance(10000);
assert.deepStrictEqual(h.views, [], 'disabled: no banner');
h.m.setEnabled(true);
h.advance(3000);
assert.deepStrictEqual(h.views, ['true:lost'], 're-enabled while still lost');
h.m.setEnabled(false);
assert.strictEqual(h.m.view().visible, false, 'disabling hides it');

console.log('connection tests passed');
