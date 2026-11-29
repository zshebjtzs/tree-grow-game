# Neural AI Dataset Split & Export — N1-D

状态：N1-D 实现基线。该阶段只负责确定性分组、数据泄漏检查、Manifest 和 JSON 导出；不训练模型、不生成对局，也不修改游戏运行时行为。

## 1. 模块

- `scripts/ai-dataset-splitter.js`：Schema v1 校验、关联分组、确定性切分、哈希与导出复验 API。
- `scripts/split-ai-dataset.js`：Node CLI，写出 train / validation / test 与 manifest。
- `tests/ai-dataset-splitter.test.js`：覆盖可复现性、泄漏隔离、Manifest 校验、输入拒绝和哈希规范化。

切分器先复用 N1-C Collector 对每条样本执行 Schema、地图、GameState、规则版本和合法行动复核。任何样本被隔离时，整个切分操作失败，不会悄悄在缩小后的数据集上继续切分。

## 2. 泄漏边界与分组算法

每条样本至少受三个关联键约束：

1. `gameId`：同一完整对局的所有位置必须在同一 split。
2. `splitGroupId`：同一地图 seed 或同一拓扑来源派生的局面必须在同一 split。
3. `mapGeneratorVersion + map.seed`：相同生成器版本和 seed 的样本必须在同一 split，即使上游 splitGroupId 错误或遗漏关联。

三个键通过 Disjoint Set Union（并查集）形成传递闭包。例如 A 与 B 共享 gameId，B 与 C 共享 splitGroupId，则 A/B/C 必须作为一个整体分配。这样不会因为不同分组字段之间存在间接关联而发生跨集合泄漏。

至少需要三个独立组，且每个 split 至少分配一个组；否则拒绝导出，不伪造空验证集/测试集。默认比例为 80/10/10，比例是目标而非逐样本硬约束；不可拆分的大组可能造成偏差。分组按样本量降序，再用固定 seed 的 SHA-256 排序打散；贪心选择使目标比例偏差最小的 split。相同输入、seed 和比例得到完全相同分配；输入数组顺序不影响结果。

## 3. Manifest 与哈希

Manifest v1 记录：

- splitter / collector / schema 版本；
- seed 与目标比例；
- 总样本数、独立组数；
- 每个 split 的样本数、splitGroup 数、实际比例及 SHA-256；
- 全部样本集合的 SHA-256；
- 已执行的泄漏检查及关联键。

哈希采用 SHA-256，对 JSON 对象按递归键排序后规范化，再计算 UTF-8 字节。数组顺序保留；split 内样本按 sampleId 排序。哈希用于检测导出损坏和复现差异，不替代样本身份或来源证明。

## 4. CLI

输入可以是 JSON 数组、含 `samples` 数组的对象，或直接使用内置的 25 条 Position Suite：

```bash
# 直接切分内置 Position Suite
npm run split:ai-dataset -- --position-suite --output-dir ./dataset-export --seed experiment-001

# 切分其他来源经 N1-C 校验的 Schema v1 JSON
npm run split:ai-dataset -- --input dataset.json --output-dir ./dataset-export --seed experiment-001
```

生成：

- `train.json`
- `validation.json`
- `test.json`
- `manifest.json`

每个 split 文件使用显式封装，避免仅凭文件名推断其内容：

```json
{
  "schemaVersion": 1,
  "split": "train",
  "samples": []
}
```

其中 `split` 必须与文件名对应；Manifest 中的 split SHA-256 对 `samples` 数组计算，不包含外层封装。Python N2-B Loader 会同时验证封装版本、split 名称、样本数组和 Manifest。

CLI 写盘后重新读取三个 split，并使用 Manifest 复验数量、哈希、样本身份与泄漏约束。复验失败则以退出码 1 结束。

默认比例为 80/10/10。当前 CLI 暴露固定 seed 参数；比例可通过 API 显式配置。数据量较小或组大小差异大时，实际比例可能偏离目标，应以 Manifest 为准。

## 5. 明确限制

- 当前 25 条 Position Suite 的拓扑来源只有有限数量独立组，不能为了得到看似平衡的 Train/Validation/Test 而拆开同一来源组。若独立组不足三个，切分器会明确拒绝。
- 切分结果不是训练质量证明；小样本集的验证/测试指标不具备统计代表性。
- 当前不做数据增强、标签合成、训练/验证或模型评估。
- N1-D 不自动从存档、Replay 或教师搜索采集数据；它只接收经 N1-C 验证的 Schema v1 样本。
