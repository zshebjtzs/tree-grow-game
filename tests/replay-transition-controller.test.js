import test from 'node:test';
import assert from 'node:assert/strict';
import { ReplayTransitionController } from '../js/replay/ReplayTransitionController.js';

function createRoot() {
    const classes = new Set();
    return { classList: {
        add: value => classes.add(value),
        remove: value => classes.delete(value),
        contains: value => classes.has(value)
    }, get offsetWidth() { return 800; }, classes };
}

test('replay transition activates the staged presentation and cleans up at completion', () => {
    let callback = null, delay = 0;
    const controller = new ReplayTransitionController({
        setTimer: (fn, ms) => { callback = fn; delay = ms; return 1; },
        clearTimer: () => { callback = null; }
    });
    const root = createRoot();
    assert.equal(controller.run(root), true);
    assert.equal(root.classList.contains('replay-transition-active'), true);
    assert.equal(delay, 780);
    callback();
    assert.equal(root.classList.contains('replay-transition-active'), false);
});

test('replay transition can be cancelled and restarted without stale completion', () => {
    let callbacks = [];
    const controller = new ReplayTransitionController({
        setTimer: fn => { callbacks.push(fn); return callbacks.length; },
        clearTimer: () => {}
    });
    const first = createRoot(), second = createRoot();
    controller.run(first);
    controller.run(second);
    assert.equal(first.classList.contains('replay-transition-active'), false);
    assert.equal(second.classList.contains('replay-transition-active'), true);
    controller.cancel();
    assert.equal(second.classList.contains('replay-transition-active'), false);
});

test('reduced motion presents the completed replay state without animation', () => {
    let scheduled = false;
    const controller = new ReplayTransitionController({ setTimer: () => { scheduled = true; return 1; } });
    const root = createRoot();
    assert.equal(controller.run(root, { reducedMotion: true }), false);
    assert.equal(scheduled, false);
    assert.equal(root.classList.contains('replay-transition-active'), false);
});
