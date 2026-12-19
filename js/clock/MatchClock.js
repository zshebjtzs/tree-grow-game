import { normalizeClockConfig } from './ClockConfig.js';

const SIDES = Object.freeze(['red', 'blue']);
const DEFAULT_TICK_INTERVAL_MS = 100;

function requireSide(side) {
    if (!SIDES.includes(side)) {
        throw new TypeError('Clock side must be "red" or "blue"');
    }
}

function defaultNow() {
    return globalThis.performance?.now?.() ?? Date.now();
}

/**
 * Match-owned chess clock.
 *
 * The clock measures elapsed time from a monotonic timestamp. Interval
 * callbacks only refresh observers; elapsed time is never accumulated from
 * callback counts, so delayed/background callbacks do not create drift.
 */
export class MatchClock {
    #config;
    #remaining;
    #turnLimitMs = null;
    #activeSide = null;
    #status = 'waiting';
    #lastStartedAt = null;
    #intervalId = null;
    #disposed = false;
    #now;
    #setInterval;
    #clearInterval;
    #tickIntervalMs;
    #onChange;
    #onTimeout;

    constructor(config, {
        now = defaultNow,
        setInterval: schedule = globalThis.setInterval?.bind(globalThis),
        clearInterval: cancel = globalThis.clearInterval?.bind(globalThis),
        tickIntervalMs = DEFAULT_TICK_INTERVAL_MS,
        turnLimitMs = null,
        onChange = () => {},
        onTimeout = () => {}
    } = {}) {
        this.#config = normalizeClockConfig(config);
        if (typeof now !== 'function' || typeof schedule !== 'function' ||
            typeof cancel !== 'function' || typeof onChange !== 'function' ||
            typeof onTimeout !== 'function') {
            throw new TypeError('Invalid MatchClock dependencies');
        }
        if (!Number.isFinite(tickIntervalMs) || tickIntervalMs <= 0) {
            throw new TypeError('MatchClock tickIntervalMs must be positive');
        }

        if (turnLimitMs !== null && (!Number.isSafeInteger(turnLimitMs) || turnLimitMs <= 0 || turnLimitMs > this.#config.initialTimeMs)) {
            throw new TypeError('MatchClock turnLimitMs must be a positive value within the initial clock duration');
        }
        this.#turnLimitMs = turnLimitMs;
        this.#now = now;
        this.#setInterval = schedule;
        this.#clearInterval = cancel;
        this.#tickIntervalMs = tickIntervalMs;
        this.#onChange = onChange;
        this.#onTimeout = onTimeout;
        this.#remaining = { red: this.#config.initialTimeMs, blue: this.#config.initialTimeMs };
    }

    get status() { return this.#status; }
    get activeSide() { return this.#activeSide; }
    get isDisposed() { return this.#disposed; }

    getSnapshot() {
        return Object.freeze({
            status: this.#status,
            activeSide: this.#activeSide,
            remainingMs: Object.freeze({ ...this.#remaining })
        });
    }

    /**
     * Starts a human player's clock. AI turns are represented by isHuman=false
     * and deliberately leave both clocks stopped.
     */
    startTurn(side, { isHuman = true } = {}) {
        if (this.#disposed || this.#status === 'finished') return false;
        if (this.#status === 'timeout') {
            if (this.#turnLimitMs === null) return false;
            this.#status = 'waiting';
            this.#activeSide = null;
            this.#lastStartedAt = null;
        }
        requireSide(side);
        if (typeof isHuman !== 'boolean') throw new TypeError('isHuman must be a boolean');

        if (!this.#syncElapsed()) return false;
        this.#clearTimer();
        this.#activeSide = isHuman ? side : null;
        if (this.#turnLimitMs !== null) this.#remaining[side] = this.#turnLimitMs;

        if (this.#status === 'paused') {
            this.#notify();
            return true;
        }

        if (this.#activeSide) {
            this.#status = 'active';
            this.#lastStartedAt = this.#now();
            this.#scheduleTimer();
        } else {
            this.#status = 'waiting';
            this.#lastStartedAt = null;
        }
        this.#notify();
        return true;
    }

    /**
     * Commits one accepted action. A running human clock receives increment;
     * AI actions are accepted while no human clock is active and receive none.
     */
    completeAction(side) {
        if (this.#disposed || ['finished', 'timeout'].includes(this.#status)) return false;
        requireSide(side);

        if (this.#activeSide === null) return true;
        if (this.#activeSide !== side || this.#status !== 'active') return false;
        if (!this.#syncElapsed()) return false;

        this.#remaining[side] += this.#config.incrementMs;
        this.#clearTimer();
        this.#activeSide = null;
        this.#lastStartedAt = null;
        this.#status = 'waiting';
        this.#notify();
        return true;
    }

    /** Restore persisted balances without starting the clock. */
    restorePaused({ remainingMs, activeSide = null }) {
        if (this.#disposed || this.#status !== 'waiting') return false;
        if (!remainingMs || typeof remainingMs !== 'object' || Array.isArray(remainingMs)) {
            throw new TypeError('Invalid restored clock balances');
        }
        for (const side of SIDES) {
            if (!Number.isSafeInteger(remainingMs[side]) || remainingMs[side] < 0) {
                throw new TypeError(`Invalid restored clock balance for ${side}`);
            }
        }
        if (activeSide !== null) requireSide(activeSide);
        this.#remaining = { red: remainingMs.red, blue: remainingMs.blue };
        this.#activeSide = activeSide;
        this.#lastStartedAt = null;
        this.#status = 'paused';
        this.#notify();
        return true;
    }

    /** Refreshes elapsed time synchronously before accepting a human action. */
    refresh() {
        if (this.#disposed || ['finished', 'timeout'].includes(this.#status)) return false;
        return this.#syncElapsed();
    }

    pause() {
        if (this.#disposed || ['finished', 'timeout', 'paused'].includes(this.#status)) return false;
        if (!this.#syncElapsed()) return false;
        this.#clearTimer();
        this.#status = 'paused';
        this.#notify();
        return true;
    }

    resume() {
        if (this.#disposed || this.#status !== 'paused') return false;
        if (this.#activeSide) {
            this.#status = 'active';
            this.#lastStartedAt = this.#now();
            this.#scheduleTimer();
        } else {
            this.#status = 'waiting';
            this.#lastStartedAt = null;
        }
        this.#notify();
        return true;
    }

    finish() {
        if (this.#disposed || this.#status === 'finished') return false;
        if (this.#status !== 'timeout' && !this.#syncElapsed()) return false;
        if (this.#status === 'timeout') return false;
        this.#clearTimer();
        this.#activeSide = null;
        this.#lastStartedAt = null;
        this.#status = 'finished';
        this.#notify();
        return true;
    }

    dispose() {
        if (this.#disposed) return false;
        this.#clearTimer();
        this.#disposed = true;
        this.#activeSide = null;
        this.#lastStartedAt = null;
        this.#status = 'finished';
        return true;
    }

    #syncElapsed() {
        if (this.#status !== 'active' || !this.#activeSide || this.#lastStartedAt === null) {
            return this.#status !== 'timeout';
        }

        const now = this.#now();
        const elapsed = Math.max(0, now - this.#lastStartedAt);
        this.#lastStartedAt = now;
        const side = this.#activeSide;
        this.#remaining[side] = Math.max(0, this.#remaining[side] - elapsed);

        if (this.#remaining[side] <= 0) {
            this.#remaining[side] = 0;
            this.#clearTimer();
            this.#activeSide = null;
            this.#lastStartedAt = null;
            this.#status = 'timeout';
            this.#notify();
            this.#onTimeout(side);
            return false;
        }

        this.#notify();
        return true;
    }

    #scheduleTimer() {
        if (this.#intervalId !== null) return;
        this.#intervalId = this.#setInterval(() => this.#syncElapsed(), this.#tickIntervalMs);
    }

    #clearTimer() {
        if (this.#intervalId === null) return;
        this.#clearInterval(this.#intervalId);
        this.#intervalId = null;
    }

    #notify() {
        this.#onChange(this.getSnapshot());
    }
}
