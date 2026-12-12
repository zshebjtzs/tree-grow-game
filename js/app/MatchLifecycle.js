import { MatchContext } from './MatchContext.js';

/**
 * Owns the current match context and serializes match replacement.
 * The previous context is fully disposed before a replacement is published.
 */
export class MatchLifecycle {
    #current = null;
    #onDispose;

    constructor({ onDispose = () => {} } = {}) {
        if (typeof onDispose !== 'function') {
            throw new TypeError('MatchLifecycle onDispose must be a function');
        }
        this.#onDispose = onDispose;
    }

    get current() {
        return this.#current;
    }

    isCurrent(sessionId) {
        return typeof sessionId === 'string' &&
            this.#current?.sessionId === sessionId &&
            !this.#current.isDisposed;
    }

    start(definition) {
        this.dispose();
        const context = new MatchContext(definition);
        this.#current = context;
        context.registerCleanup(() => this.#onDispose(context));
        return context;
    }

    complete(sessionId = this.#current?.sessionId) {
        if (!this.isCurrent(sessionId)) return false;
        return this.#current.complete();
    }

    dispose() {
        const context = this.#current;
        if (!context) return false;

        try {
            return context.dispose();
        } finally {
            if (this.#current === context) this.#current = null;
        }
    }
}
