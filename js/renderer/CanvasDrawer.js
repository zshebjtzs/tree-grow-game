// js/renderer/CanvasDrawer.js
import { calculateCanvasFit, clampPanOffset, calculateZoomOffset, getCenteredCanvasTransform } from './Viewport.js';
import { calculateAdaptiveMapFit } from './MapLayout.js';

const BASE_MAP_RENDER_BOUNDS = Object.freeze({ x: 76, y: 66, width: 1648, height: 1068 });
function getMapRenderBounds(width=1800,height=1200){const b=BASE_MAP_RENDER_BOUNDS;return{x:b.x*width/1800,y:b.y*height/1200,width:b.width*width/1800,height:b.height*height/1200};}
function getMapRenderScale(width=1800,height=1200){const b=getMapRenderBounds(width,height);return{x:b.width/width,y:b.height/height};}
function applyMapTransform(ctx,width=1800,height=1200){const b=getMapRenderBounds(width,height),s=getMapRenderScale(width,height);ctx.translate(b.x,b.y);ctx.scale(s.x,s.y);}
function getCanvasTheme() {
    return globalThis.document?.documentElement?.dataset?.theme === 'light' ? 'light' : 'dark';
}
function getMapPalette(canvas = null) {
    const light = getCanvasTheme() === 'light';
    const root = globalThis.document?.documentElement;
    const scopedRoot = canvas?.closest?.('#game-screen');
    const getStyle = element => element && typeof globalThis.getComputedStyle === 'function'
        ? globalThis.getComputedStyle(element)
        : null;
    const computed = getStyle(root);
    const scoped = getStyle(scopedRoot);
    const token = (name, fallback) => scoped?.getPropertyValue(name)?.trim()
        || computed?.getPropertyValue(name)?.trim()
        || fallback;
    return {
        surface: [
            token('--tg-map-surface-start', light ? '#486268' : '#2b4050'),
            token('--tg-map-surface-end', light ? '#3b535b' : '#223646')
        ],
        regionA: token('--tg-map-region-a', light ? '#405b62' : '#2a3f4e'),
        regionB: token('--tg-map-region-b', light ? '#49656b' : '#304858'),
        edge: token('--tg-map-edge', light ? 'rgba(205,226,222,.38)' : 'rgba(170,201,210,.34)'),
        label: token('--tg-map-label', light ? 'rgba(239,247,244,.82)' : 'rgba(222,237,240,.72)'),
        frame: [
            token('--tg-map-frame-start', light ? '#dbe8e1' : '#304a5a'),
            token('--tg-map-frame-end', light ? '#b9cec4' : '#142433')
        ],
        rim: token('--tg-map-rim', light ? 'rgba(54,111,91,.58)' : 'rgba(105,213,190,.72)'),
        rimGlow: token('--tg-map-rim-glow', light ? 'rgba(54,111,91,.14)' : 'rgba(157,191,114,.18)'),
        atmosphere: [
            token('--tg-map-atmosphere-start', light ? '#edf4f0' : '#172b3b'),
            token('--tg-map-atmosphere-end', light ? '#dce7e1' : '#091522')
        ],
        red: token('--tg-map-red', light ? 'rgba(190,65,74,.28)' : 'rgba(255,91,103,.28)'),
        blue: token('--tg-map-blue', light ? 'rgba(53,105,177,.28)' : 'rgba(88,143,255,.30)'),
        focus: token('--tg-map-focus', light ? '#9a6a20' : '#e6b85c'),
        hover: token('--tg-map-hover', light ? '#287d68' : '#67ddc0')
    };
}
function traceFloatingMap(ctx,width=1800,height=1200){
    const needsScale = width !== 1800 || height !== 1200;
    if (needsScale) { ctx.save(); ctx.scale(width / 1800, height / 1200); }
    ctx.beginPath();
    ctx.moveTo(138,30); ctx.bezierCurveTo(360,8,545,28,720,20); ctx.lineTo(1060,24);
    ctx.bezierCurveTo(1285,30,1480,5,1660,58); ctx.lineTo(1748,130);
    ctx.bezierCurveTo(1780,300,1764,420,1782,590); ctx.lineTo(1750,880);
    ctx.bezierCurveTo(1740,1035,1650,1158,1495,1170); ctx.lineTo(1180,1180);
    ctx.bezierCurveTo(930,1160,720,1190,500,1172); ctx.lineTo(210,1152);
    ctx.bezierCurveTo(72,1140,28,1030,32,900); ctx.lineTo(18,610);
    ctx.bezierCurveTo(35,420,18,280,52,145); ctx.bezierCurveTo(68,82,92,48,138,30);
    ctx.closePath();
    if (needsScale) ctx.restore();
}
function clipFloatingMap(ctx, width = 1800, height = 1200) {
    traceFloatingMap(ctx, width, height);
    ctx.clip();
}
function drawPolygon(ctx,x,y,radius,sides,rotation=-Math.PI/2) {
    ctx.beginPath();
    for(let i=0;i<sides;i++){const a=rotation+i*Math.PI*2/sides;const px=x+Math.cos(a)*radius;const py=y+Math.sin(a)*radius;if(i===0)ctx.moveTo(px,py);else ctx.lineTo(px,py);}
    ctx.closePath();
}
function drawFortressAssembly(ctx,node,progress) {
    const owner=node.owner==='red'?'#ff8b91':'#9bc1ff';
    const reveal=Math.max(0,Math.min(1,progress));
    ctx.save();ctx.translate(node.x,node.y);ctx.globalAlpha=0.9*(0.35+reveal*0.65);
    ctx.strokeStyle='#f0ca78';ctx.lineWidth=2.4;ctx.lineCap='round';
    for(let i=0;i<6;i++){const start=-Math.PI/2+i*Math.PI*2/6+0.08;const sweep=(Math.PI*2/6-0.16)*reveal;if(sweep<=0)continue;ctx.beginPath();ctx.arc(0,0,22,start,start+sweep);ctx.stroke();}
    ctx.globalAlpha=0.65*(1-reveal);ctx.strokeStyle=owner;ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(0,0,27+reveal*5,0,Math.PI*2*reveal);ctx.stroke();ctx.restore();
}

