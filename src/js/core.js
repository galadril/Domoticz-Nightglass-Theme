/*
 *  Nightglass - src/js/core.js
 *  First module loaded by custom.js: shared helpers (escaping, colour and
 *  class validation, API URL), Ace editor theme persistence, Highcharts
 *  palette, logo, and the dark/light toggle.
 *
 *  jQuery ($), Highcharts and all Domoticz globals are available.
 */

/* -- API base helper ------------------------------------------------
   window.ngApiUrl(query) -> '<domoticz root>json.htm?<query>'.
   The root is derived once from this script's URL: the theme lives at
   <root>styles/<theme>/src/js/core.js, so everything up to and including
   the slash before the last '/styles/' is the Domoticz root (this also
   covers Domoticz served under a URL prefix).  When the URL is unusable
   the result is a relative 'json.htm?...'.                           */
(function () {
    'use strict';
    function rootFromSrc(src, pageHref) {
        try {
            var path = new URL(src, pageHref || window.location.href).pathname;
            var cut = path.lastIndexOf('/styles/');
            if (cut !== -1) return path.substring(0, cut + 1);
        } catch (e) { /* fall through to relative */ }
        return '';
    }
    var root = '';
    try {
        var src = (document.currentScript && document.currentScript.src) || '';
        if (!src) {
            var tags = document.querySelectorAll('script[src]');
            for (var i = tags.length - 1; i >= 0; i--) {
                if (/\/(custom|core)\.js(\?|$)/.test(tags[i].src)) { src = tags[i].src; break; }
            }
        }
        if (src) root = rootFromSrc(src);
    } catch (e) { root = ''; }
    window.ngApiUrl = function (query) {
        query = String(query == null ? '' : query).replace(/^\/?json\.htm\??/, '').replace(/^\?/, '');
        return root + 'json.htm' + (query ? '?' + query : '');
    };
    window._ngApiRootFromSrc = rootFromSrc; /* exposed for tests */

    /* Bounded fetch for every theme request (#325).  A request that hangs
       (laptop sleep, dropped Wi-Fi, a stalled Domoticz) otherwise keeps one of
       the browser's few connections per host forever and starves Domoticz's
       own loads.  Aborts after opts.timeout ms (default 15 s; 0 disables).
       Without AbortController the returned promise still settles on time
       (the request itself cannot be cancelled there).  */
    window.NG_FETCH_TIMEOUT = 15000;
    window.ngFetch = function (url, opts) {
        opts = opts || {};
        var ms = opts.timeout === undefined ? window.NG_FETCH_TIMEOUT : opts.timeout;
        var init = {};
        Object.keys(opts).forEach(function (k) { if (k !== 'timeout') init[k] = opts[k]; });
        if (!(ms > 0)) return fetch(url, init);
        var ctl = typeof AbortController === 'function' ? new AbortController() : null;
        if (ctl && !init.signal) init.signal = ctl.signal;
        return new Promise(function (resolve, reject) {
            var done = false;
            var t = setTimeout(function () {
                if (done) return;
                done = true;
                if (ctl) { try { ctl.abort(); } catch (e) { /* already settled */ } }
                reject(new Error('ngFetch timeout after ' + ms + ' ms'));
            }, ms);
            fetch(url, init).then(function (r) {
                if (done) return;
                done = true; clearTimeout(t); resolve(r);
            }, function (e) {
                if (done) return;
                done = true; clearTimeout(t); reject(e);
            });
        });
    };

    /* The one state-flash implementation (card-features.js observer and the
       sparklines.js device_update hook both call it).  One cleanup listener per
       card, replaced by the next flash; it only reacts to the card's own
       animation (child animations bubble up); nothing runs in a hidden tab,
       where animationend would never fire.  */
    window.ngFlashCard = function (card, cls) {
        if (!card || document.hidden) return;
        card.classList.remove('dz-flash-on', 'dz-flash-off');
        void card.offsetWidth; /* reflow so the animation restarts */
        card.classList.add(cls);
        if (card._dzFlashRm) card.removeEventListener('animationend', card._dzFlashRm);
        card._dzFlashRm = function rm(e) {
            if (e && e.target !== card) return;
            card.removeEventListener('animationend', rm);
            card._dzFlashRm = null;
            card.classList.remove('dz-flash-on', 'dz-flash-off');
        };
        card.addEventListener('animationend', card._dzFlashRm);
    };
}());

