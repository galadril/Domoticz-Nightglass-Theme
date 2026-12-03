/* ── Connection-lost banner ──────────────────────────────────────────
   Domoticz pushes live updates over its own WebSocket.  When that
   connection drops, cards silently stop updating; this shows a slim
   banner so the user knows the data on screen may be stale.

   The socket belongs to Domoticz, not to the theme, so the module
   wraps window.WebSocket (it must load early: right after core.js) and
   only LISTENS to sockets whose URL ends in /json; it never changes
   their behaviour.  Browser offline/online events count as well.

   The decision logic (createMonitor) is pure and exposed as
   window._ngConnPure for tests/connection.test.js.
──────────────────────────────────────────────────────────────────── */
(function () {
    'use strict';

    var SHOW_DELAY_MS = 3000;   /* brief reconnects never flash the banner */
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

    /* ── Banner DOM ────────────────────────────────────────────── */
    var _el = null, _msg = null, _btn = null;

    function settingOn() {
        var st = window.dzNightglassSettings;
        return !st || st.get('connectionBanner') !== false;
    }

    function navEl() {
        return document.querySelector('.navbar-fixed-top, #appnavbar, .navbar');
    }

    /* The banner sits in the page flow right after the navbar (so it pushes
       the content down instead of covering it) and sticks below a fixed
       navbar while scrolling. */
    function placeBanner() {
        if (!_el) return;
        var nav = navEl();
        var top = 0;
        if (nav) {
            try {
                if (window.getComputedStyle(nav).position === 'fixed') top = Math.round(nav.getBoundingClientRect().height);
            } catch (e) { /* keep 0 */ }
            if (_el.previousElementSibling !== nav && nav.parentNode) nav.parentNode.insertBefore(_el, nav.nextSibling);
        } else if (_el.parentNode !== document.body && document.body) {
            document.body.insertBefore(_el, document.body.firstChild);
        }
        _el.style.setProperty('--ng-cb-top', top + 'px');
    }

    /* While the banner is visible, keep --ng-cb-top in step with the fixed
       navbar (it can wrap or change height without a window resize). */
    var _ro = null, _roNav = null, _poll = 0;
    function watchNav(on) {
        try {
            if (_ro) { _ro.disconnect(); _ro = null; _roNav = null; }
            if (_poll) { clearInterval(_poll); _poll = 0; }
            if (!on) return;
            var nav = navEl();
            if (nav && typeof ResizeObserver === 'function') {
                _ro = new ResizeObserver(function () { placeBanner(); });
                _ro.observe(nav);
                _roNav = nav;
            } else {
                _poll = setInterval(placeBanner, 500);
            }
        } catch (e) { /* the banner just keeps its last position */ }
    }

    function build() {
        if (_el || !document.body) return;
        _el = document.createElement('div');
        _el.id = 'ng-conn-banner';
        _el.setAttribute('role', 'status');
        _el.setAttribute('aria-live', 'polite');
        _el.hidden = true;
        _el.innerHTML =
            '<i class="fa-solid fa-triangle-exclamation ng-cb-icon" aria-hidden="true"></i>' +
            '<span class="ng-cb-msg"></span>' +
            '<button type="button" class="ng-cb-btn">Retry now</button>';
        _msg = _el.querySelector('.ng-cb-msg');
        _btn = _el.querySelector('.ng-cb-btn');
        _btn.addEventListener('click', retryNow);
        document.body.appendChild(_el);
        placeBanner();
    }

    function render(view) {
        if (!view.visible) {
            if (_el) _el.hidden = true;
            watchNav(false);
            return;
        }
        build();
        if (!_el) return;
        placeBanner();
        var lostKind = view.kind === 'lost';
        _el.classList.toggle('ng-cb--ok', !lostKind);
        _el.querySelector('.ng-cb-icon').className =
            'fa-solid ' + (lostKind ? 'fa-triangle-exclamation' : 'fa-circle-check') + ' ng-cb-icon';
        _msg.textContent = lostKind
            ? 'Connection to Domoticz lost. Live updates paused, reconnecting…'
            : 'Reconnected. Live updates resumed.';
        _btn.hidden = !lostKind;
        _el.hidden = false;
        if (!_ro && !_poll) watchNav(true);
        else if (_ro && _roNav !== navEl()) watchNav(true);
    }

    var monitor = createMonitor({
        setTimer: function (fn, ms) { return setTimeout(fn, ms); },
        clearTimer: function (id) { clearTimeout(id); },
        onChange: render
    });

    /* Retry now: Domoticz owns the socket and reconnects it on its own, so
       the only safe "reconnect" is a fresh page load.  Probe the API first
       so a dead server does not turn into a browser error page. */
    function retryNow() {
        if (!_btn || _btn.disabled) return;
        _btn.disabled = true;
        var q = 'type=command&param=getversion';
        var url = window.ngApiUrl ? window.ngApiUrl(q) : 'json.htm?' + q;
        var done = function (ok) {
            if (ok) { window.location.reload(); return; }
            _btn.disabled = false;
        };
        try {
            fetch(url, { cache: 'no-store', credentials: 'same-origin' })
                .then(function (r) { done(!!(r && r.ok)); }, function () { done(false); });
        } catch (e) { done(false); }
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
           not ours, so just let the banner offer "Retry now". */
    });
    document.addEventListener('visibilitychange', function () { monitor.setHidden(document.hidden); });
    window.addEventListener('pagehide', function () { monitor.unload(); });
    /* back/forward cache restore: the page is live again */
    window.addEventListener('pageshow', function (e) { if (e && e.persisted) monitor.unload(false); });
    window.addEventListener('resize', placeBanner);

    if (navigator.onLine === false) monitor.setOffline(true);
    monitor.setHidden(!!document.hidden);

    /* Setting gate: search.js (loaded later) calls this from applySettings,
       first with the cached settings at first paint.  Plus liveness evidence. */
    function applySetting(on) { monitor.setEnabled(typeof on === 'boolean' ? on : settingOn()); }
    window._ngConnBannerApply = applySetting;
    if (window.ngWhenAngular) {
        window.ngWhenAngular(function ($rootScope) {
            $rootScope.$on('device_update', function () { monitor.alive(); });
            $rootScope.$on('scene_update', function () { monitor.alive(); });
        }, { name: 'connection-banner', delay: 500 });
    }
})();