function drawNodeGlyph(ctx,node,growing=false,progress=1,compactEffects=false){
 const red=node.owner==='red',owner=red?'#ff6672':'#73a6ff',dark=red?'#8f3442':'#315b9d',circle=r=>{ctx.beginPath();ctx.arc(0,0,r,0,Math.PI*2);},diamond=r=>drawPolygon(ctx,0,0,r,4,Math.PI/4);
 const scale=growing?Math.max(.18,.72+progress*.28):1;ctx.save();ctx.translate(node.x,node.y);ctx.scale(scale,scale);ctx.lineJoin='round';ctx.lineCap='round';ctx.shadowColor=owner;ctx.shadowBlur=compactEffects?1:(growing?14:(node.isRoot?9:3));
 if(node.isRoot){if(red)diamond(10);else circle(10);ctx.fillStyle=dark;ctx.fill();ctx.strokeStyle=owner;ctx.lineWidth=2.1;ctx.stroke();ctx.shadowBlur=0;if(red)diamond(5.3);else circle(5.3);ctx.strokeStyle='rgba(255,255,255,.78)';ctx.lineWidth=1.1;ctx.stroke();circle(1.8);ctx.fillStyle='#f5ffff';ctx.fill();if((node.remainingExtraLives||0)>0){ctx.beginPath();ctx.arc(13,-13,5.5,0,Math.PI*2);ctx.fillStyle='#e6bd68';ctx.fill();ctx.strokeStyle='#fff3c7';ctx.lineWidth=1;ctx.stroke();ctx.fillStyle='#263847';ctx.font='bold 7px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(String(node.remainingExtraLives),13,-13);}}
 else if((node.childrenIds?.length||0)>=3){drawPolygon(ctx,0,0,16,6,Math.PI/6);ctx.fillStyle='#263847';ctx.fill();ctx.strokeStyle='#e6bd68';ctx.lineWidth=2.5;ctx.stroke();ctx.shadowBlur=0;if(red)diamond(8.5);else circle(8.5);ctx.fillStyle=owner;ctx.fill();ctx.strokeStyle='#fff1c9';ctx.lineWidth=1;ctx.stroke();}
 else if(red){diamond((node.childrenIds?.length||0)===0?5.5:7);ctx.strokeStyle=owner;ctx.lineWidth=1.8;ctx.stroke();circle(1.2);ctx.fillStyle=owner;ctx.fill();}
 else{circle((node.childrenIds?.length||0)===0?4.5:6);ctx.strokeStyle=owner;ctx.lineWidth=1.8;ctx.stroke();if((node.childrenIds?.length||0)>0){ctx.shadowBlur=0;circle(3.1);ctx.strokeStyle='rgba(255,255,255,.78)';ctx.lineWidth=1;ctx.stroke();}}
 ctx.restore();
}
function tracePolylineProgress(ctx,points,progress){if(!Array.isArray(points)||points.length<2)return;const segments=[];let total=0;for(let i=1;i<points.length;i++){const length=Math.hypot(points[i].x-points[i-1].x,points[i].y-points[i-1].y);segments.push({from:points[i-1],to:points[i],length});total+=length;}let remaining=total*Math.max(0,Math.min(1,progress));ctx.beginPath();ctx.moveTo(points[0].x,points[0].y);for(const s of segments){if(remaining<=0)break;if(remaining>=s.length){ctx.lineTo(s.to.x,s.to.y);remaining-=s.length;}else{const ratio=s.length?remaining/s.length:0;ctx.lineTo(s.from.x+(s.to.x-s.from.x)*ratio,s.from.y+(s.to.y-s.from.y)*ratio);break;}}}


export class CanvasDrawer {
    constructor(canvasId) {
        this.canvas = document.getElementById(canvasId);
        this.ctx = this.canvas.getContext('2d');
        // Keep the static map separate from transient nodes and edges. Replay
        // steps can then redraw the dynamic layer without leaving stale pixels.
        this.mapCanvas = document.createElement('canvas');
        this.mapCanvas.width = this.canvas.width;
        this.mapCanvas.height = this.canvas.height;
        this.mapCtx = this.mapCanvas.getContext('2d');
        this.logicalWidth = this.canvas.width;
        this.logicalHeight = this.canvas.height;
        this.areaCount = 50;
        this.zoom = 1;
        this.fitSize = null;
        this.defaultFitSize = null;
        this.viewportFitMode = 'default';
        this.hasUserAdjustedViewport = false;
        this.container = null;
        this.offsetX = 0;
        this.offsetY = 0;
        this.mode = 'locked';
    }

    get isLocked() { return this.mode === 'locked'; }

    setWorldSize(width,height,areaCount=50){
        if(!Number.isSafeInteger(width)||width<=0||!Number.isSafeInteger(height)||height<=0)throw new TypeError('World dimensions must be positive safe integers');
        if(!Number.isSafeInteger(areaCount)||areaCount<=0)throw new TypeError('Area count must be a positive safe integer');
        this.logicalWidth=width;this.logicalHeight=height;this.areaCount=areaCount;
        this.canvas.width=width;this.canvas.height=height;
        if(this.mapCanvas){this.mapCanvas.width=width;this.mapCanvas.height=height;}
        this.zoom=1;this.fitSize=null;this.defaultFitSize=null;this.viewportFitMode='default';this.hasUserAdjustedViewport=false;this.offsetX=0;this.offsetY=0;
        return{width,height};
    }

    setMode(mode) {
        if (mode !== 'locked' && mode !== 'unlocked') throw new TypeError('Viewport mode must be locked or unlocked');
        this.mode = mode;
        this.canvas?.classList?.toggle('is-pan-mode', !this.isLocked);
        return this.mode;
    }

    _displayDimensions() {
        if (!this.fitSize) return { width: 0, height: 0 };
        return { width: this.fitSize.width * this.zoom, height: this.fitSize.height * this.zoom };
    }

    _clampPan() {
        this.offsetX = Number.isFinite(this.offsetX) ? this.offsetX : 0;
        this.offsetY = Number.isFinite(this.offsetY) ? this.offsetY : 0;
        if (!this.container) return;
        const { width, height } = this._displayDimensions();
        this.offsetX = clampPanOffset(this.offsetX, width, this.container.clientWidth);
        this.offsetY = clampPanOffset(this.offsetY, height, this.container.clientHeight);
    }

    _applyDisplaySize() {
        if (!this.fitSize || !this.fitSize.width || !this.fitSize.height) return;
        const { width, height } = this._displayDimensions();
        this.canvas.style.width = `${Math.round(width)}px`;
        this.canvas.style.height = `${Math.round(height)}px`;
        this.canvas.style.maxWidth = 'none';
        this.canvas.style.maxHeight = 'none';
        // Keep the transform origin at the viewport center even when the canvas
        // is larger than its flex container. Auto margins are not a stable
        // positioning anchor once free space becomes negative.
        this.canvas.style.position = 'absolute';
        this.canvas.style.left = '50%';
        this.canvas.style.top = '50%';
        this.canvas.style.margin = '0';
        this._clampPan();
        this.canvas.style.transform = getCenteredCanvasTransform(this.offsetX, this.offsetY);
    }

    setZoom(value, anchorX = 0, anchorY = 0) {
        if (!Number.isFinite(value)) throw new TypeError('Zoom must be finite');
        this.offsetX = Number.isFinite(this.offsetX) ? this.offsetX : 0;
        this.offsetY = Number.isFinite(this.offsetY) ? this.offsetY : 0;
        const nextZoom = Math.max(0.5, Math.min(2, value));
        this.offsetX = calculateZoomOffset(this.offsetX, anchorX, this.zoom, nextZoom);
        this.offsetY = calculateZoomOffset(this.offsetY, anchorY, this.zoom, nextZoom);
        this.zoom = nextZoom;
        this.hasUserAdjustedViewport = true;
        this._applyDisplaySize();
        return this.zoom;
    }

    setPan(offsetX, offsetY) {
        if (!Number.isFinite(offsetX) || !Number.isFinite(offsetY)) throw new TypeError('Pan offsets must be finite');
        this.offsetX = offsetX;
        this.offsetY = offsetY;
        this.hasUserAdjustedViewport = true;
        this._applyDisplaySize();
        return { x: this.offsetX, y: this.offsetY };
    }

    resetViewport() {
        this.viewportFitMode='default';this.zoom=1;this.offsetX=0;this.offsetY=0;this.hasUserAdjustedViewport=false;
        if(this.defaultFitSize)this.fitSize=this.defaultFitSize;
        this._applyDisplaySize();
    }

    fitToContainer(container) {
        if(!container||!this.canvas)return null;
        this.container=container;
        const defaultFit=calculateAdaptiveMapFit(container.clientWidth,container.clientHeight,this.logicalWidth,this.logicalHeight,this.areaCount||50);
        if(defaultFit.width&&defaultFit.height){
            this.defaultFitSize={width:defaultFit.width,height:defaultFit.height,scale:defaultFit.scale};
            this.fitSize=this.viewportFitMode==='fit'?calculateCanvasFit(container.clientWidth,container.clientHeight,this.logicalWidth,this.logicalHeight):this.defaultFitSize;
            if(!this.hasUserAdjustedViewport){this.zoom=1;this.offsetX=0;this.offsetY=0;}
            this._applyDisplaySize();
        }
        return this.fitSize;
    }

    fitMapToContainer(container) {
        if(!container||!this.canvas)return null;
        this.container=container;
        const defaultFit=calculateAdaptiveMapFit(container.clientWidth,container.clientHeight,this.logicalWidth,this.logicalHeight,this.areaCount||50);
        if(defaultFit.width&&defaultFit.height){
            this.defaultFitSize={width:defaultFit.width,height:defaultFit.height,scale:defaultFit.scale};
            this.fitSize=calculateCanvasFit(container.clientWidth,container.clientHeight,this.logicalWidth,this.logicalHeight);
            this.viewportFitMode='fit';this.zoom=1;this.offsetX=0;this.offsetY=0;this.hasUserAdjustedViewport=false;
            this._applyDisplaySize();
        }
        return this.fitSize;
    }

    getLogicalPoint(clientX, clientY) {
        const rect = this.canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return null;
        const displayX=(clientX-rect.left)*this.logicalWidth/rect.width;
        const displayY=(clientY-rect.top)*this.logicalHeight/rect.height;
        const bounds=getMapRenderBounds(this.logicalWidth,this.logicalHeight);
        const renderScale=getMapRenderScale(this.logicalWidth,this.logicalHeight);
        if(displayX<bounds.x||displayX>bounds.x+bounds.width||displayY<bounds.y||displayY>bounds.y+bounds.height)return null;
        // The hit-test boundary must match the visible organic map, not its
        // rectangular logical bounding box.
        if (this.mapCtx && typeof this.mapCtx.isPointInPath === 'function') {
            traceFloatingMap(this.mapCtx,this.logicalWidth,this.logicalHeight);
            if (!this.mapCtx.isPointInPath(displayX, displayY)) return null;
        }
        return {x:(displayX-bounds.x)/renderScale.x,y:(displayY-bounds.y)/renderScale.y};
    }

    renderMap(areas, redBaseId = null, blueBaseId = null, shortEdges = [], legalAreaIds = new Set(), hoverAreaId = null, highlightAreaId = null, frontierTerritories = null, portals = {}, quickState = null) {
        const ctx=this.mapCtx,palette=getMapPalette(this.canvas);
        const worldWidth=this.logicalWidth||1800,worldHeight=this.logicalHeight||1200;
        const compactEffects = Boolean(this.canvas?.closest?.('#game-screen'))
            && ((this.canvas?.clientWidth || globalThis.innerWidth || 0) < 900);
        ctx.clearRect(0,0,this.mapCanvas.width,this.mapCanvas.height);
        const atmosphere=ctx.createRadialGradient(worldWidth*.5,worldHeight*.4667,Math.min(worldWidth,worldHeight)*.0667,worldWidth*.5,worldHeight*.5,Math.min(worldWidth,worldHeight)*.7667);
        atmosphere.addColorStop(0,palette.atmosphere[0]);
        atmosphere.addColorStop(1,palette.atmosphere[1]);
        ctx.fillStyle=atmosphere;ctx.fillRect(0,0,this.mapCanvas.width,this.mapCanvas.height);

        // Decorative floating perimeter; it never clips or redefines logical cells.
        ctx.save();traceFloatingMap(ctx,worldWidth,worldHeight);
        ctx.shadowColor=getCanvasTheme()==='light'?'rgba(32,67,53,.22)':'rgba(0,0,0,.55)';
        ctx.shadowBlur=compactEffects?12:34;ctx.shadowOffsetY=compactEffects?8:18;
        const frame=ctx.createLinearGradient(worldWidth*120/1800,worldHeight*20/1200,worldWidth*1640/1800,worldHeight*1160/1200);
        frame.addColorStop(0,palette.frame[0]);frame.addColorStop(1,palette.frame[1]);
        ctx.fillStyle=frame;ctx.fill();ctx.shadowBlur=0;ctx.shadowOffsetY=0;
        ctx.shadowColor=palette.rimGlow;ctx.shadowBlur=compactEffects?5:18;ctx.lineWidth=8;ctx.strokeStyle=palette.rimGlow;ctx.stroke();ctx.shadowBlur=0;ctx.lineWidth=1.4;ctx.strokeStyle=palette.rim;ctx.stroke();ctx.restore();

        // The organic perimeter is the visual mask for the complete map surface.
        // Keep the logical Voronoi geometry unchanged; only clip its presentation.
        ctx.save();clipFloatingMap(ctx,worldWidth,worldHeight);applyMapTransform(ctx,worldWidth,worldHeight);
        const surface=ctx.createLinearGradient(0,0,worldWidth,worldHeight);
        surface.addColorStop(0,palette.surface[0]);surface.addColorStop(1,palette.surface[1]);
        ctx.fillStyle=surface;ctx.fillRect(0,0,worldWidth,worldHeight);
        areas.forEach(area=>{
            const pts=area.vertices;if(!pts||pts.length<3)return;
            ctx.beginPath();ctx.moveTo(pts[0][0],pts[0][1]);
            for(let i=1;i<pts.length;i++)ctx.lineTo(pts[i][0],pts[i][1]);ctx.closePath();
            if(area.id===redBaseId)ctx.fillStyle=palette.red;
            else if(area.id===blueBaseId)ctx.fillStyle=palette.blue;
            else ctx.fillStyle=area.id%2===0?palette.regionA:palette.regionB;
            ctx.fill();
            const territoryOwner = frontierTerritories?.ownerByArea?.[area.id];
            if (territoryOwner === 'red') { ctx.fillStyle = 'rgba(231, 91, 105, 0.15)'; ctx.fill(); }
            else if (territoryOwner === 'blue') { ctx.fillStyle = 'rgba(76, 151, 220, 0.16)'; ctx.fill(); }
            else if (territoryOwner === 'neutral') { ctx.fillStyle = 'rgba(75, 190, 164, 0.055)'; ctx.fill(); }
            if(legalAreaIds?.has(area.id)){ctx.fillStyle='rgba(25, 178, 145, 0.30)';ctx.fill();}
            if(area.id===highlightAreaId){ctx.fillStyle='rgba(236, 174, 65, 0.28)';ctx.fill();}
            ctx.strokeStyle=area.id===highlightAreaId?palette.focus:area.id===hoverAreaId?palette.hover:palette.edge;
            ctx.lineWidth=area.id===highlightAreaId?5:area.id===hoverAreaId?3.5:1.5;ctx.stroke();
            const campaignControl = frontierTerritories?.controlByArea?.[area.id];
            if (campaignControl?.status === 'stable') {
                ctx.save();
                ctx.strokeStyle = campaignControl.owner === 'red' ? 'rgba(255, 105, 120, .96)' : 'rgba(104, 169, 255, .96)';
                ctx.lineWidth = 4;
                ctx.setLineDash([]);
                ctx.stroke();
                ctx.restore();
            } else if (campaignControl?.status === 'preliminary') {
                ctx.save();
                ctx.strokeStyle = campaignControl.owner === 'red' ? 'rgba(255, 130, 140, .65)' : 'rgba(130, 180, 255, .65)';
                ctx.lineWidth = 2.5;
                ctx.setLineDash([5, 5]);
                ctx.stroke();
                ctx.setLineDash([]);
                ctx.restore();
            }
        });
        if (frontierTerritories?.tactical?.boundaryAccess) {
            ctx.save();
            ctx.lineCap = 'round';
            for (const side of ['red', 'blue']) {
                const access = frontierTerritories.tactical.boundaryAccess[side];
                for (const territory of Object.values(access?.byTerritory || {})) {
                    for (const segment of territory.segments || []) {
                        ctx.beginPath();
                        ctx.moveTo(segment.p1[0], segment.p1[1]);
                        ctx.lineTo(segment.p2[0], segment.p2[1]);
                        ctx.strokeStyle = segment.open
                            ? (side === 'red' ? 'rgba(255,116,128,.96)' : 'rgba(112,169,255,.96)')
                            : 'rgba(180,190,198,.32)';
                        ctx.lineWidth = segment.open ? 6 : 2;
                        ctx.setLineDash(segment.open ? [] : [4, 7]);
                        ctx.stroke();
                    }
                }
            }
            ctx.setLineDash([]);
            ctx.restore();
        }
        if (frontierTerritories?.tactical?.areaEffects?.length) {
            const effectsByArea = new Map();
            for (const effect of frontierTerritories.tactical.areaEffects) {
                for (const areaId of effect.areaIds || []) {
                    if (!effectsByArea.has(areaId)) effectsByArea.set(areaId, []);
                    effectsByArea.get(areaId).push(effect);
                }
            }
            for (const area of areas) {
                const effects = effectsByArea.get(area.id);
                if (!effects?.length) continue;
                const blocksGrowth = effects.some(effect => effect.effects?.growthBlockedFor?.length);
                const changesInfluence = effects.some(effect => effect.effects?.influenceBonusBySide);
                const changesIncome = effects.some(effect => effect.effects?.sourceEssencePerStableArea !== undefined);
                ctx.beginPath();
                ctx.moveTo(area.vertices[0][0], area.vertices[0][1]);
                for (let i = 1; i < area.vertices.length; i++) ctx.lineTo(area.vertices[i][0], area.vertices[i][1]);
                ctx.closePath();
                if (blocksGrowth) {
                    ctx.fillStyle = 'rgba(168,139,221,.24)';
                    ctx.fill();
                }
                ctx.strokeStyle = blocksGrowth ? 'rgba(192,166,245,.9)'
                    : changesIncome ? 'rgba(235,190,108,.92)'
                    : changesInfluence ? 'rgba(105,211,190,.9)' : 'rgba(185,196,205,.75)';
                ctx.lineWidth = 3;
                ctx.setLineDash(blocksGrowth ? [7, 5] : []);
                ctx.stroke();
                ctx.setLineDash([]);
                if (changesIncome || changesInfluence) {
                    ctx.fillStyle = changesIncome ? '#f0ce91' : '#8ee2d1';
                    ctx.font = '700 14px system-ui,sans-serif';
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillText(changesIncome ? '+' : '◇', area.center[0], area.center[1] - 16);
                }
            }
        }
        const targetingAreas = frontierTerritories?.tactical?.targeting?.selectedAreaIds || [];
        if (targetingAreas.length) {
            const selected = new Set(targetingAreas);
            for (const area of areas) {
                if (!selected.has(area.id)) continue;
                ctx.beginPath();
                ctx.moveTo(area.vertices[0][0], area.vertices[0][1]);
                for (let i = 1; i < area.vertices.length; i++) ctx.lineTo(area.vertices[i][0], area.vertices[i][1]);
                ctx.closePath();
                ctx.fillStyle = 'rgba(103,221,192,.18)';
                ctx.fill();
                ctx.strokeStyle = '#78e4c5';
                ctx.lineWidth = 4;
                ctx.setLineDash([8, 5]);
                ctx.stroke();
                ctx.setLineDash([]);
                ctx.fillStyle = '#e9fff7';
                ctx.font = '700 16px system-ui,sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText('✓', area.center[0], area.center[1]);
            }
        }
        if (frontierTerritories?.tactical?.traps) {
            for (const [areaId, trap] of Object.entries(frontierTerritories.tactical.traps)) {
                const area = areas.find(item => item.id === Number(areaId));
                if (!area) continue;
                ctx.save();
                ctx.beginPath();
                ctx.arc(area.center[0], area.center[1], 12, 0, Math.PI * 2);
                ctx.strokeStyle = trap.owner === 'red' ? '#ff8992' : '#8ab8ff';
                ctx.lineWidth = 2.5;
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(area.center[0] - 6, area.center[1] - 6);
                ctx.lineTo(area.center[0] + 6, area.center[1] + 6);
                ctx.moveTo(area.center[0] + 6, area.center[1] - 6);
                ctx.lineTo(area.center[0] - 6, area.center[1] + 6);
                ctx.stroke();
                ctx.restore();
            }
        }
        const worldEvolution = frontierTerritories?.worldEvolution;
        if (worldEvolution) {
            const eventStyle = {
                geode: { fill: 'rgba(84,210,197,.16)', stroke: 'rgba(94,231,216,.95)', label: '脉' },
                crystallization: { fill: 'rgba(157,202,255,.25)', stroke: 'rgba(190,220,255,.98)', label: '晶' },
                energyCore: { fill: 'rgba(232,190,112,.12)', stroke: 'rgba(245,205,126,.98)', label: '核' },
                probe: { fill: 'rgba(236,151,104,.12)', stroke: 'rgba(255,177,125,.98)', label: '探' }
            };
            for (const event of worldEvolution.events || []) {
                if (event.status === 'ended') continue;
                const style = eventStyle[event.type];
                if (!style) continue;
                for (const areaId of event.areaIds || []) {
                    const area = areas.find(item => item.id === areaId);
                    if (!area?.vertices?.length) continue;
                    ctx.save();
                    ctx.beginPath();
                    ctx.moveTo(area.vertices[0][0], area.vertices[0][1]);
                    for (let index = 1; index < area.vertices.length; index++) {
                        ctx.lineTo(area.vertices[index][0], area.vertices[index][1]);
                    }
                    ctx.closePath();
                    ctx.fillStyle = style.fill;
                    ctx.fill();
                    ctx.strokeStyle = style.stroke;
                    ctx.lineWidth = event.type === 'crystallization' ? 4 : 3;
                    ctx.setLineDash(event.type === 'crystallization' ? [7, 4] : []);
                    ctx.stroke();
                    ctx.setLineDash([]);
                    ctx.fillStyle = style.stroke;
                    ctx.font = '700 15px system-ui,sans-serif';
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillText(style.label, area.center[0], area.center[1]);
                    ctx.restore();
                }
            }
            for (const areaId of worldEvolution.visiblePreviewAreaIds || []) {
                const area = areas.find(item => item.id === areaId);
                if (!area?.vertices?.length) continue;
                ctx.save();
                ctx.beginPath();
                ctx.moveTo(area.vertices[0][0], area.vertices[0][1]);
                for (let index = 1; index < area.vertices.length; index++) {
                    ctx.lineTo(area.vertices[index][0], area.vertices[index][1]);
                }
                ctx.closePath();
                ctx.strokeStyle = 'rgba(255,224,150,.95)';
                ctx.lineWidth = 3;
                ctx.setLineDash([5, 5]);
                ctx.stroke();
                ctx.setLineDash([]);
                ctx.restore();
            }
        }
        if (frontierTerritories?.ownerByArea) {
            ctx.save(); ctx.lineCap='round';
            for (const portal of Object.values(portals || {})) {
                if (!portal?.p1 || !portal?.p2 || !Number.isInteger(portal.a1) || !Number.isInteger(portal.a2)) continue;
                const firstOwner=frontierTerritories.ownerByArea[portal.a1], secondOwner=frontierTerritories.ownerByArea[portal.a2];
                if (!firstOwner || !secondOwner || firstOwner===secondOwner) continue;
                ctx.beginPath();ctx.moveTo(portal.p1[0],portal.p1[1]);ctx.lineTo(portal.p2[0],portal.p2[1]);
                ctx.strokeStyle=firstOwner!=='neutral'&&secondOwner!=='neutral'?'rgba(247,210,137,.96)':'rgba(106,218,191,.82)';
                ctx.lineWidth=firstOwner!=='neutral'&&secondOwner!=='neutral'?5:3;
                ctx.setLineDash(firstOwner!=='neutral'&&secondOwner!=='neutral'?[]:[8,6]);ctx.stroke();
            }
            ctx.setLineDash([]);ctx.restore();
        }
        ctx.save();ctx.strokeStyle=getCanvasTheme()==='light'?'rgba(140,85,68,.85)':'rgba(255,126,113,.9)';ctx.lineWidth=3;ctx.lineCap='round';
        for(const edge of shortEdges){ctx.beginPath();ctx.moveTo(edge.p1[0],edge.p1[1]);ctx.lineTo(edge.p2[0],edge.p2[1]);ctx.stroke();}
        ctx.restore();
        areas.forEach(area=>{
            const pts=area.vertices;if(!pts||pts.length<3)return;
            let maxDist=0;for(const p of pts)maxDist=Math.max(maxDist,Math.hypot(p[0]-area.center[0],p[1]-area.center[1]));
            const fontSize=Math.min(15,Math.max(9,maxDist*.55));
            ctx.fillStyle=palette.label;ctx.font=`600 ${fontSize}px ui-monospace, "Cascadia Code", Consolas, monospace`;
            ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(String(area.id),area.center[0],area.center[1]);
        });
        if (quickState?.beacons?.length) {
            for (const beacon of quickState.beacons) {
                const area = areas.find(item => item.id === beacon.areaId);
                const relay = quickState.relays?.find(item => item.beaconId === beacon.id);
                if (!area?.center || beacon.status === 'expired' ||
                    (beacon.status === 'captured' && !relay)) continue;
                const [x, y] = area.center;
                const active = beacon.status === 'active';
                const linked = beacon.status === 'linked';
                const owner = linked ? beacon.linkedBy : beacon.progressOwner || beacon.capturedBy;
                const ownerColor = owner === 'red' ? '#ff6672'
                    : owner === 'blue' ? '#73a6ff' : '#c6e39a';
                ctx.save();
                ctx.globalAlpha = active || linked ? 1 : .82;
                ctx.beginPath(); ctx.arc(x, y, active ? 25 : 20, 0, Math.PI * 2);
                ctx.strokeStyle = ownerColor; ctx.lineWidth = active || linked ? 3.2 : 2;
                ctx.setLineDash(active || linked ? [] : [4, 5]); ctx.stroke(); ctx.setLineDash([]);
                if (active) {
                    ctx.beginPath(); ctx.arc(x, y, 31, -Math.PI / 2,
                        -Math.PI / 2 + Math.PI * 2 * Math.max(0, Math.min(1,
                            (beacon.expiresRound - quickState.round + 1) / beacon.durationRounds)));
                    ctx.strokeStyle = 'rgba(235,245,220,.82)'; ctx.lineWidth = 2.2; ctx.stroke();
                } else if (linked) {
                    ctx.beginPath(); ctx.arc(x, y, 31, -Math.PI / 2, Math.PI / 2);
                    ctx.strokeStyle = ownerColor; ctx.lineWidth = 3; ctx.stroke();
                }
                if (relay) {
                    ctx.beginPath(); ctx.arc(x, y, 36, 0, Math.PI * 2);
                    ctx.strokeStyle = relay.overloaded ? 'rgba(220,170,110,.45)' : ownerColor;
                    ctx.lineWidth = 1.8; ctx.stroke();
                    ctx.beginPath(); ctx.arc(x, y, 42, -Math.PI / 2,
                        -Math.PI / 2 + Math.PI * 2 * (relay.overloadRemaining || 0) / 2);
                    ctx.strokeStyle = '#e6bd68'; ctx.lineWidth = 2; ctx.stroke();
                }
                ctx.fillStyle = ownerColor; ctx.font = '700 12px ui-monospace,monospace';
                ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                ctx.fillText('B' + beacon.id, x, y);
                ctx.restore();
            }
        }
        if (frontierTerritories && Number.isSafeInteger(frontierTerritories.centralAreaId)) {
            const central=areas.find(area=>area.id===frontierTerritories.centralAreaId);
            if(central?.center){ctx.save();ctx.beginPath();ctx.arc(central.center[0],central.center[1],27,0,Math.PI*2);
                ctx.strokeStyle=getCanvasTheme()==='light'?'rgba(143,102,42,.95)':'rgba(242,205,128,.95)';ctx.lineWidth=3.5;
                ctx.shadowColor='rgba(238,190,103,.65)';ctx.shadowBlur=13;ctx.stroke();ctx.shadowBlur=0;
                ctx.fillStyle=getCanvasTheme()==='light'?'#76531f':'#f4d99e';ctx.font='700 13px system-ui,sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
                ctx.fillText('◆',central.center[0],central.center[1]);ctx.font='650 11px system-ui,sans-serif';ctx.fillText(String(frontierTerritories.centralValue),central.center[0],central.center[1]+43);ctx.restore();}
        }
        ctx.restore();
        this.ctx.clearRect(0,0,this.canvas.width,this.canvas.height);this.ctx.drawImage(this.mapCanvas,0,0);
    }

    _getPortalRoute(startAreaId, endAreaId, portals) {
        if (startAreaId === endAreaId) return [];
        const adjacency = {};
        for (const portal of Object.values(portals || {})) {
            if (!portal || !Number.isInteger(portal.a1) || !Number.isInteger(portal.a2)) continue;
            (adjacency[portal.a1] ||= []).push({ areaId: portal.a2, portal });
            (adjacency[portal.a2] ||= []).push({ areaId: portal.a1, portal });
        }
        const queue = [startAreaId];
        const previous = new Map([[startAreaId, null]]);
        for (let head = 0; head < queue.length; head++) {
            const current = queue[head];
            for (const next of adjacency[current] || []) {
                if (previous.has(next.areaId)) continue;
                previous.set(next.areaId, { areaId: current, portal: next.portal });
                if (next.areaId === endAreaId) {
                    const route = [];
                    let cursor = endAreaId;
                    while (cursor !== startAreaId) {
                        const step = previous.get(cursor);
                        route.push(step.portal);
                        cursor = step.areaId;
                    }
                    return route.reverse();
                }
                queue.push(next.areaId);
            }
        }
        return null;
    }

    _drawFrozenEffect(node, animationProgress = null, animationStyle = 'B', compactEffects = false) {
        const ctx = this.ctx;
        ctx.save();
        if (Number.isFinite(animationProgress)) {
            const progress = Math.max(0, Math.min(1, animationProgress));
            const rings = animationStyle === 'C' ? 2 : 1;
            for (let ring = 0; ring < rings; ring++) {
                const phase = Math.max(0, Math.min(1, progress - ring * 0.16));
                ctx.globalAlpha = (1 - phase) * (animationStyle === 'A' ? 0.45 : 0.72);
                ctx.beginPath(); ctx.arc(node.x, node.y, 18 + phase * (animationStyle === 'C' ? 44 : 30) + ring * 5, 0, Math.PI * 2);
                ctx.strokeStyle = '#80dfff'; ctx.lineWidth = animationStyle === 'A' ? 1.5 : 2.5; ctx.stroke();
            }
            ctx.globalAlpha = 1;
        }

        // Frost halo: translucent fill keeps the original red/blue owner color visible.
        ctx.beginPath();
        ctx.arc(node.x, node.y, 18, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(128, 223, 255, 0.22)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(128, 223, 255, 0.98)';
        ctx.lineWidth = 2.5;
        ctx.shadowColor = '#80dfff';
        ctx.shadowBlur = compactEffects ? 0 : 10;
        ctx.stroke();

        // Small vector snowflake badge, independent of platform emoji fonts.
        const bx = node.x + 14;
        const by = node.y - 14;
        ctx.shadowBlur = 0;
        ctx.beginPath();
        ctx.arc(bx, by, 7, 0, Math.PI * 2);
        ctx.fillStyle = '#eafaff';
        ctx.fill();
        ctx.strokeStyle = '#299ac5';
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.strokeStyle = '#168bb8';
        ctx.lineWidth = 1.25;
        ctx.lineCap = 'round';
        for (let i = 0; i < 3; i++) {
            const angle = i * Math.PI / 3;
            const dx = Math.cos(angle) * 4.2;
            const dy = Math.sin(angle) * 4.2;
            ctx.beginPath();
            ctx.moveTo(bx - dx, by - dy);
            ctx.lineTo(bx + dx, by + dy);
            ctx.stroke();
            for (const direction of [-1, 1]) {
                const ex = bx + dx * direction;
                const ey = by + dy * direction;
                const branchAngle = angle * 2 + Math.PI / 2;
                ctx.beginPath();
                ctx.moveTo(ex, ey);
                ctx.lineTo(ex - Math.cos(branchAngle) * 1.8 * direction, ey - Math.sin(branchAngle) * 1.8 * direction);
                ctx.stroke();
            }
        }
        ctx.restore();
    }

    // 第三个参数：dyingNodes（即将被摧毁的节点列表）
    renderNodes(nodes, selectedNodeId = null, dyingNodes = [], portals = {}, animationState = null, combatState = null, tacticalSnapshot = null, targeting = null, animationStates = null, hoverNodeId = null, quickState = null, currentTurn = null) {
        const ctx = this.ctx;
        // Every node render is a complete frame: restore the cached map before
        // drawing the current position, so destroyed nodes/edges cannot persist.
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        if (this.mapCanvas) ctx.drawImage(this.mapCanvas, 0, 0);
        ctx.save();
        // Nodes and graph edges must obey the same visible perimeter as the map.
        clipFloatingMap(ctx,this.logicalWidth,this.logicalHeight);
        applyMapTransform(ctx,this.logicalWidth,this.logicalHeight);
        const alive = nodes.filter(n => !n.isDestroyed);
        const matchPresentation = Boolean(this.canvas?.closest?.('#game-screen'));
        const replayPresentation = Boolean(this.canvas?.closest?.('#replay-screen'));
        const factionEncoding = matchPresentation || replayPresentation;
        const compactEffects = (matchPresentation || replayPresentation) && ((this.canvas?.clientWidth || globalThis.innerWidth || 0) < 900);
        const activeAnimations = Array.isArray(animationStates) ? animationStates : (animationState ? [animationState] : []);
        const animationByNode = new Map();
        for (const state of activeAnimations) {
            const ids = state.type === 'transition' ? state.nodeIds : [state.node?.id ?? state.nodeId];
            for (const id of ids || []) if (Number.isFinite(id) && (!animationByNode.has(id) || state.type !== 'transition')) animationByNode.set(id, state);
        }
        const combatAnimations = Array.isArray(combatState) ? combatState : (combatState ? [combatState] : []);

        if (dyingNodes && dyingNodes.length > 0) {
            ctx.save();
            ctx.shadowColor = '#ff0000';
            ctx.shadowBlur = 25;
            dyingNodes.forEach(node => {
                if (node.parentId !== null) {
                    const parent = alive.find(n => n.id === node.parentId);
                    if (parent) {
                        ctx.beginPath();
                        ctx.moveTo(parent.x, parent.y);
                        ctx.lineTo(node.x, node.y);
                        ctx.strokeStyle = '#ff3333';
                        ctx.lineWidth = 5;
                        ctx.stroke();
                    }
                }
            });
            const pulse = 1 + 0.3 * Math.sin(Date.now() / 150);
            dyingNodes.forEach(node => {
                ctx.beginPath();
                ctx.arc(node.x, node.y, 16 * pulse, 0, Math.PI * 2);
                ctx.fillStyle = '#ff0000';
                ctx.fill();
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 3;
                ctx.stroke();
            });
            ctx.restore();
        }

        alive.forEach(node => {
            if (node.parentId !== null) {
                const parent = alive.find(n => n.id === node.parentId);
                if (parent) {
                    const route = this._getPortalRoute(parent.areaId, node.areaId, portals);
                    ctx.beginPath();
                    ctx.moveTo(parent.x, parent.y);
                    if (route && route.length) {
                        const first = route[0];
                        ctx.lineTo((first.p1[0] + first.p2[0]) / 2, (first.p1[1] + first.p2[1]) / 2);
                        for (let i = 1; i < route.length; i++) {
                            const edge = route[i];
                            ctx.lineTo((edge.p1[0] + edge.p2[0]) / 2, (edge.p1[1] + edge.p2[1]) / 2);
                        }
                    }
                    const nodeAnimation = animationByNode.get(node.id);
                    const growing = nodeAnimation?.type === 'growth';
                    const progress = growing ? Math.max(0, Math.min(1, nodeAnimation.progress)) : 1;
                    const style = nodeAnimation?.style || 'B';
                    const points = [{x:parent.x,y:parent.y}];
                    if (route && route.length) for (const edge of route) points.push({x:(edge.p1[0]+edge.p2[0])/2,y:(edge.p1[1]+edge.p2[1])/2});
                    points.push({x:node.x,y:node.y});
                    tracePolylineProgress(ctx, points, growing ? progress : 1);
                    ctx.lineCap = 'round';
                    ctx.lineJoin = 'round';
                    const branchGradient = ctx.createLinearGradient(parent.x, parent.y, node.x, node.y);
                    branchGradient.addColorStop(0, node.owner === 'red' ? '#9e4652' : '#416da9');
                    branchGradient.addColorStop(1, node.owner === 'red' ? '#ff9a9f' : '#a4c9ff');
                    const ownerColor = node.owner === 'red' ? '#ff6672' : '#73a6ff';
                    const combatTrack = combatAnimations.find(track => track.event?.affectedNodes?.some(item => item.id === node.id));
                    const destroyFade = combatTrack && combatTrack.progress > .55 ? Math.max(0, 1 - (combatTrack.progress - .55) / .45) : 1;
                    ctx.globalAlpha = destroyFade;
                    if (matchPresentation) {
                        ctx.save();
                        ctx.globalAlpha = 0.2;
                        ctx.strokeStyle = ownerColor;
                        ctx.lineWidth = 8;
                        ctx.shadowColor = ownerColor;
                        ctx.shadowBlur = compactEffects ? 3 : 9;
                        ctx.stroke();
                        ctx.restore();
                    }
                    ctx.strokeStyle = branchGradient;
                    ctx.setLineDash(factionEncoding && node.owner === 'red' ? [5,4] : []);
                    ctx.lineWidth = matchPresentation ? (growing ? 2.5 : 1.8) : (growing ? 5 : 4);
                    ctx.shadowColor = ownerColor;
                    ctx.shadowBlur = matchPresentation
                        ? (compactEffects ? 1 : (growing && style === 'C' ? 14 : 2))
                        : (growing && style === 'C' ? 20 : 5);
                    ctx.stroke();
                    ctx.setLineDash([]);
                    ctx.shadowBlur = 0;
                    ctx.globalAlpha = 1;
                }
            }
        });

        alive.forEach(node => {
            if (selectedNodeId === node.id) {
                ctx.beginPath();
                ctx.arc(node.x, node.y, 20, 0, Math.PI * 2);
                ctx.strokeStyle = node.owner === 'red' ? '#ff6672' : '#73a6ff';
                ctx.lineWidth = 2;
                ctx.stroke();
                if (matchPresentation) {
                    ctx.beginPath();
                    ctx.arc(node.x, node.y, 24, 0, Math.PI * 2);
                    ctx.strokeStyle = node.owner === 'red' ? 'rgba(255,102,114,.42)' : 'rgba(115,166,255,.42)';
                    ctx.lineWidth = 1;
                    ctx.stroke();
                }
            }

            const nodeAnimation = animationByNode.get(node.id);
            const combatTrack = combatAnimations.find(track => track.event?.affectedNodes?.some(item => item.id === node.id));
            const destroying = Boolean(combatTrack && combatTrack.progress > .55);
            const destroyFade = destroying ? Math.max(0, 1 - (combatTrack.progress - .55) / .45) : 1;
            if (hoverNodeId === node.id) {
                ctx.beginPath(); ctx.arc(node.x, node.y, 27, 0, Math.PI * 2);
                ctx.strokeStyle = 'rgba(198,227,154,.92)'; ctx.lineWidth = 2; ctx.setLineDash([3,3]); ctx.stroke(); ctx.setLineDash([]);
            }
            if (nodeAnimation?.type === 'transition') {
                ctx.beginPath(); ctx.arc(node.x,node.y,18 + nodeAnimation.progress * 18,0,Math.PI*2);
                ctx.strokeStyle = node.owner === 'red' ? 'rgba(255,102,114,.5)' : 'rgba(115,166,255,.5)';
                ctx.lineWidth = 1.5; ctx.globalAlpha = 1 - nodeAnimation.progress; ctx.stroke(); ctx.globalAlpha = 1;
            }
            const growing = nodeAnimation?.type === 'growth';
            const progress = growing ? Math.max(0, Math.min(1, nodeAnimation.progress)) : 1;
            const style = nodeAnimation?.style || 'B';
            const eased = style === 'A' ? progress : 1 - Math.pow(1 - progress, style === 'C' ? 4 : 3);
            ctx.save();
            ctx.globalAlpha = destroyFade;
            if (destroying) { ctx.translate(node.x,node.y); ctx.scale(1 - (1-destroyFade)*.18,1 - (1-destroyFade)*.18); ctx.translate(-node.x,-node.y); }
            if(growing){ctx.globalAlpha*=Math.max(style==='A'?.45:.15,progress);if(style==='C'){ctx.beginPath();ctx.arc(node.x,node.y,18+(1-progress)*22,0,Math.PI*2);ctx.strokeStyle=node.owner==='red'?'rgba(255,119,119,.62)':'rgba(125,164,255,.62)';ctx.lineWidth=2*(1-progress);ctx.stroke();}}
            drawNodeGlyph(ctx,node,growing,eased,compactEffects);
            if(growing && !node.isRoot && (node.childrenIds?.length||0)>=3) drawFortressAssembly(ctx,node,eased);
            if(nodeAnimation?.type==='structure')drawFortressAssembly(ctx,nodeAnimation.node||node,nodeAnimation.action==='decay'?1-nodeAnimation.progress:nodeAnimation.progress);
            ctx.restore();

            const attachedItem = tacticalSnapshot?.nodeItems?.[node.id];
            const sealed = tacticalSnapshot?.sealedNodes?.[node.id];
            if (attachedItem || sealed || targeting?.targetNodeId === node.id) {
                ctx.save();
                if (attachedItem?.id === 'thorn') {
                    ctx.beginPath();
                    ctx.arc(node.x, node.y, 24, 0, Math.PI * 2);
                    ctx.strokeStyle = '#e8bd68';
                    ctx.lineWidth = 2.4;
                    ctx.stroke();
                    ctx.fillStyle = '#f6d994';
                    ctx.font = '700 12px system-ui,sans-serif';
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillText('✧', node.x + 18, node.y - 18);
                }
                if (sealed) {
                    ctx.beginPath();
                    ctx.arc(node.x, node.y, 28, 0, Math.PI * 2);
                    ctx.strokeStyle = '#b9a0f4';
                    ctx.lineWidth = 2.2;
                    ctx.setLineDash([4, 3]);
                    ctx.stroke();
                    ctx.setLineDash([]);
                }
                if (targeting?.targetNodeId === node.id) {
                    ctx.beginPath();
                    ctx.arc(node.x, node.y, 34, 0, Math.PI * 2);
                    ctx.strokeStyle = '#78e4c5';
                    ctx.lineWidth = 3;
                    ctx.stroke();
                }
                ctx.restore();
            }

            if (node.isFrozen) this._drawFrozenEffect(node,nodeAnimation?.type==='freeze'?nodeAnimation.progress:null,nodeAnimation?.style||'B',compactEffects);
        });
        for(const activeCombat of combatAnimations)if(activeCombat?.type==='combat'&&activeCombat.event)this._drawCombatEffect(activeCombat,compactEffects);
        if (quickState?.prunedNodes?.length || quickState?.unstableEdges?.length) {
            const byId = new Map(alive.map(node => [node.id, node]));
            ctx.save();
            ctx.lineCap = 'round';
            for (const edge of quickState.unstableEdges || []) {
                const parent = byId.get(edge.parentId), child = byId.get(edge.childId);
                if (!parent || !child) continue;
                ctx.beginPath(); ctx.moveTo(parent.x, parent.y); ctx.lineTo(child.x, child.y);
                ctx.strokeStyle = 'rgba(13,18,16,.88)'; ctx.lineWidth = 8; ctx.stroke();
                ctx.beginPath(); ctx.moveTo(parent.x, parent.y); ctx.lineTo(child.x, child.y);
                ctx.strokeStyle = '#e6bd68'; ctx.lineWidth = 2.5; ctx.setLineDash([5, 7]); ctx.stroke(); ctx.setLineDash([]);
            }
            for (const stump of quickState.prunedNodes || []) {
                const node = byId.get(stump.nodeId);
                if (!node) continue;
                const parent = byId.get(stump.parentId);
                if (parent) {
                    ctx.beginPath(); ctx.moveTo(parent.x, parent.y); ctx.lineTo(node.x, node.y);
                    ctx.strokeStyle = 'rgba(13,18,16,.92)'; ctx.lineWidth = 8; ctx.stroke();
                    ctx.beginPath(); ctx.moveTo(parent.x, parent.y); ctx.lineTo(node.x, node.y);
                    ctx.strokeStyle = 'rgba(198,205,190,.48)'; ctx.lineWidth = 2; ctx.setLineDash([2, 8]); ctx.stroke(); ctx.setLineDash([]);
                }
                ctx.beginPath(); ctx.arc(node.x, node.y, 12, .25, Math.PI * 1.75);
                ctx.strokeStyle = '#c3c9bc'; ctx.lineWidth = 2.6; ctx.setLineDash([3, 3]); ctx.stroke(); ctx.setLineDash([]);
                ctx.beginPath(); ctx.moveTo(node.x - 4, node.y - 4); ctx.lineTo(node.x + 4, node.y + 4);
                ctx.strokeStyle = '#c3c9bc'; ctx.lineWidth = 1.8; ctx.stroke();
            }
            if (quickState.rulesetVersion === '1.1' && quickState.extensions?.prune) {
                const hovered = byId.get(hoverNodeId);
                if (hovered && hovered.owner === currentTurn && !hovered.isRoot &&
                    !hovered.isFrozen && hovered.childrenIds.length === 0 && hovered.getDegree() === 1 &&
                    !quickState.prunedNodes.some(item => item.nodeId === hovered.id) &&
                    !quickState.beacons.some(beacon => beacon.areaId === hovered.areaId)) {
                    const linked = new Set();
                    for (const beacon of quickState.beacons.filter(item => item.status === 'linked')) {
                        let cursor = alive.find(node => node.areaId === beacon.areaId && node.owner === beacon.linkedBy);
                        const seen = new Set();
                        while (cursor && !seen.has(cursor.id)) {
                            seen.add(cursor.id); linked.add(cursor.id);
                            if (cursor.isRoot) break;
                            cursor = byId.get(cursor.parentId);
                        }
                    }
                    if (!linked.has(hovered.id)) {
                        ctx.fillStyle = '#c9d5c7';
                        ctx.font = '700 10px ui-monospace,monospace';
                        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
                        ctx.fillText('PRUNE +' + (quickState.phase === 'sudden_death' ? '5' : '4'),
                            hovered.x + 17, hovered.y - 17);
                    }
                }
            }
            ctx.restore();
        }
        ctx.restore();
    }

    _drawCombatEffect(combatState, compactEffects = false) {
        const ctx = this.ctx;
        const event = combatState.event;
        const progress = Math.max(0, Math.min(1, combatState.progress));
        const style = combatState.style || 'B';
        const pulse = style === 'A' ? 0.15 : 0.5 + 0.5 * Math.sin(progress * Math.PI * (style === 'C' ? 7 : 5));
        const byId = new Map(event.allNodes.map(node => [node.id, node]));
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.globalAlpha = style === 'A' ? 0.72 - progress * 0.2 : 0.92 - progress * 0.42;
        ctx.shadowColor = '#ff624f';
        ctx.shadowBlur = compactEffects || style === 'A' ? 0 : (style === 'C' ? 22 + pulse * 18 : 12 + pulse * 10);
        ctx.strokeStyle = '#e84c45';
        ctx.lineWidth = (style === 'A' ? 4 : style === 'C' ? 9 : 7) - progress * 2;
        for (const node of event.affectedNodes) {
            if (node.parentId === null) continue;
            const parent = byId.get(node.parentId);
            if (!parent) continue;
            ctx.beginPath(); ctx.moveTo(parent.x, parent.y); ctx.lineTo(node.x, node.y); ctx.stroke();
        }
        // Travel from affected children toward their real parents. Combat does
        // not create an attacker-to-defender graph edge, so none is fabricated.
        ctx.save();ctx.globalAlpha=Math.max(0,0.9*(1-progress));ctx.fillStyle='#ffe0a1';
        for(const node of event.affectedNodes){if(node.parentId===null)continue;const parent=byId.get(node.parentId);if(!parent)continue;const x=node.x+(parent.x-node.x)*progress;const y=node.y+(parent.y-node.y)*progress;ctx.beginPath();ctx.arc(x,y,style==='A'?3.2:4.2,0,Math.PI*2);ctx.fill();}
        ctx.restore();
        for (const node of event.affectedNodes) {
            const radius=12+progress*(style==='C'?30:22);
            ctx.globalAlpha=Math.max(0,(style==='A'?.38:.62)*(1-progress));
            ctx.beginPath();ctx.arc(node.x,node.y,radius,0,Math.PI*2);ctx.strokeStyle='#ff9b77';ctx.lineWidth=style==='A'?1.5:2.2;ctx.stroke();
            ctx.globalAlpha=style==='A'?.72-progress*.2:.92-progress*.42;
            ctx.beginPath();ctx.arc(node.x,node.y,Math.max(5,15-progress*5),0,Math.PI*2);
            ctx.fillStyle=style==='A'?'rgba(220,65,55,.42)':'rgba(220,65,55,.58)';ctx.fill();ctx.strokeStyle='#fff0e8';ctx.lineWidth=style==='A'?1.5:2;ctx.stroke();
        }
        // The pre-combat snapshot proves this surviving ancestor was a fortress.
        if(event.freezeTarget&&(event.freezeTarget.childrenIds?.length||0)>=3){
            const target=event.freezeTarget;ctx.save();ctx.translate(target.x,target.y);ctx.globalAlpha=Math.max(0,.9*(1-progress));ctx.strokeStyle='#e6bd68';ctx.lineWidth=3;ctx.lineCap='round';
            for(let i=0;i<6;i++){const angle=-Math.PI/2+i*Math.PI/3;ctx.beginPath();ctx.arc(0,0,22,angle+.12,angle+Math.PI/3-.12);ctx.stroke();}
            ctx.restore();
        }
        const drawTarget = (node, color, baseRadius) => {
            if (!node) return;
            ctx.globalAlpha = style === 'A' ? 0.68 : 0.45 + pulse * 0.5;
            ctx.shadowColor = color; ctx.shadowBlur = compactEffects || style === 'A' ? 0 : (style === 'C' ? 28 : 18);
            ctx.beginPath(); ctx.arc(node.x, node.y, baseRadius + pulse * 5, 0, Math.PI * 2);
            ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.stroke();
        };
        drawTarget(event.attacker, '#ffb45d', 19);
        drawTarget(event.defender, '#ff655b', 24);
        if (event.freezeTarget) drawTarget(event.freezeTarget, '#63d9f5', 21);
        ctx.restore();
    }
}
