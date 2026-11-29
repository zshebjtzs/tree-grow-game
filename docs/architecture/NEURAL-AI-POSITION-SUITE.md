# TreeGrow Neural AI — Position Suite v1

状态：N1-B 固定局面集建设完成，进入验收。当前套件包含 25 条确定性局面，覆盖合成拓扑与生产 Voronoi 地图；所有局面均由正式规则语义构造，并纳入快照重放、合法行动、地图拓扑和 Schema v1 样本结构测试。

本文件定义 N1-B 的固定回归资产。它不是 N1-C 通用采集器，也不意味着这些样本已经拥有教师策略、教师估值或完整对局结果标签。

## 1. 目标与边界

Position Suite 用于：

- 固定局面上的规则与战术回归；
- 后续 Feature Encoder 的输入一致性测试；
- Value / Policy 离线对照时提供稳定、可复现的状态集合；
- 验证正式规则引擎生成的合法行动集合；
- 为 N1-C Collector & Validator 提供 Schema v1 样本形状基线。

本阶段不生成教师搜索标签，不训练模型，不运行 AI-vs-AI、自我对弈或锦标赛。合法行动的权威来源仍是 TreeGrow Adapter 与正式 RuleEngine。

## 2. 固定局面目录

固定局面由 \`createNeuralAIPositionFixtures()\` 返回；\`createBenchmarkPositionFixtures()\` 仍只返回原有四条性能 benchmark，不改变既有性能基线。

### 2.1 性能 benchmark 与战斗回归（5 条）

| Fixture ID | 覆盖 | 关键验证 |
|---|---|---|
| \`benchmark-sparse-v1\` | 稀疏扩张 | 合法稀疏拓扑与长程根枝 |
| \`benchmark-quiet-v1\` | 安静扩张 | 双方多分支结构 |
| \`benchmark-branching-v1\` | 分支结构 | 多路线扩张 |
| \`benchmark-combat-v1\` | 战斗正例 | 合法攻击触发整棵防守根树级联摧毁 |
| \`benchmark-combat-safe-v1\` | 战斗反例 | 攻击分叉祖先的一个子枝，只删除该子树，保留祖先、兄弟子枝与根节点 |

其中前四条仍是性能 microbenchmark 的唯一输入；第五条只加入 Position Suite，不改变性能基线。

### 2.2 人工设计的战术与拓扑局面（8 条）

| Fixture ID | 类别 | 预期事实 |
|---|---|---|
| \`synthetic-midgame-balanced-v1\` | 平衡中盘 | 双方均有多条可扩展分支 |
| \`synthetic-midgame-branching-v1\` | 中盘分支 | 双方均存在多分支与多路线选择 |
| \`synthetic-frontier-contest-v1\` | 前线竞争 | 双方沿相对路线推进，形成空间竞争 |
| \`synthetic-multi-branch-pressure-v1\` | 多分支压力 | 双方多分支结构并存 |
| \`synthetic-mandatory-defense-v1\` | 必须防守 | 蓝方下一手可直接攻击红方基地；红方可攻击入侵链节点并级联移除蓝方根树 |
| \`synthetic-full-board-endgame-v1\` | 满盘残局 | 红方恰有一个合法行动，且该行动直接获胜 |
| \`synthetic-grid-complex-topology-v1\` | 复杂拓扑 | 5×10 正交网格上的多分支状态 |
| \`synthetic-low-mobility-endgame-v1\` | 低行动数残局 | 红方恰有一个合法延伸行动，目标区域为 49 |

这些局面均使用显式边列表构造。构造器在创建每个生长节点前调用 RuleEngine；若某条边不合法，fixture 创建立即失败，不会把非法状态写入测试集。

### 2.3 生产 Voronoi 地图（12 条）

**开局局面（4 条）**

- \`generated-voronoi-opening-seed-20261129-v1\`
- \`generated-voronoi-opening-seed-20261130-v1\`
- \`generated-voronoi-opening-seed-20261131-v1\`
- \`generated-voronoi-opening-seed-20261132-v1\`

**中盘局面（8 条）**

- \`generated-voronoi-midgame-seed-20261133-v1\`
- \`generated-voronoi-midgame-seed-20261134-v1\`
- \`generated-voronoi-midgame-seed-20261135-v1\`
- \`generated-voronoi-midgame-seed-20261136-v1\`
- \`generated-voronoi-midgame-seed-20261137-v1\`
- \`generated-voronoi-midgame-seed-20261138-v1\`
- \`generated-voronoi-midgame-seed-20261139-v1\`
- \`generated-voronoi-midgame-seed-20261140-v1\`

开局样本从生产 MapManager 生成地图后，双方各建立第一条根枝。中盘样本在每张地图的图直径路径两端放置双方基地，并沿路径各自扩张三步。地图种子、生成器版本、原始 seeds、区域中心和邻接表均被保存；测试逐张重建地图并比较完整拓扑。

同一地图种子派生的局面共享 \`splitGroupId\`。当前每个生产地图只对应一个固定局面；未来若从同一地图生成更多局面，必须沿用该 seed 的分组 ID。

## 3. 覆盖矩阵

| 类别 | 覆盖情况 | 验证方式 |
|---|---|---|
| Opening / Early Growth | 已覆盖 | 多 seed 生产地图开局、双方根枝 |
| Quiet Expansion | 已覆盖 | quiet benchmark 与中盘扩张 |
| Branching | 已覆盖 | 合成多分支与生产中盘 |
| Spatial Contest | 已覆盖 | 前线竞争、生产地图直径路径 |
| Root Threat | 已覆盖 | 基地可被下一手直接攻击的防守局面 |
| Cascade | 已覆盖正反例 | 根树级联摧毁、分叉祖先保护 |
| Defense | 已覆盖 | 威胁行动与合法反击均由规则模拟验证 |
| Endgame | 已覆盖 | 满盘唯一胜着、低行动数唯一延伸 |
| Complex Topology | 已覆盖 | 5×10 网格与生产 Voronoi 邻接 |
| Map Generalization | 已覆盖基础样本 | 12 个独立生产地图 seed；尚不等于统计意义上的泛化评估 |

总量：**25 条固定局面**（4 条性能 benchmark + 1 条战斗反例 + 8 条人工设计局面 + 12 条生产 Voronoi 局面）。

## 4. Schema v1 样本映射

\`createNeuralAIPositionSamples()\` 将 25 条 fixture 映射为 Schema v1 样本结构，包含：

- 身份：\`schemaVersion\`、\`sampleId\`、\`gameId\`、\`positionIndex\`；
- 规则与地图版本：\`rulesetId\`、\`rulesVersion\`、\`mapGeneratorVersion\`、\`featureVersion\`；
- 来源：结构化 \`source\`、稳定 \`sourceId\`、\`collectorVersion\`；
- 地图：seed（合成图为 null）、areaCount、areaCenters、完整 adjacency；
- 状态：sideToMove、双方基地 ID、完整 GameState 快照；
- 行动：由正式 AI Adapter / RuleEngine 生成的完整 \`legalActions\`；
- 标签：teacherPolicy、teacherValue、outcome 显式为 null；已验证战术事实单独写入 tactical；
- 数据隔离：稳定 \`splitGroupId\`。

当前 \`featureVersion\` 固定为 \`raw-state-v1\`，表示样本只包含规范化原始状态，尚未生成任何模型张量。未来实现 Feature Encoder 时必须使用新的、明确的版本号，不能把原始状态版本伪装成已实现的异构图编码器。

N1-B 的样本映射是固定 fixture 的确定性序列化视图，不是通用 Collector 或完整 Schema Validator；后两者属于 N1-C。

## 5. 验证与拒绝原则

自动化测试覆盖：

1. 25 条 fixture 的 ID 唯一、分类非空、版本字段有效；
2. 地图邻接对称、无重复边、区域中心有效；
3. 所有状态可从 GameState 快照恢复，并按正式生长规则逐节点重放；
4. 合法行动集合非空、确定、无重复，并逐项通过正式规则验证；
5. 根树级联摧毁正例、分叉保护反例；
6. 必须防守局面的对手即时基地威胁与防守反击；
7. 满盘残局的唯一立即胜着、低行动数残局的唯一合法延伸；
8. 生产 Voronoi 地图可由原始 seeds 重建，拓扑和区域中心完全一致；
9. Schema v1 样本身份、来源、版本、状态、合法行动、标签占位和 splitGroupId 字段齐全；
10. 数据样本中的 legalActions 与 Adapter 实时生成结果完全一致。

任何非法父子边、无法重放的状态、无法重建的地图或不一致的合法行动都应使测试失败；不得静默修补权威状态。

## 6. N1-B 验收状态

- [x] 固定局面达到 20–30 条目标；当前为 25 条。
- [x] 每条局面有稳定 ID、分类和可追溯来源。
- [x] 规则集、规则版本、地图生成器版本均显式记录。
- [x] 每条局面具备完整地图与 GameState 快照。
- [x] 每条局面具备正式规则生成的合法行动集合。
- [x] 所有状态通过规则重放与快照恢复。
- [x] 战斗级联正反例均有独立验证。
- [x] 防守、残局、低行动数和复杂拓扑均有独立验证。
- [x] 生产 Voronoi 开局与中盘局面覆盖 12 个独立 seed，并可重建。
- [x] Schema v1 样本必需字段齐全，splitGroupId 有明确分组策略。
- [x] 自动化回归覆盖上述验收点。

N1-B 完成后，下一阶段为 N1-C Collector & Validator。N1-C 应实现通用数据采集与拒绝报告，不应把本文件中的固定 fixture 构造逻辑扩展成训练数据生成器。

## 7. 明确未包含的工作

- 教师搜索 Policy 分布、Teacher Value 和真实 Outcome 标签；
- 通用 Collector、Schema Validator；
- 数据集 train/validation/test 导出流水线；
- Feature Encoder 的实际张量定义与实现；
- 任何模型训练、推理或 AI-vs-AI 实验。

以上分别属于 N1-C、N1-D 和后续 N2+ 阶段。
