import test from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from './GameState.js';
import { MatchTracker } from './MatchTracker.js';

test('MatchTracker supports a draw when a timed match ends level', () => {
    const game = new GameState();
    game.addNode(null, 0, 0, 1, 'red');
    game.addNode(null, 10, 0, 20, 'blue');
    const tracker = new MatchTracker({ startedAt: 1000 });
    const result = tracker.finish(null, 'timeout', game, 61_000);
    assert.equal(result.winner, null);
    assert.equal(result.winReason, 'timeout');
    assert.equal(result.endedAt, 61_000);
    assert.equal(tracker.toJSON().finished, true);
});
