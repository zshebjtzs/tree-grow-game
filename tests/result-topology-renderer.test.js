import test from 'node:test';
import assert from 'node:assert/strict';
import {
    captureResultTopology,
    drawResultTopology,
    drawResultTopologyHighlights
} from '../js/presentation/ResultTopologyRenderer.js';

function createCanvas() {
    const calls = [];
    const context = new Proxy({}, {
        get(target, key) {
            if (key === 'setLineDash') return (...args) => calls.push(['setLineDash', ...args]);
            if (key === 'setTransform') return (...args) => calls.push(['setTransform', ...args]);
            if (key === 'clearRect') return (...args) => calls.push(['clearRect', ...args]);
            if (key === 'beginPath' || key === 'stroke' || key === 'fill' || key === 'save' || key === 'restore' || key === 'closePath') {
                return (...args) => calls.push([key, ...args]);
            }
            if (key === 'arc' || key === 'moveTo' || key === 'lineTo' || key === 'translate') {
                return (...args) => calls.push([key, ...args]);
            }
            return target[key];
        },
        set(target, key, value) { target[key] = value; return true; }
    });
    return {
        width: 320,
        height: 224,
        calls,
        getBoundingClientRect: () => ({ width: 320, height: 224 }),
        getContext: () => context
    };
}

test('captureResultTopology snapshots only live, drawable nodes and preserves graph identity', () => {
    const live = [
        { id: 1, x: 10, y: 20, owner: 'red', parentId: null, isRoot: true },
        { id: 2, x: 30, y: 45, owner: 'blue', parentId: null, isRoot: true },
        { id: 3, x: 18, y: 28, owner: 'red', parentId: 1, isRoot: false, isFrozen: true }
    ];
    const snapshot = captureResultTopology({ getAliveNodes: () => live });
    assert.equal(snapshot.nodes.length, 3);
    assert.deepEqual(snapshot.nodes[2], {
        id: 3, x: 18, y: 28, owner: 'red', parentId: 1, isRoot: false, isFrozen: true
    });
    assert.equal(Object.isFrozen(snapshot), true);
    assert.equal(Object.isFrozen(snapshot.nodes), true);
    assert.equal(Object.isFrozen(snapshot.nodes[0]), true);
    assert.deepEqual(snapshot.bounds, { minX: 10, maxX: 30, minY: 20, maxY: 45, width: 20, height: 25 });
});

test('captureResultTopology safely returns an empty snapshot when no nodes are available', () => {
    assert.deepEqual(captureResultTopology({ getAliveNodes: () => [] }), {
        nodes: [], bounds: null
    });
    assert.equal(captureResultTopology(null), null);
});

test('result topology renderer draws a static graph and an independent highlight layer', () => {
    const snapshot = captureResultTopology({
        getAliveNodes: () => [
            { id: 1, x: 0, y: 0, owner: 'red', parentId: null, isRoot: true },
            { id: 2, x: 10, y: 12, owner: 'red', parentId: 1, isRoot: false },
            { id: 3, x: 24, y: 8, owner: 'blue', parentId: null, isRoot: true }
        ]
    });
    const base = createCanvas();
    const overlay = createCanvas();
    assert.equal(drawResultTopology(base, snapshot), true);
    assert.equal(drawResultTopologyHighlights(overlay, snapshot, [2, 999]), true);
    assert.ok(base.calls.some(call => call[0] === 'lineTo'));
    assert.ok(overlay.calls.some(call => call[0] === 'arc'));
});

test('result topology renderer clears the canvas and reports unavailable data without drawing a fake graph', () => {
    const canvas = createCanvas();
    assert.equal(drawResultTopology(canvas, { nodes: [], bounds: null }), false);
    assert.ok(canvas.calls.some(call => call[0] === 'clearRect'));
    assert.equal(canvas.calls.some(call => call[0] === 'lineTo'), false);
});
