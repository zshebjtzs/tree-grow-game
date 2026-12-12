import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createNeuralAIPositionSamples } from '../scripts/ai-position-fixtures.js';

function run(scriptUrl, args) {
    const script = fileURLToPath(scriptUrl);
    return spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
}

test('dataset split, audit and readiness CLIs interoperate on one frozen export', () => {
    const directory = mkdtempSync(join(tmpdir(), 'treegrow-dataset-pipeline-'));
    try {
        const input = join(directory, 'samples.json');
        const exportDir = join(directory, 'export');
        const auditPath = join(exportDir, 'audit-report.json');
        const qualityPath = join(directory, 'quality-report.json');
        writeFileSync(input, JSON.stringify({
            schemaVersion: 1,
            samples: createNeuralAIPositionSamples()
        }));

        const split = run(new URL('../scripts/split-ai-dataset.js', import.meta.url), [
            '--input', input,
            '--output-dir', exportDir,
            '--seed', 'end-to-end-cli-pipeline-v1'
        ]);
        assert.equal(split.status, 0, split.stderr);

        const audit = run(new URL('../scripts/audit-ai-dataset-split.js', import.meta.url), [
            '--input-dir', exportDir,
            '--output', auditPath
        ]);
        assert.equal(audit.status, 0, audit.stderr);

        const auditReport = JSON.parse(readFileSync(auditPath, 'utf8'));
        assert.equal(auditReport.auditVersion, 'dataset-split-audit-v1');
        assert.equal(auditReport.valid, true);

        const quality = run(new URL('../scripts/analyze-ai-dataset-quality.js', import.meta.url), [
            '--input', input,
            '--split-audit', auditPath,
            '--output', qualityPath
        ]);
        assert.equal(quality.status, 0, quality.stderr);

        const qualityReport = JSON.parse(readFileSync(qualityPath, 'utf8'));
        assert.equal(qualityReport.readiness.stages.joint.evidence.splitAudit.valid, true);
        assert.equal(
            qualityReport.readiness.stages.joint.evidence.splitAudit.datasetContentSha256,
            qualityReport.datasetContentSha256
        );
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});
