"""Small, auditable supervised training primitives for the MLP baseline."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

import torch
from torch import Tensor, nn

from .feature_encoder import EncodedHeteroGraph, encode_sample
from .mlp_supervision import build_supervised_targets
from .mlp_model import TreeGrowMLP


def label_coverage(samples: Sequence[Mapping[str, Any]]) -> dict[str, int]:
    value_count = 0
    policy_count = 0
    for sample in samples:
        labels = sample.get("labels", {})
        value_count += int(labels.get("outcome") is not None or labels.get("teacherValue") is not None)
        policy_count += int(labels.get("teacherPolicy") is not None)
    return {"samples": len(samples), "valueLabeled": value_count, "policyLabeled": policy_count}


def train_epoch(
    model: TreeGrowMLP,
    samples: Sequence[Mapping[str, Any]],
    optimizer: torch.optim.Optimizer,
    *,
    value_weight: float = 1.0,
    policy_weight: float = 1.0,
) -> dict[str, float]:
    """Train only on explicit labels; fail closed when the split has no targets."""
    if value_weight < 0 or policy_weight < 0 or value_weight + policy_weight == 0:
        raise ValueError("loss weights must be non-negative and at least one must be positive")
    model.train()
    totals = {"loss": 0.0, "value_loss": 0.0, "policy_loss": 0.0}
    value_count = 0
    policy_count = 0
    steps = 0

    for sample in samples:
        graph: EncodedHeteroGraph = encode_sample(sample)
        targets = build_supervised_targets(sample, graph)
        output = model(graph)
        losses: list[Tensor] = []
        if targets.value is not None and value_weight:
            value_loss = nn.functional.smooth_l1_loss(output["value"], targets.value)
            losses.append(value_weight * value_loss)
            totals["value_loss"] += float(value_loss.detach())
            value_count += 1
        if targets.policy is not None and policy_weight:
            if output["policy_logits"].numel() == 0:
                raise ValueError(f"{graph.sample_id}: policy label exists but there are no legal actions")
            policy_loss = -(targets.policy * nn.functional.log_softmax(output["policy_logits"], dim=0)).sum()
            losses.append(policy_weight * policy_loss)
            totals["policy_loss"] += float(policy_loss.detach())
            policy_count += 1
        if not losses:
            continue
        optimizer.zero_grad(set_to_none=True)
        torch.stack(losses).sum().backward()
        optimizer.step()
        totals["loss"] += sum(float(loss.detach()) for loss in losses)
        steps += 1

    if steps == 0:
        raise ValueError("training split contains no usable labels; refusing to fabricate targets")
    totals["steps"] = float(steps)
    totals["value_samples"] = float(value_count)
    totals["policy_samples"] = float(policy_count)
    totals["value_loss"] /= max(1, value_count)
    totals["policy_loss"] /= max(1, policy_count)
    totals["loss"] /= steps
    return totals


@torch.no_grad()
def evaluate(
    model: TreeGrowMLP,
    samples: Sequence[Mapping[str, Any]],
) -> dict[str, float]:
    model.eval()
    value_errors: list[float] = []
    policy_losses: list[float] = []
    for sample in samples:
        graph = encode_sample(sample)
        targets = build_supervised_targets(sample, graph)
        output = model(graph)
        if targets.value is not None:
            value_errors.append(abs(float(output["value"]) - float(targets.value)))
        if targets.policy is not None:
            if output["policy_logits"].numel() == 0:
                raise ValueError(f"{graph.sample_id}: policy label exists but there are no legal actions")
            loss = -(targets.policy * torch.log_softmax(output["policy_logits"], dim=0)).sum()
            policy_losses.append(float(loss))
    return {
        "value_mae": sum(value_errors) / len(value_errors) if value_errors else float("nan"),
        "policy_cross_entropy": sum(policy_losses) / len(policy_losses) if policy_losses else float("nan"),
        "value_samples": float(len(value_errors)),
        "policy_samples": float(len(policy_losses)),
    }
