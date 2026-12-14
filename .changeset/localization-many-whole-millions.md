---
'@flare-engine/localization': patch
---

**Fixed:** `pluralCategory` returns `many` for a whole million in `fr`, `es`, `it`, `pt` and `pt-PT`,
as CLDR does ("1 million de joueurs"). It applies when the count is a non-zero integer multiple of
1,000,000, of either sign; these locales never returned `many` before, so such a count was `other`.
Every other count keeps its category, and `en`, `de`, `nl` and unknown locales are unchanged.

A message with a `many` branch now renders it for those counts in those locales, through
`formatMessage` and `LocalizationManager.t`. A message with no `many` branch still renders `other`.
An exact `=1000000` branch still wins over both.
