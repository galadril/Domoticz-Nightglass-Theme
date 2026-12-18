/* Long-session leak tests (#325): node tests/leaks.test.js
   Loads the real modules into a vm with a stubbed window/document that counts
   timers, listeners and observers, then simulates many route changes, device
   updates and popup opens and checks that nothing grows with them. */
'use strict';
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var SRC = path.join(__dirname, '..', 'src', 'js');
var passed = 0;
function test(name, fn) {
    try { fn(); passed++; }
    catch (e) { console.error('FAIL: ' + name + '\n' + (e && e.stack || e)); process.exitCode = 1; }
}

/* Anything the modules poke at that the tests do not care about. */
function stub() {
    return new Proxy(function () {}, {
        get: function (t, k) {
            if (k === Symbol.toPrimitive) return function () { return ''; };
            if (k === 'then') return undefined;
            if (k === 'length') return 0;
            return stub();
        },
        apply: function () { return stub(); },
        construct: function () { return stub(); },
        set: function () { return true; }
    });
}

/* Listener registry: type -> [fn]. */
function Listeners() {
    var m = {};
    return {
        add: function (t, fn) { (m[t] = m[t] || []).indexOf(fn) < 0 && m[t].push(fn); },
        remove: function (t, fn) { m[t] = (m[t] || []).filter(function (f) { return f !== fn; }); },
        count: function (t) { return (m[t] || []).length; },
        total: function () { return Object.keys(m).reduce(function (n, k) { return n + m[k].length; }, 0); },
        fire: function (t, ev) { (m[t] || []).slice().forEach(function (f) { f(ev || {}); }); }
    };
}

/* A fake element that counts its own listeners. */
function fakeEl(extra) {
    var l = Listeners();
    var el = {
        isConnected: true, style: {}, dataset: {}, children: [],
        classList: { add: function () {}, remove: function () {}, contains: function () { return false; }, toggle: function () {} },
        addEventListener: l.add, removeEventListener: l.remove, _l: l,
        querySelector: function () { return null; }, querySelectorAll: function () { return []; },
        closest: function () { return null; }, appendChild: function () {}, offsetWidth: 0, offsetHeight: 0
    };
    return Object.assign(el, extra || {});
}

/* Sandbox with counted timers, listeners and observers, and an Angular
   $rootScope whose $on registrations are visible to the test. */
function sandbox(opts) {
    opts = opts || {};
    var docL = Listeners(), winL = Listeners(), rsL = {};
    var timers = {}, nextId = 1, observers = 0, now = 1e12;
    var elements = opts.elements || {};
    var rs = {
        $on: function (t, fn) { (rsL[t] = rsL[t] || []).push(fn); return function () {}; },
        $watch: function () {}, $applyAsync: function () {}, $$phase: null
    };
    var doc = {
        readyState: opts.readyState || 'complete', hidden: !!opts.hidden, currentScript: null,
        addEventListener: docL.add, removeEventListener: docL.remove,
        getElementById: function (id) { return elements[id] || null; },
        querySelector: function (s) { return (opts.query && opts.query(s)) || null; },
        querySelectorAll: function () { return []; },
        createElement: function () { return fakeEl(); },
        head: { appendChild: function () {} },
        documentElement: { style: { setProperty: function () {} }, classList: { toggle: function () {}, contains: function () { return false; } } }
    };
    doc.body = fakeEl({ contains: function () { return true; } });
    var win = {
        document: doc, addEventListener: winL.add, removeEventListener: winL.remove,
        location: { href: 'http://h/', pathname: '/', hash: '#/Dashboard' },
        localStorage: { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {} },
        navigator: { userAgent: '', platform: '' }, console: console,
        fetch: function () { return Promise.reject(new Error('offline')); },
        MutationObserver: function () { observers++; this.observe = function () {}; this.disconnect = function () {}; },
        IntersectionObserver: function () { observers++; this.observe = function () {}; this.unobserve = function () {}; this.disconnect = function () {}; },
        matchMedia: function () { return { matches: false, addListener: function () {}, addEventListener: function () {} }; },
        requestAnimationFrame: function (fn) { return setTimeout(fn, 16); },
        setTimeout: function (fn, ms) { var id = nextId++; timers[id] = { fn: fn, ms: ms, every: false }; return id; },
        setInterval: function (fn, ms) { var id = nextId++; timers[id] = { fn: fn, ms: ms, every: true }; return id; },
        clearTimeout: function (id) { delete timers[id]; },
        clearInterval: function (id) { delete timers[id]; },
        ngLog: function () {},
        ngWhenAngular: function (cb) { cb(rs); },
        angular: {
            element: function () {
                return { injector: function () { return { get: function (n) { if (n === '$rootScope') return rs; return stub(); } }; },
                         scope: function () { return opts.scope || null; } };
            }
        },
        $: opts.$ || stub()
    };
    win.window = win;
    win.sessionStorage = win.localStorage;
    var DateStub = function () { return new Date(now); };
    DateStub.now = function () { return now; };
    win.Date = DateStub;
    ['Promise', 'URL', 'JSON', 'Object', 'Array', 'Math', 'parseInt', 'parseFloat', 'String', 'RegExp', 'Error',
     'isNaN', 'Number', 'Boolean', 'Set', 'Map', 'WeakMap', 'Symbol', 'encodeURIComponent', 'decodeURIComponent'
    ].forEach(function (n) { win[n] = global[n]; });
    Object.assign(win, opts.globals || {});
    var ctx = vm.createContext(win);
    (opts.modules || []).forEach(function (n) {
        vm.runInContext(fs.readFileSync(path.join(SRC, n + '.js'), 'utf8'), ctx, { filename: n + '.js' });
    });
    return {
        win: win, doc: doc, docL: docL, winL: winL, rs: rs, elements: elements,
        emit: function (t, a, b) { (rsL[t] || []).slice().forEach(function (f) { f({}, a, b); }); },
        timers: function () { return Object.keys(timers).length; },
        intervals: function () { return Object.keys(timers).filter(function (k) { return timers[k].every; }).length; },
        timersAt: function (ms) { return Object.keys(timers).filter(function (k) { return timers[k].ms === ms; }).length; },
        /* run every currently pending one-shot timer once (intervals stay) */
        flush: function () {
            var ids = Object.keys(timers);
            ids.forEach(function (id) {
                var t = timers[id];
                if (!t) return;
                if (!t.every) delete timers[id];
                try { t.fn(); } catch (e) { /* module code under a stub */ }
            });
            return ids.length;
        },
        advance: function (ms) { now += ms; },
        observers: function () { return observers; }
    };
}

