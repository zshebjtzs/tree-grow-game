const SIDE_LABELS = { red: '红方', blue: '蓝方' };

export function formatReplaySide(side, { mode = 'pvp', playerSide = 'red' } = {}) {
    const label = SIDE_LABELS[side] || '未知方';
    if (mode !== 'pve') return label;
    return label + (side === playerSide ? ' · 玩家' : ' · AI');
}

export function formatReplayAction(action, context = {}) {
    const side = formatReplaySide(action.side, context);
    const data = action.action;
    if (data.type === 'skip') {
        return { title: side + (data.reason === 'decision-timeout' ? '决策超时 · 自动跳过' : '跳过回合'), detail: data.reason === 'decision-timeout' ? '超过 4 秒决策时限，本回合自动跳过' : '本步没有产生地图变化', type: 'skip' };
    }
    return {
        title: side + (data.isAttack ? '发起攻击' : '生长节点'),
        detail: `区域 ${data.targetAreaId} · 父节点 #${data.parentNodeId} · 新节点 #${data.nodeId}`,
        type: 'growth'
    };
}

export function formatReplayEvent(event, context = {}) {
    const side = formatReplaySide(event.side, context);
    switch (event.type) {
        case 'GROWTH':
            return { title: side + (event.isAttack ? '发起区域攻击' : '完成生长'), detail: `进入区域 #${event.areaId}` };
        case 'COMBAT':
            return { title: side + `触发战斗 · 摧毁 ${event.destroyedNodes} 个节点`, detail: event.outcome || '战斗结算完成' };
        case 'FREEZE':
            return { title: side + '的节点被冻结', detail: `节点 #${event.nodeId}` };
        case 'ROOT_DESTROYED':
            return { title: side + '根节点被摧毁', detail: `损失 ${event.count} 个，剩余 ${event.remaining} 个` };
        case 'budget-spent':
            return { title: side + '消耗拓扑预算', detail: '-' + event.amount + ' · ' + (event.reason || '行动成本') };
        case 'budget-gained':
            return { title: side + '获得拓扑预算', detail: '+' + event.amount + ' · ' + (event.reason || '预算回复') };
        case 'budget-decayed':
            return { title: side + '拓扑预算衰减', detail: '-' + event.amount + ' · ' + (event.reason || '阶段结算') };
        case 'beacon-activated':
            return { title: '信标 #' + event.beaconId + ' 已激活', detail: '区域 #' + event.areaId + ' 进入争夺窗口' };
        case 'beacon-control-changed':
            return { title: '信标 #' + event.beaconId + ' 控制权变化', detail: event.controller ? formatReplaySide(event.controller, context) + '取得控制' : '当前无人控制' };
        case 'beacon-captured':
            return { title: side + '夺取信标 #' + event.beaconId, detail: '获得 1 分与预算奖励' };
        case 'beacon-expired':
            return { title: '信标 #' + event.beaconId + ' 已过期', detail: '无人保持有效控制，双方受到预算惩罚' };
        case 'sudden-death-started':
            return { title: '进入突袭决胜阶段', detail: '双方预算开始逐轮衰减' };
        case 'sudden-death-settled':
            return { title: event.winner ? formatReplaySide(event.winner, context) + '获胜' : '双方平局', detail: event.reason === 'sudden_death_draw' ? '最终指标完全相同' : '达到突袭决胜轮数上限' };
        case 'deployment-complete':
            return { title: '双方部署完成', detail: '拓扑生长与信标争夺正式开始' };
        case 'terminal-root-reward':
            return { title: side + '摧毁根节点', detail: '终局统计奖励 +' + event.amount + '（不计入可用预算）' };
        case 'VICTORY':
            if (event.side === null) {
                return { title: '双方平局', detail: '棋钟耗尽，双方当前区域分数相同' };
            }
            return {
                title: side + '获胜',
                detail: event.reason === 'timeout' ? '对方棋钟耗尽'
                    : event.reason === 'enemy_base_reached' ? '成功突入敌方基地'
                        : '摧毁对方全部根节点'
            };
        default:
            return { title: side + '发生事件', detail: event.type };
    }
}
