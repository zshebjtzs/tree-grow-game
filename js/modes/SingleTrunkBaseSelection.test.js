import test from 'node:test';
import assert from 'node:assert/strict';
import {
    getSingleTrunkBoundarySides,
    getOppositeSingleTrunkBoundarySide,
    validateSingleTrunkBaseEdges
} from './SingleTrunkBaseSelection.js';

const width = 1800;
const height = 1200;
const area = (id, vertices) => ({ id, vertices });

test('detects a unique rectangular boundary side', () => {
    assert.deepEqual(getSingleTrunkBoundarySides(area(1, [[0, 200], [0, 400], [120, 400], [120, 200]]), width, height), ['left']);
    assert.deepEqual(getSingleTrunkBoundarySides(area(2, [[200, 0], [400, 0], [400, 100], [200, 100]]), width, height), ['top']);
    assert.deepEqual(getSingleTrunkBoundarySides(area(3, [[200, 1100], [400, 1100], [400, 1200], [200, 1200]]), width, height), ['bottom']);
    assert.deepEqual(getSingleTrunkBoundarySides(area(4, [[1700, 200], [1800, 200], [1800, 400], [1700, 400]]), width, height), ['right']);
});

test('supports corner regions that touch two adjacent sides', () => {
    assert.deepEqual(getSingleTrunkBoundarySides(area(1, [[0, 0], [100, 0], [100, 100], [0, 100]]), width, height), ['top', 'left']);
});

test('blue base must be on the edge opposite the red base', () => {
    const areas = [
        area(1, [[0, 200], [0, 400], [100, 400], [100, 200]]),
        area(2, [[1700, 200], [1800, 200], [1800, 400], [1700, 400]]),
        area(3, [[200, 0], [400, 0], [400, 100], [200, 100]])
    ];
    assert.equal(getOppositeSingleTrunkBoundarySide('left'), 'right');
    assert.equal(validateSingleTrunkBaseEdges({ areas, redBaseId: 1, blueBaseId: 2, width, height }), true);
    assert.equal(validateSingleTrunkBaseEdges({ areas, redBaseId: 1, blueBaseId: 3, width, height }), false);
    assert.equal(validateSingleTrunkBaseEdges({ areas, redBaseId: 1, blueBaseId: null, width, height }), true);
});

test('corner red base permits either corresponding opposite edge', () => {
    const areas = [
        area(1, [[0, 0], [100, 0], [100, 100], [0, 100]]),
        area(2, [[200, 1100], [400, 1100], [400, 1200], [200, 1200]]),
        area(3, [[1700, 200], [1800, 200], [1800, 400], [1700, 400]])
    ];
    assert.equal(validateSingleTrunkBaseEdges({ areas, redBaseId: 1, blueBaseId: 2, width, height }), true);
    assert.equal(validateSingleTrunkBaseEdges({ areas, redBaseId: 1, blueBaseId: 3, width, height }), true);
});
