import test from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from '../game/GameState.js';
import { FrontierScoreTracker } from './FrontierScoreTracker.js';

const territories = {
    neutralAreaIds: [3, 4, 5],
    centralAreaId: 4,
    centralValue: 3
};

test('Frontier scores are derived from currently controlled neutral areas', () => {
    const game = new GameState();
    game.addNode(null, 0, 0, 3, 'red');
    game.addNode(null, 0, 0, 4, 'red');
    game.addNode(null, 0, 0, 5, 'blue');
    const tracker = new FrontierScoreTracker(territories);
    assert.deepEqual(tracker.getSnapshot(game).scores, { red: 4, blue: 1 });
});

test('Frontier score decreases when an area becomes unoccupied', () => {
    const game = new GameState();
    const red = game.addNode(null, 0, 0, 3, 'red');
    game.addNode(null, 0, 0, 4, 'red');
    game.addNode(null, 0, 0, 5, 'blue');
    const tracker = new FrontierScoreTracker(territories);
    assert.equal(tracker.getSnapshot(game).scores.red, 4);
    game.deleteNodes([red.id]);
    assert.equal(tracker.getSnapshot(game).scores.red, 3);
});

test('protected root retains its neutral area control when an attacker coexists', () => {
    const game = new GameState();
    game.addNode(null, 0, 0, 4, 'red');
    game.addNode(null, 0, 0, 4, 'blue');
    const snapshot = new FrontierScoreTracker(territories).getSnapshot(game);
    assert.equal(snapshot.controlByArea[4], 'red');
    assert.equal(snapshot.scores.red, 3);
    assert.equal(snapshot.scores.blue, 0);
});

test('exclusive home territories never contribute to Frontier scores', () => {
    const game = new GameState();
    game.addNode(null, 0, 0, 1, 'red');
    game.addNode(null, 0, 0, 2, 'blue');
    assert.deepEqual(new FrontierScoreTracker(territories).getSnapshot(game).scores, { red: 0, blue: 0 });
});
