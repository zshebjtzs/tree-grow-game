# Save Migration Architecture

## Purpose

Keep historical saves readable while giving the game, replay importer and future training-data pipeline one canonical in-memory representation. Migration is deterministic and never rewrites the user's source file.

## Version dimensions

These versions are independent and must not be conflated:

- **Payload schema** — `schemaVersion` describes the serialized JSON structure.
- **Game release** — `gameVersion` identifies the application release that produced the save. Older files may not record it; unknown is represented as `null`.
- **Map generator** — `mapGeneratorVersion` identifies how `mapSeeds` were produced.
- **Ruleset** — `rulesetVersion` identifies the rules used by the recorded match (currently recoverable from `matchHistory.rulesetVersion` when present).
- **Container format** — the `TGSV` header and compression are handled by `SaveCodec`; this is not the payload schema.

A missing value is unknown, not a value inferred from the current application.

## Migration flow

```text
Raw file bytes
    |
    v
SaveCodec.decodeSaveFile
    |
    v
Raw payload (preserved; never mutated)
    |
    v
SaveMigration.migrateSaveData
    |-- validate known source metadata
    |-- normalize v1.7-style bare red/blue playersConfig
    |-- derive player configuration from legacy fields when absent
    |-- emit source-version and migration report
    v
Canonical in-memory payload
    |-- game loader
    |-- ReplaySaveValidator
    v
Validated game / replay state
```

The canonical payload keeps the original `schemaVersion` and other source fields, while exposing `playersConfig` in the normalized bare red/blue map expected by the current application. The migration report is separate from the payload:

- `source`: source schema, game release, map-generator and ruleset versions; unavailable values remain `null`.
- `targetSchemaVersion`: the canonical in-memory schema target.
- `migrations`: deterministic migration IDs and the source fields used.
- `unknownSourceFields`: version dimensions that were not recorded.

An explicit but malformed `playersConfig` is rejected. The migrator does not silently discard it and fall back to legacy fields.

## Training-data boundary

Keep four layers separate:

1. **Raw** — original `.sav` / replay bytes, immutable and retained as provenance.
2. **Canonical** — validated, migrated records plus migration report.
3. **Dataset** — extracted decision states, legal actions, selected actions and outcomes.
4. **Experiments** — derived splits, labels, model versions and evaluation results.

Never overwrite Raw with Canonical. If a source field was absent, retain it as unknown in provenance; do not fabricate a game release, map-generator version, ruleset version, timestamp or action label. A gameplay compatibility fallback is not ground truth for training.

## Current compatibility scope

- Payload schema versions 1 and 2 are accepted.
- Current v1.7.0 saves store `playersConfig` as a bare `{ red, blue }` mapping.
- Older saves without `playersConfig` derive the match setup from `isAIMode`, `playerSide` and `difficulty`.
- Both the normal game loader and replay validator use the same migration entry point.
- Migration does not start training or alter the original save.
