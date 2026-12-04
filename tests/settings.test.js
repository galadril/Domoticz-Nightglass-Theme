/* Settings tests: node tests/settings.test.js
   Loads src/js/core.js and src/js/search.js into a vm with a tiny stubbed
   window/document/localStorage and checks the pure helpers exposed as
   window._ngSettingsPure (colour validation, settings and preset sanitising),
   window.ngApiUrl, the pre-load set() queue, the unsaved-edits flag and the
   first-paint colour sheet. */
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

/* Fresh sandbox per call. opts.scriptSrc sets document.currentScript.src,
   opts.store pre-seeds localStorage. */
function load(opts) {
    opts = opts || {};
    var store = Object.assign({}, opts.store || {});
    var byId = {};
    var colorWrites = 0;
    function makeStyle() {
        var el = { id: '', style: {}, _text: '', remove: function () { delete byId[this.id]; } };
        Object.defineProperty(el, 'textContent', {
            get: function () { return el._text; },
            set: function (v) { if (el.id === 'dz-ng-color-style') colorWrites++; el._text = v; }
        });
        return el;
    }
    var timers = [];
    var win = { _timers: timers };
    var doc = {
        readyState: opts.readyState || 'loading',
        currentScript: opts.scriptSrc ? { src: opts.scriptSrc } : null,
        addEventListener: function () {},
        head: { appendChild: function (el) { if (el.id) byId[el.id] = el; } },
        body: opts.readyState === 'complete' ? { classList: { contains: function () { return false; }, add: function () {}, remove: function () {} } } : null,
        documentElement: { style: { setProperty: function () {} }, classList: { toggle: function () {} } },
        getElementById: function (id) { return byId[id] || null; },
        querySelector: function () { return null; },
        querySelectorAll: function () { return []; },
        createElement: function () { return makeStyle(); }
    };
    win.document = doc;
    win.window = win;
    win.addEventListener = function () {};
    win.location = { href: 'http://h/domoticz/', pathname: '/domoticz/' };
    win.localStorage = {
        getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
        setItem: function (k, v) { store[k] = String(v); },
        removeItem: function (k) { delete store[k]; }
    };
    win.sessionStorage = win.localStorage;
    win.matchMedia = function () { return { matches: false, addListener: function () {}, addEventListener: function () {} }; };
    win.fetch = opts.fetch || function () { return Promise.reject(new Error('offline')); };
    win.setTimeout = function (fn) { timers.push(fn); return timers.length; };
    win.clearTimeout = function () {};
    win.requestAnimationFrame = function () {};
    win.MutationObserver = function () { this.observe = function () {}; this.disconnect = function () {}; };
    win.navigator = { userAgent: '' };
    win.$ = stub();
    win.jQuery = win.$;
    win.console = console;
    ['Promise', 'URL', 'JSON', 'Object', 'Array', 'Math', 'parseInt', 'parseFloat', 'String', 'Date',
     'RegExp', 'Error', 'isNaN', 'Number', 'Boolean', 'Set', 'Map', 'WeakMap', 'Symbol',
     'encodeURIComponent', 'decodeURIComponent'].forEach(function (n) { win[n] = global[n]; });
    var ctx = vm.createContext(win);
    (opts.modules || ['core', 'search']).forEach(function (n) {
        vm.runInContext(fs.readFileSync(path.join(SRC, n + '.js'), 'utf8'), ctx, { filename: n + '.js' });
    });
    return { win: win, store: store, byId: byId, colorWrites: function () { return colorWrites; } };
}

var env = load();
var P = env.win._ngSettingsPure;
assert.ok(P, 'search.js exposes window._ngSettingsPure');

/* ── colour validation ─────────────────────────────────────────── */
test('normHex accepts #rrggbb, expands #rgb, rejects the rest', function () {
    assert.strictEqual(P.normHex('#4E9AF1'), '#4e9af1');
    assert.strictEqual(P.normHex(' #abc '), '#aabbcc');
    ['red', 'rgb(1,2,3)', '#abcd', '#abcdef12', '#12345', '', null, undefined, 5, {}, '#ggg',
     'url(x)', '#fff;}body{x:y'].forEach(function (bad) {
        assert.strictEqual(P.normHex(bad), '', 'rejects ' + String(bad));
    });
});

test('darkenHex / lightenHex / hexToRgb never produce NaN', function () {
    ['', 'red', null, undefined, '#abc', '#12', '#zzzzzz', 7].forEach(function (v) {
        assert.ok(!/NaN/.test(P.darkenHex(v, 20)), 'darken ' + v);
        assert.ok(!/NaN/.test(P.lightenHex(v, 20)), 'lighten ' + v);
        assert.ok(!/NaN/.test(P.hexToRgb(v)), 'rgb ' + v);
    });
    assert.strictEqual(P.darkenHex('#102030', 16), '#001020');
    assert.strictEqual(P.lightenHex('#f0f0f0', 30), '#ffffff');
    assert.strictEqual(P.hexToRgb('#4e9af1'), '78, 154, 241');
    assert.strictEqual(P.hexToRgb('#fff'), '255, 255, 255');
});

