const SIDE_LABEL = Object.freeze({ red: '红方', blue: '蓝方' });
const TYPE_LABEL = Object.freeze({ grow: '生长', growth: '生长', attack: '攻击', skip: '跳过回合', root: '基地' });

function nodeDegree(node) {
    return (Array.isArray(node.childrenIds) ? node.childrenIds.length : 0) + (node.parentId == null ? 0 : 1);
}

export function deriveMatchWorkspaceView({
    gameState,
    selectedNodeId = null,
    hoverNodeId = null,
    actions = [],
    currentTurn = null,
    phase = 'setup',
    aiThinking = false,
    aiAvailable = false,
    combatAvailable = false,
    combatEvent = null,
    modeId = 'classic'
} = {}) {
    const nodes = gameState?.getAliveNodes?.() ?? [];
    const byId = new Map(nodes.map(node => [String(node.id), node]));
    const focusId = selectedNodeId != null && byId.has(String(selectedNodeId))
        ? selectedNodeId
        : hoverNodeId != null && byId.has(String(hoverNodeId)) ? hoverNodeId : null;
    const focusedNode = focusId == null ? null : byId.get(String(focusId));
    const adjacent = focusedNode
        ? [focusedNode.parentId, ...(focusedNode.childrenIds ?? [])]
            .filter(id => id != null && byId.has(String(id)))
            .map(id => byId.get(String(id)))
        : [];
    const counts = {
        red: nodes.filter(node => node.owner === 'red').length,
        blue: nodes.filter(node => node.owner === 'blue').length
    };
    const roots = {
        red: nodes.filter(node => node.owner === 'red' && node.isRoot).length,
        blue: nodes.filter(node => node.owner === 'blue' && node.isRoot).length
    };
    const recentActions = Array.isArray(actions) ? actions.slice(-8).reverse().map(record => {
        const action = record?.action ?? {};
        const nodeId = [action.nodeId, action.sourceNodeId, action.parentNodeId, action.parentId, action.targetNodeId]
            .find(id => id != null && byId.has(String(id))) ?? null;
        return {
            id: record?.id ?? record?.sequence ?? 'event',
            side: record?.side,
            type: TYPE_LABEL[action.type] ?? (typeof action.type === 'string' ? action.type : '行动'),
            nodeId,
            sequence: record?.sequence ?? null
        };
    }) : [];
    return {
        nodes, focusedNode, adjacent, counts, roots, recentActions,
        combatBatch: combatEvent ? {
            outcome: combatEvent.outcome,
            attacker: combatEvent.attacker?.id ?? null,
            defender: combatEvent.defender?.id ?? null,
            affectedNodes: Array.isArray(combatEvent.affectedNodes) ? combatEvent.affectedNodes : []
        } : null,
        currentTurn, phase, aiThinking, aiAvailable, combatAvailable, modeId,
        selected: selectedNodeId != null && String(selectedNodeId) === String(focusId)
    };
}

function setText(root, selector, value) {
    const element = root.querySelector(selector);
    if (element && element.textContent !== String(value)) element.textContent = String(value);
}

function nodeButton(node, { compact = false } = {}) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'workspace-node-link';
    button.dataset.nodeId = String(node.id);
    button.textContent = compact
        ? `#${node.id} · ${node.owner === 'red' ? '红' : '蓝'}`
        : `#${node.id} · ${SIDE_LABEL[node.owner] ?? '未知'}`;
    return button;
}

