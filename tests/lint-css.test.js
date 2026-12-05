/* Flat-design lint: node tests/lint-css.test.js
   Plain node, no dependencies.  Enforces the Nightglass "no glass, no
   gradients, no glow" rules on src/css/*.css and on the CSS strings that
   src/js/*.js injects:
     - no backdrop-filter (or -webkit-backdrop-filter) outside comments
     - no `gradient(` outside the allow-list below
     - no `transition: all`
     - no `filter:` with a blur( or a coloured `drop-shadow(0 0 ...)` halo
       (neutral black / white / grey shadows are fine)
     - none of the removed navbar animations (dzNavFadeIn, dzDropdownItemIn,
       ddSkeletonShimmer) and no animation-delay in navbar rules
   A gradient may stay only when it is purely decorative or a hard-stop
   fill trick, and then it must be marked in the CSS with a
   `lint-allow-gradient` comment on the same line or on the line directly
   above it (the allow-list of record), or be listed in JS_GRADIENT_ALLOW.

   Hard-coded colours: every `#rgb` / `#rrggbb` / `#rrggbbaa` literal in
   src/css/*.css outside variables.css is counted (comments stripped).  The
   count is printed as a warning and the test FAILS when it grows past
   HEX_BASELINE.  New colours belong in variables.css as tokens with a
   body.dz-light value; when you remove literals, lower HEX_BASELINE.
   The remaining literals (see DESIGN.md "Hard-coded colours") are:
   attribute selectors that match Domoticz inline styles (`[style*="color:#fff"]`
   and the energy-widget `fill:#efc040` family), the white ring of the colour
   wheel cursor / slider cursor / colour-preset swatches (drawn on arbitrary
   colours, with their own light-mode rules), the fixed cold / hot thermometer
   dots, white text on the fixed-dark overlay close button and dark text on
   the tour button whose hue is chosen per step.

   Type floor: no `font-size` below 0.75rem / 12px (px, rem; em is relative
   and not judged) in src/css or in injected CSS in src/js.  An icon-only
   glyph (never text) may be smaller, but not below 11px, and must carry a
   `lint-allow-small-font` comment on the same line or the line above.

   Scale tokens: literal `border-radius: Npx` declarations and literal
   `font-size` lengths (px / rem / em) outside variables.css are counted like
   the hex colours (RADIUS_BASELINE / FONT_BASELINE below): printed as a
   warning, and the test FAILS when a count grows.  New code uses
   var(--dz-r-*) and var(--dz-fs-*) (variables.css, DESIGN.md "Scales"); when
   you migrate literals, lower the baseline.  events-editor.css (Ace editor
   chrome) is the one file not migrated yet. */
'use strict';
var fs = require('fs');
var path = require('path');

var ROOT = path.join(__dirname, '..');
var CSS_DIR = path.join(ROOT, 'src', 'css');
var JS_DIR = path.join(ROOT, 'src', 'js');
var MARKER = 'lint-allow-gradient';

/* Recorded count of colour literals outside variables.css (was ~90 lines before the
   tokenisation pass; lower it when you remove more, never raise it). */
var HEX_BASELINE = 19;
var hexCount = 0;

/* Recorded counts of literal radius / font-size declarations outside
   variables.css after the scale-token migration (lower them, never raise). */
