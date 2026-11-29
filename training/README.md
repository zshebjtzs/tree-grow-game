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

## Environment contract

- `pyproject.toml` defines package metadata, the supported Python range, and the pinned PyTorch version.
- `requirements-cpu.txt` selects the official PyTorch CPU wheel index and pins the same PyTorch version.
- `.python-version` records the repository's default interpreter line.
- `treegrow_ai.env_check` verifies the exact PyTorch version and executes a small CPU tensor operation.
- The unit tests validate the environment contract without requiring pytest.

For CUDA builds, use the official [PyTorch installation selector](https://pytorch.org/get-started/locally/) to select the matching Windows/Linux, package, and CUDA combination. Keep the PyTorch version at 2.15.0 for this baseline and validate that configuration separately; do not silently mix CPU and CUDA environments.

## Scope

N2-A only establishes the training runtime. It does not yet implement:

- Schema v1 dataset loading;
- Area/Growth graph feature encoding;
- MLP or GNN models;
- training loops, labels, or experiments;
- game-runtime inference or JavaScript dependencies.

Dataset parsing and feature encoding belong to subsequent N2 sub-stages.
