"""Strict, provenance-preserving loader for TreeGrow Schema v1 exports.

The JavaScript Collector remains authoritative for game-rule validation. This
module validates the serialized contract and the complete split export before
exposing records to PyTorch.
"""

from __future__ import annotations

import hashlib
import json
import math
from collections.abc import Iterator, Mapping, Sequence
from decimal import Decimal
from pathlib import Path
from typing import Any

from torch.utils.data import Dataset

SCHEMA_VERSION = 1
MANIFEST_VERSIONS = {1, 2}
SUPPORTED_FEATURE_VERSIONS = {"raw-state-v1"}
SPLIT_NAMES = ("train", "validation", "test")
SOURCE_KINDS = {"synthetic", "save-history", "manual", "teacher-search"}


class DatasetFormatError(ValueError):
    """Raised when a dataset export violates the versioned data contract."""


def _reject_constant(value: str) -> None:
    raise DatasetFormatError(f"non-standard JSON numeric constant is not allowed: {value}")


def _object_without_duplicate_keys(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    result: dict[str, Any] = {}
    for key, value in pairs:
        if key in result:
            raise DatasetFormatError(f"duplicate JSON object key: {key}")
        result[key] = value
    return result


def _load_json(path: Path) -> Any:
    try:
        with path.open("r", encoding="utf-8") as stream:
            return json.load(
                stream,
                object_pairs_hook=_object_without_duplicate_keys,
                parse_constant=_reject_constant,
            )
    except DatasetFormatError:
        raise
    except (OSError, UnicodeError, json.JSONDecodeError) as error:
        raise DatasetFormatError(f"cannot read JSON file {path}: {error}") from error


def _js_number(value: int | float) -> str:
    if isinstance(value, bool):
        raise TypeError("boolean is not a JSON number here")
    if isinstance(value, int):
        return str(value)
    if not math.isfinite(value):
        raise DatasetFormatError("non-finite numbers are not valid dataset values")
    if value == 0:
        return "0"

    decimal = Decimal(repr(value))
    absolute = abs(value)
    if 1e-6 <= absolute < 1e21:
        rendered = format(decimal, "f")
        if "." in rendered:
            rendered = rendered.rstrip("0").rstrip(".")
        return rendered

    normalized = decimal.normalize()
    sign, digits, exponent = normalized.as_tuple()
    digit_text = "".join(str(digit) for digit in digits)
    coefficient = digit_text[0]
    if len(digit_text) > 1:
        coefficient += "." + digit_text[1:]
    exponent_value = len(digit_text) + exponent - 1
    prefix = "-" if sign else ""
    suffix = f"+{exponent_value}" if exponent_value >= 0 else str(exponent_value)
    return f"{prefix}{coefficient}e{suffix}"


def _canonical_json(value: Any) -> str:
    """Serialize JSON values using the ordering/number rules of JSON.stringify."""
    if value is None:
        return "null"
    if value is True:
        return "true"
    if value is False:
        return "false"
    if isinstance(value, (int, float)):
        return _js_number(value)
    if isinstance(value, str):
        return json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    if isinstance(value, list):
        return "[" + ",".join(_canonical_json(item) for item in value) + "]"
    if isinstance(value, dict):
        if not all(isinstance(key, str) for key in value):
            raise DatasetFormatError("JSON object keys must be strings")
        # JSON.stringify enumerates integer-index keys numerically before
        # ordinary string keys, even when Object.fromEntries inserted them in
        # lexicographic order. The JS splitter's adjacency maps use "1", "2", ...
        def is_array_index(key: str) -> bool:
            if not key.isdigit() or (len(key) > 1 and key.startswith("0")):
                return False
            number = int(key)
            return 0 <= number < 2**32 - 1 and str(number) == key

        ordered_keys = sorted((key for key in value if is_array_index(key)), key=int)
        ordered_keys.extend(sorted(key for key in value if not is_array_index(key)))
        entries = (
            json.dumps(key, ensure_ascii=False) + ":" + _canonical_json(value[key])
            for key in ordered_keys
        )
        return "{" + ",".join(entries) + "}"
    raise DatasetFormatError(f"unsupported JSON value type: {type(value).__name__}")


def canonical_sha256(value: Any) -> str:
    payload = _canonical_json(value).encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


def _is_object(value: Any) -> bool:
    return isinstance(value, dict)


def _is_int(value: Any, minimum: int = 0) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and value >= minimum


def _is_finite_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise DatasetFormatError(message)


def validate_schema_v1_sample(sample: Any, *, index: int | None = None) -> None:
    """Validate the Python-consumable Schema v1 structure without repairing it."""
    location = f"sample[{index}]" if index is not None else "sample"
    _require(_is_object(sample), f"{location} must be a JSON object")

    _require(type(sample.get("schemaVersion")) is int and sample["schemaVersion"] == SCHEMA_VERSION,
             f"{location}: unsupported schemaVersion")
    for field in ("sampleId", "gameId", "rulesetId", "mapGeneratorVersion", "featureVersion", "splitGroupId"):
        _require(isinstance(sample.get(field), str) and sample[field].strip(), f"{location}: {field} must be a non-empty string")

    _require(_is_int(sample.get("positionIndex")), f"{location}: positionIndex must be a non-negative integer")
    _require(sample.get("rulesetId") == "classic", f"{location}: unsupported rulesetId")
    rules_version = sample.get("rulesVersion")
    _require((type(rules_version) is int and rules_version == 1) or rules_version == "classic-v1",
             f"{location}: unsupported rulesVersion")
    feature_version = sample.get("featureVersion")
    _require(isinstance(feature_version, str) and feature_version in SUPPORTED_FEATURE_VERSIONS,
             f"{location}: unsupported featureVersion {feature_version!r}")

    source = sample.get("source")
    _require(_is_object(source), f"{location}: source must be an object")
    source_kind = source.get("kind")
    _require(isinstance(source_kind, str) and source_kind in SOURCE_KINDS,
             f"{location}: unsupported source.kind")
    _require(isinstance(source.get("sourceId"), str) and source["sourceId"].strip(),
             f"{location}: source.sourceId must be a non-empty string")

    map_data = sample.get("map")
    _require(_is_object(map_data), f"{location}: map must be an object")
    area_count = map_data.get("areaCount")
    _require(_is_int(area_count, 2), f"{location}: map.areaCount must be an integer >= 2")
    centers = map_data.get("areaCenters")
    _require(isinstance(centers, list) and len(centers) == area_count,
             f"{location}: map.areaCenters length must equal areaCount")
    for area_index, center in enumerate(centers):
        _require(isinstance(center, list) and len(center) == 2 and all(_is_finite_number(v) for v in center),
                 f"{location}: map.areaCenters[{area_index}] must contain two finite coordinates")

    adjacency = map_data.get("adjacency")
    _require(_is_object(adjacency), f"{location}: map.adjacency must be an object")
    expected_ids = {str(area_id) for area_id in range(1, area_count + 1)}
    _require(set(adjacency) == expected_ids, f"{location}: adjacency keys must cover every area ID exactly")
    for area_id in range(1, area_count + 1):
        neighbors = adjacency[str(area_id)]
        _require(isinstance(neighbors, list), f"{location}: adjacency[{area_id}] must be an array")
        _require(all(_is_int(neighbor, 1) and neighbor <= area_count and neighbor != area_id for neighbor in neighbors),
                 f"{location}: adjacency[{area_id}] contains an invalid neighbor")
        _require(len(neighbors) == len(set(neighbors)), f"{location}: adjacency[{area_id}] contains duplicate neighbors")
        for neighbor in neighbors:
            _require(area_id in adjacency[str(neighbor)],
                     f"{location}: adjacency edge {area_id}-{neighbor} is not symmetric")

    seed = map_data.get("seed")
    _require(seed is None or _is_int(seed), f"{location}: map.seed must be a non-negative integer or null")

    position = sample.get("position")
    _require(_is_object(position), f"{location}: position must be an object")
    side = position.get("sideToMove")
    _require(side in ("red", "blue"), f"{location}: position.sideToMove must be red or blue")
    red_base = position.get("redBaseId")
    blue_base = position.get("blueBaseId")
    _require(_is_int(red_base, 1) and _is_int(blue_base, 1) and red_base != blue_base,
             f"{location}: base IDs must be distinct positive integers")
    _require(red_base <= area_count and blue_base <= area_count, f"{location}: base ID exceeds map areaCount")

    state = position.get("gameState")
    _require(_is_object(state), f"{location}: position.gameState must be an object")
    _require(state.get("currentTurn") == side, f"{location}: sideToMove and gameState.currentTurn differ")
    _require(isinstance(state.get("nodes"), list), f"{location}: gameState.nodes must be an array")
    _require(_is_int(state.get("nodeIdCounter")), f"{location}: gameState.nodeIdCounter must be a non-negative integer")
    _require(isinstance(state.get("isGameOver"), bool), f"{location}: gameState.isGameOver must be boolean")

    actions = sample.get("legalActions")
    _require(isinstance(actions, list), f"{location}: legalActions must be an array")
    action_keys: set[tuple[int, int]] = set()
    for action_index, action in enumerate(actions):
        _require(_is_object(action), f"{location}: legalActions[{action_index}] must be an object")
        parent_id = action.get("parentNodeId")
        target_id = action.get("targetAreaId")
        _require(_is_int(parent_id, 1) and _is_int(target_id, 1) and target_id <= area_count,
                 f"{location}: legalActions[{action_index}] has invalid IDs")
        key = (parent_id, target_id)
        _require(key not in action_keys, f"{location}: duplicate legal action {key}")
        action_keys.add(key)

    labels = sample.get("labels")
    _require(_is_object(labels), f"{location}: labels must be an object")
    _require(labels.get("teacherPolicy") is None or _is_object(labels["teacherPolicy"]),
             f"{location}: labels.teacherPolicy must be an object or null")
    _require(labels.get("teacherValue") is None or _is_object(labels["teacherValue"]),
             f"{location}: labels.teacherValue must be an object or null")
    _require(labels.get("outcome") is None or _is_object(labels["outcome"]),
             f"{location}: labels.outcome must be an object or null")
    _require(isinstance(labels.get("tactical"), list), f"{location}: labels.tactical must be an array")


class SchemaV1Dataset(Dataset[dict[str, Any]]):
    """A PyTorch Dataset that preserves each validated raw sample verbatim."""

    def __init__(self, samples: Sequence[dict[str, Any]], *, split_name: str):
        if split_name not in SPLIT_NAMES:
            raise DatasetFormatError(f"unknown split name: {split_name}")
        self.split_name = split_name
        self._samples = list(samples)
        seen_ids: set[str] = set()
        for index, sample in enumerate(self._samples):
            validate_schema_v1_sample(sample, index=index)
            sample_id = sample["sampleId"]
            _require(sample_id not in seen_ids, f"duplicate sampleId in {split_name}: {sample_id}")
            seen_ids.add(sample_id)

    def __len__(self) -> int:
        return len(self._samples)

    def __getitem__(self, index: int) -> dict[str, Any]:
        # Return a deep JSON-compatible copy so training transforms cannot mutate
        # the dataset's provenance-bearing source record.
        return json.loads(json.dumps(self._samples[index], ensure_ascii=False))


def _derive_group_count(samples: Sequence[dict[str, Any]]) -> int:
    parent = list(range(len(samples)))

    def find(value: int) -> int:
        while parent[value] != value:
            parent[value] = parent[parent[value]]
            value = parent[value]
        return value

    def union(left: int, right: int) -> None:
        root_left = find(left)
        root_right = find(right)
        if root_left != root_right:
            parent[root_right] = root_left

    first_by_key: dict[str, int] = {}
    for index, sample in enumerate(samples):
        keys = [f"game:{sample['gameId']}", f"split-group:{sample['splitGroupId']}"]
        map_seed = sample["map"].get("seed")
        if map_seed is not None:
            keys.append(f"map:{sample['mapGeneratorVersion']}:{map_seed}")
        for key in keys:
            if key in first_by_key:
                union(index, first_by_key[key])
            else:
                first_by_key[key] = index
    return len({find(index) for index in range(len(samples))})


def _verify_export(splits: Mapping[str, Sequence[dict[str, Any]]], manifest: Any) -> None:
    _require(_is_object(manifest), "manifest must be an object")
    manifest_version = manifest.get("manifestVersion")
    _require(type(manifest_version) is int and manifest_version in MANIFEST_VERSIONS,
             "unsupported manifestVersion")
    _require(type(manifest.get("schemaVersion")) is int and manifest["schemaVersion"] == SCHEMA_VERSION,
             "manifest schemaVersion mismatch")
    _require(manifest.get("hashAlgorithm") == "sha256", "unsupported manifest hashAlgorithm")
    _require(_is_object(manifest.get("splits")), "manifest.splits must be an object")

    all_samples: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    locations: dict[str, str] = {}

    for split_name in SPLIT_NAMES:
        samples = splits[split_name]
        expected = manifest["splits"].get(split_name)
        _require(_is_object(expected), f"manifest missing {split_name} metadata")
        _require(_is_int(expected.get("sampleCount")) and expected["sampleCount"] == len(samples),
                 f"{split_name}: sampleCount mismatch")
        expected_hash = expected.get("sha256")
        hash_samples = sorted(samples, key=lambda sample: sample["sampleId"]) if manifest_version == 2 else samples
        _require(isinstance(expected_hash, str) and expected_hash == canonical_sha256(hash_samples),
                 f"{split_name}: SHA-256 mismatch")
        group_count = _derive_group_count(samples) if manifest_version == 2 else len({sample["splitGroupId"] for sample in samples})
        _require(_is_int(expected.get("splitGroupCount")) and expected["splitGroupCount"] == group_count,
                 f"{split_name}: splitGroupCount mismatch")

        for sample in samples:
            sample_id = sample["sampleId"]
            _require(sample_id not in seen_ids, f"duplicate sampleId across splits: {sample_id}")
            seen_ids.add(sample_id)
            keys = [f"game:{sample['gameId']}", f"split-group:{sample['splitGroupId']}"]
            seed = sample["map"].get("seed")
            if seed is not None:
                keys.append(f"map:{sample['mapGeneratorVersion']}:{seed}")
            if manifest_version == 2:
                source = sample.get("source", {})
                for field in ("archiveId", "sourceArchiveId", "archiveSha256", "sourceArchiveSha256", "rawSaveSha256"):
                    value = source.get(field) if isinstance(source, dict) else None
                    if isinstance(value, str) and value.strip():
                        keys.append(f"source.{field}:{value.strip()}")
            for key in keys:
                previous = locations.get(key)
                _require(previous is None or previous == split_name,
                         f"data leakage: {key} occurs in {previous} and {split_name}")
                locations[key] = split_name
        all_samples.extend(samples)

    _require(_is_int(manifest.get("totalSamples")) and manifest["totalSamples"] == len(all_samples),
             "manifest totalSamples mismatch")
    _require(_is_int(manifest.get("totalGroups")) and manifest["totalGroups"] == _derive_group_count(all_samples),
             "manifest totalGroups mismatch")
    ordered_samples = sorted(all_samples, key=lambda sample: sample["sampleId"])
    sample_set_hash = canonical_sha256(ordered_samples)
    _require(manifest.get("sampleSetSha256") == sample_set_hash,
             "manifest sampleSetSha256 mismatch")
    leakage_check = manifest.get("leakageCheck")
    _require(_is_object(leakage_check) and leakage_check.get("passed") is True,
             "manifest does not record a passed leakage check")

    if manifest_version == 2:
        _require(manifest.get("datasetContentSha256") == sample_set_hash,
                 "manifest datasetContentSha256 mismatch")
        dataset_id = f"tg-dataset-{sample_set_hash[:24]}"
        _require(manifest.get("datasetId") == dataset_id, "manifest datasetId mismatch")
        versions = manifest.get("versions")
        _require(_is_object(versions) and versions.get("datasetSchemaVersion") == 1,
                 "manifest versions metadata is invalid")
        version_payload = {
            "manifestVersion": 2,
            "datasetId": dataset_id,
            "seed": manifest.get("seed"),
            "ratios": manifest.get("ratios"),
            "versions": versions,
        }
        expected_version_id = f"tg-version-{canonical_sha256(version_payload)[:24]}"
        _require(manifest.get("datasetVersionId") == expected_version_id,
                 "manifest datasetVersionId mismatch")
        input_summary = manifest.get("inputSummary")
        _require(_is_object(input_summary) and
                 input_summary.get("receivedSamples", -1) >= len(all_samples) and
                 input_summary.get("acceptedSamples") == len(all_samples) and
                 input_summary.get("rejectedSamples") == 0 and
                 input_summary.get("quarantinedSamples") == 0,
                 "manifest inputSummary is invalid")
        source_files = manifest.get("sourceFiles")
        _require(isinstance(source_files, list) and all(
            _is_object(item) and isinstance(item.get("fileName"), str) and item["fileName"].strip() and
            _is_int(item.get("byteSize")) and isinstance(item.get("encoding"), str) and item["encoding"].strip() and
            isinstance(item.get("sha256"), str) and len(item["sha256"]) == 64
            for item in source_files
        ), "manifest sourceFiles metadata is invalid")
        created_at = manifest.get("createdAt")
        _require(isinstance(created_at, str) and bool(created_at.strip()),
                 "manifest createdAt is invalid")
        identity_fields = (
            "datasetId", "datasetVersionId", "datasetContentSha256", "createdAt",
            "versions", "inputSummary", "sourceFiles", "splitterVersion", "seed",
            "ratios", "schemaVersion", "collectorVersion", "analyzerVersion",
            "batchId", "totalSamples", "totalGroups", "splits", "leakageCheck",
            "sampleSetSha256",
        )
        identity_payload = {key: manifest.get(key) for key in identity_fields}
        _require(manifest.get("manifestIdentitySha256") == canonical_sha256(identity_payload),
                 "manifest identity SHA-256 mismatch")


def load_dataset_export(directory: str | Path) -> dict[str, SchemaV1Dataset]:
    """Load and fully verify train/validation/test plus manifest from a directory."""
    root = Path(directory)
    raw_splits: dict[str, list[dict[str, Any]]] = {}
    for split_name in SPLIT_NAMES:
        path = root / f"{split_name}.json"
        payload = _load_json(path)
        _require(_is_object(payload), f"{path}: split file must contain a JSON object")
        _require(type(payload.get("schemaVersion")) is int and payload["schemaVersion"] == SCHEMA_VERSION,
                 f"{path}: split wrapper schemaVersion mismatch")
        _require(payload.get("split") == split_name,
                 f"{path}: split wrapper name mismatch; expected {split_name}")
        samples = payload.get("samples")
        _require(isinstance(samples, list), f"{path}: split wrapper samples must be an array")
        raw_splits[split_name] = samples
        for index, sample in enumerate(samples):
            validate_schema_v1_sample(sample, index=index)

    manifest = _load_json(root / "manifest.json")
    _verify_export(raw_splits, manifest)
    return {
        split_name: SchemaV1Dataset(raw_splits[split_name], split_name=split_name)
        for split_name in SPLIT_NAMES
    }


def iter_samples(dataset: SchemaV1Dataset) -> Iterator[dict[str, Any]]:
    """Iterate records without dropping provenance or converting features."""
    for index in range(len(dataset)):
        yield dataset[index]
