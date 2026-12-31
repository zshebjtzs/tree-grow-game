const SIDES = new Set(['red', 'blue']);
const COLORS = Object.freeze({
    red: '#D98A62',
    blue: '#7FA8C9'
});

export function captureResultTopology(gameState) {
    if (!gameState || typeof gameState.getAliveNodes !== 'function') return null;
    const nodes = gameState.getAliveNodes()
        .filter(node => Number.isSafeInteger(node.id) && Number.isFinite(node.x) &&
            Number.isFinite(node.y) && SIDES.has(node.owner))
        .map(node => Object.freeze({
            id: node.id,
            x: node.x,
            y: node.y,
            owner: node.owner,
            parentId: Number.isSafeInteger(node.parentId) ? node.parentId : null,
            isRoot: node.isRoot === true,
            isFrozen: node.isFrozen === true
        }));
    if (!nodes.length) return Object.freeze({ nodes: Object.freeze([]), bounds: null });
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const node of nodes) {
        minX = Math.min(minX, node.x);
        maxX = Math.max(maxX, node.x);
        minY = Math.min(minY, node.y);
        maxY = Math.max(maxY, node.y);
    }
    return Object.freeze({
        nodes: Object.freeze(nodes),
        bounds: Object.freeze({
            minX, maxX, minY, maxY,
            width: Math.max(1, maxX - minX),
            height: Math.max(1, maxY - minY)
        })
    });
}

function prepareCanvas(canvas) {
    if (!canvas?.getContext) return null;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width || canvas.width || 320));
    const height = Math.max(1, Math.round(rect.height || canvas.height || 224));
    const dpr = Math.min(2, Math.max(1, globalThis.devicePixelRatio || 1));
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
    }
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, width, height);
    return { context, width, height };
}

function project(node, bounds, width, height) {
    const padding = 16;
    const scale = Math.min((width - padding * 2) / bounds.width, (height - padding * 2) / bounds.height);
    return {
        x: width / 2 + (node.x - (bounds.minX + bounds.maxX) / 2) * scale,
        y: height / 2 + (node.y - (bounds.minY + bounds.maxY) / 2) * scale
    };
}

export function drawResultTopology(canvas, snapshot) {
    const prepared = prepareCanvas(canvas);
    if (!prepared) return false;
    const { context: ctx, width, height } = prepared;
    if (!snapshot?.bounds || !snapshot.nodes?.length) {
        ctx.strokeStyle = 'rgba(198,227,154,.18)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(width * .18, height * .72);
        ctx.lineTo(width * .42, height * .42);
        ctx.lineTo(width * .62, height * .55);
        ctx.lineTo(width * .84, height * .24);
        ctx.stroke();
        for (const [x, y] of [[.18,.72],[.42,.42],[.62,.55],[.84,.24]]) {
            ctx.beginPath(); ctx.arc(width*x, height*y, 3, 0, Math.PI*2);
            ctx.fillStyle = 'rgba(198,227,154,.38)'; ctx.fill();
        }
        return true;
    }
    const byId = new Map(snapshot.nodes.map(node => [node.id, node]));
    const positions = new Map(snapshot.nodes.map(node => [node.id, project(node, snapshot.bounds, width, height)]));
    ctx.lineWidth = 1;
    for (const node of snapshot.nodes) {
        const parent = byId.get(node.parentId);
        if (!parent) continue;
        const a = positions.get(parent.id), b = positions.get(node.id);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = node.owner === 'red' ? 'rgba(217,138,98,.46)' : 'rgba(127,168,201,.48)';
        ctx.setLineDash(node.owner === 'red' ? [3, 3] : []);
        ctx.stroke();
    }
    ctx.setLineDash([]);
    for (const node of snapshot.nodes) {
        const point = positions.get(node.id);
        const color = COLORS[node.owner];
        ctx.save();
        ctx.translate(point.x, point.y);
        ctx.strokeStyle = color;
        ctx.fillStyle = node.owner === 'red' ? 'rgba(217,138,98,.18)' : 'rgba(127,168,201,.14)';
        ctx.lineWidth = node.isRoot ? 1.8 : 1.2;
        if (node.isRoot) {
            ctx.beginPath(); ctx.arc(0, 0, 7, 0, Math.PI * 2); ctx.stroke();
            ctx.beginPath(); ctx.arc(0, 0, 3.5, 0, Math.PI * 2); ctx.stroke();
        } else if (node.owner === 'red') {
            ctx.beginPath(); ctx.moveTo(0, -4.5); ctx.lineTo(4.5, 0); ctx.lineTo(0, 4.5); ctx.lineTo(-4.5, 0); ctx.closePath();
            ctx.fill(); ctx.stroke();
        } else {
            ctx.beginPath(); ctx.arc(0, 0, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
        if (node.isFrozen) {
            ctx.beginPath(); ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(198,227,154,.55)'; ctx.lineWidth = .8; ctx.stroke();
        }
        ctx.restore();
    }
    return true;
}

export function drawResultTopologyHighlights(canvas, snapshot, nodeIds = []) {
    const prepared = prepareCanvas(canvas);
    if (!prepared) return false;
    const { context: ctx, width, height } = prepared;
    if (!snapshot?.bounds || !snapshot.nodes?.length) return true;
    const wanted = new Set(nodeIds.filter(Number.isSafeInteger));
    for (const node of snapshot.nodes) {
        if (!wanted.has(node.id)) continue;
        const point = project(node, snapshot.bounds, width, height);
        ctx.beginPath(); ctx.arc(point.x, point.y, 10, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(198,227,154,.95)'; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.beginPath(); ctx.arc(point.x, point.y, 13, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(198,227,154,.28)'; ctx.lineWidth = 1; ctx.stroke();
    }
    return true;
}
