/* App-session gate tests: node tests/session.test.js
   ngIsAppSession (core.js), the status bar gate (statusbar.js) and the
   connection toast (connection-banner.js + toasts.js action buttons). */
'use strict';
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var vm = require('vm');
function src(f) { return fs.readFileSync(path.join(__dirname, '..', 'src', 'js', f), 'utf8'); }

/* ── ngIsAppSession: the real core.js in a vm ── */
function loose() {
    return new Proxy(function () {}, {
        get: function (t, k) { return k === Symbol.toPrimitive ? function () { return ''; } : k === 'then' ? undefined : k === 'length' ? 0 : loose(); },
        apply: function () { return loose(); }, construct: function () { return loose(); }, set: function () { return true; }
    });
}
function session(cfg, hash) {
    var w = { my_config: cfg, location: { hash: hash || '', href: 'http://h/', pathname: '/' } };
    w.window = w;
    w.document = { readyState: 'complete', currentScript: null, addEventListener: function () {}, querySelector: function () { return null; },
        querySelectorAll: function () { return []; }, getElementById: function () { return null; }, createElement: loose,
        head: { appendChild: function () {} }, body: loose(), documentElement: loose() };
    w.localStorage = { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {} };
    w.sessionStorage = w.localStorage;
    w.addEventListener = function () {};
    w.matchMedia = function () { return { matches: false, addListener: function () {}, addEventListener: function () {} }; };
    w.setTimeout = function () { return 0; }; w.setInterval = function () { return 0; };
    w.clearTimeout = function () {}; w.clearInterval = function () {};
    w.requestAnimationFrame = function () {}; w.MutationObserver = function () { this.observe = function () {}; };
    w.navigator = { userAgent: '' }; w.fetch = function () { return Promise.reject(new Error('offline')); };
    var ctx = vm.createContext(w);
    vm.runInContext(src('core.js'), ctx);
    assert.strictEqual(typeof w.ngIsAppSession, 'function', 'core.js defines ngIsAppSession');
    return w.ngIsAppSession();
}
assert.strictEqual(session(undefined, '#/Dashboard'), false, 'no my_config');
assert.strictEqual(session({}, '#/Dashboard'), false, 'no userrights');
assert.strictEqual(session({ userrights: -1 }, '#/Dashboard'), false, 'visitor (-1)');
assert.strictEqual(session({ userrights: 0 }, '#/Dashboard'), true, 'userrights 0 (viewer)');
assert.strictEqual(session({ userrights: '2' }, '#/Dashboard'), true, 'userrights 2 as string');
assert.strictEqual(session({ userrights: 2 }, ''), true, 'empty hash');
assert.strictEqual(session({ userrights: 2 }, '#/Login'), false, 'login route');
assert.strictEqual(session({ userrights: 2 }, '#/Wizard'), false, 'wizard route');
assert.strictEqual(session({ userrights: 2 }, '#/login'), false, 'case-insensitive');
assert.strictEqual(session({ userrights: 2 }, '#/Wizard/step2'), false, 'wizard sub-route');
assert.strictEqual(session({ userrights: 2 }, '#/LightEdit/12?name=login'), true, 'login deeper in the hash is not the login route');
assert.strictEqual(session({ userrights: 2 }, '#/Devices/wizard'), true, 'wizard as a later segment');

