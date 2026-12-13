import test from 'node:test';
import assert from 'node:assert/strict';
import { UndoPolicyRegistry } from '../js/game/UndoPolicyRegistry.js';

function createPolicy(id) {
    return {
        id,
        canUndo: () => true,
        consumeUndo: () => ({ uses: 1, coolingDown: true }),
        onActionCompleted: state => ({ ...state, coolingDown: false })
    };
}

test('creates registered policies and rejects duplicate or unknown ids', () => {
    const registry = new UndoPolicyRegistry();
    registry.register({ id: 'test-policy', create: () => createPolicy('test-policy') });
    assert.equal(registry.create('test-policy').id, 'test-policy');
    assert.throws(() => registry.register({
        id: 'test-policy', create: () => createPolicy('test-policy')
    }), /already registered/);
    assert.throws(() => registry.create('unknown'), /Unknown undo policy/);
});

test('rejects incompatible policy factory results', () => {
    const registry = new UndoPolicyRegistry();
    registry.register({ id: 'broken', create: () => ({ id: 'broken' }) });
    assert.throws(() => registry.create('broken'), /incompatible policy/);
});
