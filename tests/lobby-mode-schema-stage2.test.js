import test from 'node:test';
import assert from 'node:assert/strict';
import { getLobbyModeSchema, AI_LEVELS } from '../js/presentation/lobby/LobbyModeSchemas.js';
test('map and clock groups are advanced while player controls remain primary',()=>{const s=getLobbyModeSchema({id:'classic',name:'经典模式',capabilities:{clock:true},difficultyLevels:AI_LEVELS});assert.equal(s.groups.find(g=>g.id==='players').advanced,undefined);assert.equal(s.groups.find(g=>g.id==='map').advanced,true);assert.equal(s.groups.find(g=>g.id==='clock').advanced,true);});
test('AI levels preserve the actual supported search depths',()=>assert.deepEqual(AI_LEVELS.map(x=>x.depth),[1,2,4,5,9,10]));