/* ── status bar gate ── */
(function () {
    var created = [], bodyCls = {}, appended = [];
    function el() {
        return { id: '', style: {}, classList: { add: function () {}, remove: function () {}, contains: function () { return false; }, toggle: function () {} }, setAttribute: function () {}, getAttribute: function () { return null; }, removeAttribute: function () {},
            querySelector: function () { return { className: '', textContent: '' }; }, addEventListener: function () {},
            appendChild: function () {}, remove: function () { this.removed = true; delete reg[this.id]; } };
    }
    var reg = {};
    function stubEl() { var e = el(); e.querySelector = function () { return { className: '', style: {} }; }; e.innerHTML = ''; return e; }
    var doc = {
        readyState: 'complete', hidden: false,
        body: { classList: { add: function (c) { bodyCls[c] = true; }, remove: function (c) { delete bodyCls[c]; } },
            appendChild: function (e) { appended.push(e); reg[e.id] = e; } },
        addEventListener: function () {},
        getElementById: function (id) { return reg[id] || (id.indexOf('ng-sb-') === 0 ? stubEl() : null); },
        createElement: function () { var e = el(); created.push(e); return e; }
    };
    var allowed = false;
    var w = { location: { hash: '' }, addEventListener: function () {}, ngIsAppSession: function () { return allowed; },
        ngWhenAngular: function () {} };
    var ctx = vm.createContext({ window: w, document: doc, localStorage: { getItem: function () { return '1'; }, setItem: function () {} },
        setTimeout: function () { return 0; }, setInterval: function () { return 0; }, clearInterval: function () {}, clearTimeout: function () {},
        fetch: function () { return new Promise(function () {}); } });
    vm.runInContext(src('statusbar.js'), ctx);
    assert.ok(!reg['ng-status-bar'] && !bodyCls['ng-sb-bottom'], 'no bar while not in a session');
    allowed = true;
    w.ngStatusBarRecheck();
    assert.ok(reg['ng-status-bar'] && bodyCls['ng-sb-bottom'], 'bar built once the session exists');
    allowed = false;
    w.ngStatusBarRecheck();
    assert.ok(!reg['ng-status-bar'] && !bodyCls['ng-sb-bottom'], 'bar and body class removed on logout/login route');
})();

/* ── connection toast ── */
(function () {
    var timers = [], toasts = [], removed = [], fetches = [], reloads = 0;
    var now = 0;
    var allowed = false;
    var doc = { documentElement: {}, body: null, hidden: false, readyState: 'complete',
        addEventListener: function () {}, querySelector: function () { return null; } };
    var wsList = [];
    function FakeWS() { this.l = {}; wsList.push(this); }
    FakeWS.prototype.addEventListener = function (t, f) { (this.l[t] = this.l[t] || []).push(f); };
    var w = { WebSocket: FakeWS, addEventListener: function () {}, location: { reload: function () { reloads++; } },
        ngIsAppSession: function () { return allowed; } };
    function mkToast(o) {
        var btn = { disabled: false, click: function () { return o.actions[0].onClick({}, btn); } };
        var t = { opts: o, parentNode: {}, btn: btn, querySelector: function () { return btn; } };
        toasts.push(t); return t;
    }
    var ctx = vm.createContext({ window: w, document: doc, navigator: { onLine: true },
        setTimeout: function (fn, ms) { timers.push({ fn: fn, at: now + ms }); return timers.length; },
        setInterval: function () { return 0; }, clearInterval: function () {}, clearTimeout: function () {},
        fetch: function (u) { fetches.push(u); return Promise.resolve({ ok: true }); } });
    vm.runInContext(src('connection-banner.js'), ctx);
    function advance(ms) {
        now += ms;
        var d;
        while ((d = timers.filter(function (t) { return t.at <= now; })[0])) { timers.splice(timers.indexOf(d), 1); d.fn(); }
    }
    function open(s) { s.l.open.forEach(function (f) { f(); }); }
    function close(s) { s.l.close.forEach(function (f) { f(); }); }
    function live() { return toasts.filter(function (t) { return removed.indexOf(t) < 0; }); }
    w.ngShowToast = mkToast;
    w.ngRemoveToast = function (t) { removed.push(t); t.parentNode = null; };

    /* not in a session (login screen): a dead socket never shows anything */
    var s1 = new w.WebSocket('ws://h/json');
    close(s1);
    advance(10000);
    assert.strictEqual(toasts.length, 0, 'no toast while not in an app session');

    /* signed in: the same state now shows one toast with Retry */
    allowed = true;
    w._ngConnBannerApply(true);
    advance(3000);
    assert.strictEqual(live().length, 1, 'one lost toast');
    var t = live()[0];
    assert.strictEqual(t.opts.duration, 0, 'persistent');
    assert.strictEqual(t.opts.color, 'var(--dz-warning)');
    assert.strictEqual(t.opts.actions.length, 1);
    assert.strictEqual(t.opts.actions[0].label, 'Retry now');
    assert.ok(/lost/.test(t.opts.title));

    /* flapping: no duplicates */
    var s2 = new w.WebSocket('ws://h/json'); close(s2); advance(5000);
    var s3 = new w.WebSocket('ws://h/json'); close(s3); advance(5000);
    assert.strictEqual(live().length, 1, 'still one toast');

    /* Retry: disabled while probing, reloads after a good probe */
    t.btn.click();
    assert.strictEqual(t.btn.disabled, true, 'button disabled while probing');
    assert.ok(/param=getversion/.test(fetches[0]));

    /* restored: lost toast replaced by a short success toast */
    var s4 = new w.WebSocket('ws://h/json'); open(s4);
    assert.strictEqual(live().length, 1, 'one toast after restore');
    assert.ok(removed.indexOf(t) >= 0, 'lost toast removed');
    assert.strictEqual(live()[0].opts.type, 'success');
    assert.strictEqual(live()[0].opts.duration, 2500);

    /* session ends: nothing left behind, nothing new */
    advance(3000);
    close(s4); allowed = false; w._ngConnBannerApply(true);
    advance(10000);
    assert.strictEqual(live().filter(function (x) { return x.opts.type !== 'success'; }).length, 0, 'no lost toast after logout');
})();

