# TreeGrow AI Dataset Contract — Schema v1

状态：N1-A 契约基线，N1-C Collector & Validator 已实现。本文定义训练样本逻辑契约；采集器消费已规范化的 Schema v1 样本，不负责训练或自动推断数据来源。若源码事实与本文冲突，应先核对并修订契约，不得静默猜测字段。

## 1. 设计目标

数据集必须能够回答四个问题：

1. 这是哪一局、哪张地图、哪条规则版本下的局面？
2. 如何从数据确定性地恢复完整 TreeGrow 状态与地图拓扑？
3. 当时有哪些经过正式规则引擎确认的合法行动？
4. 每个监督标签来自哪里、代表什么、相对于谁？

样本保存可审计的原始局面，而不是只保存神经网络张量。模型输入张量应由版本化 Feature Encoder 从样本确定性生成。

## 2. 版本与身份

Schema v1 的必需身份字段：

| 字段 | 类型 | 说明 |
|---|---|---|
| schemaVersion | integer | 数据结构版本，当前为 1 |
| sampleId | string | 数据集内稳定唯一 ID |
| gameId | string | 完整对局的稳定分组 ID |
| positionIndex | integer | 局面在该对局中的序号 |
| rulesetId | string | 规则集身份，当前 Classic 使用 classic |
| rulesVersion | integer/string | 规则语义版本，必须由采集清单明确提供 |
| mapGeneratorVersion | string | 地图生成器版本 |
| featureVersion | string | 特征编码版本，与 schema 版本独立 |
| source | object | 样本来源及采集信息 |

schemaVersion、rulesVersion、mapGeneratorVersion 和 featureVersion 不可互相替代。不能从应用版本号推断规则版本，也不能把存档 schemaVersion 当作规则版本。

当前 N1 Position Suite 和 N1-D 导出样本使用 `featureVersion: "raw-state-v1"`，表示样本保存规范化地图与 GameState 原始状态，不包含模型张量。N2-C Feature Encoder 已实现：它将 raw-state-v1 派生为独立输出版本 `treegrow-hetero-graph-v1`，其版本覆盖 Area/Growth 节点特征顺序、关系类型、归一化、节点排序和边方向。派生张量不回写原始样本，Schema v1 的 `featureVersion` 仍记录输入数据格式；编码结果自身携带输出 featureVersion。不得将两种版本混用。

## 3. Schema v1 样本结构

~~~json
{
  "schemaVersion": 1,
  "sampleId": "classic-seed-123-game-0001-ply-0007",
  "gameId": "classic-seed-123-game-0001",
  "positionIndex": 7,
  "rulesetId": "classic",
  "rulesVersion": "classic-v1",
  "mapGeneratorVersion": "explicit-generator-version",
  "featureVersion": "raw-state-v1",
  "source": {
    "kind": "synthetic",
    "sourceId": "position-suite/quiet-001",
    "collectorVersion": "dataset-tool-v1",
    "createdAt": "2026-11-29T00:00:00.000Z"
  },
  "map": {
    "seed": 123,
    "areaCount": 50,
    "areaCenters": [[0, 0], [10, 0]],
    "adjacency": { "1": [2], "2": [1] }
  },
  "position": {
    "sideToMove": "red",
    "redBaseId": 1,
    "blueBaseId": 50,
    "gameState": {
      "nodes": [],
      "currentTurn": "red",
      "nodeIdCounter": 0,
      "isGameOver": false
    }
  },
  "legalActions": [
    { "parentNodeId": 1, "targetAreaId": 2 }
  ],
  "labels": {
    "teacherPolicy": null,
    "teacherValue": null,
    "outcome": null,
    "tactical": []
  },
  "splitGroupId": "map-seed-123"
}
~~~

以上仅为字段形状示例，不是可直接训练的真实样本；空状态和小地图不代表合法完整对局。

## 4. 地图与状态表示

### 4.1 地图拓扑

map.areaCenters 对应当前运行时传给 AI Worker 的区域中心数组；map.adjacency 对应规则引擎使用的区域邻接关系。区域 ID 按当前游戏约定从 1 开始，数组索引与区域 ID 的映射必须在编码器中显式处理。

