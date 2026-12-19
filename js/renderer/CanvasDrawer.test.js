import test from 'node:test';
import assert from 'node:assert/strict';
import { CanvasDrawer } from './CanvasDrawer.js';
import { getMapDimensions } from './MapLayout.js';

function createDrawer() {
    const calls = [];
    const styleChanges = [];
    const ctx = new Proxy({}, {
        get(target, property) {
            if (property in target) return target[property];
            if (property === 'calls') return calls;
            if (property === 'createRadialGradient' || property === 'createLinearGradient') {
                return (...args) => {
                    calls.push({ name: property, args });
                    return { addColorStop: (...stopArgs) => calls.push({ name: 'addColorStop', args: stopArgs }) };
                };
            }
            return (...args) => calls.push({ name: property, args });
        },
        set(target, property, value) {
            target[property] = value;
            styleChanges.push({ property, value });
            return true;
        }
    });
    const drawer = Object.create(CanvasDrawer.prototype);
    drawer.canvas = { width: 100, height: 100, getContext: () => ctx };
    drawer.ctx = ctx;
    drawer.mapCanvas = { width: 100, height: 100 };
    drawer.mapCtx = ctx;
    return { drawer, calls, styleChanges };
}

test('frozen nodes receive an ice halo and snowflake badge', () => {
    const { drawer, calls } = createDrawer();
    drawer.renderNodes([{
        id: 1, x: 100, y: 100, owner: 'red',
        parentId: null, isDestroyed: false, isFrozen: true
    }]);
    const arcs = calls.filter(call => call.name === 'arc');
    assert.equal(arcs.length, 3, 'node, frost halo, and snowflake badge circles are drawn');
    assert.ok(calls.some(call => call.name === 'save'));
    assert.ok(calls.some(call => call.name === 'restore'));
    assert.ok(calls.some(call => call.name === 'stroke'));
});

test('unfrozen nodes keep their normal appearance without frost overlays', () => {
    const { drawer, calls } = createDrawer();
    drawer.renderNodes([{
        id: 1, x: 100, y: 100, owner: 'blue',
        parentId: null, isDestroyed: false, isFrozen: false
    }]);
    const arcs = calls.filter(call => call.name === 'arc');
    assert.equal(arcs.length, 1, 'only the normal node circle is drawn');
});

test('each node frame clears stale pixels and restores the cached map before drawing', () => {
    const { drawer, calls } = createDrawer();
    drawer.renderMap([{
        id: 1, vertices: [[0, 0], [80, 0], [80, 80], [0, 80]], center: [40, 40]
    }], 1, null);

    calls.length = 0;
    drawer.renderNodes([{
        id: 1, x: 20, y: 20, owner: 'red',
        parentId: null, isDestroyed: false, isFrozen: false
    }]);
    const firstClear = calls.findIndex(call => call.name === 'clearRect');
    const firstRestore = calls.findIndex(call => call.name === 'drawImage');
    const firstNode = calls.findIndex(call => call.name === 'arc');
    assert.ok(firstClear >= 0 && firstRestore > firstClear && firstNode > firstRestore,
        'the old frame is cleared, map restored, and current nodes drawn in order');

    calls.length = 0;
    drawer.renderNodes([]);
    assert.ok(calls.some(call => call.name === 'clearRect'),
        'the previous frame is cleared even when the new position has no nodes');
    assert.ok(calls.some(call => call.name === 'drawImage'),
        'the static map is restored for every frame');
    assert.equal(calls.some(call => call.name === 'arc'), false,
        'destroyed/absent nodes are not redrawn');
});


test('legal destination areas receive a translucent teal polygon overlay', () => {
    const { drawer, calls, styleChanges } = createDrawer();
    drawer.renderMap([{
        id: 1,
        vertices: [[0, 0], [80, 0], [80, 80], [0, 80]],
        center: [40, 40]
    }], 1, null, [], new Set([1]));

    assert.ok(styleChanges.some(change =>
        change.property === 'fillStyle' &&
        change.value === 'rgba(25, 178, 145, 0.30)'
    ));
    assert.equal(calls.filter(call => call.name === 'fill').length, 3,
        'the floating frame, base area, and legal overlay are composited separately');
});

