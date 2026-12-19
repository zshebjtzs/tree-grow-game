// Shared, DOM-independent pointer gesture rules for live and replay maps.
export function isMapPanStart(event, { locked = true, spacePanActive = false, allowUnlockedDrag = false } = {}) {
    if (!event || !Number.isInteger(event.button)) return false;
    if (event.button === 1 && event.pointerType !== 'touch') return true;
    if (event.button !== 0) return false;
    return spacePanActive || (allowUnlockedDrag && !locked);
}

export function createMapPanGesture(event, originX, originY, { suppressClick = false } = {}) {
    if (!event || !Number.isFinite(event.pointerId) ||
        !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY) ||
        !Number.isFinite(originX) || !Number.isFinite(originY)) {
        throw new TypeError('Map pan gesture input is invalid');
    }
    return {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        originX,
        originY,
        moved: false,
        suppressClick
    };
}

export function updateMapPanGesture(gesture, event, threshold = 3) {
    if (!gesture || !event || gesture.pointerId !== event.pointerId) return null;
    if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY) ||
        !Number.isFinite(threshold) || threshold < 0) throw new TypeError('Map pan pointer update is invalid');
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    if (Math.hypot(dx, dy) > threshold) gesture.moved = true;
    return { dx, dy, moved: gesture.moved };
}

export function matchesMapPanPointer(gesture, event) {
    return Boolean(gesture && (!event || gesture.pointerId === event.pointerId));
}
