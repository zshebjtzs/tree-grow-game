import copy
import unittest

import torch

from treegrow_ai.dataset import DatasetFormatError
from treegrow_ai.feature_encoder import (
    AREA_FEATURE_NAMES,
    FEATURE_VERSION,
    GROWTH_FEATURE_NAMES,
    collate_hetero_graphs,
    encode_sample,
)


def make_sample() -> dict:
    nodes = [
        {
            "id": 10, "x": 0.0, "y": 0.0, "owner": "red", "parentId": None,
            "childrenIds": [11, 12], "isRoot": True, "hasUsedRootGrowth": True,
            "isDestroyed": False, "isFrozen": False, "areaId": 1,
        },
        {
            "id": 11, "x": 5.0, "y": 0.0, "owner": "red", "parentId": 10,
            "childrenIds": [], "isRoot": False, "hasUsedRootGrowth": False,
            "isDestroyed": False, "isFrozen": True, "areaId": 2,
        },
        {
            "id": 12, "x": 5.0, "y": 5.0, "owner": "red", "parentId": 10,
            "childrenIds": [13], "isRoot": False, "hasUsedRootGrowth": False,
            "isDestroyed": False, "isFrozen": False, "areaId": 3,
        },
        {
            "id": 13, "x": 10.0, "y": 5.0, "owner": "red", "parentId": 12,
            "childrenIds": [], "isRoot": False, "hasUsedRootGrowth": False,
            "isDestroyed": False, "isFrozen": False, "areaId": 4,
        },
        {
            "id": 20, "x": 30.0, "y": 0.0, "owner": "blue", "parentId": None,
            "childrenIds": [], "isRoot": True, "hasUsedRootGrowth": False,
            "isDestroyed": False, "isFrozen": False, "areaId": 5,
        },
        {
            "id": 21, "x": 30.0, "y": 0.0, "owner": "blue", "parentId": 20,
            "childrenIds": [], "isRoot": False, "hasUsedRootGrowth": False,
            "isDestroyed": True, "isFrozen": False, "areaId": 6,
        },
    ]
    return {
        "schemaVersion": 1,
        "sampleId": "feature-test-1",
        "gameId": "feature-game-1",
        "positionIndex": 0,
        "rulesetId": "classic",
        "rulesVersion": 1,
        "mapGeneratorVersion": "fixture-map-v1",
        "featureVersion": "raw-state-v1",
        "source": {"kind": "synthetic", "sourceId": "feature-test"},
        "map": {
            "seed": None,
            "areaCount": 6,
            "areaCenters": [[0, 0], [10, 0], [20, 0], [30, 0], [40, 0], [50, 0]],
            "adjacency": {
                "1": [2], "2": [1, 3], "3": [2, 4],
                "4": [3, 5], "5": [4, 6], "6": [5],
            },
        },
        "position": {
            "sideToMove": "red",
            "redBaseId": 1,
            "blueBaseId": 6,
            "gameState": {
                "nodes": nodes,
                "currentTurn": "red",
                "nodeIdCounter": 21,
                "isGameOver": False,
            },
        },
        "legalActions": [
            {"parentNodeId": 10, "targetAreaId": 2},
            {"parentNodeId": 12, "targetAreaId": 4},
        ],
        "labels": {
            "teacherPolicy": None, "teacherValue": None, "outcome": None, "tactical": [],
        },
        "splitGroupId": "feature-group-1",
    }