test('canvas display size fits the available viewport without changing logical resolution', () => {
    const canvas = { width: 1800, height: 1200, style: {} };
    const drawer = Object.create(CanvasDrawer.prototype);
    Object.assign(drawer, { canvas, logicalWidth: 1800, logicalHeight: 1200, zoom: 1, fitSize: null });
    const fit = drawer.fitToContainer({ clientWidth: 1000, clientHeight: 500 });
    assert.equal(fit.width, 750);
    assert.equal(fit.height, 500);
    assert.equal(canvas.width, 1800);
    assert.equal(canvas.height, 1200);
    assert.equal(canvas.style.width, '750px');
    assert.equal(canvas.style.height, '500px');
});

test('manual zoom scales display dimensions while preserving logical canvas dimensions', () => {
    const canvas = { width: 1800, height: 1200, style: {} };
    const drawer = Object.create(CanvasDrawer.prototype);
    Object.assign(drawer, { canvas, logicalWidth: 1800, logicalHeight: 1200, zoom: 1, fitSize: null });
    drawer.fitToContainer({ clientWidth: 1000, clientHeight: 500 });
    drawer.setZoom(1.2);
    assert.equal(canvas.style.width, '900px');
    assert.equal(canvas.style.height, '600px');
    assert.equal(canvas.width, 1800);
    assert.equal(canvas.height, 1200);
});

test('zoom is clamped to the supported range', () => {
    const drawer = Object.create(CanvasDrawer.prototype);
    Object.assign(drawer, { canvas: { style: {} }, zoom: 1, fitSize: null });
    assert.equal(drawer.setZoom(0.1), 0.5);
    assert.equal(drawer.setZoom(3), 2);
    assert.throws(() => drawer.setZoom(NaN), TypeError);
});


function createViewportDrawer() {
    const drawer = Object.create(CanvasDrawer.prototype);
    const classes = new Set();
    const canvas = {
        width: 1800, height: 1200, style: {},
        classList: { toggle(name, enabled) { enabled ? classes.add(name) : classes.delete(name); } },
        getBoundingClientRect() { return { left: 100, top: 50, width: 900, height: 600 }; }
    };
    Object.assign(drawer, {
        canvas, logicalWidth: 1800, logicalHeight: 1200, zoom: 1,
        fitSize: null, container: null, offsetX: 0, offsetY: 0, mode: 'locked'
    });
    return { drawer, canvas, classes };
}

test('viewport pan is bounded and reflected in the canvas transform', () => {
    const { drawer, canvas } = createViewportDrawer();
    drawer.fitToContainer({ clientWidth: 1000, clientHeight: 500 });
    drawer.setZoom(2);
    const pan = drawer.setPan(10000, -10000);
    assert.deepEqual(pan, { x: 322, y: -322 });
    assert.equal(canvas.style.transform, 'translate(calc(-50% + 322px), calc(-50% + -322px))');
    assert.equal(canvas.style.position, 'absolute');
    assert.equal(canvas.style.left, '50%');
    assert.equal(canvas.style.top, '50%');
    assert.equal(canvas.style.margin, '0');
});

test('resetViewport restores default zoom and centered position', () => {
    const { drawer, canvas } = createViewportDrawer();
    drawer.fitToContainer({ clientWidth: 1000, clientHeight: 500 });
    drawer.setZoom(1.6);
    drawer.setPan(100, -80);
    drawer.resetViewport();
    assert.equal(drawer.zoom, 1);
    assert.equal(drawer.offsetX, 0);
    assert.equal(drawer.offsetY, 0);
    assert.equal(canvas.style.transform, 'translate(calc(-50% + 0px), calc(-50% + 0px))');
});

test('screen coordinates map back to the unchanged logical canvas coordinates', () => {
    const { drawer } = createViewportDrawer();
    const point = drawer.getLogicalPoint(550, 350);
    assert.deepEqual(point, { x: 900, y: 600 });
});

test('viewport mode toggles the pan cursor state without changing game data', () => {
    const { drawer, classes } = createViewportDrawer();
    assert.equal(drawer.isLocked, true);
    drawer.setMode('unlocked');
    assert.equal(drawer.isLocked, false);
    assert.ok(classes.has('is-pan-mode'));
    drawer.setMode('locked');
    assert.equal(drawer.isLocked, true);
    assert.ok(!classes.has('is-pan-mode'));
    assert.throws(() => drawer.setMode('dragging'), TypeError);
});

