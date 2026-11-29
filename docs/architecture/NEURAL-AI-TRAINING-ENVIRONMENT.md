# TreeGrow Neural AI Training Environment

状态：N2-A 与 N2-B 均已通过 CI；N2-B 完成真实 JavaScript Position Suite → Python Loader 跨语言集成验证。

## 1. Boundary

The Python project under `training/` is an offline research and training toolchain. It is not imported by the browser game, Vite build, AI Worker, or desktop runtime. The JavaScript game remains the authority for game rules and legal actions.

N2-A establishes a reproducible interpreter/package baseline. N2-B adds a strict reader for the N1-D JSON export and exposes validated raw records through PyTorch Dataset objects. Neither stage implements feature tensors, models, or training.

## 2. Version baseline

| Component | Baseline |
|---|---|
| Python | 3.12 |
| Supported Python range | 3.11–3.14 |
| PyTorch | 2.15.0 |
| Initial compute target | CPU |
| Python package | `treegrow-ai` 0.1.0 |
| Supported dataset schema | Schema v1 |
| Supported raw feature version | `raw-state-v1` |

## 3. Dataset contract

Use `treegrow_ai.dataset.load_dataset_export(directory)` to load a complete N1-D export. The directory must contain `train.json`, `validation.json`, `test.json`, and `manifest.json`.

Each split file uses the N1-D wrapper shape:

```json
{
  "schemaVersion": 1,
  "split": "train",
  "samples": []
}
```

The `split` field must match the filename. Manifest split hashes are calculated over the `samples` array, not the wrapper object.

The loader:

1. Rejects duplicate JSON object keys and non-standard numeric constants.
2. Checks the split wrapper schema/name and Schema v1 sample identity, source, ruleset, rules version and raw feature version.
3. Checks map dimensions, centers, adjacency references/symmetry, state envelope, legal-action shape and label envelope.
4. Verifies each split SHA-256 using canonical JSON compatible with the JavaScript splitter, including JavaScript's integer-like object-key ordering.
5. Verifies sample/group counts, unique sample IDs, transitive split isolation and the complete sample-set hash.
6. Returns three `SchemaV1Dataset` instances without changing the source records.

The JavaScript N1-C Collector remains authoritative for GameState reconstruction and exact legal-action generation. Python does not reimplement or replace TreeGrow rules. It validates the serialized structure and N1-D integrity contract.

Unknown schema or feature versions are rejected. At this stage only `raw-state-v1` is accepted; a future encoded feature contract must be introduced explicitly in N2-C.

## 4. CLI

```bash
python -m treegrow_ai.dataset_cli --input-dir ./dataset-export
```

The command verifies the complete export and prints a machine-readable summary. It does not train, augment, shuffle or relabel samples.

## 5. Tests and CI

Unit tests cover valid three-way wrapped exports, JavaScript-compatible canonical numeric serialization and object-key ordering, unknown feature rejection, duplicate JSON keys, modified split hashes, split-wrapper mismatch and cross-split leakage.

The Python workflow also generates a fresh export with the existing JavaScript Position Suite CLI, then loads it through the Python Dataset Loader. This is the cross-language compatibility gate between N1 and N2.

## 6. Next boundary

N2-C will derive Area/Growth graph tensors from the validated raw records and introduce a new featureVersion. It must preserve the original sample identity and source metadata; it must not overwrite or relabel `raw-state-v1`.
