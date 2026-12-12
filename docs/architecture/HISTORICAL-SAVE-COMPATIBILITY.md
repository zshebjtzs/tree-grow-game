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

## Compatibility evidence matrix

The matrix distinguishes code-supported schemas from formats backed by an actual retained source file. A schema being accepted by migration does not by itself establish that every historical release using that schema is compatible.

| Evidence / fixture | Source confidence | Readable | Position restorable | Replayable | Training eligible |
|---|---|---:|---:|---:|---:|
| Schema v1 migration fixtures | Synthetic regression fixtures | Yes, for covered shapes | Covered by tests | Depends on complete history | Only with complete history and matching semantic versions |
| Schema v2 current-format fixture | Synthetic regression fixture | Yes | Yes | Depends on complete history | Only with complete history and matching semantic versions |
| v1.7.0 snapshot example | Synthetic example; not a raw historical archive | Yes | Yes | No | No |
| Previously supplied legacy snapshot | Real user-supplied sample observed during the compatibility fix; original bytes are not retained in this repository | Yes; user confirmed loading works after the fix | Yes | No complete matchHistory was present | No |

### Runtime admission contract

- Supported payload schema values: 1 and 2.
- Current map-generator version: 1; a save must explicitly declare the same value.
- Current ruleset version: supplied by the collector from RuleEngine and must match both save-level and history-level metadata.
- Missing game release metadata is retained as unknown; package.json version is not used to infer it.
- Missing schema or semantic-version metadata blocks training admission even when the position can be restored.
- A snapshot-only save is useful for restore/regression testing, but is not a trajectory and must not produce policy-training samples.

### Real-archive coverage gap

The original raw bytes of the previously supplied legacy save are not currently checked into the repository or available in the active Project file set. Its observed structure and successful restore are recorded above, but the synthetic v1.7.0 example must not be presented as that original file. To claim release-level compatibility for v1.7.x or any 2.0.x release, retain at least one consented raw archive per relevant schema/semantic version and add its hash, origin, expected classification and regression test to the compatibility corpus.

## Raw archive provenance

The neural save-history collector hashes the exact input bytes before decoding. Every imported-file report entry records the basename, SHA-256, byte length and encoding. Derived samples carry the same raw archive hash and encoding in their `source` metadata. Compatibility-rejected and malformed files also retain archive metadata in the report, while missing paths are reported without a hash.

The raw archive is not copied into the dataset. If two byte-different files represent the same semantic game, their per-file report entries preserve both hashes; the dataset validator may quarantine duplicate sample IDs, so the report remains the authoritative one-to-many source mapping.
