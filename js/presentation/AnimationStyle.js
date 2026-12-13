export const ANIMATION_STYLES = Object.freeze({
    A: Object.freeze({ label: '极简即时型', durationScale: 0.45, growthGlow: 0.25, combatGlow: 0.3, terminalDurationMs: 160 }),
    B: Object.freeze({ label: '策略表现型', durationScale: 1, growthGlow: 1, combatGlow: 1, terminalDurationMs: 340 }),
    C: Object.freeze({ label: '沉浸表现型', durationScale: 1.35, growthGlow: 1.55, combatGlow: 1.65, terminalDurationMs: 680 })
});
export function normalizeAnimationStyle(style) {
    if (!Object.hasOwn(ANIMATION_STYLES, style)) throw new TypeError('动效风格必须是 A、B 或 C');
    return style;
}
export function getStyledAnimationDurationMs(duration, style = 'B') {
    if (!Number.isFinite(duration) || duration < 0) throw new TypeError('动画时长必须是非负有限数字');
    return Math.max(0, Math.round(duration * ANIMATION_STYLES[normalizeAnimationStyle(style)].durationScale));
}
export function getAnimationStyleProfile(style = 'B') {
    return ANIMATION_STYLES[normalizeAnimationStyle(style)];
}