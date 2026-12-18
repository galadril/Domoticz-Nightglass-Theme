/* ── Connection-lost notification ────────────────────────────────────
   Domoticz pushes live updates over its own WebSocket.  When that
   connection drops, cards silently stop updating; this shows a theme
   toast (with a Retry action) so the user knows the data on screen may
   be stale.  Only while signed in, never on the login screen.

   The socket belongs to Domoticz, not to the theme, so the module
   wraps window.WebSocket (it must load early: right after core.js) and
   only LISTENS to sockets whose URL ends in /json; it never changes
   their behaviour.  Browser offline/online events count as well.

   The decision logic (createMonitor) is pure and exposed as
   window._ngConnPure for tests/connection.test.js.
──────────────────────────────────────────────────────────────────── */
(function () {
    'use strict';

    /* Bounded fetch (core.js ngFetch: aborts after ~15 s); plain fetch if core.js is absent. */
    function ngFetch(u, o) { return window.ngFetch ? window.ngFetch(u, o) : fetch(u, o); }

    var SHOW_DELAY_MS = 3000;   /* brief reconnects never flash the toast */
    var DONE_MS       = 2500;   /* how long "Reconnected" stays */

    /* ── Pure state machine ────────────────────────────────────────
       env: { setTimer(fn, ms) -> id, clearTimer(id), onChange(view) }
       view: { visible: bool, kind: 'lost' | 'restored' }              */
    function createMonitor(env) {
        var open = 0;             /* sockets currently open */
        var socketLost = false;   /* a tracked socket closed and none is open */
        var offline = false;
        var hidden = false;
        var unloading = false;
        var enabled = true;
        var showTimer = 0, doneTimer = 0;
        var shown = false, kind = 'lost';

        function lost() { return enabled && (offline || (socketLost && open === 0)); }
        function emit() { env.onChange({ visible: shown, kind: kind }); }
        function clearShow() { if (showTimer) { env.clearTimer(showTimer); showTimer = 0; } }
        function clearDone() { if (doneTimer) { env.clearTimer(doneTimer); doneTimer = 0; } }

        function evaluate() {
            if (unloading) { clearShow(); clearDone(); if (shown) { shown = false; emit(); } return; }
            if (lost()) {
                clearDone();
                if (shown) { if (kind !== 'lost') { kind = 'lost'; emit(); } return; }
                if (hidden || showTimer) return;
                showTimer = env.setTimer(function () {
                    showTimer = 0;
                    if (lost() && !hidden && !unloading) { shown = true; kind = 'lost'; emit(); }
                }, SHOW_DELAY_MS);
            } else {
                clearShow();
                if (shown && kind === 'lost') {
                    kind = 'restored'; emit();
                    clearDone();
                    doneTimer = env.setTimer(function () { doneTimer = 0; shown = false; kind = 'lost'; emit(); }, DONE_MS);
                } else if (shown && !doneTimer) {
                    shown = false; emit();
                }
            }
        }

        return {
            socketOpened: function () { open++; socketLost = false; evaluate(); },
            socketClosed: function (wasOpen) {
                if (wasOpen && open > 0) open--;
                if (open === 0) socketLost = true;
                evaluate();
            },
            /* a device/scene update arrived: the feed is alive, whatever we missed */
            alive: function () { if (socketLost && open === 0) { socketLost = false; evaluate(); } },
            setOffline: function (v) { offline = !!v; evaluate(); },
            setHidden: function (v) {
                hidden = !!v;
                if (hidden) clearShow();
                evaluate();
            },
            unload: function (v) { unloading = v !== false; evaluate(); },
            setEnabled: function (v) {
                enabled = !!v;
                if (!enabled) { clearShow(); clearDone(); if (shown) { shown = false; emit(); } }
                else evaluate();
            },
            view: function () { return { visible: shown, kind: kind }; }
        };
    }

    window._ngConnPure = { createMonitor: createMonitor, SHOW_DELAY_MS: SHOW_DELAY_MS, DONE_MS: DONE_MS };

    if (typeof document === 'undefined' || !document.documentElement || !window.addEventListener) return;

    /* ── Toast ─────────────────────────────────────────────────────
       The notice is one persistent theme toast (toasts.js, which loads
       after this module, so window.ngShowToast is resolved at render
       time and the last view is replayed once it exists).             */
    var _toast = null;         /* the one connection toast element */
    var _toastKind = '';
    var _dismissed = false;    /* user closed the lost toast: stay quiet until the next episode */
    var _last = { visible: false, kind: 'lost' };
    var _retryBtn = null, _retryTries = 0, _retryTimer = 0;
    var _settingOn = true;

    function settingOn() {
        var st = window.dzNightglassSettings;
        return !st || st.get('connectionBanner') !== false;
    }

    function inSession() {
        /* without core.js (unit tests) there is nothing to gate on */
        return typeof window.ngIsAppSession === 'function' ? !!window.ngIsAppSession() : true;
    }

    function dropToast() {
        var el = _toast;
        _toast = null; _toastKind = ''; _retryBtn = null;
        if (el && typeof window.ngRemoveToast === 'function') window.ngRemoveToast(el);
    }

    function render(view) {
        _last = view;
        if (view.visible) _retryTries = 0;
        if (!view.visible) { _dismissed = false; dropToast(); return; }
        if (typeof window.ngShowToast !== 'function') { retryRenderSoon(); return; }
        var lostKind = view.kind === 'lost';
        if (lostKind && _dismissed) return;
        if (_toast && _toast.parentNode && _toastKind === view.kind) return;   /* exactly one, no duplicates */
        dropToast();
        if (!lostKind) _dismissed = false;
        var opts = lostKind ? {
            type: 'system', icon: 'fa-triangle-exclamation', color: 'var(--dz-warning)',
            title: 'Connection to Domoticz lost',
            body: 'Live updates paused, reconnecting\u2026',
            duration: 0,
            actions: [{ label: 'Retry now', onClick: retryNow }],
            onClose: function () { _dismissed = true; _toast = null; _toastKind = ''; _retryBtn = null; },
            /* removed by something else (stack trim, page code): show it again */
            onRemoved: function (el) {
                if (el !== _toast) return;
                _toast = null; _toastKind = ''; _retryBtn = null;
                render(_last);
            }
        } : {
            type: 'success', icon: 'fa-circle-check', color: 'var(--dz-success)',
            title: 'Reconnected',
            body: 'Live updates resumed.',
            duration: DONE_MS
        };
        _toast = window.ngShowToast(opts) || null;
        _toastKind = _toast ? view.kind : '';
        _retryBtn = (_toast && lostKind && _toast.querySelector) ? _toast.querySelector('.ng-toast-action') : null;
    }

    /* ngShowToast not there yet: replay the latest view shortly (and on
       every later state change, which calls render again anyway). */
    function retryRenderSoon() {
        if (_retryTimer || _retryTries > 40) return;
        _retryTries++;
        _retryTimer = setTimeout(function () { _retryTimer = 0; render(_last); }, 500);
    }

    var monitor = createMonitor({
        setTimer: function (fn, ms) { return setTimeout(fn, ms); },
        clearTimer: function (id) { clearTimeout(id); },
        onChange: render
    });

    /* Retry now: Domoticz owns the socket and reconnects it on its own, so
       the only safe "reconnect" is a fresh page load.  Probe the API first
       so a dead server does not turn into a browser error page. */
    function retryNow(e, btn) {
        btn = btn || _retryBtn;
        if (!btn || btn.disabled) return;
        btn.disabled = true;
        var q = 'type=command&param=getversion';
        var url = window.ngApiUrl ? window.ngApiUrl(q) : 'json.htm?' + q;
        var done = function (ok) {
            if (ok) { window.location.reload(); return; }
            btn.disabled = false;
        };
        try {
            ngFetch(url, { cache: 'no-store', credentials: 'same-origin' })
                .then(function (r) { done(!!(r && r.ok)); }, function () { done(false); });
        } catch (err) { done(false); }
    }

    /* ── Socket tracking ───────────────────────────────────────── */
    var WS_PATH = /\/json\/?(\?.*)?$/;
    var NativeWS = window.WebSocket;
    if (typeof NativeWS === 'function' && !NativeWS._ngConnWrapped) {
        var Wrapped = function (url, protocols) {
            /* called without new: let the native constructor throw its TypeError */
            if (!(this instanceof Wrapped)) return NativeWS.apply(this, arguments);
            var ws = arguments.length > 1 ? new NativeWS(url, protocols) : new NativeWS(url);
            try {
                if (WS_PATH.test(String(url))) {
                    var wasOpen = false, ended = false;
                    ws.addEventListener('open', function () { wasOpen = true; monitor.socketOpened(); });
                    var gone = function () {
                        if (ended) return;
                        ended = true;
                        monitor.socketClosed(wasOpen);
                    };
                    ws.addEventListener('close', gone);
                    ws.addEventListener('error', function () { if (!wasOpen) gone(); });
                }
            } catch (e) { /* never break Domoticz's own socket */ }
            return ws;
        };
        Wrapped.prototype = NativeWS.prototype;
        ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED'].forEach(function (k) { Wrapped[k] = NativeWS[k]; });
        Wrapped._ngConnWrapped = true;
        try { window.WebSocket = Wrapped; } catch (e) { /* read-only: no banner from sockets */ }
    }

    /* ── Browser state ─────────────────────────────────────────── */
    window.addEventListener('offline', function () { monitor.setOffline(true); });
    window.addEventListener('online', function () {
        monitor.setOffline(false);
        /* Domoticz's own reconnect backoff may be long; the socket owner is
           not ours, so just let the toast offer "Retry now". */
    });
    document.addEventListener('visibilitychange', function () { monitor.setHidden(document.hidden); });
    window.addEventListener('pagehide', function () { monitor.unload(); });
    /* back/forward cache restore: the page is live again */
    window.addEventListener('pageshow', function (e) { if (e && e.persisted) monitor.unload(false); });

    if (navigator.onLine === false) monitor.setOffline(true);
    monitor.setHidden(!!document.hidden);

    /* Gate: the monitor only runs for the setting AND a signed-in app
       session (on the login page the socket fails or closes by design).
       Re-evaluated on route changes and until my_config appears. */
    function sync() { monitor.setEnabled(_settingOn && inSession()); }
    function applySetting(on) { _settingOn = typeof on === 'boolean' ? on : settingOn(); sync(); }
    window._ngConnBannerApply = applySetting;
    window.addEventListener('hashchange', sync);
    _settingOn = settingOn();
    sync();
    /* my_config arrives after a permissions request, which is no event we
       can hear: a short, capped poll covers it (hashchange and
       $routeChangeSuccess handle everything later).  Stops once the
       session exists, with or without core.js, or after 120 tries. */
    var _sessTries = 0;
    var _sessPoll = typeof setInterval === 'function' ? setInterval(function () {
        sync();
        if (inSession() || ++_sessTries >= 120) clearInterval(_sessPoll);
    }, 1000) : 0;
    window._ngConnBannerPollActive = function () { return _sessTries < 120 && !inSession(); };
    if (window.ngWhenAngular) {
        window.ngWhenAngular(function ($rootScope) {
            $rootScope.$on('device_update', function () { monitor.alive(); });
            $rootScope.$on('scene_update', function () { monitor.alive(); });
            $rootScope.$on('$routeChangeSuccess', function () { sync(); });
        }, { name: 'connection-banner', delay: 500 });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { render(_last); });
})();
