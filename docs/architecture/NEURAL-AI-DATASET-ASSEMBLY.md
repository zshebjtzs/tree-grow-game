# Neural AI Dataset Batch Assembly

Status: N1 save-history batch assembly is implemented as an immutable, deterministic stage between save-history collection and quality analysis/splitting.

## 1. Workflow

Import historical saves into immutable batches:

```bash
npm run collect:ai-save-history -- \
  --input-dir ./dataset/inbox \
  --batch-root ./dataset/batches \
  --difficulty hard
```

Assemble all verified batches into a cumulative Schema v1 dataset:

```bash
npm run assemble:ai-dataset-batches -- \
  --batch-root ./dataset/batches \
  --output-dir ./dataset/assembled/dataset-v1
```

The assembled directory contains:

```text
dataset/assembled/dataset-v1/
  samples.json
  assembly-report.json
  assembly-manifest.json
```

The `samples.json` file is directly consumable by the existing quality analyzer and split exporter.

## 2. Verification

Before reading samples, the assembler verifies each source batch:

- Batch manifest version and stable batch ID.
- Batch identity hash and teacher/runtime configuration hash.
- Source archive hash list consistency.
- Byte-exact hashes of `samples.json` and `report.json`.
- Schema v1 envelope, sample count, and canonical sample-set hash.
- Batch directory name matches its manifest identity.

A modified, incomplete, or malformed batch is reported as invalid. The assembler does not silently skip it and does not create a training dataset if any source batch fails verification.

Every sample is then revalidated through the authoritative `validateNeuralAISample()` function.

## 3. Duplicate and conflict semantics

- Same `sampleId` and identical canonical sample content: keep one sample and record the duplicate.
- Same `sampleId` but different state or labels: hard conflict; assembly is rejected.
- Different `sampleId` values remain separate even if their positions look similar. Similar-position diagnostics belong to the quality auditor.
- The `source` object is excluded only from the duplicate-content comparison. The retained sample's provenance remains intact, and the assembly manifest records every source batch.
- Teacher identity is included in save-history sample IDs. The same historical position labeled by different teachers can therefore coexist as separate samples and remains visible in teacher distributions.

Batch ordering is deterministic by batch ID. The same verified batch set produces the same assembly identity and sample-set hash.

## 4. Output immutability

The assembler refuses to overwrite a non-empty output directory. A failed assembly writes only an `assembly-report.json` describing invalid batches, invalid samples, or sample-ID conflicts; it does not emit `samples.json` or an assembly manifest.

The output root must be separate from the source batch root. Large datasets and user save files remain local and must not be committed to Git.

## 5. Next pipeline stages

After successful assembly:

```bash
npm run analyze:ai-dataset-quality -- \
  --input ./dataset/assembled/dataset-v1/samples.json \
  --output ./dataset/assembled/dataset-v1/quality-report.json

npm run split:ai-dataset -- \
  --input ./dataset/assembled/dataset-v1/samples.json \
  --output-dir ./dataset/exports/experiment-001

npm run audit:ai-dataset-split -- \
  --input-dir ./dataset/exports/experiment-001 \
  --output ./dataset/exports/experiment-001/audit-report.json
```

The quality analyzer and split auditor remain independent gates. Assembly does not infer training readiness and does not launch training.

## 6. Scope boundaries

This stage only verifies and combines already-collected historical samples. It does not generate matches, alter game rules, train a model, run self-play, AI-vs-AI, MCTS, or tournaments.
