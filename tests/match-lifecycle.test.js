import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchLifecycle } from '../js/app/MatchLifecycle.js';

function definition(config = {}) {
    return { modeId: 'classic', rulesetId: 'classic', config };
}

test('starts a current context and identifies its session', () => {
    const lifecycle = new MatchLifecycle();
    const context = lifecycle.start(definition({ seed: 1 }));

    assert.equal(lifecycle.current, context);
    assert.equal(lifecycle.isCurrent(context.sessionId), true);
    assert.equal(lifecycle.isCurrent('stale-session'), false);
});

test('replacing a match disposes the previous context before publishing the next', () => {
    const disposed = [];
    let lifecycle;
    lifecycle = new MatchLifecycle({
        onDispose: context => {
            disposed.push(context.sessionId);
            assert.equal(lifecycle.current, context);
        }
    });

    const first = lifecycle.start(definition({ seed: 1 }));
    const second = lifecycle.start(definition({ seed: 2 }));

    assert.notEqual(first.sessionId, second.sessionId);
    assert.equal(first.isDisposed, true);
    assert.equal(lifecycle.current, second);
    assert.equal(lifecycle.isCurrent(first.sessionId), false);
    assert.equal(lifecycle.isCurrent(second.sessionId), true);
    assert.deepEqual(disposed, [first.sessionId]);
});

test('completion preserves the current context until explicit disposal', () => {
    const disposed = [];
    const lifecycle = new MatchLifecycle({ onDispose: context => disposed.push(context.sessionId) });
    const context = lifecycle.start(definition());

    assert.equal(lifecycle.complete(context.sessionId), true);
    assert.equal(context.isCompleted, true);
    assert.equal(lifecycle.current, context);
    assert.equal(lifecycle.isCurrent(context.sessionId), true);
    assert.deepEqual(disposed, []);

    assert.equal(lifecycle.dispose(), true);
    assert.equal(lifecycle.current, null);
    assert.equal(lifecycle.isCurrent(context.sessionId), false);
    assert.deepEqual(disposed, [context.sessionId]);
});

test('disposal is idempotent and stale completion cannot affect a replacement', () => {
    const lifecycle = new MatchLifecycle();
    const first = lifecycle.start(definition());
    const second = lifecycle.start(definition());

    assert.equal(lifecycle.complete(first.sessionId), false);
    assert.equal(second.isActive, true);
    assert.equal(lifecycle.dispose(), true);
    assert.equal(lifecycle.dispose(), false);
    assert.equal(lifecycle.current, null);
});

test('cleanup failures do not publish a replacement context', () => {
    const lifecycle = new MatchLifecycle({
        onDispose: () => { throw new Error('runtime cleanup failed'); }
    });
    const first = lifecycle.start(definition());

    assert.throws(() => lifecycle.start(definition()), /cleanup callbacks failed/);
    assert.equal(first.isDisposed, true);
    assert.equal(lifecycle.current, null);
});
