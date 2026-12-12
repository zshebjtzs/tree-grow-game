import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { migrateSaveData } from '../js/storage/SaveMigration.js';
import { encodeSaveFile, decodeSaveFile } from '../js/storage/SaveCodec.js';
import { UndoManager } from '../js/game/UndoManager.js';

const human = { control: 'human', difficulty: null };
const ai = difficulty => ({ control: 'ai', difficulty });

function expectedPlayers(red, blue) {
    return { red, blue };
}

test('normalizes the bare red/blue playersConfig written by v1.7.0', () => {
    const raw = {
        schemaVersion: 2,
        playersConfig: {
            red: human,
            blue: ai('advanced')
        },
        isAIMode: true,
        playerSide: 'red',
        difficulty: 'advanced'
    };
    const result = migrateSaveData(raw);
    assert.deepEqual(result.data.playersConfig, expectedPlayers(human, ai('advanced')));
    assert.equal(result.report.source.schemaVersion, 2);
    assert.equal(result.report.source.gameVersion, null);
    assert.deepEqual(result.report.unknownSourceFields, ['gameVersion', 'mapGeneratorVersion', 'rulesetVersion']);
    assert.equal(result.report.migrations[0].id, 'normalize-player-configuration');
    assert.deepEqual(raw.playersConfig, { red: human, blue: ai('advanced') });
});

test('normalizes every supported bare player pairing from v1.7-style saves', () => {
    const pairings = [
        expectedPlayers(human, human),
        expectedPlayers(human, ai('hard')),
        expectedPlayers(ai('expert'), human)
    ];
    for (const playersConfig of pairings) {
        const result = migrateSaveData({ schemaVersion: 2, playersConfig });
        assert.deepEqual(result.data.playersConfig, playersConfig);
    }
});

test('the checked-in v1.7.0 example is a readable PVE save shape', () => {
    const example = JSON.parse(readFileSync(
        new URL('../docs/examples/tree-grow-v1.7.0-save-example.json', import.meta.url),
        'utf8'
    ));
    const result = migrateSaveData(example);
    assert.equal(example.schemaVersion, 2);
    assert.equal(example.gameVersion, undefined);
    assert.deepEqual(result.data.playersConfig, expectedPlayers(human, ai('advanced')));
    assert.equal(result.report.source.mapGeneratorVersion, 1);
});

test('migrates legacy PVE saves without playersConfig for either human side', () => {
    for (const playerSide of ['red', 'blue']) {
        const result = migrateSaveData({
            schemaVersion: 2,
            isAIMode: true,
            playerSide,
            difficulty: 'advanced'
        });
        const expected = playerSide === 'red'
            ? expectedPlayers(human, ai('advanced'))
            : expectedPlayers(ai('advanced'), human);
        assert.deepEqual(result.data.playersConfig, expected);
        assert.equal(result.report.migrations[0].id, 'derive-player-configuration-from-legacy-fields');
        assert.deepEqual(result.report.migrations[0].sourceFields, {
            isAIModeKnown: true,
            playerSideKnown: true,
            difficultyKnown: true
        });
    }
});

test('migrates legacy PVP saves and marks absent source metadata as unknown', () => {
    const result = migrateSaveData({ schemaVersion: 1, isAIMode: false });
    assert.deepEqual(result.data.playersConfig, expectedPlayers(human, human));
    assert.deepEqual(result.report.source, {
        schemaVersion: 1,
        gameVersion: null,
        mapGeneratorVersion: null,
        rulesetVersion: null
    });
    assert.deepEqual(result.report.unknownSourceFields, ['gameVersion', 'mapGeneratorVersion', 'rulesetVersion']);
    assert.equal(result.report.migrations[0].sourceFields.playerSideKnown, false);
});

test('supports saves without a payload schema version without inventing source metadata', () => {
    const result = migrateSaveData({ isAIMode: true, playerSide: 'blue' });
    assert.equal(result.report.source.schemaVersion, null);
    assert.equal(result.report.source.gameVersion, null);
    assert.deepEqual(result.data.playersConfig, expectedPlayers(ai('medium'), human));
});

test('does not hide malformed explicit player configuration behind legacy fallback', () => {
    assert.throws(() => migrateSaveData({
        isAIMode: true,
        playerSide: 'red',
        difficulty: 'advanced',
        playersConfig: { red: human }
    }), /Invalid blue player configuration/);
    assert.throws(() => migrateSaveData({ schemaVersion: 99 }), /暂不支持/);
    assert.throws(() => migrateSaveData({ difficulty: 'unknown' }), /难度字段无效/);
});

test('new save write/read round-trip keeps canonical players and undo configuration aligned', async () => {
    const migrated = migrateSaveData({
        schemaVersion: 2,
        playersConfig: expectedPlayers(human, ai('advanced')),
        gameVersion: '1.7.0',
        mapGeneratorVersion: 1,
        matchHistory: { rulesetVersion: 1 }
    });
    const undoManager = new UndoManager({ players: migrated.data.playersConfig });
    const encoded = await encodeSaveFile({
        ...migrated.data,
        undoManager: undoManager.toJSON()
    });
    const decoded = await decodeSaveFile(encoded);
    const restored = migrateSaveData(decoded);
    const restoredUndo = UndoManager.fromJSON(restored.data.undoManager);
    assert.deepEqual(restored.data.playersConfig, restoredUndo.playersConfig);
    assert.equal(restored.report.source.gameVersion, '1.7.0');
    assert.equal(restored.report.source.mapGeneratorVersion, 1);
    assert.equal(restored.report.source.rulesetVersion, 1);
});
