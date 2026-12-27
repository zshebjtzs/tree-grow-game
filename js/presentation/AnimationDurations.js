export const GROWTH_ANIMATION_DURATION_MS = 200;
export const FREEZE_ANIMATION_DURATION_MS = 320;
export const COMBAT_BASE_DURATION_MS = 360;
export const COMBAT_NODE_DURATION_MS = 40;
export const COMBAT_MAX_DURATION_MS = 480;

export function getCombatAnimationDurationMs(affectedNodeCount) {
    if (!Number.isInteger(affectedNodeCount) || affectedNodeCount < 0) {
        throw new TypeError('战斗动画节点数量必须是非负整数');
    }
    return Math.min(
        COMBAT_MAX_DURATION_MS,
        COMBAT_BASE_DURATION_MS + affectedNodeCount * COMBAT_NODE_DURATION_MS
    );
}
