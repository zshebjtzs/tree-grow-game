const NS = 'http://www.w3.org/2000/svg';
const FACTIONS = Object.freeze({
    red: Object.freeze({ color: '#D98A62', fill: 'rgba(217,138,98,.10)', dash: '4 3' }),
    blue: Object.freeze({ color: '#7FA8C9', fill: 'rgba(127,168,201,.08)', dash: '' })
});
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const safeCount = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
const MAX_VISIBLE_NODES = 32;
const MAX_VISIBLE_ROOTS = 6;

function element(name, attributes = {}) {
    const node = document.createElementNS(NS, name);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
    return node;
}

function makeSideModel(player, side, winner, outcome, winReason) {
    const roots = safeCount(player?.survivingRoots);
    const nodes = safeCount(player?.survivingNodes);
    const branching = safeCount(player?.maxBranching);
    const depth = safeCount(player?.maxDepth);
    const hasTerminalData = roots !== null && nodes !== null && roots <= nodes;
    const active = outcome === 'draw' || side === winner;
    const maxBranching = branching === null ? 2 : clamp(branching, 1, 4);
    const maxDepth = depth === null ? 2 : clamp(depth, 1, 3);
    return {
        side, roots, nodes, branching: maxBranching, depth: maxDepth,
        active: active && hasTerminalData,
        hasTerminalData,
        winner: side === winner,
        winReason,
        color: FACTIONS[side].color
    };
}

/**
 * Create a deterministic bounded forest. Every returned node corresponds to
 * one authoritative surviving node; roots are represented exactly once.
 */
function buildForest(side, seedOffset = 0) {
    if (!side.hasTerminalData || side.nodes === 0 || side.roots === 0) return [];
    const rootCount = Math.min(side.roots, MAX_VISIBLE_ROOTS, side.nodes);
    const capacity = rootCount * Array.from({ length: side.depth + 1 }, (_, level) => Math.pow(side.branching, level)).reduce((sum, value) => sum + value, 0);
    const visibleCount = Math.min(side.nodes, MAX_VISIBLE_NODES, capacity);
    const nodes = [];
    let remaining = visibleCount;
    const allocations = Array(rootCount).fill(1);
    remaining -= rootCount;
    for (let i = 0; i < remaining; i++) allocations[(i + seedOffset) % rootCount]++;

    const rootGap = rootCount > 1 ? 44 / (rootCount - 1) : 0;
    let globalIndex = 0;
    for (let rootIndex = 0; rootIndex < rootCount; rootIndex++) {
        const root = {
            id: globalIndex++, parent: null, rootIndex, depth: 0,
            x: (side.side === 'red' ? 64 : 156) + (rootIndex - (rootCount - 1) / 2) * rootGap,
            y: 112, children: []
        };
        nodes.push(root);
        let frontier = [root];
        let remainingForRoot = allocations[rootIndex] - 1;
        for (let level = 1; level <= side.depth && remainingForRoot > 0; level++) {
            const levelsLeft = side.depth - level + 1;
            const levelCapacity = frontier.length * side.branching;
            const levelCount = Math.min(levelCapacity, Math.ceil(remainingForRoot / levelsLeft));
            const nextFrontier = [];
            for (let childIndex = 0; childIndex < levelCount; childIndex++) {
                const parent = frontier[Math.floor(childIndex / side.branching)];
                const child = {
                    id: globalIndex++, parent, rootIndex,
                    depth: level,
                    x: 0, y: 0, children: []
                };
                parent.children.push(child);
                nextFrontier.push(child);
                nodes.push(child);
                remainingForRoot--;
            }
            frontier = nextFrontier;
        }
        const placeChildren = node => node.children.forEach(child => place(child));
        const place = node => {
            const siblings = node.parent.children;
            const index = siblings.indexOf(node);
            const spread = Math.max(4.5, 15 / Math.pow(1.5, node.depth - 1));
            node.x = node.parent.x +
                (index - (siblings.length - 1) / 2) * spread +
                (side.side === 'red' ? 1 : -1) * 1.5;
            // Keep a fixed root-to-first-tier gap; deeper tiers climb in
            // measured steps instead of compressing when maxDepth increases.
            node.y = 88 - (node.depth - 1) * 18;
            placeChildren(node);
        };
        placeChildren(root);
    }
    return nodes;
}

