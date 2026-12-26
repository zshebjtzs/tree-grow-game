const SOUND_PRESETS = Object.freeze({
    growth:  [{ frequency: 440, duration: 0.055, offset: 0 }, { frequency: 660, duration: 0.075, offset: 0.045 }],
    combat:  [{ frequency: 220, duration: 0.11, offset: 0 }, { frequency: 165, duration: 0.13, offset: 0.075 }],
    destroy: [{ frequency: 185, duration: 0.12, offset: 0 }, { frequency: 110, duration: 0.16, offset: 0.07 }],
    freeze:  [{ frequency: 620, duration: 0.07, offset: 0 }, { frequency: 880, duration: 0.10, offset: 0.065 }],
    turn:    [{ frequency: 520, duration: 0.07, offset: 0 }],
    victory: [{ frequency: 523, duration: 0.12, offset: 0 }, { frequency: 659, duration: 0.12, offset: 0.105 }, { frequency: 784, duration: 0.2, offset: 0.21 }],
    pause:   [{ frequency: 330, duration: 0.07, offset: 0 }],
    resume:  [{ frequency: 440, duration: 0.07, offset: 0 }]
});

/**
 * Optional presentation-only audio. No audio assets or network requests are required.
 * The context is created only after a user gesture; unsupported browsers degrade silently.
 */
export class AudioController {
    constructor({ contextFactory = () => {
        const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
        return Context ? new Context() : null;
    } } = {}) {
        this.contextFactory = contextFactory;
        for (const bus of this.buses) { try { bus.disconnect(); } catch {} }
        this.buses.clear();
        this.activeSources.clear();
        this.ambientHandles.clear();
        this.context = null;
        this.masterGain = null;
        this.muted = false;
        this.volume = 0.32;
        this.destroyed = false;
        this.activeOscillators = new Set();
        this.activeSources = new Set();
        this.buses = new Set();
        this.ambientHandles = new Set();
    }

    async unlock() {
        if (this.destroyed) return false;
        try {
            if (!this.context) {
                this.context = this.contextFactory();
                if (!this.context) return false;
                this.masterGain = this.context.createGain();
                this.masterGain.gain.value = this.muted ? 0 : this.volume;
                this.masterGain.connect(this.context.destination);
            }
            if (this.context.state === 'suspended' && typeof this.context.resume === 'function') {
                await this.context.resume();
            }
            return this.context.state !== 'closed';
        } catch {
            return false;
        }
    }

    setMuted(muted) {
        this.muted = Boolean(muted);
        this.#syncGain();
    }

    setVolume(volume) {
        const numeric = Number(volume);
        if (!Number.isFinite(numeric)) return;
        this.volume = Math.min(1, Math.max(0, numeric));
        this.#syncGain();
    }

