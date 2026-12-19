import test from 'node:test';
import assert from 'node:assert/strict';
import { MapManager } from './MapManager.js';

test('loadMapFromSeeds rejects invalid, out-of-bounds, and duplicate seeds', () => {
    const manager = new MapManager(100, 80);
    assert.throws(() => manager.loadMapFromSeeds([[10, 10]]), /至少/);
    assert.throws(() => manager.loadMapFromSeeds([[10, 10], [NaN, 20]]), /有限坐标/);
    assert.throws(() => manager.loadMapFromSeeds([[10, 10], [101, 20]]), /有限坐标/);
    assert.throws(() => manager.loadMapFromSeeds([[10, 10], [10, 10]]), /不能重复/);
});

test('loadMapFromSeeds accepts valid seeds and builds matching areas', () => {
    const manager = new MapManager(100, 80);
    const areas = manager.loadMapFromSeeds([[20, 20], [80, 20], [50, 65]]);
    assert.equal(areas.length, 3);
    assert.deepEqual(manager.seeds, [[20, 20], [80, 20], [50, 65]]);
});

test('MapManager validates dynamic world dimensions and builds within the supplied bounds', () => {
    assert.throws(() => new MapManager(0, 1200), /positive safe integers/);
    assert.throws(() => new MapManager(1800, NaN), /positive safe integers/);
    const manager = new MapManager(2546, 1697);
    const areas = manager.loadMapFromSeeds([[100, 100], [2400, 100], [1200, 1500]]);
    assert.equal(areas.length, 3);
    for (const area of areas) for (const [x, y] of area.vertices) {
        assert.ok(x >= 0 && x <= 2546);
        assert.ok(y >= 0 && y <= 1697);
    }
});