function drawTerritory(svg, winner) {
    const polygons = [
        { d: 'M 12 94 L 32 28 L 82 18 L 104 66 L 88 126 L 20 126 Z' },
        { d: 'M 208 94 L 188 28 L 138 18 L 116 66 L 132 126 L 200 126 Z' },
        { d: 'M 82 18 L 110 8 L 138 18 L 116 66 L 104 66 Z' }
    ];
    for (const polygon of polygons) {
        const fill = 'rgba(198,227,154,.025)';
        svg.appendChild(element('path', {
            d: polygon.d, fill, stroke: 'rgba(185,207,185,.12)',
            'stroke-width': .65, 'stroke-linejoin': 'round'
        }));
    }
    svg.appendChild(element('path', {
        d: winner === 'red' ? 'M 119 23 Q 104 65 118 112' : winner === 'blue' ? 'M 101 23 Q 116 65 102 112' : 'M 110 22 Q 104 66 110 112',
        fill: 'none', stroke: 'rgba(214,185,107,.52)', 'stroke-width': .85,
        'stroke-dasharray': '2 3'
    }));
}

function nodeMarker(side, x, y, { root = false, hollow = false, opacity = 1 } = {}) {
    if (side.side === 'red') {
        const size = root ? 4.2 : 2.2;
        return element('path', {
            d: `M ${x} ${y - size} L ${x + size} ${y} L ${x} ${y + size} L ${x - size} ${y} Z`,
            fill: hollow ? 'rgba(16,24,20,.82)' : side.color,
            stroke: side.color, 'stroke-width': root ? 1.2 : .7, opacity
        });
    }
    return element('circle', {
        cx: x, cy: y, r: root ? 4.1 : 2.3,
        fill: hollow ? 'rgba(16,24,20,.82)' : side.color,
        stroke: side.color, 'stroke-width': root ? 1.2 : .8, opacity
    });
}

function drawForest(svg, side) {
    const nodes = buildForest(side, side.side === 'red' ? 0 : 1);
    if (!nodes.length) return;
    const opacity = side.winner ? .94 : .32;
    const rootDirection = side.side === 'red' ? 1 : -1;
    for (const node of nodes) {
        if (!node.parent) continue;
        const parent = node.parent;
        const dx = node.x - parent.x;
        const d = `M ${parent.x} ${parent.y} C ${parent.x + dx * .18 + rootDirection * 4} ${parent.y - 8}, ${node.x - dx * .22} ${node.y + 8}, ${node.x} ${node.y}`;
        svg.appendChild(element('path', {
            d, fill: 'none', stroke: side.color,
            'stroke-width': node.depth === 1 ? 1.25 : .9,
            'stroke-linecap': 'round', opacity,
            'stroke-dasharray': side.winner ? FACTIONS[side.side].dash : '2 3'
        }));
    }
    for (const node of nodes) {
        const marker = nodeMarker(side, node.x, node.y, { root: !node.parent, opacity });
        svg.appendChild(marker);
        if (!node.parent && side.winner) {
            svg.appendChild(element('circle', {
                cx: node.x, cy: node.y, r: 7.2, fill: 'none',
                stroke: side.color, 'stroke-width': .65, opacity: .55
            }));
        }
    }
}

function drawBrokenRemnants(svg, side) {
    // One detached, hollow faction marker: symbolic only, never a survivor count.
    const x = side.side === 'red' ? 24 : 196;
    const y = 112;
    svg.appendChild(nodeMarker(side, x, y, { root: true, hollow: true, opacity: .82 }));
    svg.appendChild(element('path', {
        d: side.side === 'red'
            ? `M ${x + 5} 108 Q ${x + 11} 101 ${x + 15} 96`
            : `M ${x - 5} 108 Q ${x - 11} 101 ${x - 15} 96`,
        fill: 'none', stroke: side.color, 'stroke-width': 1,
        'stroke-dasharray': '2 2', opacity: .72, 'stroke-linecap': 'round'
    }));
    svg.appendChild(element('path', {
        d: `M ${x - 2.5} ${y - 2.5} l 5 5`,
        fill: 'none', stroke: side.color, 'stroke-width': .9, opacity: .85
    }));
}

function drawLivingLoserRoots(svg, side) {
    if (!side.hasTerminalData || side.roots === 0) return;
    const count = Math.min(side.roots, MAX_VISIBLE_ROOTS);
    const gap = count > 1 ? 54 / (count - 1) : 0;
    for (let i = 0; i < count; i++) {
        const x = side.side === 'red' ? 28 + i * gap : 192 - i * gap;
        svg.appendChild(nodeMarker(side, x, 111, { root: true, hollow: true, opacity: .56 }));
        svg.appendChild(element('path', {
            d: side.side === 'red' ? `M ${x} 105 Q ${x + 5} 96 ${x + 9} 91` : `M ${x} 105 Q ${x - 5} 96 ${x - 9} 91`,
            fill: 'none', stroke: side.color, 'stroke-width': .85,
            'stroke-dasharray': '2 3', opacity: .32
        }));
    }
}