/* ── sparklines: the state flash must not stack listeners ───────── */
test('sparklines: 200 device updates add at most one animationend listener per card', function () {
    var card = fakeEl();
    card.classList = { add: function () {}, remove: function () {}, contains: function (c) { return c === 'itemBlock'; } };
    var sb = sandbox({ modules: ['core', 'sparklines'], globals: { _dzFindCard: undefined } });
    sb.win._dzFindCard = function () { return card; };
    for (var i = 0; i < 200; i++) {
        sb.emit('device_update', { idx: 7, Name: 'x', Status: 'On', SwitchType: 'On/Off', Data: 'On' });
        sb.advance(2000);                 /* past FLASH_MIN_INTERVAL */
        sb.flush();                       /* the setTimeout(0) that applies the class */
    }
    assert.ok(card._l.count('animationend') <= 1, 'animationend listeners: ' + card._l.count('animationend'));
});

test('sparklines: a hidden tab flashes nothing (no animationend would ever fire)', function () {
    var card = fakeEl();
    var sb = sandbox({ modules: ['sparklines'], hidden: true });
    sb.win._dzFindCard = function () { return card; };
    var before = sb.timers();
    for (var i = 0; i < 100; i++) {
        sb.emit('device_update', { idx: 7, Status: 'On', SwitchType: 'On/Off' });
        sb.advance(2000);
    }
    sb.flush();
    assert.strictEqual(card._l.count('animationend'), 0);
    assert.ok(sb.timers() <= before, 'no timers queued by hidden updates');
});

