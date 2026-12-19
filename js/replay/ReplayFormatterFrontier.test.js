import test from 'node:test';
import assert from 'node:assert/strict';
import { formatReplayAction, formatReplayEvent } from './ReplayFormatter.js';

test('Frontier timeout draw replay event is described as a draw', () => {
    assert.deepEqual(formatReplayEvent({
        type: 'VICTORY', side: null, reason: 'timeout'
    }), {
        title: '双方平局',
        detail: '棋钟耗尽，双方当前区域分数相同'
    });
});

test('timeout victory replay event explains that the opponent clock expired', () => {
    assert.deepEqual(formatReplayEvent({
        type: 'VICTORY', side: 'red', reason: 'timeout'
    }), {
        title: '红方获胜',
        detail: '对方棋钟耗尽'
    });
});

test('Frontier decision-timeout skip is clearly identified in replay', () => {
    assert.deepEqual(formatReplayAction({
        side: 'red', action: { type: 'skip', owner: 'red', reason: 'decision-timeout' }
    }), {
        title: '红方决策超时 · 自动跳过',
        detail: '超过 4 秒决策时限，本回合自动跳过',
        type: 'skip'
    });
});