    #syncGain() {
        if (!this.masterGain || !this.context) return;
        const value = this.muted ? 0 : this.volume;
        const now = this.context.currentTime || 0;
        if (typeof this.masterGain.gain.setTargetAtTime === 'function') {
            this.masterGain.gain.setTargetAtTime(value, now, 0.025);
        } else {
            this.masterGain.gain.value = value;
        }
    }

    createBus() {
        if (this.destroyed || !this.context || !this.masterGain) return null;
        try {
            const bus = this.context.createGain();
            bus.gain.value = 1;
            bus.connect(this.masterGain);
            this.buses.add(bus);
            return bus;
        } catch { return null; }
    }

    setBusGain(bus, value, rampSeconds = 0.04) {
        if (!bus?.gain || !this.context) return false;
        const target = Math.min(1, Math.max(0, Number(value) || 0));
        const now = this.context.currentTime || 0;
        try {
            if (typeof bus.gain.setTargetAtTime === 'function') bus.gain.setTargetAtTime(target, now, Math.max(0.005, rampSeconds));
            else bus.gain.value = target;
            return true;
        } catch { return false; }
    }

    disconnectBus(bus) {
        if (!bus) return false;
        try { bus.disconnect(); } catch {}
        return this.buses.delete(bus);
    }

    play(name) {
        const preset = SOUND_PRESETS[name];
        if (!preset) return false;
        return this.playSequence(preset);
    }

    playSequence(notes, { destination = this.masterGain, peakGain = 0.16, waveform = 'sine' } = {}) {
        if (!Array.isArray(notes) || !notes.length || this.destroyed || this.muted || this.volume <= 0 ||
            !this.context || this.context.state !== 'running' || !destination) return false;
        const now = this.context.currentTime || 0;
        try {
            for (const note of notes) {
                const frequency = Number(note.frequency), duration = Number(note.duration), offset = Number(note.offset || 0);
                if (!Number.isFinite(frequency) || frequency < 20 || frequency > 20000 ||
                    !Number.isFinite(duration) || duration < 0.015 || duration > 4 ||
                    !Number.isFinite(offset) || offset < 0 || offset > 8) continue;
                const oscillator = this.context.createOscillator();
                const envelope = this.context.createGain();
                oscillator.type = waveform;
                oscillator.frequency.setValueAtTime(frequency, now + offset);
                envelope.gain.setValueAtTime(0.0001, now + offset);
                envelope.gain.exponentialRampToValueAtTime(Math.max(0.0002, peakGain), now + offset + Math.min(0.018, duration * 0.25));
                envelope.gain.exponentialRampToValueAtTime(0.0001, now + offset + duration);
                oscillator.connect(envelope);
                envelope.connect(destination);
                this.activeOscillators.add(oscillator);
                oscillator.onended = () => this.activeOscillators.delete(oscillator);
                oscillator.start(now + offset);
                oscillator.stop(now + offset + duration + 0.012);
            }
            return true;
        } catch { return false; }
    }

    playNoise({ destination = this.masterGain, duration = 0.055, frequency = 1100, gain = 0.012 } = {}) {
        if (this.destroyed || this.muted || this.volume <= 0 || !this.context ||
            this.context.state !== 'running' || !destination || typeof this.context.createBuffer !== 'function') return false;
        try {
            const now = this.context.currentTime || 0;
            const length = Math.max(1, Math.floor(this.context.sampleRate * duration));
            const buffer = this.context.createBuffer(1, length, this.context.sampleRate);
            const data = buffer.getChannelData(0);
            for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
            const source = this.context.createBufferSource();
            const filter = this.context.createBiquadFilter();
            const envelope = this.context.createGain();
            filter.type = 'bandpass';
            filter.frequency.setValueAtTime(Math.max(80, Math.min(12000, frequency)), now);
            filter.Q.setValueAtTime(0.8, now);
            envelope.gain.setValueAtTime(0.0001, now);
            envelope.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), now + Math.min(0.012, duration * 0.25));
            envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration);
            source.buffer = buffer;
            source.connect(filter); filter.connect(envelope); envelope.connect(destination);
            this.activeSources.add(source);
            source.onended = () => { this.activeSources.delete(source); try { source.disconnect(); filter.disconnect(); envelope.disconnect(); } catch {} };
            source.start(now); source.stop(now + duration + 0.01);
            return true;
        } catch { return false; }
    }

    startAmbient({ destination = this.masterGain, frequencies = [110, 110.5], gain = 0.018 } = {}) {
        if (this.destroyed || this.muted || this.volume <= 0 || !this.context ||
            this.context.state !== 'running' || !destination) return null;
        const now = this.context.currentTime || 0;
        try {
            const bus = this.context.createGain();
            bus.gain.setValueAtTime(0.0001, now);
            bus.gain.linearRampToValueAtTime(Math.max(0.0001, gain), now + 1.2);
            bus.connect(destination);
            const handle = { bus, oscillators: [], stopped: false };
            for (const frequency of frequencies) {
                const oscillator = this.context.createOscillator();
                oscillator.type = 'sine';
                oscillator.frequency.setValueAtTime(frequency, now);
                oscillator.connect(bus);
                oscillator.start(now);
                this.activeOscillators.add(oscillator);
                handle.oscillators.push(oscillator);
                oscillator.onended = () => {
                    this.activeOscillators.delete(oscillator);
                    if (handle.stopped && handle.oscillators.every(item => !this.activeOscillators.has(item))) {
                        try { handle.bus.disconnect(); } catch {}
                    }
                };
            }
            this.ambientHandles.add(handle);
            return handle;
        } catch { return null; }
    }

    stopAmbient(handle) {
        if (!handle || handle.stopped || !this.context) return false;
        handle.stopped = true;
        const now = this.context.currentTime || 0;
        try {
            handle.bus.gain.cancelScheduledValues?.(now);
            handle.bus.gain.setTargetAtTime(0.0001, now, 0.025);
            for (const oscillator of handle.oscillators) {
                try { oscillator.stop(now + 0.12); } catch {}
            }
            if (!handle.oscillators.length) handle.bus.disconnect();
        } catch {}
        this.ambientHandles.delete(handle);
        return true;
    }

    stopAll() {
        for (const handle of [...this.ambientHandles]) this.stopAmbient(handle);
        for (const source of this.activeSources) { try { source.stop(); } catch {} }
        this.activeSources.clear();
        for (const oscillator of this.activeOscillators) {
            try { oscillator.stop(); } catch { /* An oscillator may already have stopped. */ }
        }
        this.activeOscillators.clear();
    }

    destroy() {
        this.stopAll();
        this.destroyed = true;
        if (this.context && typeof this.context.close === 'function') {
            try { this.context.close(); } catch { /* Audio is optional. */ }
        }
        this.context = null;
        this.masterGain = null;
    }
}
