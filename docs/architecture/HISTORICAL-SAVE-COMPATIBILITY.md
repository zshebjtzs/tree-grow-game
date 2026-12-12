# Historical Save Compatibility Gate

## Purpose

Separate four increasingly strict guarantees for historical saves:

1. **Readable** — the payload can be decoded and its known schema metadata migrated.
2. **Position restorable** — the saved map and current game state pass replay-save validation.
3. **Replayable** — the save contains a complete, non-empty action history that passes validation.
4. **Training eligible** — the replayable save also has an explicitly supported payload schema and matching map-generator and ruleset versions.

A save can be readable and position-restorable without being replayable or trainable. In particular, a snapshot-only save must never be treated as a complete action trajectory.

## API

`assessHistoricalSaveCompatibility(rawData, options)` returns:

- `status`: the four booleans above.
- `source`: original schema, game release, map-generator and ruleset version metadata.
- `migration`: the shared SaveMigration report.
- `history`: validated action count, completeness and ruleset version when replay validation succeeds.
- `validated`: null by default; when `includeValidated: true`, the validated replay representation is returned for trusted internal consumers such as the dataset collector, avoiding a second full validation pass.
- `reasons`: stable reason codes explaining every failed gate.

The function does not mutate or rewrite the source payload. It delegates schema normalization to `SaveMigration` and structural/semantic replay checks to `ReplaySaveValidator`; it does not duplicate either implementation.

## Training admission rules

A save is eligible only when all of the following hold:

- Its payload schema version is explicitly supported (currently 1 or 2).
- Its history is complete and contains at least one validated action.
- Its map-generator version is known and equals the explicitly selected target version.
- Its save-level and history-level ruleset versions are both known and equal the explicitly selected target version.
- Save-level and history-level ruleset metadata do not conflict.

The caller must provide `expectedRulesetVersion`. The current map-generator version is the default target, but callers may override it for controlled compatibility checks.

The game release version is reported as provenance, not inferred from package metadata. A missing `gameVersion` alone does not override explicit schema, map-generator and ruleset evidence; a missing schema or semantic version does block training admission.

## Current scope and limitations

- Payload schemas 1 and 2 are accepted by the existing migration layer.
- Map-generator version 1 is the current runtime version.
- Ruleset compatibility is caller-selected because the stable integration branch does not yet expose a shared ruleset-version constant.
- This gate classifies one decoded save. It does not hash raw file bytes, archive source files, create dataset splits, or start training.
- Passing this gate is a necessary admission condition, not a guarantee that every historical save format has been discovered. Each newly supported format still needs a representative fixture and regression test.
