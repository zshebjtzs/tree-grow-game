import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from treegrow_ai.dataset import (
    DatasetFormatError,
    SchemaV1Dataset,
    _canonical_json,
    canonical_sha256,
    load_dataset_export,
)


def make_sample(index: int) -> dict:
    return {
        "schemaVersion": 1,
        "sampleId": f"sample-{index}",
        "gameId": f"game-{index}",
        "positionIndex": 0,
        "rulesetId": "classic",
        "rulesVersion": 1,
        "mapGeneratorVersion": "test-map-v1",
        "featureVersion": "raw-state-v1",
        "source": {"kind": "synthetic", "sourceId": f"test/{index}"},
        "map": {
            "seed": index,
            "areaCount": 2,
            "areaCenters": [[0, 0], [1.25, 0]],
            "adjacency": {"1": [2], "2": [1]},
        },
        "position": {
            "sideToMove": "red",
            "redBaseId": 1,
            "blueBaseId": 2,
            "gameState": {
                "nodes": [],
                "currentTurn": "red",
                "nodeIdCounter": 0,
                "isGameOver": False,
            },
        },
        "legalActions": [],
        "labels": {
            "teacherPolicy": None,
            "teacherValue": None,
            "outcome": None,
            "tactical": [],
        },
        "splitGroupId": f"group-{index}",
    }


def write_export(root: Path, splits: dict[str, list[dict]]) -> None:
    for name, samples in splits.items():
        wrapper = {"schemaVersion": 1, "split": name, "samples": samples}
        (root / f"{name}.json").write_text(json.dumps(wrapper), encoding="utf-8")
    all_samples = [sample for name in ("train", "validation", "test") for sample in splits[name]]
    manifest = {
        "manifestVersion": 1,
        "hashAlgorithm": "sha256",
        "schemaVersion": 1,
        "splits": {
            name: {
                "sampleCount": len(splits[name]),
                "splitGroupCount": len({s["splitGroupId"] for s in splits[name]}),
                "sha256": canonical_sha256(splits[name]),
            }
            for name in ("train", "validation", "test")
        },
        "totalSamples": len(all_samples),
        "totalGroups": len(all_samples),
        "sampleSetSha256": canonical_sha256(sorted(all_samples, key=lambda sample: sample["sampleId"])),
        "leakageCheck": {"passed": True},
    }
    (root / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")


class DatasetLoaderTests(unittest.TestCase):
    def test_javascript_compatible_canonical_hash_numbers(self):
        value = {"integer_float": 1.0, "small": 1e-7, "decimal": 1.25, "unicode": "树"}
        self.assertEqual(_canonical_json(value), '{"decimal":1.25,"integer_float":1,"small":1e-7,"unicode":"树"}')
        self.assertEqual(
            _canonical_json({"adjacency": {"10": [], "2": [], "1": []}}),
            '{"adjacency":{"1":[],"2":[],"10":[]}}',
        )
        self.assertEqual(len(canonical_sha256(value)), 64)

    def test_loads_complete_three_way_export_and_preserves_raw_sample(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            splits = {
                "train": [make_sample(1)],
                "validation": [make_sample(2)],
                "test": [make_sample(3)],
            }
            write_export(root, splits)
            datasets = load_dataset_export(root)
            self.assertEqual([len(datasets[name]) for name in ("train", "validation", "test")], [1, 1, 1])
            self.assertEqual(datasets["train"][0]["sampleId"], "sample-1")
            self.assertEqual(datasets["train"][0]["featureVersion"], "raw-state-v1")

    def test_rejects_split_wrapper_name_mismatch(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            splits = {"train": [make_sample(1)], "validation": [make_sample(2)], "test": [make_sample(3)]}
            write_export(root, splits)
            wrapper = json.loads((root / "validation.json").read_text(encoding="utf-8"))
            wrapper["split"] = "train"
            (root / "validation.json").write_text(json.dumps(wrapper), encoding="utf-8")
            with self.assertRaisesRegex(DatasetFormatError, "split wrapper name mismatch"):
                load_dataset_export(root)

    def test_rejects_boolean_schema_version(self):
        sample = make_sample(1)
        sample["schemaVersion"] = True
        with self.assertRaisesRegex(DatasetFormatError, "unsupported schemaVersion"):
            SchemaV1Dataset([sample], split_name="train")

    def test_rejects_unknown_feature_version(self):
        sample = make_sample(1)
        sample["featureVersion"] = "future-feature-v2"
        with self.assertRaisesRegex(DatasetFormatError, "unsupported featureVersion"):
            SchemaV1Dataset([sample], split_name="train")

    def test_rejects_duplicate_json_object_keys(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / "train.json").write_text(
                '{"schemaVersion":1,"split":"train","samples":[{"schemaVersion":1,"schemaVersion":1}]}',
                encoding="utf-8",
            )
            with self.assertRaisesRegex(DatasetFormatError, "duplicate JSON object key"):
                load_dataset_export(root)

    def test_rejects_modified_split_hash(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            splits = {"train": [make_sample(1)], "validation": [make_sample(2)], "test": [make_sample(3)]}
            write_export(root, splits)
            splits["train"][0]["sampleId"] = "tampered"
            (root / "train.json").write_text(
                json.dumps({"schemaVersion": 1, "split": "train", "samples": splits["train"]}),
                encoding="utf-8",
            )
            with self.assertRaisesRegex(DatasetFormatError, "SHA-256 mismatch"):
                load_dataset_export(root)

    def test_rejects_cross_split_group_leakage_even_with_updated_hashes(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            train = make_sample(1)
            validation = make_sample(2)
            validation["splitGroupId"] = train["splitGroupId"]
            splits = {"train": [train], "validation": [validation], "test": [make_sample(3)]}
            write_export(root, splits)
            with self.assertRaisesRegex(DatasetFormatError, "data leakage"):
                load_dataset_export(root)


if __name__ == "__main__":
    unittest.main()
