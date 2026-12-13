import test from 'node:test';
import assert from 'node:assert/strict';
import { ANIMATION_STYLES, getAnimationStyleProfile, getStyledAnimationDurationMs, normalizeAnimationStyle } from '../js/presentation/AnimationStyle.js';
test('strategy presentation is the default profile and preserves base timing',()=>{assert.equal(normalizeAnimationStyle('B'),'B');assert.equal(getStyledAnimationDurationMs(280,'B'),280);assert.equal(getAnimationStyleProfile('B').label,'策略表现型');});
test('minimal and immersive styles change visual duration intensity',()=>{assert.equal(getStyledAnimationDurationMs(280,'A'),getStyledAnimationDurationMs(280,'B'));assert.equal(getStyledAnimationDurationMs(280,'C'),getStyledAnimationDurationMs(280,'B'));assert.ok(getAnimationStyleProfile('A').growthGlow<getAnimationStyleProfile('B').growthGlow);assert.ok(getAnimationStyleProfile('C').combatGlow>getAnimationStyleProfile('B').combatGlow);assert.equal(ANIMATION_STYLES.A.terminalDurationMs,340);assert.equal(ANIMATION_STYLES.C.terminalDurationMs,340);});
test('invalid styles and durations are rejected',()=>{assert.throws(()=>normalizeAnimationStyle('D'));assert.throws(()=>getStyledAnimationDurationMs(-1,'B'));});
