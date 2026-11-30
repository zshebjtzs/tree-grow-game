# Neural AI Dataset Collector & Validator — N1-C

状态：N1-C 实现基线。该工具只处理 Schema v1 原始状态样本，不执行训练、不生成对局，也不修改游戏运行时行为。

## 1. 模块边界

- `scripts/ai-dataset-collector.js`：纯数据层 API，提供单样本校验、批量采集、重复身份检测和隔离报告。
- `scripts/collect-ai-dataset.js`：Node CLI，从 JSON 文件读取已规范化的 Schema 样本，输出通过校验的数据集和隔离报告。
- `tests/ai-dataset-collector.test.js`：覆盖 Position Suite 全量验收、非法样本隔离、重复身份、版本/来源/标签错误和 API 输入边界。

Collector 不拥有游戏规则。它通过当前 `GameState.fromJSON` 恢复状态，并调用 `TreeGrowAIAdapter.generateMoves` 重新生成合法行动；保存的 legalActions 必须与正式 Adapter 的行动身份及顺序完全一致。

## 2. API

```js
import {
    validateNeuralAISample,
    collectNeuralAIDataset
} from './ai-dataset-collector.js';

const validation = validateNeuralAISample(sample);
const result = collectNeuralAIDataset(samples, { batchId: 'import-2026-11' });
```

批量结果包含：

- `accepted`：通过全部校验的原样本深拷贝，不对权威状态进行自动修补。
- `quarantined`：拒绝记录的原始输入索引、sampleId 和结构化错误列表。
- `summary`：received / accepted / quarantined 数量。
- `collectorVersion` 与 `batchId`：用于追踪采集器版本和批次。

错误码稳定且机器可读，例如 `SCHEMA_VERSION_UNSUPPORTED`、`SOURCE_INVALID`、`ADJACENCY_NOT_SYMMETRIC`、`GAME_STATE_INVALID`、`LEGAL_ACTIONS_MISMATCH`、`POLICY_ACTION_INVALID`、`OUTCOME_INVALID` 和 `DUPLICATE_SAMPLE_ID`。报告不写入原始 GameState 或地图副本，避免无必要地复制数据。

## 3. 校验覆盖

1. Schema v1、身份字段、规则集/规则版本、来源 kind/sourceId。
2. 地图区域数、中心坐标、邻接键、邻接 ID 范围、无自环/重复边和对称性。
3. GameState 通过正式反序列化校验；行动方、基地 ID、基地根节点和节点区域引用有效。
4. legalActions 与正式 TreeGrowAIAdapter 重新生成的完整行动集合及确定性顺序一致。
5. Policy 仅引用合法行动，动作不重复，概率有限且非负；分布型标签归一化，chosen-action 只能有一个行动。
6. Teacher Value 必须具有 teacherId、perspective、有限 value 和 scale。
7. Outcome 必须标记完整对局，并保持 winner/result 一致。
8. Tactical Label 必须提供名称、明确布尔/unknown 值、视角和验证器。
9. 批次内重复 sampleId 只接受首次有效样本，后续重复项进入隔离区。

任何失败都拒绝整个样本；不猜测缺失版本、不自动补全字段、不修改节点关系、不重算后覆盖输入 legalActions。

## 4. CLI

输入支持 JSON 数组，或包含 `samples` 数组的 JSON 对象。输入必须已经转换为 Schema v1 形状：

```bash
npm run collect:ai-dataset -- --input samples.json --output dataset.json --batch-id import-001
```

输出：

- `dataset.json`：仅包含通过校验的样本。
- `dataset.json.quarantine.json`：批次摘要与每条拒绝记录的错误码。

若存在隔离记录，CLI 仍写出有效子集和完整隔离报告，并以退出码 2 结束，便于 CI/自动化调用方明确感知数据质量问题；参数、文件或 JSON 格式错误使用退出码 1。

## 5. 数据来源与明确限制

Collector 的输入边界是**已规范化的 Schema v1 样本**。Position Suite 已提供原生样本生产器；经验证存档/历史和教师搜索可由各自的导入器生成同一 Schema 后复用本 Collector。N1-C 不会猜测存档版本、地图生成器版本、历史局面切点或教师搜索根分布，也不会把最终选中行动伪装成访问分布。

当前版本不包含自动存档解析器、历史回放切片器或教师搜索标签生成器。这些属于独立数据源适配器；接入前必须明确对应存档/回放契约并测试完整状态恢复。未接入的来源不能仅凭 source.kind 声明而被视为可信：所有输入仍须通过当前规则版本、地图、GameState 和 legalActions 校验。

N1-C 不负责 train/validation/test 切分、数据集哈希清单或导出格式冻结；这些由 N1-D 负责。
