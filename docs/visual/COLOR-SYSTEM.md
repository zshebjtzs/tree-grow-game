# TreeGrow Color System

> V0 semantic color specification. Exact production values are deferred to visual prototype validation.

## Principles

- Use semantic roles, not scattered literal colors.
- Dark and Light share the same semantic tokens.
- Ownership and object type must remain distinguishable without relying on hue alone.
- Reserve strongest contrast for gameplay-critical information.
- Decorative gradients, glow, and ambient color must not reduce text or board readability.
- Validate final values against actual board screenshots and supported displays before implementation.

## Dark — recommended default

| Role | Direction | Intended use |
|---|---|---|
| bg-void | Near-black deep navy | Outer environment |
| bg-atmosphere | Layered deep blue | Background depth |
| surface-map | Abyssal blue/slate | Main map surface |
| surface-region | Subtle blue-gray variation | Voronoi cells |
| surface-panel | Dark slate | UI panels |
| text-primary | Cool near-white | Primary text |
| text-secondary | Muted silver-blue | Secondary text |
| accent-primary | Cyan/teal | Primary interaction and focus |
| accent-secondary | Ice blue | Network and selected details |
| accent-warm | Restrained amber | Secondary emphasis |
| border-subtle | Low-contrast blue-gray | Separators and panel edges |

## Light

| Role | Direction | Intended use |
|---|---|---|
| bg-void | Cool mist gray | Page environment |
| bg-atmosphere | Layered pale silver | Background depth |
| surface-map | Porcelain / soft white | Main map surface |
| surface-region | Muted silver-gray variation | Voronoi cells |
| surface-panel | White / cool gray | UI panels |
| text-primary | Graphite | Primary text |
| text-secondary | Slate gray | Secondary text |
| accent-primary | Deep blue-teal | Primary interaction and focus |
| accent-secondary | Clear cyan-blue | Network and selected details |
| accent-warm | Muted amber | Secondary emphasis |
| border-subtle | Cool silver | Separators and panel edges |

Avoid pure white as a large uninterrupted map fill. Light mode still needs surface hierarchy and a visible map perimeter.

## Ownership colors

Red and Blue remain canonical player identities across themes. Exact hues and supporting tints must be tuned against map surfaces, branch/node materials, selection and threat effects, color-vision deficiencies, and low/high brightness displays.

Ownership must also be encoded through stable shape, outline, pattern, or other non-color cues. Never communicate a critical state through color alone.

## Semantic state roles

Define semantic roles for neutral, selected, hover, legal, warning, threat, disabled, success, error, and focus states. Their meanings remain equivalent in both themes; rendering may differ to preserve contrast.

## Glow and gradients

Glow is an accent, not a substitute for shape or contrast. Use it around important cores, active connections, and selected objects. Avoid strong glow on every region boundary, stacked large bloom effects, or blurred backgrounds behind text and small controls. Provide a reduced-effects path.

## Theme resolution

Target preference options:
1. System — follow the operating-system color-scheme preference and update immediately when it changes.
2. Dark — force Dark.
3. Light — force Light.

The persisted preference is distinct from the resolved display theme. `system` remains stored as the user's preference while the root `data-theme` attribute is resolved to `dark` or `light` for CSS and Canvas rendering. The default remains Dark.

The preference is presentation-only and must not alter saved match state or replay data.

## Implementation notes

- Define tokens centrally and consume them from UI and Canvas rendering.
- Avoid duplicating theme-specific gameplay logic.
- Centralize ownership colors and state semantics.
- Rebuild theme-dependent Canvas caches when the resolved theme changes.
- Test theme changes in menu, active match, pause, replay, and result screens.

## Validation

- [ ] Text is readable on every surface.
- [ ] Red and Blue are distinguishable on both themes.
- [ ] Root, branch, fortress, and leaf remain distinguishable without hue.
- [ ] Selection, legal-action, threat, disabled, and focus states are distinct.
- [ ] Glow is not required to understand the board.
- [ ] Theme switching does not change game state, coordinates, hit testing, or replay behavior.
- [ ] System preference updates both DOM and Canvas rendering while System is selected.
- [ ] System, Dark, and Light preferences survive reload and settings export/import.
