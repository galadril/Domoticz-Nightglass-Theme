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

/* ── WebSocket wrapper, with a fake native WebSocket and a minimal document ── */
(function () {
    var created = [];
    var throwOnAdd = false;
    function FakeWS(url, protocols) {
        this.url = url;
        this.args = Array.prototype.slice.call(arguments);
        this.listeners = {};
        created.push(this);
    }
    FakeWS.CONNECTING = 0; FakeWS.OPEN = 1; FakeWS.CLOSING = 2; FakeWS.CLOSED = 3;
    FakeWS.prototype.addEventListener = function (type, fn) {
        if (throwOnAdd) throw new Error('addEventListener failed');
        (this.listeners[type] = this.listeners[type] || []).push(fn);
    };
    var NativeWS = FakeWS;
    var timers = [];
    var w = {
        WebSocket: NativeWS,
        addEventListener: function () {},
        getComputedStyle: function () { return { position: 'static' }; }
    };
    var doc = {
        documentElement: {}, body: null, hidden: false,
        addEventListener: function () {},
        querySelector: function () { return null; }
    };
    var c = vm.createContext({
        window: w, document: doc, navigator: { onLine: true },
        setTimeout: function (fn, ms) { timers.push({ fn: fn, ms: ms }); return timers.length; },
        clearTimeout: function () {}
    });
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'js', 'connection-banner.js'), 'utf8'), c);
    var W = w.WebSocket;
    assert.notStrictEqual(W, NativeWS, 'WebSocket is wrapped');

    ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED'].forEach(function (k, i) {
        assert.strictEqual(W[k], i, 'constant ' + k + ' preserved');
    });
    var a = new W('ws://h/json');
    assert.ok(a instanceof NativeWS, 'instance is a native WebSocket');
    assert.ok(a instanceof W, 'instance is a wrapper instance');

    var b = new W('ws://h/json', ['p1', 'p2']);
    assert.deepStrictEqual(b.args, ['ws://h/json', ['p1', 'p2']], 'url and protocols passed through');
    var cc = new W('ws://h/json');
    assert.strictEqual(cc.args.length, 1, 'no protocols argument invented');

    created.length = 0;
    ['ws://h/json', 'wss://h/dz/json', 'ws://h/json?x=1', 'ws://h/json/'].forEach(function (u) {
        var s = new W(u);
        assert.ok(s.listeners.open && s.listeners.close && s.listeners.error, 'tracked: ' + u);
    });
    ['ws://h/other', 'ws://h/jsonx', 'ws://h/x/json/y', 'ws://h/'].forEach(function (u) {
        var s = new W(u);
        assert.deepStrictEqual(Object.keys(s.listeners), [], 'ignored: ' + u);
    });

    throwOnAdd = true;
    var t;
    assert.doesNotThrow(function () { t = new W('ws://h/json'); }, 'wrapper survives addEventListener throwing');
    assert.ok(t instanceof NativeWS, 'socket still returned when tracking fails');
    throwOnAdd = false;

    /* a tracked socket closing without ever opening arms the banner timer */
    var before = timers.length;
    var d = new W('ws://h/json');
    d.listeners.close[0]();
    assert.ok(timers.length > before, 'close of a tracked socket reaches the monitor');
})();
