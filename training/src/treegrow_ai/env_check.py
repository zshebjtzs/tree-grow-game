"""Validate the pinned Python and PyTorch training environment."""

from __future__ import annotations

import json
import platform
import sys

import torch

EXPECTED_TORCH_VERSION = "2.15.0"


def run_cpu_smoke_test() -> float:
    """Run a deterministic CPU tensor operation and return its scalar result."""
    values = torch.tensor([1.0, 2.0, 3.0], dtype=torch.float32, device="cpu")
    result = values.sum()
    if not torch.isfinite(result):
        raise RuntimeError("PyTorch CPU smoke test produced a non-finite result.")
    return float(result.item())


def collect_environment_info() -> dict[str, object]:
    """Return a machine-readable summary of the local training environment."""
    installed_version = torch.__version__.split("+", maxsplit=1)[0]
    if installed_version != EXPECTED_TORCH_VERSION:
        raise RuntimeError(
            f"Expected PyTorch {EXPECTED_TORCH_VERSION}, got {torch.__version__}."
        )

    return {
        "python_version": platform.python_version(),
        "python_implementation": platform.python_implementation(),
        "torch_version": torch.__version__,
        "cuda_build": torch.version.cuda,
        "cuda_available": torch.cuda.is_available(),
        "cpu_smoke_test_result": run_cpu_smoke_test(),
    }


def main() -> int:
    try:
        report = collect_environment_info()
    except Exception as error:  # CLI boundary: provide a concise actionable failure.
        print(f"Environment check failed: {error}", file=sys.stderr)
        return 1

    print(json.dumps(report, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
