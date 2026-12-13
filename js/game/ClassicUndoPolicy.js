const SIDES = ['red', 'blue'];

export class ClassicUndoPolicy {
    constructor() {
        this.id = 'classic';
        Object.freeze(this);
    }

    canUndo({ side, controlledSides, history, gamePhase, isAnimating, isAIThinking, isPaused, state, maxUses }) {
        if (!SIDES.includes(side) || !controlledSides.includes(side) || gamePhase !== 'playing' ||
            isAnimating || isAIThinking || isPaused || !history?.canUndo(side)) return false;
        return state.uses < maxUses && !state.coolingDown;
    }

    consumeUndo({ side, controlledSides, state, maxUses }) {
        if (!controlledSides.includes(side)) throw new TypeError('该阵营不能使用悔棋');
        if (state.uses >= maxUses || state.coolingDown) throw new Error('当前无法悔棋');
        return { uses: state.uses + 1, coolingDown: true };
    }

    onActionCompleted(state) {
        return state.coolingDown ? { ...state, coolingDown: false } : { ...state };
    }
}
