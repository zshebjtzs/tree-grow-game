import test from 'node:test';
import assert from 'node:assert/strict';
import { createResultPresentationData } from '../js/app/ResultPresentationData.js';

const result = Object.freeze({
    durationMs: 1200,
    players: Object.freeze({ red: {}, blue: {} }),
    events: Object.freeze([]),
    playersConfig: null
});

test('result presentation adapter composes metadata without mutating MatchResult', () => {
    const config = { players: { red: { control: 'human' }, blue: { control: 'ai' } } };
    const topology = Object.freeze({ nodes: Object.freeze([]), bounds: null });
    const view = createResultPresentationData({
        matchResult: result,
        matchConfig: config,
        mapMetadata: { areaCount: 50, seed: 1690517497 },
        finalTopology: topology
    });
    assert.equal(view.result, result);
    assert.equal(view.playersConfig, config.players);
    assert.deepEqual(view.map, { areaCount: 50, seed: 1690517497 });
    assert.equal(view.topology, topology);
    assert.equal(Object.isFrozen(view), true);
    assert.equal(Object.isFrozen(view.map), true);
    assert.equal(result.players.red.survivingNodes, undefined);
});

test('result presentation adapter degrades missing map and topology metadata safely', () => {
    const view = createResultPresentationData({ matchResult: result });
    assert.deepEqual(view.map, { areaCount: null, seed: null });
    assert.equal(view.topology, null);
    assert.equal(view.playersConfig, null);
});

test('result presentation adapter rejects incomplete result contracts', () => {
    assert.throws(() => createResultPresentationData({ matchResult: null }), TypeError);
    assert.throws(() => createResultPresentationData({ matchResult: { players: {}, events: [] } }), TypeError);
});
