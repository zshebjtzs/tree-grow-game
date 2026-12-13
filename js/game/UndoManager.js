import { normalizeMatchConfig } from '../app/MatchSides.js';
import { DEFAULT_UNDO_POLICIES } from './UndoPolicyRegistry.js';

const SIDES = ['red', 'blue'];
const emptyState = () => ({ uses: 0, coolingDown: false });

export class UndoManager {
    constructor({ players, mode = 'pvp', playerSide = 'red', maxUses = 3, policy = null } = {}) {
        const config = normalizeMatchConfig(players ? { players } : { mode, playerSide, difficulty: 'medium' });
        if (!Number.isInteger(maxUses) || maxUses < 1) throw new TypeError('悔棋管理器配置无效');
        const resolvedPolicy = policy ?? DEFAULT_UNDO_POLICIES.create('classic');
        if (!resolvedPolicy || typeof resolvedPolicy.id !== 'string' ||
            typeof resolvedPolicy.canUndo !== 'function' ||
            typeof resolvedPolicy.consumeUndo !== 'function' ||
            typeof resolvedPolicy.onActionCompleted !== 'function') {
            throw new TypeError('悔棋策略无效');
        }
        this.schemaVersion = 3;
        this.playersConfig = config.players;
        this.maxUses = maxUses;
        this.policy = resolvedPolicy;
        this.players = { red: emptyState(), blue: emptyState() };
    }

    getControlledSides() {
        return SIDES.filter(side => this.playersConfig[side].control === 'human');
    }

    getState(side) {
        if (!SIDES.includes(side)) throw new TypeError('阵营无效');
        return { ...this.players[side], remaining: Math.max(0, this.maxUses - this.players[side].uses) };
    }

    canUndo(side, {
        history,
        gamePhase = 'playing',
        isAnimating = false,
        isAIThinking = false,
        isPaused = false
    } = {}) {
        if (!SIDES.includes(side)) return false;
        return this.policy.canUndo({
            side,
            controlledSides: this.getControlledSides(),
            history,
            gamePhase,
            isAnimating,
            isAIThinking,
            isPaused,
            state: this.players[side],
            maxUses: this.maxUses
        });
    }

    consumeUndo(side) {
        if (!SIDES.includes(side)) throw new TypeError('阵营无效');
        this.players[side] = this.policy.consumeUndo({
            side,
            controlledSides: this.getControlledSides(),
            state: this.players[side],
            maxUses: this.maxUses
        });
        return this.getState(side);
    }

    onActionCompleted(side) {
        if (!SIDES.includes(side)) throw new TypeError('行动方无效');
        this.players[side] = this.policy.onActionCompleted(this.players[side]);
        return this.getState(side);
    }

    toJSON() {
        return JSON.parse(JSON.stringify({
            schemaVersion: this.schemaVersion,
            policyId: this.policy.id,
            playersConfig: this.playersConfig,
            maxUses: this.maxUses,
            players: this.players
        }));
    }

    static fromJSON(data, { policyRegistry = DEFAULT_UNDO_POLICIES } = {}) {
        if (!data || ![1, 2, 3].includes(data.schemaVersion) ||
            !Number.isInteger(data.maxUses) || data.maxUses < 1 || !data.players) {
            throw new TypeError('悔棋状态存档无效');
        }
        const playersConfig = data.schemaVersion === 1
            ? normalizeMatchConfig({ mode: data.mode, playerSide: data.playerSide, difficulty: 'medium' }).players
            : data.playersConfig;
        if (data.schemaVersion === 3 &&
            (typeof data.policyId !== 'string' || data.policyId.trim().length === 0)) {
            throw new TypeError('新格式悔棋存档缺少 policyId');
        }
        const policyId = data.policyId ?? 'classic';
        const manager = new UndoManager({
            players: playersConfig,
            maxUses: data.maxUses,
            policy: policyRegistry.create(policyId)
        });
        for (const side of SIDES) {
            const state = data.players[side];
            if (!state || !Number.isInteger(state.uses) || state.uses < 0 ||
                state.uses > data.maxUses || typeof state.coolingDown !== 'boolean') {
                throw new TypeError('悔棋次数或冷却状态无效');
            }
            manager.players[side] = { uses: state.uses, coolingDown: state.coolingDown };
        }
        return manager;
    }
}
