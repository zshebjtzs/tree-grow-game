# TreeGrow Motion Specification

> V0 motion design baseline. Motion is the presentation of game events, not a source of gameplay truth.

## Philosophy

Motion makes TreeGrow's central verbs visible: grow, connect, reinforce, attack, disconnect, and recover. The target is immersive, but immersion comes from coherent timing, spatial direction, and material response—not constant movement.

## Event-to-motion mapping

| Event | Motion concept | Priority |
|---|---|---|
| Growth | Reveal from parent toward the new endpoint | P0 |
| Connection | Resolve into view along its path | P0 |
| Attack | Directional pulse along the relevant connection | P0 |
| Destruction | Structural break followed by controlled energy dissipation | P0 |
| Fortress formation | Segments/facets assemble into a reinforced structure | P1 |
| Fortress degradation | Reinforcement recedes to the resulting object state | P1 |
| Turn transition | Brief shift in player/turn emphasis | P1 |
| Victory / defeat | Stronger but bounded response across board and interface | P2 |
| Hover / focus | Fast, subtle local response | P1 |

P0 identifies core identity motions. These priorities do not change gameplay event ordering or importance.

## Timing principles

Exact durations are established in the prototype and tuned against real play:
- Micro-interactions are short and immediate.
- Ordinary growth/connection feedback is brief enough to preserve turn rhythm.
- Multi-event destruction is readable but has a bounded total duration.
- Match-ending moments may be longer, but always provide a clear route to continue, restart, or exit.

Never use artificial waiting to make the game feel cinematic. Animation must not become a hidden turn timer.

## Direction and causality

- Growth originates at the parent and moves toward the new structure.
- Attack follows the actual relevant connection path.
- Destruction emphasizes affected structures, not unrelated map areas.
- Fortress formation/degradation communicates the before/after object state.
- Event ordering reflects authoritative event data.
- Do not invent visual paths that imply nonexistent graph connections.

## Layering and concurrency

- Keep gameplay objects visible during effects whenever possible.
- Effects must not obscure critical targets, roots, or connection topology.
- Define how overlapping events combine, queue, replace, or cancel.
- Large chain reactions need readable but bounded presentation.
- New authoritative state renders correctly even if an animation is skipped or interrupted.
- Animation completion is never required for state mutation or match progression.

## Reduced motion and accessibility

- Remove or shorten nonessential ambient movement.
- Replace long travel effects with brief state transitions.
- Avoid large camera movement, flashing, or repeated full-screen pulses.
- Preserve essential information through static state changes, outlines, and labels.
- Effects are never the only indication of ownership, danger, or outcome.

## Performance

Bound particle counts and concurrent effects; avoid expensive full-screen blur as a default; respect device pixel ratio and viewport size; prefer deterministic event parameters when replay presentation requires repeatability; ensure the game remains usable with effects disabled or skipped.

## Sound coordination

Motion may later coordinate with audio cues, but neither is required to understand the game. Audio design is outside V0. Future sound work should consume authoritative event semantics rather than infer outcomes from visual animation.

## Validation

- [ ] Each P0 event has a distinct, causally accurate visual treatment.
- [ ] Effects never invent graph edges or gameplay outcomes.
- [ ] Animation does not block input or state progression.
- [ ] Overlapping and interrupted effects leave the correct final state visible.
- [ ] Reduced-motion mode preserves essential information.
- [ ] Effects remain performant on browser and Windows desktop targets.
