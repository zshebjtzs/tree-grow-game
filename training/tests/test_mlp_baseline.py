import unittest

import torch

from test_feature_encoder import make_sample
from treegrow_ai.feature_encoder import encode_sample
from treegrow_ai.mlp_model import MODEL_VERSION, TreeGrowMLP
from treegrow_ai.mlp_supervision import build_supervised_targets
from treegrow_ai.mlp_trainer import label_coverage, train_epoch


class MLPBaselineTests(unittest.TestCase):
    def test_forward_outputs_value_and_one_logit_per_legal_action(self):
        sample = make_sample()
        graph = encode_sample(sample)
        model = TreeGrowMLP()
        model.eval()
        output = model(graph)
        self.assertEqual(model.config.model_version, MODEL_VERSION)
        self.assertEqual(output["value"].shape, torch.Size([]))
        self.assertTrue(-1.0 <= float(output["value"].detach()) <= 1.0)
        self.assertEqual(output["policy_logits"].shape, (len(sample["legalActions"]),))
        self.assertEqual(output["state_embedding"].shape, (64,))

    def test_empty_action_set_has_empty_policy_output(self):
        sample = make_sample()
        sample["legalActions"] = []
        graph = encode_sample(sample)
        output = TreeGrowMLP()(graph)
        self.assertEqual(output["policy_logits"].shape, (0,))

    def test_policy_distribution_maps_to_legal_action_order(self):
        sample = make_sample()
        sample["labels"]["teacherPolicy"] = {
            "kind": "search-root-distribution",
            "teacherId": "fixture-teacher",
            "perspective": "red",
            "temperature": 1.0,
            "actions": [
                {"action": {"parentNodeId": 12, "targetAreaId": 4}, "probability": 0.25},
                {"action": {"parentNodeId": 10, "targetAreaId": 2}, "probability": 0.75},
            ],
        }
        targets = build_supervised_targets(sample, encode_sample(sample))
        self.assertEqual(targets.policy.tolist(), [0.75, 0.25])
        self.assertIsNone(targets.value)

    def test_schema_v1_chosen_action_maps_to_one_hot_legal_target(self):
        sample = make_sample()
        sample["labels"]["teacherPolicy"] = {
            "kind": "chosen-action",
            "teacherId": "fixture-teacher",
            "perspective": "red",
            "actions": [
                {"action": {"parentNodeId": 10, "targetAreaId": 2}, "probability": 1.0}
            ],
        }
        targets = build_supervised_targets(sample, encode_sample(sample))
        self.assertEqual(targets.policy.tolist(), [1.0, 0.0])
        self.assertEqual(targets.policy_source, "chosen-action:fixture-teacher")

    def test_rejects_policy_action_outside_legal_action_set(self):
        sample = make_sample()
        sample["labels"]["teacherPolicy"] = {
            "kind": "chosen-action",
            "teacherId": "fixture-teacher",
            "perspective": "red",
            "actions": [
                {"action": {"parentNodeId": 10, "targetAreaId": 6}, "probability": 1.0}
            ],
        }
        with self.assertRaisesRegex(ValueError, "not legal"):
            build_supervised_targets(sample, encode_sample(sample))

    def test_rejects_malformed_chosen_action_cardinality_and_probability(self):
        sample = make_sample()
        sample["labels"]["teacherPolicy"] = {
            "kind": "chosen-action", "teacherId": "fixture-teacher",
            "perspective": "red", "actions": [],
        }
        with self.assertRaisesRegex(ValueError, "exactly one"):
            build_supervised_targets(sample, encode_sample(sample))
        sample["labels"]["teacherPolicy"]["actions"] = [
            {"action": {"parentNodeId": 10, "targetAreaId": 2}, "probability": 0.5}
        ]
        with self.assertRaisesRegex(ValueError, "must equal one"):
            build_supervised_targets(sample, encode_sample(sample))

    def test_outcome_is_converted_to_side_to_move_perspective(self):
        sample = make_sample()
        sample["labels"]["outcome"] = {
            "winner": "blue",
            "result": "win",
            "perspective": "red",
            "value": 1,
            "termination": "ruleset-terminal",
            "gameComplete": True,
        }
        target = build_supervised_targets(sample, encode_sample(sample))
        self.assertEqual(float(target.value), -1.0)
        self.assertEqual(target.value_source, "confirmed-outcome")

    def test_teacher_value_requires_explicit_normalized_scale(self):
        sample = make_sample()
        sample["labels"]["teacherValue"] = {
            "teacherId": "teacher-v1",
            "perspective": "red",
            "value": 120.0,
            "scale": "raw-evaluator-score",
        }
        with self.assertRaisesRegex(ValueError, "scale must explicitly"):
            build_supervised_targets(sample, encode_sample(sample))

    def test_one_epoch_trains_from_schema_v1_outcome_and_chosen_action(self):
        sample = make_sample()
        sample["labels"]["outcome"] = {
            "winner": "red", "result": "win", "perspective": "red",
            "value": 1, "termination": "ruleset-terminal", "gameComplete": True,
        }
        sample["labels"]["teacherPolicy"] = {
            "kind": "chosen-action", "teacherId": "unit-test-teacher",
            "perspective": "red",
            "actions": [
                {"action": {"parentNodeId": 10, "targetAreaId": 2}, "probability": 1.0}
            ],
        }
        model = TreeGrowMLP()
        optimizer = torch.optim.AdamW(model.parameters(), lr=1e-3)
        metrics = train_epoch(model, [sample], optimizer)
        self.assertEqual(metrics["steps"], 1.0)
        self.assertEqual(metrics["value_samples"], 1.0)
        self.assertEqual(metrics["policy_samples"], 1.0)

    def test_training_refuses_to_invent_missing_labels(self):
        sample = make_sample()
        self.assertEqual(label_coverage([sample]), {
            "samples": 1, "valueLabeled": 0, "policyLabeled": 0
        })
        model = TreeGrowMLP()
        optimizer = torch.optim.AdamW(model.parameters(), lr=1e-3)
        with self.assertRaisesRegex(ValueError, "no usable labels"):
            train_epoch(model, [sample], optimizer)


if __name__ == "__main__":
    unittest.main()
