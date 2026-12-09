/* Blinds slider margin in dashboard / room view (#322): node tests/slider-margin.test.js
   Domoticz's glyph icon style sets margin-left !important on the blinds sliders
   with specificity 0,3,1; the theme's reset must out-rank it. */
'use strict';
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var css = fs.readFileSync(path.join(__dirname, '..', 'src/css/cards.css'), 'utf8').replace(/\r/g, '');
function spec(sel) {
    var ids = (sel.match(/#[\w-]+/g) || []).length;
    var cls = (sel.match(/\.[\w-]+|\[[^\]]*\]|:(?!:)[\w-]+/g) || []).length;
    return [ids, cls];
}
var DOMOTICZ = [0, 3]; /* html.dz-icons-glyph .dimslider.dimslidersmalltripple */
var re = /([^{}]+)\{([^{}]*margin-left:\s*0\s*!important[^{}]*)\}/g, m, found = {};
while ((m = re.exec(css))) {
    m[1].replace(/\/\*[\s\S]*?\*\//g, '').split(',').forEach(function (s) {
        s = s.trim();
        ['dimslidersmalldouble', 'dimslidersmalltripple'].forEach(function (c) {
            if (s.indexOf('.' + c) !== -1 && s.indexOf('td.input') !== -1) {
                var sp = spec(s);
                if (sp[0] > DOMOTICZ[0] || (sp[0] === DOMOTICZ[0] && sp[1] > DOMOTICZ[1])) found[c] = s;
            }
        });
    });
}
assert.ok(found.dimslidersmalldouble, 'blinds % slider reset beats the Domoticz glyph-style margin');
assert.ok(found.dimslidersmalltripple, 'blinds % + stop slider reset beats the Domoticz glyph-style margin');
console.log('slider-margin tests passed');
