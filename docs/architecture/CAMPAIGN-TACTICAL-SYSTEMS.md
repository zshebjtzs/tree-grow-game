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
- The Campaign right sidebar contains a dedicated tactical console: four implemented items can be selected, targeted on the map, reviewed, and confirmed without consuming the turn. 《断章》 and 《催生》 remain visibly locked with their unresolved-rule reasons.
- Target selection is mode-aware: node targeting for 《荆棘》/《封印》, an empty area for 《伏击》, and a connected multi-area selection for 《禁区》. Selected targets receive map highlights; attached 《荆棘》, sealed nodes, active zones and traps have visual markers.
- The setup screen exposes shared scenario parameters for the four implemented item costs and the forbidden-zone duration. Blank values leave the corresponding item unavailable; no default balance prices are invented.

## Item mechanics currently implemented

| Item | Runtime behavior |
|---|---|
| 《荆棘》 | Long-term node attachment; when a combat's actual deletion set includes an attached node, the invading node is deleted as an isolated retaliation. It does not create a second chain or freeze. |
| 《禁区》 | Adds a shared growth-blocking area effect; the caller must supply the not-yet-finalized duration. |
| 《伏击》 | Places a one-shot trap in an empty area; an opposing newly grown node is immediately deleted without combat propagation or freeze. |
| 《封印》 | Prevents the selected enemy node from being used for growth until that owner's next turn has completed. |

Scenario configuration supplies each implemented item's source-essence cost and the forbidden-zone duration. The values are shared by both sides and are editable before the match; blank values disable the relevant item. This is a playtest configuration surface, not a claim that final balance prices have been designed. Item acquisition and inventory quantities remain unspecified, so the current prototype has no separate stock limit.

## Deliberately not activated

- 《断章》: the original chain-propagation boundary and protected-node settlement order remain unresolved.
- 《催生》: the extra-node ordering and its interaction with the one-node-per-turn base rule remain unresolved.
- No special-node types, special-node state, or special-node UI are included.

## UI interaction contract

1. Select an enabled item card in the right-side tactical console.
2. Select its target on the map. Node-targeting items require clicking a node; area-targeting items require clicking a region. 《禁区》 supports a connected multi-region shape and allows selected regions to be toggled off.
3. Review the selected target, configured cost and (for 《禁区》) duration, then confirm deployment.
4. Successful use deducts source essence, updates the tactical snapshot and map markers, and leaves the current player turn unchanged. Escape or Cancel exits targeting without spending resources.
5. The four implemented items remain disabled when their scenario cost is blank; 《禁区》 also requires a configured duration. 《断章》 and 《催生》 remain locked rather than presenting misleading active controls.

## Validation boundary

Automated tests cover boundary opening, shared growth blocking and expiry, ambush cleanup, seal duration, thorn retaliation, special-area influence/income modifiers, and scenario-configured item costs/duration. Manual browser match validation is still required for the complete panel layout, keyboard cancellation, map target highlighting and live turn interaction.
