/* Contrast tests: node tests/contrast.test.js
   Plain node, no dependencies.  Parses the hex custom properties of :root
   (dark) and body.dz-light from src/css/variables.css and enforces WCAG
   contrast ratios on the text tokens and the text-on-fill tokens.
   themes/*.json presets are hard failures too (see the PRESETS section):
     - every preset has all required colour keys, each strict #rrggbb
     - text >= 4.5:1 on bg, surface, page bg and the derived surface-3; the
       soft / muted tiers (textTiers, as search.js derives them) >= 4.5, faint >= 3
     - accent, danger, warning, success >= 3:1 on bg, surface and page bg
       (UI-component contrast; as TEXT they go through --dz-*-text, derived at
       runtime by semanticText(), asserted >= 4.5 here as well)
     - pickOn(colour) and pickOn of its hover shade >= 4.5 on that colour
   Both modes (dark and the *Light keys) for every preset. */
'use strict';
var fs = require('fs');
var path = require('path');

var ROOT = path.join(__dirname, '..');
var failures = 0;
var checks = 0;

function hexToRgb(h) {
    h = String(h || '').trim().replace(/^#/, '');
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    if (!/^[0-9a-f]{6}$/i.test(h)) return null;
    return [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16) / 255; });
}
function lum(hex) {
    var c = hexToRgb(hex);
    if (!c) return null;
    c = c.map(function (v) { return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function ratio(a, b) {
    var x = lum(a), y = lum(b);
    if (x === null || y === null) return null;
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/* Custom properties declared in the first rule whose selector is exactly `sel` */
function parseBlock(css, sel) {
    var re = new RegExp('(^|\\})\\s*' + sel.replace(/[.]/g, '\\.') + '\\s*\\{', 'm');
    var m = re.exec(css);
    if (!m) throw new Error('selector not found in variables.css: ' + sel);
    var start = m.index + m[0].length;
    var end = css.indexOf('\n}', start);
    var body = css.slice(start, end).replace(/\/\*[\s\S]*?\*\//g, '');
    var vars = {};
    body.replace(/(--[\w-]+)\s*:\s*([^;]+);/g, function (_, k, v) { vars[k] = v.trim(); return ''; });
    return vars;
}

var css = fs.readFileSync(path.join(ROOT, 'src', 'css', 'variables.css'), 'utf8').replace(/\r/g, '');
var dark = parseBlock(css, ':root');
/* The default light accent is deep enough for white text */
(function () {
    var a = ratio('#ffffff', parseBlock(css, 'body.dz-light')['--dz-accent']);
    checks++;
    if (a < 4.5) { failures++; console.error('FAIL light accent vs white = ' + a.toFixed(2)); }
}());
var light = Object.assign({}, dark, parseBlock(css, 'body.dz-light'));   /* light inherits what it does not set */

function resolve(vars, name) {
    var v = vars[name], guard = 0;
    while (v && /^var\(/.test(v) && guard++ < 5) {
        var m = /^var\(\s*(--[\w-]+)/.exec(v);
        v = m ? vars[m[1]] : null;
    }
    return v && /^#[0-9a-f]{3,6}$/i.test(v) ? v : null;
}

function check(mode, vars, fg, bg, min) {
    checks++;
    var f = resolve(vars, fg), b = resolve(vars, bg);
    if (!f || !b) {
        failures++;
        console.error('FAIL [' + mode + '] ' + fg + ' / ' + bg + ': token missing or not a hex colour (' + f + ', ' + b + ')');
        return;
    }
    var r = ratio(f, b);
    if (r < min) {
        failures++;
        console.error('FAIL [' + mode + '] ' + fg + ' ' + f + ' on ' + bg + ' ' + b + ' = ' + r.toFixed(2) + ' (need ' + min + ')');
    }
}

[['dark', dark], ['light', light]].forEach(function (pair) {
    var mode = pair[0], vars = pair[1];
    ['--dz-text', '--dz-text-soft', '--dz-text-muted'].forEach(function (t) {
        ['--dz-surface', '--dz-surface-2', '--dz-surface-3', '--dz-bg'].forEach(function (s) {
            check(mode, vars, t, s, 4.5);
        });
    });
    check(mode, vars, '--dz-text-faint', '--dz-surface', 3);
    check(mode, vars, '--dz-on-accent', '--dz-accent', 4.5);
    check(mode, vars, '--dz-on-danger', '--dz-danger', 4.5);
    check(mode, vars, '--dz-on-success', '--dz-success', 4.5);
    check(mode, vars, '--dz-on-warning', '--dz-warning', 4.5);
    /* hover fills (darker/lighter variants) need their own on-token */
    ['accent', 'danger', 'success', 'warning'].forEach(function (n) {
        check(mode, vars, '--dz-on-' + n + '-hover', '--dz-' + n + '-hover', 4.5);
    });
    /* palette tokens that reach the UI as text / glyphs (tags, language
       names, sun arrows): 4.5:1 on the card surfaces in both modes */
    ['--dz-widget-grid', '--dz-widget-energy-price', '--dz-sun-up', '--dz-sun-down'].forEach(function (t) {
        ['--dz-surface', '--dz-surface-2', '--dz-bg'].forEach(function (b) { check(mode, vars, t, b, 4.5); });
    });
    /* the legacy aliases must resolve to the same colours */
    check(mode, vars, '--dz-btn-on-color', '--dz-accent', 4.5);
    check(mode, vars, '--dz-btn-on-warning', '--dz-warning', 4.5);
    check(mode, vars, '--dz-btn-primary-text', '--dz-btn-primary-bg', 4.5);
    check(mode, vars, '--dz-btn-primary-text', '--dz-btn-info-bg', 4.5);
    check(mode, vars, '--dz-on-danger', '--dz-btn-danger-bg', 4.5);
    check(mode, vars, '--dz-on-success', '--dz-btn-success-bg', 4.5);
    check(mode, vars, '--dz-on-warning', '--dz-btn-warning-bg', 4.5);
});

/* ── Semantic colours as TEXT (*-text tokens) ─────────────────────────
   >= 4.5:1 on the surfaces and on the 12 / 15 / 18% tint of the base
   colour over the surfaces they sit on (status chips, attention rows). */
function blend(fgHex, bgHex, a) {
    var f = hexToRgb(fgHex), b = hexToRgb(bgHex);
    return '#' + [0, 1, 2].map(function (i) {
        var v = Math.round((f[i] * a + b[i] * (1 - a)) * 255);
        return (v < 16 ? '0' : '') + v.toString(16);
    }).join('');
}
[['dark', dark], ['light', light]].forEach(function (pair) {
    var mode = pair[0], vars = pair[1];
    ['accent', 'danger', 'warning', 'success'].forEach(function (n) {
        var t = '--dz-' + n + '-text';
        ['--dz-surface', '--dz-surface-2', '--dz-bg'].forEach(function (s) { check(mode, vars, t, s, 4.5); });
        var fg = resolve(vars, t), base = resolve(vars, '--dz-' + n);
        ['--dz-surface', '--dz-surface-2'].forEach(function (s) {
            var sv = resolve(vars, s);
            [0.12, 0.15, 0.18].forEach(function (a) {
                checks++;
                if (!fg || !base || !sv) { failures++; console.error('FAIL [' + mode + '] ' + t + ' tint: token missing'); return; }
                var r = ratio(fg, blend(base, sv, a));
                if (r < 4.5) {
                    failures++;
                    console.error('FAIL [' + mode + '] ' + t + ' ' + fg + ' on ' + n + ' tint ' + (a * 100) + '% over ' + s + ' = ' + r.toFixed(2) + ' (need 4.5)');
                }
            });
        });
    });
    /* panels and the status bar are solid, never translucent */
    ['--dz-panel-bg', '--dz-sb-bg', '--dz-modal-bg-start', '--dz-modal-bg-end'].forEach(function (t) {
        checks++;
        if (!resolve(vars, t)) { failures++; console.error('FAIL [' + mode + '] ' + t + ' must resolve to a solid hex colour'); }
    });
    /* flat: no gradient between the start / end tokens */
    [['--dz-modal-bg-start', '--dz-modal-bg-end'], ['--dz-body-bg-start', '--dz-body-bg-end']].forEach(function (p) {
        checks++;
        if (resolve(vars, p[0]) !== resolve(vars, p[1])) { failures++; console.error('FAIL [' + mode + '] ' + p[0] + ' and ' + p[1] + ' differ (flat design)'); }
    });
});

/* ── Presets (themes/*.json): hard failures ───────────────────────────
   search.js is loaded into a vm so pickOn / textTiers / semanticText are the
   very functions that derive the runtime tokens. */
var vm = require('vm');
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
function loadPure() {
    var win = {};
    win.window = win;
    win.document = {
        readyState: 'loading', currentScript: null, addEventListener: function () {},
        head: { appendChild: function () {} }, body: null,
        documentElement: { style: { setProperty: function () {} }, classList: { toggle: function () {} } },
        getElementById: function () { return null; }, querySelector: function () { return null; },
        querySelectorAll: function () { return []; }, createElement: function () { return { style: {} }; }
    };
    win.addEventListener = function () {};
    win.location = { href: 'http://h/domoticz/', pathname: '/domoticz/' };
    win.localStorage = { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {} };
    win.sessionStorage = win.localStorage;
    win.matchMedia = function () { return { matches: false, addListener: function () {}, addEventListener: function () {} }; };
    win.fetch = function () { return Promise.reject(new Error('offline')); };
    win.setTimeout = function () { return 1; };
    win.clearTimeout = function () {};
    win.requestAnimationFrame = function () {};
    win.MutationObserver = function () { this.observe = function () {}; this.disconnect = function () {}; };
    win.navigator = { userAgent: '' };
    win.$ = stub(); win.jQuery = win.$; win.console = console;
    ['Promise', 'URL', 'JSON', 'Object', 'Array', 'Math', 'parseInt', 'parseFloat', 'String', 'Date',
     'RegExp', 'Error', 'isNaN', 'Number', 'Boolean', 'Set', 'Map', 'WeakMap', 'Symbol',
     'encodeURIComponent', 'decodeURIComponent'].forEach(function (n) { win[n] = global[n]; });
    var ctx = vm.createContext(win);
    ['core', 'search'].forEach(function (n) {
        vm.runInContext(fs.readFileSync(path.join(ROOT, 'src', 'js', n + '.js'), 'utf8'), ctx, { filename: n + '.js' });
    });
    return win._ngSettingsPure;
}
var P = loadPure();
if (!P) { console.error('FAIL search.js did not expose window._ngSettingsPure'); process.exit(1); }

var REQUIRED = ['accentColor', 'dangerColor', 'warningColor', 'successColor',
                'bgColor', 'surfaceColor', 'borderColor', 'textColor', 'pageBgColor'];
var REQUIRED_KEYS = [];
REQUIRED.forEach(function (k) { REQUIRED_KEYS.push(k, k + 'Light'); });
var HEX6 = /^#[0-9a-fA-F]{6}$/;

var worst = { dark: {}, light: {} };
function note(mode, what, r, who) {
    var w = worst[mode][what];
    if (!w || r < w.r) worst[mode][what] = { r: r, who: who };
}
function need(cond, msg) { checks++; if (!cond) { failures++; console.error('FAIL ' + msg); } }

var dir = path.join(ROOT, 'themes');
var presetFiles = fs.readdirSync(dir).filter(function (f) { return /\.json$/.test(f); }).sort();
need(presetFiles.length > 0, 'no themes/*.json found');
presetFiles.forEach(function (f) {
    var j;
    try { j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); }
    catch (e) { failures++; console.error('FAIL ' + f + ': invalid JSON'); return; }
    var c = j.colors || {};
    var keysOk = true;
    REQUIRED_KEYS.forEach(function (k) {
        checks++;
        if (!HEX6.test(String(c[k] || ''))) { keysOk = false; failures++; console.error('FAIL ' + f + ': colors.' + k + ' must be strict #rrggbb (got ' + JSON.stringify(c[k]) + ')'); }
    });
    ['bg', 'surface', 'accent', 'text'].forEach(function (k) {
        need(j.preview && HEX6.test(String(j.preview[k] || '')), f + ': preview.' + k + ' must be strict #rrggbb');
    });
    need(typeof j.name === 'string' && j.name, f + ': name missing');
    if (!keysOk) return;
    [['dark', '', false], ['light', 'Light', true]].forEach(function (v) {
        var mode = v[0], sx = v[1], isLight = v[2];
        var bg = c['bgColor' + sx], sf = c['surfaceColor' + sx], pb = c['pageBgColor' + sx], tx = c['textColor' + sx];
        var s3 = isLight ? P.darkenHex(sf, 10) : P.lightenHex(sf, 10);
        var surfaces = [bg, sf, pb, s3];
        var tag = f + ' [' + mode + ']';
        function min(fg, list) { return Math.min.apply(null, list.map(function (s) { return P.contrastRatio(fg, s); })); }
        function atLeast(label, fg, list, thr, key) {
            checks++;
            var r = min(fg, list);
            note(mode, key, r, f);
            if (r < thr) { failures++; console.error('FAIL ' + tag + ' ' + label + ' ' + fg + ' = ' + r.toFixed(2) + ' (need ' + thr + ')'); }
        }
        atLeast('text', tx, surfaces, 4.5, 'text');
        var t = P.textTiers(tx, isLight, surfaces);
        atLeast('soft text', t.soft, surfaces, 4.5, 'soft');
        atLeast('muted text', t.muted, surfaces, 4.5, 'muted');
        atLeast('faint text', t.faint, surfaces, 3, 'faint');
        ['accent', 'danger', 'warning', 'success'].forEach(function (n) {
            var col = c[n + 'Color' + sx];
            atLeast(n, col, [bg, sf, pb], 3, 'fill:' + n);
            /* text on a solid fill, and on the hover shade (as onTokens() in search.js) */
            [[col, 'on-' + n], [P.darkenHex(col, 20), 'on-' + n + '-hover']].forEach(function (p) {
                checks++;
                var r = P.contrastRatio(P.pickOn(p[0]), p[0]);
                note(mode, 'pickOn', r, f + ' ' + n);
                if (r < 4.5) { failures++; console.error('FAIL ' + tag + ' ' + p[1] + ' ' + P.pickOn(p[0]) + ' on ' + p[0] + ' = ' + r.toFixed(2) + ' (need 4.5)'); }
            });
            /* the runtime *-text token */
            var tt = P.semanticText(col, isLight, [bg, sf, pb], [bg, sf]);
            atLeast(n + '-text', tt, [bg, sf, pb], 4.5, 'semantic text');
        });
    });
});

if (failures) { console.error(failures + ' contrast check(s) failed'); process.exit(1); }
['dark', 'light'].forEach(function (m) {
    console.log('worst-case ' + m + ': ' + Object.keys(worst[m]).filter(function (k) { return !/^fill\(/.test(k); }).map(function (k) {
        return k + ' ' + worst[m][k].r.toFixed(2) + ' (' + worst[m][k].who + ')';
    }).join('; '));
});
console.log('contrast tests passed: ' + checks + ' checks, ' + presetFiles.length + ' presets x 2 modes');
