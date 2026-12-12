import test from 'node:test';
import assert from 'node:assert/strict';
import { ModeRegistry } from '../js/modes/ModeRegistry.js';
import { CLASSIC_MODE } from '../js/modes/ClassicMode.js';

test('registers and retrieves the Classic mode definition', () => {
    const registry = new ModeRegistry();
    const registered = registry.register(CLASSIC_MODE);

    assert.equal(registered.id, 'classic');
    assert.equal(registered.name, '经典模式');
    assert.equal(registered.rulesetId, 'classic');
    assert.equal(registered.rulesVersion, 1);
    assert.equal(registered.aiProviderId, 'classic-search');
    assert.equal(registry.get('classic'), registered);
    assert.equal(registry.has('classic'), true);
});

test('rejects duplicate mode identifiers', () => {
    const registry = new ModeRegistry();
    registry.register(CLASSIC_MODE);

    assert.throws(
        () => registry.register({ ...CLASSIC_MODE }),
        /already registered/
    );
});

test('rejects invalid mode definitions', () => {
    const registry = new ModeRegistry();

    assert.throws(() => registry.register(null), TypeError);
    assert.throws(() => registry.register({ ...CLASSIC_MODE, id: '' }), TypeError);
    assert.throws(() => registry.register({ ...CLASSIC_MODE, name: '  ' }), TypeError);
    assert.throws(() => registry.register({ ...CLASSIC_MODE, rulesetId: null }), TypeError);
    assert.throws(() => registry.register({ ...CLASSIC_MODE, rulesVersion: 0 }), TypeError);
    assert.throws(() => registry.register({ ...CLASSIC_MODE, rulesVersion: 1.5 }), TypeError);
    assert.throws(() => registry.register({ ...CLASSIC_MODE, aiProviderId: '' }), TypeError);
});

test('rejects unknown mode lookups instead of falling back to Classic', () => {
    const registry = new ModeRegistry();
    registry.register(CLASSIC_MODE);

    assert.equal(registry.has('quick'), false);
    assert.throws(() => registry.get('quick'), /Unknown game mode: quick/);
});

test('registered definitions and returned lists are immutable', () => {
    const registry = new ModeRegistry();
    const registered = registry.register(CLASSIC_MODE);
    const modes = registry.list();

    assert.equal(Object.isFrozen(registered), true);
    assert.equal(Object.isFrozen(modes), true);
    assert.throws(() => { registered.name = 'Changed'; }, TypeError);
    assert.throws(() => { modes.push(CLASSIC_MODE); }, TypeError);
    assert.equal(registry.get('classic').name, '经典模式');
});
