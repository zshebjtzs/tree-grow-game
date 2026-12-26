import test from 'node:test';
import assert from 'node:assert/strict';
import { LobbyInteraction } from '../js/presentation/lobby/LobbyInteraction.js';
import { LobbyLayout } from '../js/presentation/lobby/LobbyLayout.js';
import { LobbyTopologyModel } from '../js/presentation/lobby/LobbyTopologyModel.js';

class FakeCanvas extends EventTarget {
  constructor(width, height) {
    super();
    this.style = {};
    this.width = width;
    this.height = height;
  }
  getBoundingClientRect() { return { left: 0, top: 0, width: this.width, height: this.height }; }
}
function pointer(type, point, extra = {}) {
  return Object.assign(new Event(type), { clientX: point.x, clientY: point.y, button: 0, pointerType: 'mouse', ...extra });
}

test('drag preview is transient presentation state and never mutates topology', () => {
  const previousWindow = globalThis.window;
  const windowTarget = new EventTarget();
  globalThis.window = windowTarget;
  const model = new LobbyTopologyModel();
  const nodes = model.nodes;
  const edges = model.edges;
  const layout = new LobbyLayout(1440, 900);
  const canvas = new FakeCanvas(1440, 900);
  const interaction = new LobbyInteraction(canvas, model, () => {}, layout);
  try {
    const start = layout.point(model.nodes[0]);
    const end = layout.point(model.nodes[1]);
    canvas.dispatchEvent(pointer('pointerdown', start));
    assert.equal(interaction.getState().dragging, true);
    canvas.dispatchEvent(pointer('pointermove', end));
    windowTarget.dispatchEvent(pointer('pointerup', end));
    const preview = interaction.getState().preview;
    assert.equal(interaction.getState().dragging, false);
    assert.equal(preview.from, 0);
    assert.ok(preview.expiresAt > performance.now());
    assert.equal(model.nodes, nodes);
    assert.equal(model.edges, edges);
  } finally {
    interaction.dispose();
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test('touch tap creates a transient preview without entering drag state',()=>{const previousWindow=globalThis.window;globalThis.window=new EventTarget();const model=new LobbyTopologyModel(),layout=new LobbyLayout(390,844),canvas=new FakeCanvas(390,844),interaction=new LobbyInteraction(canvas,model,()=>{},layout);try{const p=layout.point(model.nodes[0]);canvas.dispatchEvent(pointer('pointerdown',p,{pointerType:'touch'}));assert.equal(interaction.getState().dragging,false);assert.equal(interaction.getState().preview.from,0);assert.ok(interaction.getState().preview.expiresAt>performance.now());}finally{interaction.dispose();if(previousWindow===undefined)delete globalThis.window;else globalThis.window=previousWindow;}});

test('pointer cancellation clears an unfinished drag without creating a branch', () => {
  const previousWindow = globalThis.window;
  const windowTarget = new EventTarget();
  globalThis.window = windowTarget;
  const model = new LobbyTopologyModel();
  const layout = new LobbyLayout(390, 844);
  const canvas = new FakeCanvas(390, 844);
  const interaction = new LobbyInteraction(canvas, model, () => {}, layout);
  try {
    canvas.dispatchEvent(pointer('pointerdown', layout.point(model.nodes[0])));
    windowTarget.dispatchEvent(new Event('pointercancel'));
    assert.equal(interaction.getState().dragging, false);
    assert.equal(interaction.getState().preview, null);
  } finally {
    interaction.dispose();
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});
