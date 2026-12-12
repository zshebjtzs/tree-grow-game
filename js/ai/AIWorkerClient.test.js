import test from 'node:test';
import assert from 'node:assert/strict';
import { AIWorkerClient } from './AIWorkerClient.js';

class FakeWorker {
    terminated = false;
    posted = null;
    onmessage = null;
    onerror = null;

    postMessage(payload) { this.posted = payload; }
    terminate() { this.terminated = true; }
    emit(data) { this.onmessage?.({ data }); }
    fail(message = 'worker failed') {
        let prevented = false;
        this.onerror?.({
            message,
            preventDefault() { prevented = true; }
        });
        return () => prevented;
    }
}

test('creates one Worker per request and terminates it after a terminal decision', () => {
    const workers = [];
    const messages = [];
    const client = new AIWorkerClient({
        workerFactory: () => {
            const worker = new FakeWorker();
            workers.push(worker);
            return worker;
        },
        onMessage: message => messages.push(message)
    });

    client.request({ requestId: 1 });
    assert.equal(client.active, true);
    workers[0].emit({ type: 'progress' });
    assert.equal(workers[0].terminated, false);
    workers[0].emit({ type: 'decision' });

    assert.equal(messages.length, 2);
    assert.equal(workers[0].terminated, true);
    assert.equal(client.active, false);
});

test('cancel terminates synchronous work and ignores any late messages', () => {
    const workers = [];
    const messages = [];
    const client = new AIWorkerClient({
        workerFactory: () => {
            const worker = new FakeWorker();
            workers.push(worker);
            return worker;
        },
        onMessage: message => messages.push(message)
    });

    client.request({ requestId: 1 });
    assert.equal(client.cancel(), true);
    assert.equal(workers[0].terminated, true);
    workers[0].emit({ type: 'decision' });

    assert.equal(messages.length, 0);
    assert.equal(client.active, false);
});

test('a replacement request terminates its predecessor and rejects predecessor messages', () => {
    const workers = [];
    const messages = [];
    const client = new AIWorkerClient({
        workerFactory: () => {
            const worker = new FakeWorker();
            workers.push(worker);
            return worker;
        },
        onMessage: message => messages.push(message)
    });

    client.request({ requestId: 1 });
    client.request({ requestId: 2 });
    workers[0].emit({ type: 'decision', requestId: 1 });
    workers[1].emit({ type: 'decision', requestId: 2 });

    assert.equal(workers[0].terminated, true);
    assert.equal(workers[1].terminated, true);
    assert.deepEqual(messages.map(message => message.requestId), [2]);
});

test('Worker errors release the instance and notify the application once', () => {
    const worker = new FakeWorker();
    const errors = [];
    const client = new AIWorkerClient({
        workerFactory: () => worker,
        onError: error => errors.push(error.message)
    });

    client.request({ requestId: 1 });
    const prevented = worker.fail('crashed');
    assert.equal(prevented(), true);
    assert.equal(worker.terminated, true);
    assert.deepEqual(errors, ['crashed']);
    assert.equal(client.active, false);
});

test('reports availability without constructing a Worker and rejects unavailable requests', () => {
    const client = new AIWorkerClient();
    assert.equal(client.available, false);
    assert.throws(() => client.request({}), /not available/);
});
