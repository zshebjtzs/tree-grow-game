import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateAdaptiveMapFit, getMapDimensions, resolveMapDimensions } from './MapLayout.js';

test('world dimensions match the region-count scale', () => {
    assert.deepEqual(getMapDimensions(20), { width: 1138, height: 759 });
    assert.deepEqual(getMapDimensions(30), { width: 1394, height: 930 });
    assert.deepEqual(getMapDimensions(50), { width: 1800, height: 1200 });
    assert.deepEqual(getMapDimensions(75), { width: 2205, height: 1470 });
    assert.deepEqual(getMapDimensions(100), { width: 2546, height: 1697 });
});

test('world dimension calculation rejects invalid region counts', () => {
    for (const value of [0, -1, 1.2, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, null, undefined]) assert.throws(() => getMapDimensions(value), TypeError);
});

test('adaptive default keeps baseline scale for small and large worlds', () => {
    const base = calculateAdaptiveMapFit(1000, 500, 1800, 1200, 50);
    const small = calculateAdaptiveMapFit(1000, 500, 1138, 759, 20);
    const large = calculateAdaptiveMapFit(1000, 500, 2546, 1697, 100);
    assert.deepEqual(base, { width: 750, height: 500, scale: 500 / 1200 });
    assert.equal(small.width, 749);
    assert.equal(small.height, 500);
    assert.equal(large.width, 1060);
    assert.equal(large.height, 707);
    assert.equal(large.scale, 500 / 1200);
});

test('adaptive fit validates viewport, world, and region dimensions', () => {
    assert.throws(() => calculateAdaptiveMapFit(-1, 500, 1800, 1200, 50), TypeError);
    assert.throws(() => calculateAdaptiveMapFit(1000, 500, 0, 1200, 50), RangeError);
    assert.throws(() => calculateAdaptiveMapFit(1000, 500, 1800, 1200, 0), TypeError);
    assert.deepEqual(calculateAdaptiveMapFit(0, 500, 1800, 1200, 50), { width: 0, height: 0, scale: 0 });
});

test('legacy saves resolve to the historical fixed world regardless of region count', () => {
    assert.deepEqual(resolveMapDimensions({ areaCount: 100 }), { width: 1800, height: 1200, legacy: true });
});

test('new saves resolve explicit world dimensions and reject malformed dimensions', () => {
    assert.deepEqual(resolveMapDimensions({ areaCount: 20, mapDimensions: { width: 1138, height: 759 } }),
        { width: 1138, height: 759, legacy: false });
    assert.deepEqual(resolveMapDimensions({ areaCount: 100, mapDimensions: { width: 2546, height: 1697 } }),
        { width: 2546, height: 1697, legacy: false });
    for (const mapDimensions of [null, {}, { width: 2546 }, { width: 0, height: 1200 },
        { width: 10001, height: 1200 }, { width: 2546.5, height: 1697 },
        { width: 2546, height: 1697, extra: true }]) {
        assert.throws(() => resolveMapDimensions({ areaCount: 100, mapDimensions }), /dimensions are invalid/);
    }
});
