import test from 'node:test';
import assert from 'node:assert/strict';
import { createRandom, createRandomSeed, normalizeSeed, normalizeSeedFromDecimalString, MAX_SEED } from '../js/core/SeededRandom.js';

test('the same seed produces the same pseudo-random sequence', () => {
    const first = createRandom(123456789);
    const second = createRandom(123456789);
    assert.deepEqual(Array.from({ length: 20 }, first), Array.from({ length: 20 }, second));
});

test('different seeds produce different sequences', () => {
    const first = createRandom(123);
    const second = createRandom(456);
    assert.notDeepEqual(Array.from({ length: 8 }, first), Array.from({ length: 8 }, second));
});

test('seed zero and the maximum unsigned 32-bit seed are valid', () => {
    assert.equal(normalizeSeed(0), 0);
    assert.equal(normalizeSeed(MAX_SEED), MAX_SEED);
    assert.throws(() => normalizeSeed(-1), TypeError);
    assert.throws(() => normalizeSeed(MAX_SEED + 1), TypeError);
    assert.throws(() => normalizeSeed(1.5), TypeError);
});

test('generated seeds are valid unsigned 32-bit integers', () => {
    const seed = createRandomSeed();
    assert.ok(Number.isInteger(seed));
    assert.ok(seed >= 0 && seed <= MAX_SEED);
});

test('decimal text seeds wrap modulo 2^32 without Number precision loss', () => {
    assert.equal(normalizeSeedFromDecimalString('0'), 0);
    assert.equal(normalizeSeedFromDecimalString('4294967295'), MAX_SEED);
    assert.equal(normalizeSeedFromDecimalString('4294967296'), 0);
    assert.equal(normalizeSeedFromDecimalString('4294967297'), 1);
    assert.equal(normalizeSeedFromDecimalString('00000000000000000042'), 42);

    const hugeSeed = '123456789012345678901234567890123456789012345678901234567890';
    const expected = Number(BigInt(hugeSeed) % 4294967296n);
    assert.equal(normalizeSeedFromDecimalString(hugeSeed), expected);

    const thousandsOfDigits = '9876543210'.repeat(500);
    assert.equal(
        normalizeSeedFromDecimalString(thousandsOfDigits),
        Number(BigInt(thousandsOfDigits) % 4294967296n)
    );
});

test('decimal text seeds reject non-integer and signed input', () => {
    for (const value of ['', '-1', '+1', '1.5', '1e10', '12 3', '１２３']) {
        assert.throws(() => normalizeSeedFromDecimalString(value), TypeError, value);
    }
});