/* -- Shared security helpers --------------------------------------
   Loaded first so every later module can rely on them.  Anything that
   reaches innerHTML / style / class attributes from stored settings,
   server data or device values should go through these.              */
(function () {
    'use strict';
    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/`/g, '&#96;');
    }
    /* #rgb / #rrggbb / #rrggbbaa, or the fallback. */
    function safeColor(c, fallback) {
        return (typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c.trim()))
            ? c.trim() : (fallback || '');
    }
    /* A space-separated list of CSS class tokens, or the fallback. */
    function safeClass(c, fallback) {
        return (typeof c === 'string' && /^[A-Za-z0-9_:\- ]+$/.test(c))
            ? c : (fallback || '');
    }
    /* Strips characters that could break out of an HTML attribute or open a tag
       from a plain string, and refuses script-ish URL schemes. */
    function cleanString(v) {
        var t = String(v).replace(/[<>"'`]/g, '');
        if (/^\s*(javascript|vbscript|data:text\/html)/i.test(t)) return '';
        return t;
    }
    /* Recursively cleans a parsed settings value.  Strings that are themselves
       JSON containers (collection settings) are parsed, cleaned and re-encoded. */
    function cleanValue(v, depth) {
        depth = depth || 0;
        if (depth > 8) return null;
        if (typeof v === 'string') {
            var t = v.trim();
            if (t.charAt(0) === '[' || t.charAt(0) === '{') {
                try { return JSON.stringify(cleanValue(JSON.parse(t), depth + 1)); }
                catch (e) { /* not JSON: fall through */ }
            }
            return cleanString(v);
        }
        if (Array.isArray(v)) return v.map(function (x) { return cleanValue(x, depth + 1); });
        if (v && typeof v === 'object') {
            var o = {};
            Object.keys(v).forEach(function (k) {
                if (k === '__proto__' || k === 'constructor' || k === 'prototype') return;
                o[cleanString(k)] = cleanValue(v[k], depth + 1);
            });
            return o;
        }
        return v;
    }
    /* Allowlist HTML sanitiser for plugin-supplied text (device values). */
    var ALLOWED = { SPAN: 1, BR: 1, B: 1, STRONG: 1, I: 1, EM: 1, U: 1, SMALL: 1, DIV: 1, P: 1, SUB: 1, SUP: 1 };
    function sanitizeHtml(html) {
        var doc = new DOMParser().parseFromString('<body>' + html, 'text/html');
        (function walk(node) {
            Array.prototype.slice.call(node.childNodes).forEach(function (ch) {
                if (ch.nodeType === 3) return;
                if (ch.nodeType !== 1 || !ALLOWED[ch.tagName]) { node.removeChild(ch); return; }
                Array.prototype.slice.call(ch.attributes).forEach(function (a) {
                    var n = a.name.toLowerCase();
                    if (n === 'class' || n === 'title') return;
                    if (n === 'style' && !/url\s*\(|expression|@import|javascript:/i.test(a.value)) return;
                    ch.removeAttribute(a.name);
                });
                walk(ch);
            });
        }(doc.body));
        return doc.body.innerHTML;
    }
    window.ngEsc = esc;
    window.ngSafeColor = safeColor;
    window.ngSafeClass = safeClass;

    /* True once Domoticz has answered the permissions request with a real
       user (my_config.userrights >= 0; -1 is a visitor who is not signed
       in, and my_config does not exist before the answer) and the route is
       not the login or wizard view.  Gates UI that must not show on the
       login screen (status bar, tour, connection toast). */
    window.ngIsAppSession = function () {
        var c = window.my_config;
        if (!(c && typeof c.userrights !== 'undefined' && +c.userrights >= 0)) return false;
        /* first path segment of the hash route (#/Login, #/Wizard/...) */
        var seg = String((window.location && window.location.hash) || '').toLowerCase()
            .replace(/^#!?\/?/, '').split(/[\/?#]/)[0];
        return seg !== 'login' && seg !== 'wizard';
    };
    window.ngCleanValue = cleanValue;
    window.ngSanitizeHtml = sanitizeHtml;
}());

