import test from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from '../game/GameState.js';
import { MatchHistory } from '../game/MatchHistory.js';
import { SingleTrunkReplayValidator } from './SingleTrunkReplayValidator.js';

const adjacency = Object.fromEntries(Array.from({ length: 20 }, (_, index) => [
    index + 1, Array.from({ length: 20 }, (_, neighbor) => neighbor + 1).filter(id => id !== index + 1)
]));
const mapManager = {
    adjacency,
    width: 1800,
    height: 1200,
    areas: [
        { id: 1, vertices: [[0, 100], [0, 200], [100, 200], [100, 100]] },
        { id: 10, vertices: [[1700, 100], [1800, 100], [1800, 200], [1700, 200]] }
    ],
    getAreaAtPoint: x => Math.round(x / 10)
};
const areaIds = new Set(Array.from({ length: 20 }, (_, index) => index + 1));

function createOpening() {
    const game = new GameState();
    for (let index = 0; index < 3; index++) {
        const root = game.addNode(null, 10, 0, 1, 'red');
        root.maxExtraLives = 1;
        root.remainingExtraLives = 1;
    }
    for (let index = 0; index < 3; index++) {
        const root = game.addNode(null, 100, 0, 10, 'blue');
        root.maxExtraLives = 1;
        root.remainingExtraLives = 1;
    }
    const snapshot = { gameState: game.toJSON(), matchTracker: null, lastMatchResult: null };
    const history = MatchHistory.start(snapshot, { rulesetId: 'single-trunk', rulesetVersion: 1 });
    return { game, snapshot, history };
}

function createData(game) {
    return {
        modeId: 'single-trunk',
        rulesetId: 'single-trunk',
        rulesVersion: 1,
        redBaseId: 1,
        blueBaseId: 10,
        gameState: game.toJSON(),
        matchTracker: null,
        lastMatchResult: null,
        clock: null
    };
}

test('valid opening with three independent roots per side passes replay validation', () => {
    const { game, history } = createOpening();
    const result = SingleTrunkReplayValidator.validate({
        data: createData(game), history, mapManager, areaIds
    });
    assert.equal(result.getPlayerRootNodes('red').length, 3);
    assert.equal(result.getPlayerRootNodes('blue').length, 3);
});

test('replay validation rejects a snapshot containing a branch', () => {
    const { game, history } = createOpening();
    const root = game.getPlayerRootNodes('red')[0];
    game.addNode(root.id, 20, 0, 2, 'red');
    game.addNode(root.id, 30, 0, 3, 'red');
    assert.throws(() => SingleTrunkReplayValidator.validate({
        data: createData(game), history, mapManager, areaIds
    }), /分支节点/);
});

test('replay validation rejects an opening with the wrong root count', () => {
    const { game, history } = createOpening();
    game.deleteNodes([game.getPlayerRootNodes('red')[0].id]);
    const snapshot = { gameState: game.toJSON(), matchTracker: null, lastMatchResult: null };
    const malformedHistory = MatchHistory.start(snapshot, { rulesetId: 'single-trunk', rulesetVersion: 1 });
    assert.throws(() => SingleTrunkReplayValidator.validate({
        data: createData(game), history: malformedHistory, mapManager, areaIds
    }), /根节点数量/);
});

test('legacy Single Trunk replay roots are upgraded to one extra life', () => {
    const { game, history } = createOpening();
    const data = createData(game);
    for (const node of data.gameState.nodes) {
        delete node.maxExtraLives;
        delete node.remainingExtraLives;
    }
    for (const node of history.initialSnapshot.gameState.nodes) {
        delete node.maxExtraLives;
        delete node.remainingExtraLives;
    }

    SingleTrunkReplayValidator.validate({ data, history, mapManager, areaIds });
    assert.ok(data.gameState.nodes.filter(node => node.isRoot).every(node =>
        node.maxExtraLives === 1 && node.remainingExtraLives === 1
    ));
    assert.ok(history.initialSnapshot.gameState.nodes.filter(node => node.isRoot).every(node =>
        node.maxExtraLives === 1 && node.remainingExtraLives === 1
    ));
});

test('replay validation rejects roots with more than one configured extra life', () => {
    const { game, history } = createOpening();
    const data = createData(game);
    data.gameState.nodes.find(node => node.isRoot).maxExtraLives = 2;
    data.gameState.nodes.find(node => node.isRoot).remainingExtraLives = 2;
    assert.throws(() => SingleTrunkReplayValidator.validate({
        data, history, mapManager, areaIds
    }), /额外生命值/);
});
