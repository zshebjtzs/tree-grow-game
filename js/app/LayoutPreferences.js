const STORAGE_KEY = 'treeGrow:layout:v1';
export const DEFAULT_LAYOUT_PREFERENCES = Object.freeze({
    leftSidebarOpen: true,
    rightSidebarOpen: true,
    leftSidebarWidth: 260,
    rightSidebarWidth: 280,
    statusbarHeight: 76
});
const WIDTH_MIN = 180;
const WIDTH_MAX = 420;
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function normalizeValue(key, value) {
    if (key === 'leftSidebarOpen' || key === 'rightSidebarOpen') {
        if (typeof value !== 'boolean') throw new TypeError(`${key} must be a boolean`);
        return value;
    }
    if (key === 'leftSidebarWidth' || key === 'rightSidebarWidth') {
        if (!Number.isFinite(value)) throw new TypeError(`${key} must be finite`);
        return Math.max(WIDTH_MIN, Math.min(WIDTH_MAX, Math.round(value)));
    }
    if (key === 'statusbarHeight') {
        if (!Number.isFinite(value)) throw new TypeError('statusbarHeight must be finite');
        return Math.max(56, Math.min(220, Math.round(value)));
    }
    throw new TypeError(`Unknown layout preference: ${key}`);
}

export class LayoutPreferences {
    constructor({ storage, storageKey = STORAGE_KEY } = {}) {
        if (storage === undefined) {
            try { storage = globalThis.localStorage; } catch { storage = null; }
        }
        this.storage = storage;
        this.storageKey = storageKey;
        this.values = { ...DEFAULT_LAYOUT_PREFERENCES };
        this.#load();
    }

    get(key) {
        return this.values[key];
    }

    getAll() {
        return { ...this.values };
    }

    set(key, value) {
        if (!Object.hasOwn(DEFAULT_LAYOUT_PREFERENCES, key)) {
            throw new TypeError(`Unknown layout preference: ${key}`);
        }
        const normalized = normalizeValue(key, value);
        if (this.values[key] === normalized) return false;
        this.values = { ...this.values, [key]: normalized };
        this.#save();
        return true;
    }

    #load() {
        let raw = null;
        try { raw = this.storage?.getItem(this.storageKey) ?? null; } catch {}
        if (raw === null) return;
        try {
            const data = JSON.parse(raw);
            if (!isRecord(data) || data.version !== 1 || !isRecord(data.preferences)) return;
            for (const key of Object.keys(DEFAULT_LAYOUT_PREFERENCES)) {
                try {
                    if (Object.hasOwn(data.preferences, key)) {
                        this.values[key] = normalizeValue(key, data.preferences[key]);
                    }
                } catch {
                    this.values[key] = DEFAULT_LAYOUT_PREFERENCES[key];
                }
            }
        } catch {
            this.values = { ...DEFAULT_LAYOUT_PREFERENCES };
        }
    }

    #save() {
        try {
            this.storage?.setItem(this.storageKey, JSON.stringify({
                version: 1,
                preferences: this.getAll()
            }));
        } catch (error) {
            console.warn('保存界面布局偏好失败：', error);
        }
    }
}
