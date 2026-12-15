import test from 'node:test';
import assert from 'node:assert/strict';
import { UndoManager } from '../js/game/UndoManager.js';

const config = {
    red: { control: 'human', difficulty: null },
    blue: { control: 'ai', difficulty: 'expert' }
};

test('undo is available only to human-controlled factions', () => {
    const manager = new UndoManager({ players: config });
    assert.deepEqual(manager.getControlledSides(), ['red']);
    assert.throws(() => manager.consumeUndo('blue'), TypeError);
});

test('AI-versus-AI matches expose no undo-controlled sides', () => {
    const manager = new UndoManager({ players: {
        red: { control: 'ai', difficulty: 'hard' },
        blue: { control: 'ai', difficulty: 'expert' }
    }});
    assert.deepEqual(manager.getControlledSides(), []);
});

test('undo configuration round-trips independently for both sides', () => {
    const manager = new UndoManager({ players: {
        red: { control: 'ai', difficulty: 'hard' },
        blue: { control: 'human', difficulty: null }
    }});
    const restored = UndoManager.fromJSON(manager.toJSON());
    assert.deepEqual(restored.playersConfig, manager.playersConfig);
    assert.deepEqual(restored.getControlledSides(), ['blue']);
});

test('legacy undo saves remain readable', () => {
    const restored = UndoManager.fromJSON({
        schemaVersion: 1, mode: 'pve', playerSide: 'red', maxUses: 3,
        players: { red: { uses: 0, coolingDown: false }, blue: { uses: 1, coolingDown: false } }
    });
    assert.deepEqual(restored.getControlledSides(), ['red']);
});


test('new undo saves identify their policy and keep legacy schemas readable', () => {
    const manager = new UndoManager();
    const data = manager.toJSON();
    assert.equal(data.schemaVersion, 4);
    assert.equal(data.policyId, 'classic');
    assert.equal(UndoManager.fromJSON(data).policy.id, 'classic');
    const legacy = { ...data, schemaVersion: 2 };
    delete legacy.policyId;
    assert.equal(UndoManager.fromJSON(legacy).policy.id, 'classic');
});

test('unknown persisted undo policies are rejected instead of defaulting to Classic', () => {
    const data = new UndoManager().toJSON();
    data.policyId = 'unknown-policy';
    assert.throws(() => UndoManager.fromJSON(data), /Unknown undo policy/);
});

test('schema v4 undo saves require explicit policy and actor identities', () => {
    const data = new UndoManager().toJSON();
    delete data.policyId;
    assert.throws(() => UndoManager.fromJSON(data), /缺少 policyId/);
    const missingActors = new UndoManager().toJSON();
    delete missingActors.actors;
    assert.throws(() => UndoManager.fromJSON(missingActors), /缺少 actors/);
});

test('schema v3 undo saves remain readable with the Classic actor defaults', () => {
    const data = new UndoManager().toJSON();
    data.schemaVersion = 3;
    delete data.actors;
    const restored = UndoManager.fromJSON(data);
    assert.deepEqual(restored.getControlledActors(), ['red', 'blue']);
});
