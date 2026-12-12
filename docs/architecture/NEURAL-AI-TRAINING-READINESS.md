# Neural AI Multi-Stage Training Readiness

状态：N1-F 已实现为只读准入评估。它不启动训练，也不代表模型质量。

## 1. 三个独立阶段

质量报告的 `readiness.stages` 提供：

- `policy`：Policy Head 的独立准入。
- `value`：Value Head 的独立准入。
- `joint`：联合 Policy + Value 的准入。

每个阶段均包含 `status`、`blockers`、`evidenceGaps`、`warnings`、`evidence` 和 `limitations`。

状态定义：
- `ready`：现有可验证证据满足该阶段的结构性条件。
- `blocked`：发现明确完整性、标签、版本或切分错误。
- `insufficient-evidence`：没有发现硬错误，但必要标签、独立组或审计证据不足。

## 2. Policy Ready

要求：
- 至少一条通过正式 Validator 的 Teacher Policy 监督。
- Policy 标签无无效记录。
- 样本通过正式 Schema / GameState / Rules 校验。
- 至少三个现有 Splitter 可识别的独立组。

Teacher ID 分布和集中度作为 evidence / warning，不设新的任意阈值。Ready 不证明 Teacher 最优或数据具有代表性。

## 3. Value Ready

允许两种彼此独立的监督路径：
- Teacher Value：教师搜索估值，必须保留 teacherId、perspective、scale。
- Outcome：完整对局的已确认胜负/平局结果。

至少一种路径存在有效样本即可进入受控实验准入。报告分别列出两种路径的有效、无效、缺失计数；仅有一种路径时产生 warning。若 Teacher Value 出现多个不同 scale，则 Value Ready 被阻断；两种监督路径同时存在时要求训练配置显式选择或归一化，不能把估值与真实终局结果隐式混合。

## 4. Joint Training Ready

除 Policy 与 Value 两个阶段均 Ready 外，还要求：
- 提供成功的独立 Split Audit 报告。
- Split Audit 的 `datasetContentSha256` 与当前分析样本完全一致。
- Manifest 版本可验证。
- Schema / Ruleset / Rules 版本通过正式 Validator。
- 当前模型输入特征契约为 `raw-state-v1`，不混合未知 Feature Version。

缺少 Split Audit 时状态为 insufficient-evidence；审计失败、数据哈希不匹配或 Feature / Rules 版本不兼容时状态为 blocked。

## 5. 兼容性

旧字段 `readiness.canTrain` 保留原有结构性含义，暂不改变旧调用方的结果。新实验流程应读取 `readiness.stages.policy`、`readiness.stages.value` 和 `readiness.stages.joint`。

示例：

```bash
npm run audit:ai-dataset-split -- --input-dir ./dataset/export --output ./dataset/export/audit-report.json

npm run analyze:ai-dataset-quality -- \
  --input ./dataset/all-samples.json \
  --split-audit ./dataset/export/audit-report.json \
  --output ./dataset/quality-report.json
```

Readiness 只允许进入受控离线训练实验的评估流程；它不会启动训练、自我对弈、AI-vs-AI、锦标赛或部署。
