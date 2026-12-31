import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveMatchWorkspaceView } from '../js/app/MatchWorkspaceViewModel.js';

function fixture() {
    const nodes = [
        { id: 1, owner: 'red', isRoot: true, parentId: null, childrenIds: [2], areaId: 3, isFrozen: false },
        { id: 2, owner: 'red', isRoot: false, parentId: 1, childrenIds: [3], areaId: 4, isFrozen: true },
        { id: 3, owner: 'blue', isRoot: false, parentId: 2, childrenIds: [], areaId: 5, isFrozen: false }
    ];
    return { getAliveNodes: () => nodes };
}

test('workspace view derives focused node and only live parent/child adjacency', () => {
    const view = deriveMatchWorkspaceView({ gameState: fixture(), hoverNodeId: 2 });
    assert.equal(view.focusedNode.id, 2);
    assert.deepEqual(view.adjacent.map(node => node.id), [1, 3]);
    assert.equal(view.selected, false);
});

test('explicit selection takes precedence over hover and computes faction/root counts', () => {
    const view = deriveMatchWorkspaceView({
        gameState: fixture(), selectedNodeId: 3, hoverNodeId: 1, currentTurn: 'blue'
    });
    assert.equal(view.focusedNode.id, 3);
    assert.equal(view.selected, true);
    assert.deepEqual(view.counts, { red: 2, blue: 1 });
    assert.deepEqual(view.roots, { red: 1, blue: 0 });
});

test('recent action projection uses only existing node identifiers and is newest-first', () => {
    const view = deriveMatchWorkspaceView({
        gameState: fixture(),
        actions: [
            { id: 1, sequence: 1, side: 'red', action: { type: 'grow', parentNodeId: 2 } },
            { id: 2, sequence: 2, side: 'blue', action: { type: 'attack', targetNodeId: 99 } }
        ]
    });
    assert.equal(view.recentActions[0].id, 2);
    assert.equal(view.recentActions[0].nodeId, null);
    assert.equal(view.recentActions[1].nodeId, 2);
});

test('workspace view preserves factual combat batch outcome and affected node snapshots', () => {
    const view = deriveMatchWorkspaceView({
        gameState: fixture(),
        combatEvent: {
            outcome: 'branch-cut',
            attacker: { id: 1 },
            defender: { id: 2 },
            affectedNodes: [{ id: 2 }, { id: 99 }]
        }
    });
    assert.equal(view.combatBatch.outcome, 'branch-cut');
    assert.equal(view.combatBatch.attacker, 1);
    assert.deepEqual(view.combatBatch.affectedNodes.map(node => node.id), [2, 99]);
});
