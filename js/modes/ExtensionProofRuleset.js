const PLAYERS = Object.freeze(['amber', 'violet']);
const WIN_LINES = Object.freeze([
    [0, 1, 2], [3, 4, 5], [6, 7, 8],
    [0, 3, 6], [1, 4, 7], [2, 5, 8],
    [0, 4, 8], [2, 4, 6]
]);
const copy = value => JSON.parse(JSON.stringify(value));

function assertState(state) {
    if (!state || typeof state !== 'object' || Array.isArray(state) ||
        !Array.isArray(state.grid) || state.grid.length !== 9 ||
        !state.grid.every(cell => cell === null || PLAYERS.includes(cell)) ||
        !PLAYERS.includes(state.turn) ||
        !(state.winner === null || PLAYERS.includes(state.winner)) ||
        !Number.isInteger(state.moveCount) || state.moveCount < 0 || state.moveCount > 9 ||
        state.moveCount !== state.grid.filter(cell => cell !== null).length) {
        throw new TypeError('Extension proof state is invalid');
    }
    const winner = findWinner(state.grid);
    if (winner !== state.winner) throw new TypeError('Extension proof winner does not match the board');
    return state;
}

function findWinner(grid) {
    for (const [a, b, c] of WIN_LINES) {
        if (grid[a] !== null && grid[a] === grid[b] && grid[a] === grid[c]) return grid[a];
    }
    return null;
}

function same(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * A deliberately non-Classic ruleset used only to prove extension boundaries.
 * It owns a compact 3x3 state and a claim-cell action payload; it does not
 * import GameState, RuleEngine, MatchHistory, or any Classic implementation.
 */
export class ExtensionProofRuleset {
    constructor() {
        this.id = 'extension-proof-grid';
        this.rulesVersion = 1;
        Object.freeze(this);
    }

    createInitialState() {
        return {
            grid: Array(9).fill(null),
            turn: 'amber',
            winner: null,
            moveCount: 0
        };
    }

    restoreState(snapshot) {
        const state = copy(snapshot);
        assertState(state);
        return state;
    }

    serializeState(state) {
        assertState(state);
        return copy(state);
    }

    getLegalActions(state) {
        assertState(state);
        if (state.winner || state.moveCount === 9) return Object.freeze([]);
        return Object.freeze(state.grid.flatMap((cell, index) => cell === null
            ? [Object.freeze({ type: 'claim-cell', actor: state.turn, cell: index })]
            : []));
    }

    applyAction(state, action) {
        assertState(state);
        if (!action || action.type !== 'claim-cell' ||
            !PLAYERS.includes(action.actor) ||
            action.actor !== state.turn ||
            !Number.isInteger(action.cell) || action.cell < 0 || action.cell >= 9 ||
            state.grid[action.cell] !== null ||
            state.winner || state.moveCount === 9) {
            throw new TypeError('Extension proof action is invalid for the current state');
        }

        const next = copy(state);
        next.grid[action.cell] = action.actor;
        next.moveCount += 1;
        next.winner = findWinner(next.grid);
        if (!next.winner && next.moveCount < 9) {
            next.turn = action.actor === 'amber' ? 'violet' : 'amber';
        }
        const event = Object.freeze({
            type: 'cell-claimed',
            actor: action.actor,
            cell: action.cell,
            winner: next.winner
        });
        return Object.freeze({ state: next, event });
    }

    getPresentationSnapshot(state) {
        assertState(state);
        return Object.freeze({
            grid: Object.freeze([...state.grid]),
            turn: state.turn,
            winner: state.winner,
            moveCount: state.moveCount,
            isTerminal: state.winner !== null || state.moveCount === 9
        });
    }

    validateReplay({ data, history }) {
        if (!data || data.replayProtocol !== 'ruleset-owned' ||
            data.rulesetId !== this.id || data.rulesVersion !== this.rulesVersion ||
            !history || history.schemaVersion !== 1 ||
            history.rulesetId !== this.id || history.rulesVersion !== this.rulesVersion ||
            !Array.isArray(history.actions) || !history.initialSnapshot) {
            throw new TypeError('Extension proof replay envelope is invalid');
        }

        let state = this.restoreState(history.initialSnapshot);
        let previous = this.serializeState(state);
        for (const [index, record] of history.actions.entries()) {
            if (!record || record.sequence !== index + 1 ||
                record.side !== record.action?.actor ||
                !same(record.before, previous)) {
                throw new TypeError(`Extension proof replay chain is invalid at action ${index + 1}`);
            }
            const result = this.applyAction(state, record.action);
            state = result.state;
            const actual = this.serializeState(state);
            if (!same(actual, record.after)) {
                throw new TypeError(`Extension proof replay result is invalid at action ${index + 1}`);
            }
            previous = actual;
        }

        const finalState = this.restoreState(data.state);
        if (!same(previous, this.serializeState(finalState))) {
            throw new TypeError('Extension proof replay tip does not match the saved state');
        }
        return Object.freeze({
            history,
            currentState: this.serializeState(finalState)
        });
    }
}

export const EXTENSION_PROOF_RULESET = Object.freeze({
    id: 'extension-proof-grid',
    rulesVersion: 1,
    createRuntime: () => new ExtensionProofRuleset()
});