/* ── polls stop ── */
(function () {
    function run(file, appSession, extra) {
        var cleared = [], ticks = [], id = 0;
        var w = { addEventListener: function () {}, location: { hash: '' }, ngWhenAngular: function () {} };
        if (appSession) w.ngIsAppSession = appSession;
        var ctx = vm.createContext({ window: w, document: { readyState: 'complete', hidden: false, addEventListener: function () {}, getElementById: function () { return null; },
                querySelector: function () { return null; }, createElement: function () { return { style: {}, classList: { add: function () {}, remove: function () {}, toggle: function () {} }, setAttribute: function () {}, appendChild: function () {}, addEventListener: function () {}, querySelector: function () { return { style: {} }; } }; },
                body: { classList: { add: function () {}, remove: function () {} }, appendChild: function () {} }, documentElement: {} },
            navigator: { onLine: true }, localStorage: { getItem: function () { return '1'; }, setItem: function () {} },
            setTimeout: function () { return 0; }, clearTimeout: function () {}, fetch: function () { return new Promise(function () {}); },
            setInterval: function (fn) { ticks.push(fn); return ++id; }, clearInterval: function (i) { cleared.push(i); } });
        vm.runInContext(src(file), ctx);
        return { ticks: ticks, cleared: cleared, w: w };
    }
    /* connection toast: capped while signed out */
    var r = run('connection-banner.js', function () { return false; });
    assert.strictEqual(r.ticks.length, 1, 'one session poll');
    for (var i = 0; i < 119; i++) r.ticks[0]();
    assert.strictEqual(r.cleared.length, 0, 'still polling before the cap');
    r.ticks[0]();
    assert.deepStrictEqual(r.cleared, [1], 'poll stops at the cap');
    /* stops as soon as the session exists */
    var live = false;
    r = run('connection-banner.js', function () { return live; });
    r.ticks[0](); assert.strictEqual(r.cleared.length, 0);
    live = true; r.ticks[0]();
    assert.strictEqual(r.cleared.length, 1, 'poll stops once signed in');
    /* without core.js there is nothing to wait for */
    r = run('connection-banner.js', null);
    r.ticks[0]();
    assert.strictEqual(r.cleared.length, 1, 'poll stops without ngIsAppSession');
    /* status bar: capped as well */
    r = run('statusbar.js', function () { return false; });
    assert.ok(r.ticks.length >= 1, 'status bar polls');
    for (i = 0; i < 700; i++) r.ticks[r.ticks.length - 1]();
    assert.ok(r.cleared.length >= 1, 'status bar poll stops at its cap');
})();

