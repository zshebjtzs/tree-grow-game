# Campaign Tactical Systems (Stage 2)

This document records the current implementation boundary for Campaign's tactical layer.
Special nodes are intentionally excluded from Stage 2.

## Implemented foundation

- Campaign-specific growth validation is now authoritative for both legal-target previews and committed growth actions.
- Voronoi portals along fixed-territory borders are represented as independent local boundary segments.
- An enemy-territory entry segment opens only when its adjacent neutral area is stably controlled by the entering side and that side has a live node in that area. The territory-level minimum coverage is currently a configurable initial value (0.5), not a final balance decision.
- Entry is checked against the actual growth path. Existing nodes inside enemy territory remain valid after a boundary closes; closure only blocks new entry.
- Special-area effects have a registry-like lifecycle API, optional full-round expiry, and a generic effect payload. The runtime currently consumes shared growth blocking, per-side influence bonuses, and stable-control source-essence bonuses.
- Tactical overlays display local border states, area effects and ambush markers.

## Item mechanics currently implemented

| Item | Runtime behavior |
|---|---|
| 《荆棘》 | Long-term node attachment; when a combat's actual deletion set includes an attached node, the invading node is deleted as an isolated retaliation. It does not create a second chain or freeze. |
| 《禁区》 | Adds a shared growth-blocking area effect; the caller must supply the not-yet-finalized duration. |
| 《伏击》 | Places a one-shot trap in an empty area; an opposing newly grown node is immediately deleted without combat propagation or freeze. |
| 《封印》 | Prevents the selected enemy node from being used for growth until that owner's next turn has completed. |

The runtime requires the caller to supply each item's source-essence cost. Item acquisition, inventory quantities and final costs have not been specified in the design issue, so no arbitrary economy values are embedded.

## Deliberately not activated

- 《断章》: the original chain-propagation boundary and protected-node settlement order remain unresolved.
- 《催生》: the extra-node ordering and its interaction with the one-node-per-turn base rule remain unresolved.
- No special-node types, special-node state, or special-node UI are included.

## Validation boundary

Automated tests cover boundary opening, shared growth blocking and expiry, ambush cleanup, seal duration, thorn retaliation, and special-area influence/income modifiers. Manual browser match validation is still required for the full interaction with the Canvas renderer and live turn flow.
