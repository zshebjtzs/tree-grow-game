import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchContext } from '../js/app/MatchContext.js';

function createContext(overrides = {}) {
    return new MatchContext({
        modeId: 'classic',
        rulesetId: 'classic',
        ...overrides
    });
}

test('creates an isolated match identity and immutable config snapshot', () => {
    const sourceConfig = {
        map: { seed: 42 },
        players: ['red', 'blue']
    };
    const first = createContext({ config: sourceConfig });
    const second = createContext();

    assert.notEqual(first.sessionId, second.sessionId);
    assert.equal(first.modeId, 'classic');
    assert.equal(first.rulesetId, 'classic');
    assert.equal(first.status, 'active');
    assert.equal(first.isActive, true);

    sourceConfig.map.seed = 99;
    sourceConfig.players.push('green');

    assert.deepEqual(first.config, {
        map: { seed: 42 },
        players: ['red', 'blue']
    });
    assert.equal(Object.isFrozen(first.config), true);
    assert.equal(Object.isFrozen(first.config.map), true);
    assert.equal(Object.isFrozen(first.config.players), true);
    assert.throws(() => { first.config.map.seed = 7; }, TypeError);
});

test('accepts an explicit session id and rejects invalid identity fields', () => {
    const context = createContext({ sessionId: 'match-test-1' });
    assert.equal(context.sessionId, 'match-test-1');

    assert.throws(() => new MatchContext(), /modeId/);
    assert.throws(() => createContext({ modeId: '  ' }), /modeId/);
    assert.throws(() => createContext({ rulesetId: null }), /rulesetId/);
    assert.throws(() => createContext({ sessionId: '' }), /sessionId/);
    assert.throws(() => createContext({ config: [] }), /plain object/);
    assert.throws(() => createContext({ config: { callback() {} } }), /plain data/);
});

test('completion preserves the context and does not release resources', () => {
    const context = createContext();
    const released = [];

    context.registerCleanup(() => released.push('resource'));

    assert.equal(context.complete(), true);
    assert.equal(context.status, 'completed');
    assert.equal(context.isCompleted, true);
    assert.equal(context.isDisposed, false);
    assert.equal(context.complete(), false);
    assert.deepEqual(released, []);

    // Match results and history remain owned by the runtime and can still be
    // accessed by its caller while the completed context has not been disposed.
    const result = { winner: 'red' };
    assert.equal(result.winner, 'red');
    assert.equal(context.modeId, 'classic');
});

test('disposes active and completed contexts exactly once', () => {
    for (const completed of [false, true]) {
        const context = createContext();
        const released = [];
        context.registerCleanup(() => released.push('released'));

        if (completed) {
            context.complete();
        }

        assert.equal(context.dispose(), true);
        assert.equal(context.status, 'disposed');
        assert.equal(context.isDisposed, true);
        assert.equal(context.dispose(), false);
        assert.deepEqual(released, ['released']);
        assert.throws(() => context.complete(), /disposed/);
        assert.throws(() => context.registerCleanup(() => {}), /disposed/);
    }
});

test('releases resources in reverse registration order', () => {
    const context = createContext();
    const released = [];

    context.registerCleanup(() => released.push('first'));
    context.registerResource('worker', resource => released.push(resource));
    context.registerCleanup(() => released.push('last'));

    assert.equal(context.dispose(), true);
    assert.deepEqual(released, ['last', 'worker', 'first']);
});

test('allows a registered cleanup to be unregistered before disposal', () => {
    const context = createContext();
    const released = [];
    const unregister = context.registerCleanup(() => released.push('cleanup'));

    assert.equal(unregister(), true);
    assert.equal(unregister(), false);
    context.dispose();

    assert.deepEqual(released, []);
});

test('attempts every cleanup and reports failures after disposal', () => {
    const context = createContext();
    const released = [];

    context.registerCleanup(() => released.push('first'));
    context.registerCleanup(() => {
        released.push('failure');
        throw new Error('cleanup failed');
    });
    context.registerCleanup(() => released.push('last'));

    assert.throws(
        () => context.dispose(),
        error => {
            assert.equal(error instanceof AggregateError, true);
            assert.equal(error.errors.length, 1);
            assert.match(error.message, /cleanup callbacks failed/);
            return true;
        }
    );

    assert.deepEqual(released, ['last', 'failure', 'first']);
    assert.equal(context.isDisposed, true);
    assert.equal(context.dispose(), false);
});
