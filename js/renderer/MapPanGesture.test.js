import test from 'node:test';
import assert from 'node:assert/strict';
import { createMapPanGesture, isMapPanStart, matchesMapPanPointer, updateMapPanGesture } from './MapPanGesture.js';

const pointer = (button, pointerType = 'mouse') => ({ button, pointerType, pointerId: 7, clientX: 100, clientY: 80 });

test('middle mouse starts temporary pan in both locked and unlocked live maps', () => {
    assert.equal(isMapPanStart(pointer(1), { locked: true, allowUnlockedDrag: true }), true);
    assert.equal(isMapPanStart(pointer(1), { locked: false, allowUnlockedDrag: true }), true);
    assert.equal(isMapPanStart(pointer(1), { locked: true, allowUnlockedDrag: false }), true);
});

test('left mouse pan keeps its existing mode restrictions', () => {
    assert.equal(isMapPanStart(pointer(0), { locked: true, allowUnlockedDrag: true }), false);
    assert.equal(isMapPanStart(pointer(0), { locked: false, allowUnlockedDrag: true }), true);
    assert.equal(isMapPanStart(pointer(0), { locked: true, spacePanActive: true }), true);
    assert.equal(isMapPanStart(pointer(0, 'touch'), { locked: false, allowUnlockedDrag: true }), true);
    assert.equal(isMapPanStart(pointer(1, 'touch'), { locked: true, allowUnlockedDrag: true }), false);
});

test('pan gesture ignores other pointers and starts moving only after the drag threshold', () => {
    const gesture = createMapPanGesture(pointer(1), 12, -8, { suppressClick: true });
    assert.equal(updateMapPanGesture(gesture, { pointerId: 8, clientX: 150, clientY: 120 }), null);
    assert.deepEqual(updateMapPanGesture(gesture, { pointerId: 7, clientX: 102, clientY: 81 }), { dx: 2, dy: 1, moved: false });
    assert.deepEqual(updateMapPanGesture(gesture, { pointerId: 7, clientX: 104, clientY: 82 }), { dx: 4, dy: 2, moved: true });
    assert.equal(matchesMapPanPointer(gesture, { pointerId: 7 }), true);
    assert.equal(matchesMapPanPointer(gesture, { pointerId: 8 }), false);
    assert.equal(matchesMapPanPointer(gesture, null), true);
});

test('pan gesture rejects invalid coordinates and origins', () => {
    assert.throws(() => createMapPanGesture(pointer(1), NaN, 0), TypeError);
    assert.throws(() => updateMapPanGesture(createMapPanGesture(pointer(1), 0, 0), { pointerId: 7, clientX: Infinity, clientY: 0 }), TypeError);
});
