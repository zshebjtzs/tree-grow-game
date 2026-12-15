import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('tutorial controller delegates state queries and rule execution to its Ruleset', async () => {
    const source = await read('../js/tutorial/TutorialController.js');
    const controller = source.slice(source.indexOf('export class TutorialController'));
    assert.doesNotMatch(controller, /runtime\\.ruleEngine/);
    assert.doesNotMatch(controller, /from ['"]\\.\\.\\/game\\/(?:RuleEngine|CombatResolver)\\.js['"]/);
    assert.doesNotMatch(controller, /runtime\\.game\\.(?:currentTurn|isGameOver|getAliveNodes|getNode|getPlayerRootNodes|switchTurn|deleteNodes)/);
    assert.match(controller, /runtime\\.ruleset\\.resolveTutorialAction/);
    assert.match(controller, /runtime\\.ruleset\\.advanceTurn/);
});

test('tutorial session and AI controller do not depend on RuleEngine internals', async () => {
    const session = await read('../js/tutorial/TutorialSession.js');
    const ai = await read('../js/tutorial/TutorialAIController.js');
    assert.doesNotMatch(session, /ruleEngine|GrowthActionService/);
    assert.doesNotMatch(ai, /ruleEngine/);
    assert.match(session, /runtime\\.ruleset\\.executeGrowthAction/);
    assert.match(ai, /runtime\\.ruleset\\.createAIRequestData/);
});

test('tutorial side and base identities are supplied by scenario metadata', async () => {
    const factory = await read('../js/tutorial/TutorialScenarioFactory.js');
    const lesson = await read('../js/tutorial/TutorialLessonEngine.js');
    assert.match(factory, /scenario\\.playerSide/);
    assert.match(factory, /scenario\\.opponentSide/);
    assert.match(factory, /game\\.getPlayerRootNodes\\(playerSide\\)/);
    assert.match(factory, /game\\.getPlayerRootNodes\\(opponentSide\\)/);
    assert.match(lesson, /scenario\\.playerSide/);
    assert.match(lesson, /scenario\\.opponentSide/);
});