test('resizing the viewport recalculates fit while preserving the current zoom level', () => {
    const { drawer, canvas } = createViewportDrawer();
    drawer.fitToContainer({ clientWidth: 1000, clientHeight: 500 });
    drawer.setZoom(1.2);
    drawer.fitToContainer({ clientWidth: 800, clientHeight: 600 });
    assert.equal(drawer.zoom, 1.2);
    assert.equal(canvas.style.width, '960px');
    assert.equal(canvas.style.height, '640px');
});


test('AI target areas receive a distinct amber overlay and border', () => {
    const { drawer, calls, styleChanges } = createDrawer();
    drawer.renderMap([{
        id: 7,
        vertices: [[0, 0], [80, 0], [80, 80], [0, 80]],
        center: [40, 40]
    }], null, null, [], new Set(), null, 7);

    assert.ok(styleChanges.some(change =>
        change.property === 'fillStyle' &&
        change.value === 'rgba(236, 174, 65, 0.28)'
    ));
    assert.ok(styleChanges.some(change =>
        change.property === 'strokeStyle' && change.value === '#e6b85c'
    ));
    assert.equal(calls.filter(call => call.name === 'fill').length, 3,
        'the floating frame, normal area fill, and AI target overlay are composited separately');
});


test('map renderer creates an organic floating frame and an inset logical surface',()=>{
    const {drawer,calls}=createDrawer();
    drawer.renderMap([{id:1,vertices:[[0,0],[1800,0],[1800,1200],[0,1200]],center:[900,600]}]);
    assert.ok(calls.some(call=>call.name==='translate'&&call.args[0]===76&&call.args[1]===66));
    assert.ok(calls.some(call=>call.name==='scale'));
    assert.ok(calls.some(call=>call.name==='bezierCurveTo'));
});

test('pointer positions outside the rendered logical surface are rejected',()=>{
    const drawer=Object.create(CanvasDrawer.prototype);
    Object.assign(drawer,{canvas:{getBoundingClientRect:()=>({left:100,top:50,width:900,height:600})},logicalWidth:1800,logicalHeight:1200});
    assert.equal(drawer.getLogicalPoint(110,60),null);
});

test('pointer positions inside the inset surface map to original logical coordinates',()=>{
    const drawer=Object.create(CanvasDrawer.prototype);
    Object.assign(drawer,{canvas:{getBoundingClientRect:()=>({left:100,top:50,width:900,height:600})},logicalWidth:1800,logicalHeight:1200});
    const point=drawer.getLogicalPoint(550,350);
    assert.ok(Math.abs(point.x-900)<1e-9);
    assert.ok(Math.abs(point.y-600)<1e-9);
});

test('combat presentation draws a directional pulse and fortress degradation cue on existing graph edges',()=>{const {drawer,calls}=createDrawer();drawer.renderNodes([{id:1,x:100,y:100,owner:'red',parentId:null,isRoot:true,childrenIds:[2,3,4]},{id:2,x:140,y:100,owner:'red',parentId:1,childrenIds:[]}],null,[],{},null,{type:'combat',progress:.5,event:{allNodes:[{id:1,x:100,y:100,parentId:null,childrenIds:[2,3,4]},{id:2,x:140,y:100,parentId:1,childrenIds:[]}],affectedNodes:[{id:2,x:140,y:100,parentId:1}],attacker:{id:2,x:140,y:100},defender:{id:2,x:140,y:100},freezeTarget:{id:1,x:100,y:100,childrenIds:[2,3,4]}}});assert.ok(calls.some(call=>call.name==='arc'));assert.ok(calls.some(call=>call.name==='fill'));});
test('fortress growth renders a segmented assembly cue',()=>{const {drawer,calls}=createDrawer();drawer.renderNodes([{id:1,x:100,y:100,owner:'red',parentId:2,isRoot:false,childrenIds:[3,4,5]},{id:2,x:60,y:100,owner:'red',parentId:null,isRoot:true,childrenIds:[1]}],null,[],{}, {type:'growth',nodeId:1,progress:.5,style:'B'});assert.ok(calls.filter(call=>call.name==='arc').length>=6);});