/* ── toasts.js: a persistent toast survives the stack limit ── */
(function () {
    function mk(tag) {
        var n = { tag: tag, children: [], cls: '', parentNode: null, listeners: {}, style: { setProperty: function () {} }, offsetHeight: 0, id: '' };
        n.classList = { add: function (c) { if (!n.has(c)) n.cls += ' ' + c; }, remove: function (c) { n.cls = (' ' + n.cls + ' ').replace(' ' + c + ' ', ' ').trim(); } };
        n.has = function (c) { return (' ' + n.cls + ' ').indexOf(' ' + c + ' ') >= 0; };
        n.appendChild = function (c) { c.parentNode = n; n.children.push(c); return c; };
        n.removeChild = function (c) { n.children.splice(n.children.indexOf(c), 1); c.parentNode = null; };
        n.addEventListener = function (t, f) { n.listeners[t] = f; };
        n.setAttribute = function () {};
        n.querySelector = function () { return mk('x'); };
        n.querySelectorAll = function (sel) {
            var not = (sel.match(/:not\(\.([\w-]+)\)/g) || []).map(function (x) { return x.slice(6, -1); });
            return n.children.filter(function (c) { return c.has('ng-toast') && not.every(function (k) { return !c.has(k); }); });
        };
        var html = '';
        Object.defineProperty(n, 'className', { get: function () { return n.cls; }, set: function (v) { n.cls = v; } });
        Object.defineProperty(n, 'innerHTML', { get: function () { return html; }, set: function (v) { html = v; } });
        return n;
    }
    var timers = [], body = mk('body');
    var doc = { body: body, readyState: 'complete', addEventListener: function () {}, getElementById: function () { return null; }, createElement: mk, querySelector: function () { return null; } };
    var w = { ngEsc: function (s) { return s; }, ngSafeClass: function (s) { return s; }, ngLog: function () {}, addEventListener: function () {} };
    var ctx = vm.createContext({ window: w, document: doc, setTimeout: function (fn, ms) { timers.push(fn); return timers.length; }, clearTimeout: function () {}, Date: Date });
    try { vm.runInContext(src('toasts.js'), ctx); } catch (e) { /* later parts need a full DOM */ }
    function flush() { var t = timers.splice(0); t.forEach(function (f) { f(); }); }
    var stack = null;
    var persistent = w.ngShowToast({ title: 'lost', duration: 0 });
    for (var i = 0; i < 7; i++) { w.ngShowToast({ title: 'n' + i, duration: 4000 }); flush(); }
    stack = persistent.parentNode;
    assert.ok(stack, 'persistent toast still in the stack after 7 more toasts');
    assert.ok(persistent.has('ng-toast--persistent'));
    assert.ok(stack.children.length <= 4, 'stack stays within the limit: ' + stack.children.length);

    /* the real connection toast, lost while other toasts churn the stack */
    var ft = [], now = 0;
    function adv(ms) { now += ms; var d; while ((d = ft.filter(function (t) { return t.at <= now; })[0])) { ft.splice(ft.indexOf(d), 1); d.fn(); } }
    var shown = [];
    var w2 = { addEventListener: function () {}, location: { reload: function () {} }, ngIsAppSession: function () { return true; } };
    w2.ngShowToast = function (o) { var t = w.ngShowToast(o); shown.push(t); return t; };
    w2.ngRemoveToast = function (t) { return w.ngRemoveToast(t); };
    var ctx2 = vm.createContext({ window: w2, document: { documentElement: {}, body: null, hidden: false, readyState: 'complete', addEventListener: function () {} },
        navigator: { onLine: false }, setTimeout: function (fn, ms) { ft.push({ fn: fn, at: now + ms }); return ft.length; }, clearTimeout: function () {},
        setInterval: function () { return 0; }, clearInterval: function () {}, fetch: function () {} });
    /* a clean stack for this part */
    stack.children.slice().forEach(function (c) { stack.removeChild(c); });
    vm.runInContext(src('connection-banner.js'), ctx2);
    w2._ngConnBannerApply(true);
    adv(3000);
    var lostToast = shown[0];
    assert.ok(lostToast && lostToast.parentNode === stack, 'lost toast shown');
    for (i = 0; i < 6; i++) { w.ngShowToast({ title: 'burst' + i, duration: 4000 }); flush(); }
    assert.strictEqual(lostToast.parentNode, stack, 'lost toast survives 6 more toasts');
    assert.strictEqual(shown.length, 1, 'no duplicate lost toast');

    /* removed by someone else: it comes back (and is not "dismissed") */
    w.ngRemoveToast(lostToast); flush();
    adv(0);
    assert.strictEqual(shown.length, 2, 'toast re-rendered after an outside removal');
    assert.strictEqual(shown[1].parentNode, stack, 'new lost toast is in the stack');
})();

