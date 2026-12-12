# Neural AI Dataset Manifest v2

状态：Manifest v2 已实现；Manifest v1 保持只读验证兼容。

## 1. 身份分层

Manifest v2 将三种身份分开：

- `datasetId`：规范化完整样本集合的内容身份。它由按 `sampleId` 排序后的完整 Schema v1 样本计算，不包含切分 seed / ratios。相同内容重复导入得到相同 datasetId。
- `datasetVersionId`：一次确定性数据集导出版本身份，由 datasetId、split seed、目标比例和版本元数据计算。改变切分参数或关键工具/规则/特征版本会得到新的版本 ID。
- `manifestIdentitySha256`：Manifest 不可变元数据指纹，覆盖来源文件证据、版本、输入计数、切分参数、split 哈希和创建时间。它用于检测 Manifest 字段被意外修改，不是签名或防恶意篡改机制。

`datasetContentSha256` 与 `sampleSetSha256` 在 v2 中指向同一规范化样本集合哈希。保留旧字段是为了兼容既有调用方。

## 2. 版本元数据

`versions` 将独立版本边界显式记录：

- `datasetSchemaVersion`
- `collectorVersion`
- `splitterVersion`
- `analyzerVersion`
- `rulesetIds`
- `rulesVersions`
- `mapGeneratorVersions`
- `featureVersions`

Manifest 顶层继续保留 `schemaVersion`、`collectorVersion`、`splitterVersion` 和 `analyzerVersion`，方便旧工具读取；Verifier 要求这些值与 `versions` 中对应字段一致。

## 3. 输入与来源证据

`inputSummary` 记录 received / accepted / rejected / quarantined 数量。当前 Splitter 只接受 Collector 验证通过的完整批次；存在隔离样本时拒绝导出，因此成功 Manifest 的 rejected 与 quarantined 均为 0。

CLI 从原始输入文件记录：

- basename（不保存本机绝对路径）
- 原始字节数
- 编码（当前 JSON CLI 为 UTF-8）
- 原始文件 SHA-256

Position Suite 属于仓库内置 fixture，不对应外部输入文件，因此 `sourceFiles` 为空数组。来源文件哈希用于追溯原始输入；数据集内容哈希用于识别规范化样本，两者不能互相替代。

## 4. 冻结与重建

`npm run split:ai-dataset` 不允许覆盖非空导出目录。对已生成的数据集进行任何样本、标签、来源或切分参数修改，应选择新的输出目录并产生新的导出身份；不提供静默覆盖开关。

同一内容、相同 seed、相同 ratios 和相同版本元数据会得到相同的 datasetId 与 datasetVersionId。创建时间和来源文件信息仍保留在 Manifest 身份指纹中，因此重新生成的 Manifest 本身可以具有不同的 manifestIdentitySha256。

## 5. 兼容策略

- Manifest v2 是当前 Splitter 默认输出格式。
- Verifier 同时读取 Manifest v1 和 v2。v1 只验证其已有的 split hashes、sample-set hash、样本数、独立组数和隔离约束；不会伪造缺失的来源或版本字段。
- 未知 Manifest 格式版本直接返回 `EXPORT_SHAPE_INVALID`。
- v2 缺失版本元数据、来源文件证据、输入计数、内容哈希或身份哈希时返回稳定错误码。
- 质量报告包含 `analyzerVersion` 和 `datasetContentSha256`；Split Audit 报告包含 `auditVersion`、Manifest 版本和数据集内容哈希。

## 6. CLI

```bash
npm run split:ai-dataset -- \
  --input ./dataset/samples.json \
  --output-dir ./dataset/exports/dataset-v2 \
  --seed experiment-seed-001

npm run audit:ai-dataset-split -- \
  --input-dir ./dataset/exports/dataset-v2 \
  --output ./dataset/exports/dataset-v2/audit-report.json
```

大型真实数据集及导出文件不提交到 Git。仓库只保留 Schema、工具、自动化测试和轻量级文档。


## Manifest version downgrade protection

Manifest v1 compatibility is limited to genuine legacy exports: the manifest must identify the legacy `dataset-split-v1` splitter and must not contain v2-only identity, provenance, or integrity fields. A v2 manifest relabeled as v1 is rejected, including when its v2-only metadata is stripped but its splitter identity remains v2.


## Provenance grouping contract

Manifest v2 uses the same provenance grouping dimensions as the independent split auditor. In addition to game ID, explicit split-group ID, and map-generator/seed, the splitter groups records sharing any explicit source archive identity: `source.archiveId`, `source.sourceArchiveId`, `source.archiveSha256`, or `source.sourceArchiveSha256`. Generic `source.sourceId` is deliberately excluded because it is not guaranteed to identify an archive.

Per-split `splitGroupCount` and total `totalGroups` count connected provenance components, not merely distinct `splitGroupId` strings. Genuine Manifest v1 verification retains its historical grouping contract.
