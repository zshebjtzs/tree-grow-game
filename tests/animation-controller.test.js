import test from 'node:test';
import assert from 'node:assert/strict';
import { AnimationController } from '../js/presentation/AnimationController.js';

test('disabling animations finishes the active task exactly once', () => {
    const scheduled = new Map();
    const cancelled = [];
    let nextId = 0;
    const controller = new AnimationController({
        requestFrame: callback => { const id = ++nextId; scheduled.set(id, callback); return id; },
        cancelFrame: id => { cancelled.push(id); scheduled.delete(id); }
    });
    const updates = [];
    let completed = 0;

    controller.play({
        duration: 500,
        onUpdate: progress => updates.push(progress),
        onComplete: () => completed++
    });
    assert.equal(controller.isRunning, true);
    assert.equal(scheduled.size, 1);

    controller.setEnabled(false);
    assert.equal(controller.isRunning, false);
    assert.equal(scheduled.size, 0);
    assert.deepEqual(updates, [1]);
    assert.equal(completed, 1);
    assert.equal(cancelled.length, 1);
});

test('new animations complete synchronously while animation is disabled', () => {
    const scheduled = [];
    const controller = new AnimationController({
        requestFrame: callback => { scheduled.push(callback); return scheduled.length; },
        cancelFrame: () => {}
    });
    controller.setEnabled(false);
    const updates = [];
    let completed = 0;

    controller.play({
        duration: 250,
        onUpdate: progress => updates.push(progress),
        onComplete: () => completed++
    });

    assert.deepEqual(updates, [1]);
    assert.equal(completed, 1);
    assert.equal(scheduled.length, 0);
    assert.equal(controller.isRunning, false);
});

test('re-enabling animations restores normal frame scheduling', () => {
    const scheduled = [];
    const controller = new AnimationController({
        requestFrame: callback => { scheduled.push(callback); return scheduled.length; },
        cancelFrame: () => {}
    });
    controller.setEnabled(false);
    controller.setEnabled(true);
    controller.play({ duration: 100 });
    assert.equal(scheduled.length, 1);
    assert.equal(controller.isRunning, true);
});