class FeatureEncoderTests(unittest.TestCase):
    def test_encodes_typed_nodes_relations_and_legal_actions(self):
        graph = encode_sample(make_sample())
        self.assertEqual(graph.feature_version, FEATURE_VERSION)
        self.assertEqual(graph.area_features.shape, (6, len(AREA_FEATURE_NAMES)))
        self.assertEqual(graph.growth_features.shape, (5, len(GROWTH_FEATURE_NAMES)))
        self.assertEqual(graph.area_ids.tolist(), [1, 2, 3, 4, 5, 6])
        self.assertEqual(graph.growth_node_ids.tolist(), [10, 11, 12, 13, 20])
        self.assertEqual(graph.area_spatial_edge_index.shape, (2, 10))
        self.assertEqual(graph.growth_occupies_area_edge_index.shape, (2, 5))
        self.assertEqual(graph.growth_parent_to_child_edge_index.tolist(), [[0, 0, 2], [1, 2, 3]])
        self.assertEqual(graph.growth_child_to_parent_edge_index.tolist(), [[1, 2, 3], [0, 0, 2]])
        self.assertEqual(graph.legal_action_edge_index.tolist(), [[0, 2], [1, 3]])
        self.assertEqual(graph.legal_action_ids.tolist(), [[10, 2], [12, 4]])

    def test_normalizes_area_geometry_and_tree_depth(self):
        graph = encode_sample(make_sample())
        torch.testing.assert_close(
            graph.area_features[:, 0],
            torch.tensor([0, .2, .4, .6, .8, 1], dtype=torch.float32),
        )
        self.assertEqual(graph.area_features[:, 1].tolist(), [.5] * 6)
        self.assertEqual(graph.growth_features[:, 6].tolist(), [1, 0, .5, 0, 0])
        self.assertEqual(graph.growth_features[:, 7].tolist(), [0, .5, .5, 1, 0])

    def test_uses_side_to_move_relative_ownership(self):
        sample = make_sample()
        red_view = encode_sample(sample)
        sample["position"]["sideToMove"] = "blue"
        sample["position"]["gameState"]["currentTurn"] = "blue"
        sample["legalActions"] = [{"parentNodeId": 20, "targetAreaId": 5}]
        blue_view = encode_sample(sample)
        self.assertEqual(red_view.growth_features[0, :2].tolist(), [1, 0])
        self.assertEqual(blue_view.growth_features[0, :2].tolist(), [0, 1])
        self.assertEqual(red_view.area_features[0, 3:5].tolist(), [1, 0])
        self.assertEqual(blue_view.area_features[0, 3:5].tolist(), [0, 1])

    def test_preserves_multiple_growth_nodes_in_same_area(self):
        sample = make_sample()
        sample["position"]["gameState"]["nodes"][2]["areaId"] = 2
        graph = encode_sample(sample)
        self.assertEqual(graph.growth_occupies_area_edge_index.shape, (2, 5))
        self.assertAlmostEqual(graph.area_features[1, 5].item(), 0.4)

    def test_excludes_destroyed_nodes_and_their_edges(self):
        graph = encode_sample(make_sample())
        self.assertNotIn(21, graph.growth_node_ids.tolist())
        self.assertEqual(graph.growth_occupies_area_edge_index.shape[1], 5)

    def test_empty_growth_graph_has_stable_tensor_shapes(self):
        sample = make_sample()
        sample["position"]["gameState"]["nodes"] = []
        sample["position"]["gameState"]["nodeIdCounter"] = 0
        sample["legalActions"] = []
        graph = encode_sample(sample)
        self.assertEqual(graph.growth_features.shape, (0, len(GROWTH_FEATURE_NAMES)))
        self.assertEqual(graph.growth_parent_to_child_edge_index.shape, (2, 0))
        self.assertEqual(graph.legal_action_edge_index.shape, (2, 0))
        self.assertEqual(graph.legal_action_ids.shape, (0, 2))

    def test_rejects_legal_action_with_missing_or_enemy_parent(self):
        sample = make_sample()
        sample["legalActions"][0]["parentNodeId"] = 999
        with self.assertRaisesRegex(DatasetFormatError, "missing or destroyed growth node"):
            encode_sample(sample)
        sample = make_sample()
        sample["legalActions"][0]["parentNodeId"] = 20
        with self.assertRaisesRegex(DatasetFormatError, "does not belong to sideToMove"):
            encode_sample(sample)

    def test_rejects_broken_parent_child_topology(self):
        sample = make_sample()
        sample["position"]["gameState"]["nodes"][0]["childrenIds"] = [11]
        sample["position"]["gameState"]["nodes"][2]["parentId"] = 999
        with self.assertRaisesRegex(DatasetFormatError, "missing or destroyed parent"):
            encode_sample(sample)

    def test_rejects_cycles(self):
        sample = make_sample()
        nodes = sample["position"]["gameState"]["nodes"]
        nodes[0]["parentId"] = 13
        nodes[0]["isRoot"] = False
        nodes[3]["childrenIds"] = [10]
        with self.assertRaisesRegex(DatasetFormatError, "parent cycle"):
            encode_sample(sample)

    def test_is_deterministic_and_does_not_mutate_source(self):
        sample = make_sample()
        original = copy.deepcopy(sample)
        first = encode_sample(sample)
        second = encode_sample(sample)
        self.assertEqual(sample, original)
        self.assertTrue(torch.equal(first.area_features, second.area_features))
        self.assertTrue(torch.equal(first.growth_features, second.growth_features))
        self.assertTrue(torch.equal(first.area_spatial_edge_index, second.area_spatial_edge_index))

    def test_batches_variable_size_graphs_with_correct_offsets(self):
        first_sample = make_sample()
        second_sample = make_sample()
        second_sample["sampleId"] = "feature-test-2"
        second_sample["gameId"] = "feature-game-2"
        second_sample["splitGroupId"] = "feature-group-2"
        second_sample["map"]["areaCount"] = 3
        second_sample["map"]["areaCenters"] = [[0, 0], [10, 0], [20, 0]]
        second_sample["map"]["adjacency"] = {"1": [2], "2": [1, 3], "3": [2]}
        second_nodes = second_sample["position"]["gameState"]["nodes"][:2]
        second_nodes[0]["childrenIds"] = [11]
        second_nodes[1]["childrenIds"] = []
        second_nodes[1]["areaId"] = 2
        second_sample["position"]["gameState"]["nodes"] = second_nodes
        second_sample["position"]["gameState"]["nodeIdCounter"] = 11
        second_sample["position"]["blueBaseId"] = 3
        second_sample["legalActions"] = [{"parentNodeId": 10, "targetAreaId": 2}]
        batch = collate_hetero_graphs([encode_sample(first_sample), encode_sample(second_sample)])
        self.assertEqual(batch.area_ptr.tolist(), [0, 6, 9])
        self.assertEqual(batch.growth_ptr.tolist(), [0, 5, 7])
        self.assertEqual(batch.action_ptr.tolist(), [0, 2, 3])
        self.assertEqual(batch.legal_action_edge_index.tolist(), [[0, 2, 5], [1, 3, 7]])
        self.assertEqual(batch.area_batch.tolist(), [0] * 6 + [1] * 3)
        self.assertEqual(batch.growth_batch.tolist(), [0] * 5 + [1] * 2)

    def test_rejects_empty_batch(self):
        with self.assertRaisesRegex(ValueError, "empty graph batch"):
            collate_hetero_graphs([])


if __name__ == "__main__":
    unittest.main()
