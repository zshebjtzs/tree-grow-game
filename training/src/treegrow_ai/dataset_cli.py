"""Command-line validation for a complete TreeGrow dataset export."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from treegrow_ai.dataset import DatasetFormatError, load_dataset_export


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate and load a TreeGrow Schema v1 dataset export.")
    parser.add_argument("--input-dir", required=True, type=Path, help="directory containing train.json, validation.json, test.json and manifest.json")
    args = parser.parse_args()

    try:
        datasets = load_dataset_export(args.input_dir)
    except (DatasetFormatError, OSError) as error:
        print(f"Dataset validation failed: {error}", file=sys.stderr)
        return 1

    report = {
        "valid": True,
        "splits": {name: {"sample_count": len(dataset), "split_name": dataset.split_name}
                   for name, dataset in datasets.items()},
        "total_samples": sum(len(dataset) for dataset in datasets.values()),
    }
    print(json.dumps(report, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
