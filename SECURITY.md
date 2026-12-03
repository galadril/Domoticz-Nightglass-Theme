# Security policy

## Reporting a vulnerability

Please do not open a public issue. Report privately through GitHub security advisories:
https://github.com/galadril/Domoticz-Nightglass-Theme/security/advisories/new

You can expect an acknowledgement within a few days. Fixes ship in the next release.

## Scope

Nightglass runs inside the Domoticz web page, so its code has the same access as Domoticz's own UI. The main concern is script injection (XSS) through data the theme reads and renders: theme presets (`themes/*.json`, imported files), stored settings (`localStorage`, the Domoticz ThemeSettings API) and per-device icon overrides. Reports of bypassed sanitising (`ngEsc`, `ngSafeColor`, `ngSafeClass`, `sanitizeSettings`) are in scope.

Vulnerabilities in Domoticz itself belong to the [Domoticz project](https://github.com/domoticz/domoticz).

## Supported versions

Only the latest release.
