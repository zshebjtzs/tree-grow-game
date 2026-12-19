const SIDES = Object.freeze(['red', 'blue']);

function freeze(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
        Object.freeze(value);
        Object.values(value).forEach(freeze);
    }
    return value;
}

/**
 * Derives live Frontier scores from current node ownership.
 * Fixed home territories never score; neutral areas score only while occupied.
 * A protected root retains control of its area if an attacker coexists there.
 */
export class FrontierScoreTracker {
    constructor(territories) {
        if (!territories || !Array.isArray(territories.neutralAreaIds) ||
            !Number.isSafeInteger(territories.centralAreaId) ||
            !Number.isSafeInteger(territories.centralValue)) {
            throw new TypeError('FrontierScoreTracker requires initialized territory data');
        }
        this.neutralAreaIds = Object.freeze([...territories.neutralAreaIds]);
        this.centralAreaId = territories.centralAreaId;
        this.centralValue = territories.centralValue;
    }

    getSnapshot(gameState) {
        if (!gameState || typeof gameState.getAliveNodes !== 'function') {
            throw new TypeError('Frontier scoring requires a GameState');
        }
        const nodesByArea = new Map();
        for (const node of gameState.getAliveNodes()) {
            if (!nodesByArea.has(node.areaId)) nodesByArea.set(node.areaId, []);
            nodesByArea.get(node.areaId).push(node);
        }

        const scores = { red: 0, blue: 0 };
        const controlByArea = {};
        const valuesByArea = {};
        for (const areaId of this.neutralAreaIds) {
            const nodes = nodesByArea.get(areaId) || [];
            const roots = nodes.filter(node => node.isRoot);
            const owners = new Set(nodes.map(node => node.owner).filter(side => SIDES.includes(side)));
            let owner = null;
            if (roots.length) {
                // Frontier roots are permanent and retain the home area even
                // when an attacking node coexists in the same region.
                owner = roots[0].owner;
            } else if (owners.size === 1) {
                owner = [...owners][0];
            }
            const value = areaId === this.centralAreaId ? this.centralValue : 1;
            controlByArea[areaId] = owner;
            valuesByArea[areaId] = value;
            if (owner) scores[owner] += value;
        }

        return freeze({
            scores,
            controlByArea,
            valuesByArea,
            centralAreaId: this.centralAreaId,
            centralValue: this.centralValue,
            neutralAreaCount: this.neutralAreaIds.length
        });
    }
}
