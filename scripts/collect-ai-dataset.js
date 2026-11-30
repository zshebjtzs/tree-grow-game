import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { collectNeuralAIDataset } from './ai-dataset-collector.js';

function parseArgs(argv) {
    const options = { input: null, output: null, batchId: null };
    for (let index = 0; index < argv.length; index++) {
        const arg = argv[index];
        if (arg === '--input') options.input = argv[++index] || null;
        else if (arg === '--output') options.output = argv[++index] || null;
        else if (arg === '--batch-id') options.batchId = argv[++index] || null;
        else if (arg === '--help' || arg === '-h') {
            console.log('Usage: npm run collect:ai-dataset -- --input <samples.json> --output <dataset.json> [--batch-id <id>]');
            process.exit(0);
        } else throw new Error(`Unknown argument: ${arg}`);
    }
    if (!options.input || !options.output) {
        throw new Error('Both --input and --output are required.');
    }
    return options;
}

function main() {
    const options = parseArgs(process.argv.slice(2));
    const inputPath = resolve(options.input);
    const outputPath = resolve(options.output);
    const parsed = JSON.parse(readFileSync(inputPath, 'utf8'));
    const samples = Array.isArray(parsed) ? parsed : parsed?.samples;
    if (!Array.isArray(samples)) {
        throw new TypeError('Input JSON must be an array or an object with a samples array.');
    }

    const result = collectNeuralAIDataset(samples, {
        batchId: options.batchId || inputPath
    });
    writeFileSync(outputPath, `${JSON.stringify({
        schemaVersion: 1,
        collectorVersion: result.collectorVersion,
        batchId: result.batchId,
        samples: result.accepted
    }, null, 2)}\n`);
    writeFileSync(`${outputPath}.quarantine.json`, `${JSON.stringify({
        collectorVersion: result.collectorVersion,
        batchId: result.batchId,
        summary: result.summary,
        quarantined: result.quarantined
    }, null, 2)}\n`);

    console.log(`[AI Dataset] received=${result.summary.received} accepted=${result.summary.accepted} quarantined=${result.summary.quarantined}`);
    console.log(`[AI Dataset] output: ${outputPath}`);
    console.log(`[AI Dataset] quarantine: ${outputPath}.quarantine.json`);
    if (result.summary.quarantined > 0) process.exitCode = 2;
}

try {
    main();
} catch (error) {
    console.error(`[AI Dataset] ${error.message}`);
    process.exitCode = 1;
}
