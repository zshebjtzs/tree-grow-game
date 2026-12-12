import test from 'node:test';
import assert from 'node:assert/strict';
import { AIProviderRegistry } from './AIProviderRegistry.js';

function definition(id = 'test-provider', createRuntime = () => ({ id, decide: () => ({ move: null }) })) {
    return { id, createRuntime };
}

test('registers, lists, and creates AI provider runtimes', () => {
    const registry = new AIProviderRegistry();
    registry.register(definition());
    assert.equal(registry.has('test-provider'), true);
    assert.deepEqual(registry.create('test-provider').decide(), { move: null });
    assert.deepEqual(registry.list().map(item => item.id), ['test-provider']);
    assert.ok(Object.isFrozen(registry.list()));
});

test('rejects duplicate and unknown provider IDs', () => {
    const registry = new AIProviderRegistry();
    registry.register(definition());
    assert.throws(() => registry.register(definition()), /already registered/);
    assert.throws(() => registry.get('missing'), /Unknown AI provider/);
    assert.throws(() => registry.create('missing'), /Unknown AI provider/);
});

test('validates definitions and runtime identity', () => {
    const registry = new AIProviderRegistry();
    assert.throws(() => registry.register(null), /Invalid AI provider definition/);
    assert.throws(() => registry.register({ id: 'missing-factory' }), /createRuntime/);
    registry.register(definition('broken', () => ({ id: 'other', decide() {} })));
    assert.throws(() => registry.create('broken'), /incompatible runtime/);
});
