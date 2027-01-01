const NS = 'http://www.w3.org/2000/svg';
const FACTIONS = Object.freeze({
    red: Object.freeze({ color: '#D98A62', fill: 'rgba(217,138,98,.14)', dash: '4 3' }),
    blue: Object.freeze({ color: '#7FA8C9', fill: 'rgba(127,168,201,.12)', dash: '' })
});
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const safeCount = value => Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;

function element(name, attributes = {}) {
    const node = document.createElementNS(NS, name);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
    return node;
}

function makeSideModel(player, side, outcome, winner) {
    const roots = safeCount(player?.survivingRoots);
    const nodes = safeCount(player?.survivingNodes);
    const branching = safeCount(player?.maxBranching);
    const depth = safeCount(player?.maxDepth);
    const hasData = roots !== null || nodes !== null || branching !== null || depth !== null;
    const active = outcome === 'draw' || side === winner;
    return {
        side,
        color: FACTIONS[side].color,
        roots,
        nodes,
        branching: branching === null ? 2 : clamp(branching, 1, 4),
        depth: depth === null ? 2 : clamp(depth, 1, 3),
        terminalCount: nodes === null ? 5 : clamp(nodes, 0, 12),
        branchCount: !hasData || nodes === 0 ? 0 : clamp(Math.min(nodes === null ? 1 : nodes, (branching === null ? 1 : clamp(branching, 1, 4)) * 2), 1, 7),
        active: active && hasData,
        hasData: roots !== null || nodes !== null || branching !== null || depth !== null
    };
}

/**
 * Build a bounded, deterministic abstract emblem from authoritative result metrics.
 * The returned model describes visual complexity only; it is not a reconstructed map.
 */
export function buildVerdictSigilModel(result) {
    if (!result?.players || !['red', 'blue', null].includes(result.winner)) return null;
    const outcome = result.winner === null ? 'draw' : 'decided';
    const sides = ['red', 'blue'].map(side => makeSideModel(result.players[side], side, outcome, result.winner));
    if (!sides.some(side => side.hasData)) return null;
    return Object.freeze({
        outcome,
        winner: result.winner,
        sides: Object.freeze(sides.map(side => Object.freeze(side)))
    });
}

function drawBranch(svg, side, originX, originY, branchIndex, branchCount, opacity) {
    const spread = (branchIndex - (branchCount - 1) / 2) * 19;
    let x = originX + spread * .24;
    let y = originY - 18;
    const points = [{ x: originX, y: originY }, { x, y }];
    const levels = side.depth;
    for (let level = 1; level < levels; level++) {
        const direction = branchIndex % 2 === 0 ? -1 : 1;
        x += direction * (8 + level * 2) + spread * .08;
        y -= 18;
        points.push({ x, y });
    }
    const path = element('path', {
        d: points.map((point, index) => (index ? 'L' : 'M') + point.x.toFixed(1) + ' ' + point.y.toFixed(1)).join(' '),
        fill: 'none',
        stroke: side.color,
        'stroke-width': side.active ? 1.25 : 1,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'stroke-dasharray': side.active ? FACTIONS[side.side].dash : '3 4',
        opacity
    });
    svg.appendChild(path);
    const tip = points[points.length - 1];
    const marker = side.side === 'red'
        ? element('path', { d: `M ${tip.x} ${tip.y - 3.2} l 3.2 3.2 -3.2 3.2 -3.2 -3.2 Z`, fill: side.active ? side.color : 'none', stroke: side.color, 'stroke-width': 1, opacity })
        : element('circle', { cx: tip.x, cy: tip.y, r: 3, fill: side.active ? side.color : 'none', stroke: side.color, 'stroke-width': 1, opacity });
    svg.appendChild(marker);
}

function drawSide(svg, side, centerX, originY, outcome) {
    if (!side.hasData) {
        svg.appendChild(element('circle', {
            cx: centerX, cy: originY, r: 5, fill: 'none', stroke: side.color,
            'stroke-width': .8, 'stroke-dasharray': '2 3', opacity: .28
        }));
        return;
    }
    const opacity = side.active ? 0.92 : 0.34;
    const rootCount = side.roots ?? 1;
    const branchCount = side.branchCount;
    for (let index = 0; index < branchCount; index++) {
        drawBranch(svg, side, centerX, originY - 12, index, branchCount, opacity);
    }
    const root = side.side === 'red'
        ? element('path', { d: `M ${centerX} ${originY - 5} l 5 5 -5 5 -5 -5 Z`, fill: side.active ? side.color : 'none', stroke: side.color, 'stroke-width': 1.4, opacity })
        : element('circle', { cx: centerX, cy: originY, r: 5, fill: side.active ? side.color : 'none', stroke: side.color, 'stroke-width': 1.4, opacity });
    svg.appendChild(root);
    if (rootCount > 0) {
        const ringCount = clamp(rootCount, 1, 3);
        for (let index = 0; index < ringCount; index++) {
            const radius = 10 + index * 4;
            svg.appendChild(element('circle', {
                cx: centerX, cy: originY, r: radius, fill: 'none', stroke: side.color,
                'stroke-width': .65, opacity: opacity * (1 - index * .18),
                'stroke-dasharray': side.side === 'red' ? '2 3' : 'none'
            }));
        }
    } else {
        svg.appendChild(element('path', {
            d: `M ${centerX - 12} ${originY - 10} L ${centerX - 3} ${originY - 2} M ${centerX + 3} ${originY + 2} L ${centerX + 12} ${originY + 10}`,
            fill: 'none', stroke: side.color, 'stroke-width': 1.2, 'stroke-dasharray': '2 3', opacity: .55
        }));
    }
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
        viewBox: '0 0 220 142',
        role: 'img',
        'aria-label': model.outcome === 'draw'
            ? '根据双方结算统计生成的平局图印'
            : '根据结算统计生成的抽象终局图印，不代表实际拓扑',
        focusable: 'false'
    });
    svg.appendChild(element('path', {
        d: 'M 18 120 H 202 M 110 10 V 128',
        fill: 'none', stroke: 'rgba(198,227,154,.12)', 'stroke-width': .7, 'stroke-dasharray': '2 5'
    }));
    svg.appendChild(element('path', {
        d: 'M 24 104 A 86 86 0 0 1 196 104',
        fill: 'none', stroke: 'rgba(198,227,154,.22)', 'stroke-width': .8
    }));
    const [red, blue] = model.sides;
    if (model.outcome === 'draw') {
        drawSide(svg, red, 70, 112, model.outcome);
        drawSide(svg, blue, 150, 112, model.outcome);
    } else {
        const winner = model.winner === 'red' ? red : blue;
        const loser = model.winner === 'red' ? blue : red;
        drawSide(svg, winner, 110, 112, model.outcome);
        drawSide(svg, loser, model.winner === 'red' ? 34 : 186, 112, model.outcome);
    }
    container.appendChild(svg);
    container.hidden = false;
    container.dataset.state = 'sigil';
    container.classList.toggle('is-static', reducedMotion);
    if (!reducedMotion) {
        container.classList.remove('is-entering');
        void container.offsetWidth;
        container.classList.add('is-entering');
    }
    return true;
}
