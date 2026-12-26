import test from 'node:test';
import assert from 'node:assert/strict';
import { AudioController } from '../js/presentation/AudioController.js';

function createFakeContext() {
    const calls = [];
    const makeParam = () => ({
        value: 1,
        setValueAtTime(value, time) { calls.push(['set', value, time]); },
        exponentialRampToValueAtTime(value, time) { calls.push(['ramp', value, time]); },
        linearRampToValueAtTime(value, time) { calls.push(['linear-ramp', value, time]); },
        setTargetAtTime(value, time, constant) { calls.push(['target', value, time, constant]); },
        cancelScheduledValues(time) { calls.push(['cancel', time]); }
    });
    const context = {
        state: 'suspended', currentTime: 1, sampleRate: 44100, destination: {},
        createGain() { return { gain: makeParam(), connect() {} }; },
        createBuffer(channels,length) { return { getChannelData: () => new Float32Array(length) }; },
        createBufferSource() { return { buffer: null, connect() {}, disconnect() {}, start(time) { calls.push(['buffer-start',time]); }, stop(time) { calls.push(['buffer-stop',time]); } }; },
        createBiquadFilter() { return { type: '', frequency: makeParam(), Q: makeParam(), connect() {}, disconnect() {} }; },
        createOscillator() {
            return {
                type: '', frequency: makeParam(), connect() {},
                start(time) { calls.push(['start', time]); },
                stop(time) { calls.push(['stop', time]); }
            };
        },
        async resume() { this.state = 'running'; },
        async close() { this.state = 'closed'; }
    };
    return { context, calls };
}

test('audio context is created lazily and resumes only when unlocked', async () => {
    let creations = 0;
    const fake = createFakeContext();
    const audio = new AudioController({ contextFactory: () => { creations++; return fake.context; } });
    assert.equal(creations, 0);
    assert.equal(audio.play('growth'), false);
    assert.equal(await audio.unlock(), true);
    assert.equal(creations, 1);
    assert.equal(fake.context.state, 'running');
    assert.equal(audio.play('growth'), true);
    assert.ok(fake.calls.some(call => call[0] === 'start'));
});

test('mute and zero volume suppress playback without disabling the controller', async () => {
    const fake = createFakeContext();
    const audio = new AudioController({ contextFactory: () => fake.context });
    await audio.unlock();
    audio.setMuted(true);
    assert.equal(audio.play('turn'), false);
    audio.setMuted(false);
    audio.setVolume(0);
    assert.equal(audio.play('turn'), false);
    audio.setVolume(0.6);
    assert.equal(audio.play('turn'), true);
});

test('unsupported audio and invalid sound names fail silently', async () => {
    const audio = new AudioController({ contextFactory: () => null });
    assert.equal(await audio.unlock(), false);
    assert.equal(audio.play('not-a-sound'), false);
    assert.equal(audio.play('growth'), false);
});

test('volume is clamped and destroy prevents future playback', async () => {
    const fake = createFakeContext();
    const audio = new AudioController({ contextFactory: () => fake.context });
    await audio.unlock();
    audio.setVolume(4);
    assert.equal(audio.volume, 1);
    audio.destroy();
    assert.equal(audio.play('victory'), false);
});


test('shared audio buses support independent gain, note sequences and ambient lifecycle', async () => {
    const fake = createFakeContext();
    const audio = new AudioController({ contextFactory: () => fake.context });
    await audio.unlock();
    const bus = audio.createBus();
    assert.ok(bus);
    assert.equal(audio.setBusGain(bus, 0.4), true);
    assert.equal(audio.playSequence([
        { frequency: 440, duration: 0.08, offset: 0 },
        { frequency: 660, duration: 0.09, offset: 0.05 }
    ], { destination: bus, peakGain: 0.1 }), true);
    const ambient = audio.startAmbient({ destination: bus, frequencies: [110, 110.5], gain: 0.02 });
    assert.ok(ambient);
    assert.equal(audio.stopAmbient(ambient), true);
    assert.equal(audio.stopAmbient(ambient), false);
    assert.equal(audio.disconnectBus(bus), true);
    audio.destroy();
});