/* ── toasts.js: generic, escaped action buttons ── */
(function () {
    function node(tag) {
        var n = { tag: tag, children: [], cls: '', text: '', listeners: {}, classList: { add: function () {}, remove: function () {} }, style: { setProperty: function () {} },
            appendChild: function (c) { n.children.push(c); return c; },
            addEventListener: function (t, f) { n.listeners[t] = f; }, setAttribute: function () {} };
        Object.defineProperty(n, 'className', { get: function () { return n.cls; }, set: function (v) { n.cls = v; } });
        n.querySelector = function (sel) { return sel === '.ng-toast-content' ? content : sel === '.ng-toast-close' ? closeBtn : { style: {} }; };
        return n;
    }
    var content = node('div'), closeBtn = node('button'), made = [];
    var stack = node('div'); stack.querySelectorAll = function () { return []; };
    var doc = { body: { appendChild: function () {} }, createElement: function (t) { var n = node(t); made.push(n); return n; } };
    var w = { ngEsc: function (s) { return s; }, ngSafeClass: function (s) { return s; }, ngLog: function () {}, addEventListener: function () {} };
    var ctx = vm.createContext({ window: w, document: doc, setTimeout: function () { return 0; }, clearTimeout: function () {}, Date: Date });
    var code = src('toasts.js');
    try { vm.runInContext(code, ctx); } catch (e) { /* later parts of the module need a full DOM */ }
    assert.strictEqual(typeof w.ngShowToast, 'function');
    var el = node('div'); Object.defineProperty(el, 'innerHTML', { set: function () {}, get: function () { return ''; } });
    el.querySelector = function (sel) { return sel === '.ng-toast-content' ? content : sel === '.ng-toast-close' ? closeBtn : { style: {} }; };
    el.offsetHeight = 0;
    var divs = 0;
    doc.createElement = function (t) { var n = t === 'div' ? (++divs === 1 ? stack : divs === 2 ? el : node(t)) : node(t); made.push(n); return n; };
    var clicked = 0, closed = 0;
    w.ngShowToast({ title: 't', duration: 0, actions: [{ label: '<b>x</b>', onClick: function () { clicked++; } }], onClose: function () { closed++; } });
    var row = content.children[0];
    assert.ok(row && /ng-toast-actions/.test(row.cls), 'actions row added');
    assert.strictEqual(row.children[0].textContent, '<b>x</b>', 'label set as text, not HTML');
    row.children[0].listeners.click({ stopPropagation: function () {} });
    assert.strictEqual(clicked, 1);
    closeBtn.listeners.click();
    assert.strictEqual(closed, 1, 'onClose called by the dismiss button');
})();

console.log('session tests passed');
