import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchHistory } from './MatchHistory.js';

test('MatchHistory synchronizes the terminal snapshot after timeout settlement', () => {
    const initial = { gameState: { currentTurn: 'red' }, matchTracker: null, lastMatchResult: null };
    const history = MatchHistory.start(initial, { rulesetId: 'frontier', rulesetVersion: 1 });
    const afterMove = { gameState: { currentTurn: 'blue' }, matchTracker: { finished: false }, lastMatchResult: null };
    history.recordAction({
        side: 'red',
        action: { type: 'growth', owner: 'red' },
        beforeSnapshot: initial,
        afterSnapshot: afterMove
    });
    const terminal = {
        gameState: { currentTurn: 'blue', isGameOver: true },
        matchTracker: { finished: true },
        lastMatchResult: { winner: 'red', winReason: 'timeout' }
    };
    history.updateCurrentSnapshot(terminal);
    assert.deepEqual(history.actions.at(-1).after, terminal);
});
