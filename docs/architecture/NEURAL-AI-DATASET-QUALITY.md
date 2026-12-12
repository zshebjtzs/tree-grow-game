# Neural AI Dataset Quality Analysis

状态：N1-E 已实现并扩展。本文说明 Schema v1 数据质量分析器的指标语义、限制和 CLI。

质量报告包含 `analyzerVersion` 与 `datasetContentSha256`，可与 Manifest / Split Audit 对应。 多阶段准入状态（Policy / Value / Joint）及旧 `canTrain` 兼容语义见 [NEURAL-AI-TRAINING-READINESS.md](./NEURAL-AI-TRAINING-READINESS.md)。Manifest v2 的数据集身份、版本边界、来源证据和冻结约束见 [NEURAL-AI-DATASET-MANIFEST.md](./NEURAL-AI-DATASET-MANIFEST.md)。

## 1. 目标与边界

N1-E 在既有 N1-C Collector、N1-D Splitter 和 save-history collector 之上提供独立诊断。它回答：

- 样本来自多少局、多少地图 seed、多少不可拆分组？
- 局面结构和合法行动规模覆盖范围如何？
- Teacher Policy、Teacher Value、Outcome 与 Tactical Labels 分别覆盖多少？
- 教师搜索的完成深度、节点数、耗时和战术准备状态如何分布？
- Policy 行动是否属于样本记录的合法行动，标签视角和终局结果是否自洽？
- 当前数据是否满足现有分组切分器的最低结构条件？

分析器不修改样本、不生成标签。除原有统计诊断外，v2 会对每条样本重新调用 N1-C 的正式 `validateNeuralAISample()`；该 Validator 使用 `GameState.fromJSON()` 和 `TreeGrowAIAdapter` / 正式规则路径复核状态与合法行动。输入仍应是 Schema v1 数据集，但分析器会独立报告其中发现的无效样本。

## 2. CLI

