/* -- Promote status text to bigtext when bigtext is empty ---------- */
/*    Runs after Angular renders each digest cycle.                   */

(function () {
    'use strict';

    function promoteStatusToBigtext() {
        var cards = document.querySelectorAll(
            'table[id^="itemtable"] tbody tr'
        );
        for (var i = 0; i < cards.length; i++) {
            var tr = cards[i];
            var bigtext = tr.querySelector('td#bigtext');
            var status  = tr.querySelector('td#status');
            if (!bigtext || !status) continue;

            var btText = (bigtext.textContent || '').replace(/\s+/g, ' ').trim();
            var stText = (status.textContent  || '').replace(/\s+/g, ' ').trim();

            if (!btText && stText) {
                /* Move the status cell's LIVE nodes into bigtext instead of
                   copying via innerHTML.  The status value is rendered by an
                   Angular `ng-bind-html` <span>; copying the markup destroyed
                   that span and left a detached original that Angular kept
                   writing new text into — so device updates never reached the
                   screen and the card showed stale text (issue #197).  Both
                   the classic and dynamic dashboards mutate the device object
                   in place (angular.extend + `track by idx`) and rely on that
                   binding staying attached, so we relocate the actual node and
                   keep Angular's reference valid → live updates keep working. */
                while (status.firstChild) {
                    bigtext.appendChild(status.firstChild);
                }
            }
        }
    }

    /* Register with the icon-replacement burst so all DOM changes land
       in the same batch as icon replacement, reducing layout reflows.  */
    window._dzExtraProcessors = window._dzExtraProcessors || [];
    window._dzExtraProcessors.push(promoteStatusToBigtext);

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', promoteStatusToBigtext);
    } else {
        promoteStatusToBigtext();
    }

    var _timer = null;
    var observer = new MutationObserver(function () {
        clearTimeout(_timer);
        _timer = setTimeout(promoteStatusToBigtext, 200);
    });

    function startPromoteObserver() {
        var target = document.getElementById('dashcontent') ||
                     document.getElementById('main-content') ||
                     document.body;
        if (target) {
            observer.observe(target, { childList: true, subtree: true });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', startPromoteObserver);
    } else {
        startPromoteObserver();
    }
})();


/* -- Text device card enhancement --------------------------------- */
/*    For "General, Text" devices the bigtext contains long messages  */
/*    that don't fit the hero-value style. Move the full text into    */
/*    the status area as a scrollable message block and show a        */
/*    truncated preview in bigtext.                                   */

(function () {
    'use strict';

    var maxPreviewLen = 60;

    function processTextDevices() {
        var cards = document.querySelectorAll(
            'table[id^="itemtable"] tbody tr'
        );
        for (var i = 0; i < cards.length; i++) {
            var tr = cards[i];
            if (tr.getAttribute('data-dz-text-done')) continue;

            var typeTd  = tr.querySelector('td#type');
            if (!typeTd) continue;
            var typeText = (typeTd.textContent || '').trim();
            if (!/\bText\b/i.test(typeText)) continue;

            var bigtext = tr.querySelector('td#bigtext');
            var status  = tr.querySelector('td#status');
            if (!bigtext || !status) continue;

            /* Extract and decode the bigtext cell content.
               Domoticz can double-escape HTML entities (&amp;nbsp; instead
               of &nbsp;, &lt;br&gt; instead of <br>).  One decode pass via
               a <textarea> (RCDATA: entities decoded, tags kept as text)
               normalises both cases so the content can be re-inserted as
               HTML and rendered naturally by the browser.  Styling (spans,
               min-width columns, images) from the device plugin is preserved
               this way; extracting plain text would lose the visual spacing
               built into the markup. */
            var rawHtml = bigtext.innerHTML || '';
            var tmp = document.createElement('textarea');
            tmp.innerHTML = rawHtml;
            var decoded = tmp.value;          /* entities decoded, tags intact */

            /* Parse the decoded HTML once into a temporary container.
               Moving parsed DOM nodes into msgDiv avoids a second innerHTML
               assignment and limits the innerHTML surface to one call on
               content already in the page's own trusted DOM. */
            var tmpDiv = document.createElement('div');
            /* Plugin/device text is untrusted: keep only simple formatting tags and
               class/title/safe-style attributes (see ngSanitizeHtml in core.js). */
            tmpDiv.innerHTML = window.ngSanitizeHtml(decoded);
            var plainText = (tmpDiv.textContent || tmpDiv.innerText || '').replace(/\s+/g, ' ').trim();
            if (!plainText) continue;

            tr.setAttribute('data-dz-text-done', '1');

            var itemBlock = tr.closest('.itemBlock');
            if (itemBlock) itemBlock.classList.add('dz-text-device');

            status.textContent = '';
            var msgDiv = document.createElement('div');
            msgDiv.className = 'dz-text-msg';
            /* Move already-parsed nodes — no second HTML re-parse. */
            while (tmpDiv.firstChild) {
                msgDiv.appendChild(tmpDiv.firstChild);
            }
            status.appendChild(msgDiv);

            if (plainText.length > maxPreviewLen) {
                bigtext.textContent = plainText.substring(0, maxPreviewLen) + '…';
            }
        }
    }

    /* Dynamic Dashboard device widgets: the hero value is a single nowrap
       line, so a long text sensor is cut off (issue #286). Flag long
       free-text values so the CSS can shrink them and wrap to two lines. */
    function processDashboardLongText() {
        var cells = document.querySelectorAll(
            '.grid-stack-item-content table[id^="itemtable"] td#bigtext'
        );
        for (var i = 0; i < cells.length; i++) {
            var td = cells[i];
            var txt = (td.textContent || '').replace(/\s+/g, ' ').trim();
            var tr = td.closest('tr');
            var typeTd = tr && tr.querySelector('td#type');
            var isText = typeTd ? /\bText\b/i.test(typeTd.textContent || '')
                                : /[A-Za-z]{3,}/.test(txt);
            var long = isText && txt.length > 18;
            if (long !== td.classList.contains('dz-bigtext-long')) {
                td.classList.toggle('dz-bigtext-long', long);
                if (long) td.setAttribute('title', txt);
            }
        }
    }

    window._dzExtraProcessors = window._dzExtraProcessors || [];
    window._dzExtraProcessors.push(processTextDevices);
    window._dzExtraProcessors.push(processDashboardLongText);

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', processTextDevices);
    } else {
        processTextDevices();
    }

    var _timer = null;
    var observer = new MutationObserver(function () {
        clearTimeout(_timer);
        _timer = setTimeout(processTextDevices, 250);
    });

    function startObserver() {
        var target = document.getElementById('dashcontent') ||
                     document.getElementById('main-content') ||
                     document.body;
        if (target) {
            observer.observe(target, { childList: true, subtree: true });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', startObserver);
    } else {
        startObserver();
    }
})();


/* -- Alert device card enhancement -------------------------------- */
/*    For "General, Alert" devices the bigtext contains a multi-line  */
/*    status message that looks oversized in the default hero-value   */
/*    style. Add a class to the itemBlock so CSS can restyle it.      */

(function () {
    'use strict';

    function processAlertDevices() {
        var cards = document.querySelectorAll(
            'table[id^="itemtable"] tr'
        );
        for (var i = 0; i < cards.length; i++) {
            var tr = cards[i];
            if (tr.getAttribute('data-dz-alert-done')) continue;

            var typeTd = tr.querySelector('td#type');
            if (!typeTd) continue;
            var typeText = (typeTd.textContent || '').trim();
            if (!/\bAlert\b/i.test(typeText)) continue;

            tr.setAttribute('data-dz-alert-done', '1');

            var itemBlock = tr.closest('.itemBlock');
            if (itemBlock) itemBlock.classList.add('dz-alert-device');
        }
    }

    window._dzExtraProcessors = window._dzExtraProcessors || [];
    window._dzExtraProcessors.push(processAlertDevices);

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', processAlertDevices);
    } else {
        processAlertDevices();
    }

    var _timer = null;
    var observer = new MutationObserver(function () {
        clearTimeout(_timer);
        _timer = setTimeout(processAlertDevices, 250);
    });

    function startObserver() {
        var target = document.getElementById('dashcontent') ||
                     document.getElementById('main-content') ||
                     document.body;
        if (target) {
            observer.observe(target, { childList: true, subtree: true });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', startObserver);
    } else {
        startObserver();
    }
})();


