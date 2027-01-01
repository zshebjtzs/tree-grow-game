import test from 'node:test';
import assert from 'node:assert/strict';
import { createComparisonBarData } from '../js/app/ResultComparisonBar.js';

test('higher metrics use the true shared-track ratio', () => {
    assert.ok(Math.abs(createComparisonBarData(25, 17).redShare - 25 / 42) < 1e-12);
    assert.ok(Math.abs(createComparisonBarData(49, 26).redShare - 49 / 75) < 1e-12);
    assert.equal(createComparisonBarData(9, 3).redShare, 0.75);
    assert.equal(createComparisonBarData(3, 0, { polarity: 'higher' }).redShare, 1);
    assert.equal(createComparisonBarData(3, 0, { polarity: 'higher' }).blueShare, 0);
    assert.equal(createComparisonBarData(3, 0, { polarity: 'higher' }).redShare, 1);
    assert.equal(createComparisonBarData(0, 3, { polarity: 'lower' }).redShare, 1);
    assert.equal(createComparisonBarData(0, 3, { polarity: 'lower' }).blueShare, 0);
    assert.equal(createComparisonBarData(4, 4).redShare, 0.5);
    assert.equal(createComparisonBarData(100, 100).blueShare, 0.5);
});

test('lower metrics invert advantage while preserving raw values', () => {
    const result = createComparisonBarData(0, 3, { polarity: 'lower', unit: 1 });
    assert.equal(result.redValue, 0);
    assert.equal(result.blueValue, 3);
    assert.equal(result.redShare, 1);
    assert.equal(result.blueShare, 0);
    assert.equal(createComparisonBarData(1, 3, { polarity: 'lower' }).redShare, 0.75);
    assert.equal(createComparisonBarData(3, 1, { polarity: 'lower' }).redShare, 0.25);
    assert.equal(createComparisonBarData(2, 2, { polarity: 'lower' }).redShare, 0.5);
    assert.equal(createComparisonBarData(0, 0, { polarity: 'lower' }).state, 'neutral');
});

test('neutral metrics show raw distribution without advantage semantics', () => {
    const result = createComparisonBarData(22, 17, { polarity: 'neutral' });
    assert.ok(Math.abs(result.redShare - 22 / 39) < 1e-12);
    assert.match(result.tooltip('攻击次数'), /仅表示活跃程度/);
    assert.match(result.ariaLabel('攻击次数'), /不评价优劣/);
});

test('zero sides, small ratios and invalid inputs are handled without falsifying data', () => {
    assert.equal(createComparisonBarData(0, 5).redShare, 0);
    assert.equal(createComparisonBarData(5, 0).redShare, 1);
    const tiny = createComparisonBarData(1, 999999);
    assert.equal(tiny.redShare, 1 / 1000000);
    assert.equal(createComparisonBarData(-1, 3).state, 'neutral');
    assert.equal(createComparisonBarData(Number.NaN, 3).state, 'neutral');
});

test('unknown polarity and invalid units are rejected', () => {
    assert.throws(() => createComparisonBarData(1, 2, { polarity: 'sideways' }), RangeError);
    assert.throws(() => createComparisonBarData(1, 2, { polarity: 'lower', unit: 0 }), RangeError);
});