test('organic map mask clips Voronoi surface before applying the inset map transform',()=>{
    const {drawer,calls}=createDrawer();
    drawer.renderMap([{id:1,vertices:[[0,0],[1800,0],[1800,1200],[0,1200]],center:[900,600]}]);
    const clipIndex=calls.findIndex(call=>call.name==='clip');
    const transformIndex=calls.findIndex(call=>call.name==='translate'&&call.args[0]===76&&call.args[1]===66);
    assert.ok(clipIndex>=0,'organic boundary is applied as a Canvas clip');
    assert.ok(transformIndex>clipIndex,'clipping is established before the logical map transform');
});

test('organic map mask also clips nodes and graph edges',()=>{
    const {drawer,calls}=createDrawer();
    drawer.renderNodes([{id:1,x:900,y:600,owner:'red',parentId:null,isRoot:true,childrenIds:[],isDestroyed:false}]);
    const clipIndex=calls.findIndex(call=>call.name==='clip');
    const transformIndex=calls.findIndex(call=>call.name==='translate'&&call.args[0]===76&&call.args[1]===66);
    assert.ok(clipIndex>=0);
    assert.ok(transformIndex>clipIndex);
});

test('pointer hit testing rejects points outside the organic perimeter',()=>{
    const drawer=Object.create(CanvasDrawer.prototype);
    const pathCalls=[];
    const mapCtx={
        beginPath(){pathCalls.push('beginPath');},
        moveTo(){},bezierCurveTo(){},lineTo(){},closePath(){},
        isPointInPath(x,y){pathCalls.push([x,y]);return false;}
    };
    Object.assign(drawer,{
        canvas:{getBoundingClientRect:()=>({left:0,top:0,width:1800,height:1200})},
        logicalWidth:1800,logicalHeight:1200,mapCtx
    });
    assert.equal(drawer.getLogicalPoint(100,100),null);
    assert.ok(pathCalls.some(call=>Array.isArray(call)&&call[0]===100&&call[1]===100));
});

test('adaptive world dimensions keep the base ratio and scale with region count', () => {
    assert.deepEqual(getMapDimensions(20), { width: 1138, height: 759 });
    assert.deepEqual(getMapDimensions(30), { width: 1394, height: 930 });
    assert.deepEqual(getMapDimensions(50), { width: 1800, height: 1200 });
    assert.deepEqual(getMapDimensions(75), { width: 2205, height: 1470 });
    assert.deepEqual(getMapDimensions(100), { width: 2546, height: 1697 });
    for (const invalid of [0, -1, 1.5, NaN, Infinity, undefined]) assert.throws(() => getMapDimensions(invalid), TypeError);
});

test('large maps keep baseline scale by default and fit only on explicit request', () => {
    const { drawer, canvas } = createViewportDrawer();
    drawer.mapCanvas = { width: 1800, height: 1200 };
    const dimensions = getMapDimensions(100);
    drawer.setWorldSize(dimensions.width, dimensions.height, 100);
    drawer.fitToContainer({ clientWidth: 1000, clientHeight: 500 });
    assert.ok(parseInt(canvas.style.width, 10) > 750);
    assert.ok(parseInt(canvas.style.height, 10) > 500);
    drawer.fitMapToContainer({ clientWidth: 1000, clientHeight: 500 });
    assert.equal(canvas.style.width, '750px');
    assert.ok(Math.abs(parseInt(canvas.style.height, 10) - 500) <= 1);
    drawer.resetViewport();
    assert.ok(parseInt(canvas.style.width, 10) > 750);
});

test('smaller maps retain approximately the baseline display size', () => {
    const { drawer, canvas } = createViewportDrawer();
    const dimensions = getMapDimensions(20);
    drawer.setWorldSize(dimensions.width, dimensions.height, 20);
    drawer.fitToContainer({ clientWidth: 1000, clientHeight: 500 });
    assert.ok(Math.abs(parseInt(canvas.style.width, 10) - 750) <= 1);
    assert.equal(canvas.style.height, '500px');
});

test('resizing after a manual pan preserves the viewport offset', () => {
    const { drawer } = createViewportDrawer();
    const dimensions = getMapDimensions(100);
    drawer.setWorldSize(dimensions.width, dimensions.height, 100);
    drawer.fitToContainer({ clientWidth: 1000, clientHeight: 500 });
    drawer.setPan(80, -40);
    drawer.fitToContainer({ clientWidth: 900, clientHeight: 480 });
    assert.equal(drawer.offsetX, 80);
    assert.equal(drawer.offsetY, -40);
});
