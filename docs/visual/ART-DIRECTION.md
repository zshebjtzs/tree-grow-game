# TreeGrow Art Direction — Bio-Digital

> Approved V0 design baseline · 2026-12-18

## Vision

**Bio-Digital — An Ecosystem Beyond Geometry**

TreeGrow is a digital life ecosystem growing and competing inside an abstract spatial environment. Organic growth supplies the thematic identity; geometric structures preserve strategic readability; immersive lighting, materials, depth, and motion make the world feel alive.

## Approved decisions

| Dimension | Decision |
|---|---|
| Art direction | Bio-Digital: organic growth × digital ecosystem × abstract space |
| Themes | Adaptive Light / Dark; Dark recommended by default, with Light and System options |
| Scope | Full product-wide redesign, delivered incrementally |
| Map silhouette | Hybrid: organic overall contour with selected geometric facets |
| Map/background | Distinct: map reads as a separate floating spatial object |
| Complexity | Immersive, constrained by gameplay readability |
| Map generation | Preserve current Voronoi + Lloyd algorithm during this visual project |
| Gameplay | No presentation-driven changes to rules, AI, persistence, replay, or outcomes |

## Creative pillars

1. **Organic structure:** branching, growth, connection, resilience, and decay.
2. **Digital precision:** clean geometry, deliberate hierarchy, controlled detail, consistent interaction.
3. **Spatial immersion:** floating map, atmospheric background, perimeter lighting, restrained depth cues.
4. **Strategic clarity:** ownership, object type, legal actions, and tactical threats remain immediately legible.
5. **Extensibility:** one visual language supports Classic, Quick, and future modes.

## Desired visual character

- Organic silhouettes combined with precise polygonal construction.
- Bioluminescent accents rather than indiscriminate neon.
- Layered surfaces with subtle texture and local lighting.
- Clear object silhouettes and readable network topology.
- Cinematic but restrained ambient effects.
- Coherent dark and light presentations.

## Avoid

- Photorealistic botanical simulation.
- Generic cyberpunk neon/HUD clichés.
- Plain white rectangular board presentation.
- Dense decorative interface chrome.
- Effects that obscure tactical information.
- Visual complexity that collapses at normal board scale.

## Visual hierarchy

1. Board and current tactical situation.
2. Roots, branches, fortresses, leaves, and ownership.
3. Current player, turn, clock, and available actions.
4. Contextual hints and secondary match information.
5. Ambient decoration and brand expression.

Decoration must never outrank actionable information.

## Map art direction

The map is a floating, self-contained spatial object. Its macro contour is organic, with selected geometric facets; its internal Voronoi regions remain precise and legible. The perimeter is clearly separated from the surrounding environment. Background, map surface, network objects, and interaction effects are distinct visual layers.

A rendered silhouette is not automatically a logical boundary. Any future change to generation domain, clipping, or playable-area semantics requires separate algorithm and gameplay review. This project does not authorize such a change.

## Theme strategy

Light and Dark share geometry, object shapes, layout, information hierarchy, interaction semantics, state vocabulary, and motion intent. They may differ in colors, material treatment, shadows, glow, and ambient atmosphere.

Theme preference supports System, Dark, and Light. Dark is the recommended default, not a forced setting.

## Motion philosophy

Motion explains events: growth extends from an existing structure; connections form visibly; attacks travel along meaningful connections; destruction communicates structural loss; important transitions receive stronger emphasis.

Motion must remain brief, interruptible, non-blocking, and compatible with reduced-motion preferences.

## Product scope

The visual system covers the board, map environment, game objects, match HUD, clock, action controls, main menu, mode selection, settings, save/load, replay, tutorial, pause, results, logo, iconography, typography, loading states, screenshots, and promotional assets.

All modes inherit the shared system. Mode-specific variation must be deliberate and documented.

## Architecture boundaries

- GameState and Rulesets remain authoritative.
- Rendering consumes state and events; it does not create a second gameplay truth.
- Theme changes must not affect coordinates, hit testing, legal actions, save data, or replay determinism.
- Logical map topology is distinct from the rendered map silhouette.
- Preserve the existing JavaScript codebase; no TypeScript migration is part of this project.
- Keep web and Windows desktop behavior in scope.

## Milestones

| Milestone | Scope |
|---|---|
| V0 | Art direction and design documentation |
| V1 | Map and environment |
| V2 | Game objects |
| V3 | Motion system |
| V4 | Match interface |
| V5 | Product interface |
| V6 | Brand and theme system |
| V7 | Final polish and regression |

## V0 exit criteria

- Direction and non-goals are documented.
- Map, object, color, and motion specifications agree with this document.
- Open questions and implementation boundaries are explicit.
- No production rendering code is changed in V0.

V0 is a design baseline, not a claim that the visual redesign has already been implemented.
