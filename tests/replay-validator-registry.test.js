import test from 'node:test';
import assert from 'node:assert/strict';
import { ReplayValidatorRegistry } from '../js/replay/ReplayValidatorRegistry.js';

const validate = () => ({ valid: true });

test('registers and resolves a validator by mode, ruleset, and supported rules version', () => {
    const registry = new ReplayValidatorRegistry();
    registry.register({ modeId: 'sandbox', rulesetId: 'sandbox-rules', supportedVersions: [2, 3], validate });
    assert.equal(registry.resolve({
        modeId: 'sandbox', rulesetId: 'sandbox-rules', rulesVersion: 3
    }), validate);
    assert.equal(registry.isSupported({
        modeId: 'sandbox', rulesetId: 'sandbox-rules', rulesVersion: 2
    }), true);
});

test('rejects duplicate, unknown, and unsupported replay identities', () => {
    const registry = new ReplayValidatorRegistry();
    const definition = { modeId: 'classic', rulesetId: 'classic', supportedVersions: [1], validate };
    registry.register(definition);
    assert.throws(() => registry.register(definition), /already registered/);
    assert.throws(() => registry.resolve({
        modeId: 'unknown', rulesetId: 'unknown', rulesVersion: 1
    }), /Unsupported replay identity/);
    assert.throws(() => registry.resolve({
        modeId: 'classic', rulesetId: 'classic', rulesVersion: 2
    }), /Unsupported replay rules version/);
});

test('allows compatibility-only structural inspection when explicitly requested', () => {
    const registry = new ReplayValidatorRegistry();
    registry.register({ modeId: 'classic', rulesetId: 'classic', supportedVersions: [1], validate });
    assert.equal(registry.resolve({
        modeId: 'classic', rulesetId: 'classic', rulesVersion: 2,
        allowUnsupportedRulesVersion: true
    }), validate);
    assert.equal(registry.isSupported({
        modeId: 'classic', rulesetId: 'classic', rulesVersion: 2
    }), false);
});
