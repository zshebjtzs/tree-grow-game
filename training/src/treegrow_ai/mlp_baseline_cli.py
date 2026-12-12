"""Inspect label coverage and run an MLP inference smoke test or supervised training."""

from __future__ import annotations

import argparse
import json
import random
import sys
from pathlib import Path

import torch

from .dataset import load_dataset_export
from .feature_encoder import encode_sample
from .mlp_model import MLPConfig, MODEL_VERSION, TreeGrowMLP
from .mlp_trainer import evaluate, label_coverage, train_epoch


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input-dir", required=True, help="Verified N1-D dataset export")
    parser.add_argument("--dry-run", action="store_true", help="Run forward-pass and label-coverage checks")
    parser.add_argument("--train", action="store_true", help="Train only from explicit Schema v1 labels")
    parser.add_argument("--epochs", type=int, default=20)
    parser.add_argument("--seed", type=int, default=20261130)
    parser.add_argument("--output", default="mlp-baseline.pt")
    args = parser.parse_args()

    if args.dry_run == args.train:
        parser.error("choose exactly one of --dry-run or --train")
    if args.epochs < 1:
        parser.error("--epochs must be positive")

    random.seed(args.seed)
    torch.manual_seed(args.seed)
    datasets = load_dataset_export(args.input_dir)
    samples = {name: [dataset[index] for index in range(len(dataset))] for name, dataset in datasets.items()}
    coverage = {name: label_coverage(records) for name, records in samples.items()}
    model = TreeGrowMLP(MLPConfig())
    if args.dry_run:
        model.eval()
        shape_summary = {}
        with torch.no_grad():
            for name, records in samples.items():
                encoded = [encode_sample(sample) for sample in records]
                outputs = [model(graph) for graph in encoded]
                shape_summary[name] = {
                    "samples": len(encoded),
                    "valueOutputs": len(outputs),
                    "policyLogitCount": sum(int(output["policy_logits"].numel()) for output in outputs),
                    "featureVersion": encoded[0].feature_version if encoded else None,
                }
        print(json.dumps({
            "modelVersion": MODEL_VERSION,
            "seed": args.seed,
            "labelCoverage": coverage,
            "forwardPass": shape_summary,
            "trainingPerformed": False,
        }, ensure_ascii=False, indent=2, allow_nan=False))
        return 0

    if not samples["train"] or not samples["validation"] or not samples["test"]:
        print("Training requires non-empty train, validation and test splits.", file=sys.stderr)
        return 2
    active_tasks = [
        task for task in ("value", "policy")
        if coverage["train"][f"{task}Labeled"] > 0
    ]
    if not active_tasks:
        print("Training split contains no labels; refusing to fabricate targets.", file=sys.stderr)
        return 2
    for split_name in ("validation", "test"):
        for task in active_tasks:
            if coverage[split_name][f"{task}Labeled"] == 0:
                print(
                    f"{split_name} split has no {task} labels required by the training task.",
                    file=sys.stderr,
                )
                return 2
    optimizer = torch.optim.AdamW(model.parameters(), lr=1e-3, weight_decay=1e-4)
    history = []
    try:
        for epoch in range(args.epochs):
            train_metrics = train_epoch(model, samples["train"], optimizer)
            validation_metrics = evaluate(model, samples["validation"])
            history.append({"epoch": epoch + 1, "train": train_metrics, "validation": validation_metrics})
    except ValueError as error:
        print(f"Training aborted: {error}", file=sys.stderr)
        return 2

    test_metrics = evaluate(model, samples["test"])
    output_path = Path(args.output)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    torch.save({
        "modelVersion": MODEL_VERSION,
        "featureVersion": model.config.feature_version,
        "seed": args.seed,
        "config": model.config.__dict__,
        "stateDict": model.state_dict(),
        "history": history,
        "testMetrics": test_metrics,
        "labelCoverage": coverage,
    }, output_path)
    print(json.dumps({
        "modelVersion": MODEL_VERSION,
        "checkpoint": str(output_path),
        "history": history,
        "testMetrics": test_metrics,
        "labelCoverage": coverage,
    }, ensure_ascii=False, indent=2, allow_nan=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
