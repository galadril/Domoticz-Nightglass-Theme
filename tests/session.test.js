/* App-session gate tests: node tests/session.test.js
   ngIsAppSession (core.js), the status bar gate (statusbar.js) and the
   connection toast (connection-banner.js + toasts.js action buttons). */
'use strict';
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var vm = require('vm');
function src(f) { return fs.readFileSync(path.join(__dirname, '..', 'src', 'js', f), 'utf8'); }

/* ── ngIsAppSession: core.js, extracted (the file needs a full DOM) ── */
var m = /window\.ngIsAppSession = function \(\) \{[\s\S]*?\r?\n    \};/.exec(src('core.js'));
assert(m, 'ngIsAppSession not found in core.js');
function session(cfg, hash) {
    var w = { my_config: cfg, location: { hash: hash || '' } };
    new Function('window', m[0])(w);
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
