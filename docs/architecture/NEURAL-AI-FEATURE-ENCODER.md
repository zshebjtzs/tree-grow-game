# TreeGrow Heterogeneous Graph Feature Encoder

状态：N2-C 已完成并通过 CI（23 项 Python 单元测试 + 25 条真实 Position Suite 全量编码与批处理）。

## 1. Scope and source of truth

N2-C converts a validated Schema v1 `raw-state-v1` sample into deterministic PyTorch tensors. It does not change the source JSON, persist derived tensors back into the authoritative sample, infer labels, or generate legal actions.

The JavaScript N1-C Collector remains authoritative for exact game-rule and legal-action validation. The encoder performs representation-level checks needed to construct a well-formed graph: typed IDs, live parent/child consistency, acyclic growth topology, valid area references, and legal-action endpoint references.

Input feature version: `raw-state-v1`.
Output feature version: `treegrow-hetero-graph-v1`.

These versions are deliberately distinct. The output version describes the exact feature order, normalization, node ordering, and edge direction defined here. Unknown input versions are rejected rather than guessed.

## 2. Heterogeneous graph contract

Area and Growth are independent node types with independent ID namespaces.

| Entity / relation | Source → target | Meaning |
|---|---|---|
| Area | — | One node for each map area, IDs 1..areaCount |
| Growth | — | One node for each non-destroyed GameState node |
| Area spatial | Area → Area | Directed representation of each undirected map adjacency; both directions are present |
| Growth occupies Area | Growth → Area | Exactly one edge for every live Growth node |
| Growth parent to child | Growth → Growth | Directed tree relation following parentId |
| Growth child to parent | Growth → Growth | Reverse relation, explicitly materialized |
| Legal action | Growth → Area | Candidate edge from parentNodeId to targetAreaId; source order is preserved |

No Area and Growth IDs are ever compared or merged. Tensor edge indices are zero-based positions in their own typed-node arrays; original IDs are retained in `area_ids`, `growth_node_ids`, and `legal_action_ids`.

## 3. Node feature schema

All features are finite `float32` values. Feature order is fixed and exported as `AREA_FEATURE_NAMES` and `GROWTH_FEATURE_NAMES`.

### 3.1 Area — 8 features

| Index | Name | Definition |
|---:|---|---|
| 0 | x_normalized | Area center x scaled to [0,1] using map-center min/max; constant axis maps to 0.5 |
| 1 | y_normalized | Same normalization for y |
| 2 | spatial_degree_normalized | Number of spatial neighbors divided by the maximum degree in this map (minimum denominator 1) |
| 3 | is_own_base | 1 if this is the base of sideToMove, otherwise 0 |
| 4 | is_enemy_base | 1 if this is the opposing base, otherwise 0 |
| 5 | own_occupancy_count_normalized | Live Growth nodes owned by sideToMove on this area, divided by max(1, total live Growth nodes) |
| 6 | enemy_occupancy_count_normalized | Same for the opposing side |
| 7 | total_occupancy_count_normalized | Total live Growth nodes on the area divided by the same denominator |

### 3.2 Growth — 8 features

| Index | Name | Definition |
|---:|---|---|
| 0 | owner_is_side_to_move | 1 if node owner equals sideToMove |
| 1 | owner_is_opponent | 1 otherwise |
| 2 | is_root | Root flag from GameState |
| 3 | has_used_root_growth | Root first-growth history flag |
| 4 | is_frozen | Frozen-state flag |
| 5 | has_parent | 1 if parentId is non-null |
| 6 | child_count_normalized | Number of live children divided by maximum live child count in this position (minimum denominator 1) |
| 7 | tree_depth_normalized | Root depth is 0; depth divided by maximum live depth (minimum denominator 1) |

Destroyed nodes are excluded from the Growth graph, occupancy counts, and all relations. Multiple live Growth nodes may occupy one Area; each receives its own Occupies edge and contributes to the count features.

Coordinates are normalized independently per axis from the stored area centers. This is translation/scale robust for each map but intentionally does not encode absolute canvas aspect ratio or physical distances. Those would require an explicit map-dimension contract and a future feature version.