/* ── dd-enhance: init() runs per Dashboard visit ───────────────── */
test('dd-enhance: 50 Dashboard visits leave one drag handler pair and one unsaved poll', function () {
    var handlers = {};     /* "event.ns" -> count, as jQuery would hold them */
    var jq = function () {
        var api = {
            on: function (ev) { handlers[ev] = (handlers[ev] || 0) + 1; return api; },
            off: function (ns) {
                Object.keys(handlers).forEach(function (k) { if (k.slice(-ns.length) === ns) delete handlers[k]; });
                return api;
            }
        };
        return api;
    };
    var toolbar = fakeEl();
    var page = fakeEl({ querySelector: function (s) { return s === '.dd-toolbar' ? toolbar : null; } });
    var sb = sandbox({
        modules: [], $: jq, scope: {},
        query: function (s) { return s === '.dd-page' ? page : (s === '.dd-toolbar' ? toolbar : null); }
    });
    sb.win.$ = jq;
    vm.runInContext(fs.readFileSync(path.join(SRC, 'dd-enhance.js'), 'utf8'), vm.createContext(sb.win), { filename: 'dd-enhance.js' });
    for (var i = 0; i < 50; i++) {
        sb.emit('$routeChangeSuccess', { $$route: { originalPath: '/Dashboard' } });
        for (var r = 0; r < 4; r++) sb.flush();
    }
    assert.strictEqual(handlers['dragstart.ddEnhance'], 1, 'dragstart handlers: ' + handlers['dragstart.ddEnhance']);
    assert.strictEqual(handlers['dragstop.ddEnhance'], 1, 'dragstop handlers: ' + handlers['dragstop.ddEnhance']);
    assert.ok(sb.intervals() <= 1, 'intervals: ' + sb.intervals());
});

/* ── command palette: the 50 ms trigger retry ──────────────────── */
test('command-palette: route changes on a page without #tbFiltSearch do not start endless 50 ms loops', function () {
    var sb = sandbox({ modules: [], readyState: 'complete' });
    var win = sb.win;
    /* a few helpers the module expects at load */
    win.$ = stub();
    vm.runInContext(fs.readFileSync(path.join(SRC, 'command-palette.js'), 'utf8'), vm.createContext(win), { filename: 'command-palette.js' });
    for (var i = 0; i < 50; i++) {
        sb.emit('$routeChangeSuccess');
        for (var r = 0; r < 600 && sb.timersAt(50) > 0; r++) sb.flush();
        assert.strictEqual(sb.timersAt(50), 0, 'route ' + i + ': 50 ms retry still running after 600 rounds');
    }
});

/* ── room-filter: one pass per burst of device updates ─────────── */
test('room-filter: 100 device updates queue a single 80 ms pass', function () {
    var sb = sandbox({ modules: [] });
    vm.runInContext(fs.readFileSync(path.join(SRC, 'room-filter.js'), 'utf8'), vm.createContext(sb.win), { filename: 'room-filter.js' });
    sb.flush();
    var base = sb.timersAt(80);
    for (var i = 0; i < 100; i++) sb.emit('device_update', { idx: i });
    assert.strictEqual(sb.timersAt(80) - base, 1, 'pending 80 ms timers: ' + (sb.timersAt(80) - base));
    sb.flush();
    for (var j = 0; j < 100; j++) sb.emit('device_update', { idx: j });
    assert.strictEqual(sb.timersAt(80), 1, 'a second burst queues one pass again');
});

/* ── popups: document drag listeners follow their canvas ───────── */
test('popups: 50 popup opens leave no document listeners behind once the old canvas is gone', function () {
    var sb = sandbox({ modules: [], readyState: 'loading' });
    vm.runInContext(fs.readFileSync(path.join(SRC, 'popups.js'), 'utf8'), vm.createContext(sb.win), { filename: 'popups.js' });
    var dragTypes = ['mousemove', 'mouseup', 'touchmove', 'touchend'];
    function drag() { return dragTypes.reduce(function (n, t) { return n + sb.docL.count(t); }, 0); }
    var canvases = [];
    for (var i = 0; i < 50; i++) {
        var c = fakeEl();
        canvases.push(c);
        sb.win._dzDocDrag(c, dragTypes.map(function (t) { return [t, function () {}]; }));
        if (i > 0) canvases[i - 1].isConnected = false;       /* popup rebuilt: previous canvas detached */
        sb.docL.fire('mousemove', {});                          /* any pointer movement */
        sb.docL.fire('touchmove', {});
        sb.docL.fire('mouseup', {});
        sb.docL.fire('touchend', {});
    }
    assert.ok(drag() <= dragTypes.length, 'document drag listeners: ' + drag());
});

test('popups: a live canvas still drags', function () {
    var sb = sandbox({ modules: [], readyState: 'loading' });
    vm.runInContext(fs.readFileSync(path.join(SRC, 'popups.js'), 'utf8'), vm.createContext(sb.win), { filename: 'popups.js' });
    var moves = 0, c = fakeEl();
    sb.win._dzDocDrag(c, [['mousemove', function () { moves++; }]]);
    sb.docL.fire('mousemove', {});
    sb.docL.fire('mousemove', {});
    assert.strictEqual(moves, 2);
    c.isConnected = false;
    sb.docL.fire('mousemove', {});
    assert.strictEqual(moves, 2, 'detached owner: handler no longer runs');
    assert.strictEqual(sb.docL.count('mousemove'), 0, 'and is unbound');
});

