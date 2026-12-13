/**
 * Supported time-control presets. Values are stored in milliseconds so the
 * runtime never needs to infer units from UI labels.
 */
export const CLOCK_PRESETS = Object.freeze([
    Object.freeze({ id: '1+0', label: '1min + 0s', initialTimeMs: 60_000, incrementMs: 0 }),
    Object.freeze({ id: '3+2', label: '3min + 2s', initialTimeMs: 180_000, incrementMs: 2_000 }),
    Object.freeze({ id: '5+5', label: '5min + 5s', initialTimeMs: 300_000, incrementMs: 5_000 }),
    Object.freeze({ id: '10+15', label: '10min + 15s', initialTimeMs: 600_000, incrementMs: 15_000 }),
    Object.freeze({ id: '60+0', label: '60min + 0s', initialTimeMs: 3_600_000, incrementMs: 0 })
]);

export const CLOCK_CONFIG_LIMITS = Object.freeze({
    minInitialTimeMs: 30_000,
    maxInitialTimeMs: 5_400_000,
    minIncrementMs: 0,
    maxIncrementMs: 120_000
});

export function normalizeClockConfig(config) {
    if (!config || typeof config !== 'object' || Array.isArray(config)) {
        throw new TypeError('Invalid clock config: expected an object');
    }

    const prototype = Object.getPrototypeOf(config);
    if (prototype !== Object.prototype && prototype !== null) {
        throw new TypeError('Invalid clock config: expected a plain object');
    }

    const { initialTimeMs, incrementMs } = config;
    if (!Number.isSafeInteger(initialTimeMs) ||
        initialTimeMs < CLOCK_CONFIG_LIMITS.minInitialTimeMs ||
        initialTimeMs > CLOCK_CONFIG_LIMITS.maxInitialTimeMs) {
        throw new TypeError('Invalid clock config: initialTimeMs must be between 30000 and 5400000');
    }
    if (!Number.isSafeInteger(incrementMs) ||
        incrementMs < CLOCK_CONFIG_LIMITS.minIncrementMs ||
        incrementMs > CLOCK_CONFIG_LIMITS.maxIncrementMs) {
        throw new TypeError('Invalid clock config: incrementMs must be between 0 and 120000');
    }

    return Object.freeze({ initialTimeMs, incrementMs });
}