/* -- Highcharts palette (callable on mode change) ------------------ */
(function() {
    'use strict';
    var ACE_THEME_KEY = 'dz-ace-theme';
    var DEFAULT_ACE_THEME = 'string:ace/theme/tomorrow_night';
    var aceListenerAttached = false;

    // Apply the saved (or default) Ace editor theme on the events page.
    // Respects any theme the user has explicitly chosen via the dropdown.
    function setAceTheme() {
        // Only run on the events page (URL contains /events or #/events)
        if (!/\bevents\b/i.test(window.location.href)) return;
        var applyTheme = localStorage.getItem(ACE_THEME_KEY) || DEFAULT_ACE_THEME;
        // Wait for Angular to render the select
        var trySet = function() {
            var sel = document.querySelector('select[ng-model="$ctrl.aceSettings.theme"]');
            if (sel) {
                if (sel.value !== applyTheme) {
                    sel.value = applyTheme;
                    sel.dispatchEvent(new Event('change', { bubbles: true }));
                }
                // Save future user-initiated changes so they persist across navigation
                if (!aceListenerAttached) {
                    aceListenerAttached = true;
                    sel.addEventListener('change', function() {
                        localStorage.setItem(ACE_THEME_KEY, this.value);
                    });
                }
            } else {
                setTimeout(trySet, 200);
            }
        };
        trySet();
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', setAceTheme);
    } else {
        setAceTheme();
    }
    // Also hook into Angular route changes (SPA navigation)
    window.addEventListener('hashchange', function() {
        aceListenerAttached = false; /* select is re-rendered on route change */
        setAceTheme();
    });
})();

