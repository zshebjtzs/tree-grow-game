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

test('normalizes optional mode capabilities and defaults clock support to false', () => {
    const registry = new ModeRegistry();
    const classic = registry.register(CLASSIC_MODE);
    const campaign = registry.register({
        id: 'campaign',
        name: '战役模式',
        rulesetId: 'campaign',
        rulesVersion: 1
    });

    assert.equal(classic.capabilities.clock, true);
    assert.equal(classic.capabilities.persistence, true);
    assert.equal(classic.capabilities.replay, true);
    assert.equal(campaign.capabilities.clock, false);
    assert.equal(campaign.capabilities.persistence, false);
    assert.equal(campaign.capabilities.replay, false);
    assert.equal(Object.isFrozen(classic.capabilities), true);
    assert.equal(Object.isFrozen(campaign.capabilities), true);
});

test('validates declared mode capabilities', () => {
    const registry = new ModeRegistry();
    assert.throws(() => registry.register({
        ...CLASSIC_MODE,
        capabilities: null
    }), TypeError);
    assert.throws(() => registry.register({
        ...CLASSIC_MODE,
        capabilities: { clock: 'yes' }
    }), TypeError);
    assert.throws(() => registry.register({
        ...CLASSIC_MODE,
        id: 'invalid-persistence',
        capabilities: { persistence: 'yes' }
    }), TypeError);
    assert.throws(() => registry.register({
        ...CLASSIC_MODE,
        id: 'invalid-replay',
        capabilities: { replay: 1 }
    }), TypeError);
});
