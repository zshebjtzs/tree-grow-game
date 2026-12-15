/**
 * Declarative lesson objectives and retry policies.
 * This layer evaluates teaching intent before a legal action mutates the game.
 * Side identities and objective targets come from scenario metadata rather
 * than being embedded in the lesson evaluator.
 */
export class TutorialLessonEngine {
    constructor(lesson, scenario) {
        this.lesson = lesson;
        this.scenario = scenario;
        this.playerSide = scenario.playerSide || 'red';
        this.opponentSide = scenario.opponentSide || (this.playerSide === 'red' ? 'blue' : 'red');
    }

    validateParent(parentNode) {
        if (!parentNode || parentNode.owner !== this.playerSide || parentNode.isDestroyed) {
            return { accepted: false, feedback: '请选择仍然存活的己方节点作为生长起点。' };
        }
        if (this.lesson.mode === 'grow' && !parentNode.isRoot) {
            return {
                accepted: false,
                feedback: '本节先练习从己方根节点开始生长。请重新选择己方根节点。'
            };
        }
        return { accepted: true };
    }

    evaluateAction({ parentNode, targetAreaId, ruleResult }) {
        const opponentLabel = this.scenario.opponentLabel || (this.opponentSide === 'blue' ? '蓝方' : this.opponentSide === 'red' ? '红方' : '对手');
        const parent = this.validateParent(parentNode);
        if (!parent.accepted) return parent;

        // Authoritative ruleset validation always takes precedence.
        if (ruleResult && !ruleResult.allowed) {
            return {
                accepted: false,
                feedback: '这一步不符合游戏规则：' + ruleResult.reason + ' 请根据提示重新选择。'
            };
        }

        const combatTarget = this.scenario.lessonTargetAreaId;
        if (this.lesson.mode === 'combat' && targetAreaId !== combatTarget) {
            return {
                accepted: true,
                strategyDeviation: true,
                feedback: `这一步在规则上合法，但没有攻击本节指定的对手枝条。先观察${opponentLabel}如何回应，再寻找完成战斗教学目标的机会。`
            };
        }

        const opponentBaseId = this.scenario.opponentBaseId ?? this.scenario.blueBaseId;
        if (this.lesson.mode === 'attack' && targetAreaId !== opponentBaseId) {
            return {
                accepted: true,
                strategyDeviation: true,
                feedback: `这一步在规则上合法，但还没有突入对手基地。${opponentLabel}将正常回应；请根据局面继续寻找突入机会。`
            };
        }
        return { accepted: true, strategyDeviation: false, feedback: null };
    }
}
