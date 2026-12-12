# Neural AI Save-History Batch Import

Status: immutable save-history batches are supported by the N1 save-history collector.

## 1. Recommended workflow

Place historical save files in a local inbox directory, then run:

```bash
npm run collect:ai-save-history -- \
  --input-dir ./dataset/inbox \
  --batch-root ./dataset/batches \
  --difficulty hard
```

Directory discovery is non-recursive and considers regular files ending in `.sav`, `.tgsv`, or `.json`. Files are processed in deterministic filename order. Unsupported files and subdirectories are ignored.

The collector creates one immutable batch directory under the batch root:

```text
dataset/batches/
  tg-save-batch-<stable-id>/
    samples.json
    report.json
    batch-manifest.json
```

The samples file uses the existing Schema v1 dataset envelope. The report records per-file compatibility decisions, accepted games, duplicate archives, duplicate histories, failures, and label/search coverage. The batch manifest records the stable batch identity, teacher/runtime versions, source archive hashes, sample-set hash, input counts, and byte hashes for the exported samples/report files. Existing manifests and output-file hashes are checked before their source archives are trusted by the import registry.

## 2. Incremental and idempotent imports

The collector scans existing batch manifests under `--batch-root` before processing new inputs.

- A byte-identical archive already present in an earlier batch is skipped before replay validation and teacher inference.
- A byte-identical archive repeated in the current inbox is processed once.
- Two differently encoded files that reconstruct the same complete game history are classified as duplicate histories; only the first is teacher-labeled.
- The generic `sourceId` is not used as an archive identity. Accepted samples retain `source.rawSaveSha256`, raw byte size, and encoding.
- If every discovered archive was imported previously under the same teacher/runtime configuration, the command exits successfully without creating another batch. A different difficulty or importer/runtime version creates a distinct batch so the same history can receive a separate teacher label set.
- Batch directories are never overwritten. A conflicting existing batch directory causes the command to fail.

The batch ID is deterministic for the unique source archive hash set and the save-history importer, collector, teacher, ruleset, rules, map-generator, feature, and difficulty configuration. The configuration fingerprint is also used by the import registry: the same archive may be imported again under a different teacher difficulty or importer version. Sample IDs include the teacher identity so alternate teacher labels do not collide when batches are later assembled. `createdAt` is informational and is not part of the batch identity. The identity hash is a reproducibility identifier, not a cryptographic signature. The separate samples/report file hashes detect accidental modification or incomplete batch directories; they are not tamper-proof signatures.

## 3. Legacy explicit-file workflow

The existing workflow remains supported:

```bash
npm run collect:ai-save-history -- \
  --input ./saves/match-001.sav \
  --input ./saves/match-002.sav \
  --output ./dataset/save-history-samples.json \
  --difficulty hard
```

This writes the samples file and its adjacent `.report.json` file as before. It does not use the batch registry; use `--batch-root` when incremental, append-only collection is required.

## 4. Data and privacy boundaries

- Only normalized game positions, labels, and minimal source provenance enter samples.
- Absolute local paths, account identifiers, and player names are not copied into dataset output.
- Raw save files remain in the user's local inbox and are not copied into batch directories.
- Large real datasets and batch outputs must not be committed to Git.
- Compatibility-rejected or unreadable files remain visible in reports and do not silently become training samples.

## 5. Scope boundaries

This workflow only imports historical records and runs the existing teacher inference on those recorded positions. It does not generate new matches, train a model, run self-play, AI-vs-AI, MCTS, or tournaments.
