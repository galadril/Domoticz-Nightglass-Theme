# Contributing

Thanks for helping out. The theme has no build step: edit the files in `src/css/` and `src/js/` (not the `custom.css` / `custom.js` entry points).

- Conventions, module order, design tokens and the flat-design rules are in [CLAUDE.md](CLAUDE.md) and [DESIGN.md](DESIGN.md).
- Before opening a PR run:
  ```bash
  for f in custom.js src/js/*.js; do node --check "$f"; done
  for t in tests/*.test.js; do node "$t"; done
  ```
- Check both dark and light mode. Colours are tokens defined for both; use the radius, font-size and spacing scale variables.
- Use conventional commit prefixes (`feat:`, `fix:`, `docs:`, `chore:`, `refactor:`). On `main`, `feat:` triggers a minor release and anything else a patch.
- Branch from and target `development` unless told otherwise.
