# TreeGrow 2.0 多模式架构设计

> 文档状态：设计基线（Living Design）
>
> 本文描述 TreeGrow 2.0 的目标架构、边界和渐进迁移路线。它不是一次性实施清单，也不意味着所有抽象、Provider 或模式功能必须立即实现。每项能力应在对应开发阶段按需落地，并通过独立验收。
>
> 关联议题：[Issue #30：v2.0.0 多模式系统解耦与接入方案](https://github.com/zshebjtzs/tree-grow-game/issues/30)、[Issue #25：经典模式、战役模式与快速模式](https://github.com/zshebjtzs/tree-grow-game/issues/25)。

## 1. 目标与非目标

TreeGrow 2.0 的目标是建立能够承载多套规则体系的游戏运行平台：共享稳定的基础设施，但不强迫不同模式共享状态模型、行动语义、结算规则或 AI。

核心目标：

- 保持 Classic 作为稳定的规则与兼容性基准。
- 让新模式能够独立定义状态、行动、规则、回合和胜负条件。
- 让 AI、存档、历史、回放和表现层通过明确契约接入模式。
- 将对局生命周期从集中式应用入口逐步迁移到清晰的运行时边界。
- 保持 Web/Pages 与 Windows Desktop 两个平台的持续可用。

非目标：

- 不在架构阶段确定 Quick/Campaign 的具体玩法。
- 不一次性重写 Classic、AI、存档或回放系统。
- 不为了抽象而全面 ECS 化或引入大型框架。
- 不要求一次性建立本文列出的全部 Provider、目录和类。
- 不迁移现有 JavaScript 项目到 TypeScript。

## 2. 当前架构基线

本设计基于 v1.7.0 阶段的代码审计。实现前仍需以当时的 main 分支代码为准重新确认细节。

当前已有的可复用基础：

- Classic 规则模块：GameState、RuleEngine、GrowthActionService、CombatResolver 等。
- AI：AIController、SearchEngine、TacticalAnalyzer、PositionEvaluator、AIAdapterRegistry、AIWorker。
- History/Undo：MatchHistory、UndoManager、MatchTracker。
- Replay：ReplaySession、ReplayController、ReplaySaveValidator 及播放/导航/动画模块。
- Storage：SaveCodec 及现有存档恢复流程。
- 地图、Canvas、Presentation、Audio、Tutorial 等基础设施。
- Node 测试、CI、AI/性能基线、Web 构建和 Windows 桌面构建。

已知架构问题：

1. `main.js` 集中协调 UI、对局生命周期、行动、AI、撤销、存档和回放等流程。问题在于生命周期控制权集中，而不只是文件过长。
2. GameState、RuleEngine、CombatResolver 等具有明确的 Classic 语义。它们应保留为 Classic 实现，而不是直接改造成全模式万能模块。
3. AI 注册机制已经存在，但目前实现仍以 TreeGrow/Classic 为主；Worker 请求需要明确携带模式、规则和会话身份。
4. ReplaySaveValidator 等验证路径包含 Classic 假设，需要拆分通用数据完整性验证与规则语义验证。
5. UndoManager 中既有 `mode` 表达 PVP/PVE 等对局形式，不应与 GameMode 身份混淆。
6. 存档、回放和地图复现需要区分数据结构版本、规则版本和地图生成版本。

## 3. 核心概念与身份边界

必须区分以下概念：

| 概念 | 回答的问题 | 主要职责 |
|---|---|---|
| GameMode | 玩家选择哪种游戏体验？ | 产品身份、配置、Provider 组合 |
| Ruleset | 本局遵循什么规则？ | 合法性、行动执行、结算、回合、胜负 |
| GameState | 当前对局状态是什么？ | 模式专属状态数据及其不变量 |
| Action | 玩家/AI 请求执行什么操作？ | 可记录、可验证、可重放的行动描述 |
| Event | 规则执行后发生了什么？ | 事实记录、表现、统计和日志 |
| AIProvider | 谁负责产生决策？ | 候选行动、评估、搜索或其他决策 |
| Persistence Schema | 数据如何编码和演进？ | 格式版本、迁移和兼容 |
| Presentation | 如何展示状态与规则事件？ | UI、渲染、动画和音效解释 |

`modeId`、`rulesetId`、`aiProviderId`、`matchType` 是不同身份，不得混用。

## 4. 目标分层与依赖方向

目标逻辑分层：

1. **Application**：菜单、模式选择、对局生命周期、导航和 UI 协调。
2. **Mode System**：模式注册、身份、配置、能力声明和 Provider 组合。
3. **Rules & Actions**：状态模型、行动验证/执行、效果结算、回合推进和胜负判定。
4. **AI**：Provider 选择、任务调度、Worker 生命周期及模式专属决策。
5. **Shared Systems**：地图、历史、撤销、回放、存档、统计、教程和表现基础设施。
6. **Platform**：Canvas、输入、音频、Worker、文件访问和平台适配。

依赖原则：

- Application 依赖接口并负责组合，不直接实现某个模式的规则。
- ModeRegistry 负责查找和选择，不执行规则。
- 通用基础设施不反向依赖 Classic 或其他具体模式。
- 规则层不依赖 DOM、Canvas、动画和音频。
- 模式差异优先通过 Provider/Adapter 选择，而不是在共享模块中扩散 `if (modeId === ...)`。
- 只为真实存在的变化点建立抽象，避免过度设计。

## 5. ModeDefinition 与 Provider 组合

建议使用轻量的 ModeDefinition 作为组合入口，而不是巨型规则对象。

概念示例（仅表达边界，不是最终 API）：

```js
const classicMode = {
    id: "classic",
    metadata: {
        name: "经典模式"
    },
    rulesetId: "classic",
    rulesVersion: 1,
    providers: {
        state: ClassicStateProvider,
        rules: ClassicRulesProvider,
        ai: ClassicAIProvider,
        persistence: ClassicPersistenceProvider,
        replay: ClassicReplayProvider,
        presentation: ClassicPresentationProvider
    },
    capabilities: {
        supportsAI: true,
        supportsUndo: true,
        supportsReplay: true,
        supportsSave: true,
        supportsTutorial: true
    }
};
```

Provider 是按需抽象，不要求每个模式都拥有独立实现；语义确实一致时可以复用默认实现。

能力声明用于 UI/功能可用性，不代替运行时规则验证。例如 supportsUndo 为 true 不意味着任意时刻都允许撤销，最终权限仍由 UndoPolicy 决定。

ModeRegistry 应提供注册、查询和列表能力。重复注册应明确报错；未知 modeId 必须明确拒绝，不得静默回退到 Classic。

## 6. Ruleset 与状态模型

### 6.1 状态模型

- 保留现有 GameState 作为 Classic 状态模型。
- 新模式可以定义自己的状态结构和不变量。
- 不把 Classic GameState 改造成包含所有模式字段的万能容器。
- 不要求全面采用 ECS。
- 状态 Provider 负责创建、序列化和反序列化适配；具体状态不变量由对应模式定义。

### 6.2 规则职责

规则职责可按需拆分为：

- StateProvider：初始状态、序列化和恢复。
- ActionProvider：合法行动生成、验证和执行。
- TurnProvider：行动权与回合推进。
- ResolutionProvider：战斗及附加效果结算。
- VictoryProvider：终局检测与结果解释。
- ValidationProvider：状态、行动和历史的规则语义验证。

初期允许由一个 RulesProvider 组合这些职责，不要求每项立即独立成类。

### 6.3 行动执行生命周期

推荐的概念顺序：

1. 接收玩家、AI 或系统行动请求。
2. 由当前 Ruleset 验证。
3. 执行状态转换。
4. 结算连锁或附加效果。
5. 检查终局。
6. 推进行动权/回合。
7. 记录行动、快照和规则事件。
8. 向表现、统计和日志系统发布事件。

这是一条目标边界；迁移时应先适配现有 `executeGrowthAction()` 等路径，不应一次性重写 Classic 算法。

## 7. Action 与 Event 协议

Action 和 Event 必须分离：

- **Action** 是玩家或 AI 的意图。
- **Event** 是规则执行后发生的事实。
- 一次 Action 可以产生多个 Event；系统 Event 也不一定对应玩家行动。

Action 使用共享外层 Envelope，Payload 由 Ruleset 定义。

概念示例：

```js
{
    protocolVersion: 1,
    actionId: "action-001",
    type: "growth",
    actorId: "red",
    payload: {
        parentNodeId: 12,
        targetAreaId: 18
    }
}
```

通用层负责协议版本、标识、排序、记录和基础结构校验；具体 payload 的合法性和语义由对应 Ruleset 验证。不得把 actorId 固定为红蓝阵营。

规则事件应具有稳定的 type 和可扩展 payload，供动画、音效、统计、回放时间轴和调试使用。

## 8. AI 架构

### 8.1 身份分离

AI 选择至少需要区分：

- `modeId`：游戏模式。
- `rulesetId`：规则体系。
- `aiProviderId`：AI 实现。

一个 Ruleset 可以有多个 AI Provider；模式也可以不提供 AI。

### 8.2 共享与独立边界

共享：AI 调度、Worker 生命周期、任务取消、请求管理和消息框架。

独立：候选行动生成、状态转换适配、评估函数、搜索策略和具体决策模型。

保留现有 SearchEngine 及其搜索能力作为可复用基础，但不要求所有模式使用 Minimax/Alpha-Beta/PVS。

### 8.3 Worker 协议

请求应携带明确身份，例如：

```js
{
    type: "THINK",
    requestId: 1001,
    sessionId: "match-001",
    modeId: "classic",
    rulesetId: "classic",
    rulesVersion: 1,
    aiProviderId: "classic-search",
    state: {},
    config: {}
}
```

requestId 用于关联请求，sessionId 防止旧对局响应污染新对局。Worker 只计算并返回行动，不直接拥有或修改主线程的正式对局状态。返回行动必须由主线程对应 Ruleset 再次验证。

## 9. Save、History、Undo 与 Replay

### 9.1 存档身份

新格式应分别记录：

- `schemaVersion`：数据结构版本。
- `modeId`：游戏模式身份。
- `rulesetId`：规则体系标识。
- `rulesVersion`：规则版本。
- `mapGeneratorVersion`：地图生成算法版本。
- `engineVersion`：引擎诊断信息。
- `matchType`：PVP/PVE 等对局形式。

规则版本迁移与数据 schema 迁移是不同问题，必须分开处理。

### 9.2 兼容原则

1. 保持历史 v1/v2 存档与回放可读取。
2. 旧数据通过显式迁移器转换，不静默猜测或丢失语义。
3. 历史格式缺少模式元数据时，只能依据已知格式映射到 Classic，并保留 legacy/incomplete 标记。
4. 未知 modeId、rulesetId 或 rulesVersion 必须明确拒绝或进入不支持的只读状态，不得回退到 Classic。
5. 回放使用对应规则版本解释历史行动。
6. 导入失败不得污染当前对局或回放会话。

存档恢复继续采用事务式流程：先解码、迁移、解析 Provider、验证并创建临时 Runtime，全部成功后再替换当前运行时状态。

### 9.3 History 与 Undo

保留 MatchHistory 的行动前后快照机制作为初始实现。快照易于恢复复杂结算后的状态，后续再依据真实存储压力评估压缩或增量记录。

Undo 的底层历史定位和状态恢复能力可以共享，但权限、次数、冷却和撤销目标由模式专属 UndoPolicy 决定。当前已将 Classic 的控制方权限、每方次数上限、冷却和行动完成处理抽取到 `ClassicUndoPolicy`；`UndoPolicyRegistry` 按 `policyId` 创建策略，未知策略必须拒绝。悔棋状态继续由 `UndoManager` 持有并序列化。UndoManager schema v4 将行动方身份从固定 red/blue 扩展为显式 actor 列表，并继续读取 v1–v3 历史格式；Classic 仍使用 red/blue 与 ClassicUndoPolicy。

### 9.4 Replay

共享 ReplayController 的播放、暂停、速度、时间轴和导航能力。

拆分：

- 通用格式/引用/快照完整性验证。
- Ruleset 专属行动与状态语义验证。
- 模式专属状态重建适配。
- 规则事件的表现解释。

Replay 依赖 Action Envelope 与对应 Ruleset 的解释能力，而不是假设所有模式共享相同的 Action Payload 或 GameState。Classic 兼容协议继续使用 MatchHistory 与地图/基地元数据；确有独立状态模型的 Ruleset 可显式选择 replayProtocol: ruleset-owned，由其语义验证器完整验证自有历史链，并将已验证的历史交给共享 ReplaySession。不得仅为通过通用入口而伪造 Classic gameState。

## 10. Presentation、UI 与 Tutorial

共享 Canvas、视口、动画/音效调度、通用布局和导航等基础设施。

模式可以独立提供：

- 专属操作面板和 HUD。
- 规则事件解释器。
- 特殊动画与音效映射。
- 模式教程和教学 AI。

UI 应逐步避免直接读取 Classic GameState 内部字段。规则层可按需提供 ViewModel 或只读查询接口。不要把所有界面都改造成动态 Schema 驱动；通用组件与模式专属 UI 并存。

## 11. 对局生命周期与模式切换

应用层不允许在活动对局中直接切换 GameMode。必须先结束、退出或完成对局恢复流程，再进入新的模式初始化。

每局对局拥有独立 Runtime Context，概念上包含：

- sessionId、ModeDefinition、Ruleset。
- 当前状态与对局配置。
- AI Controller/Worker 请求管理。
- History、Undo 和 MatchTracker。
- 事件订阅与 Presentation 资源。

结束或销毁对局时统一释放 Worker 任务、事件监听器、定时任务、动画任务、临时 UI 状态和对局专属资源。

Campaign 内部的关卡或阶段切换属于 Campaign 自己的规则生命周期，不等同于应用层切换 GameMode。

## 12. 共享/独立职责矩阵

| 子系统 | 共享部分 | 模式专属部分 |
|---|---|---|
| Mode System | 注册、查询、选择 | 模式元数据与 Provider 组合 |
| State | 快照基础能力 | 状态 schema 与不变量 |
| Rules | 调度/调用边界 | 合法性、执行、结算、胜负 |
| Action | Envelope 与分发框架 | Payload 与行动语义 |
| Map | 拓扑和基础绘制 | 地图配置与初始布局约束 |
| AI | Worker、调度、取消 | Provider、候选生成、评估与搜索 |
| History | 记录容器、快照管理 | 行动语义与验证 |
| Undo | 历史定位、恢复机制 | 权限和撤销策略 |
| Replay | 播放器、时间轴、导航 | 验证、状态重建和事件解释 |
| Save | 编码、压缩、文件读写 | 模式数据适配与迁移 |
| Presentation | Canvas、动画/音效调度 | 专属 UI 与事件解释 |
| Tutorial | 运行框架 | 教程内容与教学 AI |
| Statistics | 通用对局元数据 | 模式专属指标和胜负原因 |

共享的是稳定机制，不是表面相似但语义不同的规则。

## 13. 渐进迁移路线

以下是依赖顺序，不是一次性开发任务。每个阶段应拆成小 PR，独立测试、审查和回滚。后续阶段不得仅因路线图存在就提前实现。

### Phase 0 — Architecture Contract
- 维护本文作为架构设计基线。
- 术语统一：modeId、rulesetId、aiProviderId、matchType。
- 补充状态所有权、Worker、事件监听器和生命周期的代码审计。
- 不修改 Classic 行为。

### Phase 1 — Runtime Foundation <完成：2026-12-12>
- [x] 引入最小 ModeRegistry；仅注册 Classic。
- [x] 建立 MatchContext 与对局生命周期边界。
- [x] 将 Classic 接入新运行时入口，覆盖新对局、结束、替换、读档和销毁。
- [x] 为 AI Worker 请求/响应加入 Session 身份隔离，并为生长/战斗动画回调加入 Session 检查。
- [x] 保持 Completed Context 可供结果/历史读取；悔棋恢复时重新建立 Active Context。
- 验收结果：PR #48、#50、#52 已合并至 `develop-2.0`；对应 CI 通过 `npm test`、AI 决策基线、Replay 性能基线、Web build 和 GitHub Pages build。
- 分支同步：PR #49、#51、#53 已将各阶段的 develop 更新以普通 merge commit 同步到长期 `feature/neural-ai` 分支；同步后的 JavaScript CI 与 Neural AI Python CI 均通过。
- 范围边界：Phase 1 只建立运行时基础并接入 Classic，不包含 Ruleset Provider、AI Provider、存档/回放解耦或新模式实现；这些仍属于后续阶段。
- 验收说明：本阶段自动化测试与构建门槛已通过。当前记录不声称完成了人工浏览器交互检查；该检查可作为发布前额外 smoke test，不改变本阶段既定代码范围。

### Phase 2 — Ruleset Integration <完成：2026-12-12>
- [x] 引入独立的 `RulesetRegistry`，按 `rulesetId` 注册/创建运行时；重复 ID 和未知规则集明确拒绝。
- [x] 引入 `ClassicRuleset` 作为首个规则运行时，封装 Classic 状态创建/恢复、合法生长查询、行动验证与执行、战斗计算与结果应用、根节点部署、胜负判定、回合推进/冻结解除和终局标记。
- [x] 将活动 Classic 对局主路径迁入 Provider；`main.js` 不再直接实例化 `RuleEngine`、调用 `GrowthActionService`/`CombatResolver`，也不再直接执行根节点部署、战斗删除/冻结和终局状态写入。
- [x] 保留现有 Classic 算法与数据模型；Provider 是边界适配层，不是规则重写。动画、音效、历史记录、AI 调度和 UI 仍由应用层协调。
- 验收结果：PR #56、#58 已合并至 `develop-2.0`；Provider 单元测试覆盖注册、状态创建/恢复、生长、战斗、胜负、回合/冻结、根节点部署、战斗结果应用和终局标记；端到端 Provider 测试覆盖生长—回合推进—攻击—摧毁—胜利流程。
- 自动化验证：PR #56、#58 的 `npm test`、AI 决策比较、Replay 性能基线、AI 决策时间基线、Web build 和 GitHub Pages build 均通过。
- 分支同步：PR #57、#59 已通过普通 merge commit 将 develop 更新同步到长期 `feature/neural-ai`；同步 CI 通过。PR #45 仍保持 Open Draft。
- 范围边界：AI 决策实现/Worker Provider 选择留在 Phase 3；存档与 Replay 语义验证留在 Phase 4；Presentation/Tutorial 的规则事件解释与 UI 解耦留在 Phase 5。当前 Provider 不把这些职责提前纳入。
- 验收说明：Phase 2 自动化回归与构建门槛通过；本阶段未声称完成人工浏览器交互 smoke test。

### Phase 3 — AI Decoupling <完成：2026-12-13>
- [x] 引入 `AIProviderRegistry`，按 `aiProviderId` 选择决策 Provider；重复/未知 ID 明确拒绝。
- [x] 引入 `ClassicSearchAIProvider`，封装现有 `AIController`、搜索、战术分析和 TreeGrow 适配器；不重写现有 AI 算法。
- [x] Classic Mode 显式声明默认 `aiProviderId: classic-search`，并将 Provider 身份写入 `MatchContext.config`。
- [x] Worker 协议版本化；请求、进度、决策和错误响应均携带 `requestId`、`sessionId`、`modeId`、`rulesetId`、`aiProviderId`。
- [x] 主线程逐字段验证响应身份，并继续通过 `ClassicRuleset.executeGrowthAction()` 进行权威行动复验。
- [x] 引入 `AIWorkerClient`，每次决策使用独立 Worker；请求取消、替换、完成或失败时终止 Worker，阻止过期实例消息进入应用层。
- 自动化验收：PR #62、#64 的 `npm test`、AI 决策比较、Replay 性能基线、AI 决策时间基线、Web build 和 GitHub Pages build 均通过；neural 分支同步 PR #63、#65 的 CI 通过。
- [x] 浏览器人工回归：用户在本地完成浏览器验收并确认通过，覆盖多回合决策、进度/错误处理和请求取消隔离。
- [x] Worker 启动开销评估：用户完成本地验收并确认 Phase 3 整体验收通过。
- 边界：保留传统搜索与 fallback；不启动神经网络推理、模型加载、训练、自我对弈或锦标赛。

### Phase 4 — Persistence & Replay <完成：2026-12-14>
- [x] 新存档升级为 Schema v3，明确记录 `modeId`、`rulesetId`、`rulesVersion` 与 `engineVersion`；地图生成版本继续独立记录。
- [x] 旧 v1/v2 与已知无 Schema 历史格式通过显式迁移映射到 Classic，并保留 `legacyMetadata` 标记；新 Schema 缺少身份元数据时拒绝。
- [x] 通用存档/历史结构验证与 Ruleset 专属状态/行动语义验证拆分；通过 `ReplayValidatorRegistry` 解析语义验证器，未知身份不得回退到 Classic。
- [x] MatchHistory 与 ReplaySession 元数据绑定规则集身份和版本；历史规则版本冲突保留来源信息，供兼容性门禁单独判断。
- [x] 引入 `UndoPolicyRegistry` 与 `ClassicUndoPolicy`，分离历史恢复机制与悔棋权限/次数/冷却策略；新 Undo 存档记录 `policyId`，旧格式默认迁移到 Classic。
- [x] 验收：用户确认本地交互验收通过，覆盖新旧存档、读档与自动恢复、悔棋持久化、回放导入/播放及 Classic 固定 Seed 回归。
- [x] 自动化验收：PR #102 的 CI Run #2207 与 Windows Offline Launcher Smoke Test #85 均通过。
- [x] PR #102 已于 2026-12-14 合并至 `develop-2.0`；合并提交：`841d812276ccc418bd0d5b1d1c80f3efbf9897d9`。
- [x] 已通过普通 merge commit 将 `develop-2.0` 同步至 `feature/neural-ai`；PR #45 保持 Open Draft。

### Phase 5 — Presentation & Tutorial <完成：2026-12-15>
- [x] 规则事件事实与表现文案分离：`CombatEvent` 只输出结构化战斗事实；`ClassicCombatEventPresenter` 负责 Classic 文案；`RuleEventPresenterRegistry` 按 modeId/eventType 解析表现器，未知/重复身份明确拒绝。
- [x] 主对局战斗说明通过 Presenter Registry 生成，事实事件不再携带 UI 文案。
- [x] 对局 UI 的状态展示、节点计数、根节点警戒、选中节点、合法区域预览和节点绘制通过 Ruleset 提供的只读 presentation snapshot；UI 展示函数不再直接读取 GameState 字段。
- [x] Classic Ruleset 提供只读状态查询与表现快照；快照节点为分离副本，规则查询会按 ID 解析回权威状态节点，避免把 UI 快照传入规则引擎造成身份不匹配。
- [x] TutorialSession 的行动执行委托给 Ruleset；TutorialController 的状态查询、合法行动查询、战斗结算和回合推进均通过 Ruleset；教程 AI 输入数据由 Ruleset 投影，不再暴露 RuleEngine。
- [x] 教程玩家/对手阵营、基地身份和显示标签由场景元数据提供；目标校验与胜负流程不再在教程控制器和目标评估器中固定假设红方/蓝方。
- [x] 增加 presentation snapshot、教程 Ruleset 接口、AI 请求和边界回归测试；保留独立 Tutorial Runtime，不接管正式对局。
- [x] 自动化回归覆盖 Classic 表现、教程行动/战斗/胜负、未知 Presenter 身份拒绝及 UI/教程边界静态检查。
- [x] 用户本地浏览器交互验收：用户已确认通过，覆盖 Phase 5 对应交互验收。
- [x] PR #103 已合并至 `develop-2.0`；Merge commit：`f51a1ba6c1e733073aef0230b6980321d49c11c0`。
- [x] 合并前 CI #2286（482 项测试）与 Windows Offline Launcher Smoke Test #121 通过；用户浏览器交互验收通过。

### Phase 6 — Extension Proof <完成：2026-12-15>
- [x] 创建仅用于架构验证、不对玩家发布的 extension-proof-grid Ruleset：独立 3×3 状态模型、amber/violet 行动方和 claim-cell Action Payload；不导入 GameState、RuleEngine、GrowthActionService、CombatResolver 或 MatchHistory。
- [x] 通过 ModeRegistry、RulesetRegistry 和 MatchLifecycle 验证模式注册、Runtime 创建、独立行动执行、只读表现快照及资源销毁。
- [x] 规则事件通过独立 RuleEventPresenterRegistry 注册；测试 Ruleset 不声明 AI 能力，不伪装复用 Classic AI。
- [x] ReplaySaveValidator 支持显式 replayProtocol: "ruleset-owned"：身份由公共 Registry 解析，规则集负责验证自有状态与行动历史；ReplaySession 消费已验证历史。
- [x] SaveMigration 对规则集自有存档不注入 Classic 红/蓝玩家侧和难度默认值；Schema v3 身份要求保持不变。
- [x] 自有存档经共享 SaveCodec、公共回放验证和 ReplaySession 时间轴读取；篡改行动、末端状态、未知身份和不支持规则版本均被拒绝。
- [x] MatchHistory 仍是 Classic 专属快照/行动协议；独立 Ruleset 使用自有历史协议。UndoManager 升级为 actor-agnostic schema v4，并保留 v1–v3 读取兼容。
- [x] CI #2303：491 项测试全部通过；AI baseline comparison、Replay 性能基线、AI 决策时间基线、生产构建和 GitHub Pages 输出验证通过。
- [x] Windows Offline Launcher Smoke Test #129 通过。
- [x] PR #104 已合并至 `develop-2.0`；Merge commit：`a05544a32403688d6347bd769006810f504d0d3e`。
- 本阶段不要求玩家浏览器交互验收：测试 Ruleset 不进入玩家 UI 或生产模式注册。

### Phase 7 — Quick / Campaign Product Design & Implementation <进行中>
- 先完成模式产品边界与规则设计，再分别建立 Quick、Campaign 的实现任务；不把两个模式捆绑为一个大功能。
- **Quick：** Issue #88 棋盘规则已定稿。Q1–Q4 分步接入 Ruleset、模式注册与对局创建、AI、存档/自动恢复/回放；棋钟由独立 Issue #92 跟踪，作为 Classic/Quick 共用能力接入，不改变 Quick 棋盘规则。
- **Campaign：** 逐一明确特殊节点的状态、行动、部署/获取、限制、反制和边界情况；优先解决特殊节点获取机制与每回合行动模型，再做小规模原型和平衡验证。
- 每个模式独立定义 Ruleset、存档/回放身份、表现和验收范围；Classic 保持稳定，不因新模式设计而改变。
- 产品玩法细节继续由 Issue #25 及专项 Issue 跟踪；本架构文档只维护接入边界与阶段状态。

#### Quick implementation progress (2026-12-15)
- [x] **Q1 — Ruleset integration:** PR #106 merged into `develop-2.0`.
- [x] **Q2 — Mode registration and match setup:** PR #108 merged; merge commit `e3fb9fe598f81a51de3f66e215ccb2da3106b913`.
- [x] **Q3 — AI integration:** PR #111 merged; merge commit `713af6c732ef73def12b70feaabf1a029a68e2c9`. User browser acceptance passed; CI #2354 (513 tests) and Windows Smoke Test #146 passed.
- [x] **Q4 — Persistence and replay:** PR #113 open against `develop-2.0`; CI #2383 (523 tests), build/Pages checks, and Windows Smoke Test #150 passed. User browser acceptance passed; PR intentionally remains open for the clock integration.
- [x] **Quick clock integration implementation:** Extended the existing `feature/chess-clock` implementation to Quick in the same PR #113. Enabled the shared clock capability, exposed setup controls, and validated/preserved clock metadata through Quick save, recovery, and replay. CI #2395 (tests, AI baselines, production build, and Pages verification) and Windows Smoke Test #154 passed; updated browser acceptance is pending.
- Chess clock behavior remains independent of mode rules. Its product contract is tracked in Issue #92 and applies only to Classic and Quick.

## 14. 测试与验收门槛

### Classic 回归

- 合法行动集合和行动后状态一致。
- 战斗、冻结、连锁摧毁和根节点摧毁结果一致。
- 胜负判断与回合推进一致。
- Undo 权限、次数、冷却和状态恢复一致。
- History 快照和事件顺序一致。
- AI 请求/响应及主线程验证正确。
- Replay 播放、暂停、seek 和 Latest Request Wins 行为正确。
- 历史存档、自动恢复和回放导入兼容。

使用固定地图 Seed 和固定行动序列进行差分测试；不以 AI 自我对弈或锦标赛作为本架构验收的前提。

### 架构契约

- 重复/未知模式处理正确。
- 不同 Ruleset 能独立创建和验证状态。
- Action Envelope 可承载不同 Payload。
- AI Provider 按身份选择，跨 Session 响应不会污染。
- 未知规则版本安全处理。
- 通用 Replay 验证不再硬编码 Classic 的行动类型、交替顺序和胜负条件。
- 模式销毁后无 Worker、事件、动画或 UI 残留。

### 平台回归

Web/Pages 与 Windows Desktop 均需验证构建、Worker、文件读写、自动恢复、音频解锁和页面生命周期。

## 15. 设计决策记录（ADR）

| ID | 当前设计方向 | 状态 |
|---|---|---|
| ADR-001 | 保留 Classic GameState，不改造成万能状态模型 | 设计基线 |
| ADR-002 | 使用 ModeRegistry 管理模式 | 设计基线 |
| ADR-003 | ModeDefinition 采用组合式 Provider | 设计基线 |
| ADR-004 | Ruleset 独立负责规则语义 | 设计基线 |
| ADR-005 | Action 使用统一 Envelope、模式专属 Payload | 设计基线 |
| ADR-006 | Action 与 Event 分离 | 设计基线 |
| ADR-007 | AIProvider 独立于 GameMode | 设计基线 |
| ADR-008 | Worker 消息携带模式/规则/请求/会话身份 | 设计基线 |
| ADR-009 | schemaVersion 与 rulesVersion 分离 | 设计基线 |
| ADR-010 | Replay 播放器共享、规则解释独立 | 设计基线 |
| ADR-011 | Undo 使用模式专属策略 | 设计基线 |
| ADR-012 | 活动对局中不允许应用层切换 GameMode | 设计基线 |
| ADR-013 | 先迁移 Classic，再用测试 Ruleset 证明扩展性 | 设计基线 |
| ADR-014 | 现有项目继续使用 JavaScript ES Modules | 项目约束 |

这些是当前设计方向，不是不可修改的永久规范。实施中若发现代码事实、性能或维护成本与设计冲突，应在对应 PR/Issue 中说明证据、更新本文和决策记录，再继续开发。

## 16. 相关议题边界

- [Issue #30：多模式架构与接入方案](https://github.com/zshebjtzs/tree-grow-game/issues/30) 是本架构的主跟踪议题。
- [Issue #25：Classic、Campaign、Quick 产品方向](https://github.com/zshebjtzs/tree-grow-game/issues/25) 继续跟踪玩法概念和规则设计；它不承担底层架构规范。
- [Issue #24：跳过回合、龟壳防守与博弈平衡性](https://github.com/zshebjtzs/tree-grow-game/issues/24) 是独立的规则研究议题。其结论可能影响未来玩法设计，但不是本架构迁移的前置条件。

## 17. 更新规则

- 本文是多模式架构设计的长期基准，不是每个阶段的任务清单。
- 具体实现任务、验收记录和 PR 链接维护在 Issue #30。
- Quick/Campaign 的玩法规则、平衡性和原型结论维护在 Issue #25 及其后续专项议题。
- 每个阶段完成后更新阶段状态、实现差异和新发现的约束。
- 不要把尚未实现的目标架构描述成当前已有能力。