var RADIUS_BASELINE = 10;
var FONT_BASELINE = 94;
var radiusCount = 0;
var fontCount = 0;
var SMALL_MARKER = 'lint-allow-small-font';
var FS_RE = /(^|[^-\w"'])font-size\s*:\s*([\d.]+)(px|rem)\b/i;
function smallFont(ln) {
    var m = FS_RE.exec(ln);
    if (!m) return null;
    var px = parseFloat(m[2]) * (m[3].toLowerCase() === 'rem' ? 16 : 1);
    return px < 12 - 0.001 ? px : null;
}
var HEX_RE = /#[0-9a-fA-F]{3,8}\b/g;

/* JS gradients that stay: file -> substrings of the offending line.
   card-features.js builds the data-driven range scale from the colour
   ranges the user configured in Domoticz (see animations.css,
   .dz-range-gradient). */
var JS_GRADIENT_ALLOW = {
    'card-features.js': ["'linear-gradient(to right, '"]
};

var failures = [];
var checks = 0;
function fail(msg) { failures.push(msg); }

function stripCssComments(s) {
    /* keep newlines so line numbers survive */
    return s.replace(/\/\*[\s\S]*?\*\//g, function (m) { return m.replace(/[^\n]/g, ' '); });
}
function stripJsComments(s) {
    s = s.replace(/\/\*[\s\S]*?\*\//g, function (m) { return m.replace(/[^\n]/g, ' '); });
    return s.replace(/(^|[^:'"\w\\])\/\/[^\n]*/g, function (m, p) { return p; });
}
function lineOf(text, idx) { return text.slice(0, idx).split('\n').length; }

/* filter: blur(...) and coloured drop-shadow(0 0 ...) halos are glow.
   A drop-shadow colour is neutral when it is black, white, a grey, or an
   rgba() of equal channels. */
function neutralColour(c) {
    c = c.trim().toLowerCase();
    if (/^(black|white|transparent)$/.test(c)) return true;
    var m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(c);
    if (m) return m[1] === m[2] && m[2] === m[3];
    m = /^#([0-9a-f]{3}|[0-9a-f]{6})\b/.exec(c);
    if (m) {
        var h = m[1].length === 3 ? m[1].split('').map(function (x) { return x + x; }).join('') : m[1];
        return h.slice(0, 2) === h.slice(2, 4) && h.slice(2, 4) === h.slice(4, 6);
    }
    return false;                      /* var(--dz-accent), named colours, hsl ... */
}
function glowFilterCheck(ln, where) {
    var m = /(^|[^-\w])filter\s*:\s*([^;}]*)/i.exec(ln);
    if (!m) return;
    var val = m[2];
    if (/\bblur\(/i.test(val)) fail(where + ' filter: blur( is not allowed: ' + ln.trim().slice(0, 80));
    var re = /drop-shadow\(\s*0(?:px)?\s+0(?:px)?\s+[^)]*?(rgba?\([^)]*\)|#[0-9a-f]{3,8}|var\([^)]*\)|[a-z]+)\s*\)/gi, d;
    while ((d = re.exec(val))) {
        if (!neutralColour(d[1])) fail(where + ' coloured drop-shadow(0 0 ...) halo: ' + ln.trim().slice(0, 80));
    }
}

fs.readdirSync(CSS_DIR).filter(function (f) { return /\.css$/.test(f); }).sort().forEach(function (f) {
    var raw = fs.readFileSync(path.join(CSS_DIR, f), 'utf8').replace(/\r/g, '');
    var rawLines = raw.split('\n');
    var code = stripCssComments(raw);
    var codeLines = code.split('\n');
    if (f !== 'variables.css') {
        hexCount += (code.match(HEX_RE) || []).length;
        (code.match(/(^|[^-\w])border-radius\s*:[^;}]*/g) || []).forEach(function (d) {
            if (d.indexOf('var(') === -1 && /\dpx/.test(d)) radiusCount++;
        });
        (code.match(/(^|[^-\w"'])font-size\s*:\s*[\d.]+(px|rem|em)\b/g) || []).forEach(function () { fontCount++; });
    }
    codeLines.forEach(function (ln, i) {
        var where = 'src/css/' + f + ':' + (i + 1);
        checks++;
        if (/backdrop-filter/.test(ln)) fail(where + ' backdrop-filter is not allowed');
        if (/gradient\(/.test(ln)) {
            var ok = false;
            for (var k = Math.max(0, i - 1); k <= i; k++) if (rawLines[k].indexOf(MARKER) !== -1) ok = true;
            if (!ok) fail(where + ' gradient( without a ' + MARKER + ' marker: ' + ln.trim().slice(0, 80));
        }
        if (/transition:\s*all\b/.test(ln)) fail(where + ' "transition: all" is not allowed; list the properties');
        glowFilterCheck(ln, where);
        var small = smallFont(ln);
        if (small !== null) {
            var allowed = false;
            for (var q = Math.max(0, i - 1); q <= i; q++) if (rawLines[q].indexOf(SMALL_MARKER) !== -1) allowed = true;
            if (!allowed) fail(where + ' font-size ' + small + 'px is below the 12px text floor (icon-only glyphs: >= 11px plus a ' + SMALL_MARKER + ' comment): ' + ln.trim().slice(0, 80));
            else if (small < 11 - 0.001) fail(where + ' even an icon-only glyph must be >= 11px, got ' + small + 'px');
        }
        if (/@keyframes\s+(dzNavFadeIn|dzDropdownItemIn|ddSkeletonShimmer)\b/.test(ln)) fail(where + ' removed keyframes came back');
        if (/animation[^;]*\b(dzNavFadeIn|dzDropdownItemIn|ddSkeletonShimmer)\b/.test(ln)) fail(where + ' uses a removed keyframes');
    });
    /* animation-delay inside navbar rules */
    var re = /([^{}]+)\{([^{}]*)\}/g, m;
    while ((m = re.exec(code))) {
        checks++;
        if (/\.navbar|#appnavbar|\.dz-nav-/.test(m[1]) && /animation-delay/.test(m[2])) {
            fail('src/css/' + f + ':' + lineOf(code, m.index + m[1].length) + ' animation-delay in a navbar rule: ' + m[1].trim().slice(0, 60));
        }
    }
});

fs.readdirSync(JS_DIR).filter(function (f) { return /\.js$/.test(f); }).sort().forEach(function (f) {
    var code = stripJsComments(fs.readFileSync(path.join(JS_DIR, f), 'utf8').replace(/\r/g, ''));
    code.split('\n').forEach(function (ln, i) {
        var where = 'src/js/' + f + ':' + (i + 1);
        checks++;
        if (/backdrop-?filter|backdropFilter/i.test(ln)) fail(where + ' backdrop-filter in injected CSS');
        if (/gradient\(/.test(ln)) {
            var allow = (JS_GRADIENT_ALLOW[f] || []).some(function (s) { return ln.indexOf(s) !== -1; });
            if (!allow) fail(where + ' gradient( in injected CSS: ' + ln.trim().slice(0, 80));
        }
        if (/transition:\s*all\b/.test(ln)) fail(where + ' "transition: all" in injected CSS');
        glowFilterCheck(ln, where);
        var jsSmall = smallFont(ln);
        if (jsSmall !== null && ln.indexOf(SMALL_MARKER) === -1) fail(where + ' font-size ' + jsSmall + 'px is below the 12px text floor in injected CSS');
    });
});

if (hexCount > HEX_BASELINE) {
    fail('hard-coded colour literals outside variables.css: ' + hexCount + ' > baseline ' + HEX_BASELINE + '; add a token to variables.css (both modes) instead');
} else if (hexCount < HEX_BASELINE) {
    console.warn('WARN hard-coded colour literals outside variables.css: ' + hexCount + ' (baseline ' + HEX_BASELINE + '; lower HEX_BASELINE)');
} else {
    console.warn('WARN hard-coded colour literals outside variables.css: ' + hexCount + ' (= baseline, see the header for why they stay)');
}

function baseline(label, count, base, hint) {
    if (count > base) {
        fail(label + ': ' + count + ' > baseline ' + base + '; ' + hint);
    } else if (count < base) {
        console.warn('WARN ' + label + ': ' + count + ' (baseline ' + base + '; lower the baseline)');
    } else {
        console.warn('WARN ' + label + ': ' + count + ' (= baseline; migrate to tokens when you touch the rule)');
    }
}
baseline('literal border-radius px declarations outside variables.css', radiusCount, RADIUS_BASELINE, 'use var(--dz-r-xs|sm|md|lg|xl|pill)');
baseline('literal font-size lengths outside variables.css', fontCount, FONT_BASELINE, 'use var(--dz-fs-xs|sm|md|lg|xl)');

/* Navbar dropdowns are position:fixed with top:100%; they only land under
   their toggle while each top-level li is a containing block (transform). */
checks++;
var layoutCss = fs.readFileSync(path.join(CSS_DIR, 'layout.css'), 'utf8').replace(/\r/g, '');
if (!/\.navbar \.nav > li\s*\{[^}]*transform:\s*translateY\(0\)/.test(layoutCss)) {
    fail('layout.css: ".navbar .nav > li" needs transform: translateY(0) (containing block for the fixed dropdown menus)');
}

/* Issue #313: the mobile (max-width 767px) full-screen menu and its scrim are
   fixed to the viewport, so the top-level li must NOT be transformed there. */
checks++;
var animCss = fs.readFileSync(path.join(CSS_DIR, 'animations.css'), 'utf8').replace(/\r/g, '');
var mobBlock = animCss.slice(animCss.indexOf('@media (max-width: 767px)'));
if (!/\.navbar \.nav > li\s*\{[^}]*transform:\s*none/.test(mobBlock)) {
    fail('animations.css: the mobile block needs ".navbar .nav > li { transform: none }" (fixed menu anchors to the viewport, #313)');
}

/* Compact Dynamic Dashboard tile (#301). Every selector that mentions
   .dd-dz-compact (components.css and doctor.css, comments ignored) must start
   with ".dd-dz-compact .dd-dz-inner" or "html.ng-touch-compact .dd-dz-compact
   .dd-dz-inner" (the bare form is allowed but unused: compact tiles are
   painted by the card only), mention it once and before div.item (a duplicated prefix inside
   div.item can never match). The layout contract (grid row, row numbers, static
   timestamp) is asserted below. */
function readCss(name) {
    return fs.readFileSync(path.join(CSS_DIR, name), 'utf8').replace(/\r/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
}
function splitSelectors(css) {
    var out = [];
    css.replace(/([^{}]+)\{/g, function (_, prelude) {
        var depth = 0, cur = '';
        for (var k = 0; k < prelude.length; k++) {
            var ch = prelude[k];
            if (ch === '(') depth++;
            if (ch === ')') depth--;
            if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else { cur += ch; }
        }
        out.push(cur.trim());
        return '';
    });
    return out;
}
var compactNoComments = readCss('components.css');
var compactDoctor = readCss('doctor.css');
/* Drop the @supports / @container / @media openers so the first rule inside one is matched as a rule (their stray closing braces are harmless to the rule regex). */
function unwrapAt(css) { return css.replace(/@(supports|container|media)\b[^{]*\{/g, ''); }
var compactFiles = [['components.css', compactNoComments], ['doctor.css', compactDoctor]];
var compactTotal = 0;
compactFiles.forEach(function (f) {
    var sels = splitSelectors(f[1]).filter(function (sel) { return sel.indexOf('.dd-dz-compact') !== -1; });
    compactTotal += sels.length;
    sels.forEach(function (sel) {
        checks++;
        var short = sel.replace(/\s+/g, ' ').slice(0, 120);
        var n = sel.split('.dd-dz-compact').length - 1;
        if (n > 1) {
            fail(f[0] + ': ".dd-dz-compact" appears ' + n + ' times in one selector (it can never match): ' + short);
        }
        var firstCompact = sel.indexOf('.dd-dz-compact');
        var divItem = sel.indexOf('div.item');
        if (divItem !== -1 && firstCompact > divItem) {
            fail(f[0] + ': ".dd-dz-compact" must come before "div.item" in a selector: ' + short);
        }
        var okStart = sel === '.dd-dz-compact' ||
            /^(html\.ng-touch-compact\s+)?\.dd-dz-compact\s+\.dd-dz-inner(?![\w-])/.test(sel);
        if (!okStart) {
            fail(f[0] + ': a .dd-dz-compact selector must start with ".dd-dz-compact .dd-dz-inner" or "html.ng-touch-compact .dd-dz-compact .dd-dz-inner": ' + short);
        }
    });
});
checks++;
if (!compactTotal) {
    fail('no .dd-dz-compact selectors found (#301)');
}
/* Body of the first rule whose selector list contains a selector matching selRe. */
function compactRuleBodies(selRe) {
    var bodies = [];
    unwrapAt(compactNoComments).replace(/([^{}]+)\{([^}]*)\}/g, function (_, prelude, body) {
        if (splitSelectors(prelude + '{').some(function (s) { return s.indexOf('.dd-dz-compact') !== -1 && selRe.test(s); })) bodies.push(body);
        return '';
    });
    return bodies;
}
function compactHas(selRe, propRe, msg) {
    checks++;
    if (!compactRuleBodies(selRe).some(function (b) { return propRe.test(b); })) fail('components.css: ' + msg + ' (#301)');
}
checks++;
if (!/\.dd-dz-compact[^{]*tbody tr\s*\{[^}]*display:\s*grid/.test(compactNoComments)) {
    fail('components.css: the .dd-dz-compact tile needs its grid row (tbody tr { display: grid }) (#301)');
}
checks++;
if (!/\.dd-dz-compact[^{]*\.dz-time\s*\{[^}]*position:\s*static/.test(compactNoComments)) {
    fail('components.css: the .dd-dz-compact footer timestamp (.dz-time) must be position: static (#301)');
}
/* Compact rules change layout and size, not the effects of a normal tile (#301):
   transform / will-change disable the tilt and hover lift, and a transparent
   background or border:none on the card removes its surface, accent and ring. */
unwrapAt(compactNoComments + '\n' + compactDoctor).replace(/([^{}]+)\{([^}]*)\}/g, function (_, prelude, body) {
    var sels = splitSelectors(prelude + '{').filter(function (s) { return s.indexOf('.dd-dz-compact') !== -1; });
    if (!sels.length) return '';
    var onCard = sels.some(function (s) { return /(div\.item(\.itemBlock)?|\.itemBlock)(:hover|\.dz-temp-accent\.dz-range-gradient)*$/.test(s) || /\.itemBlock:hover > div\.item$/.test(s); });
    if (/(^|[;\s])(transform|will-change)\s*:[^;]*!important/.test(body) ||
        (onCard && /(^|[;\s])(border|background)\s*:\s*(none|transparent)/.test(body)) ||
        (onCard && /(^|[;\s])background-color\s*:\s*transparent/.test(body)) ||
        /(^|[;\s])animation(-name)?\s*:\s*none/.test(body) ||
        (sels.some(function (s) { return /::after$/.test(s); }) && /(^|[;\s])display\s*:\s*none/.test(body))) {
        fail('components.css: a .dd-dz-compact rule disables a normal-tile effect (transform / will-change / transparent card): ' + sels[0].slice(0, 90) + ' (#301)');
    }
    return '';
});
compactHas(/td:first-child$/, /grid-column:\s*1\s*\/\s*-1/, 'the name cell (td:first-child) must span grid-column: 1 / -1');
compactHas(/td:first-child$/, /grid-row:\s*1\s*;/, 'the name cell (td:first-child) must sit in grid-row: 1');
compactHas(/td#bigtext$/, /grid-row:\s*2\s*;/, 'the value cell (td#bigtext) must sit in grid-row: 2');
compactHas(/td#bigtext$/, /align-self:\s*center/, 'the value cell (td#bigtext) must have align-self: center');
compactHas(/td#bigtext$/, /text-align:\s*start/, 'the value cell (td#bigtext) must be text-align: start (left-aligned beside the icon)');
compactHas(/td:is\(#img[^)]*\)$/, /grid-row:\s*2\s*;/, 'the icon cells (td:is(#img...)) must sit in grid-row: 2');
compactHas(/td\.input$/, /grid-row:\s*5\s*;/, 'the slider cell (td.input) must sit in grid-row: 5');
checks++;
if (!/html\.ng-touch-compact \.dd-dz-compact[^{]*td:is\(#img/.test(compactDoctor)) {
    fail('doctor.css: the compact tile icon needs a coarse-pointer size and an html.ng-touch-compact override (#301)');
}

if (failures.length) {
    failures.forEach(function (m) { console.error('FAIL ' + m); });
    console.error(failures.length + ' lint failure(s)');
    process.exit(1);
}
console.log('lint-css tests passed: ' + checks + ' checks');
