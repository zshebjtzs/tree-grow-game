import { DIFFICULTY_LEVELS } from './DifficultyProfiles.js';
import { AI_PROVIDER_REGISTRY } from './AIProviderRegistry.js';
import { createAIRequestIdentity, withAIRequestIdentity } from './AIRequestIdentity.js';

console.log('【AI 追踪 0】AIWorker 脚本已被浏览器成功加载！');

let activeRequestIdentity = null;

function postWorkerMessage(identity, payload) {
    if (!identity) return;
    try {
        self.postMessage(withAIRequestIdentity(identity, payload));
    } catch (error) {
        console.error('AI Worker 无法发送响应:', error);
    }
}

self.onerror = function(message, source, lineno) {
    console.error('❌【AI Worker 致命报错】:', message, '行号:', lineno);
    postWorkerMessage(activeRequestIdentity, {
        error: String(message || 'AI Worker 发生未捕获错误')
    });
};

self.onmessage = function(event) {
    const request = event.data;
    let identity = null;
    try {
        identity = createAIRequestIdentity(request);
        activeRequestIdentity = identity;
        const {
            gameStateData, adjacency, areaCenters, difficulty,
            playerSide, redBaseId, blueBaseId, modeId, rulesetId, aiProviderId, rulesetConfig
        } = request;

        if (!gameStateData || typeof gameStateData !== 'object' ||
            !adjacency || typeof adjacency !== 'object' || Array.isArray(adjacency) ||
            !Array.isArray(areaCenters) ||
            !areaCenters.every(center => Array.isArray(center) && center.length >= 2 &&
                Number.isFinite(center[0]) && Number.isFinite(center[1])) ||
            !['red', 'blue'].includes(playerSide) ||
            !DIFFICULTY_LEVELS.includes(difficulty) ||
            !Number.isInteger(redBaseId) || !Number.isInteger(blueBaseId)) {
            throw new TypeError('AI 请求数据字段无效');
        }

        const provider = AI_PROVIDER_REGISTRY.create(aiProviderId, {
            modeId, rulesetId, difficulty, adjacency, areaCenters, rulesetConfig
        });
        postWorkerMessage(identity, {
            type: 'progress',
            progress: { phase: 'starting' }
        });
        const result = provider.decide({
            gameStateData: { ...gameStateData, redBaseId, blueBaseId },
            playerSide,
            onProgress: progress => postWorkerMessage(identity, {
                type: 'progress', progress
            })
        });
        postWorkerMessage(identity, {
            type: 'decision',
            moveType: result.move?.type || 'growth',
            parentNodeId: result.move?.parentNodeId ?? null,
            targetAreaId: result.move?.targetAreaId ?? null,
            nodeId: result.move?.nodeId ?? null,
            parentId: result.move?.parentId ?? null,
            childId: result.move?.childId ?? null,
            explanation: result.explanation,
            searchStats: result.searchStats
        });
    } catch (error) {
        console.error('❌【AI 计算过程报错】:', error);
        postWorkerMessage(identity, { error: error?.message || String(error) });
    } finally {
        if (activeRequestIdentity === identity) activeRequestIdentity = null;
    }
};