function applyHighchartsTheme(isDark) {
    if (typeof Highcharts === 'undefined') return;
    var c = isDark ? {
        text:     '#e2e4ed',
        textSoft: '#b0b3c6',
        textMuted:'#7c7f93',
        surface:  '#23252f',
        surface2: '#2a2b35',
        surface3: '#33354a',
        border:   '#2e3040',
        borderB:  '#3a3b47',
        accent:   '#4e9af1',
        accentRgb:'78, 154, 241',
        tooltip:  'rgba(35, 37, 47, 0.95)',
        series:   ['#4e9af1','#4caf7d','#f0a832','#e05555','#c8a0ff','#ff7043','#29b6f6','#66bb6a','#ab47bc','#78909c']
    } : {
        text:     '#1a1c24',
        textSoft: '#4a4d5e',
        textMuted:'#6b6e7f',
        surface:  '#ffffff',
        surface2: '#f5f6fa',
        surface3: '#e8eaed',
        border:   '#d0d3dc',
        borderB:  '#c4c7d0',
        accent:   '#1d6bc8',
        accentRgb:'29, 107, 200',
        tooltip:  'rgba(255, 255, 255, 0.97)',
        series:   ['#1d6bc8','#2e8c58','#c07818','#d63b3b','#9c5fe0','#e05535','#0288d1','#4caf50','#8e24aa','#546e7a']
    };
    var opts = {
        colors: c.series,
        chart: {
            backgroundColor: 'transparent',
            plotBackgroundColor: 'transparent',
            plotBorderColor: c.border,
            style: {
                fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
                color: c.text
            }
        },
        title:    { floating: true, margin: 0, style: { color: c.text } },
        subtitle: { floating: true, margin: 0, style: { color: c.textMuted } },
        xAxis: {
            gridLineColor: c.border,
            lineColor: c.borderB,
            tickColor: c.borderB,
            labels: { style: { color: c.textMuted } },
            title:  { style: { color: c.textSoft } }
        },
        yAxis: {
            gridLineColor: c.border,
            lineColor: c.borderB,
            tickColor: c.borderB,
            labels: { style: { color: c.textMuted } },
            title:  { style: { color: c.textSoft } }
        },
        legend: {
            backgroundColor: 'transparent',
            itemStyle:       { color: c.textSoft },
            itemHoverStyle:  { color: c.text },
            itemHiddenStyle: { color: c.borderB }
        },
        tooltip: {
            backgroundColor: c.tooltip,
            borderColor: c.borderB,
            style: { color: c.text }
        },
        plotOptions: {
            series: {
                dataLabels: {
                    color: c.text,
                    style: { textOutline: '2px ' + c.surface }
                },
                marker: { lineColor: c.surface }
            },
            pie: { dataLabels: { color: c.textSoft } }
        },
        drilldown: {
            activeAxisLabelStyle: { color: c.accent },
            activeDataLabelStyle: { color: c.accent }
        },
        credits: { style: { color: c.borderB } },
        navigation: {
            buttonOptions: {
                symbolStroke: c.textSoft,
                theme: {
                    fill: c.surface2,
                    stroke: c.borderB,
                    states: {
                        hover:  { fill: c.surface3, stroke: c.accent },
                        select: { fill: c.surface3, stroke: c.accent }
                    }
                }
            },
            menuStyle: {
                background: c.surface,
                border: '1px solid ' + c.border,
                padding: '4px 0'
            },
            menuItemStyle:      { color: c.textSoft },
            menuItemHoverStyle: { background: 'rgba(' + c.accentRgb + ', 0.12)', color: c.text }
        }
    };

    /* Defaults for charts created from now on. */
    Highcharts.setOptions(opts);

    /* setOptions only affects future charts — any chart already rendered
       keeps its baked-in colors (most visibly the tooltip) until the page is
       refreshed. Push the new palette onto every live chart so an automatic
       or manual theme switch recolors them immediately. Axis options must be
       applied per-axis because chart.update() with a single xAxis/yAxis
       object only touches the first axis of that type. */
    var charts = Highcharts.charts || [];
    for (var i = 0; i < charts.length; i++) {
        var chart = charts[i];
        if (!chart || !chart.options || typeof chart.update !== 'function') continue;
        try {
            chart.update({
                colors: opts.colors,
                chart: { plotBorderColor: opts.chart.plotBorderColor, style: opts.chart.style },
                legend: opts.legend,
                tooltip: opts.tooltip,
                plotOptions: opts.plotOptions,
                credits: opts.credits,
                navigation: opts.navigation
            }, false);
            var ax;
            for (ax = 0; chart.xAxis && ax < chart.xAxis.length; ax++) {
                chart.xAxis[ax].update(opts.xAxis, false);
            }
            for (ax = 0; chart.yAxis && ax < chart.yAxis.length; ax++) {
                chart.yAxis[ax].update(opts.yAxis, false);
            }
            chart.redraw(false);
        } catch (e) { /* leave a chart that refuses to update as-is */ }
    }
}

/* Move Highcharts chart titles outside the SVG into a sibling HTML element */
(function () {
    'use strict';
    function setupExternalChartTitles() {
        if (typeof Highcharts === 'undefined') return;
        Highcharts.addEvent(Highcharts.Chart, 'render', function () {
            var chart      = this;
            var titleText  = chart.options && chart.options.title && chart.options.title.text;
            var subtitle   = chart.options && chart.options.subtitle && chart.options.subtitle.text;
            /* chart.container = .highcharts-container; its parent = .chartcontainer */
            var chartWrap  = chart.container && chart.container.parentNode;
            if (!chartWrap) return;
            /* Find existing title element as the immediate previous sibling —
               avoids stale ID lookups when Highcharts recreates the chart
               (new chart.index) on dashboard refresh, which previously caused
               a fresh element to be inserted each cycle, stacking up titles. */
            var prev = chartWrap.previousElementSibling;
            var extEl = (prev && prev.classList.contains('ng-chart-ext-title')) ? prev : null;
            var combinedText = [titleText, subtitle].filter(Boolean).join(' — ');
            if (combinedText) {
                if (!extEl) {
                    extEl = document.createElement('div');
                    extEl.className = 'ng-chart-ext-title';
                    chartWrap.parentNode.insertBefore(extEl, chartWrap);
                }
                extEl.textContent = combinedText;
                extEl.style.display = '';
            } else if (extEl) {
                extEl.style.display = 'none';
            }
        });
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', setupExternalChartTitles);
    } else {
        setupExternalChartTitles();
    }
}());

