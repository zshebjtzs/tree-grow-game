const REQUIRED_IDENTIFIERS = ['modeId', 'rulesetId'];

let sessionSequence = 0;

function requireNonEmptyString(value, field) {
    if (typeof value !== 'string' || value.trim().length === 0) {
        throw new TypeError(`Invalid MatchContext: ${field} must be a non-empty string`);
    }
    return value;
}

function cloneConfigValue(value, seen = new WeakMap()) {
    if (value === null || ['string', 'number', 'boolean', 'undefined'].includes(typeof value)) {
        return value;
    }

    if (typeof value !== 'object') {
        throw new TypeError('Invalid MatchContext config: values must be plain data');
    }

    if (seen.has(value)) {
        return seen.get(value);
    }

    if (Array.isArray(value)) {
        const clone = [];
        seen.set(value, clone);
        for (const item of value) {
            clone.push(cloneConfigValue(item, seen));
        }
        return clone;
    }

    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
        throw new TypeError('Invalid MatchContext config: objects must be plain objects');
    }

    const clone = {};
    seen.set(value, clone);
    for (const [key, item] of Object.entries(value)) {
        clone[key] = cloneConfigValue(item, seen);
    }
    return clone;
}

function deepFreeze(value, seen = new WeakSet()) {
    if (!value || typeof value !== 'object' || seen.has(value)) {
        return value;
    }

    seen.add(value);
    for (const item of Object.values(value)) {
        deepFreeze(item, seen);
    }
    return Object.freeze(value);
}

function createSessionId() {
    if (typeof globalThis.crypto?.randomUUID === 'function') {
        return globalThis.crypto.randomUUID();
    }

    sessionSequence += 1;
    return `match-${Date.now().toString(36)}-${sessionSequence.toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Owns the identity and lifecycle of one match.
 *
 * MatchContext deliberately has no dependency on the DOM, Canvas, game
 * rules, or a particular runtime implementation. Resource cleanup callbacks
 * are synchronous and run in reverse registration order.
 */
export class MatchContext {
    #sessionId;
    #modeId;
    #rulesetId;
    #config;
    #status = 'active';
    #cleanups = [];

    constructor({ sessionId = createSessionId(), modeId, rulesetId, config = {} } = {}) {
        this.#sessionId = requireNonEmptyString(sessionId, 'sessionId');

        for (const field of REQUIRED_IDENTIFIERS) {
            requireNonEmptyString(field === 'modeId' ? modeId : rulesetId, field);
        }

        this.#modeId = modeId;
        this.#rulesetId = rulesetId;

        if (!config || typeof config !== 'object' || Array.isArray(config)) {
            throw new TypeError('Invalid MatchContext config: expected a plain object');
        }

        this.#config = deepFreeze(cloneConfigValue(config));
    }

    get sessionId() {
        return this.#sessionId;
    }

    get modeId() {
        return this.#modeId;
    }

    get rulesetId() {
        return this.#rulesetId;
    }

    get config() {
        return this.#config;
    }

    get status() {
        return this.#status;
    }

    get isActive() {
        return this.#status === 'active';
    }

    get isCompleted() {
        return this.#status === 'completed';
    }

    get isDisposed() {
        return this.#status === 'disposed';
    }

    /**
     * Marks the match as completed without releasing its resources.
     * The caller may continue reading match results/history until disposal.
     */
    complete() {
        if (this.isDisposed) {
            throw new Error('Cannot complete a disposed MatchContext');
        }

        if (this.isCompleted) {
            return false;
        }

        this.#status = 'completed';
        return true;
    }

    /**
     * Registers a synchronous cleanup callback.
     * Returns an unregister function, which is safe to call more than once.
     */
    registerCleanup(cleanup) {
        if (this.isDisposed) {
            throw new Error('Cannot register resources on a disposed MatchContext');
        }
        if (typeof cleanup !== 'function') {
            throw new TypeError('MatchContext cleanup must be a function');
        }

        const entry = { cleanup, active: true };
        this.#cleanups.push(entry);

        return () => {
            if (!entry.active) {
                return false;
            }
            entry.active = false;
            return true;
        };
    }

    /**
     * Registers a resource and the function that releases it.
     * Returns an unregister function.
     */
    registerResource(resource, disposer) {
        if (typeof disposer !== 'function') {
            throw new TypeError('MatchContext resource disposer must be a function');
        }
        return this.registerCleanup(() => disposer(resource));
    }

    /**
     * Releases registered resources once, in reverse registration order.
     * All callbacks are attempted even if one fails.
     */
    dispose() {
        if (this.isDisposed) {
            return false;
        }

        this.#status = 'disposed';
        const entries = this.#cleanups.splice(0).reverse();
        const errors = [];

        for (const entry of entries) {
            if (!entry.active) {
                continue;
            }

            entry.active = false;
            try {
                entry.cleanup();
            } catch (error) {
                errors.push(error);
            }
        }

        if (errors.length > 0) {
            throw new AggregateError(errors, 'One or more MatchContext cleanup callbacks failed');
        }

        return true;
    }
}