/* ── settings panel: rebuilt on every visit of the settings page ─ */
test('search.js: 50 settings-page visits keep one document click handler for the colour pickers', function () {
    var sb = sandbox({ modules: ['core', 'search'], readyState: 'loading' });
    var P = sb.win._ngSettingsPure;
    assert.ok(P && P._state.initColorPickers, 'initColorPickers is exposed');
    var base = sb.docL.count('click');
    for (var i = 0; i < 50; i++) {
        P._state.initColorPickers({ querySelectorAll: function () { return []; } });
    }
    assert.strictEqual(sb.docL.count('click') - base, 1, 'document click handlers added: ' + (sb.docL.count('click') - base));
});

test('search.js: the settings sub-tab click handler is bound once per element', function () {
    var subTabs = fakeEl();
    var content = fakeEl({ querySelector: function (s) { return s === '.sub-tabs' ? subTabs : null; } });
    var sb = sandbox({ modules: ['core', 'search'], readyState: 'loading', elements: { settingscontent: content } });
    for (var i = 0; i < 20; i++) sb.win._ngSettingsPure._state.hookOtherTabs();
    assert.strictEqual(subTabs._l.count('click'), 1, 'click handlers: ' + subTabs._l.count('click'));
});

/* ── popups: the real RGBW build (colour wheel + white warmth bar) ─ */
test('popups: 40 real RGBW popup opens keep the document listener count bounded', function () {
    var elements = {};
    var p = fakeEl({ querySelector: function () { return null; }, querySelectorAll: function () { return []; },
                     appendChild: function () {}, set innerHTML(v) {}, get innerHTML() { return ''; } });
    elements.rgbw_popup = p;
    var sb = sandbox({ modules: [], readyState: 'complete', elements: elements,
                       globals: { ShowRGBWPopup: function () {} } });
    function canvas() {
        return fakeEl({ width: 200, height: 200,
            getBoundingClientRect: function () { return { left: 0, top: 0, width: 200, height: 200 }; },
            getContext: function () { return stub(); } });
    }
    vm.runInContext(fs.readFileSync(path.join(SRC, 'popups.js'), 'utf8'), vm.createContext(sb.win), { filename: 'popups.js' });
    assert.ok(sb.win.ShowRGBWPopup && sb.win.ShowRGBWPopup._ngHooked, 'ShowRGBWPopup hooked');
    var types = ['mousemove', 'mouseup', 'touchmove', 'touchend'];
    function drag() { return types.reduce(function (n, t) { return n + sb.docL.count(t); }, 0); }
    var prev = [];
    for (var i = 0; i < 40; i++) {
        prev.forEach(function (c) { c.isConnected = false; });      /* the rebuild replaced the old canvases */
        var wheel = canvas(), warm = canvas();
        elements['ng-rgbw-canvas'] = wheel;
        elements['ng-rgbw-warmth-canvas'] = warm;
        prev = [wheel, warm];
        sb.win.ShowRGBWPopup({}, 5, 0, 100, 50, '{"m":3,"r":255,"g":0,"b":0}', i % 2 ? 'RGBW' : 'RGBWW', 'x');
        /* pointer activity after each open lets stale handlers unbind themselves */
        types.forEach(function (t) { sb.docL.fire(t, { clientX: 1, clientY: 1 }); });
    }
    assert.ok(drag() > 0, 'the build did bind its drag handlers (test drives the real code path)');
    assert.ok(drag() <= 2 * types.length * 2, 'document drag listeners after 40 opens: ' + drag());
});

/* ── icons.js: the icon observer must not turn every update into a burst ─ */
function iconsSandbox() {
    var captured = null;
    var sb = sandbox({ modules: [], readyState: 'complete', globals: {} });
    sb.doc.documentElement.classList.add = function () {};
    sb.doc.documentElement.classList.remove = function () {};
    sb.win.MutationObserver = function (cb) { captured = cb; this.observe = function () {}; this.disconnect = function () {}; };
    vm.runInContext(fs.readFileSync(path.join(SRC, 'icons.js'), 'utf8'), vm.createContext(sb.win), { filename: 'icons.js' });
    return { sb: sb, fire: function (muts) { captured(muts); } };
}
function node(type, ownUi) {
    return { nodeType: type, parentNode: null, closest: function () { return ownUi ? {} : null; },
             classList: { contains: function () { return false; } } };
}
test('icons: text nodes and own-UI redraws start no burst; real elements still do', function () {
    var t = iconsSandbox();
    t.sb.flush();                                   /* settle the init timers */
    var base = t.sb.timers();
    var el = node(1, false), wrap = node(1, true);
    t.fire([{ type: 'childList', target: el, addedNodes: [node(3, false)], removedNodes: [] }]);
    t.fire([{ type: 'childList', target: wrap, addedNodes: [node(1, false)], removedNodes: [] }]);  /* sparkline svg in its wrap */
    t.fire([{ type: 'childList', target: el, addedNodes: [node(1, true)], removedNodes: [] }]);     /* footer added */
    assert.strictEqual(t.sb.timers(), base, 'no burst timers: ' + (t.sb.timers() - base));
    t.fire([{ type: 'childList', target: el, addedNodes: [node(1, false)], removedNodes: [] }]);
    assert.ok(t.sb.timers() > base, 'a real added element still schedules a burst');
});