/* ── sanitizeSettings ──────────────────────────────────────────── */
test('pickOn: white when it reaches 4.5:1, else the higher-contrast of white / near-black', function () {
    assert.strictEqual(P.pickOn('#1d6bc8'), '#fff');      /* new light accent, 5.3:1 */
    assert.strictEqual(P.pickOn('#d63b3b'), '#fff');
    assert.strictEqual(P.pickOn('#0957b4'), '#fff');
    assert.strictEqual(P.pickOn('#4e9af1'), '#0f1117');   /* dark accent, white only 2.9:1 */
    assert.strictEqual(P.pickOn('#f0a832'), '#0f1117');
    assert.strictEqual(P.pickOn('#4caf7d'), '#0f1117');
    assert.strictEqual(P.pickOn('#ffffff'), '#0f1117');
    assert.strictEqual(P.pickOn('#000000'), '#fff');
    assert.strictEqual(P.pickOn('#8f7800'), '#000000', 'mid-tone: neither white nor #0f1117 reaches 4.5, black does');
    ['#8f7800', '#008896', '#5a7ca5', '#a66c5a', '#d84c00', '#db3f3c'].forEach(function (h) {
        var on = P.pickOn(h);
        assert.ok(P.contrastRatio(on === '#fff' ? '#ffffff' : on, h) >= 4.5, 'pickOn reaches 4.5 on ' + h);
    });
    assert.strictEqual(P.pickOn('garbage'), '#fff', 'invalid input reads as black');
    ['#4e9af1', '#2a7de1', '#e05555', '#f0a832', '#4caf7d', '#c07818', '#777777', '#808080', '#00ffff', '#ff00ff'].forEach(function (h) {
        var on = P.pickOn(h);
        var best = Math.max(P.contrastRatio('#ffffff', h), P.contrastRatio('#0f1117', h));
        assert.ok(P.contrastRatio(on === '#fff' ? '#ffffff' : on, h) >= Math.min(4.5, best) - 1e-9, 'readable on ' + h);
    });
});

test('textTiers: no clamp without a surface, clamps Solarized-like values with one', function () {
    var plain = P.textTiers('#93a1a1', false);
    assert.strictEqual(plain.muted, P.darkenHex('#93a1a1', 60));
    assert.strictEqual(plain.faint, P.darkenHex('#93a1a1', 90));
    assert.ok(P.contrastRatio(plain.muted, '#002b36') < 4.5, 'unclamped muted is too dim on Solarized');
    var t = P.textTiers('#93a1a1', false, '#002b36');
    assert.ok(P.contrastRatio(t.muted, '#002b36') >= 4.5, 'muted >= 4.5 (' + t.muted + ')');
    assert.ok(P.contrastRatio(t.faint, '#002b36') >= 3, 'faint >= 3 (' + t.faint + ')');
    assert.ok(P.contrastRatio(t.soft, '#002b36') >= 4.5, 'soft >= 4.5 (' + t.soft + ')');
    assert.strictEqual(plain.soft, P.darkenHex('#93a1a1', 30), 'soft tier untouched without a surface');
    var tl = P.textTiers('#657b83', true, ['#fdf6e3', '#eee8d5']);
    assert.ok(P.contrastRatio(tl.muted, '#eee8d5') >= 4.5 || tl.muted === '#657b83', 'light clamp');
});

test('textTiers: Nightglass defaults are not changed by the clamp', function () {
    var D = P.DEFAULTS;
    var dark = P.textTiers(D.textColor, false, [D.bgColor, D.surfaceColor, P.lightenHex(D.surfaceColor, 10), D.pageBgColor]);
    assert.deepStrictEqual(dark, P.textTiers(D.textColor, false));
    var light = P.textTiers(D.textColorLight, true, [D.bgColorLight, D.surfaceColorLight, P.darkenHex(D.surfaceColorLight, 10), D.pageBgColorLight]);
    assert.deepStrictEqual(light, P.textTiers(D.textColorLight, true));
});

test('DEFAULTS: light accent reads white (>= 4.5:1)', function () {
    assert.strictEqual(P.DEFAULTS.accentColorLight, '#1d6bc8');
    assert.strictEqual(P.pickOn(P.DEFAULTS.accentColorLight), '#fff');
    assert.ok(P.contrastRatio('#ffffff', P.darkenHex(P.DEFAULTS.accentColorLight, 20)) >= 4.5);
});

test('sanitizeSettings: colours strict hex, booleans typed, prototype keys dropped', function () {
    var s = P.sanitizeSettings(JSON.parse(
        '{"accentColor":"#abc","dangerColor":"red","warningColor":"#ffaa00;}","successColor":"#4caf7d",' +
        '"cardTilt":"yes","sparklines":false,"__proto__":{"x":1},"constructor":"c"}'));
    assert.strictEqual(s.accentColor, '#aabbcc');
    assert.ok(!('dangerColor' in s) && !('warningColor' in s));
    assert.strictEqual(s.successColor, '#4caf7d');
    assert.ok(!('cardTilt' in s), 'non-boolean for a boolean setting dropped');
    assert.strictEqual(s.sparklines, false);
    assert.ok(!Object.prototype.hasOwnProperty.call(s, '__proto__'));
    assert.ok(!Object.prototype.hasOwnProperty.call(s, 'constructor'));
    assert.strictEqual(({}).x, undefined, 'no prototype pollution');
});