## 4. Determinism and index semantics

- Area nodes are ordered by ascending Area ID (1..N).
- Growth nodes are ordered by ascending stable GameState node ID.
- Area spatial edges are emitted in ascending source Area ID and ascending target Area ID; undirected adjacency is represented by two directed edges.
- Growth tree edges are sorted by parent ID then child ID; both parent→child and child→parent tensors are produced.
- Occupies edges follow Growth node order.
- Legal actions preserve the authoritative source array order. Their graph endpoints use local typed-node indices; `legal_action_ids` retains the original `(parentNodeId, targetAreaId)` pairs in the same order.
- Every edge tensor has shape `[2, E]`, dtype `torch.long`; an empty relation is `[2, 0]`.
- Feature tensors have shape `[node_count, feature_count]`, dtype `torch.float32`; an empty Growth type is `[0, 8]`.

## 5. API

```python
from treegrow_ai import encode_sample, collate_hetero_graphs
from treegrow_ai.dataset import load_dataset_export

splits = load_dataset_export("./dataset-export")
graph = encode_sample(splits["train"][0])

batch = collate_hetero_graphs([
    encode_sample(splits["train"][0]),
    encode_sample(splits["validation"][0]),
])
```

`EncodedHeteroGraph` exposes:

- `area_features`, `growth_features`
- `area_spatial_edge_index`
- `growth_occupies_area_edge_index`
- `growth_parent_to_child_edge_index`, `growth_child_to_parent_edge_index`
- `legal_action_edge_index`, `legal_action_ids`
- `area_ids`, `growth_node_ids` and explicit original-ID-to-local-index maps
- sample, perspective, base and feature-version metadata

`collate_hetero_graphs` builds a disjoint union for variable-sized maps and trees. It offsets every relation independently, keeps per-graph node/action membership vectors, and returns pointer arrays. Original IDs are retained but are only unique within each sample; use the membership vectors and sample_ids to disambiguate them in a batch.

## 6. Validation boundary

The encoder rejects malformed node IDs, invalid owners/areas, missing or destroyed parents, non-reciprocal parent-child links, cycles, and legal actions whose parent is absent/destroyed or belongs to the opponent. It does not independently decide whether an action is legal under TreeGrow's full growth/combat rules.

The encoder does not import or depend on PyTorch Geometric. It uses native PyTorch tensors so the representation contract remains explicit and the first baseline has no additional graph-framework dependency.

## 7. Tests

The test suite covers:

- typed-node and relation construction;
- feature dimensions, normalization and perspective-relative ownership;
- multiple Growth nodes occupying one Area;
- destroyed-node filtering;
- empty Growth/action relations;
- malformed parent references and cycles;
- legal-action endpoint validation;
- deterministic output and source immutability;
- variable-size disjoint-union batching and independent index offsets.


## 8. CI acceptance

The dedicated Neural AI Python workflow passed on commit `30bf9a9084fb514c0ed19d7fa22645c4f8af0a4b`:

- Python unit tests: 23 passed.
- The JavaScript Position Suite was freshly generated and exported through N1-D.
- Python verified the Schema v1 export and encoded all 25 samples.
- All three splits were individually batched with matching pre-batch and post-batch node/action counts.
- Train: 20 samples, 1,000 Area nodes, 182 Growth nodes, 4,446 directed spatial edges, 142 parent→child edges, 193 legal actions.
- Validation: 3 samples, 150 Area nodes, 107 Growth nodes, 448 directed spatial edges, 101 parent→child edges, 10 legal actions.
- Test: 2 samples, 100 Area nodes, 16 Growth nodes, 362 directed spatial edges, 12 parent→child edges, 9 legal actions.

Workflow: [Neural AI Python #46281227046](https://github.com/zshebjtzs/tree-grow-game/actions/runs/46281227046).

The regular project CI also passed: [CI #46281226979](https://github.com/zshebjtzs/tree-grow-game/actions/runs/46281226979). The workflow's AI tournament steps were skipped; no AI-vs-AI tournament or self-play was run.
