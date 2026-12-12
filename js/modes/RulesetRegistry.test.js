import test from 'node:test';
import assert from 'node:assert/strict';
import { RulesetRegistry } from './RulesetRegistry.js';
function definition(id = 'classic', rulesVersion = 1) {
    return { id, rulesVersion, createRuntime: () => ({
        id, rulesVersion, adjacency: {}, createInitialState() {}, restoreState() {},
        executeGrowthAction() {}, getLegalGrowthAreas() {}, resolveCombat() {},
        getVictoryResult() {}, advanceTurn() {}
    }) };
}
test('registers, looks up, lists, and creates ruleset runtimes', () => {
    const registry = new RulesetRegistry();
    registry.register(definition());
    assert.equal(registry.has('classic'), true);
    assert.equal(registry.get('classic').id, 'classic');
    assert.deepEqual(registry.list().map(item => item.id), ['classic']);
    assert.equal(registry.create('classic').id, 'classic');
    assert.ok(Object.isFrozen(registry.list()));
});
test('rejects duplicate IDs and unknown rulesets', () => {
    const registry = new RulesetRegistry();
    registry.register(definition());
    assert.throws(() => registry.register(definition()), /already registered/);
    assert.throws(() => registry.get('missing'), /Unknown ruleset/);
    assert.throws(() => registry.create('missing'), /Unknown ruleset/);
});
test('validates definitions and runtime contracts', () => {
    const registry = new RulesetRegistry();
    assert.throws(() => registry.register(null), /Invalid ruleset definition/);
    assert.throws(() => registry.register({ id: 'bad', rulesVersion: 0, createRuntime() {} }), /rulesVersion/);
    assert.throws(() => registry.register({ id: 'bad', rulesVersion: 1 }), /createRuntime/);
    registry.register({ id: 'broken', rulesVersion: 1, createRuntime: () => ({ id: 'broken', rulesVersion: 1, adjacency: {} }) });
    assert.throws(() => registry.create('broken'), /missing method/);
});
