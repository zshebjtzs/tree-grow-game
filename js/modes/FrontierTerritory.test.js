import test from 'node:test';
import assert from 'node:assert/strict';
import {
    generateFrontierTerritories,
    getFrontierTerritoryOwner
} from './FrontierTerritory.js';

function createPathMap(count) {
    return {
        areas: Array.from({ length: count }, (_, index) => ({ id: index + 1 })),
        adjacency: Object.fromEntries(Array.from({ length: count }, (_, index) => [
            index + 1,
            [index, index + 2].filter(id => id >= 1 && id <= count)
        ]))
    };
}

test('Frontier territory partition is deterministic, balanced, and keeps both bases', () => {
    const map = createPathMap(20);
    const first = generateFrontierTerritories({
        ...map, redBaseId: 1, blueBaseId: 20
    });
    const second = generateFrontierTerritories({
        ...map, redBaseId: 1, blueBaseId: 20
    });

    assert.deepEqual(first, second);
    assert.equal(first.redTerritory.length, 3);
    assert.equal(first.blueTerritory.length, 3);
    assert.equal(first.neutralAreaIds.length, 14);
    assert.ok(first.redTerritory.includes(1));
    assert.ok(first.blueTerritory.includes(20));
    assert.equal(first.ownerByArea[1], 'red');
    assert.equal(first.ownerByArea[20], 'blue');
    assert.equal(first.centralAreaId, 10);
    assert.equal(first.centralValue, 2);
    assert.equal(getFrontierTerritoryOwner(first, first.centralAreaId), 'neutral');
});

test('Frontier exclusive territories are connected to their respective bases', () => {
    const map = createPathMap(40);
    const result = generateFrontierTerritories({
        ...map, redBaseId: 2, blueBaseId: 39
    });
    const checkConnected = (start, territory) => {
        const allowed = new Set(territory);
        const visited = new Set([start]);
        const queue = [start];
        for (let head = 0; head < queue.length; head++) {
            for (const neighbor of map.adjacency[queue[head]]) {
                if (allowed.has(neighbor) && !visited.has(neighbor)) {
                    visited.add(neighbor);
                    queue.push(neighbor);
                }
            }
        }
        assert.equal(visited.size, territory.length);
    };
    assert.equal(result.redTerritory.length, 6);
    assert.equal(result.blueTerritory.length, 6);
    checkConnected(2, result.redTerritory);
    checkConnected(39, result.blueTerritory);
});

test('Frontier central value scales with map area count', () => {
    for (const [count, expected] of [[20, 2], [30, 2], [50, 3], [70, 3], [100, 4]]) {
        const map = createPathMap(count);
        const result = generateFrontierTerritories({
            ...map, redBaseId: 1, blueBaseId: count
        });
        assert.equal(result.centralValue, expected);
        assert.equal(result.redTerritory.length, Math.max(1, Math.round(count * 0.15)));
        assert.equal(result.blueTerritory.length, Math.max(1, Math.round(count * 0.15)));
    }
});

test('Frontier territory generation rejects invalid bases and disconnected maps', () => {
    const map = createPathMap(20);
    assert.throws(() => generateFrontierTerritories({
        ...map, redBaseId: 1, blueBaseId: 1
    }), /distinct base/);
    assert.throws(() => generateFrontierTerritories({
        ...map, redBaseId: 1, blueBaseId: 21
    }), /does not exist/);
    const disconnected = {
        areas: map.areas,
        adjacency: { ...map.adjacency, 10: [], 11: [] }
    };
    assert.throws(() => generateFrontierTerritories({
        ...disconnected, redBaseId: 1, blueBaseId: 20
    }), /connected map/);
});
