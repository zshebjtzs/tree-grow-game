const RED = '#ff6672';
const BLUE = '#73a6ff';
const NEUTRAL = 'rgba(160,180,184,.28)';

export function buildReplayDensity(sideCodes, width) {
    const bins = Math.max(1, Math.floor(width));
    const result = new Uint8Array(bins);
    if (!sideCodes?.length) return result;
    const total = sideCodes.length - 1;
    if (total <= 0) return result;
    for (let step = 1; step < sideCodes.length; step++) {
        const bin = Math.min(bins - 1, Math.floor((step / total) * bins));
        const code = sideCodes[step];
        if (code === 1) result[bin] |= 1;
        else if (code === 2) result[bin] |= 2;
        else result[bin] |= 4;
    }
    return result;
}

const canvas = globalThis.document?.getElementById('replay-time-branch-canvas');
const progress = globalThis.document?.getElementById('replay-progress');
const summary = globalThis.document?.getElementById('replay-time-branch-summary');
if (canvas && progress) {
    const context = canvas.getContext('2d');
    let sideCodes = new Uint8Array();
    let totalSteps = 0;
    let currentStep = 0;
    let densityCache = null;
    let densityWidth = 0;
    let frame = 0;
    let observer = null;

    function requestDraw() {
        if (frame || document.hidden) return;
        frame = requestAnimationFrame(() => { frame = 0; draw(); });
    }
    function handleVisibilityChange() {
        if (document.hidden) {
            if (frame) cancelAnimationFrame(frame);
            frame = 0;
            return;
        }
        requestDraw();
    }
    function draw() {
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height || !context) return;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const width = Math.max(1, Math.round(rect.width * dpr));
        const height = Math.max(1, Math.round(rect.height * dpr));
        if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
        }
        context.setTransform(dpr, 0, 0, dpr, 0, 0);
        const w = rect.width, h = rect.height, center = h / 2;
        context.clearRect(0, 0, w, h);
        context.lineCap = 'round';
        context.strokeStyle = NEUTRAL;
        context.lineWidth = 2;
        context.beginPath(); context.moveTo(1, center); context.lineTo(w - 1, center); context.stroke();
        if (totalSteps > 0) {
            const nextDensityWidth = Math.max(1, Math.floor(w));
            if (!densityCache || densityWidth !== nextDensityWidth) {
                densityCache = buildReplayDensity(sideCodes, nextDensityWidth);
                densityWidth = nextDensityWidth;
            }
            const density = densityCache;
            for (let x = 0; x < density.length; x++) {
                const flags = density[x];
                if (!flags) continue;
                const px = x + .5;
                if (flags & 1) { context.strokeStyle = RED; context.lineWidth = 2.1; context.beginPath(); context.moveTo(px, center - 10); context.lineTo(px, center - 2); context.stroke(); }
                if (flags & 2) { context.strokeStyle = BLUE; context.lineWidth = 2.1; context.beginPath(); context.moveTo(px, center + 2); context.lineTo(px, center + 10); context.stroke(); }
                if (flags & 4) { context.strokeStyle = NEUTRAL; context.lineWidth = 1.5; context.beginPath(); context.moveTo(px, center - 3); context.lineTo(px, center + 3); context.stroke(); }
            }
            const playedX = Math.max(0, Math.min(w, currentStep / totalSteps * w));
            context.fillStyle = 'rgba(139,211,183,.10)';
            context.fillRect(0, 0, playedX, h);
            context.strokeStyle = '#8bd3b7';
            context.lineWidth = 1.5;
            context.beginPath(); context.moveTo(playedX, 1); context.lineTo(playedX, h - 1); context.stroke();
            context.fillStyle = '#8bd3b7';
            context.beginPath(); context.arc(playedX, center, 3.2, 0, Math.PI * 2); context.fill();
            // A quiet terminal node makes the final position explicit without
            // adding one DOM element per action to the virtualized timeline.
            context.strokeStyle = 'rgba(190,210,207,.72)';
            context.lineWidth = 1;
            context.beginPath(); context.moveTo(w - 5, center - 8); context.lineTo(w - 5, center + 8); context.stroke();
            context.beginPath(); context.arc(w - 5, center, 3.1, 0, Math.PI * 2); context.stroke();
        }
        if (summary) summary.textContent = totalSteps
            ? currentStep.toLocaleString() + ' / ' + totalSteps.toLocaleString() + ' 步'
            : '等待棋谱';
    }
    function syncFromProgress() {
        currentStep = Number(progress.value) || 0;
        requestDraw();
    }
    function seekFromPointer(event) {
        if (!totalSteps) return;
        const rect = canvas.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
        const target = Math.round(ratio * totalSteps);
        progress.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        progress.value = String(target);
        progress.dispatchEvent(new Event('input', { bubbles: true }));
        progress.dispatchEvent(new Event('pointerup', { bubbles: true }));
        progress.dispatchEvent(new Event('change', { bubbles: true }));
        syncFromProgress();
    }
    canvas.addEventListener('pointerup', event => {
        if (event.button !== 0) return;
        seekFromPointer(event);
    });
    progress.addEventListener('input', syncFromProgress);
    progress.addEventListener('change', syncFromProgress);
    window.addEventListener('treegrow:replay-position', event => {
        currentStep = Number(event.detail?.step) || 0;
        requestDraw();
    });
    window.addEventListener('treegrow:replay-timeline-data', event => {
        const detail = event.detail || {};
        sideCodes = detail.sideCodes instanceof Uint8Array ? detail.sideCodes : new Uint8Array();
        totalSteps = Number(detail.totalSteps) || 0;
        densityCache = null;
        densityWidth = 0;
        syncFromProgress();
    });
    window.addEventListener('resize', requestDraw, { passive: true });
    document.addEventListener('visibilitychange', handleVisibilityChange);
    if (typeof ResizeObserver === 'function') {
        observer = new ResizeObserver(requestDraw);
        observer.observe(canvas);
    }
    window.addEventListener('pagehide', () => {
        observer?.disconnect();
        document.removeEventListener('visibilitychange', handleVisibilityChange);
        if (frame) cancelAnimationFrame(frame);
    }, { once: true });
    requestDraw();
}
