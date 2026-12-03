/* Room filter type-label tests: node tests/room-filter.test.js
   Extracts getDeviceTypeLabel from src/js/room-filter.js and checks that all
   counter-style meters land in one 'Counter' group whatever their SwitchType. */
'use strict';
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var src = fs.readFileSync(path.join(__dirname, '..', 'src/js/room-filter.js'), 'utf8');
var m = /function getDeviceTypeLabel\(device\) \{[\s\S]*?\r?\n    \}\r?\n/.exec(src);
assert(m, 'getDeviceTypeLabel not found');
var label = new Function(m[0] + '; return getDeviceTypeLabel;')();

assert.strictEqual(label({ Type: 'RFXMeter', SubType: 'RFXMeter counter', SwitchType: 'Energy' }), 'Counter');
assert.strictEqual(label({ Type: 'RFXMeter', SubType: 'RFXMeter counter', SwitchType: 'Gas' }), 'Counter');
assert.strictEqual(label({ Type: 'RFXMeter', SubType: 'RFXMeter counter' }), 'Counter');
assert.strictEqual(label({ Type: 'General', SubType: 'Counter Incremental', SwitchType: 'Counter Incremental' }), 'Counter');
assert.strictEqual(label({ Type: 'Managed Counter', SubType: 'Managed Counter' }), 'Counter');
assert.strictEqual(label({ Type: 'Lighting 2', SubType: 'AC', SwitchType: 'Dimmer' }), 'Dimmer');
assert.strictEqual(label({ Type: 'General', SubType: 'Pressure' }), 'Pressure');
assert.strictEqual(label({ Type: 'Energy', SubType: 'kWh' }), 'Energy');
console.log('room-filter tests passed');
