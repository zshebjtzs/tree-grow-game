import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { splitNeuralAIDataset, verifyNeuralAIDatasetExport } from './ai-dataset-splitter.js';
import { createNeuralAIPositionSamples } from './ai-position-fixtures.js';

function parseArgs(argv) {
    const options = { input: null, outputDir: null, seed: 'treegrow-dataset-split-v2', positionSuite: false };
    for (let index = 0; index < argv.length; index++) {
        const arg = argv[index];
        if (arg === '--input') options.input = argv[++index] || null;
        else if (arg === '--output-dir') options.outputDir = argv[++index] || null;
        else if (arg === '--seed') options.seed = argv[++index] || null;
        else if (arg === '--position-suite') options.positionSuite = true;
        else if (arg === '--help' || arg === '-h') {
            console.log('Usage: npm run split:ai-dataset -- (--input dataset.json | --position-suite) --output-dir ./dataset-export [--seed split-v2]');
            process.exit(0);
        } else throw new Error(`Unknown argument: ${arg}`);
    }
    if ((!options.input && !options.positionSuite) || (options.input && options.positionSuite) || !options.outputDir || !options.seed) {
        throw new Error('Provide exactly one of --input or --position-suite, plus --output-dir and a non-empty --seed.');
    }
    return options;
}

function writeJson(path, value) {
    writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

function main() {
    const options = parseArgs(process.argv.slice(2));
    const inputPath = options.input ? resolve(options.input) : null;
    const outputDir = resolve(options.outputDir);
    if (existsSync(outputDir) && readdirSync(outputDir).length > 0) {\n        throw new Error('refusing to overwrite an existing dataset export; choose a new output directory');\n    }\n    let samples;\n    let sourceFiles = [];\n    if (options.positionSuite) {\n        samples = createNeuralAIPositionSamples();\n    } else {\n        const inputBytes = readFileSync(inputPath);\n        const parsed = JSON.parse(inputBytes.toString('utf8'));\n        sourceFiles = [{\n            fileName: basename(inputPath),\n            byteSize: inputBytes.length,\n            encoding: 'utf-8',\n            sha256: createHash('sha256').update(inputBytes).digest('hex')\n        }];
        samples = Array.isArray(parsed) ? parsed : parsed?.samples;
        if (!Array.isArray(samples)) throw new TypeError('Input JSON must be an array or contain a samples array.');
    }

    const result = splitNeuralAIDataset(samples, {
        seed: options.seed,
        batchId: options.positionSuite ? 'position-suite-v1' : basename(inputPath),\n        sourceFiles
    });
    mkdirSync(outputDir, { recursive: true });
    for (const name of ['train', 'validation', 'test']) {
        writeJson(resolve(outputDir, `${name}.json`), {
            schemaVersion: 1,
            split: name,
            samples: result.splits[name]
        });
    }
    writeJson(resolve(outputDir, 'manifest.json'), result.manifest);

    const reloaded = {};
    for (const name of ['train', 'validation', 'test']) {
        reloaded[name] = JSON.parse(readFileSync(resolve(outputDir, `${name}.json`), 'utf8')).samples;
    }
    const verification = verifyNeuralAIDatasetExport({ splits: reloaded, manifest: result.manifest });
    if (!verification.valid) throw new Error(`export verification failed: ${JSON.stringify(verification.errors)}`);

    console.log(`[AI Dataset Split] samples=${result.manifest.totalSamples} groups=${result.manifest.totalGroups}`);
    for (const name of ['train', 'validation', 'test']) {
        const item = result.manifest.splits[name];
        console.log(`[AI Dataset Split] ${name}: ${item.sampleCount} samples / ${item.splitGroupCount} groups / ${(item.actualRatio * 100).toFixed(2)}%`);
    }
    console.log(`[AI Dataset Split] manifest: ${resolve(outputDir, 'manifest.json')}`);
}

try {
    main();
} catch (error) {
    console.error(`[AI Dataset Split] ${error.message}`);
    process.exitCode = 1;
}