\`\`\`bash
npm run analyze:ai-dataset-quality -- \\
  --input ./dataset/save-history.json \\
  --output ./dataset/save-history.quality-report.json \\
  --batch-id manual-import-001
\`\`\`

- \`--input\`：必需，Schema v1 \`{ "schemaVersion": 1, "samples": [...] }\` 文件。
- \`--output\`：可选；默认写入 \`<input>.quality-report.json\`。
- \`--batch-id\`：可选，写入报告用于追踪批次。
- 输出目录不存在时自动创建。
- 正常完成且没有完整性错误时退出码为 0；发现完整性错误时仍写出报告并以退出码 2 结束；输入格式或执行失败时退出码为 1。

Node API：

\`\`\`js
import { analyzeNeuralAIDataset } from './scripts/analyze-ai-dataset-quality.js';

const report = analyzeNeuralAIDataset(samples, { batchId: 'manual-import-001' });
\`\`\`

## 3. 报告结构

报告版本：\`neural-ai-data-quality-v2\`。v2 保留既有统计字段，并增加正式 Validator 复核、按标签的有效/无效覆盖率、行动方分布和集中度统计。

### 3.1 Summary 与独立性

- \`sampleCount\` / \`uniqueSampleIdCount\`：样本总数和唯一 ID 数。
- \`uniqueGameCount\`：不同 \`gameId\` 数。
- \`uniqueMapCount\`：不同 \`mapGeneratorVersion + map.seed\` 数；无 seed 的样本计入 \`unknown\` 分布，不伪造地图身份。
- \`uniqueMapTopologyCount\`：按区域数量、中心坐标和邻接表计算的不同拓扑数。
- \`independentGroupCount\`：复用 N1-D 的关联语义，对相同 \`gameId\`、\`splitGroupId\`、\`mapGeneratorVersion + map.seed\` 做传递合并后的独立组数。
- \`largestGameShare\`、\`largestMapShare\`、\`largestSplitGroupShare\`：最大单一来源占总样本比例。
- \`duplicatePositionStateCount\`：地图、完整 position 快照和 legalActions 完全相同的重复状态数。该项是重复诊断，不自动删除样本。

\`gameId\`、\`splitGroupId\` 或地图 seed 的任何关联都会把样本合并到同一独立组。增加同一局的更多位置不会增加独立组数。

### 3.2 局面结构多样性

对每个样本计算并报告 min / median / p95 / max：

- \`liveNodeCount\`：未标记摧毁的节点数。
- \`occupiedAreaCount\`：存活节点占据的不同区域数。
- \`rootCount\`、\`redRootCount\`、\`blueRootCount\`：存活根节点数量。
- \`frozenNodeCount\`：冻结节点数量。
- \`branchingNodeCount\`、\`maxChildren\`：存在多个子节点的节点数及最大子节点数。
- \`maxTreeDepth\`：根据 parentId 计算的最大树深度；无法确定的循环深度不计入数值统计。
- \`legalActionCount\`：样本记录的合法行动数量。\n- \`sideToMoveCounts\`：当前行动方分布；分母为可解析样本数，不将缺失行动方填成 red 或 blue。

这些是可复现的结构描述，不直接等同于开局/中盘/残局分类、战术难度或局面强弱。

### 3.3 标签覆盖与一致性

报告分别统计：

- \`teacherPolicy\`
- \`teacherValue\`
- \`outcome\`
- \`tactical\`

Policy 检查：
- \`chosen-action\` 必须恰好包含一个行动。
- 每个策略行动必须出现在该样本 \`legalActions\` 中。
- 概率必须有限、非负；存在行动时概率和必须为 1（容差 \`1e-6\`）。
- \`perspective\` 必须与 \`position.sideToMove\` 一致。
- 报告教师 ID、策略标签类型、行动合法率，以及所选行动父节点是 root / non-root 的分布和父节点深度统计。

Outcome 检查：
- \`gameComplete\` 必须为 true。
- \`win\` 的 winner、perspective 和 value 必须一致：胜者视角为 +1，另一方视角为 -1。
- \`draw\` 必须为 winner=null、value=0。
- 不一致标签记为完整性错误，不尝试自动修复。

Tactical Labels：
- 只统计样本显式提供的 \`labels.tactical\`。
- 不从 \`tacticalDecisionComplete\`、搜索深度或局面外观推断某种战术存在或不存在。
- 没有战术标签会产生覆盖不足警告，但不会单独阻止结构性切分或训练。

标签覆盖明细使用 `coverageDetails`，每类标签均报告：
- `denominator`：全部输入样本数。
- `presentCount` / `missingCount`：显式存在与缺失的样本数。
- `validCount` / `invalidCount`：正式 Validator 判定有效与无效的标签样本数。
- `coverageRate` / `validCoverageRate`：分别以全部样本为分母计算的比例。

缺失标签不自动视为错误，也不会伪装成零值。另提供 Teacher Value 的 teacherId / scale 分布，以及 Tactical Label 的 verifier / value / perspective 分布。

### 3.5 正式样本 Validator 复核（v2）

`validation` 对每条样本调用 `validateNeuralAISample()`，并提供：

- `summary.sampleCount`、`validSampleCount`、`invalidSampleCount`、`errorCount`。
- `errorCodeCounts`：按稳定 Validator 错误码排序汇总。
- `errors`：每条错误包含原始错误字段、分类、`sampleId` 和 `recordIndex`。

错误分类包括：
- `schema-structure`：字段形状、必需字段等结构问题。
- `version-compatibility`：未知 Schema、Ruleset 或 Rules 版本。
- `map-semantic`：地图引用、邻接和区域占用等问题。
- `state-semantic`：GameState 重建、根节点和行动方一致性问题。
- `legal-action`：存储行动集合与权威 Adapter 结果不一致。
- `policy-label`、`value-label`、`outcome-label`、`tactical-label`：监督标签契约问题。

Validator 不修复或删除样本。分析器将这些错误并入顶层 `errors`，因此无效样本会阻止当前结构性 readiness。缺失标签与格式错误标签仍需区分：缺失可以是合法的部分监督，格式错误则是完整性错误。

### 3.6 行动方、Teacher 与战术分布（v2）\n\n- \`summary.concentration\` 给出 game、map seed、最大不可拆分组、side to move、Policy Teacher、Value Teacher 的头部集中度。每项均包含 topKey、count、denominator 和 share；没有可用观测时 share 为 null。\n- \`labels.teacherValue\` 统计 Value Teacher ID 和估值 scale。\n- \`labels.tactical\` 统计显式战术标签的 verifier、value 和 perspective。\n- 集中度统计是原始描述量，不新增训练硬门槛；小样本应结合 denominator 阅读，不把比例误解为稳定总体估计。\n\n### 3.7 教师搜索诊断

统计 \`completedDepth\`、\`nodes\`、\`elapsedMs\`、\`configuredTargetMs\`、\`preparationComplete\` 和 \`tacticalDecisionComplete\`。

这些指标描述教师搜索过程，不证明教师行动最优，也不直接衡量棋力。采集器还会保留 AIController 已有的 decisionReason 与战术信号遥测（如立即胜利、结构性防守/风险、二步强制胜利、物质收益组合、三步战术序列、反击/诱导/弃子验证）。报告将每个信号分为 detected、notDetectedOnCompleteSearch、unresolved、unknown：只有明确 false 且 tacticalDecisionComplete=true 时才记为完整搜索下未检测到；搜索未完成时的 false 记为 unresolved。尤其：
- \`tacticalDecisionComplete=false\` 不是“局面没有战术”的证据，也不自动代表搜索失败。
- \`completedDepth=0\` 不能脱离 \`preparationComplete\`、\`nodes\` 和 AI 决策流程语义解释为失败。
- 未记录的字段保持缺失，不填充为 0 或 false。
- 当前 save-history collector 产生的 \`chosen-action\` 是教师最终选择，不是根节点访问分布或最优行动集合。

## 4. Readiness 与质量警告

\`readiness.canSplit\` 为 true 的条件：
1. 没有完整性错误；
2. 独立组数量至少为 3，符合现有 N1-D Splitter 的硬门槛。

\`readiness.canTrain\` 还要求至少有一条 Teacher Policy，以及至少一条 Teacher Value 或已确认 Outcome 标签。

这只是结构性准入判断，不代表数据量足够、策略多样性充分、教师足够强或模型能够泛化。分析器不设置没有实验依据的最低样本量、战术覆盖率或胜率门槛。

警告包括：
- 独立组不足；
- 单一对局、地图或 split group 占比超过 50%；
- 缺少显式战术标签；
- 出现完全重复的局面状态或训练内容；
- 缺少 Policy 或 Value/Outcome 监督。

完整性错误包括重复 sampleId、正式 Validator 报告的结构/状态/地图/合法行动/标签错误，以及 Analyzer 自身检测到的重复内容、Policy 视角不一致、概率分布异常和 Outcome 语义不一致等。

## 5. 对训练数据的使用建议

1. 保留原始数据集与质量报告；不要因普通局面或没有显式战术标签就自动删除样本。
2. 先检查完整性错误，再检查独立组、地图拓扑和局面结构分布。
3. 对局面分布偏斜应先补充缺失来源，而不是通过复制或过采样伪造独立数据。
4. 不要把教师搜索完成度直接转成标签权重；若将来需要教师可信度权重，必须通过独立固定局面或可验证 oracle 设计校准实验。
5. 训练、验证和测试仍由 N1-D 按不可拆分组划分；质量分析器不改变切分结果。
6. 质量报告不启动训练、自我对弈或锦标赛。

## 6. Split 导出物独立审计（N1-D / Issue #82）\n\n使用 \`npm run audit:ai-dataset-split -- --input-dir ./dataset-export --output ./dataset-export/audit-report.json\` 审计已写盘的 train.json、validation.json、test.json 和 manifest.json。该命令只读取导出物，不重新运行 Splitter、不修复数据。\n\n审计包括 Manifest 哈希/样本数/独立组数、重复 sampleId、gameId、splitGroupId、mapGeneratorVersion+seed 的跨 split 关联、规范化 position 状态指纹和训练内容指纹。相同局面即使标签、source 元数据、样本 ID 或对象键顺序不同，也会被识别为同一状态。数组顺序不影响 split 哈希复核。\n\n来源归档关联仅在显式提供 \`source.archiveId\`、\`source.sourceArchiveId\`、\`source.archiveSha256\` 或 \`source.sourceArchiveSha256\` 时启用。Schema v1 的通用 \`source.sourceId\` 不被当作归档身份，避免把不同数据来源错误合并。缺失或无法读取的 split / Manifest 会产生独立错误。\n\n## 7. N1-E 验收范围

- 可重复分析 Schema v1 样本并生成版本化 JSON 报告。
- 覆盖数据独立性、地图拓扑、局面结构、正式 Validator 复核、Policy/Value/Outcome 标签契约、显式战术标签和教师搜索遥测。
- 对关键完整性问题给出稳定错误码。
- 不将搜索 telemetry 冒充战术真值，不把结构性 readiness 冒充棋力结论。
- 通过 Node 自动化测试；真实 49 样本数据可作为人工回归输入，不要求将用户存档提交到仓库。
