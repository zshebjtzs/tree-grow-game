// js/renderer/MapLayout.js
export const MAP_BASE_WIDTH = 1800;
export const MAP_BASE_HEIGHT = 1200;
export const MAP_BASE_AREA_COUNT = 50;

export function getMapDimensions(areaCount) {
    if (!Number.isSafeInteger(areaCount) || areaCount <= 0) throw new TypeError('Area count must be a positive safe integer');
    const scale = Math.sqrt(areaCount / MAP_BASE_AREA_COUNT);
    return { width: Math.max(1, Math.round(MAP_BASE_WIDTH * scale)), height: Math.max(1, Math.round(MAP_BASE_HEIGHT * scale)) };
}

export function calculateAdaptiveMapFit(containerWidth, containerHeight, worldWidth, worldHeight, areaCount = MAP_BASE_AREA_COUNT) {
    for (const [name, value] of Object.entries({ containerWidth, containerHeight, worldWidth, worldHeight })) {
        if (!Number.isFinite(value) || value < 0) throw new TypeError(`${name} must be a non-negative finite number`);
    }
    if (worldWidth === 0 || worldHeight === 0) throw new RangeError('World dimensions must be positive');
    if (!Number.isSafeInteger(areaCount) || areaCount <= 0) throw new TypeError('Area count must be a positive safe integer');
    if (containerWidth === 0 || containerHeight === 0) return { width: 0, height: 0, scale: 0 };
    const baseZoom = Math.min(containerWidth / MAP_BASE_WIDTH, containerHeight / MAP_BASE_HEIGHT);
    const defaultZoom = baseZoom * Math.max(1, Math.sqrt(MAP_BASE_AREA_COUNT / areaCount));
    return { width: Math.floor(worldWidth * defaultZoom), height: Math.floor(worldHeight * defaultZoom), scale: defaultZoom };
}
