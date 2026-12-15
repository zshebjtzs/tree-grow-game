import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { MatchLifecycle } from '../js/app/MatchLifecycle.js';
import { ModeRegistry } from '../js/modes/ModeRegistry.js';
import { RulesetRegistry } from '../js/modes/RulesetRegistry.js';
import { ExtensionProofRuleset, EXTENSION_PROOF_RULESET } from '../js/modes/ExtensionProofRuleset.js';
import { ReplayValidatorRegistry } from '../js/replay/ReplayValidatorRegistry.js';
import { ReplaySaveValidator } from '../js/replay/ReplaySaveValidator.js';
import { ReplaySession } from '../js/replay/ReplaySession.js';
import { RuleEventPresenterRegistry } from '../js/presentation/RuleEventPresenterRegistry.js';
import { UndoPolicyRegistry } from '../js/game/UndoPolicyRegistry.js';
import { UndoManager } from '../js/game/UndoManager.js';
import { encodeSaveFile, decodeSaveFile } from '../js/storage/SaveCodec.js';

const clone = value => JSON.parse(JSON.stringify(value));

const MODE = Object.freeze({
    id: 'extension-proof',
    name: 'Extension Proof (internal test)',
    rulesetId: EXTENSION_PROOF_RULESET.id,
    rulesVersion: EXTENSION_PROOF_RULESET.rulesVersion,
    capabilities: Object.freeze({ clock: false })
});

function playMoves(ruleset) {
    let state = ruleset.createInitialState();
    const initialSnapshot = ruleset.serializeState(state);
    const actions = [];
    for (const cell of [0, 3, 1, 4, 2]) {
        const action = ruleset.getLegalActions(state).find(item => item.cell === cell);
        assert.ok(action, `cell ${cell} should be a legal action`);
        const before = ruleset.serializeState(state);
        const result = ruleset.applyAction(state, action);
        state = result.state;
        actions.push({
            id: actions.length + 1,
            sequence: actions.length + 1,
            side: action.actor,
            action,
            before,
            after: ruleset.serializeState(state),
            completedAt: actions.length + 1
        });
    }
    return {
        state,
        history: {
            schemaVersion: 1,
            rulesetId: ruleset.id,
            rulesVersion: ruleset.rulesVersion,
            initialSnapshot,
            actions,
            nextActionId: actions.length + 1
        }
    };
}

test('a non-Classic mode and ruleset register and run with an independent state and action payload', () => {
    const modes = new ModeRegistry();
    const rulesets = new RulesetRegistry();
    modes.register(MODE);
    rulesets.register(EXTENSION_PROOF_RULESET);

    const mode = modes.get('extension-proof');
    const ruleset = rulesets.create(mode.rulesetId);
    assert.equal(ruleset.id, 'extension-proof-grid');
    assert.equal(ruleset.rulesVersion, 1);
    assert.equal(ruleset instanceof ExtensionProofRuleset, true);

    const result = playMoves(ruleset);
    assert.equal(result.state.winner, 'amber');
    assert.equal(result.state.moveCount, 5);
    assert.deepEqual(result.state.grid, ['amber', 'amber', 'amber', 'violet', 'violet', null, null, null, null]);
    assert.equal('gameState' in result.state, false);
    assert.equal('owner' in result.history.actions[0].action, false);
});

test('the ruleset owns immutable presentation data and structured events are presented independently', () => {
    const ruleset = new ExtensionProofRuleset();
    const registry = new RuleEventPresenterRegistry();
    registry.register({
        modeId: MODE.id,
        eventType: 'cell-claimed',
        presenter: {
            present: event => Object.freeze({
                title: 'Cell claimed',
                description: `${event.actor} claimed cell ${event.cell}`
            })
        }
    });
    const result = ruleset.applyAction(ruleset.createInitialState(), {
        type: 'claim-cell', actor: 'amber', cell: 4
    });
    const view = ruleset.getPresentationSnapshot(result.state);
    assert.equal(Object.isFrozen(view), true);
    assert.equal(Object.isFrozen(view.grid), true);
    assert.equal(view.grid[4], 'amber');
    assert.deepEqual(registry.present(MODE.id, result.event), {
        title: 'Cell claimed',
        description: 'amber claimed cell 4'
    });
});

test('ruleset-owned replay envelopes pass the shared save and replay entry points', async () => {
    const ruleset = new ExtensionProofRuleset();
    const { state, history } = playMoves(ruleset);
    const data = {
        schemaVersion: 3,
        modeId: MODE.id,
        rulesetId: ruleset.id,
        rulesVersion: ruleset.rulesVersion,
        engineVersion: '2.0.0',
        replayProtocol: 'ruleset-owned',
        state: ruleset.serializeState(state),
        matchHistory: history
    };

    const encoded = await encodeSaveFile(data);
    const decoded = await decodeSaveFile(encoded);
    const validators = new ReplayValidatorRegistry();
    validators.register({
        modeId: MODE.id,
        rulesetId: ruleset.id,
        supportedVersions: [ruleset.rulesVersion],
        validate: options => ruleset.validateReplay(options)
    });

    const validated = ReplaySaveValidator.validate(decoded, {
        replayValidatorRegistry: validators
    });
    assert.equal(validated.metadata.modeId, MODE.id);
    assert.equal(validated.metadata.rulesetId, ruleset.id);
    assert.equal(validated.data.playersConfig, null);
    assert.equal(validated.currentGame.winner, 'amber');

    const replay = new ReplaySession(validated.data, {
        history: validated.history,
        validatedHistory: true
    });
    assert.equal(replay.totalSteps, 5);
    assert.equal(replay.goToView(5).grid[0], 'amber');
    assert.equal(replay.getActionViewAt(5).action.type, 'claim-cell');
});

