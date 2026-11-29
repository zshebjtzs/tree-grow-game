# TreeGrow Neural AI — Position Suite

状态：N1-B 进行中。本轮将固定局面集扩展为 9 条回归局面：4 条既有性能 benchmark、1 条战术反例和 4 张生产 Voronoi 地图。代码与测试已更新，最终验收以对应 CI 结果为准。Position Suite fixture 不是自动等同于已验收的训练样本。

## 1. 目标与边界

Position Suite 是一组版本化、可恢复、可审计的固定局面，用于：

- 神经网络特征编码器的确定性回归；
- Value / Policy 输出的离线对照；
- 战术识别与合法行动集合的回归；
- 后续采集器、校验器和数据导出的输入。

本阶段只构建固定局面资产，不生成教师标签，不训练模型，不运行 AI-vs-AI、自我对弈或锦标赛。规则引擎是合法行动集合的唯一权威来源。

## 2. 已发现的可复用局面

当前四种确定性 benchmark 局面已提取到 `scripts/ai-position-fixtures.js`，`scripts/benchmark-ai.js` 与测试共用同一构造来源：

| Fixture ID（暂定） | 现有名称 | 覆盖意图 | 当前用途 | 尚未满足的 Position Suite 要求 |
|---|---|---|---|---|
| `benchmark-sparse-v1` | sparse | 稀疏基础结构 | 搜索性能基准、规则回归 | 已登记分类和合成来源；尚缺完整 Schema 元数据、splitGroupId 和战术事实标签 |
| `benchmark-quiet-v1` | quiet | 双方相对安静的分支扩张 | 搜索性能基准、规则回归 | 已验证当前快照可按规则重放；尚缺完整 Schema 元数据、splitGroupId 和战术事实标签 |
| `benchmark-branching-v1` | branching | 多分支结构与行动选择 | 搜索性能基准、规则回归 | 已验证当前快照可按规则重放；尚缺复杂拓扑、完整 Schema 元数据和战术事实标签 |
| `benchmark-combat-v1` | combat | 双方结构接近的战斗局面 | 搜索性能基准、规则回归、根节点级联正例 | 已验证蓝方存在攻击区域 15 的合法行动，模拟后红方根树被完整摧毁；仍缺反例与更丰富战术类别 |
| `generated-voronoi-opening-seed-20261129-v1` | generated-opening | 生产 Voronoi 地图上的开局扩张 | 地图生成器可复现性、规则回归 | 已记录 map seed、MAP_GENERATOR_VERSION、原始 seeds、区域中心和邻接；仍缺完整 Schema 样本字段与更多真实地图种子 |

上述 ID 已成为当前测试资产的稳定标识。四条性能 benchmark 与一条战术反例使用合成图拓扑；另外四条局面分别由生产 `MapManager` 使用不同 seed 生成，并通过保存的原始 seeds 逐条重建验证。当前 fixture 已提供地图邻接、区域中心、GameState 快照、分类和来源；Schema v1 还要求完整样本身份、合法行动记录和 splitGroupId。

## 3. 目标覆盖矩阵

正式套件至少覆盖以下类别。一个局面可以属于多个类别，但每个类别必须有独立可验证的断言。

| 类别 | 核心问题 | 必需验证 |
|---|---|---|
| Opening / Early Growth | 初期根节点与分支如何扩张 | 双方根节点存在；行动方与状态一致；合法行动完整 |
| Quiet Expansion | 无直接接触时的结构扩张 | 父子关系一致；候选行动不重复 |
| Branching | 多个父节点均可继续生长 | 行动覆盖不同父节点；目标区域合法 |
| Spatial Contest | 关键区域与路线竞争 | 邻接关系有效；空间阻断事实可复现 |
| Root Threat | 根节点受到直接或间接威胁 | 根节点身份与风险断言由规则模拟验证 |
| Cascade | 摧毁导致后代连锁移除 | 删除集合与树结构一致；无悬空父子引用 |
| Defense | 必须防守与进攻取舍 | 对手威胁及应对结果由有限规则模拟验证 |
| Endgame | 低行动数或终局附近 | 终局标记、合法行动为空等状态语义正确 |
| Complex Topology | 不规则邻接与多根/多分支组合 | 区域 ID 映射、连通性和邻接约束正确 |

首批建议目标为 20–30 个高质量局面，而不是先追求数量。每个类别至少有一个最小回归样本；高风险战术类别应有正例和反例，避免测试只覆盖单一方向。

## 4. 单个 Position Suite 条目

每个正式条目应映射到 Dataset Schema v1，至少包含：