/* -- Format last-update timestamps + strip "Type:" prefix --------- */
/*    Runs after Angular renders each digest cycle.                   */

(function () {
    'use strict';

    /* Resolve locale: prefer Domoticz's own language setting ($.i18n from
       i18next 1.8.0), fall back to the browser's navigator.language.
       Domoticz uses plain ISO 639-1 codes ("nl", "de", "fr" …) which are
       valid BCP 47 tags and work directly with Intl APIs.               */
    function dzLocale() {
        try {
            var lng = $ && $.i18n && typeof $.i18n.lng === 'function' && $.i18n.lng();
            if (lng && lng !== 'cimode') return lng;
        } catch (e) { /* ignore */ }
        return navigator.language || undefined;
    }

    function formatTimestamp(raw) {
        var m = raw.match(/(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})/);
        if (!m) return null;

        var d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
        var now       = new Date();
        var today     = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        var yesterday = new Date(today.getTime() - 86400000);
        var cardDay   = new Date(d.getFullYear(), d.getMonth(), d.getDate());

        var locale = dzLocale();
        var time   = d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
        var rtf    = window.Intl && Intl.RelativeTimeFormat
                     ? new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
                     : null;

        if (cardDay.getTime() === today.getTime()) {
            return (rtf ? rtf.format(0, 'day') : 'today') + ' ' + time;
        }
        if (cardDay.getTime() === yesterday.getTime()) {
            return (rtf ? rtf.format(-1, 'day') : 'yesterday') + ' ' + time;
        }
        return d.toLocaleDateString(locale, { month: 'short', day: 'numeric' }) + ', ' + time;
    }

    /* Register with the icon-replacement burst so footer injection lands
       in the same batch as icon replacement, reducing layout reflows.  */
    window._dzExtraProcessors = window._dzExtraProcessors || [];
    window._dzExtraProcessors.push(processCards);

    function processCards() {
        /* Dashboard cards: div.item.itemBlock
           Temperature/weather tab views: .itemBlock (custom element) > div.item
           Guard with table[id^="itemtable"] to skip any non-card matches.  */
        var cards = document.querySelectorAll('div.item.itemBlock, .itemBlock > div.item');
        for (var i = 0; i < cards.length; i++) {
            var card = cards[i];

            /* Skip anything that isn't a real device card */
            if (!card.querySelector('table[id^="itemtable"]')) continue;

            var lu = card.querySelector('td#lastupdate');
            if (!lu) continue;

            /* Get or create the pinned footer div */
            var footer = card.querySelector('.dz-card-footer');
            if (!footer) {
                footer = document.createElement('div');
                footer.className = 'dz-card-footer';
                var luSpan = document.createElement('span');
                luSpan.className = 'dz-time';
                footer.appendChild(luSpan);
                card.appendChild(footer);
            }

            var luSpan = footer.querySelector('.dz-time');

            /* Update timestamp */
            if (lu) {
                var raw = (lu.textContent || '').trim();
                var tsM = raw.match(/(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})/);
                if (tsM) luSpan.dataset.ts = new Date(+tsM[1], +tsM[2]-1, +tsM[3], +tsM[4], +tsM[5]).getTime();
                var formatted = formatTimestamp(raw) || raw;
                if (luSpan.textContent !== formatted) luSpan.textContent = formatted;
            }
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', processCards);
    } else {
        processCards();
    }
// Ensure icons are replaced when switching tabs in dynamic dashboard widgets (handles ng-show/ng-hide/class changes)
document.addEventListener('DOMContentLoaded', function () {
    var tabObserver = new MutationObserver(function(mutations) {
        var needsUpdate = false;
        mutations.forEach(function(m) {
            if (m.type === 'attributes' && (m.attributeName === 'class' || m.attributeName === 'style')) {
                needsUpdate = true;
            }
        });
        if (needsUpdate) {
            if (window._dzScheduleBurst) window._dzScheduleBurst();
            processCards();
        }
    });
    function observeTabs() {
        var tabLists = document.querySelectorAll('.dd-favorites-tabs');
        tabLists.forEach(function(tabList) {
            tabObserver.observe(tabList, { attributes: true, subtree: true, attributeFilter: ['class', 'style'] });
        });
    }
    observeTabs();
    // Also re-observe if new tab lists are added dynamically
    // (rAF-debounced: the subtree callback fires on every DOM change)
    var _tabsRaf = 0;
    var bodyObserver = new MutationObserver(function() {
        if (_tabsRaf) return;
        _tabsRaf = requestAnimationFrame(function () { _tabsRaf = 0; observeTabs(); });
    });
    bodyObserver.observe(document.body, { childList: true, subtree: true });
});

    var _timer = null;
    var observer = new MutationObserver(function () {
        clearTimeout(_timer);
        _timer = setTimeout(processCards, 200);
    });

    function startObserver() {
        var target = document.getElementById('dashcontent') ||
                     document.getElementById('main-content') ||
                     document.body;
        if (target) observer.observe(target, { childList: true, subtree: true });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', startObserver);
    } else {
        startObserver();
    }
// Ensure icons are replaced when switching tabs in dynamic dashboard widgets (handles tab content visibility)
document.addEventListener('DOMContentLoaded', function () {
    function observeFavoritesTabContent() {
        var containers = document.querySelectorAll('.dd-favorites-main');
        containers.forEach(function(container) {
            if (container._dzTabContentObserved) return;
            var observer = new MutationObserver(function(mutations) {
                var needsUpdate = false;
                mutations.forEach(function(m) {
                    if (m.type === 'childList' || (m.type === 'attributes' && (m.attributeName === 'class' || m.attributeName === 'style'))) {
                        needsUpdate = true;
                    }
                });
                if (needsUpdate) {
                    if (window._dzScheduleBurst) window._dzScheduleBurst();
                    processCards();
                }
            });
            observer.observe(container, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
            container._dzTabContentObserved = true;
        });
    }
    observeFavoritesTabContent();
    // Re-observe if new tab content containers are added dynamically
    // (rAF-debounced: the subtree callback fires on every DOM change)
    var _contentRaf = 0;
    var bodyObserver = new MutationObserver(function() {
        if (_contentRaf) return;
        _contentRaf = requestAnimationFrame(function () { _contentRaf = 0; observeFavoritesTabContent(); });
    });
    bodyObserver.observe(document.body, { childList: true, subtree: true });
});
})();


/* ── Hold the icon frame to switch (#237) ─────────────────────────────
   Clicking a card icon does not always switch the device. dzLightWidget
   sends isDimmer() && isRGB() straight to ShowRGBWPopup, so a colour
   light — the one kind of device people own several of and switch most —
   can only be turned off by opening the picker and finding a preset.
   The card carried a small power button for that, which solved the
   colour lights and left every other card's icon meaning something
   different from its neighbour's.

   Holding the icon frame switches the device instead, on every card that
   has a plain on/off to give. Nothing is added to the card, the gesture
   is the same everywhere, and the click keeps doing what Domoticz
   intends — picker on a colour light, toggle on a plain switch.
   ──────────────────────────────────────────────────────────────────── */

