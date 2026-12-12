"""Deterministic TreeGrow Area/Growth heterogeneous graph feature encoder.

The encoder derives model tensors from an immutable Schema v1 raw-state sample.
It does not generate legal actions or reimplement game rules.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Mapping, Sequence

import torch
from torch import Tensor

from .dataset import DatasetFormatError, validate_schema_v1_sample

FEATURE_VERSION = "treegrow-hetero-graph-v1"

AREA_FEATURE_NAMES = (
    "x_normalized",
    "y_normalized",
    "spatial_degree_normalized",
    "is_own_base",
    "is_enemy_base",
    "own_occupancy_count_normalized",
    "enemy_occupancy_count_normalized",
    "total_occupancy_count_normalized",
)

GROWTH_FEATURE_NAMES = (
    "owner_is_side_to_move",
    "owner_is_opponent",
    "is_root",
    "has_used_root_growth",
    "is_frozen",
    "has_parent",
    "child_count_normalized",
    "tree_depth_normalized",
)

AREA_SPATIAL_RELATION = "area_spatial"
GROWTH_OCCUPIES_AREA_RELATION = "growth_occupies_area"
GROWTH_PARENT_TO_CHILD_RELATION = "growth_parent_to_child"
GROWTH_CHILD_TO_PARENT_RELATION = "growth_child_to_parent"


@dataclass(frozen=True)
class EncodedHeteroGraph:
    """One encoded position; all indices refer to the local typed-node arrays."""

    sample_id: str
    feature_version: str
    side_to_move: str
    red_base_id: int
    blue_base_id: int
    area_ids: Tensor
    growth_node_ids: Tensor
    area_features: Tensor
    growth_features: Tensor
    area_spatial_edge_index: Tensor
    growth_occupies_area_edge_index: Tensor
    growth_parent_to_child_edge_index: Tensor
    growth_child_to_parent_edge_index: Tensor
    legal_action_edge_index: Tensor
    legal_action_ids: Tensor
    area_id_to_index: Mapping[int, int]
    growth_node_id_to_index: Mapping[int, int]


@dataclass(frozen=True)
class EncodedHeteroGraphBatch:
    """Disjoint-union batch with graph membership and pointer tensors."""

    feature_version: str
    sample_ids: tuple[str, ...]
    area_ids: Tensor
    growth_node_ids: Tensor
    area_features: Tensor
    growth_features: Tensor
    area_spatial_edge_index: Tensor
    growth_occupies_area_edge_index: Tensor
    growth_parent_to_child_edge_index: Tensor
    growth_child_to_parent_edge_index: Tensor
    legal_action_edge_index: Tensor
    legal_action_ids: Tensor
    area_batch: Tensor
    growth_batch: Tensor
    action_batch: Tensor
    area_ptr: Tensor
    growth_ptr: Tensor
    action_ptr: Tensor


def _fail(message: str) -> None:
    raise DatasetFormatError(f"feature encoder: {message}")


def _is_int(value: Any, minimum: int = 0) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and value >= minimum


def _is_finite_number(value: Any) -> bool:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    return value == value and abs(value) != float("inf")


def _normalized_coordinate(values: Sequence[float]) -> list[float]:
    if not values:
        return []
    low = min(values)
    high = max(values)
    span = high - low
    if span == 0:
        return [0.5] * len(values)
    return [(value - low) / span for value in values]


def _edge_tensor(edges: Sequence[tuple[int, int]]) -> Tensor:
    if not edges:
        return torch.empty((2, 0), dtype=torch.long)
    return torch.tensor(edges, dtype=torch.long).t().contiguous()


def _read_live_nodes(
    sample: Mapping[str, Any],
    area_count: int,
) -> tuple[list[dict[str, Any]], dict[int, int]]:
    raw_nodes = sample["position"]["gameState"]["nodes"]
    all_by_id: dict[int, dict[str, Any]] = {}

    for index, node in enumerate(raw_nodes):
        if not isinstance(node, dict):
            _fail(f"gameState.nodes[{index}] must be an object")
        node_id = node.get("id")
        if not _is_int(node_id, 1) or node_id in all_by_id:
            _fail(f"gameState.nodes[{index}].id must be a unique positive integer")
        if not _is_finite_number(node.get("x")) or not _is_finite_number(node.get("y")):
            _fail(f"node {node_id} coordinates must be finite numbers")
        if node.get("owner") not in ("red", "blue"):
            _fail(f"node {node_id} has an invalid owner")
        parent_id = node.get("parentId")
        if parent_id is not None and not _is_int(parent_id, 1):
            _fail(f"node {node_id} parentId must be null or a positive integer")
        area_id = node.get("areaId")
        if not _is_int(area_id, 1) or area_id > area_count:
            _fail(f"node {node_id} areaId is outside the map")
        children = node.get("childrenIds")
        if not isinstance(children, list) or any(not _is_int(child, 1) for child in children):
            _fail(f"node {node_id} childrenIds must contain positive integers")
        if len(children) != len(set(children)) or node_id in children:
            _fail(f"node {node_id} childrenIds contains duplicates or a self-reference")
        for flag in ("isRoot", "hasUsedRootGrowth", "isDestroyed", "isFrozen"):
            if not isinstance(node.get(flag), bool):
                _fail(f"node {node_id} {flag} must be boolean")
        if node["isRoot"] != (parent_id is None):
            _fail(f"node {node_id} root flag and parentId disagree")
        all_by_id[node_id] = node

    live_nodes = sorted(
        (node for node in all_by_id.values() if not node["isDestroyed"]),
        key=lambda node: node["id"],
    )
    live_by_id = {node["id"]: node for node in live_nodes}

    for node in live_nodes:
        node_id = node["id"]
        parent_id = node["parentId"]
        if parent_id is not None:
            parent = live_by_id.get(parent_id)
            if parent is None:
                _fail(f"live node {node_id} references a missing or destroyed parent")
            if parent["owner"] != node["owner"]:
                _fail(f"node {node_id} and its parent have different owners")
            if node_id not in parent["childrenIds"]:
                _fail(f"parent/child relation {parent_id}->{node_id} is not reciprocal")

        for child_id in node["childrenIds"]:
            child = all_by_id.get(child_id)
            if child is None:
                _fail(f"node {node_id} references missing child {child_id}")
            if not child["isDestroyed"] and child["parentId"] != node_id:
                _fail(f"child/parent relation {node_id}->{child_id} is not reciprocal")

    depth_by_id: dict[int, int] = {}
    for node in live_nodes:
        path: list[int] = []
        visited: set[int] = set()
        current_id: int | None = node["id"]
        while current_id is not None and current_id not in depth_by_id:
            if current_id in visited:
                _fail(f"growth tree contains a parent cycle at node {current_id}")
            visited.add(current_id)
            path.append(current_id)
            current_id = live_by_id[current_id]["parentId"]
        depth = depth_by_id[current_id] if current_id is not None else -1
        for path_id in reversed(path):
            depth += 1
            depth_by_id[path_id] = depth

    return live_nodes, depth_by_id


def encode_sample(sample: Mapping[str, Any]) -> EncodedHeteroGraph:
    """Encode one validated raw-state-v1 sample into typed graph tensors.

    Area IDs are the one-based map IDs. Growth nodes are sorted by their stable
    GameState node IDs. All edge indices are zero-based indices into their
    corresponding typed node arrays. Legal actions retain source order.
    """
    validate_schema_v1_sample(sample)
    if sample["featureVersion"] != "raw-state-v1":
        _fail(
            "expected raw-state-v1 input; encoded feature tensors must never be "
            "re-encoded as raw samples"
        )

    map_data = sample["map"]
    area_count = map_data["areaCount"]
    centers = map_data["areaCenters"]
    adjacency = map_data["adjacency"]
    position = sample["position"]
    side = position["sideToMove"]
    red_base_id = position["redBaseId"]
    blue_base_id = position["blueBaseId"]

    live_nodes, depth_by_id = _read_live_nodes(sample, area_count)
    growth_node_ids = [node["id"] for node in live_nodes]
    growth_index = {node_id: index for index, node_id in enumerate(growth_node_ids)}
    area_ids = list(range(1, area_count + 1))
    area_index = {area_id: area_id - 1 for area_id in area_ids}

    x_values = [float(center[0]) for center in centers]
    y_values = [float(center[1]) for center in centers]
    x_normalized = _normalized_coordinate(x_values)
    y_normalized = _normalized_coordinate(y_values)

    area_neighbors = {
        area_id: sorted(adjacency[str(area_id)])
        for area_id in area_ids
    }
    max_spatial_degree = max(
        1,
        max((len(neighbors) for neighbors in area_neighbors.values()), default=0),
    )

    own_occupancy = [0] * area_count
    enemy_occupancy = [0] * area_count
    for node in live_nodes:
        target = own_occupancy if node["owner"] == side else enemy_occupancy
        target[node["areaId"] - 1] += 1
    occupancy_denominator = max(1, len(live_nodes))

    area_rows: list[list[float]] = []
    for index, area_id in enumerate(area_ids):
        own_base = red_base_id if side == "red" else blue_base_id
        enemy_base = blue_base_id if side == "red" else red_base_id
        own_count = own_occupancy[index]
        enemy_count = enemy_occupancy[index]
        area_rows.append([
            x_normalized[index],
            y_normalized[index],
            len(area_neighbors[area_id]) / max_spatial_degree,
            float(area_id == own_base),
            float(area_id == enemy_base),
            own_count / occupancy_denominator,
            enemy_count / occupancy_denominator,
            (own_count + enemy_count) / occupancy_denominator,
        ])

    live_child_counts = {
        node["id"]: sum(child_id in growth_index for child_id in node["childrenIds"])
        for node in live_nodes
    }
    max_child_count = max(1, max(live_child_counts.values(), default=0))
    max_depth = max(1, max(depth_by_id.values(), default=0))
    growth_rows: list[list[float]] = []
    for node in live_nodes:
        is_own = node["owner"] == side
        growth_rows.append([
            float(is_own),
            float(not is_own),
            float(node["isRoot"]),
            float(node["hasUsedRootGrowth"]),
            float(node["isFrozen"]),
            float(node["parentId"] is not None),
            live_child_counts[node["id"]] / max_child_count,
            depth_by_id[node["id"]] / max_depth,
        ])

    area_edges = [
        (area_index[source], area_index[target])
        for source in area_ids
        for target in area_neighbors[source]
    ]
    occupies_edges = [
        (growth_index[node["id"]], area_index[node["areaId"]])
        for node in live_nodes
    ]
    parent_child_edges = sorted(
        (growth_index[node["parentId"]], growth_index[node["id"]])
        for node in live_nodes
        if node["parentId"] is not None
    )
    child_parent_edges = [(child, parent) for parent, child in parent_child_edges]

    legal_action_edges: list[tuple[int, int]] = []
    legal_action_ids: list[tuple[int, int]] = []
    seen_actions: set[tuple[int, int]] = set()
    for index, action in enumerate(sample["legalActions"]):
        parent_id = action["parentNodeId"]
        target_area_id = action["targetAreaId"]
        if parent_id not in growth_index:
            _fail(f"legalActions[{index}] references a missing or destroyed growth node")
        if live_nodes[growth_index[parent_id]]["owner"] != side:
            _fail(f"legalActions[{index}] parent does not belong to sideToMove")
        key = (parent_id, target_area_id)
        if key in seen_actions:
            _fail(f"legalActions[{index}] duplicates action {key}")
        seen_actions.add(key)
        legal_action_edges.append((growth_index[parent_id], area_index[target_area_id]))
        legal_action_ids.append(key)

    def id_tensor(values: Sequence[int]) -> Tensor:
        return torch.tensor(list(values), dtype=torch.long)

    return EncodedHeteroGraph(
        sample_id=sample["sampleId"],
        feature_version=FEATURE_VERSION,
        side_to_move=side,
        red_base_id=red_base_id,
        blue_base_id=blue_base_id,
        area_ids=id_tensor(area_ids),
        growth_node_ids=id_tensor(growth_node_ids),
        area_features=torch.tensor(area_rows, dtype=torch.float32).reshape(area_count, len(AREA_FEATURE_NAMES)),
        growth_features=torch.tensor(growth_rows, dtype=torch.float32).reshape(len(live_nodes), len(GROWTH_FEATURE_NAMES)),
        area_spatial_edge_index=_edge_tensor(area_edges),
        growth_occupies_area_edge_index=_edge_tensor(occupies_edges),
        growth_parent_to_child_edge_index=_edge_tensor(parent_child_edges),
        growth_child_to_parent_edge_index=_edge_tensor(child_parent_edges),
        legal_action_edge_index=_edge_tensor(legal_action_edges),
        legal_action_ids=torch.tensor(legal_action_ids, dtype=torch.long).reshape(-1, 2),
        area_id_to_index=area_index,
        growth_node_id_to_index=growth_index,
    )


def collate_hetero_graphs(graphs: Sequence[EncodedHeteroGraph]) -> EncodedHeteroGraphBatch:
    """Batch variable-size typed graphs as a disjoint union with index offsets."""
    if not graphs:
        raise ValueError("cannot collate an empty graph batch")
    feature_versions = {graph.feature_version for graph in graphs}
    if feature_versions != {FEATURE_VERSION}:
        raise ValueError("all graphs in a batch must use the current feature version")

    area_features: list[Tensor] = []
    growth_features: list[Tensor] = []
    area_ids: list[Tensor] = []
    growth_ids: list[Tensor] = []
    area_edges: list[Tensor] = []
    occupies_edges: list[Tensor] = []
    parent_child_edges: list[Tensor] = []
    child_parent_edges: list[Tensor] = []
    action_edges: list[Tensor] = []
    action_ids: list[Tensor] = []
    area_batch: list[Tensor] = []
    growth_batch: list[Tensor] = []
    action_batch: list[Tensor] = []
    area_ptr = [0]
    growth_ptr = [0]
    action_ptr = [0]
    area_offset = 0
    growth_offset = 0

    for batch_index, graph in enumerate(graphs):
        area_count = graph.area_features.shape[0]
        growth_count = graph.growth_features.shape[0]
        action_count = graph.legal_action_ids.shape[0]

        area_features.append(graph.area_features)
        growth_features.append(graph.growth_features)
        area_ids.append(graph.area_ids)
        growth_ids.append(graph.growth_node_ids)
        area_batch.append(torch.full((area_count,), batch_index, dtype=torch.long))
        growth_batch.append(torch.full((growth_count,), batch_index, dtype=torch.long))
        action_batch.append(torch.full((action_count,), batch_index, dtype=torch.long))

        area_edges.append(graph.area_spatial_edge_index + area_offset)
        occupies_edges.append(
            graph.growth_occupies_area_edge_index
            + torch.tensor([[growth_offset], [area_offset]], dtype=torch.long)
        )
        parent_child_edges.append(graph.growth_parent_to_child_edge_index + growth_offset)
        child_parent_edges.append(graph.growth_child_to_parent_edge_index + growth_offset)
        action_edges.append(
            graph.legal_action_edge_index
            + torch.tensor([[growth_offset], [area_offset]], dtype=torch.long)
        )
        action_ids.append(graph.legal_action_ids)

        area_offset += area_count
        growth_offset += growth_count
        area_ptr.append(area_offset)
        growth_ptr.append(growth_offset)
        action_ptr.append(action_ptr[-1] + action_count)

    def cat(values: list[Tensor], shape: tuple[int, ...], *, dim: int = 0) -> Tensor:
        if values:
            return torch.cat(values, dim=dim)
        return torch.empty(shape, dtype=torch.long)

    return EncodedHeteroGraphBatch(
        feature_version=FEATURE_VERSION,
        sample_ids=tuple(graph.sample_id for graph in graphs),
        area_ids=cat(area_ids, (0,)),
        growth_node_ids=cat(growth_ids, (0,)),
        area_features=cat(area_features, (0, len(AREA_FEATURE_NAMES))),
        growth_features=cat(growth_features, (0, len(GROWTH_FEATURE_NAMES))),
        area_spatial_edge_index=cat(area_edges, (2, 0), dim=1),
        growth_occupies_area_edge_index=cat(occupies_edges, (2, 0), dim=1),
        growth_parent_to_child_edge_index=cat(parent_child_edges, (2, 0), dim=1),
        growth_child_to_parent_edge_index=cat(child_parent_edges, (2, 0), dim=1),
        legal_action_edge_index=cat(action_edges, (2, 0), dim=1),
        legal_action_ids=cat(action_ids, (0, 2)),
        area_batch=cat(area_batch, (0,)),
        growth_batch=cat(growth_batch, (0,)),
        action_batch=cat(action_batch, (0,)),
        area_ptr=torch.tensor(area_ptr, dtype=torch.long),
        growth_ptr=torch.tensor(growth_ptr, dtype=torch.long),
        action_ptr=torch.tensor(action_ptr, dtype=torch.long),
    )


def encode_samples(samples: Sequence[Mapping[str, Any]]) -> list[EncodedHeteroGraph]:
    """Encode a sequence of raw samples without mutating their source records."""
    return [encode_sample(sample) for sample in samples]
