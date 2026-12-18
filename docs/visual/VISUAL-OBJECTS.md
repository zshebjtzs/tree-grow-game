# TreeGrow Visual Objects

> V0 object-language specification. This defines visual identity, not gameplay rules or new object behavior.

## Shared principles

Every object must be recognizable by silhouette before color, remain legible at normal and zoomed-out scales, use consistent geometry across themes, expose clear interaction states, preserve existing hit targets and semantics, and avoid detail that hides connections or adjacency.

## Root — Life Core

**Role:** visual anchor of a tree and its ownership.

- Strong central silhouette, recognizable core, and more visual weight than a leaf or ordinary branch node.
- Controlled internal structure or concentric detail.
- Stable, localized light source; glow supports but does not define the shape.
- Red/Blue ownership treatment plus non-color silhouette or outline cues.

States: stable idle core; crisp focused contour when selected; restrained warning contour when threatened; deliberate loss-of-energy transition when destroyed.

## Branch — Organic Connection

**Role:** structural connection in the growth network.

- Continuous path between nodes.
- Slight organic curvature or controlled taper may be explored, while preserving exact endpoints and topology.
- Parent-child direction remains understandable wherever current semantics require it.
- Visually lighter than roots and fortresses.
- Avoid excessive texture or simultaneous animated flow on every branch.

States: quiet idle line; progressive reveal from parent on growth; stronger local contrast when selected; directional stress cue under attack; disconnection and fade on destruction.

## Fortress — Reinforced Structure

**Role:** visually reinforced special node.

- More geometric and structurally dense than an ordinary branch.
- Clear outer silhouette at small sizes.
- Reinforced rings, facets, or segmented shell are possible motifs.
- Must not be mistaken for a root.
- Avoid ornamental detail that obscures nearby edges.

States: structural assembly while forming; compact reinforced appearance when stable; visible loss of reinforcement when degraded, resolving to the resulting object appearance.

## Leaf — Growth Endpoint

**Role:** lightweight terminal marker.

- Smaller and visually lighter than roots and fortresses.
- Subtle organic or directional motif.
- Distinguishable from ordinary junction nodes.
- Motif must not imply extra gameplay semantics.

States: minimal idle endpoint; brief emergence on creation; clear outline and focus when selected or targeted.

## Cross-object hierarchy

Recommended visual emphasis:
1. Root and critical threat indicators.
2. Fortress.
3. Branch junctions and active connections.
4. Ordinary branch segments.
5. Leaf and ambient decoration.

This is a visual hierarchy, not a change to gameplay priority.

## Ownership and accessibility

- Red and Blue remain recognizable in both themes.
- Use shape, outline, pattern, or light placement as secondary identity channels.
- Do not rely on hue alone.
- Ensure active states do not make the two sides converge visually.
- Keep effects and outlines legible at common zoom levels.

## Rendering boundaries

Visual state derives from authoritative game state and presentation events. Do not store gameplay facts solely in renderer objects. Animation progress must not determine legal actions or match outcomes. Rendering preserves graph topology and node positions. Curves or tapers must not change hit testing or edge connectivity.

## Validation

- [ ] Root, fortress, branch, and leaf are distinguishable in monochrome.
- [ ] Object identity survives zooming out.
- [ ] Red and Blue ownership are distinguishable on both themes.
- [ ] Selected, threatened, and disabled states are unambiguous.
- [ ] Visual curves do not imply nonexistent graph edges.
- [ ] Effects do not obscure parent-child or adjacency relationships.
