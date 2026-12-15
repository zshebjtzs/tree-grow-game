import test from 'node:test';
import assert from 'node:assert/strict';
import { createTutorialScenario } from '../js/tutorial/TutorialScenarioFactory.js';
import { TutorialSession } from '../js/tutorial/TutorialSession.js';
import { buildScenario } from '../js/tutorial/TutorialController.js';

test('tutorial runtime exposes read-only state queries through its Ruleset', () => {
    const runtime = createTutorialScenario(buildScenario('combat', 'ruleset-query'));
    const roots = runtime.ruleset.getPlayerRootNodes(runtime.game, 'red');
    const nodes = runtime.ruleset.getAliveNodes(runtime.game);
    const root = runtime.ruleset.getNode(runtime.game, roots[0].id);

    assert.equal(runtime.ruleset.getCurrentTurn(runtime.game), 'red');
    assert.equal(runtime.ruleset.isGameOver(runtime.game), false);
    assert.ok(Object.isFrozen(nodes));
    assert.ok(Object.isFrozen(root));
    assert.ok(Object.isFrozen(root.childrenIds));
    assert.equal(root.owner, 'red');
    assert.equal(roots.length, 1);

    const legalAreas = runtime.ruleset.getLegalGrowthAreas(
        runtime.game,
        root,
        runtime.mapAreas.map(area => area.id),
        { ownBaseId: runtime.redBaseId, enemyBaseId: runtime.blueBaseId }
    );
    assert.ok(legalAreas.length > 0);
    assert.equal(runtime.ruleset.canGrow(runtime.game, root, legalAreas[0], {
        ownBaseId: runtime.redBaseId,
        enemyBaseId: runtime.blueBaseId
    }).allowed, true);
});

test('presentation snapshot is immutable and contains only the UI-facing state projection', () => {
    const runtime = createTutorialScenario(buildScenario('practice', 'ruleset-presentation'));
    const root = runtime.ruleset.getPlayerRootNodes(runtime.game, 'red')[0];
    const view = runtime.ruleset.getPresentationSnapshot(runtime.game, root.id);

    assert.equal(view.currentTurn, 'red');
    assert.equal(view.isGameOver, false);
    assert.equal(view.aliveNodeCounts.red, 1);
    assert.equal(view.aliveNodeCounts.blue, 1);
    assert.equal(view.rootCounts.red, 1);
    assert.equal(view.rootCounts.blue, 1);
    assert.equal(view.selectedNode.id, root.id);
    assert.ok(Object.isFrozen(view));
    assert.ok(Object.isFrozen(view.aliveNodes));
    assert.ok(Object.isFrozen(view.aliveNodeCounts));
    assert.ok(Object.isFrozen(view.rootCounts));
    assert.ok(Object.isFrozen(view.selectedNode));
});

test('tutorial Ruleset owns AI input projection rather than exposing RuleEngine internals', () => {
    const runtime = createTutorialScenario(buildScenario('practice', 'ruleset-ai-input'));
    const request = runtime.ruleset.createAIRequestData(runtime.game, runtime.mapAreas, {
        redBaseId: runtime.redBaseId,
        blueBaseId: runtime.blueBaseId
    });

    assert.ok(request.gameStateData);
    assert.ok(request.adjacency && typeof request.adjacency === 'object');
    assert.equal(Array.isArray(request.adjacency), false);
    assert.equal(request.areaCenters.length, runtime.mapAreas.length);
    assert.equal(request.redBaseId, runtime.redBaseId);
    assert.equal(request.blueBaseId, runtime.blueBaseId);
    assert.equal('ruleEngine' in runtime, false);
});

test('tutorial Ruleset resolves a base invasion and marks the state terminal', () => {
    const scenario = buildScenario('attack', 'ruleset-base-victory');
    const session = new TutorialSession(scenario);
    const result = session.performGrowth({
        parentNodeId: session.runtime.ruleset.getPlayerRootNodes(session.runtime.game, 'red')[0].id,
        targetAreaId: scenario.blueBaseId,
        owner: 'red'
    });

    assert.equal(result.ok, true);
    const outcome = session.runtime.ruleset.resolveTutorialAction(
        session.runtime.game,
        result,
        'red',
        { ownBaseId: scenario.redBaseId, enemyBaseId: scenario.blueBaseId }
    );

    assert.equal(outcome.ended, true);
    assert.equal(outcome.winner, 'red');
    assert.equal(outcome.reason, 'enemy_base_reached');
    assert.equal(session.runtime.ruleset.isGameOver(session.runtime.game), true);
});

test('tutorial Ruleset resolves combat effects and reports the mutation', () => {
    const scenario = buildScenario('combat', 'ruleset-combat');
    const session = new TutorialSession(scenario);
    const runtime = session.runtime;
    const targetAreaId = runtime.ruleset.adjacency[runtime.redBaseId].find(id =>
        runtime.ruleset.getAliveNodes(runtime.game).some(node =>
            node.owner === 'blue' && node.areaId === id
        )
    );
    const root = runtime.ruleset.getPlayerRootNodes(runtime.game, 'red')[0];
    const result = session.performGrowth({
        parentNodeId: root.id,
        targetAreaId,
        owner: 'red'
    });

    assert.equal(result.ok, true);
    const outcome = runtime.ruleset.resolveTutorialAction(runtime.game, result, 'red', {
        ownBaseId: runtime.redBaseId,
        enemyBaseId: runtime.blueBaseId
    });
    assert.ok(outcome.combat);
    assert.ok(outcome.mutation);
    assert.equal(outcome.ended, false);
});
