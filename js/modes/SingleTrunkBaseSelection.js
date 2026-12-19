const SIDES = Object.freeze(['top', 'right', 'bottom', 'left']);
const OPPOSITE = Object.freeze({
    top: 'bottom',
    bottom: 'top',
    left: 'right',
    right: 'left'
});
const LABELS = Object.freeze({
    top: '上边',
    bottom: '下边',
    left: '左边',
    right: '右边'
});

export function getSingleTrunkBoundarySides(area, width, height, tolerance = 1e-4) {
    if (!area || !Array.isArray(area.vertices) ||
        !Number.isFinite(width) || width <= 0 ||
        !Number.isFinite(height) || height <= 0) return null;

    const touches = new Set();
    for (const point of area.vertices) {
        if (!Array.isArray(point) || point.length < 2) continue;
        const [x, y] = point;
        if (Math.abs(y) <= tolerance) touches.add('top');
        if (Math.abs(x - width) <= tolerance) touches.add('right');
        if (Math.abs(y - height) <= tolerance) touches.add('bottom');
        if (Math.abs(x) <= tolerance) touches.add('left');
    }
    return SIDES.filter(side => touches.has(side));
}

export function getOppositeSingleTrunkBoundarySide(side) {
    return OPPOSITE[side] || null;
}

export function getSingleTrunkBoundarySideLabel(side) {
    return LABELS[side] || null;
}

export function validateSingleTrunkBaseEdges({ areas, redBaseId, blueBaseId, width, height }) {
    if (!Array.isArray(areas) || !Number.isInteger(redBaseId)) return false;
    const redArea = areas.find(area => area.id === redBaseId);
    const redSides = getSingleTrunkBoundarySides(redArea, width, height);
    if (redSides.length === 0) return false;
    if (blueBaseId == null) return true;
    if (!Number.isInteger(blueBaseId) || blueBaseId === redBaseId) return false;
    const blueArea = areas.find(area => area.id === blueBaseId);
    const blueSides = getSingleTrunkBoundarySides(blueArea, width, height);
    const allowedBlueSides = redSides.map(getOppositeSingleTrunkBoundarySide);
    return blueSides.some(side => allowedBlueSides.includes(side));
}
