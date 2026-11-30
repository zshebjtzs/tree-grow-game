"""Encode and summarize a complete N1-D export with the N2-C feature contract."""

from __future__ import annotations

import argparse
import json

from .dataset import load_dataset_export
from .feature_encoder import FEATURE_VERSION, collate_hetero_graphs, encode_samples


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input-dir", required=True, help="N1-D export directory")
    args = parser.parse_args()

    datasets = load_dataset_export(args.input_dir)
    summary = {"featureVersion": FEATURE_VERSION, "splits": {}}

    for split_name, dataset in datasets.items():
        graphs = encode_samples([dataset[index] for index in range(len(dataset))])
        split_summary = {
            "sampleCount": len(graphs),
            "areaNodeCount": sum(graph.area_features.shape[0] for graph in graphs),
            "growthNodeCount": sum(graph.growth_features.shape[0] for graph in graphs),
            "spatialEdgeCount": sum(graph.area_spatial_edge_index.shape[1] for graph in graphs),
            "treeEdgeCount": sum(graph.growth_parent_to_child_edge_index.shape[1] for graph in graphs),
            "legalActionCount": sum(graph.legal_action_ids.shape[0] for graph in graphs),
        }
        if graphs:
            batch = collate_hetero_graphs(graphs)
            split_summary["batchAreaNodeCount"] = int(batch.area_features.shape[0])
            split_summary["batchGrowthNodeCount"] = int(batch.growth_features.shape[0])
            split_summary["batchLegalActionCount"] = int(batch.legal_action_ids.shape[0])
        summary["splits"][split_name] = split_summary

    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
