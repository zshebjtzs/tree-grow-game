# TreeGrow AI Training

This directory contains the isolated Python training environment for TreeGrow 2.0.
The browser game and its JavaScript ES modules do not depend on this package.

## Baseline environment

- Python: 3.12 (supported range: 3.11–3.14)
- PyTorch: 2.15.0
- Initial execution target: CPU
- Package: `treegrow-ai` (local source package)

The CPU baseline is intentional: it makes the first environment and model-pipeline checks independent of CUDA drivers and GPU availability. GPU-specific installation can be added as a separate, explicitly tested environment later.

## Windows PowerShell

From the repository root:

```powershell
py -3.12 -m venv training/.venv
training/.venv/Scripts/Activate.ps1
python -m pip install --upgrade pip
python -m pip install -r training/requirements-cpu.txt
python -m pip install --no-deps ./training
python -m treegrow_ai.env_check
python -m unittest discover -s training/tests -v
```

## Linux / macOS

From the repository root:

```bash
python3.12 -m venv training/.venv
source training/.venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r training/requirements-cpu.txt
python -m pip install --no-deps ./training
python -m treegrow_ai.env_check
python -m unittest discover -s training/tests -v
```

## Schema v1 dataset loading

N2-B loads the complete N1-D export directory and verifies the three split files
against the manifest before exposing records to PyTorch:

```bash
python -m treegrow_ai.dataset_cli --input-dir ./dataset-export
```

Each split JSON file is a wrapper object containing `schemaVersion`, `split`,
and `samples`. The loader returns three `SchemaV1Dataset` instances. Each item
preserves the original sample, including IDs, source, rules/map/feature versions,
raw GameState, legal actions, labels and split group. It does not create tensors
or infer labels. N2-C derives versioned Area/Growth graph tensors from these raw records.

The loader rejects unknown schema/feature versions, malformed records,
duplicate IDs/JSON keys, modified split hashes and cross-split group leakage.

## Area/Growth graph encoding

Encode validated raw samples with the N2-C contract:

```bash
python -m treegrow_ai.feature_encoder_cli --input-dir ./dataset-export
```

Or use the Python API:

```python
from treegrow_ai import encode_sample, collate_hetero_graphs
from treegrow_ai.dataset import load_dataset_export

splits = load_dataset_export("./dataset-export")
graph = encode_sample(splits["train"][0])
batch = collate_hetero_graphs([graph, encode_sample(splits["validation"][0])])
```

The encoder emits the separate `treegrow-hetero-graph-v1` representation and
keeps the source samples at `raw-state-v1`. It materializes Area/Area spatial,
Growth/Area occupancy, directed Growth parent/child, and legal-action edges.
Variable-sized graphs can be combined as a disjoint-union batch with offset
indices and graph-membership/pointer tensors.
The JavaScript N1-C Collector remains authoritative for game-rule and legal
action verification; Python performs strict structural and export-integrity
validation rather than reimplementing the rules engine.

## Environment contract

- `pyproject.toml` defines package metadata, the supported Python range, and the pinned PyTorch version.
- `requirements-cpu.txt` selects the official PyTorch CPU wheel index and pins the same PyTorch version.
- `.python-version` records the repository's default interpreter line.
- `treegrow_ai.env_check` verifies the exact PyTorch version and executes a small CPU tensor operation.
- `treegrow_ai.dataset` validates and loads complete Schema v1 exports.
- `treegrow_ai.feature_encoder` converts raw-state-v1 samples into deterministic Area/Growth heterogeneous graph tensors and batches variable-size graphs.
- `treegrow_ai.feature_encoder_cli` validates the encoder against every sample in a complete export.
- Unit tests use the standard library unittest framework.

For CUDA builds, use the official [PyTorch installation selector](https://pytorch.org/get-started/locally/) to select the matching Windows/Linux, package, and CUDA combination. Keep the PyTorch version at 2.15.0 for this baseline and validate that configuration separately; do not silently mix CPU and CUDA environments.


## MLP baseline (N2-D)

The first model is deliberately a non-message-passing control baseline. It pools
Area and Growth feature statistics (mean/max) into a position vector, then uses
a shared scorer for each authoritative legal action. The model has a side-to-move
Value head and a legal-action Policy head. It does not consume graph edges.

Run a deterministic forward-pass and label-coverage check over a verified export:

```bash
python -m treegrow_ai.mlp_baseline_cli --input-dir ./dataset-export --dry-run
```

Train only when the export contains explicit, supported labels:

```bash
python -m treegrow_ai.mlp_baseline_cli --input-dir ./dataset-export --train --epochs 20 --seed 20261130 --output ./artifacts/mlp-baseline.pt
```

The trainer accepts confirmed complete-game outcomes and normalized teacher
values whose scale is explicitly `normalized[-1,1]` or `[-1,1]`. It accepts
teacher root distributions and explicit chosen-action labels, always aligned
to the existing legal-action order. It rejects unknown scales, unconfirmed
outcomes, illegal policy actions, and missing labels. It never fabricates
targets or treats teacher estimates as win probabilities.

The current 25-position suite has label placeholders only. Therefore its
expected result is a successful forward-pass/coverage report with zero training
labels; supervised optimization must refuse to run until a provenance-bearing
teacher-label or confirmed-outcome dataset exists. A successful forward pass
is not a trained model and is not evidence of playing strength.