(function () {
    'use strict';

    var HOLD_MS  = 480;   /* long enough not to fire on an impatient click */
    var MOVE_TOL = 10;    /* px of drift before the press reads as a drag  */

    /* Device Types whose widget is a switch at all. Everything else —
       Temperature, P1, General, Scene, Group — either has no on/off or
       renders its own pair of action buttons. Mirrors the list icons.js
       uses to decide the optimistic colour swap. */
    var SWITCH_TYPES = ['Light/Switch', 'Lighting 1', 'Lighting 2',
                        'Lighting 5', 'Lighting 6', 'Color Switch',
                        'Home Confort'];

    /* SwitchTypes where On and Off are both real commands. Deliberately
       narrow: a Push On Button only has one direction, a Selector's off
       is a level, a Door Lock inverts, blinds open and close rather than
       switch, and the sensors are read-only. Those all keep their click
       and get no hold. */
    var HOLD_SWITCHTYPES = ['On/Off', 'Dimmer'];

    /* dzLightWidget's own isActive(), not a match on 'On': Status is a
       localised, per-type string and a dimmer at 40% reads 'Set Level:
       40 %'. Getting this wrong sends the light the command it is
       already obeying. */
    var ACTIVE = ['On', 'Chime', 'Group On', 'All On', 'Panic', 'Mixed'];

    function isActive(d) {
        var s = d.Status || '';
        return ACTIVE.indexOf(s) >= 0 ||
               s.indexOf('Set ')      === 0 ||
               s.indexOf('NightMode') === 0 ||
               s.indexOf('Disco ')    === 0;
    }

    function enabled() {
        var s = window.dzNightglassSettings;
        /* Default on: the panel module publishes stored values a moment
           after load, and a gesture that misses the first cards would
           read as broken rather than as off. */
        return !s || s.get('longPressToggle') !== false;
    }

    function iconCell(node) {
        if (!node || !node.closest) return null;
        var td = node.closest('td#img, td#img1, td#img2, td#img3');
        return (td && td.closest('table[id^="itemtable"]')) ? td : null;
    }

    /* The command a hold on this cell should send, or null when the cell
       has no device or the device has no plain on/off. */
    function holdCommand(td) {
        var read = window._dzDeviceFromNode;
        var d = (typeof read === 'function') ? read(td) : null;
        if (!d || !d.idx) return null;
        if (SWITCH_TYPES.indexOf(d.Type) < 0) return null;
        if (HOLD_SWITCHTYPES.indexOf(d.SwitchType) < 0) return null;
        return { device: d, cmd: isActive(d) ? 'Off' : 'On' };
    }

    /* Paint the new state before the round trip. Same attribute and
       colours icons.js writes on a direct-toggle click, so the cell tint
       and the state flash follow from it exactly as they would have. */
    function showPending(td, cmd) {
        var icon = td.querySelector('i[data-dz-color-on]');
        if (!icon) return;
        var on = cmd === 'On';
        icon.setAttribute('data-dz-state', on ? 'on' : 'off');
        var c = icon.getAttribute(on ? 'data-dz-color-on' : 'data-dz-color-off');
        if (c) icon.style.color = c;
    }

    var press   = null;   /* the hold in flight */
    var swallow = null;   /* { td, at } — the click a fired hold still owes */

    function clearHold(td) {
        td.classList.remove('dz-hold');
        td.style.removeProperty('--dz-hold-ms');
    }

    function fire() {
        if (!press) return;
        var p = press;
        p.fired = true;

        var target = holdCommand(p.td);
        clearHold(p.td);
        if (!target || typeof window.SwitchLight !== 'function') return;

        p.td.classList.add('dz-hold-fired');
        setTimeout(function () { p.td.classList.remove('dz-hold-fired'); }, 450);

        /* On a phone the screen is under the finger, so the confirmation
           has to be something other than a pixel. Ignored where the API
           is absent or the device has no motor. */
        if (navigator.vibrate) { try { navigator.vibrate(18); } catch (e) {} }

        showPending(p.td, target.cmd);
        window.ngLog('[Cards]', 'hold to switch:', target.device.Name || target.device.idx,
                     '→', target.cmd);
        /* SwitchLight, not a direct API call: it is what carries the
           permission check and the password prompt on a protected
           device. */
        window.SwitchLight(target.device.idx, target.cmd, !!target.device.Protected);
    }

    function cancel() {
        if (!press) return;
        clearTimeout(press.timer);
        clearHold(press.td);
        press = null;
    }

    document.addEventListener('pointerdown', function (e) {
        cancel();
        /* Any click a previous hold was owed has already been and gone by
           now — a press always dispatches its click before the next one
           starts. Dropping it here means a hold whose click never arrived
           cannot sit around and eat a later, unrelated one. */
        swallow = null;
        if (e.button > 0) return;              /* right / middle button */
        if (!enabled()) return;

        var td = iconCell(e.target);
        if (!td) return;
        /* Resolved up front so a device with nothing to switch shows no
           fill — the cue only appears where the hold will do something. */
        if (!holdCommand(td)) return;

        press = { td: td, x: e.clientX, y: e.clientY, fired: false, timer: null };
        td.style.setProperty('--dz-hold-ms', HOLD_MS + 'ms');
        td.classList.add('dz-hold');
        press.timer = setTimeout(fire, HOLD_MS);
    }, true);

    document.addEventListener('pointermove', function (e) {
        if (!press || press.fired) return;
        if (Math.abs(e.clientX - press.x) > MOVE_TOL ||
            Math.abs(e.clientY - press.y) > MOVE_TOL) cancel();
    }, true);

    document.addEventListener('pointerup', function () {
        if (press && press.fired) swallow = { td: press.td, at: Date.now() };
        cancel();
    }, true);

    /* A cancelled pointer (a scroll took over, the page lost the finger)
       leaves no click behind, so nothing is owed. */
    document.addEventListener('pointercancel', cancel, true);

    /* Releasing a hold still produces a click, and Domoticz's handler sits
       on it — it would open the picker over the light that just switched,
       or toggle a plain switch straight back. Capture phase, so the event
       is stopped before it can reach the icon at all. Matched on both the
       cell and a deadline: a swallow left over from a click that never
       arrived must not eat an unrelated one later. */
    document.addEventListener('click', function (e) {
        if (!swallow) return;
        if (Date.now() - swallow.at > 1000) { swallow = null; return; }
        if (!swallow.td.contains(e.target)) return;
        swallow = null;
        e.preventDefault();
        e.stopPropagation();
    }, true);

    /* Touch platforms answer a long press with the selection callout. The
       CSS turns it off; this covers the desktop right-click that would
       otherwise abandon a hold halfway through. */
    document.addEventListener('contextmenu', function (e) {
        if (press && press.td.contains(e.target)) e.preventDefault();
    }, true);
})();


