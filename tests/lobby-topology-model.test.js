import test from 'node:test';
import assert from 'node:assert/strict';
import {LobbyTopologyModel} from '../js/presentation/lobby/LobbyTopologyModel.js';
test('lobby topology is bounded, stable and presentation-only data',()=>{const m=new LobbyTopologyModel();assert.equal(m.nodes.length,22);assert.equal(m.edges.length,25);assert.ok(m.nodes.every(n=>n.x>=0&&n.x<=1&&n.y>=0&&n.y<=1));assert.ok(m.edges.every(e=>m.nodes[e.from]&&m.nodes[e.to]));assert.deepEqual(m.getStats(),{nodeCount:22,edgeCount:25,turn:1,phase:'seed'});});
test('topology phases advance deterministically without rebuilding nodes',()=>{const m=new LobbyTopologyModel(),nodes=m.nodes;m.update(3000);assert.equal(m.phase,'grow');m.update(6500);assert.equal(m.phase,'contest');m.update(6000);assert.equal(m.phase,'prune');m.update(5000);assert.equal(m.phase,'reset');m.update(1800);assert.equal(m.phase,'seed');assert.equal(m.nodes,nodes);assert.equal(m.turn,2);});
test('invalid and non-positive frame deltas do not mutate the model',()=>{const m=new LobbyTopologyModel();m.update(NaN);m.update(-1);m.update(0);assert.equal(m.phase,'seed');assert.equal(m.turn,1);});