/* Highcharts theme is applied after DOM ready (body may be null in <head>) */
function _applyHCThemeOnReady() {
    applyHighchartsTheme(!document.body.classList.contains('dz-light'));
}
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', _applyHCThemeOnReady);
} else {
    _applyHCThemeOnReady();
}


/* -- Replace navbar logo with theme icon --------------------------- */

(function () {
    'use strict';
    function replaceLogo() {
        var img = document.querySelector('.brand > img');
        if (img && img.src.indexOf('ic_launcher') === -1) {
            img.src = 'styles/default/images/ic_launcher.png';
        }
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', replaceLogo);
    } else {
        replaceLogo();
    }
})();


/* -- Dark / Light mode toggle -------------------------------------- */

(function () {
    'use strict';

    var STORAGE_KEY = 'dz-theme-style';
    var LIGHT_CLASS = 'dz-light';
    var _mql = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;

    function systemPrefersLight() {
        return _mql ? _mql.matches : false;
    }

    function resolveTheme(stored) {
        if (stored === 'auto') return systemPrefersLight() ? 'light' : 'dark';
        return stored || 'dark';
    }

    /* Apply saved preference as early as possible — but body may be null if
       the script runs in <head>, so guard with a readyState check. */
    function applyStoredTheme() {
        var stored = localStorage.getItem(STORAGE_KEY) || 'dark';
        var effective = resolveTheme(stored);
        if (effective === 'light') {
            document.body.classList.add(LIGHT_CLASS);
        } else {
            document.body.classList.remove(LIGHT_CLASS);
        }
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', applyStoredTheme);
    } else {
        applyStoredTheme();
    }

    function updateBtn(stored) {
        var a = document.getElementById('dz-theme-style-btn');
        if (!a) return;
        var icon = a.querySelector('i');
        var isLight = (stored === 'light') || (stored === 'auto' && systemPrefersLight());
        if (isLight) {
            if (icon) icon.className = 'fa-solid fa-moon';
            a.title = 'Switch to dark mode';
            a.setAttribute('aria-pressed', 'true');
            a.setAttribute('aria-label', 'Switch to dark mode');
        } else {
            if (icon) icon.className = 'fa-solid fa-sun';
            a.title = 'Switch to light mode';
            a.setAttribute('aria-pressed', 'false');
            a.setAttribute('aria-label', 'Switch to light mode');
        }
    }

    function applyEffective(stored) {
        var effective = resolveTheme(stored);
        if (effective === 'light') {
            document.body.classList.add(LIGHT_CLASS);
        } else {
            document.body.classList.remove(LIGHT_CLASS);
        }
        applyHighchartsTheme(effective !== 'light');
    }

    function toggle() {
        var stored = localStorage.getItem(STORAGE_KEY) || 'dark';
        // Simple two-state toggle: dark ↔ light
        // Auto mode is only set via the settings panel
        var next = (stored === 'light') ? 'dark' : 'light';
        localStorage.setItem(STORAGE_KEY, next);
        applyEffective(next);
        updateBtn(next);
    }

    /* Listen for OS theme changes when in auto mode */
    if (_mql && _mql.addEventListener) {
        _mql.addEventListener('change', function () {
            var stored = localStorage.getItem(STORAGE_KEY) || 'dark';
            if (stored === 'auto') {
                applyEffective('auto');
            }
        });
    }

    function injectToggle() {
        if (document.getElementById('dz-theme-style-nav')) return;
        var inner = document.querySelector('.navbar-inner');
        if (!inner) return;

        var stored = localStorage.getItem(STORAGE_KEY) || 'dark';
        var a = document.createElement('a');
        a.id = 'dz-theme-style-btn';
        a.href = '#';
        a.addEventListener('click', function (e) { e.preventDefault(); });
        a.setAttribute('role', 'button');
        var icon = document.createElement('i');
        a.appendChild(icon);
        a.addEventListener('click', toggle);

        var li = document.createElement('li');
        li.id = 'dz-theme-style-toggle';
        li.appendChild(a);

        var nav = document.createElement('ul');
        nav.id = 'dz-theme-style-nav';
        nav.appendChild(li);
        /* Append to navbar-inner directly; positioned absolutely via CSS
           so it doesn't affect the container's float layout at all. */
        inner.appendChild(nav);
        /* updateBtn must run after the element is in the DOM,
           because it uses getElementById to find the button. */
        updateBtn(stored);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', injectToggle);
    } else {
        injectToggle();
    }
})();


