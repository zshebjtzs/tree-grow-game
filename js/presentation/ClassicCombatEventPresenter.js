const ownerLabel = owner => owner === 'red' ? '红方' : '蓝方';

/** Classic-specific localized explanation for a normalized combat fact event. */
export class ClassicCombatEventPresenter {
    present(event) {
        if (!event || event.type !== 'combat' || !event.attacker || !event.defender ||
            !Array.isArray(event.affectedNodes)) {
            throw new TypeError('Classic combat presenter requires a valid combat event');
        }

        let title;
        let description;
        if (event.freezeTarget) {
            title = '目标枝被切断';
            description = `攻击沿父链追溯至最近分叉点（非根节点）#${event.freezeTarget.id}，目标枝及其后代被摧毁；该分叉点保留并进入冻结状态。`;
        } else if (event.protectedRoots?.length) {
            title = '根节点消耗额外生命值';
            description = event.protectedRoots.map(root =>
                `${ownerLabel(root.owner)}根节点 #${root.id} 消耗 1 点额外生命值，保留并冻结一回合。`
            ).join(' ');
        } else if (event.deletedRoot) {
            title = '整棵防守树被摧毁';
            description = `攻击目标 #${event.defender.id} 沿父链回溯，找不到可保留的分叉点，防守方根节点 #${event.deletedRoot.id} 及整棵树被摧毁。`;
        } else {
            title = '分叉节点被摧毁';
            description = `${ownerLabel(event.defender.owner)}的非堡垒分叉节点及其下游结构被摧毁。`;
        }

        return Object.freeze({
            title,
            description,
            meta: `摧毁节点：${event.affectedNodes.length} 个${event.protectedRoots?.length ? ` · 受保护根节点：${event.protectedRoots.map(node => `#${node.id}`).join('、')}` : ''}${event.freezeTarget ? ` · 冻结节点：#${event.freezeTarget.id}` : ''}`
        });
    }
}
