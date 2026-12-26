import test from 'node:test';
import assert from 'node:assert/strict';
import { LobbyAudio } from '../js/presentation/lobby/LobbyAudio.js';

test('LobbyAudio prepares its bus from the shared unlock event and stays silent while inactive', () => {
    const previousDocument = globalThis.document;
    const previousWindow = globalThis.window;
    const documentTarget = new EventTarget();
    const windowTarget = new EventTarget();
    globalThis.document = documentTarget;
    globalThis.window = windowTarget;

    let busCount = 0;
    let ambientCount = 0;
    let stoppedAmbientCount = 0;
    let disconnectedBusCount = 0;
    const audio = {
        muted: false,
        volume: 0.32,
        context: { state: 'suspended' },
        async unlock() { return true; },
        createBus() { busCount++; return {}; },
        setBusGain() {},
        startAmbient() { ambientCount++; return {}; },
        stopAmbient() { stoppedAmbientCount++; },
        disconnectBus() { disconnectedBusCount++; },
        playSequence() { return true; },
        playNoise() { return true; }
    };

    try {
        const lobby = new LobbyAudio(audio, { storage: null });
        assert.equal(busCount, 0);
        audio.context.state = 'running';
        windowTarget.dispatchEvent(new Event('treegrow:audio-unlocked'));
        assert.equal(busCount, 1);
        assert.equal(ambientCount, 1);
        assert.equal(lobby.play('button-hover'), true);

        lobby.setLobbyActive(false);
        assert.equal(stoppedAmbientCount, 1);
        assert.equal(lobby.play('button-hover'), false);

        lobby.dispose();
        assert.equal(disconnectedBusCount, 1);
        windowTarget.dispatchEvent(new Event('treegrow:audio-unlocked'));
        assert.equal(busCount, 1);
    } finally {
        if (previousDocument === undefined) delete globalThis.document;
        else globalThis.document = previousDocument;
        if (previousWindow === undefined) delete globalThis.window;
        else globalThis.window = previousWindow;
    }
});
