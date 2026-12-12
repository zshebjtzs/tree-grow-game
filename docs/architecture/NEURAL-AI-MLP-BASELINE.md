# TreeGrow MLP Baseline

状态：N2-D MLP Baseline 实现与 CI dry-run 验收通过；当前没有训练出可报告棋力的模型。

## 1. Purpose

This is the non-message-passing control model for the later heterogeneous GNN
comparison. It intentionally ignores all graph edge tensors. It tests whether
simple pooled node statistics and per-action features can support the baseline
Value/Policy task before adding relational message passing.

Model version: `treegrow-mlp-baseline-v1`.

Input feature version: `treegrow-hetero-graph-v1`.

## 2. Architecture

### Position encoder

For Area and Growth independently, calculate feature-wise mean and maximum.
Concatenate:

- Area mean (8) + Area max (8)
- Growth mean (8) + Growth max (8)
- Three bounded counts: Area count, Growth count, legal-action count

The state vector has 35 dimensions and is passed through a two-layer MLP
(default hidden dimension 64) to produce a 64-dimensional position embedding.

The encoder does not read Area spatial edges, Growth parent/child edges, or
occupancy edges. This is intentional: it is the baseline control condition.

### Value head

A small MLP maps the position embedding to one scalar in [-1, 1], interpreted
from the side-to-move perspective. It is a learned score, not automatically a
calibrated win probability.

### Policy head

For each action already supplied by the authoritative rule engine, concatenate:

- Position embedding (64)
- Selected parent Growth feature (8)
- Selected target Area feature (8)

A shared MLP produces one logit per legal action. The candidate order is exactly
the source `legalActions` order preserved by N2-C. Softmax is applied only over
these legal candidates by the loss/inference consumer. An empty legal-action set
produces an empty logits tensor.

No fixed board-size output layer is used. The network cannot generate an action
or change the legal-action set.

## 3. Supervision contract

`mlp_supervision.build_supervised_targets` converts only explicit Schema v1
labels. Targets are transformed into side-to-move perspective.

### Value

- Confirmed outcome: accepted only when `gameComplete == true` and the result
  is a consistent win/loss/draw. Draw maps to 0; win/loss maps to +1/-1.
- Teacher value: accepted only when its scale is explicitly
  `normalized[-1,1]` or `[-1,1]`, its perspective is explicit, and its value
  is finite and within the range. Other raw evaluator scales are rejected
  rather than guessed or mixed.
- A sample cannot supply both outcome and teacherValue in this first baseline.

### Policy

- `search-root-distribution`: action probabilities are aligned by
  (parentNodeId, targetAreaId) to the N2-C legal-action order. Non-legal actions,
  negative probabilities and non-normalized distributions are rejected.
- `chosen-action`: Schema v1 encodes this as an `actions` array containing
  exactly one action with probability 1.0. It becomes a one-hot target and is
  never mislabeled as a root visit distribution.
- Policy perspective must equal the sample sideToMove.

The Python adapter consumes the same Schema v1 representation enforced by the
JavaScript Collector; it does not accept a private singular-action variant.

### Loss

- Value: Smooth L1.
- Policy: soft-target cross entropy over legal-action logits.
- The two task losses have explicit weights; no auxiliary losses are enabled.

The trainer refuses to run an epoch with no usable labels. No synthetic,
heuristic, random, or inferred targets are created by the training code.

## 4. Reproducibility and checkpoint

The CLI fixes Python and PyTorch random seeds and records model/feature version,
seed, model config, per-epoch train/validation metrics and label coverage in
the checkpoint. The current baseline uses AdamW (learning rate 1e-3,
weight decay 1e-4). Dataset loading still validates the complete N1-D manifest
before training.

Dry-run:

```bash
python -m treegrow_ai.mlp_baseline_cli --input-dir ./dataset-export --dry-run
```

Supervised training (only after labeled data is available):

```bash
python -m treegrow_ai.mlp_baseline_cli --input-dir ./dataset-export --train --epochs 20 --seed 20261130 --output ./artifacts/mlp-baseline.pt
```

## 5. Current data limitation

The N1 Position Suite contains 25 deterministic positions with label placeholders
(`teacherPolicy`, `teacherValue`, and `outcome` are null). It can verify model
shape, legal-action alignment, deterministic forward execution and feature
compatibility, but cannot support supervised optimization or any meaningful
generalization/playing-strength claim.

The current CI runs the dry-run over the freshly exported 25-position suite and
expects zero labels. This validates the model pipeline while preserving the
no-fabricated-label rule. N2-D cannot be called a trained baseline until
provenance-bearing teacher labels or confirmed outcomes are collected and a
separate train/validation/test experiment is completed.

## 6. Validation boundary

- No game rules or legal-action generation are reimplemented.
- No runtime JavaScript integration is added.
- No model is loaded by the game.
- No self-play, AI-vs-AI tournament or batch match generation is run.
- MLP ignores graph edges by design; N2-E will use the same feature contract
  and dataset splits for a controlled architecture comparison.

## 7. CI acceptance

- Dedicated workflow: [Neural AI Python #46282666358](https://github.com/zshebjtzs/tree-grow-game/actions/runs/46282666358) — success.
- Python unit tests: 33 passed after the Schema v1 chosen-action contract correction.
- Existing JavaScript Position Suite was regenerated, verified by the Python Schema v1 loader, and encoded with N2-C before model inference.
- Forward pass: Train 20/20 positions, Validation 3/3, Test 2/2.
- Policy logits align with the authoritative legal-action list: Train 193, Validation 10, Test 9.
- Label coverage: zero Value and Policy labels in all three splits.
- `trainingPerformed: false`; no optimizer step, checkpoint or claimed model metric was produced.
- Project CI: [#46282666333](https://github.com/zshebjtzs/tree-grow-game/actions/runs/46282666333) — previous success. Latest project CI [#46283708183](https://github.com/zshebjtzs/tree-grow-game/actions/runs/46283708183) — success; tournament steps were skipped.
- Latest Python CI [#46283708220](https://github.com/zshebjtzs/tree-grow-game/actions/runs/46283708220) — success; 33 tests passed, including Schema v1 chosen-action mapping and malformed-label rejection.

The first successful forward pass validates architecture and interface compatibility only. It does not establish a trained baseline, playing strength, or generalization.