第一版应存储完整的中心坐标和邻接表，不能只保存 seed。Seed 只有在生成器版本、参数和随机数实现均可复现时才足够；保存完整拓扑可避免未来生成器变化导致历史样本无法重建。若样本来自人工合成图且没有随机 seed，`map.seed` 可为 null，但必须保存完整地图拓扑、明确的 mapGeneratorVersion 和可追溯 sourceId。

当前 AI Worker 输入不包含完整 Voronoi 多边形几何，因此 Schema v1 不要求多边形顶点、边界长度或面积等字段。未来若增加这些特征，必须提升 featureVersion，并明确来源和计算方法。

### 4.2 游戏状态

position.gameState 使用当前 GameState.toJSON() 的语义快照：

- nodes：节点数组，包含 id、x、y、owner、parentId、childrenIds、isRoot、hasUsedRootGrowth、isDestroyed、isFrozen、areaId。
- currentTurn：状态中的当前行动方。
- nodeIdCounter：节点 ID 计数器。
- isGameOver：终局状态。

redBaseId、blueBaseId 是 AI 输入快照的重要上下文，单独存储在 position 中。样本校验必须要求 position.sideToMove 与 position.gameState.currentTurn 一致。若未来训练需要分析非当前行动方视角，应显式增加分析视角字段，不能覆盖原始行动方。

节点快照是规则状态的来源；图神经网络的 Area/Growth 节点、边和张量均为派生数据，不应重复作为权威状态持久化。

## 5. 合法行动契约

合法行动由当前版本的正式规则引擎和 AI Adapter 生成。Schema v1 的 Classic 生长行动使用：

~~~json
{
  "parentNodeId": 12,
  "targetAreaId": 19
}
~~~

行动身份由 parentNodeId + targetAreaId 组成，与当前 Adapter 的 move key 语义一致。坐标是地图展示/执行的派生数据，不作为行动身份字段。

约束：

- legalActions 必须完整、去重，并保持采集时的确定性顺序。
- 每个行动必须能通过同一 rulesVersion 的正式规则验证。
- 训练时不得让 Policy Head 生成或扩大合法行动集合。
- 若局面无合法行动，允许空数组；必须保留该事实，不能伪造占位行动。
- 行动集合应能从状态和地图重新计算；存储它是为了校验、训练对齐和审计，不取代规则引擎。

## 6. 标签契约

所有标签均可缺省或为 null。每种标签必须携带来源和视角；缺少来源的标签不得进入训练。

### 6.1 Teacher Policy

teacherPolicy 表示教师搜索对当前合法行动的偏好分布或排序，不代表客观最优策略。

建议形状：

~~~json
{
  "kind": "search-root-distribution",
  "teacherId": "classic-expert-search-v1",
  "perspective": "red",
  "temperature": 1.0,
  "actions": [
    { "action": { "parentNodeId": 12, "targetAreaId": 19 }, "probability": 0.7 },
    { "action": { "parentNodeId": 13, "targetAreaId": 20 }, "probability": 0.3 }
  ]
}
~~~

概率分布必须只覆盖 legalActions，且总和在数值容差内为 1。若现有搜索只能提供最终选中行动，数据只能标记为 kind: chosen-action 的单动作监督，不能伪装成搜索访问分布。当前 SearchEngine 是否能稳定导出根行动分布，仍需单独验证。

### 6.2 Teacher Value

teacherValue 是教师搜索对局面的估值，不是真实胜率。必需记录 teacherId、perspective（red 或 blue）、value（原始数值）、scale（例如当前评估器原始分值或归一化区间），以及可用时的 depth 和 budget。

不得把不同尺度的评估值直接混合训练；归一化方式必须写入训练配置和数据版本。

### 6.3 Outcome

outcome 仅来自完整且结果已确认的对局。建议使用明确的绝对阵营结果：

~~~json
{
  "winner": "red",
  "result": "win",
  "perspective": "red",
  "value": 1,
  "termination": "ruleset-terminal",
  "gameComplete": true
}
~~~

