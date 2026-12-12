import test from 'node:test';
import assert from 'node:assert/strict';
import {
    createAIRequestIdentity, matchesAIRequestIdentity, withAIRequestIdentity
} from './AIRequestIdentity.js';

const source = {
    requestId: 7, sessionId: 'session-a', modeId: 'classic',
    rulesetId: 'classic', aiProviderId: 'classic-search'
};

test('creates a frozen versioned AI request identity', () => {
    const identity = createAIRequestIdentity(source);
    assert.equal(identity.protocolVersion, 1);
    assert.ok(Object.isFrozen(identity));
    assert.deepEqual(withAIRequestIdentity(identity, { type: 'progress' }), {
        type: 'progress', protocolVersion: 1, ...source
    });
});

test('rejects incomplete and unsupported request identities', () => {
    assert.throws(() => createAIRequestIdentity({ ...source, requestId: 0 }), /requestId/);
    assert.throws(() => createAIRequestIdentity({ ...source, sessionId: '' }), /sessionId/);
    assert.throws(() => createAIRequestIdentity({ ...source, modeId: '' }), /modeId/);
    assert.throws(() => createAIRequestIdentity({ ...source, rulesetId: '' }), /rulesetId/);
    assert.throws(() => createAIRequestIdentity({ ...source, aiProviderId: '' }), /aiProviderId/);
    assert.throws(() => createAIRequestIdentity({ ...source, protocolVersion: 2 }), /protocol version/);
});

test('rejects stale and cross-provider responses', () => {
    const expected = createAIRequestIdentity(source);
    assert.equal(matchesAIRequestIdentity(expected, expected), true);
    for (const field of ['requestId', 'sessionId', 'modeId', 'rulesetId', 'aiProviderId', 'protocolVersion']) {
        assert.equal(matchesAIRequestIdentity({ ...expected, [field]: 'other' }, expected), false);
    }
    assert.equal(matchesAIRequestIdentity(null, expected), false);
});
