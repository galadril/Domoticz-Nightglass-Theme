/* ── Feature 13: Notification History Panel ─────────────────────────
   Bell icon in the navbar accumulates every device_update event into
   a persistent history panel.  Toasts are ephemeral — this panel is
   the record of what happened.

   Keyboard shortcut: N  (toggle open / close)
   Mobile:           slides up from bottom (full-width sheet)
   Desktop:          slides in from the right (340 px panel)
──────────────────────────────────────────────────────────────────── */
(function () {
    'use strict';

    /* Bounded fetch (core.js ngFetch: aborts after ~15 s); plain fetch if core.js is absent. */
    function ngFetch(u, o) { return window.ngFetch ? window.ngFetch(u, o) : fetch(u, o); }

    /* Domoticz root-aware API URL (core.js ngApiUrl); relative fallback if it is not loaded. */
    function apiUrl(q) { return window.ngApiUrl ? window.ngApiUrl(q) : 'json.htm?' + q; }

    var MAX_EVENTS    = 50;
    var _events       = [];   // circular buffer, oldest first
    var _unread       = 0;
    var _panel        = null;
    var _badge        = null;
    var _open         = false;
    var _allowedIdxs  = null; // null = not yet loaded; object = idx→true for allowed devices

    /* ── Icon / color helpers (same palette as toasts.js) ─────── */

    var ICON_MAP = [
        ['Light',      'fa-lightbulb'],
        ['Switch',     'fa-toggle-on'],
        ['Dimmer',     'fa-lightbulb'],
        ['Scene',      'fa-layer-group'],
        ['Group',      'fa-layer-group'],
        ['Thermostat', 'fa-thermometer-half'],
        ['Setpoint',   'fa-thermometer-half'],
        ['Temp',       'fa-temperature-half'],
        ['Humidity',   'fa-droplet'],
        ['Motion',     'fa-person-running'],
        ['Door',       'fa-door-open'],
        ['Contact',    'fa-door-open'],
        ['Window',     'fa-window-maximize'],
        ['Smoke',      'fa-triangle-exclamation'],
        ['Alarm',      'fa-bell'],
        ['Fan',        'fa-fan'],
        ['Blind',      'fa-table-columns'],
        ['Curtain',    'fa-table-columns'],
        ['Lock',       'fa-lock'],
        ['Energy',     'fa-bolt'],
        ['Power',      'fa-bolt'],
        ['P1',         'fa-bolt'],
        ['Meter',      'fa-gauge'],
        ['Wind',       'fa-wind'],
        ['Rain',       'fa-cloud-rain'],
        ['UV',         'fa-sun'],
        ['Air',        'fa-leaf'],
        ['Security',   'fa-shield-halved'],
    ];

    function iconFor(device) {
        var t = ((device.Type || '') + ' ' + (device.SubType || '')).toLowerCase();
        for (var i = 0; i < ICON_MAP.length; i++) {
            if (t.indexOf(ICON_MAP[i][0].toLowerCase()) !== -1) return ICON_MAP[i][1];
        }
        return 'fa-circle-dot';
    }

    function colorFor(status) {
        var s = (status || '').toLowerCase();
        if (/\bon\b|open|motion|active|alert|alarm|detected|locked/.test(s)) return 'var(--dz-accent)';
        if (/\boff\b|closed|no motion|normal|unlocked/.test(s))              return 'var(--dz-text-muted)';
        return 'var(--dz-text-soft)';
    }

    var MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

    function fmtTime(ts) {
        var d   = new Date(ts);
        var now = new Date();
        var h   = d.getHours();
        var m   = ('0' + d.getMinutes()).slice(-2);
        var ap  = h >= 12 ? 'pm' : 'am';
        var h12 = (h % 12) || 12;
        var t   = h12 + ':' + m + '\u202f' + ap;
        if (d.toDateString() === now.toDateString()) return t;
        return MON[d.getMonth()] + '\u202f' + d.getDate() + ', ' + t;
    }

    function escHtml(s) { return window.ngEsc(s); }

    /* ── Panel DOM ─────────────────────────────────────────────── */

    function buildPanel() {
        if (_panel) return _panel;
        _panel = document.createElement('div');
        _panel.id = 'ng-notif-panel';
        _panel.setAttribute('role', 'dialog');
        _panel.setAttribute('aria-modal', 'true');
        _panel.setAttribute('aria-label', 'Notification history');
        _panel.innerHTML =
            '<div class="ng-notif-hdr">' +
                '<span class="ng-notif-title">' +
                    '<i class="fa-solid fa-bell"></i> Recent Events' +
                '</span>' +
                '<button class="ng-notif-clr-btn" title="Clear all">' +
                    '<i class="fa-solid fa-trash-can"></i>' +
                '</button>' +
                '<button class="ng-notif-x-btn" aria-label="Close panel">' +
                    '<i class="fa-solid fa-xmark"></i>' +
                '</button>' +
            '</div>' +
            '<div class="ng-notif-list" id="ng-notif-list"></div>' +
            '<div class="ng-notif-empty" id="ng-notif-empty">' +
                '<i class="fa-regular fa-bell-slash"></i>' +
                '<span>No recent events</span>' +
            '</div>';

        _panel.querySelector('.ng-notif-x-btn').addEventListener('click', closePanel);
        _panel.querySelector('.ng-notif-clr-btn').addEventListener('click', clearAll);
        document.body.appendChild(_panel);
        return _panel;
    }

    function renderList() {
        var list  = document.getElementById('ng-notif-list');
        var empty = document.getElementById('ng-notif-empty');
        if (!list) return;
        if (!_events.length) {
            list.innerHTML = '';
            if (empty) empty.style.display = 'flex';
            return;
        }
        if (empty) empty.style.display = 'none';
        var html = '';
        for (var i = _events.length - 1; i >= 0; i--) {
            var ev = _events[i];
            var navigable = ev.device ? ' ng-notif-item--navigable' : '';
            html +=
                '<div class="ng-notif-item' + (ev.unread ? ' ng-notif-item--unread' : '') + navigable + '"' +
                    (ev.device ? ' data-ev-idx="' + (_events.length - 1 - i) + '"' : '') + '>' +
                    '<i class="fa-solid ' + window.ngSafeClass(ev.icon, 'fa-circle-info') + ' ng-notif-icon" style="color:' + window.ngEsc(ev.color) + '"></i>' +
                    '<div class="ng-notif-body">' +
                        '<div class="ng-notif-name">' + escHtml(ev.name) + '</div>' +
                        '<div class="ng-notif-status">' + escHtml(ev.status) + '</div>' +
                    '</div>' +
                    '<time class="ng-notif-time">' + escHtml(ev.time) + '</time>' +
                    (ev.device ? '<i class="fa-solid fa-arrow-right ng-notif-nav-arrow"></i>' : '') +
                '</div>';
        }
        list.innerHTML = html;

        list.onclick = function (e) {
            var item = e.target.closest('.ng-notif-item--navigable');
            if (!item) return;
            var evIdx = parseInt(item.getAttribute('data-ev-idx'), 10);
            /* data-ev-idx is stored as (length-1-i) i.e. reversed index; map back */
            var realIdx = (_events.length - 1) - evIdx;
            var ev = _events[realIdx];
            if (ev && ev.device) navigateToDevice(ev.device);
        };
    }

    function updateBadge() {
        if (!_badge) _badge = document.querySelector('#ng-notif-btn .ng-notif-badge');
        if (!_badge) return;
        if (_unread > 0) {
            _badge.textContent = _unread > 99 ? '99+' : String(_unread);
            _badge.style.display = '';
        } else {
            _badge.style.display = 'none';
        }
    }

    function openPanel() {
        window.ngLog('[Notif]', 'panel open — events:', _events.length, 'unread:', _unread);
        /* One drawer at a time: the Attention Center shares this screen edge */
        if (window.ngAttention && window.ngAttention.close) window.ngAttention.close();
        buildPanel();
        /* Mark all as read when opening */
        for (var i = 0; i < _events.length; i++) _events[i].unread = false;
        _unread = 0;
        updateBadge();
        renderList();
        _panel.classList.add('ng-notif-panel--open');
        _open = true;
        document.addEventListener('keydown', _escHandler);
    }

    function closePanel() {
        window.ngLog('[Notif]', 'panel closed');
        if (_panel) _panel.classList.remove('ng-notif-panel--open');
        _open = false;
        document.removeEventListener('keydown', _escHandler);
    }

    function _escHandler(e) { if (e.key === 'Escape') closePanel(); }

    function togglePanel() { _open ? closePanel() : openPanel(); }

    function clearAll() {
        _events = [];
        _unread = 0;
        updateBadge();
        renderList();
    }

    /* Close on outside click */
    document.addEventListener('click', function (e) {
        if (!_open) return;
        var btn = document.getElementById('ng-notif-btn');
        if (_panel && !_panel.contains(e.target) &&
            e.target !== btn && !(btn && btn.contains(e.target))) {
            closePanel();
        }
    }, true);

    /* ── Event recording ───────────────────────────────────────── */

    /* ── Navigation helpers (mirrors command-palette.js) ───────── */

    function deviceRoute(d) {
        var t  = (d.Type       || '').toLowerCase();
        var st = (d.SwitchType || '').toLowerCase();
        if (t === 'scene' || t === 'group')                        return '/Scenes';
        if (t.indexOf('temp') >= 0 || t.indexOf('humid') >= 0)    return '/Temperature';
        if (t.indexOf('wind') >= 0 || t.indexOf('rain') >= 0 ||
            t.indexOf('uv')   >= 0 || t.indexOf('baro') >= 0)     return '/Weather';
        if (t.indexOf('light')    >= 0 || t.indexOf('color')   >= 0 ||
            t.indexOf('lighting') >= 0 || t.indexOf('chime')   >= 0 ||
            st.indexOf('dimmer')  >= 0 || st.indexOf('blind')  >= 0 ||
            st.indexOf('door')    >= 0 || st.indexOf('motion') >= 0 ||
            st.indexOf('contact') >= 0 || st.indexOf('smoke')  >= 0)
                                                                   return '/LightSwitches';
        return '/Utility';
    }

    var _pendingHighlight = null;

    function scrollToCard(name) {
        var attempts = 0;
        var poll = setInterval(function () {
            var found = false;
            document.querySelectorAll('div.item.itemBlock, .itemBlock > div.item').forEach(function (card) {
                if (found) return;
                var nameEl = card.querySelector('td#name');
                if (nameEl && (nameEl.textContent || '').trim() === name) {
                    found = true;
                    clearInterval(poll);
                    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    card.classList.add('dz-search-highlight');
                    setTimeout(function () { card.classList.remove('dz-search-highlight'); }, 2500);
                }
            });
            if (!found && ++attempts >= 30) clearInterval(poll);
        }, 100);
    }

    // Route → GetConfig flag name (mirrors command-palette.js)
    var ROUTE_TAB = {
        '/LightSwitches': 'EnableTabLights',
        '/Scenes':        'EnableTabScenes',
        '/Temperature':   'EnableTabTemp',
        '/Weather':       'EnableTabWeather',
        '/Utility':       'EnableTabUtility',
        '/Dashboard':     'EnableTabDashboard',
        '/Floorplans':    'EnableTabFloorplans',
    };

    function isTabEnabled(route) {
        var cfg = window._dzTabConfig;
        if (!cfg) return true; // config not yet loaded — allow navigation
        var flag = ROUTE_TAB[route];
        if (!flag) return true;
        return cfg[flag] !== false;
    }

    function navigateToDevice(device) {
        var route = deviceRoute(device);

        if (!isTabEnabled(route)) {
            if (_open) closePanel();
            return;
        }

        if (_open) closePanel();

        setTimeout(function () {
            try {
                var injector   = window.angular && angular.element(document.body).injector();
                var $location  = injector && injector.get('$location');
                var $rootScope = injector && injector.get('$rootScope');
                if ($location && $rootScope) {
                    var alreadyHere = $location.path() === route;
                    _pendingHighlight = device.Name;
                    if (!alreadyHere) {
                        $rootScope.$apply(function () { $location.path(route); });
                    } else {
                        scrollToCard(device.Name);
                        _pendingHighlight = null;
                    }
                    return;
                }
            } catch (e) {}
            window.location.hash = route;
        }, 10);
    }
    window.ngNavigateToDevice = navigateToDevice;

    /* ── Access-filtered device list ──────────────────────────── */

    function fetchAllowedDevices() {
        // filter=all&used=true — Domoticz's API already scopes the result to
        // devices the logged-in user has permission to access.
        var url = apiUrl('type=command&param=getdevices&filter=all&used=true&order=Name');
        ngFetch(url, { credentials: 'same-origin', cache: 'no-store' })
            .then(function (r) { return r.json(); })
            .then(function (data) {
                _allowedIdxs = {};
                if (data && data.result) {
                    data.result.forEach(function (d) {
                        _allowedIdxs[String(d.idx)] = true;
                    });
                }
                window.ngLog('[Notif]', 'allowed devices loaded:', Object.keys(_allowedIdxs).length);
            })
            .catch(function () {
                // On error, fail open so notifications still work
                _allowedIdxs = null;
                window.ngLog('[Notif]', 'could not load allowed devices — showing all');
            });
    }

    function recordEvent(device) {
        /* Skip devices the current user doesn't have access to.
           device_update fires for every device system-wide; restrict
           to the favorites list which matches the user's access scope. */
        if (_allowedIdxs !== null) {
            var idx = String(device.idx || device.ID || '');
            if (idx && !_allowedIdxs[idx]) {
                window.ngLog('[Notif]', 'skip (not in user favorites):', device.Name);
                return;
            }
        }

        /* Skip devices not marked as Used in Domoticz.
           The WebSocket broadcasts updates for all devices; we only
           want the ones the user has explicitly enabled (Used=1).   */
        if (device.Used !== undefined && Number(device.Used) !== 1) {
            window.ngLog('[Notif]', 'skip (Used=0):', device.Name);
            return;
        }

        var status = device.Status || device.Data || '';
        window.ngLog('[Notif]', 'record:', device.Name, '|', device.Type,
            '|', status, '| unread total:', _unread + 1);
        _events.push({
            icon:   iconFor(device),
            color:  colorFor(status),
            name:   device.Name || ('Device ' + (device.idx || '')),
            status: status,
            time:   fmtTime(Date.now()),
            ts:     Date.now(),
            unread: true,
            device: {
                Name:       device.Name       || '',
                Type:       device.Type       || '',
                SubType:    device.SubType    || '',
                SwitchType: device.SwitchType || '',
                idx:        device.idx        || ''
            }
        });
        if (_events.length > MAX_EVENTS) _events.shift();

        if (_open) {
            renderList();
        } else {
            _unread++;
            updateBadge();
        }
    }

    /* Expose for demo pages and external modules */
    window.ngNotifRecord = recordEvent;

    /* Read-only view of the in-memory event buffer (oldest first), plus
       panel controls for the Attention Center. */
    window.ngNotifGetEvents = function () { return _events.slice(); };
    window.ngNotifClose     = closePanel;
    window.ngNotifOpen      = openPanel;
    window.ngEscHtml        = escHtml;

    /* ── Navbar button injection ───────────────────────────────── */

    var _injectTries = 0;
    function injectButton() {
        if (document.getElementById('ng-notif-btn')) return;
        /* Wait for core.js dark/light toggle to be present first (bounded: ~60 tries) */
        var themeNav = document.getElementById('dz-theme-style-nav');
        if (!themeNav) { if (++_injectTries < 60) setTimeout(injectButton, 150); return; }

        var btn = document.createElement('a');
        btn.id   = 'ng-notif-btn';
        btn.href = '#';
        btn.addEventListener('click', function (e) { e.preventDefault(); });
        btn.setAttribute('role', 'button');
        btn.setAttribute('aria-label', 'Notification history (N)');
        btn.title = 'Notification history  [N]';
        btn.innerHTML =
            '<i class="fa-solid fa-bell"></i>' +
            '<span class="ng-notif-badge" style="display:none"></span>';
        btn.addEventListener('click', function (e) { e.stopPropagation(); togglePanel(); });

        var li = document.createElement('li');
        li.id  = 'ng-notif-li';
        li.appendChild(btn);
        /* Insert BEFORE the dark/light toggle */
        themeNav.parentNode.insertBefore(li, themeNav);
        _badge = btn.querySelector('.ng-notif-badge');
        window.ngLog('[Notif]', 'bell button injected into navbar');
    }

    /* ── Angular hooks ─────────────────────────────────────────── */

    function attachAngularHooks() {
        window.ngWhenAngular(function ($rs) {
            window.ngLog('[Notif]', 'Angular hooks attached');
            $rs.$on('device_update', function (evt, device) { recordEvent(device); });
            $rs.$on('$routeChangeSuccess', function () {
                if (_pendingHighlight) {
                    var name = _pendingHighlight;
                    _pendingHighlight = null;
                    scrollToCard(name);
                }
            });
        }, { name: 'notifications', immediate: true });
    }

    /* ── Keyboard shortcut: N ──────────────────────────────────── */

    document.addEventListener('keydown', function (e) {
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' ||
            e.target.isContentEditable || e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key === 'n' || e.key === 'N') togglePanel();
    });

    /* ── Init ──────────────────────────────────────────────────── */

    function init() {
        injectButton();
        attachAngularHooks();
        fetchAllowedDevices();
        // Fetch tab config if command-palette.js hasn't done it yet
        if (!window._dzTabConfig) {
            ngFetch(apiUrl('type=command&param=getconfig'), { credentials: 'same-origin', cache: 'no-store' })
                .then(function (r) { return r.json(); })
                .then(function (data) {
                    if (!window._dzTabConfig) {
                        window._dzTabConfig = (data && data.result) ? data.result : {};
                    }
                })
                .catch(function () { if (!window._dzTabConfig) window._dzTabConfig = {}; });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
}());
