# TreeGrow Map Visual Specification

> V0 map presentation baseline. Preserve the existing Voronoi + Lloyd generation algorithm during this visual project.

## Vision — Floating Ecosystem

Replace the plain white rectangular-board presentation with a distinct floating digital ecosystem. The map should feel like a self-contained spatial object suspended in an atmospheric environment.

Approved silhouette: **Hybrid** — organic overall contour with selected geometric facets, internally precise Voronoi regions, and no requirement that all maps share one contour or aspect ratio.

Approved map/background relationship: **Distinct** — the perimeter is visibly separate from the surrounding environment.

## Four presentation layers

### Layer 1 — Environment background
- Deep, low-detail atmospheric space in Dark.
- Cool mist/silver atmosphere in Light.
- Subtle gradients, grain, or distant light fields may be explored.
- Keep contrast and texture low behind the map.

### Layer 2 — Map body
- Independent surface with a visible perimeter.
- Soft depth cues such as restrained shadow, rim light, and edge thickness.
- Avoid photorealistic terrain and exaggerated 3D relief.
- Surface variation must not encode hidden gameplay state.

### Layer 3 — Voronoi region surface
- Preserve current region geometry and adjacency semantics.
- Use restrained local value/material variation.
- Keep shared boundaries readable without making every edge glow.
- Decorative texture must be clipped to its rendered region.

### Layer 4 — Network and interaction
- Roots, branches, fortresses, and leaves sit above the map surface.
- Selection, legal-action hints, attacks, and destruction effects occupy explicit higher presentation layers.
- Effects must not obscure region boundaries or graph relationships.

## Logical map vs rendered silhouette

| Concept | Meaning |
|---|---|
| Logical map domain | Domain used by generation and gameplay |
| Region geometry | Existing generated Voronoi cells |
| Region adjacency | Existing logical graph of neighboring regions |
| Rendered silhouette | Visual perimeter/mask of the map body |
| Environment | Space outside the rendered map |

A rendered silhouette does not automatically redefine playable territory. Clipping, masking, or decorative contours must not silently remove playable regions, change adjacency, move node coordinates, or alter click semantics.

If a future design requires genuinely non-rectangular generation domains, that is a separate algorithm/design task with its own tests and migration plan. It is not part of V0 or implicitly authorized by this specification.

## Hybrid silhouette language

Explore organic macro-contours with a limited number of geometric facets, rounded transitions balanced by occasional sharper edges, intentional asymmetry, sufficient negative space, and a restrained rim treatment visible in both themes.

Avoid perfect rectangles as the only presentation, highly serrated contours, thin protrusions, and contours so irregular that the overall footprint becomes hard to scan.

## Spatial separation

Use a combination of perimeter contrast, ambient shadow, controlled rim lighting, surface/background value separation, and optional restrained depth extrusion. The map must remain recognizable when glow and animation are disabled.

## Region surface and boundary

- Keep Voronoi edges crisp enough for spatial reasoning.
- Use limited surface variation between cells.
- Avoid high-frequency textures at small region sizes.
- Avoid bright uniform outlines around every cell.
- Do not imply terrain costs or rules through styling unless separately introduced.
- Test at the smallest supported viewport and zoom level.

## Viewport, scaling, and input

- Preserve a stable logical-to-screen coordinate transform.
- Keep pointer hit testing aligned with visible regions and objects.
- Keep pan/zoom independent from decorative shadows and glow.
- Frame the complete map without fixed rectangular-board assumptions.
- Reserve padding for perimeter effects.
- Handle high-DPI rendering consistently.

## Theme treatment

Dark: deep navy/abyssal surface, restrained cyan/ice-blue rim light, low-contrast region variation, soft separation from the void.

Light: porcelain/silver surface rather than pure white, graphite/slate boundaries, deep-blue/teal accents, soft cool shadow, visible perimeter.

## Performance and fallback

Prefer reusable cached surface treatments. Bound particle counts and avoid expensive full-screen blur as a default. Provide low-effects/reduced-motion behavior. The map remains readable if shadows, bloom, or ambient animation are disabled.

## Validation

- [ ] Map reads as a distinct floating object.
- [ ] Hybrid contour is organic overall with controlled geometric facets.
- [ ] Internal Voronoi geometry and adjacency remain unchanged.
- [ ] No visual mask silently changes playable areas or hit testing.
- [ ] Region boundaries remain readable at supported scales.
- [ ] Light and Dark preserve map/object contrast.
- [ ] Perimeter and effects are not clipped at viewport edges.
- [ ] Performance remains acceptable with effects enabled and disabled.


## Organic perimeter clipping and map contrast refinement

The floating organic perimeter is the shared visual boundary for the complete map
presentation. The Voronoi regions, region labels, branches, roots, fortresses,
leaves, and transient graph effects must be clipped to the same perimeter. The
logical Voronoi cells, adjacency graph, generated map domain, and game rules
remain unchanged. Pointer hit testing must reject positions outside the visible
organic perimeter even when they fall inside the canvas rectangle.

Map colors are independent semantic tokens rather than panel colors:
- Dark theme uses a lighter slate-blue map surface and regions than the surrounding
  dark panels and environment.
- Light theme uses a darker muted blue-teal map surface and regions than the
  surrounding light panels and environment.
- Region edges and labels must remain legible without excessive glow or contrast.
