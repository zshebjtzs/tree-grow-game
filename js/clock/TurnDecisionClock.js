const DEFAULT_TICK_INTERVAL_MS = 50;

/**
 * Per-turn decision timer. It deliberately does not own match time balances:
 * the existing MatchClock remains responsible for the independent match clock.
 */
export class TurnDecisionClock {
    #durationMs;
    #remainingMs;
    #activeSide = null;
    #status = 'waiting';
    #startedAt = null;
    #interval = null;
    #now;
    #schedule;
    #cancel;
    #onChange;
    #onTimeout;

    constructor({ durationMs = 4_000, now = () => globalThis.performance?.now?.() ?? Date.now(),
        setInterval: schedule = globalThis.setInterval?.bind(globalThis),
        clearInterval: cancel = globalThis.clearInterval?.bind(globalThis),
        onChange = () => {}, onTimeout = () => {} } = {}) {
        if (!Number.isSafeInteger(durationMs) || durationMs <= 0 ||
            typeof now !== 'function' || typeof schedule !== 'function' ||
            typeof cancel !== 'function' || typeof onChange !== 'function' ||
            typeof onTimeout !== 'function') throw new TypeError('Invalid turn decision clock configuration');
        this.#durationMs = durationMs;
        this.#remainingMs = durationMs;
        this.#now = now;
        this.#schedule = schedule;
        this.#cancel = cancel;
        this.#onChange = onChange;
        this.#onTimeout = onTimeout;
    }

    get status() { return this.#status; }
    get activeSide() { return this.#activeSide; }

    getSnapshot() {
        const remainingMs = this.#status === 'active'
            ? Math.max(0, this.#remainingMs - Math.max(0, this.#now() - this.#startedAt))
            : this.#remainingMs;
        return Object.freeze({ status: this.#status, activeSide: this.#activeSide, remainingMs });
    }

    startTurn(side) {
        if (!['red', 'blue'].includes(side) || ['finished', 'timeout'].includes(this.#status)) return false;
        this.#clear();
        this.#activeSide = side;
        this.#remainingMs = this.#durationMs;
        this.#status = 'active';
        this.#startedAt = this.#now();
        this.#interval = this.#schedule(() => this.refresh(), DEFAULT_TICK_INTERVAL_MS);
        this.#notify();
        return true;
    }

    completeTurn(side) {
        if (this.#status !== 'active' || this.#activeSide !== side || !this.refresh()) return false;
        this.#clear();
        this.#remainingMs = this.#durationMs;
        this.#activeSide = null;
        this.#startedAt = null;
        this.#status = 'waiting';
        this.#notify();
        return true;
    }

    refresh() {
        if (this.#status !== 'active') return this.#status !== 'timeout';
        const elapsed = Math.max(0, this.#now() - this.#startedAt);
        this.#remainingMs = Math.max(0, this.#remainingMs - elapsed);
        this.#startedAt = this.#now();
        if (this.#remainingMs <= 0) {
            const side = this.#activeSide;
            this.#remainingMs = 0;
            this.#clear();
            this.#activeSide = null;
            this.#startedAt = null;
            this.#status = 'timeout';
            this.#notify();
            this.#onTimeout(side);
            return false;
        }
        this.#notify();
        return true;
    }

    pause() {
        if (this.#status !== 'active' || !this.refresh()) return false;
        this.#clear();
        this.#status = 'paused';
        this.#notify();
        return true;
    }

    resume() {
        if (this.#status !== 'paused') return false;
        this.#status = 'active';
        this.#startedAt = this.#now();
        this.#interval = this.#schedule(() => this.refresh(), DEFAULT_TICK_INTERVAL_MS);
        this.#notify();
        return true;
    }

    restorePaused({ remainingMs, activeSide }) {
        if (this.#status !== 'waiting' || !Number.isSafeInteger(remainingMs) ||
            remainingMs < 0 || remainingMs > this.#durationMs ||
            !['red', 'blue'].includes(activeSide)) return false;
        this.#remainingMs = remainingMs;
        this.#activeSide = activeSide;
        this.#startedAt = null;
        this.#status = 'paused';
        this.#notify();
        return true;
    }

    finish() {
        if (['finished', 'timeout'].includes(this.#status)) return false;
        this.#clear();
        this.#activeSide = null;
        this.#startedAt = null;
        this.#status = 'finished';
        this.#notify();
        return true;
    }

    dispose() {
        this.#clear();
        this.#activeSide = null;
        this.#startedAt = null;
        this.#status = 'finished';
    }

    #clear() {
        if (this.#interval !== null) this.#cancel(this.#interval);
        this.#interval = null;
    }

    #notify() { this.#onChange(this.getSnapshot()); }
}