/* ── Shared debug logger ─────────────────────────────────────────
   All Nightglass modules call window.ngLog(prefix, ...args).
   Output is silenced unless the "Debug Logging" toggle is on in
   Settings → Developer.  The check is lazy so the logger works
   even before search.js has finished loading.
─────────────────────────────────────────────────────────────────── */
window.ngLog = function (prefix) {
    if (!(window.dzNightglassSettings &&
          window.dzNightglassSettings.get('debugLogs'))) return;
    var args = Array.prototype.slice.call(arguments, 1);
    args.unshift(prefix);
    console.log.apply(console, args);
};


/* ── Shared "wait for AngularJS" helper ──────────────────────────
   window.ngWhenAngular(cb, opts) calls cb($rootScope) as soon as the
   Angular injector is reachable (Angular bootstraps after the theme
   scripts run).  Retries with a growing delay, up to opts.maxTries
   (default 60 with the delay capped at 4 s: about 3.4 minutes in total,
   enough for a slow Raspberry Pi that bootstraps Angular late), then logs once
   and gives up instead of polling forever on a page with no Angular.
   cb runs inside try/catch: a throwing hook is logged, never retried
   (retrying would register its $on listeners twice).
   opts: { maxTries, delay (first wait, ms), maxDelay, name (for the log),
           immediate (true: first attempt now rather than after delay) }.
   Returns nothing; there is nothing to cancel.                      */
window.ngWhenAngular = function (cb, opts) {
    opts = opts || {};
    var maxTries = opts.maxTries || 60;
    var delay    = opts.delay    || 300;
    var maxDelay = opts.maxDelay || 4000;
    var name     = opts.name || 'ngWhenAngular';
    var tries    = 0;
    function rootScope() {
        try {
            if (!window.angular) return null;
            var el = window.angular.element(document.querySelector('[ng-app]') || document.body);
            var inj = el && el.injector && el.injector();
            return inj ? inj.get('$rootScope') : null;
        } catch (e) { return null; }
    }
    function attempt() {
        var rs = rootScope();
        if (rs) {
            try { cb(rs); }
            catch (e) { try { console.error('[Nightglass] ' + name + ' hook failed:', e); } catch (_) {} }
            return;
        }
        tries++;
        if (tries >= maxTries) {
            try { console.warn('[Nightglass] ' + name + ': AngularJS not available after ' + tries + ' tries, giving up'); } catch (_) {}
            return;
        }
        setTimeout(attempt, Math.min(maxDelay, Math.round(delay * Math.pow(1.25, tries - 1))));
    }
    if (opts.immediate) attempt(); else setTimeout(attempt, delay);
};


/* ── Shared jQuery UI dialog focus relaxation ────────────────────
   Domoticz opens its device dialogs (Utility "edit device", timers,
   the bar-range editor's host form, …) as jQuery UI dialogs with
   modal: true, which install a document-wide focusin trap.  jQuery UI
   1.12's _allowInteraction() only accepts focus inside .ui-dialog /
   .ui-datepicker and drags it back out otherwise, so a Nightglass
   overlay parked on <body> — the Icon Studio (#230), the range colour
   picker (#253) — cannot focus its own text fields.  Pressing Escape
   appeared to "unlock" them only because it closed the dialog and took
   the trap with it.

   ngRelaxDialogFocus(selector) teaches every currently open dialog to
   treat matching elements as legitimate and returns an undo function.
   Live instances are patched rather than the widget prototype, so
   nothing global is monkey-patched and dialogs created before this
   script ran are covered too.  The wrapper reads a live selector list,
   so overlapping overlays may register and unregister in any order.
─────────────────────────────────────────────────────────────────── */
/* ── Range slider fill ───────────────────────────────────────────
   The device dim sliders are jQuery UI widgets, so the filled part of
   the track is a real element (.ui-slider-range) and styling it is
   free. A native <input type="range"> has no such thing and no
   cross-browser pseudo-element either — Firefox has
   ::-moz-range-progress, WebKit has nothing. The portable way is a
   gradient on the track with its colour stop parked at the current
   value, which is what this keeps up to date.

   The listener is delegated and in the capture phase, so every themed
   slider gets it without each one wiring itself up. Values set from
   code do not raise an input event, so those callers prime it by
   calling ngFillRange directly.
─────────────────────────────────────────────────────────────────── */
window.ngFillRange = function (el) {
    if (!el || el.type !== 'range') return;
    var min = parseFloat(el.min); if (isNaN(min)) min = 0;
    var max = parseFloat(el.max); if (isNaN(max)) max = 100;
    var val = parseFloat(el.value); if (isNaN(val)) val = min;
    var pct = (max > min) ? ((val - min) / (max - min)) * 100 : 0;
    el.style.setProperty('--ng-range-fill',
        Math.max(0, Math.min(100, pct)).toFixed(2) + '%');
};