test('icons: burst and safety timers do nothing in a hidden tab', function () {
    var t = iconsSandbox();
    var work = 0;
    t.sb.win._dzExtraProcessors = [function () { work++; }];
    t.sb.doc.hidden = true;
    t.fire([{ type: 'childList', target: node(1, false), addedNodes: [node(1, false)], removedNodes: [] }]);
    t.sb.flush();
    assert.strictEqual(work, 0, 'extra processors ran while hidden');
    t.sb.doc.hidden = false;
    t.fire([{ type: 'childList', target: node(1, false), addedNodes: [node(1, false)], removedNodes: [] }]);
    t.sb.flush();
    assert.ok(work > 0, 'and run when visible');
});

/* ── core.js ngFetch ─────────────────────────────────────────────── */
test('core: ngFetch aborts a hung request and frees the caller', function () {
    var aborted = false;
    var sb = sandbox({ modules: [], globals: {
        AbortController: function () { this.signal = {}; this.abort = function () { aborted = true; }; },
        fetch: function () { return new Promise(function () {}); } } });
    vm.runInContext(fs.readFileSync(path.join(SRC, 'core.js'), 'utf8'), vm.createContext(sb.win), { filename: 'core.js' });
    var rejected = null;
    sb.win.ngFetch('x').catch(function (e) { rejected = e; });
    sb.flush();                                    /* fire the timeout */
    return Promise.resolve().then(function () {}).then(function () {
        assert.ok(aborted, 'AbortController.abort called');
        assert.ok(rejected && /timeout/.test(rejected.message), 'rejected with a timeout');
    });
});

/* ── one state-flash implementation (core.js ngFlashCard) ─────────── */
test('core: ngFlashCard keeps one listener, ignores child animations, skips hidden tabs', function () {
    var sb = sandbox({ modules: ['core'] });
    var cls = {};
    var card = fakeEl();
    card.classList = { add: function (c) { cls[c] = 1; }, remove: function () { for (var i = 0; i < arguments.length; i++) delete cls[arguments[i]]; }, contains: function (c) { return !!cls[c]; } };
    for (var i = 0; i < 100; i++) sb.win.ngFlashCard(card, i % 2 ? 'dz-flash-on' : 'dz-flash-off');
    assert.strictEqual(card._l.count('animationend'), 1, 'listeners: ' + card._l.count('animationend'));
    card._l.fire('animationend', { target: {} });                   /* a child's animation bubbling up */
    assert.ok(cls['dz-flash-on'] || cls['dz-flash-off'], 'child animation does not end the flash');
    card._l.fire('animationend', { target: card });
    assert.ok(!cls['dz-flash-on'] && !cls['dz-flash-off'], 'own animationend clears it');
    assert.strictEqual(card._l.count('animationend'), 0);
    sb.doc.hidden = true;
    sb.win.ngFlashCard(card, 'dz-flash-on');
    assert.strictEqual(card._l.count('animationend'), 0, 'hidden: nothing bound');
});

/* ── command-palette / attention: per-update work is coalesced ────── */
test('notifications: the injectButton retry chain is capped', function () {
    var sb = sandbox({ modules: [], readyState: 'complete' });
    vm.runInContext(fs.readFileSync(path.join(SRC, 'notifications.js'), 'utf8'), vm.createContext(sb.win), { filename: 'notifications.js' });
    for (var r = 0; r < 200 && sb.timersAt(150) > 0; r++) sb.flush();
    assert.strictEqual(sb.timersAt(150), 0, '150 ms injectButton retry still running after 200 rounds');
});

if (!process.exitCode) console.log('leak tests passed (' + passed + ')');