(function () {
    'use strict';
    /* Map moon phase slugs → FA icon + optional extra CSS class.
       Northern-hemisphere convention:
         waxing = right outer edge lit  → fa-moon flipped via dz-moon-waxing
         waning = left outer edge lit   → fa-moon as-is
       In Domoticz/FA rendering here, fa-circle-half-stroke needs flipping for first quarter. */
    var moonPhaseMap = {
        'new':             { icon: 'fa-circle',             cls: 'dz-moon-new'    },
        'waxing-crescent': { icon: 'fa-moon',               cls: 'dz-moon-waxing' },
        'first-quarter':   { icon: 'fa-circle-half-stroke', cls: 'dz-moon-waxing' },
        'waxing-gibbous':  { icon: 'fa-moon',               cls: 'dz-moon-waxing' },
        'full':            { icon: 'fa-circle',             cls: ''               },
        'waning-gibbous':  { icon: 'fa-moon',               cls: ''               },
        'last-quarter':    { icon: 'fa-circle-half-stroke', cls: ''               },
        'waning-crescent': { icon: 'fa-moon',               cls: ''               },
    };

    function replaceMoonImages() {
        var imgs = document.querySelectorAll('.dd-moon-image img');
        imgs.forEach(function (img) {
            if (img.classList.contains('dz-moon-replaced')) return;
            var src = img.getAttribute('src') || '';
            var alt = (img.getAttribute('alt') || '').toLowerCase();
            var phase = null;
            var match = src.match(/moon-([a-z-]+)\.png/i);
            if (match) phase = match[1];
            else if (alt) phase = alt.replace(/ /g, '-');
            var entry = moonPhaseMap[phase] || { icon: 'fa-moon', cls: '' };
            var i = document.createElement('i');
            i.className = 'fa-solid ' + entry.icon + ' dz-moon-fa' + (entry.cls ? ' ' + entry.cls : '');
            i.title = img.alt || phase || 'Moon';
            img.style.display = 'none';
            img.classList.add('dz-moon-replaced');
            img.parentNode.insertBefore(i, img);
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', replaceMoonImages);
    } else {
        replaceMoonImages();
    }
    window.addEventListener('hashchange', replaceMoonImages);
    window._dzExtraProcessors = window._dzExtraProcessors || [];
    window._dzExtraProcessors.push(replaceMoonImages);
})();


/* ══════════════════════════════════════════════════════════════════
   MIND-BLOWING FEATURES
   ══════════════════════════════════════════════════════════════════ */


/* ── Features: 3D Tilt · Temperature Accent · Ambient Glow · Staleness · Flash observer ── */
(function () {
    'use strict';

    /* ── 3D Card Tilt (Feature 3) ─────────────────────────────────── */
    var TILT_MAX = 3; // degrees
    /* Live query (not cached): the OS preference can change while the page is open. */
    function reducedMotion() {
        try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
        catch (e) { return false; }
    }

    function applyTilt(card) {
        if (card._dzTiltAttached) return;
        card._dzTiltAttached = true;
        card.classList.add('dz-tilt-enabled');
        card.addEventListener('mousemove', function (e) {
            if (reducedMotion()) { if (card.style.transform) card.style.transform = ''; return; }
            /* Over the options chips / buttons / sliders the card holds flat at the
               hover lift.  Rotating the card under a pointer that is sitting on a
               ~20px chip moves the chip out from under it (hover flicker on its
               1px border) and re-rasterises the protruding options row at a new
               sub-pixel offset on every mousemove (hairline seams). */
            var t = e.target;
            if (t && t.closest && t.closest('td.options, .btn, .btnsmall, .btnsmall-sel, .btnstyle, .btnstyle3, .ui-slider, .ui-selectmenu-button, select, input')) {
                card.style.transform = 'translateY(-1px)';
                return;
            }
            var rect = card.getBoundingClientRect();
            var cx = rect.left + rect.width / 2;
            var cy = rect.top + rect.height / 2;
            var dx = (e.clientX - cx) / (rect.width / 2);
            var dy = (e.clientY - cy) / (rect.height / 2);
            var rx = (-dy * TILT_MAX).toFixed(1);
            var ry = ( dx * TILT_MAX).toFixed(1);
            card.style.transform = 'perspective(700px) rotateX(' + rx + 'deg) rotateY(' + ry + 'deg)';
        });
        card.addEventListener('mouseleave', function () {
            card.style.transform = '';
        });
    }

    /* ── Temperature-Reactive Card Accent (Feature 4) ─────────────── */
    var TEMP_ACCENT = [
        [  0, '#29b6f6'], //  ≤ 0 °C — ice blue
        [  5, '#29b6f6'], //  ≤ 5   — cold
        [ 10, '#4dd0e1'], //  ≤ 10  — cool
        [ 15, '#66bb6a'], //  ≤ 15  — mild
        [ 20, '#4caf7d'], //  ≤ 20  — comfortable
        [ 25, '#ffa726'], //  ≤ 25  — warm
        [ 30, '#ff7043'], //  ≤ 30  — hot
        [999, '#e05555']  //  > 30  — very hot
    ];

    function tempToAccentColor(c) {
        for (var i = 0; i < TEMP_ACCENT.length; i++) {
            if (c <= TEMP_ACCENT[i][0]) return TEMP_ACCENT[i][1];
        }
        return '#e05555';
    }

    function parseCelsius(text) {
        // Match "21.5 °C", "21.5°C", "21.5 C", "21.5 °F", "21.5 F" etc.
        var m = text.match(/([-\d.]+)\s*°?\s*([CF])\b/i);
        if (!m) return null;
        var v = parseFloat(m[1]);
        if (m[2].toUpperCase() === 'F') v = (v - 32) * 5 / 9;
        return v;
    }

    /* ── UV / Rain / Wind / Visibility accent colors ─────────────── */

    // UV index (WHO scale 0–11+)
    var UV_ACCENT = [
        [ 2, '#4caf7d'], // low
        [ 5, '#f0a832'], // moderate
        [ 7, '#ff7043'], // high
        [10, '#e05555'], // very high
        [99, '#9c27b0']  // extreme
    ];

    // Rain (mm — daily accumulation or current rate)
    var RAIN_ACCENT = [
        [  0, '#555770'], // dry
        [  2, '#64b5f6'], // light
        [ 10, '#1e88e5'], // moderate
        [ 25, '#1565c0'], // heavy
        [999, '#0d47a1']  // very heavy
    ];

    // Wind speed (m/s)
    var WIND_ACCENT = [
        [  1, '#b0b3c6'], // calm
        [  3, '#4caf7d'], // light breeze
        [  8, '#f0a832'], // moderate
        [ 14, '#ff7043'], // strong
        [999, '#e05555']  // storm
    ];

    // Visibility (km)
    var VIS_ACCENT = [
        [  1, '#e05555'], // very poor
        [  2, '#ff7043'], // poor
        [  5, '#f0a832'], // moderate
        [ 10, '#4e9af1'], // good
        [999, '#4caf7d']  // excellent
    ];

    // Humidity (% relative) — anchors every 10% so the accent shifts gradually:
    // parched→red, comfortable→green (~40%), then eases through teal to blue as it
    // gets humid.  interpAccent() blends smoothly between these stops (issue #215).
    var HUMIDITY_ACCENT = [
        [  0, '#e05555'], // parched — red
        [ 10, '#ec6f3a'], // very dry — red-orange
        [ 20, '#f0a832'], // dry — amber
        [ 30, '#a9c34a'], // getting comfortable — yellow-green
        [ 40, '#4caf7d'], // comfortable — green
        [ 50, '#43b291'], // ideal — green-teal
        [ 60, '#3ab3b3'], // slightly humid — teal
        [ 70, '#33a9d6'], // humid — cyan
        [ 80, '#2ea6ee'], // very humid — light blue
        [ 90, '#29b6f6'], // saturated — blue
        [100, '#1e88e5']  // condensing — deep blue
    ];

    // CO2 (ppm) — fresh→green, rising→amber, stuffy→orange, poor→red.
    var CO2_ACCENT = [
        [ 400, '#4caf7d'], // fresh outdoor air
        [1000, '#f0a832'], // acceptable ceiling
        [1500, '#ff7043'], // drowsy / stuffy
        [2000, '#e05555']  // poor — ventilate
    ];

    function accentFromScale(scale, value) {
        for (var i = 0; i < scale.length; i++) {
            if (value <= scale[i][0]) return scale[i][1];
        }
        return scale[scale.length - 1][1];
    }

    // Smoothly interpolate a color from ascending [threshold, hex] anchors.
    // Values at/below the first anchor and at/above the last clamp to the end
    // colors; in between, blend linearly between the two surrounding anchors.
    // (lerpColor is a hoisted function declaration defined further down.)
    function interpAccent(anchors, value) {
        if (value <= anchors[0][0]) return anchors[0][1];
        var last = anchors[anchors.length - 1];
        if (value >= last[0]) return last[1];
        for (var i = 0; i < anchors.length - 1; i++) {
            var a = anchors[i], b = anchors[i + 1];
            if (value >= a[0] && value <= b[0]) {
                var t = (b[0] - a[0]) > 0 ? (value - a[0]) / (b[0] - a[0]) : 0;
                return lerpColor(a[1], b[1], t);
            }
        }
        return last[1];
    }

    function firstNumber(text) {
        var m = text.match(/([\d.]+)/);
        return m ? parseFloat(m[1]) : null;
    }

    // Convert wind speed to m/s regardless of unit
    function parseWindMs(text) {
        var m;
        m = text.match(/([\d.]+)\s*km\/h/i);
        if (m) return parseFloat(m[1]) / 3.6;
        m = text.match(/([\d.]+)\s*mph/i);
        if (m) return parseFloat(m[1]) * 0.447;
        m = text.match(/([\d.]+)\s*Bft/i);
        if (m) return parseFloat(m[1]); // Beaufort ≈ m/s close enough for color scale
        m = text.match(/([\d.]+)\s*m\/s/i);
        if (m) return parseFloat(m[1]);
        return null;
    }

    // Parse visibility, normalise to km
    function parseVisKm(text) {
        var m;
        m = text.match(/([\d.]+)\s*km/i);
        if (m) return parseFloat(m[1]);
        m = text.match(/([\d.]+)\s*m\b/i); // metres, not m/s
        if (m) return parseFloat(m[1]) / 1000;
        return null;
    }

    /* ── Bar-range accent: read configured ranges from Angular scope ── */

    function hexToRgbArr(hex) {
        if (!hex || hex[0] !== '#') return null;
        var n = parseInt(hex.slice(1), 16);
        if (isNaN(n)) return null;
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }

    function rgbArrToHex(rgb) {
        return '#' + ((1 << 24) | (rgb[0] << 16) | (rgb[1] << 8) | rgb[2]).toString(16).slice(1);
    }

    function lerpColor(c1, c2, t) {
        var a = hexToRgbArr(c1), b = hexToRgbArr(c2);
        if (!a || !b) return c1;
        return rgbArrToHex([
            Math.round(a[0] + (b[0] - a[0]) * t),
            Math.round(a[1] + (b[1] - a[1]) * t),
            Math.round(a[2] + (b[2] - a[2]) * t)
        ]);
    }

    function hexToRgba(hex, alpha) {
        var rgb = hexToRgbArr(hex);
        if (!rgb) return hex;
        return 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + alpha + ')';
    }

    function resolveBarRangeGradient(card) {
        if (!window.angular) return null;
        var lastupdate = card.querySelector('td#lastupdate');
        if (!lastupdate) return null;
        var dzBarEl = lastupdate.querySelector('dz-bar');
        if (!dzBarEl) return null;
        try {
            var scope = angular.element(dzBarEl).isolateScope();
            if (!scope) return null;
            var ranges = scope.ranges;
            var val    = parseFloat(scope.value);
            if (!Array.isArray(ranges) || !ranges.length || isNaN(val)) return null;

            var sorted = ranges.map(function (r) {
                return { from: parseFloat(r.from), to: parseFloat(r.to), color: r.color };
            }).filter(function (r) { return !isNaN(r.from) && !isNaN(r.to) && r.color; });
            if (!sorted.length) return null;

            sorted.sort(function (a, b) { return Math.min(a.from, a.to) - Math.min(b.from, b.to); });

            // Compute the full span across all ranges
            var globalMin = Math.min(sorted[0].from, sorted[0].to);
            var globalMax = Math.max(sorted[sorted.length - 1].from, sorted[sorted.length - 1].to);
            var span = globalMax - globalMin;
            if (span <= 0) return null;

            // Check if range spans zero (negative to positive)
            var spansZero = globalMin < 0 && globalMax > 0;
            var zeroPct = spansZero ? ((0 - globalMin) / span) * 100 : 0;

            // Build gradient stops: full opacity up to current value, low opacity beyond
            var valPct = Math.max(0, Math.min(100, ((val - globalMin) / span) * 100));
            var ACTIVE_ALPHA = 1;
            var FADED_ALPHA  = 0.25;
            var BLEND_HALF   = 2.0; // % on each side of a range boundary to blend across
            var stops = [];
            for (var i = 0; i < sorted.length; i++) {
                var lo = Math.min(sorted[i].from, sorted[i].to);
                var hi = Math.max(sorted[i].from, sorted[i].to);
                var pctStart = ((lo - globalMin) / span) * 100;
                var pctEnd   = ((hi - globalMin) / span) * 100;
                var col = sorted[i].color;
                // Shrink each range inward at boundaries shared with adjacent ranges so
                // CSS interpolates across the gap — producing a smooth color blend.
                var adjStart = pctStart + (i > 0 ? BLEND_HALF : 0);
                var adjEnd   = pctEnd   - (i < sorted.length - 1 ? BLEND_HALF : 0);

                // When range spans zero, draw from center (zero point) outward
                if (spansZero) {
                    // Special handling for ranges that cross zero
                    if (pctStart < zeroPct && pctEnd > zeroPct) {
                        // Range crosses zero - ensure colors meet exactly at zero point
                        var negAlpha = val < 0 ? ACTIVE_ALPHA : FADED_ALPHA;
                        var posAlpha = val >= 0 ? ACTIVE_ALPHA : FADED_ALPHA;

                        stops.push(hexToRgba(col, negAlpha) + ' ' + adjStart.toFixed(1) + '%');
                        stops.push(hexToRgba(col, negAlpha) + ' ' + zeroPct.toFixed(1) + '%');
                        stops.push(hexToRgba(col, posAlpha) + ' ' + zeroPct.toFixed(1) + '%');
                        stops.push(hexToRgba(col, posAlpha) + ' ' + adjEnd.toFixed(1) + '%');
                    } else if (pctEnd <= zeroPct) {
                        // Negative range: active from zero towards negative value
                        // Active if: val < 0 AND this range is between val and zero
                        var isInActiveZone = val < 0 && valPct <= zeroPct && valPct >= pctStart;
                        if (isInActiveZone) {
                            // Partially active: from valPct to zero
                            stops.push(hexToRgba(col, FADED_ALPHA) + ' ' + adjStart.toFixed(1) + '%');
                            stops.push(hexToRgba(col, FADED_ALPHA) + ' ' + valPct.toFixed(1) + '%');
                            stops.push(hexToRgba(col, ACTIVE_ALPHA) + ' ' + valPct.toFixed(1) + '%');
                            stops.push(hexToRgba(col, ACTIVE_ALPHA) + ' ' + (i < sorted.length - 1 ? zeroPct : adjEnd).toFixed(1) + '%');
                        } else {
                            // Fully faded or fully active
                            var alpha = (val < 0 && valPct < pctStart) ? ACTIVE_ALPHA : FADED_ALPHA;
                            stops.push(hexToRgba(col, alpha) + ' ' + adjStart.toFixed(1) + '%');
                            stops.push(hexToRgba(col, alpha) + ' ' + (i < sorted.length - 1 ? zeroPct : adjEnd).toFixed(1) + '%');
                        }
                    } else if (pctStart >= zeroPct) {
                        // Positive range: active from zero towards positive value
                        // Active if: val >= 0 AND this range is between zero and val
                        var isInActiveZone = val >= 0 && valPct >= zeroPct && valPct >= pctStart;
                        if (isInActiveZone && valPct <= pctEnd) {
                            // Partially active: from zero to valPct
                            stops.push(hexToRgba(col, ACTIVE_ALPHA) + ' ' + (i > 0 ? zeroPct : adjStart).toFixed(1) + '%');
                            stops.push(hexToRgba(col, ACTIVE_ALPHA) + ' ' + valPct.toFixed(1) + '%');
                            stops.push(hexToRgba(col, FADED_ALPHA) + ' ' + valPct.toFixed(1) + '%');
                            stops.push(hexToRgba(col, FADED_ALPHA) + ' ' + adjEnd.toFixed(1) + '%');
                        } else {
                            // Fully active or fully faded
                            var alpha = (val >= 0 && valPct > pctEnd) ? ACTIVE_ALPHA : FADED_ALPHA;
                            stops.push(hexToRgba(col, alpha) + ' ' + (i > 0 ? zeroPct : adjStart).toFixed(1) + '%');
                            stops.push(hexToRgba(col, alpha) + ' ' + adjEnd.toFixed(1) + '%');
                        }
                    }
                } else {
                    // Original logic for ranges that don't span zero
                    if (pctEnd <= valPct) {
                        stops.push(hexToRgba(col, ACTIVE_ALPHA) + ' ' + adjStart.toFixed(1) + '%');
                        stops.push(hexToRgba(col, ACTIVE_ALPHA) + ' ' + adjEnd.toFixed(1) + '%');
                    } else if (pctStart >= valPct) {
                        stops.push(hexToRgba(col, FADED_ALPHA) + ' ' + adjStart.toFixed(1) + '%');
                        stops.push(hexToRgba(col, FADED_ALPHA) + ' ' + adjEnd.toFixed(1) + '%');
                    } else {
                        var clampedStart = Math.min(adjStart, valPct);
                        var clampedEnd   = Math.max(adjEnd,   valPct);
                        stops.push(hexToRgba(col, ACTIVE_ALPHA) + ' ' + clampedStart.toFixed(1) + '%');
                        stops.push(hexToRgba(col, ACTIVE_ALPHA) + ' ' + valPct.toFixed(1) + '%');
                        stops.push(hexToRgba(col, FADED_ALPHA)  + ' ' + valPct.toFixed(1) + '%');
                        stops.push(hexToRgba(col, FADED_ALPHA)  + ' ' + clampedEnd.toFixed(1) + '%');
                    }
                }
            }
            var gradient = 'linear-gradient(to right, ' + stops.join(', ') + ')';

            // Interpolated color at current value for the accent fallback
            var color = sorted[0].color;
            for (var j = 0; j < sorted.length; j++) {
                var rLo = Math.min(sorted[j].from, sorted[j].to);
                var rHi = Math.max(sorted[j].from, sorted[j].to);
                if (val >= rLo && val <= rHi) {
                    var t = (rHi - rLo) > 0 ? (val - rLo) / (rHi - rLo) : 0.5;
                    var next = (j + 1 < sorted.length) ? sorted[j + 1].color : null;
                    color = next ? lerpColor(sorted[j].color, next, t) : sorted[j].color;
                    break;
                }
            }

            return { gradient: gradient, color: color, valPct: valPct, zeroPct: zeroPct, spansZero: spansZero };
        } catch (e) {
            return null;
        }
    }

    function resolveBarRangeColor(card) {
        if (!window.angular) return null;
        var lastupdate = card.querySelector('td#lastupdate');
        if (!lastupdate) return null;
        var dzBarEl = lastupdate.querySelector('dz-bar');
        if (!dzBarEl) return null;
        try {
            var scope = angular.element(dzBarEl).isolateScope();
            if (!scope) return null;
            var ranges = scope.ranges;
            var val    = parseFloat(scope.value);
            if (!Array.isArray(ranges) || !ranges.length || isNaN(val)) return null;

            var sorted = ranges.map(function (r) {
                return { from: parseFloat(r.from), to: parseFloat(r.to), color: r.color };
            }).filter(function (r) { return !isNaN(r.from) && !isNaN(r.to) && r.color; });
            if (!sorted.length) return null;

            sorted.sort(function (a, b) { return Math.min(a.from, a.to) - Math.min(b.from, b.to); });

            for (var i = 0; i < sorted.length; i++) {
                var lo = Math.min(sorted[i].from, sorted[i].to);
                var hi = Math.max(sorted[i].from, sorted[i].to);
                if (val >= lo && val <= hi) {
                    var t = (hi - lo) > 0 ? (val - lo) / (hi - lo) : 0.5;
                    var next = (i + 1 < sorted.length) ? sorted[i + 1].color : null;
                    var prev = (i - 1 >= 0) ? sorted[i - 1].color : null;
                    if (next) return lerpColor(sorted[i].color, next, t);
                    if (prev) return lerpColor(prev, sorted[i].color, t);
                    return sorted[i].color;
                }
            }

            var firstLo = Math.min(sorted[0].from, sorted[0].to);
            if (val < firstLo) return sorted[0].color;
            return sorted[sorted.length - 1].color;
        } catch (e) {
            return null;
        }
    }

    /* Resolve the actual Domoticz device object bound to a card's Angular
       scope (Type / SubType / Humidity / Data). Mirrors icons.js's
       getDeviceFromIcon: walk up from an inner widget node until a scope
       exposes the device. Lets the accent key off real device semantics
       instead of the (user-configurable) icon glyph — issue #215. */
    function getCardDevice(card) {
        if (!window.angular) return null;
        var node = card.querySelector('dz-bar, .js-sensor-bar, i.dz-fa-device') || card;
        var guard = 0;
        while (node && node !== document.body && guard++ < 16) {
            try {
                var scope = angular.element(node).scope();
                if (scope) {
                    var d = (scope.ctrl && scope.ctrl.device) ||
                             scope.device || scope.item || scope.widget;
                    if (d && d.Type !== undefined) return d;
                }
            } catch (e) {}
            node = node.parentElement;
        }
        return null;
    }

    /* CO (carbon-monoxide) sensors also report ppm but are dangerous at far
       lower levels, so they must never read as "green/safe" on the CO2 scale.
       Skip anything whose name or subtype looks like carbon monoxide. */
    function looksLikeCOName(nameText, subType) {
        var re = /(^|[^a-z0-9])co([^a-z0-9]|$)|monoxide/i;
        return re.test(nameText || '') || re.test(subType || '');
    }

    function resolveAccentColor(btText, iconCls, nameText, dev) {
        // Temperature
        var c = parseCelsius(btText);
        if (c === null && /fa-temperature|fa-thermometer/.test(iconCls)) {
            var nm = btText.match(/([-\d.]+)/);
            if (nm) c = parseFloat(nm[1]);
        }
        if (c !== null && !isNaN(c)) return tempToAccentColor(c);

        // ── Device-aware humidity & air-quality detection (issue #215) ──
        // Key off the real device semantics from Angular, so the accent works
        // regardless of which icon the user picked. A CO2 sensor using the
        // "AirMeasure" image (→ fa-lungs) or a humidity sensor using "Soil"
        // (→ fa-seedling) used to never colour because the branches below only
        // matched fa-droplet / fa-cloud. Pure "Humidity" type only — combined
        // Temp+Humidity devices show temperature as the hero and are handled
        // by the temperature branch above.
        if (dev) {
            if (dev.Type === 'Humidity') {
                var hv = (typeof dev.Humidity === 'number') ? dev.Humidity : firstNumber(btText);
                if (hv !== null) return interpAccent(HUMIDITY_ACCENT, hv);
            }
            if (dev.Type === 'Air Quality' && !looksLikeCOName(nameText, dev.SubType)) {
                var ppmV = firstNumber(String(dev.Data != null ? dev.Data : btText));
                if (ppmV !== null) return interpAccent(CO2_ACCENT, ppmV);
            }
        }

        // Humidity (% relative) — text/icon fallback for when the device object
        // isn't reachable. Matches fa-droplet AND the moisture variant
        // fa-hand-holding-droplet, or a value that spells out "Humidity". The
        // "%" unit keeps us clear of Rain (mm); must precede the Rain branch.
        if ((/fa-droplet|fa-hand-holding-droplet/.test(iconCls) || /humidit/i.test(btText)) && /%/.test(btText)) {
            var h = firstNumber(btText);
            if (h !== null) return interpAccent(HUMIDITY_ACCENT, h);
        }

        // UV (fa-sun shared with lux — use value range to distinguish: UV 0–12, lux can be 0–100000)
        if (/fa-sun/.test(iconCls)) {
            var n = firstNumber(btText);
            if (n !== null && n <= 15) return accentFromScale(UV_ACCENT, n);
        }

        // Rain
        if (/fa-cloud-showers|fa-cloud-rain|fa-droplet/.test(iconCls)) {
            var n = firstNumber(btText);
            if (n !== null) return accentFromScale(RAIN_ACCENT, n);
        }

        // CO2 (ppm) — icon-independent: any value carrying the ppm unit (covers
        // AirMeasure→fa-lungs, fa-smog, etc.), plus the legacy plain fa-cloud
        // glyph.  fresh→green … poor→red.  Skip CO (carbon-monoxide) sensors.
        if (/\bppm\b/i.test(btText) || /fa-cloud(?![\w-])/.test(iconCls)) {
            var co2 = firstNumber(btText);
            if (co2 !== null && !looksLikeCOName(nameText, null)) return interpAccent(CO2_ACCENT, co2);
        }

        // Wind
        if (/fa-wind/.test(iconCls)) {
            var ms = parseWindMs(btText);
            if (ms === null) ms = firstNumber(btText); // fallback bare number
            if (ms !== null) return accentFromScale(WIND_ACCENT, ms);
        }

        // Visibility
        if (/fa-eye/.test(iconCls)) {
            var km = parseVisKm(btText);
            if (km === null) km = firstNumber(btText);
            if (km !== null) return accentFromScale(VIS_ACCENT, km);
        }

        return null;
    }

    /* ── Staleness Indicator (Feature 9) ─────────────────────────── */
    var DEFAULT_STALE_HOURS = 24;

    /* Threshold comes from the attentionStaleHours setting (default 24h) so the
       card dimming and the Attention Center panel always agree. */
    function staleMs() {
        var h = DEFAULT_STALE_HOURS;
        try {
            var v = parseFloat(window.dzNightglassSettings &&
                               window.dzNightglassSettings.get('attentionStaleHours'));
            if (v > 0) h = v;
        } catch (e) {}
        return h * 60 * 60 * 1000;
    }

    /* Shared predicate: is this Date/epoch older than the stale threshold?
       A missing/invalid date counts as stale, as on the cards. */
    window.ngIsStale = function (date) {
        var t = date instanceof Date ? date.getTime() : +date;
        if (!t || isNaN(t)) return true;
        return (Date.now() - t) >= staleMs();
    };

    function parseFooterDate(span) {
        /* Prefer the machine-readable epoch stored by processCards */
        var ts = span && span.dataset && span.dataset.ts;
        if (ts) return new Date(+ts);
        return null; // no data-ts → stale
    }

    function updateStaleness(card) {
        var span = card.querySelector('.dz-time');
        if (!span) return;
        var date = parseFooterDate(span);
        if (date && !window.ngIsStale(date)) {
            card.classList.remove('dz-stale');
        } else {
            var nameEl = card.querySelector('td#name');
            window.ngLog('[Cards]', 'stale:', nameEl ? nameEl.textContent.trim() : card.id);
            card.classList.add('dz-stale');
        }
    }

    /* ── Main enhancement loop ───────────────────────────────────── */
    function enhanceCards() {
        var cards = document.querySelectorAll('div.item.itemBlock, .itemBlock > div.item');
        window.ngLog('[Cards]', 'enhanceCards: processing', cards.length, 'cards');
        for (var i = 0; i < cards.length; i++) {
            var card = cards[i];
            if (!card.querySelector('table[id^="itemtable"]')) continue;

            applyTilt(card);
            updateStaleness(card);

            var bigtext = card.querySelector('td#bigtext');
            if (bigtext) {
                // Bar ranges (user-configured) take priority; fall back to our sensor-based color
                var rangeResult = resolveBarRangeGradient(card);
                if (rangeResult) {
                    card.classList.add('dz-temp-accent', 'dz-range-gradient');
                    card.style.setProperty('--dz-range-gradient', rangeResult.gradient);
                    card.style.setProperty('--dz-temp-accent', rangeResult.color);
                    card.style.setProperty('--dz-range-val-pct', rangeResult.valPct.toFixed(1) + '%');

                    // Add/remove zero indicator as a real DOM element
                    var existingZeroIndicator = card.querySelector('.dz-zero-indicator');
                    if (rangeResult.spansZero) {
                        if (!existingZeroIndicator) {
                            var zeroIndicator = document.createElement('span');
                            zeroIndicator.className = 'dz-zero-indicator';
                            card.appendChild(zeroIndicator);
                        }
                        card.style.setProperty('--dz-range-zero-pct', rangeResult.zeroPct.toFixed(1) + '%');
                    } else {
                        if (existingZeroIndicator) {
                            existingZeroIndicator.remove();
                        }
                    }

                    var rangeIcon = card.querySelector('i.dz-fa-device');
                    if (rangeIcon) rangeIcon.style.color = rangeResult.color;
                } else {
                    card.classList.remove('dz-range-gradient');
                    var accentColor = resolveBarRangeColor(card);
                    var accentIcon = card.querySelector('i.dz-fa-device');
                    if (!accentColor) {
                        var btText = bigtext.textContent || '';
                        var accentCls  = accentIcon ? (accentIcon.className || '') : '';
                        var nameEl2 = card.querySelector('td#name');
                        var nameText = nameEl2 ? (nameEl2.textContent || '') : '';
                        var dev = getCardDevice(card);
                        accentColor = resolveAccentColor(btText, accentCls, nameText, dev);
                    }
                    if (accentColor) {
                        card.classList.add('dz-temp-accent');
                        card.style.setProperty('--dz-temp-accent', accentColor);
                        if (accentIcon) accentIcon.style.color = accentColor;
                    }
                }
            }

        }
    }

    /* ── State-Change Flash (Feature 2) ──────────────────────────── */
    (function () {
        /* Single observer on document.body watching the data-dz-state attribute
           across all descendants. This avoids the previous pattern of calling
           stateObs.observe(icon) on every individual <i> element — which
           accumulated thousands of zombie references over time as icons were
           replaced on navigation, degrading performance the longer the page
           stayed open. */
        var stateObs = new MutationObserver(function (mutations) {
            mutations.forEach(function (m) {
                if (m.attributeName !== 'data-dz-state') return;
                /* First appearance of the attribute is not a state *change*.
                   PNG-era icons were built detached and inserted with
                   data-dz-state already set, so this observer only ever saw
                   real transitions. Native glyphs are already in the document
                   when the adapter tags them, so without this guard every card
                   would flash once on load and on every SPA navigation. */
                if (m.oldValue === null) return;
                var icon = m.target;
                var newState = icon.getAttribute('data-dz-state');
                // Walk up to card (desktop: .item.itemBlock; mobile: <tr id="...">)
                var el = icon;
                var card = null;
                while (el && el !== document.body) {
                    if (el.classList && el.classList.contains('item') && el.classList.contains('itemBlock')) {
                        card = el; break;
                    }
                    if (el.tagName === 'TR' && el.id && el.closest && el.closest('.dashboardMobile')) {
                        card = el; break;
                    }
                    el = el.parentElement;
                }
                if (!card) return;

                /* A dialog is covering the cards. Flashing one behind a blurred
                   backdrop is not just invisible — backdrop-filter re-samples
                   what it covers every frame, so the blur itself shimmers. The
                   flash is dropped rather than deferred: it announces a change
                   as it happens, and replaying it on close would announce one
                   that already went by. */
                if (window.ngDialogOpen && window.ngDialogOpen()) return;

                var nameEl = card.querySelector('td#name');
                window.ngLog('[Cards]', 'state flash:', nameEl ? nameEl.textContent.trim() : card.id,
                    '→', newState);

                // Flash ring
                card.classList.remove('dz-flash-on', 'dz-flash-off');
                void card.offsetWidth; // force reflow to restart animation
                card.classList.add(newState === 'on' ? 'dz-flash-on' : 'dz-flash-off');
                card.addEventListener('animationend', function rm() {
                    card.removeEventListener('animationend', rm);
                    card.classList.remove('dz-flash-on', 'dz-flash-off');
                });
            });
        });

        function start() {
            if (!document.body) return;
            stateObs.observe(document.body, {
                subtree: true,
                attributes: true,
                attributeOldValue: true,
                attributeFilter: ['data-dz-state']
            });
        }
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', start);
        } else {
            start();
        }
    })();

    window._dzExtraProcessors = window._dzExtraProcessors || [];
    window._dzExtraProcessors.push(enhanceCards);

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', enhanceCards);
    } else {
        enhanceCards();
    }
    window.addEventListener('hashchange', function () { setTimeout(enhanceCards, 350); });
})();