function drawFrame(svg) {
    svg.appendChild(element('path', {
        d: 'M 15 126 H 205 M 16 22 Q 16 14 24 14 H 44 M 176 14 H 196 Q 204 14 204 22',
        fill: 'none', stroke: 'rgba(198,227,154,.24)', 'stroke-width': .75
    }));
    for (const x of [16, 24, 32, 188, 196, 204]) {
        svg.appendChild(element('path', {
            d: `M ${x} 123 v 3`, stroke: 'rgba(198,227,154,.28)', 'stroke-width': .7
        }));
    }
}

export function buildVerdictSigilModel(result) {
    if (!result?.players || !['red', 'blue', null].includes(result.winner)) return null;
    const outcome = result.winner === null ? 'draw' : 'decided';
    const sides = ['red', 'blue'].map(side =>
        makeSideModel(result.players[side], side, result.winner, outcome, result.winReason ?? null));
    if (!sides.some(side => side.hasTerminalData)) return null;
    return Object.freeze({
        outcome, winner: result.winner, winReason: result.winReason ?? null,
        totalTurns: safeCount(result.totalTurns),
        sides: Object.freeze(sides.map(side => Object.freeze({
            ...side,
            visibleNodes: side.hasTerminalData ? buildForest(side, side.side === 'red' ? 0 : 1).length : null,
            visibleRoots: side.hasTerminalData ? Math.min(side.roots, MAX_VISIBLE_ROOTS, side.nodes) : null,
            compressed: side.hasTerminalData && (side.nodes > MAX_VISIBLE_NODES || side.roots > MAX_VISIBLE_ROOTS || buildForest(side, side.side === 'red' ? 0 : 1).length < side.nodes)
        })))
    });
}

/**
 * Expose the bounded deterministic layout as plain data for regression tests.
 * Coordinates are presentation-only and never feed back into match state.
 */
export function buildVerdictSigilForestLayout(result, sideName) {
    if (!['red', 'blue'].includes(sideName)) return [];
    const model = buildVerdictSigilModel(result);
    if (!model) return [];
    const side = model.sides.find(entry => entry.side === sideName);
    if (!side) return [];
    return Object.freeze(buildForest(side, sideName === 'red' ? 0 : 1).map(node => Object.freeze({
        id: node.id,
        parentId: node.parent?.id ?? null,
        rootIndex: node.rootIndex,
        depth: node.depth,
        x: node.x,
        y: node.y
    })));
}

export function renderVerdictSigil(container, result, { reducedMotion = false } = {}) {
    if (!container) return false;
    const model = buildVerdictSigilModel(result);
    container.replaceChildren();
    if (!model) {
        container.hidden = true;
        return false;
    }
    const svg = element('svg', {
        viewBox: '0 0 220 142', role: 'img', focusable: 'false',
        'aria-label': model.outcome === 'draw'
            ? '双方共享沙盘上的程序化平局拓扑图印，根与节点数量来自真实结算数据'
            : '双方共享沙盘上的程序化终局拓扑图印，胜方枝冠完整，败方根系按结算状态收缩或断裂；非精确地图缩略'
    });
    const title = element('title');
    title.textContent = '程序化终局拓扑图印';
    svg.appendChild(title);
    drawTerritory(svg, model.winner);
    const [red, blue] = model.sides;
    if (model.outcome === 'draw') {
        drawForest(svg, red);
        drawForest(svg, blue);
    } else {
        const loser = model.winner === 'red' ? blue : red;
        drawForest(svg, model.winner === 'red' ? red : blue);
        if (loser.roots === 0 && loser.hasTerminalData) drawBrokenRemnants(svg, loser);
        else drawLivingLoserRoots(svg, loser);
    }
    drawFrame(svg);
    container.appendChild(svg);
    container.hidden = false;
    container.dataset.state = 'sigil';
    container.title = '由结算指标生成的终局拓扑图印，非精确地图缩略；根数或节点数量过大时采用簇状压缩；断裂符号仅作状态示意';
    container.setAttribute('role', 'img');
    container.setAttribute('aria-label', '程序化终局拓扑图印；真实根数、节点数与回合数，抽象枝条与前线不代表实际地图');
    container.classList.toggle('is-static', reducedMotion);
    if (!reducedMotion) {
        container.classList.remove('is-entering');
        void container.offsetWidth;
        container.classList.add('is-entering');
    } else {
        container.classList.remove('is-entering');
    }
    return true;
}
