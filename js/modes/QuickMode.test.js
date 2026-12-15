import test from 'node:test';
import assert from 'node:assert/strict';
import { ModeRegistry } from './ModeRegistry.js';
import { MatchContext } from '../app/MatchContext.js';
import { QUICK_MODE } from './QuickMode.js';
import { QuickRuleset, QUICK_RULESET } from './QuickRuleset.js';
import { RulesetRegistry } from './RulesetRegistry.js';

const adjacency = Object.fromEntries(
    Array.from({ length: 20 }, (_, index) => [
        index + 1,
        Array.from({ length: 20 }, (_, neighbor) => neighbor + 1)
            .filter(areaId => areaId !== index + 1)
    ])
);
const areas = Array.from({ length: 20 }, (_, index) => ({
    id: index + 1,
    center: [index * 10, 0]
}));

test('Quick mode registers its own AI provider and shared clock capability', () => {
    const registry = new ModeRegistry();
    registry.register(QUICK_MODE);

    const mode = registry.get('quick');
    assert.equal(mode.id, 'quick');
    assert.equal(mode.name, '快攻模式');
    assert.equal(mode.rulesetId, 'quick');
    assert.equal(mode.rulesVersion, 1);
    assert.equal(mode.aiProviderId, 'quick-search');
    assert.equal(mode.capabilities.clock, true);
    assert.equal(mode.capabilities.maxAISides, 1);
    assert.equal(mode.capabilities.persistence, true);
    assert.equal(mode.capabilities.replay, true);
});

test('ModeRegistry rejects invalid maximum AI-side capabilities', () => {
    const registry = new ModeRegistry();
    assert.throws(() => registry.register({
        ...QUICK_MODE,
        id: 'invalid-quick',
        capabilities: { clock: false, maxAISides: 3 }
    }), /maxAISides/);
});

test('Quick mode resolves only its matching Quick ruleset runtime', () => {
    const modes = new ModeRegistry();
    modes.register(QUICK_MODE);
    const rulesets = new RulesetRegistry();
    rulesets.register(QUICK_RULESET);

    const mode = modes.get('quick');
    const runtime = rulesets.create(mode.rulesetId, {
        mapManager: { adjacency, areas },
        maxFortresses: 1
    });

    assert.ok(runtime instanceof QuickRuleset);
    assert.equal(runtime.id, mode.rulesetId);
    assert.equal(runtime.rulesVersion, mode.rulesVersion);
    assert.equal(runtime.maxFortresses, 1);
});

test('Quick mode registration does not replace or mutate Classic identity', () => {
    const registry = new ModeRegistry();
    registry.register({
        id: 'classic',
        name: '经典模式',
        rulesetId: 'classic',
        rulesVersion: 1,
        aiProviderId: 'classic-search',
        capabilities: { clock: true }
    });
    registry.register(QUICK_MODE);

    assert.equal(registry.get('classic').aiProviderId, 'classic-search');
    assert.equal(registry.get('classic').capabilities.clock, true);
    assert.equal(registry.list().length, 2);
});

test('Quick ruleset configuration is retained immutably by MatchContext', () => {
    const context = new MatchContext({
        modeId: 'quick',
        rulesetId: 'quick',
        config: {
            rulesVersion: 1,
            rulesetConfig: { maxFortresses: 2 }
        }
    });

    assert.deepEqual(context.config.rulesetConfig, { maxFortresses: 2 });
    assert.equal(Object.isFrozen(context.config), true);
    assert.equal(Object.isFrozen(context.config.rulesetConfig), true);
});
