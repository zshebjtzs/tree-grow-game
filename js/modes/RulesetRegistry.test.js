import test from 'node:test';
import assert from 'node:assert/strict';
import { RulesetRegistry } from './RulesetRegistry.js';

function definition(id = 'classic', rulesVersion = 1) {
    return {
        id,
        rulesVersion,
        createRuntime: () => ({ id, rulesVersion })
    };
}

test('registers, looks up, lists, and creates ruleset runtimes', () => {
    const registry = new RulesetRegistry();
    registry.register(definition());

    assert.equal(registry.has('classic'), true);
    assert.equal(registry.get('classic').id, 'classic');
    assert.deepEqual(registry.list().map(item => item.id), ['classic']);
    assert.deepEqual(registry.create('classic'), { id: 'classic', rulesVersion: 1 });
    assert.ok(Object.isFrozen(registry.list()));
});

test('rejects duplicate IDs and unknown rulesets', () => {
    const registry = new RulesetRegistry();
    registry.register(definition());

    assert.throws(() => registry.register(definition()), /already registered/);
    assert.throws(() => registry.get('missing'), /Unknown ruleset/);
    assert.throws(() => registry.create('missing'), /Unknown ruleset/);
});

test('validates definitions and runtime identity', () => {
    const registry = new RulesetRegistry();

    assert.throws(() => registry.register(null), /Invalid ruleset definition/);
    assert.throws(() => registry.register({
        id: 'bad',
        rulesVersion: 0,
        createRuntime() {}
    }), /rulesVersion/);
    assert.throws(() => registry.register({
        id: 'bad',
        rulesVersion: 1
    }), /createRuntime/);

    registry.register({
        id: 'broken',
        rulesVersion: 1,
        createRuntime: () => ({ id: 'other', rulesVersion: 1 })
    });
    assert.throws(() => registry.create('broken'), /incompatible runtime/);
});

test('dispatches product ruleset versions independently and preserves the default alias', () => {
    const registry = new RulesetRegistry();
    registry.register({
        id: 'quick', rulesVersion: 2, rulesetVersion: '1.0',
        createRuntime: () => ({ id: 'quick', rulesVersion: 2, rulesetVersion: '1.0' })
    });
    registry.register({
        id: 'quick', rulesVersion: 2, rulesetVersion: '1.1', defaultVersion: true,
        createRuntime: () => ({ id: 'quick', rulesVersion: 2, rulesetVersion: '1.1' })
    });
    assert.equal(registry.get('quick', '1.0').rulesetVersion, '1.0');
    assert.equal(registry.create('quick', { rulesetVersion: '1.0' }).rulesetVersion, '1.0');
    assert.equal(registry.create('quick').rulesetVersion, '1.1');
    assert.equal(registry.get('quick').rulesetVersion, '1.1');
    assert.equal(registry.list().length, 2);
});
