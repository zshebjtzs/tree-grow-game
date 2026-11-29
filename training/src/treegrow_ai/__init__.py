"""TreeGrow offline AI training package."""

from .feature_encoder import (
    FEATURE_VERSION,
    EncodedHeteroGraph,
    EncodedHeteroGraphBatch,
    collate_hetero_graphs,
    encode_sample,
    encode_samples,
)
from .mlp_model import MLPConfig, MODEL_VERSION, TreeGrowMLP

__version__ = "0.2.0"

__all__ = [
    "FEATURE_VERSION",
    "EncodedHeteroGraph",
    "EncodedHeteroGraphBatch",
    "collate_hetero_graphs",
    "encode_sample",
    "encode_samples",
    "MLPConfig",
    "MODEL_VERSION",
    "TreeGrowMLP",
]
