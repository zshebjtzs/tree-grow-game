# TreeGrow Neural AI Training Environment

状态：N2-A 环境基线已建立，等待 CI 验证。

## 1. Boundary

The Python project under `training/` is an offline research and training toolchain. It is not imported by the browser game, Vite build, AI Worker, or desktop runtime. The JavaScript game remains the authority for game rules and legal actions.

N2-A establishes only a reproducible interpreter/package baseline and a smoke-test entry point. It does not implement dataset loading, feature encoding, models, or training.

## 2. Version baseline

| Component | Baseline |
|---|---|
| Python | 3.12 |
| Supported Python range | 3.11–3.14 |
| PyTorch | 2.15.0 |
| Initial compute target | CPU |
| Python package | `treegrow-ai` 0.1.0 |

Python 3.12 is the project default. The supported range is constrained by the selected PyTorch release and must be rechecked when the framework version changes.

## 3. Dependency strategy

- `pyproject.toml` is the package metadata and dependency contract.
- `requirements-cpu.txt` pins PyTorch and selects the official CPU wheel index.
- The local package is installed with `--no-deps` after the environment requirements are installed, avoiding a second resolver path.
- No graph-learning framework is introduced before the MLP/GNN comparison establishes a need.
- GPU builds are a separate environment variant, not an implicit requirement for N2-A.

## 4. Smoke-test contract

Run:

```bash
python -m treegrow_ai.env_check
python -m unittest discover -s training/tests -v
```

The environment check must:
1. reject a PyTorch version other than 2.15.0;
2. execute a deterministic CPU tensor operation;
3. reject non-finite output;
4. emit machine-readable runtime metadata, including CUDA build/availability as informational fields.

The test suite verifies the pinned version, CPU operation, and report shape.

## 5. CI

The dedicated `.github/workflows/neural-ai-python.yml` workflow runs on changes to the training project and on its integration PR. It installs the pinned CPU build, installs the local package, runs the environment check, and executes the standard-library unit tests.

The existing JavaScript CI remains independent. Python setup must not become a prerequisite for the browser build or normal game development.

## 6. Next boundary

N2-B may begin only after this environment passes CI. It will implement a strict Schema v1 Dataset Loader; it must preserve raw sample provenance and reject unknown schema/feature versions rather than guessing defaults.
