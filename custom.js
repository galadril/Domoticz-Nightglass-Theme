/*
 *  Nightglass - custom.js
 *  A dark/light dashboard theme for Domoticz
 *
 *  Entry point — loads modules from src/js/ in dependency order.
 *  Each module is a self-contained IIFE; load order is preserved via
 *  async=false so later modules can rely on globals from earlier ones
 *  (e.g. window._dzScheduleBurst set by icons.js).
 */

(function () {
    'use strict';

    /* Cache-buster for the modules below. Browsers that already have
       Domoticz open keep the old src/js/*.js in cache indefinitely —
       there is no server-side versioning on these static files — so a
       browser that loaded the theme before a fix shipped can silently
       keep running the stale code (e.g. an old settings/tour bug) until
       a hard refresh. Bump this on every release so returning browsers
       fetch fresh copies automatically instead of needing a hard reload.
       Keep in sync with the version noted in README.md. */
    var THEME_VERSION = '0.22.0';

    /* Resolve base URL from the executing script tag so module paths
       work whether served by Domoticz (styles/default/), the demo, or
       any other static server.                                        */
    var base = (function () {
        var cs = document.currentScript;
        if (cs && cs.src) return cs.src.replace(/custom\.js(\?.*)?$/, '');
        /* Fallback: search for the script tag (IE / edge cases) */
        var tags = document.querySelectorAll('script[src]');
        for (var i = tags.length - 1; i >= 0; i--) {
            if (/custom\.js(\?|$)/.test(tags[i].src)) {
                return tags[i].src.replace(/custom\.js(\?.*)?$/, '');
            }
        }
        return '';
    }());

    /* First paint, light mode: apply body.dz-light from the stored choice as
       soon as <body> exists, instead of waiting for core.js (the last thing
       to load) to run the toggle.  'auto' follows the OS.  Best effort:
       core.js and the settings module re-apply the authoritative state. */
    (function earlyLightMode() {
        try {
            var pref = localStorage.getItem('dz-theme-style');
            var light = pref === 'light' ||
                (pref === 'auto' && window.matchMedia &&
                 window.matchMedia('(prefers-color-scheme: light)').matches);
            if (!light) return;
            var apply = function () {
                if (!document.body) return false;
                document.body.classList.add('dz-light');
                return true;
            };
            if (apply()) return;
            var mo = new MutationObserver(function () { if (apply()) mo.disconnect(); });
            mo.observe(document.documentElement, { childList: true });
        } catch (e) { /* storage blocked or no MutationObserver: core.js sorts it out */ }
    }());

    /* First paint, compact touch size: set html.ng-touch-compact from the
       cached settings so a compact layout does not flash comfortable sizes
       until the settings module (7th) runs. Only the exact value 'compact'
       counts; applySettings() in search.js stays authoritative. */
    (function earlyTouchSize() {
        try {
            var raw = localStorage.getItem('ngThemeSettings');
            var cached = raw ? JSON.parse(raw) : null;
            if (cached && cached.touchSize === 'compact') {
                document.documentElement.classList.add('ng-touch-compact');
            }
        } catch (e) { /* storage blocked or bad JSON: the settings module sorts it out */ }
    }());

    var modules = [
        'src/js/core.js',           /* Ace editor, Highcharts theme, logo, dark/light toggle */
        'src/js/connection-banner.js',/* Connection-lost banner: must wrap WebSocket before Domoticz opens it */
        'src/js/colors.js',         /* Shared colour kit: recently-used colour list */
        'src/js/icons.js',          /* Font Awesome PNG → icon replacement system */
        'src/js/card-features.js',  /* bigtext, timestamps, moon phase, tilt/temp/glow/flash */
        'src/js/sparklines.js',     /* Feature 7: sparkline micro-charts */
        'src/js/search.js',         /* Feature 8: slash-to-search + keyboard shortcuts + icon override dialog */
        'src/js/icon-studio.js',    /* Icon Studio: full icon picker overlay + custom icon libraries */
        'src/js/device-detail.js',  /* Device detail page: Nightglass icon source + override entry point */
        'src/js/popups.js',         /* Feature 9: popup/modal redesigns */
        'src/js/inline-picker.js',  /* Nightglass colour control for device/scene/group/timer pages */
        'src/js/toasts.js',         /* Feature 10: live toasts */
        'src/js/icon-migrate.js',   /* One-shot: per-device icon shapes → Domoticz's Icon column */
        'src/js/realtime.js',       /* Feature 11: WebSocket live card updates */
        'src/js/command-palette.js',/* Feature 12: Ctrl+K command palette */
        'src/js/notifications.js',  /* Feature 13: notification history panel (N key) */
        'src/js/attention-center.js',/* Feature 15: Attention Center (A key) */
        'src/js/doctor.js',         /* Doctor: read-only setup health check (on demand) */
        'src/js/room-filter.js',    /* Feature 14: room filter pill-bar */
        'src/js/statusbar.js',      /* At-a-Glance status bar (also hosts the Attention Center chip) */
        'src/js/events-editor.js',  /* Events editor: language classes + glyphicon swap */
        'src/js/dd-enhance.js',     /* Dynamic Dashboard: glass cards, animations, context menu, fullscreen */
        'src/js/dashboard-wizard.js',/* Dashboard wizard: wand button on the Dynamic Dashboard toolbar */
        'src/js/tour.js',           /* First-run feature tour — last, so every global it points at exists */
    ];

    modules.forEach(function (m) {
        var s = document.createElement('script');
        s.src = base + m + '?v=' + THEME_VERSION;
        s.async = false; /* preserve execution order */
        document.head.appendChild(s);
    });
}());
