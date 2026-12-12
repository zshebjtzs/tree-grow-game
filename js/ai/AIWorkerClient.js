/**
 * Runs one AI decision per dedicated Worker instance.
 * Terminating the instance is the cancellation primitive: synchronous search
 * cannot process a queued cancel message until the search has already ended.
 */
export class AIWorkerClient {
    #workerFactory;
    #onMessage;
    #onError;
    #worker = null;
    #generation = 0;

    constructor({ workerFactory = null, onMessage = () => {}, onError = () => {} } = {}) {
        if (workerFactory !== null && typeof workerFactory !== 'function') {
            throw new TypeError('AIWorkerClient workerFactory must be a function or null');
        }
        if (typeof onMessage !== 'function' || typeof onError !== 'function') {
            throw new TypeError('AIWorkerClient callbacks must be functions');
        }
        this.#workerFactory = workerFactory;
        this.#onMessage = onMessage;
        this.#onError = onError;
    }

    get available() {
        return typeof this.#workerFactory === 'function';
    }

    get active() {
        return this.#worker !== null;
    }

    request(payload) {
        if (!this.available) throw new Error('Web Worker is not available');
        if (!payload || typeof payload !== 'object') {
            throw new TypeError('AIWorkerClient request payload must be an object');
        }

        this.cancel();
        const generation = this.#generation;
        const worker = this.#workerFactory();
        if (!worker || typeof worker.postMessage !== 'function' ||
            typeof worker.terminate !== 'function') {
            throw new TypeError('AIWorkerClient factory returned an invalid Worker');
        }
        this.#worker = worker;

        worker.onmessage = event => {
            if (!this.#isCurrent(worker, generation)) return;
            const message = event?.data;
            const terminal = Boolean(message && (
                message.type === 'decision' ||
                Object.prototype.hasOwnProperty.call(message, 'error')
            ));
            try {
                this.#onMessage(message);
            } finally {
                if (terminal) this.#release(worker, generation);
            }
        };

        worker.onerror = event => {
            if (!this.#isCurrent(worker, generation)) return;
            event?.preventDefault?.();
            this.#release(worker, generation);
            this.#onError(event);
        };

        try {
            worker.postMessage(payload);
        } catch (error) {
            this.#release(worker, generation);
            throw error;
        }
    }

    cancel() {
        this.#generation += 1;
        const worker = this.#worker;
        this.#worker = null;
        if (worker) worker.terminate();
        return Boolean(worker);
    }

    dispose() {
        return this.cancel();
    }

    #isCurrent(worker, generation) {
        return this.#worker === worker && this.#generation === generation;
    }

    #release(worker, generation) {
        if (!this.#isCurrent(worker, generation)) return false;
        this.#worker = null;
        worker.terminate();
        return true;
    }
}
