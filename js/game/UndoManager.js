import { normalizeMatchConfig } from '../app/MatchSides.js';
import { DEFAULT_UNDO_POLICIES } from './UndoPolicyRegistry.js';

const CLASSIC_SIDES = ['red', 'blue'];
const emptyState = () => ({ uses: 0, coolingDown: false });

function normalizeActors(actors, playersConfig) {
    const source = actors ?? CLASSIC_SIDES.map(id => ({
        id,
        control: playersConfig[id].control
    }));
    if (!Array.isArray(source) || source.length === 0) {
        throw new TypeError('悔棋行动方配置无效');
    }
    const ids = new Set();
    return Object.freeze(source.map(actor => {
        if (!actor || typeof actor !== 'object' ||
            typeof actor.id !== 'string' || actor.id.trim().length === 0 ||
            !['human', 'ai'].includes(actor.control) || ids.has(actor.id)) {
            throw new TypeError('悔棋行动方配置无效');
        }
        ids.add(actor.id);
        return Object.freeze({ id: actor.id, control: actor.control });
    }));
}

export class UndoManager {
    constructor({
        players,
        mode = 'pvp',
        playerSide = 'red',
        maxUses = 3,
        policy = null,
        actors = null
    } = {}) {
        const config = normalizeMatchConfig(players ? { players } : { mode, playerSide, difficulty: 'medium' });
        if (!Number.isInteger(maxUses) || maxUses < 1) throw new TypeError('悔棋管理器配置无效');
        const resolvedPolicy = policy ?? DEFAULT_UNDO_POLICIES.create('classic');
        if (!resolvedPolicy || typeof resolvedPolicy.id !== 'string' ||
            typeof resolvedPolicy.canUndo !== 'function' ||
            typeof resolvedPolicy.consumeUndo !== 'function' ||
            typeof resolvedPolicy.onActionCompleted !== 'function') {
            throw new TypeError('悔棋策略无效');
        }
        this.schemaVersion = 4;
        this.playersConfig = config.players;
        this.actors = normalizeActors(actors, config.players);
        this.actorIds = Object.freeze(this.actors.map(actor => actor.id));
        this.maxUses = maxUses;
        this.policy = resolvedPolicy;
        this.players = Object.fromEntries(this.actorIds.map(id => [id, emptyState()]));
    }

    getControlledActors() {
        return this.actors.filter(actor => actor.control === 'human').map(actor => actor.id);
    }

    // Kept as a compatibility alias for Classic callers.
    getControlledSides() {
        return this.getControlledActors();
    }

    hasActor(actorId) {
        return this.actorIds.includes(actorId);
    }

    getState(actorId) {
        if (!this.hasActor(actorId)) throw new TypeError('行动方无效');
        return { ...this.players[actorId], remaining: Math.max(0, this.maxUses - this.players[actorId].uses) };
    }

    canUndo(actorId, {
        history,
        gamePhase = 'playing',
        isAnimating = false,
        isAIThinking = false,
        isPaused = false
    } = {}) {
        if (!this.hasActor(actorId)) return false;
        return this.policy.canUndo({
            side: actorId,
            actorId,
            controlledSides: this.getControlledActors(),
            controlledActors: this.getControlledActors(),
            history,
            gamePhase,
            isAnimating,
            isAIThinking,
            isPaused,
            state: this.players[actorId],
            maxUses: this.maxUses
        });
    }

    consumeUndo(actorId) {
        if (!this.hasActor(actorId)) throw new TypeError('行动方无效');
        this.players[actorId] = this.policy.consumeUndo({
            side: actorId,
            actorId,
            controlledSides: this.getControlledActors(),
            controlledActors: this.getControlledActors(),
            state: this.players[actorId],
            maxUses: this.maxUses
        });
        return this.getState(actorId);
    }

    onActionCompleted(actorId) {
        if (!this.hasActor(actorId)) throw new TypeError('行动方无效');
        this.players[actorId] = this.policy.onActionCompleted(this.players[actorId], actorId);
        return this.getState(actorId);
    }

    toJSON() {
        return JSON.parse(JSON.stringify({
            schemaVersion: this.schemaVersion,
            policyId: this.policy.id,
            playersConfig: this.playersConfig,
            actors: this.actors,
            maxUses: this.maxUses,
            players: this.players
        }));
    }

    static fromJSON(data, { policyRegistry = DEFAULT_UNDO_POLICIES } = {}) {
        if (!data || ![1, 2, 3, 4].includes(data.schemaVersion) ||
            !Number.isInteger(data.maxUses) || data.maxUses < 1 || !data.players) {
            throw new TypeError('悔棋状态存档无效');
        }
        const playersConfig = data.schemaVersion === 1
            ? normalizeMatchConfig({ mode: data.mode, playerSide: data.playerSide, difficulty: 'medium' }).players
            : data.playersConfig;
        if (data.schemaVersion >= 3 &&
            (typeof data.policyId !== 'string' || data.policyId.trim().length === 0)) {
            throw new TypeError('新格式悔棋存档缺少 policyId');
        }
        if (data.schemaVersion === 4 && (!Array.isArray(data.actors) || data.actors.length === 0)) {
            throw new TypeError('新格式悔棋存档缺少 actors');
        }
        const policyId = data.policyId ?? 'classic';
        const manager = new UndoManager({
            players: playersConfig,
            maxUses: data.maxUses,
            policy: policyRegistry.create(policyId),
            actors: data.schemaVersion === 4 ? data.actors : null
        });
        for (const actorId of manager.actorIds) {
            const state = data.players[actorId];
            if (!state || !Number.isInteger(state.uses) || state.uses < 0 ||
                state.uses > data.maxUses || typeof state.coolingDown !== 'boolean') {
                throw new TypeError('悔棋次数或冷却状态无效');
            }
            manager.players[actorId] = { uses: state.uses, coolingDown: state.coolingDown };
        }
        return manager;
    }
}
