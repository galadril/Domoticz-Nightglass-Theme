## What and why

## Checklist
- [ ] `node --check` passes for `custom.js` and every `src/js/*.js`
- [ ] `for t in tests/*.test.js; do node $t; done` passes
- [ ] Checked in both dark and light mode (and on a narrow/touch layout if relevant)
- [ ] Colours are tokens defined in both `:root` and `body.dz-light`; text meets contrast (`tests/contrast.test.js`)
- [ ] Tokens only: radius, font-size and spacing use the scale variables; no new hex literals, gradients, blur or glow
- [ ] New modules/stylesheets/presets are registered (`custom.js`, `custom.css`, `PRESET_FILES`)
- [ ] Docs updated if behaviour changed
