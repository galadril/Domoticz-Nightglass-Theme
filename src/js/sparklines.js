(function () {
    'use strict';

    var SENSORS    = ['temp', 'counter', 'Percentage', 'uv', 'rain', 'wind'];
    var VALUE_KEYS = ['v', 'v_max', 'te', 'hu', 'ba', 'sp', 'u', 'lux', 'mm', 'baro'];
    var cache      = {}; // idx → values[]

    function svgSparkline(values, idx) {
        var W = 100, H = 100;
        // Leave breathing room top/bottom so the line isn't clipped
        var TOP = 15, BOT = 5;
        var min = Infinity, max = -Infinity;
        for (var i = 0; i < values.length; i++) {
            if (values[i] < min) min = values[i];
            if (values[i] > max) max = values[i];
        }
        var range = max - min || 1;
        var step  = W / (values.length - 1);
        var pts   = values.map(function (v, i) {
            var x = (i * step).toFixed(2);
            var y = (TOP + (1 - (v - min) / range) * (H - TOP - BOT)).toFixed(2);
            return x + ',' + y;
        });
        var linePts  = pts.join(' ');
        // Close the area path along the bottom edge
        var areaPath = 'M' + pts[0] +
                       ' L' + pts.join(' L') +
                       ' L' + (W) + ',' + H + ' L0,' + H + ' Z';
        // Resolve accent color at render time (CSS vars don't resolve in innerHTML SVGs)
        var color = getComputedStyle(document.documentElement)
                        .getPropertyValue('--dz-accent-color').trim() || '#4e9af1';
        return '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none"' +
               ' xmlns="http://www.w3.org/2000/svg">' +
               '<path d="' + areaPath + '" fill="' + color + '" fill-opacity="0.18"/>' +
               '<polyline points="' + linePts + '" fill="none" stroke="' + color + '"' +
               ' stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
               '</svg>';
    }

    /* The tour draws a real sparkline rather than a lookalike, so it uses
       this generator rather than its own. Exported here so the two can
       never disagree about what a sparkline looks like. */
    window._dzSparklineSVG = svgSparkline;

    /* API URL via core.js's ngApiUrl (root derived from the theme's script URL). */
    function apiUrl(q) {
        return window.ngApiUrl ? window.ngApiUrl(q) : 'json.htm?' + q;
    }

    /* Everything below is gated on the 'sparklines' setting, read lazily
       (settings arrive after this file runs).  Without the settings module
       the feature stays on, as before. */
    function enabled() {
        var st = window.dzNightglassSettings;
        return !st || !!st.get('sparklines');
    }

    var CARD_SEL = 'div.item.itemBlock, .itemBlock > div.item';

    /* Strict: itemtable cards only, because markup is injected into the result. */
    function findCardByIdx(idx) {
        return window._dzFindCard ? window._dzFindCard(idx, true) : null;
    }

    // ── Negative cache (sessionStorage, 10 min) ──────────────────────
    // A device with no graph data would otherwise cost up to six requests on
    // every route change.  Failed idx are remembered for the session.
    var FAIL_KEY = 'ngSparkFail';
    var FAIL_TTL = 10 * 60 * 1000;

    function failMap() {
        try { return JSON.parse(sessionStorage.getItem(FAIL_KEY) || '{}') || {}; }
        catch (e) { return {}; }
    }
    function isFailed(idx) {
        var t = failMap()[idx];
        return !!t && (Date.now() - t) < FAIL_TTL;
    }
    function markFailed(idx) {
        try {
            var m = failMap(), now = Date.now();
            Object.keys(m).forEach(function (k) { if (now - m[k] >= FAIL_TTL) delete m[k]; });
            m[idx] = now;
            sessionStorage.setItem(FAIL_KEY, JSON.stringify(m));
        } catch (e) { /* storage unavailable: just refetch next time */ }
    }

    // ── Request limiter: at most MAX_CONCURRENT graph requests in flight ──
    var MAX_CONCURRENT = 3;
    var _active = 0;
    var _queue  = [];

    function pump() {
        while (_active < MAX_CONCURRENT && _queue.length) {
            var job = _queue.shift();
            _active++;
            job();
        }
    }
    // Resolves with the parsed JSON (or rejects); the slot frees either way.
    function graphFetch(sensor, idx, range) {
        return new Promise(function (resolve, reject) {
            _queue.push(function () {
                var url = apiUrl('type=command&param=graph&sensor=' + sensor +
                                 '&idx=' + idx + '&range=' + range);
                fetch(url, { credentials: 'same-origin', cache: 'no-store' })
                    .then(function (r) { return r.json(); })
                    .then(function (d) { _active--; pump(); resolve(d); },
                          function (e) { _active--; pump(); reject(e); });
            });
            pump();
        });
    }

    function valuesFrom(data, minPoints) {
        var result = data && data.result;
        if (!result || !result.length) return null;
        var field = null;
        VALUE_KEYS.forEach(function (k) {
            if (field === null && result[0][k] !== undefined) field = k;
        });
        if (!field) return null;
        var vals = result.map(function (r) { return parseFloat(r[field]); })
                         .filter(function (v) { return !isNaN(v); });
        return vals.length >= minPoints ? { vals: vals, field: field } : null;
    }

    /* sawResponse: at least one fetch returned parseable JSON (without usable
       values).  Only then is the device recorded as having no history; if every
       fetch rejected (network down) nothing is marked, so a later pass retries. */
    function tryNextSensor(idx, wrap, si, sawResponse) {
        if (si >= SENSORS.length) { wrap._dzBusy = false; if (sawResponse) markFailed(idx); return; }
        if (!enabled()) { wrap._dzBusy = false; return; }
        graphFetch(SENSORS[si], idx, 'day').then(function (data) {
            var got = valuesFrom(data, 4);
            if (!got) { tryNextSensor(idx, wrap, si + 1, true); return; }
            cache[idx] = got.vals;
            window.ngLog('[Spark]', 'idx:', idx, 'sensor:', SENSORS[si],
                'field:', got.field, 'points:', got.vals.length);
            wrap.innerHTML = svgSparkline(got.vals, idx);
            wrap.style.display = '';
            wrap._dzBusy = false;
        }, function () { tryNextSensor(idx, wrap, si + 1, sawResponse); });
    }

    function getCardIdx(card) {
        // Primary: Angular scope has item.idx
        if (window.angular) {
            try {
                var scope = angular.element(card).scope();
                if (scope) {
                    var item = scope.item || scope.device || scope.widget;
                    if (item && item.idx) return String(item.idx);
                }
            } catch (e) {}
        }
        // Fallback: numeric suffix in the itemtable id
        var tbl = card.querySelector('table[id^="itemtable"]');
        if (tbl) {
            var m = tbl.id.match(/\d+/);
            if (m) return m[0];
        }
        return null;
    }

    // ── History fetch only for cards near the viewport ───────────────
    var _io = null;
    var _ioTargets = typeof WeakMap === 'function' ? new WeakMap() : null;

    function seedCard(idx, wrap) {
        if (!wrap.isConnected && wrap.isConnected !== undefined) return;
        if (cache[idx]) {
            wrap.innerHTML = svgSparkline(cache[idx], idx);
            wrap.style.display = '';
        } else if (!isFailed(idx)) {
            wrap._dzBusy = true;   // fetch in flight: later passes must not duplicate it
            tryNextSensor(idx, wrap, 0, false);
        }
    }

    function getObserver() {
        if (_io || typeof IntersectionObserver !== 'function' || !_ioTargets) return _io;
        _io = new IntersectionObserver(function (entries) {
            for (var i = 0; i < entries.length; i++) {
                if (!entries[i].isIntersecting) continue;
                var card = entries[i].target;
                _io.unobserve(card);
                var job = _ioTargets.get(card);
                _ioTargets.delete(card);
                if (job && enabled()) seedCard(job.idx, job.wrap);
            }
        }, { rootMargin: '200px 0px' });
        return _io;
    }

    function stopViewportObserver() {
        if (_io) { _io.disconnect(); _io = null; }
    }

    function addSparklines() {
        if (!enabled()) return;
        var cards = document.querySelectorAll(CARD_SEL);
        window.ngLog('[Spark]', 'addSparklines: scanning', cards.length, 'cards');
        var added = 0;
        for (var c = 0; c < cards.length; c++) {
            var card = cards[c];
            var oldWrap = card.querySelector('.dz-sparkline-wrap');
            if (oldWrap) {
                /* Done: it has content. Failed: nothing to show. Otherwise the
                   card was observed but never seeded (observer disconnected on
                   navigation), so re-observe it. */
                var oidx = getCardIdx(card);
                if (oldWrap.firstChild || oldWrap._dzBusy || !oidx || isFailed(oidx)) continue;
                if (_ioTargets && _ioTargets.has(card)) continue;
                var oio = cache[oidx] ? null : getObserver();
                if (oio) { _ioTargets.set(card, { idx: oidx, wrap: oldWrap }); oio.observe(card); }
                else seedCard(oidx, oldWrap);
                continue;
            }
            if (!card.querySelector('table[id^="itemtable"]')) continue;
            // Any card showing a numeric reading is a candidate
            var bigtext = card.querySelector('td#bigtext');
            if (!bigtext || !/\d/.test(bigtext.textContent || '')) continue;
            var idx = getCardIdx(card);
            if (!idx) continue;
            added++;
            // Ensure card is a positioning context for the absolute overlay
            card.style.position = 'relative';
            var wrap = document.createElement('div');
            wrap.className = 'dz-sparkline-wrap';
            wrap.style.display = 'none';
            // Insert as first child so it sits behind all card content
            card.insertBefore(wrap, card.firstChild);
            var io = cache[idx] ? null : getObserver();
            if (io) {
                _ioTargets.set(card, { idx: idx, wrap: wrap });
                io.observe(card);
            } else {
                seedCard(idx, wrap);   // cached data, or no IntersectionObserver
            }
        }
        window.ngLog('[Spark]', 'addSparklines: added wraps to', added, 'new cards');
    }

    // addSparklines is NOT in _dzExtraProcessors (avoids flooding param=graph calls).
    // One schedule per navigation: hashchange and Angular's $routeChangeSuccess
    // both announce the same navigation, so a new request restarts the timers
    // instead of stacking a second set.  Retries catch Angular's lazy rendering.
    var _initTimers = [];
    function scheduleSparklineInit() {
        _initTimers.forEach(clearTimeout);
        _initTimers = [];
        if (!enabled()) return;
        stopViewportObserver();            // old cards are gone after navigating
        [400, 1200, 2500].forEach(function (ms) {
            _initTimers.push(setTimeout(addSparklines, ms));
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', scheduleSparklineInit);
    } else {
        scheduleSparklineInit();
    }
    window.addEventListener('hashchange', scheduleSparklineInit);

    // ── Sparkline Auto-Refresh ────────────────────────────────────────
    // Re-fetches a device's sparkline data when its displayed value changes,
    // using a rolling 1-hour window to keep datasets lean on always-on tablets.

    var MAX_POINTS       = 60;         // rolling cap: ~1 h at 1-min update intervals
    var REFRESH_COOLDOWN = 30 * 1000;  // ignore re-triggers for same device within 30 s
    var lastRefresh      = {};         // idx → timestamp (ms)

    function ensureWrap(card) {
        var wrap = card.querySelector('.dz-sparkline-wrap');
        if (!wrap) {
            // Angular re-rendered the card and removed our wrap — re-insert it
            card.style.position = 'relative';
            wrap = document.createElement('div');
            wrap.className = 'dz-sparkline-wrap';
            card.insertBefore(wrap, card.firstChild);
        }
        return wrap;
    }

    function refreshSingle(idx) {
        var now = Date.now();
        if (lastRefresh[idx] && (now - lastRefresh[idx]) < REFRESH_COOLDOWN) {
            window.ngLog('[Spark]', 'refreshSingle idx:', idx, '— cooldown, skip');
            return;
        }
        lastRefresh[idx] = now;

        // Guard: only fetch for cards that already have a sparkline wrap.
        // Do NOT capture card/wrap here — Angular can re-render the card while
        // the HTTP request is in flight, leaving those references stale/detached.
        var guardCard = findCardByIdx(idx);
        if (!guardCard || !guardCard.querySelector('.dz-sparkline-wrap')) return;

        window.ngLog('[Spark]', 'refreshSingle idx:', idx, '— fetching hour data');

        (function fetchHour(si) {
            if (si >= SENSORS.length || !enabled()) return;
            graphFetch(SENSORS[si], idx, 'hour').then(function (data) {
                var got = valuesFrom(data, 2);
                if (!got) { fetchHour(si + 1); return; }
                var vals = got.vals;
                if (vals.length > MAX_POINTS) vals = vals.slice(vals.length - MAX_POINTS);
                cache[idx] = vals;
                // Re-look up card and wrap from live DOM — the pre-fetch
                // reference (guardCard) may now be detached/stale.
                var card = findCardByIdx(idx);
                if (!card) return;
                var wrap = ensureWrap(card);
                wrap.innerHTML = svgSparkline(vals, idx);
                wrap.style.display = '';
            }, function () { fetchHour(si + 1); });
        })(0);
    }

    // ── One reading, one point ───────────────────────────────────────
    // A device update reaches us twice: as Angular's device_update event
    // and, a moment later, as the rewritten #bigtext cell.  Both call
    // appendPoint; an identical value arriving within DEDUPE_MS of the last
    // point for that device is the same reading and is dropped.
    var DEDUPE_MS = 3000;
    var _lastPoint = {};       // idx → { v, t }
    var _drawIdx   = {};       // idx → true, drawn once per frame
    var _drawRaf   = 0;

    function parseSparklineValue(data) {
        // Extracts the leading numeric value from strings like "21.5 C",
        // "45 %", "250 Watt", "1.234 kWh", etc.  Returns NaN for non-numeric
        // payloads like "On" / "Off" so those are silently skipped.
        if (!data) return NaN;
        var m = String(data).match(/^-?[\d.]+/);
        return m ? parseFloat(m[0]) : NaN;
    }

    function flushDraw() {
        _drawRaf = 0;
        if (document.hidden) return;       // redrawn on visibilitychange
        var idxs = Object.keys(_drawIdx);
        _drawIdx = {};
        idxs.forEach(function (idx) {
            if (!cache[idx]) return;
            var card = findCardByIdx(idx);
            if (!card) return;
            var wrap = ensureWrap(card);
            wrap.innerHTML = svgSparkline(cache[idx], idx);
            wrap.style.display = '';
        });
    }

    function scheduleDraw(idx) {
        _drawIdx[idx] = true;
        if (_drawRaf || document.hidden) return;
        // After Angular's digest: updating innerHTML inside the $on handler
        // could be overwritten when the digest finishes re-rendering the card.
        _drawRaf = (window.requestAnimationFrame || function (f) { return setTimeout(f, 16); })(flushDraw);
    }

    document.addEventListener('visibilitychange', function () {
        if (!document.hidden && Object.keys(_drawIdx).length) scheduleDraw(Object.keys(_drawIdx)[0]);
    });

    function appendPoint(idx, val) {
        if (!enabled() || !cache[idx] || isNaN(val)) return; // only sparklines already seeded
        var now  = Date.now();
        var last = _lastPoint[idx];
        if (last && last.v === val && (now - last.t) < DEDUPE_MS) return;
        _lastPoint[idx] = { v: val, t: now };
        cache[idx].push(val);
        if (cache[idx].length > MAX_POINTS) cache[idx].splice(0, cache[idx].length - MAX_POINTS);
        // Real-time update: the periodic-refresh path need not fetch for 30 s.
        lastRefresh[idx] = now;
        scheduleDraw(idx);
    }

    // Watch for bigtext mutations (Angular rewrites the cell when a device updates).
    var _sparkObs  = null;
    var _pendingTds = [];
    var _obsRaf    = 0;

    function bigtextOf(node) {
        if (!node || node.nodeType !== 1) node = node && node.parentElement;
        if (!node) return null;
        if (node.id === 'bigtext' && node.tagName === 'TD') return node;
        return node.closest ? node.closest('td#bigtext') : null;
    }

    function processPendingTds() {
        _obsRaf = 0;
        var tds = _pendingTds;
        _pendingTds = [];
        for (var i = 0; i < tds.length; i++) {
            var td = tds[i];
            var card = td.closest ? td.closest(CARD_SEL) : null;
            if (!card) continue;
            var idx = getCardIdx(card);
            // Use DOM value directly — zero HTTP calls
            if (idx) appendPoint(idx, parseSparklineValue(td.textContent || ''));
        }
    }

    function startSparklineObserver() {
        if (_sparkObs || !window.MutationObserver || !enabled()) return;
        var root = document.getElementById('main-view') || document.getElementById('main-content') || document.body;
        if (!root) return;
        window.ngLog('[Spark]', 'MutationObserver started for bigtext changes');
        _sparkObs = new MutationObserver(function (mutations) {
            if (!enabled()) { stopSparklineObserver(); return; }
            for (var i = 0; i < mutations.length; i++) {
                // Only the cell that changed: a container-level target must
                // never resolve to some other card's cell.
                var td = bigtextOf(mutations[i].target);
                if (td && _pendingTds.indexOf(td) === -1) _pendingTds.push(td);
            }
            if (_pendingTds.length && !_obsRaf) {
                _obsRaf = (window.requestAnimationFrame || function (f) { return setTimeout(f, 16); })(processPendingTds);
            }
        });
        _sparkObs.observe(root, { subtree: true, childList: true });
    }

    function stopSparklineObserver() {
        if (_sparkObs) { _sparkObs.disconnect(); _sparkObs = null; }
        _pendingTds = [];
    }

    // Called by the settings panel whenever settings are applied: off -> on
    // starts the feature without a navigation, on -> off stops all work.
    var _wasEnabled = null;
    window._dzSparklinesApply = function () {
        var on = enabled();
        if (on === _wasEnabled) return;
        var first = _wasEnabled === null;
        _wasEnabled = on;
        if (on) {
            startSparklineObserver();
            if (!first) scheduleSparklineInit();
        } else {
            _initTimers.forEach(clearTimeout);
            _initTimers = [];
            stopViewportObserver();
            stopSparklineObserver();
        }
    };

    // Safety-net: re-fetch graph data every 10 min as absolute fallback.
    // Normal updates come from device_update (WebSocket) + bigtext DOM observer.
    function schedulePeriodicRefresh() {
        setInterval(function () {
            if (document.hidden || !enabled()) return;
            var cards = document.querySelectorAll(CARD_SEL);
            for (var c = 0; c < cards.length; c++) {
                var wrap = cards[c].querySelector('.dz-sparkline-wrap');
                if (!wrap || wrap.style.display === 'none') continue;
                var idx = getCardIdx(cards[c]);
                if (idx) refreshSingle(idx);
            }
        }, 10 * 60 * 1000); // 10-min absolute fallback only
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', startSparklineObserver);
    } else {
        startSparklineObserver();
    }
    schedulePeriodicRefresh();

    // ── WebSocket-driven sparkline updates ───────────────────────────
    // Appends new sensor values directly from Angular's device_update event
    // (broadcast whenever Domoticz's WebSocket feed delivers a device change).

    function wsAppendSparkline(device) {
        if (!device || !enabled()) return;
        var idx = String(device.idx || device.ID || '');
        if (!idx) return;
        appendPoint(idx, parseSparklineValue(device.Data || ''));
    }

    // Flash a device card when it receives a WebSocket update.
    // Works for ALL device types (sensors included), not just those whose icon src changes.
    var _flashTs = {}; // idx → last flash timestamp (prevents rapid re-flashing)
    var FLASH_MIN_INTERVAL = 1500; // ms

    function wsFlashCard(device) {
        if (!device) return;
        var st = window.dzNightglassSettings;
        if (st && st.get('stateFlash') === false) return;
        /* A hidden tab runs no CSS animations, so animationend never fires
           there: flashing would only pile up listeners and timers (#325). */
        if (document.hidden) return;
        var idx = String(device.idx || device.ID || '');
        if (!idx) return;
        var now = Date.now();
        if (_flashTs[idx] && now - _flashTs[idx] < FLASH_MIN_INTERVAL) return;
        _flashTs[idx] = now;

        var s = device.Status || '';
        var on = (['On', 'Group On', 'Chime', 'Panic', 'Mixed'].indexOf(s) >= 0 ||
                  s.indexOf('Set ') === 0 || s.indexOf('NightMode') === 0 || s.indexOf('Disco ') === 0);
        // Sensors have no binary state — always use the positive (blue) flash
        var hasBinary = (device.Type === 'Scene' || device.Type === 'Group' ||
                         (device.SwitchType && device.SwitchType.length > 0));
        var cls = (!hasBinary || on) ? 'dz-flash-on' : 'dz-flash-off';

        setTimeout(function () {
            // itemtable{idx} card first, then the weather-widget / template-id fallbacks
            var flashEl = window._dzFindCard ? window._dzFindCard(idx) : null;

            // Always use the outermost itemBlock so outline isn't clipped by inner overflow
            if (flashEl && !flashEl.classList.contains('itemBlock')) {
                var outer = flashEl.closest ? flashEl.closest('.itemBlock') : flashEl.parentElement;
                if (outer) flashEl = outer;
            }
            if (!flashEl) return;

            flashEl.classList.remove('dz-flash-on', 'dz-flash-off');
            void flashEl.offsetWidth; // reflow so animation restarts if already playing
            flashEl.classList.add(cls);
            /* One cleanup listener per card: if the animation never ends
               (reduced motion, card hidden) the next flash replaces it
               instead of stacking another (#325). */
            if (flashEl._dzFlashRm) flashEl.removeEventListener('animationend', flashEl._dzFlashRm);
            flashEl._dzFlashRm = function rm() {
                flashEl.removeEventListener('animationend', rm);
                flashEl._dzFlashRm = null;
                flashEl.classList.remove('dz-flash-on', 'dz-flash-off');
            };
            flashEl.addEventListener('animationend', flashEl._dzFlashRm);
        }, 0);
    }

    function attachSparklineWsHook() {
        window.ngWhenAngular(function ($rootScope) {
            $rootScope.$on('device_update', function (evt, device) {
                wsAppendSparkline(device);
                wsFlashCard(device);
            });
            $rootScope.$on('scene_update', function (evt, scene) {
                wsFlashCard(scene);
            });
            // Re-seed sparklines after Angular route changes (restarts the
            // timers a hashchange just started: one schedule per navigation)
            $rootScope.$on('$routeChangeSuccess', function () {
                scheduleSparklineInit();
            });
        }, { name: 'sparklines', immediate: true, delay: 500 });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', attachSparklineWsHook);
    } else {
        attachSparklineWsHook();
    }
})();
