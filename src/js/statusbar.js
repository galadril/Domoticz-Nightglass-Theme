/* ── Feature 14: At-a-Glance Status Bar ─────────────────────────────
   A slim bar fixed to the bottom of the page that shows live summary
   stats: # devices currently on, outdoor temp, power usage. Collapsed
   by default (dot + Attention chip only) until the user expands it.

   Updates reactively via Angular device_update events.
   Collapse state persists in localStorage.
   Mobile: horizontally scrollable slots, smaller height.
──────────────────────────────────────────────────────────────────── */
(function () {
    'use strict';

    /* Bounded fetch (core.js ngFetch: aborts after ~15 s); plain fetch if core.js is absent. */
    function ngFetch(u, o) { return window.ngFetch ? window.ngFetch(u, o) : fetch(u, o); }

    /* Domoticz root-aware API URL (core.js ngApiUrl); relative fallback if it is not loaded. */
    function apiUrl(q) { return window.ngApiUrl ? window.ngApiUrl(q) : 'json.htm?' + q; }

    var _bar   = null;
    var _cache = {};  /* idx → latest device object */

    /* ── Build bar ─────────────────────────────────────────────── */

    /* Only for a signed-in app session (core.js ngIsAppSession: my_config
       with userrights >= 0, not on a login/wizard route).  Domoticz's login
       view carries no #login hash, so the route alone is not enough. */
    function appSession() {
        if (typeof window.ngIsAppSession === 'function') return !!window.ngIsAppSession();
        var h = (window.location.hash || '').toLowerCase();
        return h.indexOf('login') < 0 && h.indexOf('wizard') < 0;
    }

    function buildBar() {
        if (!appSession()) {
            var old = document.getElementById('ng-status-bar');
            if (old) old.remove();
            document.body.classList.remove('ng-sb-bottom');
            _bar = null;
            return;
        }
        if (document.getElementById('ng-status-bar')) {
            _bar = document.getElementById('ng-status-bar');
            return;
        }

        /* Attach to <body> (outside Angular's views, so route changes never
           discard it); CSS pins it to the bottom of the viewport. */
        if (!document.body) return;

        _bar = document.createElement('div');
        _bar.id = 'ng-status-bar';
        _bar.innerHTML =
            '<div class="ng-sb-inner">' +
                '<div class="ng-sb-slots" id="ng-sb-slots"></div>' +
                '<div class="ng-sb-dot" id="ng-sb-dot" title="Receiving live updates"></div>' +
                '<button class="ng-sb-toggle" id="ng-sb-toggle" ' +
                        'aria-label="Toggle status bar">' +
                    '<i class="fa-solid fa-chevron-down"></i>' +
                '</button>' +
            '</div>';

        document.body.appendChild(_bar);
        document.body.classList.add('ng-sb-bottom');
        document.getElementById('ng-sb-toggle').addEventListener('click', toggleCollapse);
        buildSlots();
        refresh();
        fetchEnergy();

        /* Restore collapsed state: collapsed unless the user expanded it */
        var collapsed = true;
        try { collapsed = localStorage.getItem('ng-sb-collapsed') !== '0'; } catch (e) {}
        if (collapsed) {
            _bar.classList.add('ng-sb--collapsed');
            document.getElementById('ng-sb-toggle').querySelector('i').className = 'fa-solid fa-chevron-up';
        }
    }

    function buildSlots() {
        var el = document.getElementById('ng-sb-slots');
        if (!el) return;
        el.innerHTML =
            '<div class="ng-sb-slot" id="ng-sb-lights">' +
                '<i class="fa-solid fa-lightbulb"></i>' +
                '<span>–</span>' +
            '</div>' +
            '<div class="ng-sb-sep"></div>' +
            '<div class="ng-sb-slot" id="ng-sb-temp">' +
                '<i class="fa-solid fa-thermometer-half" style="color:var(--dz-accent)"></i>' +
                '<span>–</span>' +
            '</div>' +
            '<div class="ng-sb-sep"></div>' +
            '<div class="ng-sb-slot" id="ng-sb-power">' +
                '<i class="fa-solid fa-bolt" style="color:var(--dz-success)"></i>' +
                '<span>–</span>' +
            '</div>' +
            '<div class="ng-sb-slot" id="ng-sb-solar" title="Solar production" hidden>' +
                '<i class="fa-solid fa-sun" style="color:var(--dz-warning)"></i>' +
                '<span>–</span>' +
            '</div>' +
            '<div class="ng-sb-slot" id="ng-sb-battery" title="Battery" hidden>' +
                '<i class="fa-solid fa-battery-half" style="color:var(--dz-success)"></i>' +
                '<span>–</span>' +
            '</div>' +
            '<div class="ng-sb-slot" id="ng-sb-gas" title="Gas today" hidden>' +
                '<i class="fa-solid fa-fire-flame-simple" style="color:var(--dz-warning)"></i>' +
                '<span>–</span>' +
            '</div>' +
            '<div class="ng-sb-slot" id="ng-sb-water" title="Water today" hidden>' +
                '<i class="fa-solid fa-droplet" style="color:var(--dz-accent)"></i>' +
                '<span>–</span>' +
            '</div>' +
            /* Attention Center chip — hidden until attention-center.js reports items */
            '<div class="ng-sb-slot ng-sb-slot--attn" id="ng-sb-attn" role="button" tabindex="0" hidden>' +
                '<i class="fa-solid fa-triangle-exclamation"></i>' +
                '<span>0</span>' +
            '</div>';
        syncAttention();
        syncLinks();
    }

    /* ── Clickable pills ───────────────────────────────────────────
       A pill that maps to exactly one device opens that device's log page
       (same target as the Energy dashboard tiles). A pill only becomes
       interactive once its idx is known; the lights pill never does. */

    /* Verified against Domoticz www/app/app.routes.js ('/Devices/:id/Log') and
       www/app/EnergyDashboardController.js ($scope.openLog). One route for all device types. */
    var DEVICE_LOG_ROUTE = '/Devices/%IDX%/Log';
    var LINK_NAMES = { temp: 'Outside temperature', power: 'Grid power', solar: 'Solar production',
                       battery: 'Battery', gas: 'Gas today', water: 'Water today' };
    var _links = {};   /* pill id -> device idx (string) */

    function syncLinks() {
        Object.keys(LINK_NAMES).forEach(function (id) {
            var el = document.getElementById('ng-sb-' + id);
            if (!el) return;
            var idx = _links[id];
            if (idx) {
                var label = 'Open log: ' + LINK_NAMES[id];
                el.classList.add('ng-sb-slot--link');
                el.setAttribute('role', 'button');
                el.setAttribute('tabindex', '0');
                el.setAttribute('data-idx', idx);
                el.setAttribute('aria-label', label);
                /* keep the pill's own descriptive title (e.g. "Battery: charging") as a suffix */
                if (el.title.indexOf('Open log:') !== 0) el.setAttribute('data-ng-title', el.title);
                var base = el.getAttribute('data-ng-title') || '';
                el.title = base && base !== LINK_NAMES[id] ? label + ' (' + base + ')' : label;
            } else if (el.classList.contains('ng-sb-slot--link')) {
                el.classList.remove('ng-sb-slot--link');
                el.removeAttribute('role');
                el.removeAttribute('tabindex');
                el.removeAttribute('data-idx');
                el.removeAttribute('aria-label');
                el.title = el.getAttribute('data-ng-title') || '';
            }
        });
    }

    function openDeviceLog(idx) {
        var route = DEVICE_LOG_ROUTE.replace('%IDX%', idx);
        try {
            var injector   = window.angular && angular.element(document.body).injector();
            var $location  = injector && injector.get('$location');
            var $rootScope = injector && injector.get('$rootScope');
            if ($location && $rootScope) {
                $rootScope.$apply(function () { $location.path(route); });
                return;
            }
        } catch (e) {}
        window.location.hash = route;
    }

    function linkFromEvent(e) {
        var t = e.target;
        var el = t && t.closest && t.closest('.ng-sb-slot--link');
        return el && el.getAttribute('data-idx') ? el : null;
    }

    document.addEventListener('click', function (e) {
        var el = linkFromEvent(e);
        if (el) openDeviceLog(el.getAttribute('data-idx'));
    });
    document.addEventListener('keydown', function (e) {
        var el = linkFromEvent(e);
        if (el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openDeviceLog(el.getAttribute('data-idx')); }
    });

    /* Mirror the Attention Center count into the chip. The panel itself opens
       from a delegated click handler in attention-center.js. */
    function syncAttention(counts) {
        var el = document.getElementById('ng-sb-attn');
        if (!el) return;
        if (!counts && window.ngAttention) counts = window.ngAttention.getCounts();
        var n = counts ? counts.total : 0;
        el.hidden = n <= 0;
        el.classList.toggle('ng-sb-slot--danger', !!counts && counts.severity === 'danger');
        el.setAttribute('aria-label', n + (n === 1 ? ' item needs attention' : ' items need attention') + ' (A)');
        el.title = 'Attention Center  [A]';
        setSlot('attn', String(n), counts && counts.severity === 'danger' ? 'var(--dz-danger)' : 'var(--dz-warning)');
    }

    document.addEventListener('ng-attention-change', function (e) { syncAttention(e.detail); });
    document.addEventListener('keydown', function (e) {
        var el = e.target && e.target.closest && e.target.closest('#ng-sb-attn');
        if (el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); el.click(); }
    });

    function setSlot(id, text, iconColor) {
        var el = document.getElementById('ng-sb-' + id);
        if (!el) return;
        var span = el.querySelector('span');
        var icon = el.querySelector('i');
        if (span) span.textContent = text;
        if (icon && iconColor) icon.style.color = iconColor;
    }

    /* ── Lights on ─────────────────────────────────────────────────
       Counted from the whole device list, not the cards on screen.
       Mode 'lights' (default): light switches, dimmers and RGB.
       Mode 'selected': exactly the devices chosen in the theme settings. */

    var LIGHTS_TTL_MS = 60 * 1000;
    var LIGHT_TYPES = ['Light/Switch', 'Lighting 1', 'Lighting 2', 'Lighting 5',
                       'Lighting 6', 'Color Switch', 'Home Confort'];
    var LIGHT_SWITCHTYPES = ['On/Off', 'Dimmer'];
    var _lights = {};        /* idx -> device, from getdevices (+ live updates) */
    var _lightsAt = 0;
    var _lightsBusy = false;

    function setting(key, dflt) {
        var v = window.dzNightglassSettings && window.dzNightglassSettings.get(key);
        return v == null || v === '' ? dflt : v;
    }

    function isLightDevice(d) {
        return LIGHT_TYPES.indexOf(d.Type) !== -1 &&
               LIGHT_SWITCHTYPES.indexOf(d.SwitchType) !== -1;
    }

    function stateOn(d) {
        var f = window._dzDeviceStateLabel;
        if (f) return f(d) === 'on';
        return /^\s*on\b|^open$|^set level/i.test(String(d.Status || '').trim());
    }

    function countLightsOn() {
        var selected = setting('statusBarLightsMode', 'lights') === 'selected';
        var ids = {};
        if (selected) {
            try { JSON.parse(setting('statusBarLightsDevices', '[]')).forEach(function (i) { ids[String(i)] = true; }); }
            catch (e) {}
        }
        var n = 0;
        Object.keys(_lights).forEach(function (idx) {
            var d = _lights[idx];
            if (selected ? !ids[idx] : !isLightDevice(d)) return;
            if (stateOn(d)) n++;
        });
        return n;
    }

    function fetchLights(force) {
        /* A forced reload is a full getdevices: at most one a minute (#325). */
        if (force && Date.now() - _lightsAt < FORCE_LIGHTS_MIN_MS) force = false;
        if (_lightsBusy || (!force && Date.now() - _lightsAt < LIGHTS_TTL_MS)) return;
        _lightsBusy = true;
        getJson(apiUrl('type=command&param=getdevices&filter=all&used=true&order=Name'))
            .then(function (j) {
                var m = {};
                ((j && j.result) || []).forEach(function (d) { m[String(d.idx)] = d; });
                _lights = m;
                _lightsAt = Date.now();
            })
            .catch(function () { _lightsAt = Date.now() - LIGHTS_TTL_MS + 10000; })
            .then(function () { _lightsBusy = false; refresh(); });
    }

    /* ── Refresh ───────────────────────────────────────────────── */

    function refresh() {
        /* Count "on" devices from the full device list (any page) */
        fetchLights();
        var onCount = countLightsOn();
        var lightsColor = onCount > 0 ? 'var(--dz-warning)' : 'var(--dz-text-muted)';
        setSlot('lights', onCount + '\u202fon', lightsColor);

        /* Temp and power from device cache (populated by live updates) */
        var tempStr  = null;
        var powerStr = null;
        var keys = Object.keys(_cache);
        for (var k = 0; k < keys.length; k++) {
            var d = _cache[keys[k]];
            var t = (d.Type || '').toLowerCase();
            if (!_energyTemp && !tempStr && t.indexOf('temp') !== -1) {
                var tv = d.Temp !== undefined ? d.Temp : parseFloat(d.Data);
                if (!isNaN(tv)) tempStr = tv.toFixed(1) + '°';
            }
            if (!_energyOn && !powerStr && (t.indexOf('p1') !== -1 || t.indexOf('energy') !== -1 || t.indexOf('usage') !== -1)) {
                var pv = (d.Usage || d.Data || '').split(';')[0];
                if (pv) powerStr = String(pv).trim();
            }
        }
        if (tempStr)  setSlot('temp',  tempStr,  null);
        if (powerStr) setSlot('power', powerStr, null);
    }

    /* ── Live dot pulse ────────────────────────────────────────── */

    function pulse() {
        var dot = document.getElementById('ng-sb-dot');
        if (!dot) return;
        dot.classList.remove('ng-sb-dot--pulse');
        void dot.offsetWidth; /* force reflow to restart animation */
        dot.classList.add('ng-sb-dot--pulse');
    }

    /* ── Energy dashboard data ─────────────────────────────────────
       Domoticz's Energy dashboard stores which devices play which role
       (grid/P1, solar, battery, gas, water, outside temp). We read that
       mapping once, then poll just those devices. If the call is missing
       or fails, the slots stay hidden and the legacy guesses above apply. */

    var ENERGY_POLL_MS = 60 * 1000;
    var FORCE_LIGHTS_MIN_MS = 60 * 1000;
    var _es         = null;   /* ESettings, or false when unavailable */
    var _energyOn   = false;  /* grid power slot is driven by the dashboard */
    var _energyTemp = false;  /* temp slot is driven by the outside sensor */
    var _energyIds  = {};     /* idx -> true, for device_update matching */
    var _energyTimer = null;

    function getJson(url) {
        return ngFetch(url, { credentials: 'same-origin' }).then(function (r) {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.json();
        });
    }

    function numOf(v) {
        var m = String(v == null ? '' : v).replace(',', '.').match(/-?\d+(?:\.\d+)?/);
        return m ? parseFloat(m[0]) : NaN;
    }

    function unitOf(v) {
        var m = String(v == null ? '' : v).match(/-?\d[\d.,]*\s*([^\d\s;].*)$/);
        return m ? m[1].trim() : '';
    }

    /* "1234 Watt" / "1.2 kW" -> watts */
    function toWatts(v) {
        var n = numOf(v);
        if (isNaN(n)) return NaN;
        return /kw/i.test(unitOf(v)) ? n * 1000 : n;
    }

    function fmtPower(w) {
        var a = Math.abs(w);
        return (w < 0 ? '−' : '') + (a >= 1000 ? (a / 1000).toFixed(2) + '\u202fkW' : Math.round(a) + '\u202fW');
    }

    function fetchDevice(idx) {
        if (!(idx > 0)) return Promise.resolve(null);
        _energyIds[idx] = true;
        return getJson(apiUrl('type=command&param=getdevices&rid=' + idx))
            .then(function (j) { return (j && j.result && j.result[0]) || null; })
            .catch(function () { return null; });
    }

    function showSlot(id, text, color, hide) {
        var el = document.getElementById('ng-sb-' + id);
        if (!el) return;
        el.hidden = !!hide;
        if (!hide) setSlot(id, text, color);
    }

    function applyEnergy(es, d) {
        var links = {};
        /* Grid: P1 net draw (import minus export), else the meter's Usage */
        if (d.p1) {
            var imp = toWatts(d.p1.Usage);
            var exp = toWatts(d.p1.UsageDeliv);
            var net = isNaN(imp) ? NaN : imp - (isNaN(exp) ? 0 : exp);
            if (!isNaN(net)) {
                _energyOn = true;
                links.power = es.idP1;
                setSlot('power', fmtPower(net), net < 0 ? 'var(--dz-success)' : 'var(--dz-warning)');
                var pe = document.getElementById('ng-sb-power');
                if (pe) pe.title = net < 0 ? 'Exporting to the grid' : 'Drawing from the grid';
            }
        }
        /* Solar */
        var sw = d.solar ? toWatts(d.solar.Usage != null ? d.solar.Usage : d.solar.Data) : NaN;
        showSlot('solar', fmtPower(sw), 'var(--dz-warning)', isNaN(sw));
        if (!isNaN(sw)) links.solar = es.idSolar;
        /* Battery: state of charge, with charge (down) / discharge (up) arrow from the watt device */
        var soc = d.soc ? numOf(d.soc.Data) : NaN;
        var bw  = d.bat ? toWatts(d.bat.Usage != null ? d.bat.Usage : d.bat.Data) : NaN;
        if (!isNaN(soc) || !isNaN(bw)) {
            var txt = (!isNaN(soc) ? Math.round(soc) + '%' : '') +
                      (!isNaN(bw) && Math.abs(bw) >= 10 ? ' ' + (bw > 0 ? '↓' : '↑') + fmtPower(Math.abs(bw)) : '');
            var icon = isNaN(soc) ? 'fa-battery-half' :
                       soc > 85 ? 'fa-battery-full' : soc > 60 ? 'fa-battery-three-quarters' :
                       soc > 35 ? 'fa-battery-half' : soc > 10 ? 'fa-battery-quarter' : 'fa-battery-empty';
            links.battery = d.soc && !isNaN(soc) ? es.idBatterySoc : es.idBatteryWatt;
            var be = document.getElementById('ng-sb-battery');
            if (be) { be.hidden = false; be.querySelector('i').className = 'fa-solid ' + icon; }
            setSlot('battery', txt.trim(), !isNaN(soc) && soc <= 15 ? 'var(--dz-danger)' : 'var(--dz-success)');
            /* Arrow follows the Energy dashboard: panels on the roof, battery below,
               so charging points down and discharging points up. */
            if (be) be.title = isNaN(bw) || Math.abs(bw) < 10 ? 'Battery' :
                               bw > 0 ? 'Battery: charging' : 'Battery: discharging';
        } else {
            showSlot('battery', '', null, true);
        }
        /* Gas / water: today's consumption */
        var gas = d.gas ? String(d.gas.CounterToday || '').trim() : '';
        showSlot('gas', gas, 'var(--dz-warning)', !gas);
        if (gas) links.gas = es.idGas;
        var water = d.water ? String(d.water.CounterToday || '').trim() : '';
        if (water && es.ConvertWaterM3ToLiter && /m3|m³/i.test(water) && !isNaN(numOf(water))) {
            water = Math.round(numOf(water) * 1000) + '\u202fL';
        }
        showSlot('water', water, 'var(--dz-accent)', !water);
        if (water) links.water = es.idWater;
        /* Outside temperature */
        if (d.out) {
            var tv = d.out.Temp !== undefined ? d.out.Temp : numOf(d.out.Data);
            if (!isNaN(tv)) {
                _energyTemp = true;
                links.temp = es.idOutsideTempSensor;
                setSlot('temp', Number(tv).toFixed(1) + '°', null);
            }
        }
        /* Only pills driven by a known device are interactive; others are cleared */
        Object.keys(LINK_NAMES).forEach(function (id) {
            if (links[id] > 0) _links[id] = String(links[id]); else delete _links[id];
        });
        syncLinks();
    }

    var _energyBusy = false;
    function fetchEnergy() {
        if (document.hidden || !_bar || _energyBusy) return;
        _energyBusy = true;
        fetchLights(true);
        var ready = _es !== null ? Promise.resolve(_es) :
            getJson(apiUrl('type=command&param=getenergydashboarddevices')).then(function (j) {
                _es = (j && j.status === 'OK' && j.result && j.result.ESettings) || false;
                return _es;
            }).catch(function () { _es = false; return false; });
        ready.then(function (es) {
            if (!es) return;
            return Promise.all([
                fetchDevice(es.idP1), fetchDevice(es.idSolar), fetchDevice(es.idBatterySoc),
                fetchDevice(es.idBatteryWatt), fetchDevice(es.idGas), fetchDevice(es.idWater),
                es.DisplayOutsideTemp === false ? null : fetchDevice(es.idOutsideTempSensor)
            ]).then(function (r) {
                applyEnergy(es, { p1: r[0], solar: r[1], soc: r[2], bat: r[3], gas: r[4], water: r[5], out: r[6] });
            });
        }).catch(function () { /* keep the last values */ })
          .then(function () { _energyBusy = false; });
    }

    /* Coalesce: the first update arms the timer, later ones ride on it. */
    function scheduleEnergy() {
        if (_energyTimer) return;
        _energyTimer = setTimeout(function () { _energyTimer = null; fetchEnergy(); }, 1000);
    }

    setInterval(fetchEnergy, ENERGY_POLL_MS);
    document.addEventListener('visibilitychange', function () {
        if (document.hidden) return;
        if (_dirtyWhileHidden) { _dirtyWhileHidden = false; scheduleRefresh(); }
        fetchEnergy();
    });

    /* ── Collapse ──────────────────────────────────────────────── */

    function toggleCollapse() {
        if (!_bar) return;
        var collapsed = _bar.classList.toggle('ng-sb--collapsed');
        var btn = document.getElementById('ng-sb-toggle');
        if (btn) {
            btn.querySelector('i').className =
                'fa-solid ' + (collapsed ? 'fa-chevron-up' : 'fa-chevron-down');
        }
        try { localStorage.setItem('ng-sb-collapsed', collapsed ? '1' : '0'); } catch (e) {}
    }

    /* ── Device update ─────────────────────────────────────────── */

    function onDeviceUpdate(device) {
        var idx = String(device.idx || device.ID || '');
        if (idx) {
            _cache[idx] = device;
            if (_lights[idx]) {
                var m = {};
                Object.keys(_lights[idx]).forEach(function (k) { m[k] = _lights[idx][k]; });
                Object.keys(device).forEach(function (k) { m[k] = device[k]; });
                _lights[idx] = m;
            }
        }
        if (document.hidden) { _dirtyWhileHidden = true; return; }
        pulse();
        scheduleRefresh();
        if (idx && _energyIds[idx]) scheduleEnergy();
    }

    /* One refresh per burst of updates; nothing while the tab is hidden
       (the visibilitychange handler catches up). */
    var _refreshTimer = null, _dirtyWhileHidden = false;
    function scheduleRefresh() {
        if (_refreshTimer) return;
        _refreshTimer = setTimeout(function () { _refreshTimer = null; if (!document.hidden) refresh(); }, 150);
    }

    /* Expose so demo pages can simulate live data */
    window.ngStatusBarUpdate = onDeviceUpdate;
    /* Called by the settings panel when the lights-count settings change */
    window.ngStatusBarRefresh = refresh;

    /* ── Angular hooks ─────────────────────────────────────────── */

    function attachHooks() {
        window.ngWhenAngular(function ($rs) {
            $rs.$on('device_update',       function (e, d) { onDeviceUpdate(d); });
            $rs.$on('$routeChangeSuccess', function ()     { recheck(); setTimeout(function () { buildBar(); refresh(); }, 600); });
        }, { name: 'statusbar', immediate: true });
    }

    /* ── Init ──────────────────────────────────────────────────── */

    function init() {
        buildBar();
        attachHooks();
        if (window.addEventListener) window.addEventListener('hashchange', recheck);
        /* my_config arrives after the permissions request: poll until the
           session exists, then follow route changes / logout */
        var n = 0, t = setInterval(function () {
            recheck();
            if ((window.ngIsAppSession && window.ngIsAppSession()) || ++n > 600) clearInterval(t);
        }, 1000);
    }

    /* build or remove the bar to match the session */
    function recheck() {
        var has = !!document.getElementById('ng-status-bar');
        if (appSession() !== has) buildBar();
    }
    window.ngStatusBarRecheck = recheck;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
}());