/* ── Update Page Enhancer ───────────────────────────────────────── */
/* Transforms the stock Domoticz update/restart page into the
   Nightglass styled version with SVG progress ring, icon wrap,
   and themed console output section.                              */
(function () {
    'use strict';

    var enhanced = false;

    function enhanceUpdatePage() {
        var uc = document.getElementById('updatecontent');
        if (!uc || enhanced) return;

        var center = uc.querySelector('center');
        if (!center) return;

        enhanced = true;

        /* ── 1. Inject spinning icon wrap before h1 ─────────────── */
        var h1 = center.querySelector('h1');
        if (h1 && !center.querySelector('.update-icon-wrap')) {
            var iconWrap = document.createElement('div');
            iconWrap.className = 'update-icon-wrap';
            iconWrap.innerHTML = '<i class="fa-solid fa-arrow-rotate-right update-spin-icon"></i>';
            center.insertBefore(iconWrap, h1);
        }

        /* ── 2. Hide the stock canvas progress (styled via CSS) ──── */
        var divProg = document.getElementById('divprogress');
        if (divProg) {

            /* ── 3. Style the warning span ──────────────────────── */
            var warnSpan = divProg.querySelector('span[ng-bind-html="bottomText"]');
            if (warnSpan && !warnSpan.classList.contains('update-warning')) {
                warnSpan.classList.add('update-warning');
                if (!warnSpan.querySelector('i')) {
                    warnSpan.insertAdjacentHTML('afterbegin', '<i class="fa-solid fa-triangle-exclamation"></i> ');
                }
            }

            /* ── 5. Inject themed SVG progress ring ──────────────
               The native Domoticz ring uses a canvas element with
               data-round-progress-label-color="#fff" (hardcoded white),
               which is invisible in light mode.  We hide the canvas via
               CSS and inject our own CSS-variable-driven SVG ring that
               works correctly in both dark and light mode.             */
            var nativeRing = divProg.querySelector('[data-round-progress-model]');
            if (nativeRing && !divProg.querySelector('.update-progress-ring')) {
                var C = parseFloat((2 * Math.PI * 70).toFixed(2));

                var ringEl = document.createElement('div');
                ringEl.className = 'update-progress-ring';
                ringEl.setAttribute('role', 'progressbar');
                ringEl.setAttribute('aria-valuemin', '0');
                ringEl.setAttribute('aria-valuemax', '100');
                ringEl.setAttribute('aria-valuenow', '0');
                ringEl.innerHTML =
                    '<svg viewBox="0 0 160 160" width="160" height="160" xmlns="http://www.w3.org/2000/svg">' +
                        '<circle class="ring-track" cx="80" cy="80" r="70" fill="none" stroke-width="8"/>' +
                        '<circle class="ring-fill" cx="80" cy="80" r="70" fill="none" stroke-width="8"' +
                        ' stroke-linecap="round" stroke-dasharray="' + C + '" stroke-dashoffset="' + C + '"/>' +
                    '</svg>' +
                    '<span class="ring-label">0</span>';

                /* Insert before the hidden native ring */
                divProg.insertBefore(ringEl, nativeRing);

                var ringFill  = ringEl.querySelector('.ring-fill');
                var ringLabel = ringEl.querySelector('.ring-label');

                function updateRing(label) {
                    label = Math.min(100, Math.max(0, parseInt(label, 10) || 0));
                    var offset = (C - (label / 100) * C).toFixed(2);
                    if (ringFill)  ringFill.setAttribute('stroke-dashoffset', offset);
                    if (ringLabel) ringLabel.textContent = label;
                    ringEl.setAttribute('aria-valuenow', label);
                }

                /* Sync with Angular scope's ProgressData.label (0–100) */
                try {
                    var $s = typeof angular !== 'undefined' &&
                             angular.element(uc).scope();
                    if ($s && typeof $s.$watch === 'function') {
                        $s.$watch('ProgressData.label', function (val) {
                            updateRing(val);
                        });
                    }
                } catch (e) { /* Angular not ready yet — ring starts at 0 */ }
            }
        }

        /* ── 4. Wrap the console output section ─────────────────── */
        var consoleEl = document.getElementById('updateconsole');
        if (consoleEl && !consoleEl.closest('.update-output-section')) {
            var showDiv = consoleEl.parentElement;
            if (showDiv) {
                showDiv.classList.add('update-output-section');
                /* Replace the plain h4 with themed one */
                var h4 = showDiv.querySelector('h4');
                if (h4 && !h4.querySelector('i')) {
                    var h4Text = h4.textContent;
                    h4.textContent = '';
                    var h4Icon = document.createElement('i');
                    h4Icon.className = 'fa-solid fa-terminal';
                    h4.appendChild(h4Icon);
                    h4.appendChild(document.createTextNode(' ' + h4Text));
                }
                /* Strip inline styles from pre so CSS takes over */
                consoleEl.removeAttribute('style');
            }
        }
    }

    /* Run on load and watch for the update page appearing.  The body-subtree
       observer only runs while the page can still be rendering (a few
       seconds after load / a route change) and is disconnected as soon as
       the page is enhanced, instead of watching every DOM change forever. */
    var obs = null, obsRaf = 0, obsStop = 0;
    function disarm() {
        if (obs) obs.disconnect();
        clearTimeout(obsStop);
        obsStop = 0;
    }
    function arm() {
        if (enhanced || !window.MutationObserver || !document.body) return;
        if (!obs) {
            obs = new MutationObserver(function () {
                if (obsRaf) return;
                obsRaf = requestAnimationFrame(function () {
                    obsRaf = 0;
                    if (!enhanced) enhanceUpdatePage();
                    if (enhanced) disarm();
                });
            });
        }
        obs.disconnect();
        obs.observe(document.body, { childList: true, subtree: true });
        clearTimeout(obsStop);
        obsStop = setTimeout(disarm, 8000);
    }
    function init() {
        enhanceUpdatePage();
        if (!enhanced) arm();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
    window.addEventListener('hashchange', function () {
        enhanced = false;
        disarm();
        arm();
        setTimeout(function () { enhanceUpdatePage(); if (enhanced) disarm(); }, 300);
    });
})();


/* -- Icon cell tint ----------------------------------------------- */
/*    The icon cell is a flat accent wash for every device. icons.js    */
/*    has already resolved a colour per device and written it inline    */
/*    on the glyph, so publish that on the cell and let cards.css       */
/*    section 6d-i paint the frame with it.                            */
/*                                                                     */
/*    Domoticz marks state four different ways across its templates,    */
/*    and a first pass that only understood one of them left most of    */
/*    the dashboard untinted:                                          */
/*                                                                     */
/*      dz-device-icon with is-active  ->  dz-icon--on / dz-icon--off   */
/*          switches, dimmers, locks, contacts, media players           */
/*      dz-device-icon without it      ->  no class at all              */
/*          every sensor: utility, temperature, weather. A temperature  */
/*          has no "on", so these are stateless by design.              */
/*      blinds                         ->  dz-icon--off on the INACTIVE */
/*          direction only; the active one carries nothing, so testing  */
/*          for dz-icon--on never matched a blind                       */
/*      groups                         ->  transimg on whichever of the */
/*          on/off pair matches the current state                       */
/*                                                                     */
/*    So: a stateful icon lights when it is on and stays neutral when   */
/*    off, which keeps "off" readable at a glance. A stateless icon     */
/*    gets a softer wash of its own colour, so the frame is coloured    */
/*    everywhere without pretending to report a state it does not have. */

(function () {
    'use strict';

    /* Read the inline colour, never getComputedStyle: this runs for
       every icon on every burst, and fifty of those per pass is the
       kind of cost that shows up on a Pi.                            */
    function rgbTriple(colour) {
        if (!colour) return null;

        var hex = colour.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
        if (hex) {
            var h = hex[1];
            if (h.length === 3) {
                h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
            }
            return parseInt(h.slice(0, 2), 16) + ', ' +
                   parseInt(h.slice(2, 4), 16) + ', ' +
                   parseInt(h.slice(4, 6), 16);
        }

        var rgb = colour.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
        if (rgb) return rgb[1] + ', ' + rgb[2] + ', ' + rgb[3];

        return null;
    }

    /* 'on' | 'off' | null, where null means the icon reports no state. */
    function iconState(icon) {
        var attr = icon.getAttribute('data-dz-state');
        if (attr === 'on' || attr === 'off') return attr;

        if (icon.classList.contains('dz-icon--on'))  return 'on';

        /* A blind's active direction is the one NOT marked off, so the
           off class has to be read before it is used as a plain 'off'.
           Stop is a third button rather than a direction, and Domoticz
           never marks it, so it must not fall into the same branch. */
        if (icon.classList.contains('dz-blind-glyph')) {
            if (icon.classList.contains('dz-blind-glyph-stop')) return null;
            return icon.classList.contains('dz-icon--off') ? 'off' : 'on';
        }

        if (icon.classList.contains('dz-icon--off')) return 'off';

        /* Group on/off buttons: transimg is on whichever button matches
           the state the group is already in. */
        if (icon.classList.contains('dz-scene-on') ||
            icon.classList.contains('dz-scene-off')) {
            return icon.classList.contains('transimg') ? 'on' : 'off';
        }

        return null;
    }

    function tintIconCells() {
        var cells = document.querySelectorAll(
            'table[id^="itemtable"] td#img, table[id^="itemtable"] td#img1, ' +
            'table[id^="itemtable"] td#img2, table[id^="itemtable"] td#img3'
        );

        for (var i = 0; i < cells.length; i++) {
            var td = cells[i];
            var icon = td.querySelector('i, img');
            var state = icon ? iconState(icon) : 'off';
            var triple = (icon && icon.style && rgbTriple(icon.style.color)) || '';

            /* Off is deliberately neutral: with everything else carrying
               a colour, the plain frame is what makes "switched off"
               readable across a grid. A stateless icon with no colour to
               show (the media remote is a bare PNG) stays neutral too. */
            var lit  = state === 'on';
            var hue  = state === null && !!triple;

            /* Write only on a genuine change: every style or class touch
               dirties the style tree, and this runs on every burst. */
            var want = (lit ? 'lit' : hue ? 'hue' : 'off') + '|' + triple;
            if (td.getAttribute('data-dz-tint') === want) continue;
            td.setAttribute('data-dz-tint', want);

            if (triple && (lit || hue)) {
                td.style.setProperty('--dz-icon-tint', triple);
            } else {
                td.style.removeProperty('--dz-icon-tint');
            }
            td.classList.toggle('dz-icon-lit', lit);
            td.classList.toggle('dz-icon-hue', hue);
        }
    }

    /* Join the icon-replacement burst so the tint lands in the same
       batch as the colour it reads. */
    window._dzExtraProcessors = window._dzExtraProcessors || [];
    window._dzExtraProcessors.push(tintIconCells);

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', tintIconCells);
    } else {
        tintIconCells();
    }

    var _timer = null;
    var observer = new MutationObserver(function () {
        clearTimeout(_timer);
        _timer = setTimeout(tintIconCells, 200);
    });

    function startObserver() {
        var target = document.getElementById('dashcontent') ||
                     document.getElementById('main-content') ||
                     document.body;
        if (target) {
            observer.observe(target, {
                childList: true, subtree: true,
                attributes: true,
                attributeFilter: ['data-dz-state', 'class', 'style']
            });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', startObserver);
    } else {
        startObserver();
    }
})();
