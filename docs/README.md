# Documentation Index

This directory separates current implementation guidance from historical engineering records.

## Current documentation

- [Multi-mode Architecture](./architecture/MULTI-MODE-ARCHITECTURE.md): TreeGrow 2.0 target architecture, mode/ruleset boundaries, shared infrastructure, compatibility strategy, and staged migration roadmap.
- [AI Architecture](./architecture/AI-ARCHITECTURE.md): current AI decision pipeline, adapter contract, search-engine boundary, and six difficulty budgets.
- [Neural AI Roadmap](./architecture/NEURAL-AI-ROADMAP.md): neural-network research, heterogeneous graph representation, hybrid search, model lifecycle, and staged validation.
- [Neural AI Dataset Schema](./architecture/NEURAL-AI-DATASET-SCHEMA.md): versioned training-sample contract, state/topology representation, legal actions, label provenance, and dataset split rules.
- [Neural AI Dataset Collector](./architecture/NEURAL-AI-DATASET-COLLECTOR.md): Schema v1 collection API, authoritative validation, quarantine reports, and JSON CLI.
- [Neural AI Dataset Split & Export](./architecture/NEURAL-AI-DATASET-SPLIT-EXPORT.md): leakage-safe group splitting, deterministic manifests, SHA-256 integrity checks, and reproducible JSON exports.
- [Neural AI Position Suite](./architecture/NEURAL-AI-POSITION-SUITE.md): fixed-position coverage, existing benchmark fixtures, validation requirements, and N1-B acceptance criteria.
- [Neural AI Training Environment](./architecture/NEURAL-AI-TRAINING-ENVIRONMENT.md): isolated Python/PyTorch baseline, Schema v1 Dataset Loader, manifest verification, and cross-language CI.
- [Neural AI Feature Encoder](./architecture/NEURAL-AI-FEATURE-ENCODER.md): versioned Area/Growth heterogeneous graph features, typed relations, legal-action indexing, and variable-size graph batching.
- [Neural AI MLP Baseline](./architecture/NEURAL-AI-MLP-BASELINE.md): non-message-passing control model, provenance-aware Value/Policy targets, supervised training gates, and label-coverage requirements.
- [Neural AI Dataset Quality](./architecture/NEURAL-AI-DATASET-QUALITY.md): independent-group and position diversity, label consistency, tactical coverage, teacher-search telemetry, and structural readiness diagnostics.
- [Neural AI Save-History Collector](./architecture/NEURAL-AI-SAVE-HISTORY-COLLECTOR.md): validated existing save histories, offline teacher inference, outcome provenance, and N1-C collection.
- [Interactive Tutorial](./systems/INTERACTIVE-TUTORIAL.md): current tutorial flow, isolated runtime, and implementation constraints.

## Architecture tracking

- [Issue #30 — Multi-mode architecture and integration](https://github.com/zshebjtzs/tree-grow-game/issues/30): implementation phases, decisions, and acceptance tracking.
- [Issue #44 — Neural AI and hybrid search](https://github.com/zshebjtzs/tree-grow-game/issues/44): neural-network research, training data, evaluation, and hybrid-search implementation.
- [Issue #25 — Classic, Campaign, and Quick modes](https://github.com/zshebjtzs/tree-grow-game/issues/25): product and gameplay design for each mode.

## Historical archive

The archive preserves records from completed development stages. These documents describe the code, assumptions, test results, and plans at the time they were written. They are retained for traceability and should not be treated as current implementation specifications without checking the current source code.

### AI

- [AI A0 Audit](./archive/ai/AI-A0-AUDIT.md)
- [AI A5 Evaluation](./archive/ai/AI-A5-EVALUATION.md)
- [AI A8 Audit](./archive/ai/AI-A8-AUDIT.md)
- [AI Evaluation Plan](./archive/ai/AI-EVALUATION-PLAN.md)
- [AI F0 Technical Baseline](./archive/ai/AI-F0-TECHNICAL-BASELINE.md)
- [AI F2 Difficulty Profiles](./archive/ai/AI-F2-DIFFICULTY-PROFILES.md)
- [AI F3 Search Engine](./archive/ai/AI-F3-SEARCH-ENGINE.md)
- [AI F4 Decision Feedback](./archive/ai/AI-F4-DECISION-FEEDBACK.md)

### Replay and saves

- [Replay/Save F3–F5 Acceptance](./archive/replay/REPLAY-SAVE-F3-F5-ACCEPTANCE.md)
- [Replay/Save Performance Baseline](./archive/replay/REPLAY-SAVE-PERFORMANCE-BASELINE.md)