document.addEventListener('input', function (e) {
    var t = e.target;
    if (!t || t.type !== 'range') return;
    /* The colour dialogs' sliders, and the settings panel's — the two
       families of themed range input. Domoticz's own sliders are jQuery UI
       and paint themselves. */
    if ((t.classList && t.classList.contains('ng-rgbw-slider')) ||
        (t.closest && t.closest('.ng-slider-wrap'))) {
        window.ngFillRange(t);
    }
}, true);


/* ── Is a dialog covering the page? ──────────────────────────────
   Device updates keep arriving while a dialog is open, and the cards
   behind it keep animating — a state-change flash, an Icon Studio spin.
   Under a blurred backdrop that is not merely invisible: backdrop-filter
   re-samples what it covers every frame, so animation behind the blur
   makes the blur itself shimmer.

   Our own dialogs report in through ngSetDialogOpen so this stays a
   lookup rather than a DOM scan on a hot path. Domoticz's own modals do
   not know about us, so those are sniffed directly: Bootstrap puts
   modal-open on <body>, jQuery UI lays down a .ui-widget-overlay.
─────────────────────────────────────────────────────────────────── */
(function () {
    'use strict';

    var _open = {};

    function anyOwn() {
        for (var k in _open) { if (_open[k]) return true; }
        return false;
    }

    window.ngSetDialogOpen = function (id, isOpen) {
        if (isOpen) _open[id] = true; else delete _open[id];
        if (document.body) {
            document.body.classList.toggle('ng-dialog-open', anyOwn());
        }
    };

    window.ngDialogOpen = function () {
        if (anyOwn()) return true;
        var body = document.body;
        if (body && body.classList.contains('modal-open')) return true;
        return !!(document.querySelector('.ui-widget-overlay'));
    };
}());


window.ngRelaxDialogFocus = function (selector) {
    var noop = function () {};
    var $ = window.jQuery;
    if (!$ || !$.fn || !$.fn.jquery || !selector) return noop;

    var patched = [];
    try {
        $('.ui-dialog-content').each(function () {
            var inst = $(this).data('uiDialog') || $(this).data('dialog');
            if (!inst || typeof inst._allowInteraction !== 'function') return;
            if (!inst._ngRelaxSelectors) {
                inst._ngRelaxSelectors = [];
                var orig = inst._allowInteraction;
                inst._allowInteraction = function (event) {
                    var sels = inst._ngRelaxSelectors;
                    for (var i = 0; i < sels.length; i++) {
                        if ($(event.target).closest(sels[i]).length) return true;
                    }
                    return orig.call(this, event);
                };
            }
            inst._ngRelaxSelectors.push(selector);
            patched.push(inst);
        });
    } catch (e) { /* no jQuery UI, or a dialog mid-teardown */ }

    return function restore() {
        patched.forEach(function (inst) {
            var i = inst._ngRelaxSelectors ? inst._ngRelaxSelectors.indexOf(selector) : -1;
            if (i !== -1) inst._ngRelaxSelectors.splice(i, 1);
        });
        patched = [];
    };
};