test('sanitizeSettings: strings scrubbed, objects rejected for string settings', function () {
    var s = P.sanitizeSettings({ liveToastPosition: 'bottom"><img src=x onerror=1>', iconSize: { a: 1 } });
    assert.ok(!/[<>"]/.test(s.liveToastPosition));
    assert.ok(!('iconSize' in s));
    assert.deepStrictEqual(JSON.parse(JSON.stringify(P.sanitizeSettings(null))), {});
});

test('touchSize: enum validated, unknown falls back to the default', function () {
    assert.strictEqual(P.DEFAULTS.touchSize, 'comfortable');
    assert.strictEqual(P.sanitizeSettings({ touchSize: 'compact' }).touchSize, 'compact');
    assert.strictEqual(P.sanitizeSettings({ touchSize: 'comfortable' }).touchSize, 'comfortable');
    ['huge', '', 'COMPACT', 1, true, null, { a: 1 }, ['compact']].forEach(function (v) {
        assert.ok(!('touchSize' in P.sanitizeSettings({ touchSize: v })), 'dropped: ' + JSON.stringify(v));
    });
    assert.strictEqual(P.deserializeSettings({ touchSize: 'huge' }).touchSize, 'comfortable');
    assert.strictEqual(P.deserializeSettings({ touchSize: 'compact' }).touchSize, 'compact');
});

test('deserializeSettings layers over DEFAULTS and yields strict colours', function () {
    var d = P.deserializeSettings({ accentColor: 'nope', bgColor: '#123' });
    assert.strictEqual(d.accentColor, P.DEFAULTS.accentColor);
    assert.strictEqual(d.bgColor, '#112233');
    var c = P.deserializeSettings({ toastBlacklist: [1, 2] });
    assert.strictEqual(c.toastBlacklist, '[1,2]');
});

test('legacy keys are gone from DEFAULTS', function () {
    assert.ok(!('showThemeToggle' in P.DEFAULTS));
});

/* ── sanitizePreset ────────────────────────────────────────────── */
var GOOD = {
    name: 'Mine', description: 'd', icon: 'fa-solid fa-star',
    preview: { bg: '#111', surface: '#222222', accent: '#4e9af1', text: '#eee' },
    colors: { accentColor: '#4e9af1', bgColor: '#222' }
};

test('sanitizePreset keeps a good preset and normalises its colours', function () {
    var p = P.sanitizePreset(GOOD);
    assert.strictEqual(p.name, 'Mine');
    assert.strictEqual(p.icon, 'fa-solid fa-star');
    assert.strictEqual(p.preview.bg, '#111111');
    assert.deepStrictEqual(JSON.parse(JSON.stringify(p.colors)), { accentColor: '#4e9af1', bgColor: '#222222' });
});

test('sanitizePreset caps name at 80 chars and drops unusable input', function () {
    var long = P.sanitizePreset(Object.assign({}, GOOD, { name: new Array(300).join('x') }));
    assert.strictEqual(long.name.length, 80);
    [null, undefined, 5, 'x', [], {}, { name: 'n' }, { name: 'n', colors: { accentColor: 'red' } }].forEach(function (bad) {
        assert.strictEqual(P.sanitizePreset(bad), null);
    });
});

test('sanitizePreset: hostile icon, colours and extra keys neutralised', function () {
    var p = P.sanitizePreset({
        name: '<img src=x onerror=alert(1)>', icon: 'x" onmouseover="alert(1)',
        preview: { bg: 'red;}</style><script>', accent: 'url(javascript:1)' },
        colors: { accentColor: '#abc', deviceIconOverrides: '{"1":{}}', userPresets: '[]', tourSeen: true }
    });
    assert.strictEqual(p.icon, 'fa-solid fa-palette');
    assert.strictEqual(p.preview.bg, '#1b1d25');
    assert.strictEqual(p.preview.accent, '#4e9af1');
    assert.deepStrictEqual(Object.keys(p.colors), ['accentColor']);
    var html = P.presetCardHtml(p, 0, false);
    assert.ok(html.indexOf('<img') === -1, 'name is escaped in the card');
    assert.ok(html.indexOf('onmouseover') === -1);
});

test('presetCardHtml escapes even an unsanitised preset', function () {
    var html = P.presetCardHtml({ name: '<b>"x"</b>', description: '"><script>', icon: 'a"b',
        preview: { bg: 'red"onload="1', accent: '#fff' } }, '1" x="', true);
    assert.ok(!/<b>|<script>/.test(html));
    assert.ok(!/onload=/.test(html.replace(/&quot;/g, '')) || html.indexOf('onload="1') === -1);
    assert.ok(/data-ng-user-preset-idx="1"/.test(html), 'index coerced to a number');
});

test('presetColorUpdates: allowlist + strict hex only', function () {
    var u = P.presetColorUpdates({ colors: {
        accentColor: '#abc', dangerColor: 'red', deviceIconOverrides: '{}', userPresets: '[]',
        toastBlacklist: '[1]', __proto__: { bgColor: '#000000' }, themeMode: 'light'
    } });
    assert.deepStrictEqual(JSON.parse(JSON.stringify(u)), { accentColor: '#aabbcc' });
    assert.deepStrictEqual(JSON.parse(JSON.stringify(P.presetColorUpdates(null))), {});
});

test('every built-in theme file survives sanitizePreset unchanged in substance', function () {
    var dir = path.join(__dirname, '..', 'themes');
    var files = fs.readdirSync(dir).filter(function (f) { return /\.json$/.test(f); });
    assert.ok(files.length >= 16);
    files.forEach(function (f) {
        var raw = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
        var p = P.sanitizePreset(raw);
        assert.ok(p, f);
        assert.strictEqual(Object.keys(p.colors).length, 18, f + ' keeps all 18 colours');
        assert.strictEqual(p.icon, raw.icon, f + ' icon');
        assert.strictEqual(p.name, raw.name, f + ' name');
    });
});

test('every PRESET_FILES entry has themes/<name>.json', function () {
    var src = fs.readFileSync(path.join(SRC, 'search.js'), 'utf8');
    var m = /var PRESET_FILES = \[([\s\S]*?)\];/.exec(src);
    var names = m[1].match(/'[^']+'/g).map(function (s) { return s.slice(1, -1); });
    assert.strictEqual(names.length, 16);
    names.forEach(function (n) {
        assert.ok(fs.existsSync(path.join(__dirname, '..', 'themes', n + '.json')), n);
    });
});

/* ── ngApiUrl ──────────────────────────────────────────────────── */
test('ngApiUrl derives the Domoticz root from the script URL', function () {
    function url(src, q) { return load({ scriptSrc: src, modules: ['core'] }).win.ngApiUrl(q); }
    assert.strictEqual(url('http://h/styles/default/src/js/core.js?v=1', 'type=command'),
        '/json.htm?type=command');
    assert.strictEqual(url('http://h/domoticz/styles/default/src/js/core.js', 'type=command'),
        '/domoticz/json.htm?type=command');
    assert.strictEqual(url('http://h/a/styles/b/styles/nightglass/src/js/core.js', 'x=1'),
        '/a/styles/b/json.htm?x=1');
    assert.strictEqual(url('http://h/other/core.js', 'x=1'), 'json.htm?x=1');
    assert.strictEqual(url('', 'x=1'), 'json.htm?x=1');
    assert.strictEqual(url('http://h/styles/d/core.js', '/json.htm?x=1'), '/json.htm?x=1');
    assert.strictEqual(load({ scriptSrc: 'http://h/styles/d/core.js', modules: ['core'] }).win.ngApiUrl(''), '/json.htm');
});

/* ── pre-load queue, dirty flag, first paint ───────────────────── */
test('set() before load queues, is visible to get(), replays after load', function () {
    var e = load();
    var api = e.win.dzNightglassSettings;
    var pure = e.win._ngSettingsPure;
    api.set('accentColor', '#abc');
    api.set('accentColor', 'not-a-colour');      // refused
    api.set('cardTilt', false);
    assert.strictEqual(api.get('accentColor'), '#aabbcc');
    assert.strictEqual(api.get('cardTilt'), false);
    assert.strictEqual(pure._state.pending(), 2);
    assert.ok(e.store.ngThemeSettings, 'pre-load edit is written to the cache at once');
    assert.strictEqual(JSON.parse(e.store.ngThemeSettings).accentColor, '#aabbcc');
    assert.strictEqual(e.store.ngThemeSettingsDirty, undefined, 'no prior local copy: not flagged, the replay merges it');

    /* the load replaces _settings with the server copy; queued edits go on top */
    pure._state.setApiAvailable(true);
    pure._state.finishLoad(pure.deserializeSettings({ accentColor: '#112233', sparklines: false }));
    assert.strictEqual(pure._state.pending(), 0);
    assert.strictEqual(api.get('accentColor'), '#aabbcc');
    assert.strictEqual(api.get('cardTilt'), false);
    assert.strictEqual(api.get('sparklines'), false, 'server value kept for untouched keys');
    var cached = JSON.parse(e.store.ngThemeSettings);
    assert.strictEqual(cached.accentColor, '#aabbcc');
    assert.strictEqual(e.store.ngThemeSettingsDirty, '1', 'unsaved edit remembered across reload');
});

test('setAndPersist() before load resolves after the replay', function () {
    var e = load();
    var pure = e.win._ngSettingsPure;
    var done = null;
    e.win.dzNightglassSettings.setAndPersist('tourSeen', true).then(function (ok) { done = ok; });
    assert.strictEqual(e.win.dzNightglassSettings.get('tourSeen'), true);
    assert.strictEqual(pure._state.pending(), 1);
    pure._state.setApiAvailable(false);           // localStorage-only session
    pure._state.finishLoad(pure.deserializeSettings(null));
    return Promise.resolve().then(function () {
        assert.strictEqual(done, true);
        assert.strictEqual(JSON.parse(e.store.ngThemeSettings).tourSeen, true);
    });
});

test('cached settings are applied synchronously at load, once', function () {
    var cached = JSON.stringify({ accentColor: '#ff0000', enableColors: true });
    var e = load({ store: { ngThemeSettings: cached } });
    var style = e.byId['dz-ng-color-style'];
    assert.ok(style, 'colour sheet exists before any server answer');
    assert.ok(style.textContent.indexOf('--dz-accent: #ff0000;') !== -1);
    assert.ok(!/NaN|undefined/.test(style.textContent));
    assert.strictEqual(e.win.dzNightglassSettings.get('accentColor'), '#ff0000');
    assert.strictEqual(e.colorWrites(), 1);

    /* reconcile with an identical server copy: no second rewrite (no flash) */
    var pure = e.win._ngSettingsPure;
    pure._state.setApiAvailable(true);
    pure._state.finishLoad(pure.deserializeSettings({ accentColor: '#ff0000' }));
    e.win.dzNightglassSettings.set('cardTilt', false);
    assert.strictEqual(e.colorWrites(), 1, 'identical colour text is not rewritten');
    e.win.dzNightglassSettings.set('accentColor', '#00ff00');
    assert.strictEqual(e.colorWrites(), 2);
});

test('hostile cached colours cannot reach the generated CSS', function () {
    var e = load({ store: { ngThemeSettings: JSON.stringify({
        accentColor: 'red;}body{display:none', bgColor: '#12', surfaceColorLight: 'rgb(1,2,3)' }) } });
    var css = e.byId['dz-ng-color-style'].textContent;
    assert.ok(!/display:none|NaN|rgb\(1/.test(css));
    assert.ok(css.indexOf('--dz-accent: ' + e.win._ngSettingsPure.DEFAULTS.accentColor + ';') !== -1);
});

/* ── semantic text tokens (*-text) ─────────────────────────────── */
function blendHex(P, fg, bg, a) { return P.hexToRgb(fg) && (function () {
    var f = P.hexToRgb(fg).split(', ').map(Number), b = P.hexToRgb(bg).split(', ').map(Number);
    return '#' + [0, 1, 2].map(function (i) {
        var v = Math.round(f[i] * a + b[i] * (1 - a));
        return (v < 16 ? '0' : '') + v.toString(16);
    }).join('');
}()); }

test('semanticText: keeps a colour that already passes, fixes the ones that do not', function () {
    var P = load().win._ngSettingsPure;
    var darkS = ['#23252f', '#2a2b35', '#1b1d25'], lightS = ['#ffffff', '#f5f6fa', '#f0f2f5'];
    assert.strictEqual(P.semanticText('#f0a832', false, darkS, darkS.slice(0, 2)), '#f0a832', 'dark amber already passes');
    ['#4e9af1', '#e05555', '#4caf7d', '#ff00ff', '#0000ff', '#777777'].forEach(function (h) {
        var t = P.semanticText(h, false, darkS, darkS.slice(0, 2));
        darkS.forEach(function (s) { assert.ok(P.contrastRatio(t, s) >= 4.5 - 1e-9, 'dark ' + h + ' -> ' + t + ' on ' + s); });
        darkS.slice(0, 2).forEach(function (s) {
            assert.ok(P.contrastRatio(t, blendHex(P, h, s, 0.18)) >= 4.5 - 1e-9, 'dark tint ' + h + ' -> ' + t);
        });
    });
    ['#c07818', '#2e8c58', '#d63b3b', '#1d6bc8', '#ffff00', '#00ff00', '#aaaaaa'].forEach(function (h) {
        var t = P.semanticText(h, true, lightS, lightS.slice(0, 2));
        lightS.forEach(function (s) { assert.ok(P.contrastRatio(t, s) >= 4.5 - 1e-9, 'light ' + h + ' -> ' + t + ' on ' + s); });
        lightS.slice(0, 2).forEach(function (s) {
            assert.ok(P.contrastRatio(t, blendHex(P, h, s, 0.18)) >= 4.5 - 1e-9, 'light tint ' + h + ' -> ' + t);
        });
    });
    assert.strictEqual(P.semanticText('garbage', true, lightS), '#000000', 'invalid input degrades to a readable colour');
    assert.ok(!/NaN|undefined/.test(P.semanticText(null, false, darkS)));
});

test('the colour sheet carries *-text tokens derived from custom colours, in both modes', function () {
    var e = load({ store: { ngThemeSettings: JSON.stringify({
        enableColors: true, warningColor: '#ffee00', warningColorLight: '#ffee00',
        successColor: '#00ff00', successColorLight: '#00ff00' }) } });
    var css = e.byId['dz-ng-color-style'].textContent;
    var P = e.win._ngSettingsPure;
    var parts = css.split('body.dz-light {');
    assert.strictEqual(parts.length, 2);
    ['accent', 'danger', 'warning', 'success'].forEach(function (n) {
        parts.forEach(function (blk) {
            assert.ok(new RegExp('--dz-' + n + '-text: #[0-9a-f]{6};').test(blk), n + '-text present');
        });
    });
    var lightWarn = /--dz-warning-text: (#[0-9a-f]{6});/.exec(parts[1])[1];
    var sfL = P.DEFAULTS.bgColorLight;
    assert.ok(P.contrastRatio(lightWarn, sfL) >= 4.5 - 1e-9, 'light yellow warning is darkened to ' + lightWarn);
    var darkSucc = /--dz-success-text: (#[0-9a-f]{6});/.exec(parts[0])[1];
    assert.ok(P.contrastRatio(darkSucc, P.DEFAULTS.bgColor) >= 4.5 - 1e-9);
});

test('the *-text tokens also hold on the effective --dz-surface-2 of a custom surface colour', function () {
    var e = load({ store: { ngThemeSettings: JSON.stringify({
        enableColors: true, surfaceColor: '#50566a', surfaceColorLight: '#c4c9d8' }) } });
    var css = e.byId['dz-ng-color-style'].textContent;
    var P = e.win._ngSettingsPure;
    var parts = css.split('body.dz-light {');
    assert.strictEqual(parts.length, 2);
    parts.forEach(function (blk, i) {
        var s2 = /--dz-surface-2: (#[0-9a-f]{6});/.exec(blk)[1];
        assert.strictEqual(s2, i ? '#c4c9d8' : '#50566a', 'surface-2 is the custom colour');
        ['accent', 'danger', 'warning', 'success'].forEach(function (n) {
            var txt = new RegExp('--dz-' + n + '-text: (#[0-9a-f]{6});').exec(blk)[1];
            var base = new RegExp('--dz-' + n + ': (#[0-9a-f]{6});').exec(blk)[1];
            assert.ok(P.contrastRatio(txt, s2) >= 4.5 - 1e-9, (i ? 'light ' : 'dark ') + n + '-text ' + txt + ' on surface-2 ' + s2);
            assert.ok(P.contrastRatio(txt, blendHex(P, base, s2, 0.18)) >= 4.5 - 1e-9, (i ? 'light ' : 'dark ') + n + ' tint on surface-2');
        });
    });
});

/* ── ngWhenAngular ─────────────────────────────────────────────── */
test('ngWhenAngular calls back with $rootScope once Angular is up, and gives up after the cap', function () {
    var e = load({ modules: ['core'] });
    var w = e.win;
    var queue = [];
    w.setTimeout = function (fn) { queue.push(fn); return queue.length; };
    var got = [];
    w.angular = { element: function () { return { injector: function () { return null; } }; } };
    w.ngWhenAngular(function (rs) { got.push(rs); }, { immediate: true, maxTries: 3, name: 't' });
    assert.strictEqual(got.length, 0);
    assert.strictEqual(queue.length, 1, 'retry scheduled');
    w.angular = { element: function () { return { injector: function () { return { get: function (n) { return n; } }; } }; } };
    queue.shift()();
    assert.deepStrictEqual(got, ['$rootScope']);
    assert.strictEqual(queue.length, 0, 'no further retries after success');

    /* never available: stops at maxTries instead of polling forever */
    var e2 = load({ modules: ['core'] });
    var q2 = [];
    e2.win.setTimeout = function (fn) { q2.push(fn); return q2.length; };
    var warned = 0, origWarn = console.warn;
    console.warn = function () { warned++; };
    try {
        e2.win.ngWhenAngular(function () { throw new Error('no'); }, { immediate: true, maxTries: 3 });
        while (q2.length) q2.shift()();
    } finally { console.warn = origWarn; }
    assert.strictEqual(warned, 1, 'logged once on give-up');

    /* a throwing callback is caught */
    var e3 = load({ modules: ['core'] });
    e3.win.angular = { element: function () { return { injector: function () { return { get: function () { return {}; } }; } }; } };
    var origErr = console.error; var errs = 0; console.error = function () { errs++; };
    try { e3.win.ngWhenAngular(function () { throw new Error('boom'); }, { immediate: true }); }
    finally { console.error = origErr; }
    assert.strictEqual(errs, 1);
});

test('ngWhenAngular default total wait is 3-5 minutes', function () {
    var e = load({ modules: ['core'] });
    var delays = [];
    e.win.setTimeout = function (fn, ms) { delays.push(ms); e.win._next = fn; return 1; };
    e.win.angular = { element: function () { return { injector: function () { return null; } }; } };
    var origWarn = console.warn, warned = 0;
    console.warn = function () { warned++; };
    try {
        e.win.ngWhenAngular(function () {}, { immediate: true });
        var guard = 0;
        while (e.win._next && guard++ < 1000) { var f = e.win._next; e.win._next = null; f(); }
    } finally { console.warn = origWarn; }
    var total = delays.reduce(function (a, b) { return a + b; }, 0);
    assert.strictEqual(warned, 1, 'gave up exactly once');
    assert.ok(total >= 180000 && total <= 300000, 'total wait ' + total + ' ms');
    assert.ok(Math.max.apply(null, delays) <= 5000, 'delay cap');
});

/* ── load / reconcile (init runs because readyState is not 'loading') ── */
function serverReturning(stored) {
    return function () {
        return Promise.resolve({ json: function () {
            return Promise.resolve({ status: 'OK', PerUser: true, user: { present: true, lastupdate: 't1', value: stored }, instance: {} });
        } });
    };
}
function flush() { return new Promise(function (r) { setImmediate(r); }); }
function asyncTest(name, fn) {
    return fn().then(function () { passed++; }, function (e) {
        console.error('FAIL: ' + name + '\n' + (e && e.stack || e)); process.exitCode = 1;
    });
}

/* A stateful fake of themesettings_get / themesettings_set with the real
   compare-and-swap on the user row's token. */
function fakeServer(init) {
    var st = { user: init.user || null, instance: init.instance || null, n: 0, posts: [], gets: 0, fail: !!init.fail };
    st.fetch = function (url, opts) {
        if (st.fail) return Promise.reject(new Error('down'));
        if (opts && opts.method === 'POST') {
            var p = {};
            String(opts.body).split('&').forEach(function (kv) {
                var i = kv.indexOf('=');
                p[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1));
            });
            st.posts.push(p);
            var cur = st.user ? st.user.lastupdate : '';
            var reply = (p.lastupdate || '') !== cur
                ? { status: 'ERR', error: 'conflict' }
                : (function () {
                    st.n++;
                    st.user = { lastupdate: 'new' + st.n, value: JSON.parse(p.value) };
                    return { status: 'OK', lastupdate: st.user.lastupdate };
                }());
            return Promise.resolve({ status: 200, text: function () { return Promise.resolve(JSON.stringify(reply)); } });
        }
        st.gets++;
        var body = { status: 'OK', PerUser: true,
            user: st.user ? { present: true, lastupdate: st.user.lastupdate, value: st.user.value } : { present: false },
            instance: st.instance ? { present: true, value: st.instance } : { present: false } };
        return Promise.resolve({ json: function () { return Promise.resolve(body); } });
    };
    return st;
}
function boot(server, store) {
    var e = load({ readyState: 'complete', fetch: server.fetch, store: store });
    return flush().then(flush).then(function () { return e; });
}
var local = JSON.stringify({ accentColor: '#222222' });

asyncTest('load: server copy wins when nothing is unsaved', function () {
    var e = load({ readyState: 'complete', fetch: serverReturning({ accentColor: '#111111' }),
                   store: { ngThemeSettings: JSON.stringify({ accentColor: '#222222' }) } });
    assert.strictEqual(e.win.dzNightglassSettings.get('accentColor'), '#222222', 'cache first');
    return flush().then(flush).then(function () {
        assert.strictEqual(e.win.dzNightglassSettings.get('accentColor'), '#111111');
        assert.strictEqual(JSON.parse(e.store.ngThemeSettings).accentColor, '#111111');
        assert.strictEqual(e.store.ngThemeSettingsDirty, undefined);
    });
}).then(function () {
    return asyncTest('load: unsaved local edits beat the server copy and stay flagged', function () {
        var e = load({ readyState: 'complete', fetch: serverReturning({ accentColor: '#111111' }),
                       store: { ngThemeSettings: JSON.stringify({ accentColor: '#222222' }),
                                ngThemeSettingsDirty: '1' } });
        return flush().then(flush).then(function () {
            assert.strictEqual(e.win.dzNightglassSettings.get('accentColor'), '#222222');
            assert.strictEqual(e.store.ngThemeSettingsDirty, '1');
        });
    });
}).then(function () {
    return asyncTest('load: a stale dirty flag with no local copy is dropped', function () {
        var e = load({ readyState: 'complete', fetch: serverReturning({ accentColor: '#111111' }),
                       store: { ngThemeSettingsDirty: '1' } });
        return flush().then(flush).then(function () {
            assert.strictEqual(e.win.dzNightglassSettings.get('accentColor'), '#111111');
            assert.strictEqual(e.store.ngThemeSettingsDirty, undefined);
        });
    });
}).then(function () {
    return asyncTest('load: API failure falls back to the local copy', function () {
        var e = load({ readyState: 'complete',
                       store: { ngThemeSettings: JSON.stringify({ accentColor: '#222222' }) } });
        return flush().then(flush).then(function () {
            assert.strictEqual(e.win.dzNightglassSettings.get('accentColor'), '#222222');
            e.win.dzNightglassSettings.set('accentColor', '#333333');
            assert.strictEqual(JSON.parse(e.store.ngThemeSettings).accentColor, '#333333');
            assert.strictEqual(e.store.ngThemeSettingsDirty, undefined, 'nothing to sync to');
        });
    });
}).then(function () {

    return asyncTest('load: dirty edits + unchanged server token -> local wins, Save passes the CAS', function () {
        var srv = fakeServer({ user: { lastupdate: 't1', value: { accentColor: '#111111' } } });
        return boot(srv, { ngThemeSettings: local, ngThemeSettingsDirty: '1', ngThemeSettingsToken: 't1' }).then(function (e) {
            assert.strictEqual(e.win.dzNightglassSettings.get('accentColor'), '#222222');
            var pure = e.win._ngSettingsPure;
            assert.strictEqual(pure._state.token(), 't1');
            return pure._state.save(false).then(function (ok) {
                assert.strictEqual(ok, true);
                assert.strictEqual(srv.posts.length, 1);
                assert.strictEqual(srv.posts[0].lastupdate, 't1');
                assert.strictEqual(srv.user.value.accentColor, '#222222');
                assert.strictEqual(e.store.ngThemeSettingsToken, 'new1');
                assert.strictEqual(e.store.ngThemeSettingsDirty, undefined);
            });
        });
    });
}).then(function () {
    return asyncTest('load: dirty edits + moved server token -> local kept, old token retained, Save hits the conflict prompt', function () {
        var srv = fakeServer({ user: { lastupdate: 't2', value: { accentColor: '#111111' } } });
        return boot(srv, { ngThemeSettings: local, ngThemeSettingsDirty: '1', ngThemeSettingsToken: 't1' }).then(function (e) {
            assert.strictEqual(e.win.dzNightglassSettings.get('accentColor'), '#222222', 'local copy kept');
            var pure = e.win._ngSettingsPure;
            assert.strictEqual(pure._state.token(), 't1', 'still the token the edits were based on');
            assert.strictEqual(e.store.ngThemeSettingsDirty, '1');
            var asked = 0;
            e.win.confirm = function () { asked++; return false; };   // user keeps the server copy
            return pure._state.save(false).then(function (ok) {
                assert.strictEqual(asked, 1, 'conflict confirm fired');
                assert.strictEqual(ok, false);
                assert.strictEqual(srv.posts[0].lastupdate, 't1', 'sent the old token, so the server refused');
                assert.strictEqual(srv.user.value.accentColor, '#111111', 'server copy untouched');
                assert.strictEqual(e.win.dzNightglassSettings.get('accentColor'), '#111111');
                assert.strictEqual(e.store.ngThemeSettingsToken, 't2');
            });
        });
    });
}).then(function () {
    return asyncTest('load: moved token, user overwrites at the prompt -> retry with the fresh token lands', function () {
        var srv = fakeServer({ user: { lastupdate: 't2', value: { accentColor: '#111111' } } });
        return boot(srv, { ngThemeSettings: local, ngThemeSettingsDirty: '1', ngThemeSettingsToken: 't1' }).then(function (e) {
            e.win.confirm = function () { return true; };
            return e.win._ngSettingsPure._state.save(false).then(function (ok) {
                assert.strictEqual(ok, true);
                assert.strictEqual(srv.posts.length, 2);
                assert.strictEqual(srv.posts[1].lastupdate, 't2');
                assert.strictEqual(srv.user.value.accentColor, '#222222');
            });
        });
    });
}).then(function () {
    return asyncTest('load: dirty with no recorded token and a server row -> treated as stale (prompt, not silent overwrite)', function () {
        var srv = fakeServer({ user: { lastupdate: 't2', value: { accentColor: '#111111' } } });
        return boot(srv, { ngThemeSettings: local, ngThemeSettingsDirty: '1' }).then(function (e) {
            assert.strictEqual(e.win._ngSettingsPure._state.token(), '');
        });
    });
}).then(function () {
    return asyncTest('load: localOnly keeps the local copy even when an instance default exists', function () {
        var srv = fakeServer({ instance: { accentColor: '#111111' } });
        return boot(srv, { ngThemeSettings: local, ngThemeSettingsLocalOnly: '1' }).then(function (e) {
            assert.strictEqual(e.win.dzNightglassSettings.get('accentColor'), '#222222');
            assert.strictEqual(JSON.parse(e.store.ngThemeSettings).accentColor, '#222222');
            assert.strictEqual(e.store.ngThemeSettingsLocalOnly, '1');
        });
    });
}).then(function () {
    return asyncTest('load: not dirty -> server wins and its token is remembered', function () {
        var srv = fakeServer({ user: { lastupdate: 't7', value: { accentColor: '#111111' } } });
        return boot(srv, { ngThemeSettings: local, ngThemeSettingsToken: 't1' }).then(function (e) {
            assert.strictEqual(e.win.dzNightglassSettings.get('accentColor'), '#111111');
            assert.strictEqual(e.store.ngThemeSettingsToken, 't7');
            assert.strictEqual(e.win._ngSettingsPure._state.token(), 't7');
        });
    });
}).then(function () {
    return asyncTest('load: API failure keeps the local copy and the dirty flag/token untouched', function () {
        var srv = fakeServer({ fail: true });
        return boot(srv, { ngThemeSettings: local, ngThemeSettingsDirty: '1', ngThemeSettingsToken: 't1' }).then(function (e) {
            assert.strictEqual(e.win.dzNightglassSettings.get('accentColor'), '#222222');
            assert.strictEqual(e.store.ngThemeSettingsDirty, '1');
            assert.strictEqual(e.store.ngThemeSettingsToken, 't1');
        });
    });
}).then(function () {
    console.log('settings tests passed: ' + passed);
});