若为平局，winner 为 null、result 为 draw、value 为 0。未完成对局、被中断对局和无法确认结果的记录不得伪装成输赢标签。训练目标如需转换为当前行动方视角，应在训练时显式变换并保留原始绝对结果。

### 6.4 Tactical Labels

战术标签只记录可验证事实，不把教师主观判断包装成事实。每个标签至少包含 name（如 immediate-win、mandatory-defense、root-loss-threat、cascade-loss）、value、perspective、verifier（规则引擎、穷举验证器或人工审核）和可选的 verificationDepth。

有限深度未找到战术不等于证明不存在该战术；需区分 false 与 unknown/not-searched。

## 7. 来源、去重与数据集切分

source.kind 第一版允许：

- synthetic：确定性构造的测试局面；
- save-history：从经验证存档/棋谱恢复的历史局面；
- manual：人工构造并经规则校验的局面；
- teacher-search：由教师搜索补充的标签。

来源必须包含可追溯 ID。真实存档导入前应剔除昵称、账号、文件路径等非训练必要信息；数据集不保存个人身份信息。若采集器能提供归档级身份，可在 source 中附加可选的 archiveId / sourceArchiveId 或 archiveSha256 / sourceArchiveSha256。它们用于识别来自同一原始归档的样本；不能把通用 sourceId 自动解释为归档 ID。

训练/验证/测试切分以关联分组为边界：相同 gameId、splitGroupId 或 mapGeneratorVersion + map.seed 的样本必须进入同一 split；若显式提供归档级 source 字段，也必须保持在同一 split。相同规范化地图与 position 状态不得跨 split，即使 sampleId、标签、source 元数据或对象键顺序不同。实现时将三个键通过并查集求传递闭包，避免不同身份字段之间的间接关联造成泄漏。禁止按单条 position 随机切分。独立分组不足三个时，拒绝生成虚假的空验证集/测试集。

建议使用规范化内容哈希生成去重指纹，但哈希算法、规范化字段集合和版本必须固定；哈希不是样本身份或数据来源的替代品。

## 8. 校验规则与拒绝策略

Schema v1 校验器至少检查：

1. 所有版本字段存在且类型正确；未知 schemaVersion 必须拒绝。
2. 地图区域数、中心坐标、邻接表引用范围一致；邻接关系符合当前地图规则的对称性要求。
3. 节点 ID 唯一，owner 合法，areaId 有效，父子引用一致，根节点与 parentId 语义一致。
4. sideToMove 与 gameState.currentTurn 一致；基地 ID 合法且不同。
5. legalActions 去重，引用存在的存活己方父节点，目标区域有效。
6. Policy 标签只引用合法行动，概率有限、非负且归一化。
7. Value 标签具有明确 perspective、scale 和 teacher provenance。
8. Outcome 只允许来自完整且结果确认的对局。
9. splitGroupId 必须存在，防止样本被无意随机拆分。
10. 缺失的地图生成器版本、规则版本或特征版本不得静默填默认值。

校验失败的样本应进入隔离报告，不得静默丢弃或自动修补权威状态。

## 9. N1-A 与后续实现边界

本文件只完成数据契约，不意味着 N1 完成。后续分项：

- N1-B — Position Suite：建立固定局面目录、分类、稳定 ID、来源与预期战术事实。
- N1-C — Collector & Validator：实现通用 Schema v1 批量采集 API、正式规则/合法行动复核、结构化隔离报告和 JSON CLI；不同来源需先由专用适配器规范化为 Schema v1。
- N1-D — Split & Export：实现按 gameId、splitGroupId 和 mapGeneratorVersion+seed 传递关联分组的数据切分、SHA-256 Manifest、可复现 JSON 导出和重新加载校验。

在 N1-C 开始前，必须先核实实际地图生成器版本的来源，以及现有 SearchEngine 是否能输出根行动分布；不能在 Schema 消费端猜测这两项信息。

N1-A 验收：字段语义明确；与当前 GameState、AI Worker、MatchHistory 和存档字段的映射已核对；教师估值、策略分布和终局结果没有混淆；尚未引入运行时代码或模型依赖。
