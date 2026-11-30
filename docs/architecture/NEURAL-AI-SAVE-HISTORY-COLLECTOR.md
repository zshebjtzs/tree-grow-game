# Save-History Teacher Label Collector

状态：首版实现；等待 CI 验收与真实存档验证。

## Purpose

`scripts/collect-ai-save-history.js` imports existing, complete TreeGrow save histories and derives Schema v1 training samples. It does not create, advance, or simulate a new match.

The import pipeline:

1. Decode the native `.sav` container or plain JSON.
2. Validate the full save and history chain with `ReplaySaveValidator`.
3. Require a complete, non-empty history, matching ruleset version, and the current explicit map-generator version.
4. Reconstruct each historical pre-action state.
5. Recompute the complete legal-action list through the existing `TreeGrowAIAdapter`.
6. Run the configured teacher AI on that historical state and record its selected legal action as Schema v1 `chosen-action`.
7. Attach Outcome only when the final history snapshot is terminal and both `lastMatchResult` and a finished `MatchTracker` agree on the winner and victory event.
8. Run all generated samples through the existing N1-C Collector; invalid samples are quarantined.
9. Export the accepted samples and a separate report. N1-D splitting remains a separate command and still requires at least three independent groups.

## Usage

One or more existing save files can be imported:

```bash
npm run collect:ai-save-history -- --input ./match-a.sav --input ./match-b.sav --output ./dataset/save-history.json --difficulty hard
```

The command writes:

- `save-history.json`: accepted Schema v1 samples only.
- `save-history.json.report.json`: per-file import summary, skipped positions, failures and N1-C quarantine details.

A non-zero exit code is returned if any input failed, any sample was quarantined, or no sample was accepted. The report is retained for diagnosis.

After accumulating enough independent games/maps, combine approved samples and run the existing N1-D splitter:

```bash
npm run split:ai-dataset -- --input ./dataset/combined.json --output-dir ./dataset/split --seed save-history-v1
```

The splitter independently revalidates every sample and checks grouping leakage.

## Label semantics and limitations

- Teacher Policy is `chosen-action`, not a search-root probability distribution. The selected move is stored as a one-hot target only after verifying it belongs to the rule-generated legal-action set.
- The teacher ID includes the configured AI difficulty and rules version. Search budget, completed depth, node count and decision-completeness metadata are retained where available.
- Re-running a teacher on a historical position is offline inference, not self-play: no action is applied to the historical state and no new game is generated.
- The teacher label describes the current AI's preference, not ground-truth optimal play.
- Teacher Value remains null. Raw PositionEvaluator scores are not silently normalized.
- Outcome is attached only to a validated complete terminal history with a consistent MatchTracker victory event. Unfinished or incomplete histories receive no Outcome label.
- Player names, account identifiers, local file paths and save filenames are not copied into samples. Game IDs are content-derived hashes of gameplay state and history.
- Map seed is null when the save does not carry a reproducible generation seed. The split group then uses a hash of the verified map topology.
- A single save normally contributes only one independent game group; it is not enough to create train/validation/test splits. Multiple independent groups are required.

## Safety and validation boundary

- The collector reads existing files only.
- It never invokes the tournament runner, self-play, AI-vs-AI match generation, or the game runtime.
- It does not alter the source save.
- The authoritative ReplaySaveValidator, TreeGrowAIAdapter and N1-C Collector remain the validation authorities.
- The resulting samples are not considered training-ready until the N1-D manifest export is successfully produced and reviewed.


## CI acceptance

- Project CI [#46286943464](https://github.com/zshebjtzs/tree-grow-game/actions/runs/46286943464): success; the complete JavaScript test/build/Pages workflow passed.
- Neural AI Python CI [#46286943483](https://github.com/zshebjtzs/tree-grow-game/actions/runs/46286943483): success; the existing 25-position cross-language loader/encoder/MLP smoke test passed.
- New JavaScript tests cover teacher-label generation from a validated history, preservation of the original history, rejection of incomplete history and mismatched map-generator versions, no fabricated Outcome on unfinished games, and acceptance of Outcome only when terminal result and finished tracker agree.
- AI-vs-AI tournament and result-upload steps were skipped.
- CI validates the adapter using a deterministic test fixture. No real user save has been imported and no MLP training has been performed.


## Output integrity and quality report

The collector creates missing parent directories and writes standards-compliant JSON with a real trailing newline. The report includes label coverage, unique game/map-group counts, and distributions of completed search depth and tactical-decision completion. These are descriptive diagnostics; they do not certify that a dataset is large or independent enough for training.


## Teacher tactical telemetry

The collector preserves the current AIController's observational search metadata inside `labels.teacherPolicy.searchConfig`:

- `decisionReason`
- `tacticalSignals.immediateWinningMove`
- `structuralDefense` and `structuralRiskDetected`
- `forcedWinInTwoMoves` and `forcedMaterialGainInTwoMoves`
- `forcedTacticalSequenceInThreeMoves`
- `counterattackSequence`, `inducementValidated`, and `sacrificeValidated`

Unavailable fields remain null. These values describe what the teacher reported for that decision; they are not independent oracle labels. The quality analyzer separates positive detections, false signals from a complete tactical decision, false signals from an incomplete decision (unresolved), and missing telemetry (unknown). This telemetry must not be merged into the explicit `labels.tactical` ground-truth coverage.
