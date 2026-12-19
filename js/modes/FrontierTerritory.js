const SIDES = Object.freeze(['red', 'blue']);

function validateMap({ areas, adjacency, redBaseId, blueBaseId }) {
    if (!Array.isArray(areas) || areas.length < 2) {
        throw new TypeError('Frontier territory generation requires at least two map areas');
    }
    if (!adjacency || typeof adjacency !== 'object' || Array.isArray(adjacency)) {
        throw new TypeError('Frontier territory generation requires map adjacency');
    }
    if (!Number.isSafeInteger(redBaseId) || !Number.isSafeInteger(blueBaseId) ||
        redBaseId === blueBaseId) {
        throw new TypeError('Frontier territory generation requires two distinct base area IDs');
    }

    const areaIds = areas.map(area => area?.id);
    if (areaIds.some(id => !Number.isSafeInteger(id) || id < 1) ||
        new Set(areaIds).size !== areaIds.length) {
        throw new TypeError('Frontier map area IDs must be unique positive safe integers');
    }
    const areaSet = new Set(areaIds);
    if (!areaSet.has(redBaseId) || !areaSet.has(blueBaseId)) {
        throw new RangeError('Frontier base area does not exist on the map');
    }

    for (const areaId of areaIds) {
        const neighbors = adjacency[areaId];
        if (!Array.isArray(neighbors) ||
            neighbors.some(id => !areaSet.has(id) || id === areaId)) {
            throw new TypeError(`Invalid adjacency list for area ${areaId}`);
        }
    }
    return { areaIds: [...areaIds].sort((a, b) => a - b), areaSet };
}

function getDistances(adjacency, starts) {
    const distances = new Map();
    const queue = [];
    for (const start of starts) {
        if (!distances.has(start)) {
            distances.set(start, 0);
            queue.push(start);
        }
    }
    for (let head = 0; head < queue.length; head++) {
        const current = queue[head];
        for (const neighbor of adjacency[current] || []) {
            if (distances.has(neighbor)) continue;
            distances.set(neighbor, distances.get(current) + 1);
            queue.push(neighbor);
        }
    }
    return distances;
}

function claimNextArea(side, territories, adjacency, distances) {
    const owned = territories[side];
    const ownedSet = new Set(owned);
    const candidates = new Set();
    for (const areaId of owned) {
        for (const neighbor of adjacency[areaId] || []) {
            if (!territories.redSet.has(neighbor) && !territories.blueSet.has(neighbor)) {
                candidates.add(neighbor);
            }
        }
    }
    const next = [...candidates].sort((a, b) =>
        (distances.get(a) ?? Number.MAX_SAFE_INTEGER) -
            (distances.get(b) ?? Number.MAX_SAFE_INTEGER) || a - b
    )[0];
    if (next === undefined) return false;
    owned.push(next);
    territories[`${side}Set`].add(next);
    return true;
}

function getCentralAreaId(neutralAreaIds, adjacency, redTerritory, blueTerritory) {
    const redDistances = getDistances(adjacency, redTerritory);
    const blueDistances = getDistances(adjacency, blueTerritory);
    const candidates = neutralAreaIds.map(areaId => {
        const redDistance = redDistances.get(areaId);
        const blueDistance = blueDistances.get(areaId);
        if (!Number.isSafeInteger(redDistance) || !Number.isSafeInteger(blueDistance)) {
            throw new TypeError('Frontier map must be connected from both bases');
        }
        return {
            areaId,
            difference: Math.abs(redDistance - blueDistance),
            total: redDistance + blueDistance
        };
    });
    candidates.sort((a, b) =>
        a.difference - b.difference || a.total - b.total || a.areaId - b.areaId
    );
    return candidates[0]?.areaId ?? null;
}

/**
 * Creates a fixed, topology-aware Frontier partition.
 *
 * Each side grows a connected exclusive territory from its own base. Growth is
 * interleaved to keep the target sizes balanced; all unclaimed areas remain
 * neutral. The map topology and playable geometry are not modified.
 */
export function generateFrontierTerritories({ areas, adjacency, redBaseId, blueBaseId }) {
    const { areaIds } = validateMap({ areas, adjacency, redBaseId, blueBaseId });
    const areaCount = areaIds.length;
    const territoryTarget = Math.max(1, Math.floor(areaCount / 4));
    const territories = {
        red: [redBaseId],
        blue: [blueBaseId],
        redSet: new Set([redBaseId]),
        blueSet: new Set([blueBaseId])
    };
    const distances = {
        red: getDistances(adjacency, [redBaseId]),
        blue: getDistances(adjacency, [blueBaseId])
    };
    if (distances.red.size !== areaCount || distances.blue.size !== areaCount) {
        throw new TypeError('Frontier territory generation requires a connected map');
    }

    while (territories.red.length < territoryTarget ||
        territories.blue.length < territoryTarget) {
        const side = territories.red.length <= territories.blue.length ? 'red' : 'blue';
        if (territories[side].length >= territoryTarget) {
            const other = side === 'red' ? 'blue' : 'red';
            if (!claimNextArea(other, territories, adjacency, distances[other])) {
                throw new TypeError('Unable to generate balanced Frontier territories');
            }
        } else if (!claimNextArea(side, territories, adjacency, distances[side])) {
            throw new TypeError('Unable to generate balanced Frontier territories');
        }
    }

    const redTerritory = [...territories.red].sort((a, b) => a - b);
    const blueTerritory = [...territories.blue].sort((a, b) => a - b);
    const exclusive = new Set([...redTerritory, ...blueTerritory]);
    const neutralAreaIds = areaIds.filter(id => !exclusive.has(id));
    if (neutralAreaIds.length === 0) {
        throw new TypeError('Frontier map must contain at least one neutral area');
    }
    const centralAreaId = getCentralAreaId(
        neutralAreaIds, adjacency, redTerritory, blueTerritory
    );
    const centralValue = 1 + Math.floor(Math.sqrt(areaCount / 10));
    const ownerByArea = Object.fromEntries(areaIds.map(areaId => [
        areaId,
        territories.redSet.has(areaId) ? 'red'
            : territories.blueSet.has(areaId) ? 'blue'
                : 'neutral'
    ]));

    return Object.freeze({
        areaCount,
        redBaseId,
        blueBaseId,
        redTerritory: Object.freeze(redTerritory),
        blueTerritory: Object.freeze(blueTerritory),
        neutralAreaIds: Object.freeze(neutralAreaIds),
        ownerByArea: Object.freeze(ownerByArea),
        centralAreaId,
        centralValue,
        territoryTarget
    });
}

export function getFrontierTerritoryOwner(territories, areaId) {
    if (!territories || !Number.isSafeInteger(areaId)) return null;
    return territories.ownerByArea[areaId] ?? null;
}
