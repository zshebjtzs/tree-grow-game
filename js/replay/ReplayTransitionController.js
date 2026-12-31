export class ReplayTransitionController {
    constructor({ setTimer = globalThis.setTimeout, clearTimer = globalThis.clearTimeout, duration = 780 } = {}) {
        this.setTimer = setTimer;
        this.clearTimer = clearTimer;
        this.duration = duration;
        this.root = null;
        this.timer = null;
    }

    run(root, { reducedMotion = false } = {}) {
        this.cancel();
        if (!root?.classList || reducedMotion) return false;
        this.root = root;
        root.classList.remove('replay-transition-active');
        // Force a style boundary so repeated imports can replay the sequence.
        void root.offsetWidth;
        root.classList.add('replay-transition-active');
        this.timer = this.setTimer(() => {
            this.timer = null;
            this.root?.classList?.remove('replay-transition-active');
            this.root = null;
        }, this.duration);
        return true;
    }

    cancel() {
        if (this.timer !== null) this.clearTimer(this.timer);
        this.timer = null;
        this.root?.classList?.remove('replay-transition-active');
        this.root = null;
    }

    destroy() { this.cancel(); }
}
