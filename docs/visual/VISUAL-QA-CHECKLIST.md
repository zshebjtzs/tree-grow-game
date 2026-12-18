# Visual System Final QA Checklist

This checklist tracks the V6/V7 exit criteria for the Bio-Digital visual upgrade.
It distinguishes automated verification from manual visual review; an unchecked
manual item must not be represented as completed by CI alone.

## V6 — Brand and theme system

- [x] Original floating geometric core + orbital topology SVG is the single source for the browser favicon, menu, and match brand mark.
- [x] Reusable brand asset URL is centralized in `js/config/assets.js`.
- [x] Asset provenance and replacement rules are documented in `assets/README.md` and `docs/visual/ASSET-GUIDELINES.md`.
- [x] Semantic Dark and Light design tokens are centralized in `css/design-tokens.css`.
- [x] Theme preference supports System, Dark, and Light; System resolves through `prefers-color-scheme`.
- [x] System preference changes update the effective theme and redraw Canvas-based match/replay presentation.
- [x] Theme preference remains presentation-only and is persisted/exported with global settings.
- [ ] Manual visual review of logo legibility at favicon, menu, and match-header sizes.
- [ ] Manual visual review of both themes on all major screens.

## V7 — Final polish and regression

### Automated checks

- [x] Full Node test suite.
- [x] Production build and GitHub Pages output verification.
- [x] AI decision comparison and replay/save performance baselines.
- [x] Windows Offline Launcher Smoke Test.
- [x] Regression coverage for Classic and Quick, save/load, replay, AI, and clock.

### Manual visual checks

- [ ] Chromium desktop: Dark and Light, menu/setup/match/result/replay/settings/tutorial.
- [ ] Firefox desktop: Dark and Light, key screen layout and Canvas rendering.
- [ ] Edge desktop: Dark and Light, key screen layout and Canvas rendering.
- [ ] Narrow viewport and high-DPI rendering.
- [ ] Reduced-motion preference and OS color-scheme changes.
- [ ] Windows offline desktop launch and visual inspection.
- [ ] Confirm no visual-only change affects hit testing, map topology, rules, AI, persistence, or replay determinism.

## Completion rule

V6/V7 may be marked fully accepted only after automated checks pass and all
applicable manual review items are completed. A skipped workflow (including
dispatch-only AI tournaments) must be reported as skipped, not passed.