export function createMatchWorkspaceController({
    root = document,
    onSelectNode = () => {},
    onHoverNode = () => {},
    onLocateNode = () => {}
} = {}) {
    const context = root.getElementById?.('workspace-node-context');
    const adjacency = root.getElementById?.('workspace-node-adjacency');
    const history = root.getElementById?.('workspace-event-list');
    const rootSummary = root.getElementById?.('workspace-situation');
    const combatBatch = root.getElementById?.('workspace-combat-batch');
    const status = root.getElementById?.('workspace-context-status');

    function render(view) {
        if (!view) return;
        if (context) {
            context.replaceChildren();
            if (!view.focusedNode) {
                const empty = root.createElement('p');
                empty.className = 'workspace-empty';
                empty.textContent = '悬停地图节点或选择节点，查看结构信息。';
                context.appendChild(empty);
                if (status) status.textContent = 'NO NODE FOCUSED';
            } else {
                const node = view.focusedNode;
                const title = root.createElement('div');
                title.className = 'workspace-context-title';
                title.textContent = `节点 #${node.id}`;
                const meta = root.createElement('p');
                meta.className = 'workspace-context-meta';
                const state = [node.isRoot ? '根节点' : '普通节点', nodeDegree(node) >= 3 ? '堡垒结构' : null, node.isFrozen ? '冻结中' : null,
                    node.remainingExtraLives > 0 ? `额外耐久 ${node.remainingExtraLives}` : null]
                    .filter(Boolean).join(' · ');
                meta.textContent = `${SIDE_LABEL[node.owner] ?? '未知归属'} · 区域 ${node.areaId ?? '—'} · 度数 ${nodeDegree(node)} · ${state}`;
                context.append(title, meta);
                if (status) status.textContent = view.selected ? 'NODE SELECTED' : 'NODE HOVER';
            }
        }
        if (adjacency) {
            adjacency.replaceChildren();
            if (!view.focusedNode || !view.adjacent.length) {
                const empty = root.createElement('span');
                empty.className = 'workspace-muted';
                empty.textContent = view.focusedNode ? '暂无存活邻接节点' : '邻接节点将在此列出';
                adjacency.appendChild(empty);
            } else {
                for (const node of view.adjacent) adjacency.appendChild(nodeButton(node, { compact: true }));
            }
        }
        if (history) {
            history.replaceChildren();
            if (!view.recentActions.length) {
                const empty = root.createElement('li');
                empty.className = 'workspace-empty';
                empty.textContent = '尚无已记录行动。';
                history.appendChild(empty);
            } else {
                for (const item of view.recentActions) {
                    const row = root.createElement('li');
                    row.className = 'workspace-event-row';
                    row.dataset.eventId = String(item.id);
                    const label = root.createElement('span');
                    label.textContent = `${item.sequence == null ? '' : `#${item.sequence} · `}${SIDE_LABEL[item.side] ?? '行动'} · ${item.type}`;
                    row.appendChild(label);
                    if (item.nodeId != null) {
                        const node = view.nodes.find(candidate => String(candidate.id) === String(item.nodeId));
                        if (node) row.appendChild(nodeButton(node, { compact: true }));
                    }
                    history.appendChild(row);
                }
            }
        }
        if (combatBatch) {
            combatBatch.replaceChildren();
            combatBatch.hidden = !view.combatBatch;
            if (view.combatBatch) {
                const heading = root.createElement('div');
                heading.className = 'workspace-combat-batch-heading';
                const outcomes = {
                    'branch-cut': '冻结/断枝',
                    'root-protected': '根节点受保护',
                    'tree-destroyed': '连锁摧毁根系',
                    'branch-destroyed': '枝条摧毁'
                };
                heading.textContent = `本次战斗 · ${outcomes[view.combatBatch.outcome] ?? '规则结算'}`;
                const actors = root.createElement('p');
                actors.textContent = `攻击节点 #${view.combatBatch.attacker ?? '—'} → 防守节点 #${view.combatBatch.defender ?? '—'}`;
                const list = root.createElement('div');
                list.className = 'workspace-combat-affected';
                for (const affected of view.combatBatch.affectedNodes) {
                    const alive = view.nodes.find(node => String(node.id) === String(affected.id));
                    if (alive) list.appendChild(nodeButton(alive, { compact: true }));
                    else {
                        const removed = root.createElement('span');
                        removed.className = 'workspace-combat-removed';
                        removed.textContent = `#${affected.id} · 已摧毁`;
                        list.appendChild(removed);
                    }
                }
                combatBatch.append(heading, actors, list);
            }
        }
        if (rootSummary) {
            setText(rootSummary, '[data-side="red"] [data-value="nodes"]', view.counts.red);
            setText(rootSummary, '[data-side="blue"] [data-value="nodes"]', view.counts.blue);
            setText(rootSummary, '[data-side="red"] [data-value="roots"]', view.roots.red);
            setText(rootSummary, '[data-side="blue"] [data-value="roots"]', view.roots.blue);
            setText(rootSummary, '[data-value="turn"]', SIDE_LABEL[view.currentTurn] ?? '等待开局');
            setText(rootSummary, '[data-value="phase"]', view.aiThinking ? 'AI 思考中' : view.phase === 'playing' ? '行动阶段' : '基地部署');
        }
        root.querySelectorAll('[data-workspace-module]').forEach(module => {
            const key = module.dataset.workspaceModule;
            const heading = module.querySelector('.workspace-module-heading');
            const content = module.querySelector('.workspace-module-content');
            if (module.dataset.userTouched !== 'true') {
                if (key === 'ai') module.dataset.userCollapsed = String(!view.aiAvailable && !view.aiThinking);
                if (key === 'combat') module.dataset.userCollapsed = String(!view.combatAvailable);
            }
            const expanded = module.dataset.userCollapsed !== 'true';
            module.dataset.priority = key === 'context' || key === 'situation' || key === 'feedback' ? 'primary'
                : key === 'ai' && view.aiAvailable ? 'primary'
                : key === 'combat' && view.combatAvailable ? 'primary'
                : 'secondary';
            if (heading) heading.setAttribute('aria-expanded', String(expanded));
            if (content) content.hidden = !expanded;
            module.toggleAttribute('data-active', (key === 'ai' && (view.aiAvailable || view.aiThinking)) || (key === 'combat' && view.combatAvailable));
        });
    }

    root.addEventListener('click', event => {
        const toggle = event.target.closest?.('[data-workspace-toggle]');
        if (toggle) {
            const module = toggle.closest('[data-workspace-module]');
            if (module) {
                const collapsed = module.dataset.userCollapsed !== 'true';
                module.dataset.userCollapsed = String(collapsed);
                const content = module.querySelector('.workspace-module-content');
                if (content) content.hidden = collapsed;
                module.dataset.userTouched = 'true';
                toggle.setAttribute('aria-expanded', String(!collapsed));
            }
            return;
        }
        const link = event.target.closest?.('[data-node-id]');
        if (link && link.closest?.('#game-screen')) onSelectNode(Number(link.dataset.nodeId));
    });
    root.addEventListener('pointerover', event => {
        const link = event.target.closest?.('[data-node-id]');
        if (link && link.closest?.('#game-screen')) onHoverNode(Number(link.dataset.nodeId));
    });
    root.addEventListener('pointerout', event => {
        const link = event.target.closest?.('[data-node-id]');
        if (link && link.closest?.('#game-screen') && !link.contains(event.relatedTarget)) onHoverNode(null);
    });
    root.addEventListener('dblclick', event => {
        const link = event.target.closest?.('[data-node-id]');
        if (link && link.closest?.('#game-screen')) onLocateNode(Number(link.dataset.nodeId));
    });
    return { render };
}