test('ruleset-owned replay validation rejects tampered actions and mismatched final state', () => {
    const ruleset = new ExtensionProofRuleset();
    const { state, history } = playMoves(ruleset);
    const validators = new ReplayValidatorRegistry();
    validators.register({
        modeId: MODE.id,
        rulesetId: ruleset.id,
        supportedVersions: [1],
        validate: options => ruleset.validateReplay(options)
    });
    const raw = {
        schemaVersion: 3,
        modeId: MODE.id,
        rulesetId: ruleset.id,
        rulesVersion: 1,
        engineVersion: '2.0.0',
        replayProtocol: 'ruleset-owned',
        state,
        matchHistory: history
    };
    const migration = {
        data: raw,
        report: { source: {}, targetSchemaVersion: 3, migrations: [], unknownSourceFields: [] }
    };
    const brokenAction = clone(raw);
    brokenAction.matchHistory.actions[0].action.cell = 8;
    assert.throws(() => ReplaySaveValidator.validate(brokenAction, {
        migration: { data: brokenAction, report: migration.report },
        replayValidatorRegistry: validators
    }), /replay/i);

    const brokenTip = clone(raw);
    brokenTip.state.grid[8] = 'violet';
    assert.throws(() => ReplaySaveValidator.validate(brokenTip, {
        migration: { data: brokenTip, report: migration.report },
        replayValidatorRegistry: validators
    }), /state|replay/i);
});

test('UndoManager supports ruleset-defined actor identities and policy persistence', () => {
    const registry = new UndoPolicyRegistry();
    registry.register({
        id: 'extension-proof-undo',
        create: () => ({
            id: 'extension-proof-undo',
            canUndo: ({ actorId, controlledActors, history }) =>
                controlledActors.includes(actorId) && history?.canUndo(actorId) === true,
            consumeUndo: ({ state }) => ({ uses: state.uses + 1, coolingDown: true }),
            onActionCompleted: state => ({ ...state, coolingDown: false })
        })
    });
    const manager = new UndoManager({
        actors: [
            { id: 'amber', control: 'human' },
            { id: 'violet', control: 'human' }
        ],
        policy: registry.create('extension-proof-undo')
    });
    const history = { canUndo: actorId => actorId === 'amber' };
    assert.deepEqual(manager.getControlledActors(), ['amber', 'violet']);
    assert.equal(manager.canUndo('amber', { history }), true);
    assert.equal(manager.canUndo('violet', { history }), false);
    assert.equal(manager.consumeUndo('amber').uses, 1);
    assert.equal(manager.getState('amber').coolingDown, true);
    manager.onActionCompleted('amber');
    assert.equal(manager.getState('amber').coolingDown, false);

    const restored = UndoManager.fromJSON(manager.toJSON(), { policyRegistry: registry });
    assert.deepEqual(restored.getControlledActors(), ['amber', 'violet']);
    assert.equal(restored.getState('amber').uses, 1);
    assert.equal(restored.policy.id, 'extension-proof-undo');
});

test('unknown mode, ruleset, replay identity, and unsupported versions fail closed', () => {
    const modes = new ModeRegistry();
    const rulesets = new RulesetRegistry();
    modes.register(MODE);
    rulesets.register(EXTENSION_PROOF_RULESET);
    assert.throws(() => modes.get('missing'), /Unknown game mode/);
    assert.throws(() => rulesets.create('missing'), /Unknown ruleset/);

    const validators = new ReplayValidatorRegistry();
    assert.throws(() => validators.resolve({
        modeId: MODE.id, rulesetId: EXTENSION_PROOF_RULESET.id, rulesVersion: 1
    }), /Unsupported replay identity/);
    validators.register({
        modeId: MODE.id,
        rulesetId: EXTENSION_PROOF_RULESET.id,
        supportedVersions: [1],
        validate: () => ({})
    });
    assert.throws(() => validators.resolve({
        modeId: MODE.id, rulesetId: EXTENSION_PROOF_RULESET.id, rulesVersion: 2
    }), /Unsupported replay rules version/);
});


test('the independent ruleset participates in the shared match lifecycle and releases resources', () => {
    const lifecycle = new MatchLifecycle();
    const context = lifecycle.start({
        modeId: MODE.id,
        rulesetId: EXTENSION_PROOF_RULESET.id,
        config: { rulesVersion: 1, internal: true }
    });
    let released = false;
    context.registerCleanup(() => { released = true; });
    assert.equal(context.modeId, MODE.id);
    assert.equal(context.rulesetId, EXTENSION_PROOF_RULESET.id);
    assert.equal(lifecycle.isCurrent(context.sessionId), true);
    assert.equal(lifecycle.dispose(), true);
    assert.equal(released, true);
    assert.equal(lifecycle.current, null);
});

test('the proof ruleset has no imports from Classic state, rules, or history modules', async () => {
    const source = await readFile(new URL('../js/modes/ExtensionProofRuleset.js', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /from ['"][^'"]*(?:GameState|RuleEngine|GrowthActionService|CombatResolver|MatchHistory)[.]js['"]/);
});