- 稳定的 `sampleId`、`gameId`、`positionIndex`；
- `rulesetId`、`rulesVersion`、`mapGeneratorVersion`、`featureVersion`；当前规则来源已显式提供 `RULESET_ID = classic`、`RULES_VERSION = 1`，地图来源已显式提供 `MAP_GENERATOR_VERSION = 1`；fixture 序列化时将地图生成器版本转换为 Schema v1 要求的字符串类型。
- 完整地图区域中心和邻接表；
- 完整 GameState 快照、`sideToMove`、双方基地 ID；
- 正式规则引擎生成的完整 `legalActions`；
- 分类标签、构造来源、可复现说明；
- 可验证的预期事实（例如立即胜利存在/不存在、某行动是否触发根节点损失）及其验证器；
- 稳定的 `splitGroupId`。

测试条目可以暂时不含 Teacher Policy、Teacher Value 和 Outcome。缺少标签不影响它作为规则/编码器回归样本，但不得伪装成可直接监督训练的完整样本。

## 5. 构造与验收原则

1. 优先复用现有 benchmark fixture 与正式 `GameState`、`RuleEngine`、AI Adapter；避免再造一套规则。
2. 每个 fixture 必须从完整状态恢复，并通过状态结构校验。
3. 合法行动必须由正式规则引擎生成；不能根据邻接表手写一份看似合理的行动列表。
4. 对战术事实必须保存验证方法。未搜索或未证明的事实标记为 unknown，不得写成 false。
5. 地图生成器版本、规则版本等元数据必须来自源码或明确版本常量；来源未核实时保持阻塞，不填猜测值。
6. 同一地图/对局派生的局面共享 `splitGroupId`，避免数据泄漏。
7. 每次修改 fixture 时更新稳定 ID 对应的预期结果，并执行局面集回归。

## 6. N1-B 完成条件

- [ ] 固定局面目录达到首批覆盖目标，且每条有稳定 ID。
- [x] 当前 9 条候选局面的地图和 GameState 均纳入确定性恢复与规则重放测试。
- [x] 当前 9 条局面的合法行动集合由 AI Adapter / 正式规则引擎生成，并验证非空、确定性和规则合法性。
- [x] 根树级联摧毁具备正例和反例：分别验证整棵根树被移除，以及普通分支被移除但根节点保留。
- [ ] 每条记录来源、版本字段和 splitGroupId。
- [ ] 提供自动化回归测试，检测快照、合法行动及预期事实变化。
- [ ] 文档中的 fixture 状态与实际测试资产一致。

## 7. 已完成的 N1-B 子工作

- 将四个 benchmark 局面提取到 `scripts/ai-position-fixtures.js`，benchmark 与回归测试共用同一数据源；生产 Voronoi 局面只进入完整 Position Suite，不加入搜索微基准，避免改变现有性能基线的运行成本。
- 新增四个基于生产 `MapManager` 的确定性 Voronoi 开局局面，使用 seeds `20261129`、`20261130`、`20261131`、`20261132`；分别记录原始 seeds、地图尺寸、区域中心、邻接和地图生成器版本，并逐条验证通过原始 seeds 可重建相同拓扑。它们只纳入完整回归集，不纳入 `createBenchmarkPositionFixtures()` 的搜索性能微基准。
- 在 `RuleEngine.js` 显式导出 `RULESET_ID` 与 `RULES_VERSION`，为后续数据样本提供规则版本来源。
- 为全部 9 个局面登记稳定 ID、覆盖分类和结构化来源标识；新增的 `combat-safe` 战术反例只进入 Position Suite，不改变既有四条性能 benchmark 的样本集合。
- 新增并扩展 `tests/ai-position-suite.test.js`：验证地图邻接对称性、区域中心、GameState 快照往返、按正式生长规则逐节点重放、合法行动集合确定性和合法性；同时验证根树级联摧毁正例与分支损失但根节点存活的反例。
- 修正 sparse fixture：原蓝方分支从区域 27 指向区域 37，但两区域在该合成拓扑中并不相邻；现改为区域 40，并同步坐标。该修正避免将非法状态继续作为基准输入。

## 8. 当前阻塞与下一步

- 当前 9 个局面中 5 个仍是合成图拓扑，4 个来自生产 Voronoi 地图；后续仍需增加更丰富的生产地图状态，而不只是开局。
- 需要核实规则版本和地图生成器版本的真实来源；不得根据 package 版本或存档版本推断。
- 当前局面为 9 条；Cascade / Root Threat 已有正例与反例：反例通过分叉祖先保护未受攻击的兄弟子枝，但尚未覆盖经过验证的 Defense、Endgame 和复杂拓扑局面。
- 还没有 Schema v1 完整记录、splitGroupId 和经过验证的战术事实标签。
- 下一步先确认本轮 CI 对新增测试的实际执行结果，再补充真实地图上的中盘/残局状态、Defense 与复杂拓扑用例。

N1-B 未完成前，不开始 N1-C 的通用数据采集器，也不开始模型训练。
