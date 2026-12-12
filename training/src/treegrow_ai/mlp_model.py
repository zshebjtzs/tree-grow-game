"""A graph-pooling MLP baseline for TreeGrow positions and legal actions.

This model deliberately ignores graph connectivity. It is a control baseline
for later comparison with relation-aware heterogeneous GNNs.
"""

from __future__ import annotations

from dataclasses import dataclass

import torch
from torch import Tensor, nn

from .feature_encoder import EncodedHeteroGraph, FEATURE_VERSION

MODEL_VERSION = "treegrow-mlp-baseline-v1"
STATE_INPUT_DIM = 35
STATE_EMBED_DIM = 64
ACTION_INPUT_DIM = STATE_EMBED_DIM + 8 + 8


@dataclass(frozen=True)
class MLPConfig:
    feature_version: str = FEATURE_VERSION
    model_version: str = MODEL_VERSION
    hidden_dim: int = STATE_EMBED_DIM
    dropout: float = 0.0


class TreeGrowMLP(nn.Module):
    """Graph-statistics MLP with shared per-legal-action scoring."""

    def __init__(self, config: MLPConfig | None = None) -> None:
        super().__init__()
        self.config = config or MLPConfig()
        if self.config.feature_version != FEATURE_VERSION:
            raise ValueError(f"unsupported feature version: {self.config.feature_version}")
        if self.config.hidden_dim < 8:
            raise ValueError("hidden_dim must be >= 8")
        if not 0.0 <= self.config.dropout < 1.0:
            raise ValueError("dropout must be in [0, 1)")

        hidden = self.config.hidden_dim
        self.state_encoder = nn.Sequential(
            nn.Linear(STATE_INPUT_DIM, hidden),
            nn.ReLU(),
            nn.Dropout(self.config.dropout),
            nn.Linear(hidden, hidden),
            nn.ReLU(),
        )
        self.value_head = nn.Sequential(
            nn.Linear(hidden, hidden // 2),
            nn.ReLU(),
            nn.Linear(hidden // 2, 1),
            nn.Tanh(),
        )
        self.policy_head = nn.Sequential(
            nn.Linear(ACTION_INPUT_DIM if hidden == STATE_EMBED_DIM else hidden + 16, hidden),
            nn.ReLU(),
            nn.Linear(hidden, hidden // 2),
            nn.ReLU(),
            nn.Linear(hidden // 2, 1),
        )

    @staticmethod
    def _pool(features: Tensor) -> tuple[Tensor, Tensor]:
        if features.shape[0] == 0:
            zeros = torch.zeros(features.shape[1], dtype=features.dtype, device=features.device)
            return zeros, zeros
        return features.mean(dim=0), features.max(dim=0).values

    def _state_vector(self, graph: EncodedHeteroGraph) -> Tensor:
        if graph.feature_version != self.config.feature_version:
            raise ValueError(
                f"expected {self.config.feature_version}, got {graph.feature_version}"
            )
        area_mean, area_max = self._pool(graph.area_features)
        growth_mean, growth_max = self._pool(graph.growth_features)
        counts = torch.tensor(
            [
                min(1.0, graph.area_features.shape[0] / 100.0),
                min(1.0, graph.growth_features.shape[0] / 100.0),
                min(1.0, graph.legal_action_ids.shape[0] / 100.0),
            ],
            dtype=graph.area_features.dtype,
            device=graph.area_features.device,
        )
        return torch.cat((area_mean, area_max, growth_mean, growth_max, counts), dim=0)

    def forward(self, graph: EncodedHeteroGraph) -> dict[str, Tensor]:
        state = self._state_vector(graph)
        state_embedding = self.state_encoder(state)
        value = self.value_head(state_embedding).squeeze(-1)

        action_count = graph.legal_action_edge_index.shape[1]
        if action_count == 0:
            policy_logits = torch.empty(
                (0,), dtype=state_embedding.dtype, device=state_embedding.device
            )
        else:
            growth_indices = graph.legal_action_edge_index[0]
            area_indices = graph.legal_action_edge_index[1]
            candidate_features = torch.cat(
                (
                    state_embedding.unsqueeze(0).expand(action_count, -1),
                    graph.growth_features[growth_indices],
                    graph.area_features[area_indices],
                ),
                dim=1,
            )
            policy_logits = self.policy_head(candidate_features).squeeze(-1)

        return {
            "value": value,
            "policy_logits": policy_logits,
            "state_embedding": state_embedding,
        }
