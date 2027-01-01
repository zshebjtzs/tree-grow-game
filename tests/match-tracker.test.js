import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchTracker } from '../js/game/MatchTracker.js';
import { DIFFICULTY_LEVELS } from '../js/ai/DifficultyProfiles.js';

test('MatchTracker records a chess clock timeout as a valid victory result', () => {
    const tracker = new MatchTracker({ mode: 'pvp', startedAt: 1000 });
    const game = {
        getPlayerRootNodes: () => [],
        getAliveNodesByOwner: () => []
    };

    const result = tracker.finish('blue', 'timeout', game, 1234);

    assert.equal(result.winner, 'blue');
    assert.equal(result.winReason, 'timeout');
    assert.equal(result.endedAt, 1234);
    assert.equal(result.events.at(-1).type, 'VICTORY');
    assert.equal(result.events.at(-1).side, 'blue');
    assert.equal(result.events.at(-1).reason, 'timeout');
});

test('MatchTracker accepts all six supported AI difficulty levels', () => {
    for (const difficulty of DIFFICULTY_LEVELS) {
        assert.doesNotThrow(() => new MatchTracker({ mode: 'pve', difficulty }), difficulty);
    }
});

test('MatchTracker serializes and restores all six supported AI difficulty levels', () => {
    for (const difficulty of DIFFICULTY_LEVELS) {
        const tracker = new MatchTracker({ mode: 'pve', difficulty });
        const restored = MatchTracker.fromJSON(tracker.toJSON());
        assert.ok(restored, difficulty);
        assert.equal(restored.difficulty, difficulty);
    }
});

test('MatchTracker still rejects unsupported difficulty identifiers', () => {
    assert.throws(
        () => new MatchTracker({ mode: 'pve', difficulty: 'impossible' }),
        TypeError
    );
});


test('MatchTracker records AI-versus-AI match metadata', () => {
    const tracker = new MatchTracker({
        mode: 'ai-vs-ai',
        difficulty: 'expert',
        players: {
            red: { control: 'ai', difficulty: 'hard' },
            blue: { control: 'ai', difficulty: 'expert' }
        }
    });
    const restored = MatchTracker.fromJSON(tracker.toJSON());
    assert.ok(restored);
    assert.equal(restored.mode, 'ai-vs-ai');
    assert.equal(restored.playersConfig.red.difficulty, 'hard');
    assert.equal(restored.playersConfig.blue.difficulty, 'expert');
});

test('MatchTracker records a Quick v2 beacon-score victory', () => {
    const tracker = new MatchTracker({ mode: 'pvp', startedAt: 1000 });
    const game = {
        getPlayerRootNodes: () => [],
        getAliveNodesByOwner: () => []
    };

    const result = tracker.finish('red', 'beacon-score', game, 1450);

    assert.equal(result.winner, 'red');
    assert.equal(result.winReason, 'beacon-score');
    assert.equal(result.endedAt, 1450);
    assert.equal(result.events.at(-1).type, 'VICTORY');
    assert.equal(result.events.at(-1).side, 'red');
    assert.equal(result.events.at(-1).reason, 'beacon-score');
});

test('MatchTracker continues to reject unknown victory reasons', () => {
    const tracker = new MatchTracker({ mode: 'pvp', startedAt: 1000 });
    const game = {
        getPlayerRootNodes: () => [],
        getAliveNodesByOwner: () => []
    };

    assert.throws(() => tracker.finish('red', 'unknown-reason', game, 1450), {
        name: 'TypeError',
        message: '胜利结果无效'
    });
});

test('MatchTracker records a Quick sudden-death tiebreak victory', () => {
    const tracker = new MatchTracker({ mode: 'pvp', startedAt: 1000 });
    const game = {
        getPlayerRootNodes: () => [],
        getAliveNodesByOwner: () => []
    };

    const result = tracker.finish('blue', 'sudden_death_tiebreak', game, 2000);

    assert.equal(result.winner, 'blue');
    assert.equal(result.winReason, 'sudden_death_tiebreak');
    assert.equal(result.events.at(-1).reason, 'sudden_death_tiebreak');
});

test('MatchTracker records a Quick sudden-death draw without a winner', () => {
    const tracker = new MatchTracker({ mode: 'pvp', startedAt: 1000 });
    const game = {
        getPlayerRootNodes: () => [],
        getAliveNodesByOwner: () => []
    };

    const result = tracker.finish(null, 'sudden_death_draw', game, 2000);

    assert.equal(result.winner, null);
    assert.equal(result.winReason, 'sudden_death_draw');
    assert.equal(result.events.at(-1).side, null);
    assert.equal(result.events.at(-1).reason, 'sudden_death_draw');
});

test('MatchTracker rejects a sudden-death draw that incorrectly names a winner', () => {
    const tracker = new MatchTracker({ mode: 'pvp', startedAt: 1000 });
    const game = {
        getPlayerRootNodes: () => [],
        getAliveNodesByOwner: () => []
    };

    assert.throws(() => tracker.finish('red', 'sudden_death_draw', game, 2000), {
        name: 'TypeError',
        message: '胜利结果无效'
    });
});
