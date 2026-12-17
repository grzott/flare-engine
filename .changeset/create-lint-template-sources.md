---
'@flare-engine/create': patch
---

**Changed:** the `blank`, `topdown` and `shmup` templates are now formatted and linted with the
repo's Biome config, so a scaffolded app starts in one style: single quotes, sorted imports, lines
within 100 columns, and LF line endings in `babel.config.js`, `metro.config.js` and `tsconfig.json`
(they shipped with CRLF). `babel.config.js` exports an arrow function instead of a `function`
expression, and the shmup template drops a `biome-ignore` comment that suppressed nothing. No
template's behaviour changes.
