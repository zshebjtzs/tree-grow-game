/**
 * Pure display-model calculation for the result-screen comparison tracks.
 * The input statistics remain authoritative and are never mutated.
 */
export function createComparisonBarData(redRaw, blueRaw, { polarity = 'higher', unit = 1 } = {}) {
    if (!['higher', 'lower', 'neutral'].includes(polarity)) throw new RangeError('未知比较指标极性');
    if (!Number.isFinite(unit) || unit <= 0) throw new RangeError('比较指标 unit 必须为正数');
    const parse = value => {
        const number = typeof value === 'number' ? value : Number.parseFloat(String(value));
        return Number.isFinite(number) && number >= 0 ? number : null;
    };
    const red = parse(redRaw), blue = parse(blueRaw);
    const valid = red !== null && blue !== null;
    if (!valid || (red === 0 && blue === 0)) {
        return {
            redValue: red, blueValue: blue, redShare: 0.5, blueShare: 0.5,
            state: 'neutral', polarity,
            tooltip: label => `${label}：数据不可用或双方均为 0；当前显示中性空轨。`,
            ariaLabel: label => `${label}，双方数据不可用或均为 0，中性空轨。`
        };
    }
    let redWeight = red, blueWeight = blue;
    if (polarity === 'lower') {
        // For a loss metric, the opponent's loss count is the positive
        // advantage weight: 0 losses versus 3 maps to 100% versus 0%.
        // Equal non-zero losses naturally remain a 50/50 tie.
        redWeight = blue;
        blueWeight = red;
    }
    const total = redWeight + blueWeight;
    const redShare = redWeight / total;
    const blueShare = 1 - redShare;
    const state = Math.abs(redShare - blueShare) < 1e-12 ? 'tie'
        : redShare > blueShare ? 'red-leading' : 'blue-leading';
    const redPct = (redShare * 100).toFixed(1);
    const bluePct = (blueShare * 100).toFixed(1);
    const semantic = polarity === 'lower' ? '越小越优' : polarity === 'higher' ? '越大越优' : '仅表示活跃程度';
    const shareMeaning = polarity === 'lower' ? '反向原始数据占比' : '原始数据占比';
    const winner = polarity === 'neutral' ? '不评价优劣'
        : state === 'tie' ? '双方相当' : state === 'red-leading' ? '红方占优' : '蓝方占优';
    return {
        redValue: red, blueValue: blue, redShare, blueShare, state, polarity,
        tooltip: label => `${label}：红方 ${red}，蓝方 ${blue}；红方${shareMeaning} ${redPct}%，蓝方 ${bluePct}%。${semantic}；${winner}。`,
        ariaLabel: label => `${label}，红方 ${red}，蓝方 ${blue}；红方占 ${redPct}%，蓝方占 ${bluePct}%。${semantic}；${winner}。`
    };
}
