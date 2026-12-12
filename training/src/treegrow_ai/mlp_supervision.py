"""Strict conversion of provenance-bearing Schema v1 labels to MLP targets."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Mapping

import torch
from torch import Tensor

from .feature_encoder import EncodedHeteroGraph


@dataclass(frozen=True)
class SupervisedTargets:
    value: Tensor | None
    policy: Tensor | None
    value_source: str | None
    policy_source: str | None


def build_supervised_targets(
    sample: Mapping[str, Any],
    graph: EncodedHeteroGraph,
) -> SupervisedTargets:
    """Build side-to-move targets without inventing or silently rescaling labels."""
    labels = sample.get("labels")
    if not isinstance(labels, dict):
        raise ValueError(f"{graph.sample_id}: labels must be an object")

    value_target: Tensor | None = None
    value_source: str | None = None
    outcome = labels.get("outcome")
    if outcome is not None:
        if not isinstance(outcome, dict) or outcome.get("gameComplete") is not True:
            raise ValueError(f"{graph.sample_id}: outcome must be a confirmed complete game")
        result = outcome.get("result")
        winner = outcome.get("winner")
        if result == "draw" and winner is None:
            value = 0.0
        elif result == "win" and winner in ("red", "blue"):
            value = 1.0 if winner == graph.side_to_move else -1.0
        else:
            raise ValueError(f"{graph.sample_id}: unsupported or inconsistent outcome")
        value_target = torch.tensor(value, dtype=torch.float32)
        value_source = "confirmed-outcome"

    teacher_value = labels.get("teacherValue")
    if teacher_value is not None:
        if not isinstance(teacher_value, dict):
            raise ValueError(f"{graph.sample_id}: teacherValue must be an object")
        if teacher_value.get("scale") not in ("normalized[-1,1]", "[-1,1]"):
            raise ValueError(
                f"{graph.sample_id}: teacherValue scale must explicitly be normalized[-1,1]"
            )
        perspective = teacher_value.get("perspective")
        value = teacher_value.get("value")
        if perspective not in ("red", "blue") or isinstance(value, bool) or not isinstance(value, (int, float)):
            raise ValueError(f"{graph.sample_id}: malformed teacherValue")
        if not -1.0 <= float(value) <= 1.0:
            raise ValueError(f"{graph.sample_id}: normalized teacherValue must be in [-1,1]")
        if value_target is not None:
            raise ValueError(f"{graph.sample_id}: choose outcome or teacherValue, not both")
        if perspective != graph.side_to_move:
            value = -float(value)
        value_target = torch.tensor(float(value), dtype=torch.float32)
        value_source = f"teacher-value:{teacher_value.get('teacherId', 'unknown')}"

    policy_target: Tensor | None = None
    policy_source: str | None = None
    teacher_policy = labels.get("teacherPolicy")
    if teacher_policy is not None:
        if not isinstance(teacher_policy, dict):
            raise ValueError(f"{graph.sample_id}: teacherPolicy must be an object")
        if teacher_policy.get("perspective") != graph.side_to_move:
            raise ValueError(f"{graph.sample_id}: teacherPolicy perspective must equal sideToMove")
        legal = {
            (int(parent), int(area)): index
            for index, (parent, area) in enumerate(graph.legal_action_ids.tolist())
        }
        target = torch.zeros(len(legal), dtype=torch.float32)
        kind = teacher_policy.get("kind")
        if kind == "search-root-distribution":
            actions = teacher_policy.get("actions")
            if not isinstance(actions, list) or not actions:
                raise ValueError(f"{graph.sample_id}: policy distribution must contain actions")
            for item in actions:
                action = item.get("action") if isinstance(item, dict) else None
                probability = item.get("probability") if isinstance(item, dict) else None
                if not isinstance(action, dict):
                    raise ValueError(f"{graph.sample_id}: malformed policy action")
                key = (action.get("parentNodeId"), action.get("targetAreaId"))
                if key not in legal:
                    raise ValueError(f"{graph.sample_id}: policy references a non-legal action")
                if isinstance(probability, bool) or not isinstance(probability, (int, float)):
                    raise ValueError(f"{graph.sample_id}: invalid policy probability")
                if probability < 0:
                    raise ValueError(f"{graph.sample_id}: negative policy probability")
                target[legal[key]] += float(probability)
            if not torch.isclose(target.sum(), torch.tensor(1.0), atol=1e-5, rtol=0):
                raise ValueError(f"{graph.sample_id}: policy probabilities must sum to one")
            policy_source = f"search-root-distribution:{teacher_policy.get('teacherId', 'unknown')}"
        elif kind == "chosen-action":
            # Schema v1 represents every policy as an actions array, including
            # one-hot chosen-action supervision. Do not accept a private
            # singular-action shape that the JavaScript Collector rejects.
            actions = teacher_policy.get("actions")
            if not isinstance(actions, list) or len(actions) != 1:
                raise ValueError(f"{graph.sample_id}: chosen-action must contain exactly one action")
            item = actions[0]
            action = item.get("action") if isinstance(item, dict) else None
            probability = item.get("probability") if isinstance(item, dict) else None
            if not isinstance(action, dict):
                raise ValueError(f"{graph.sample_id}: chosen-action must include action")
            if isinstance(probability, bool) or not isinstance(probability, (int, float)) or float(probability) != 1.0:
                raise ValueError(f"{graph.sample_id}: chosen-action probability must equal one")
            key = (action.get("parentNodeId"), action.get("targetAreaId"))
            if key not in legal:
                raise ValueError(f"{graph.sample_id}: chosen action is not legal")
            target[legal[key]] = 1.0
            policy_source = f"chosen-action:{teacher_policy.get('teacherId', 'unknown')}"
        else:
            raise ValueError(f"{graph.sample_id}: unsupported teacherPolicy kind")
        policy_target = target

    return SupervisedTargets(value_target, policy_target, value_source, policy_source)
