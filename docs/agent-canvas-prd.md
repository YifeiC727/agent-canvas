# Agent Canvas PRD

> Architecture note (2026-11-30): the architecture baseline and accepted decisions now live in [architecture/architecture-v1.md](architecture/architecture-v1.md) and [adr/README.md](adr/README.md). Where this earlier PRD conflicts with those documents, the architecture baseline and ADRs take precedence.

> 状态：Architecture-reconciled draft v0.2  
> 更新：2026-12-01  
> 产品形态：Local-first VS Code Extension + Local Orchestrator  
> 暂定名称：Agent Canvas

## 1. 产品摘要

Agent Canvas 是一个面向长期 Project 的人类—多 Agent 协作工作台。用户在 VS Code 中通过空间画布创建、组织并直接与多个 Agent 对话；Agent 围绕同一个项目共享经过权限控制的任务、Artifact、Decision 和项目记忆，而不是盲目共享全部聊天记录。

第一阶段不试图取代 Codex、Claude Code 或 Copilot，而是成为它们之上的统一项目层和交互层。

## 2. 问题

现有 AI 工作方式有四个主要断点：

1. 对话被隔离在不同窗口或 session 中，信息交接依赖手工总结。
2. 子 Agent 的调用对用户不透明，用户通常不能直接进入子 Agent 的对话。
3. 并行任务缺少统一的空间视图、状态、依赖关系和人工介入点。
4. 项目知识散落在聊天记录里，难以追踪、复用、审计和版本化。

## 3. 产品目标

### 3.1 MVP 目标

用户可以在一个 VS Code workspace 中：

- 创建多个具名 Agent；
- 在画布上查看和操作 Agent、真实 Delegation 以及按需展开的 Artifact lineage；
- 分别与每个 Agent 直接对话；
- 将有目标、验收条件和显式上下文的工作委派给一个 Agent；
- 让多个 Agent 并行工作；
- 将一个 Agent 的输出显式 handoff 给另一个 Agent；
- 通过共享 Project Memory 获取稳定的项目事实与决定；
- 查看运行状态、产出和错误；
- 在写文件或执行高风险工具前进行人工批准。

### 3.2 非目标

MVP 不包含：

- 完全自治的“AI 公司”；
- 任意复杂的 BPMN/no-code 自动化；
- 多用户实时协作；
- 云端 Agent 托管；
- 自建代码编辑器；
- 默认同步所有 Agent 的完整聊天历史；
- 同时支持所有模型厂商和所有 CLI。

## 4. 目标用户与首个场景

### 4.1 目标用户

- 同时处理研究、文档和代码任务的个人知识工作者；
- 需要并行委派但希望保留控制权的开发者；
- 使用 VS Code 管理非代码 Project 的学生、求职者和研究人员。

### 4.2 首个验证场景：实习岗位分析与 CV 管理

默认团队：

- Job Scout：抽取和整理岗位信息；
- Fit Analyst：结合个人背景分析匹配度；
- CV Tailor：针对岗位生成 CV 修改建议；
- Reviewer：检查夸大、证据缺失和表达问题。

参考输入资源（由用户导入或附加，不自动生成空 Artifact 节点）：

- `profile.md`
- `master-cv.md`
- `jobs.csv`
- `evidence-bank.md`
- `application-status.csv`

该场景同时覆盖网页研究、结构化数据、文档编辑、审查、人工批准和多 Agent handoff，比纯代码 demo 更能检验产品是否通用。

## 5. 核心概念

| 概念 | 定义 |
|---|---|
| Project | 对应一个 VS Code workspace，是权限、记忆和 Artifact 的边界 |
| Agent | 有名称、角色、指令、Runtime、工具权限和私有 session 的执行者 |
| Work Item | 延后：仅在需要未分配 backlog、拆分、依赖或调度时引入，不与 Delegation 重复 |
| Artifact | 导入、产出或从 Run 结果提升的、具有版本与来源的文件、网页快照、结构化结果、diff 或报告 |
| Delegation | 从用户或来源 Agent 到目标 Agent 的持久协作契约，包含目标、验收条件和显式上下文 |
| Decision | 经用户或授权 Agent 确认的长期项目结论 |
| Project Memory | 由项目事实、Decision 和 Artifact 索引组成的共享记忆 |
| Checkpoint | Agent 暂停并等待人工输入或批准的状态 |
| Run | Agent 在一个 Session 中的一次可追踪执行尝试 |

## 6. 用户体验

### 6.1 VS Code 入口

- Activity Bar：Agent Canvas 图标；
- Side Bar：Project、Agent、Delegation、Run 列表；
- Editor Tab：可缩放、拖拽的主画布；
- Panel：运行日志、审批队列、diff 和 terminal 输出；
- Command Palette：创建 Agent、发起委派、打开画布、暂停全部运行。

### 6.2 画布节点

- Agent Node：头像、角色、状态、当前 Run/Delegation、未读消息；
- Delegation Edge/Inspector：请求者、执行者、目标、验收条件、共享引用、状态与结果；
- Artifact Node/Inspector：仅在真实资源存在且当前视图需要时显示文件/URL/结果类型、版本、来源与消费者；
- Decision Node：结论、状态、依据、确认者；
- Checkpoint Node：待批准动作和风险说明。

### 6.3 语义关系图

- policy topology：可执行的允许委派、默认评审/升级路径和上下文类别政策；
- active collaboration：由真实 Delegation/Run 事件产生的当前协作；
- information lineage：Run 使用、产出、传递 Artifact 和结果的来源关系。

连线必须对应领域事件或可被 Orchestrator 执行的持久化政策，不能只是视觉装饰。拖动后的空间相邻只影响布局，不改变权限、上下文或 Agent 通信。

### 6.4 核心流程

```mermaid
flowchart LR
    U[用户] -->|创建/直接对话| A[Agent]
    U -->|创建协作契约| G[Delegation]
    G -->|执行者| A
    A -->|读取授权上下文| M[Project Memory]
    A -->|执行尝试| R[Run]
    R -->|产出| F[Artifact / Diff]
    R -->|高风险动作| C[Checkpoint]
    C -->|批准/拒绝/修改| U
    F -->|handoff packet| B[另一个 Agent]
    U -->|确认| D[Decision Log]
    D --> M
```

## 7. 记忆与上下文设计

### 7.1 四层记忆

1. Project Constitution：目标、约束、术语和偏好；
2. Artifact Memory：项目文件与外部资料；
3. Decision Log：经过确认的长期决定；
4. Agent Session：每个 Agent 的私有对话历史。

### 7.2 Context Compiler

每次执行前由 Context Compiler 生成最小上下文包：

```text
Run/delegation brief
+ relevant project rules
+ explicitly attached artifacts
+ relevant accepted decisions
+ upstream handoff packet
+ bounded recent agent history
```

默认不加入其他 Agent 的完整 transcript。跨 Agent 信息通过 Artifact、Decision 或 Handoff Packet 传递。

### 7.3 Handoff Packet

```ts
interface HandoffPacket {
  sourceAgentId: string;
  targetAgentId: string;
  delegationId: string;
  summary: string;
  claims: Array<{ text: string; evidenceRefs: string[] }>;
  artifactRefs: string[];
  openQuestions: string[];
  requestedAction: string;
}
```

## 8. 版本规划

### V0 — Interaction Spike（约 3–5 天）

目标：证明 VS Code Webview 中的多 Agent 直接对话和画布交互成立。

- VS Code extension skeleton；
- Webview 画布；
- 创建/移动/删除 Agent Node；
- 每个 Agent 独立 chat panel；
- 一个 Runtime Adapter；
- 本地 JSON/SQLite 持久化；
- mock run 状态。

退出条件：重启 VS Code 后画布和聊天仍可恢复；可同时打开两个 Agent 对话。

### V0.1 — Usable Local MVP

- Agent 与真实 Delegation/Run 投影；
- 真实流式模型响应；
- 多 Run 并行；
- 显式 handoff；
- Project Constitution 和 Decision Log；
- 文件读取权限；
- 写文件前审批；
- Run timeline、错误和取消；
- 求职/CV 验收 fixture，不作为常驻界面按钮。

退出条件：用户能完整完成“岗位分析 → 匹配度 → CV 建议 → 审查”的流程，不需要手工复制对话。

### V0.2 — Developer Project Support（约 3–5 周）

- diff viewer 与 apply/reject；
- terminal/tool approval；
- Git branch/worktree isolation；
- Agent review/critic 模式；
- workspace file watcher；
- MCP tool adapter；
- token/费用和运行限制。

退出条件：两个 Agent 能在隔离 worktree 并行修改同一代码库，由用户审查并合并结果。

### V0.3 — Runtime Interoperability

- 第二个 Runtime Adapter；
- Codex/Claude/Copilot 等 CLI 或 SDK session 适配；
- Runtime capability negotiation；
- Agent template 与 Project template；
- 可导入/导出 canvas manifest。

### V1 — Project Operating System

- 可配置自动路由和条件边；
- 可复用 workflow/subgraph；
- 长期任务与通知；
- 评测、回放与运行对比；
- 多用户协作和权限；
- 可选远程执行器。

## 9. 技术架构

```mermaid
flowchart TB
    subgraph VSCode[VS Code Extension Host]
      CMD[Commands & Views]
      API[VS Code API Adapter]
      WEB[Webview UI: Canvas + Chat + Timeline]
    end

    subgraph Core[Local Orchestrator]
      BUS[Typed Event Bus]
      REG[Agent / Delegation Registry]
      SCHED[Run Scheduler]
      CTX[Context Compiler]
      PERM[Permission Broker]
      ART[Artifact Service]
    end

    subgraph Runtime[Runtime Adapters]
      CODEX[Codex app-server Adapter]
      CLI[Legacy codex exec Adapter]
      MCP[MCP Adapter]
    end

    subgraph Storage[Project-local Storage]
      DB[(SQLite Event Store)]
      MAN[.agent-canvas/project.yaml]
      MEM[Markdown Decisions / Memory]
      FS[Workspace Files]
      GIT[Git / Worktrees]
    end

    WEB <-->|postMessage typed protocol| CMD
    CMD <--> API
    CMD <--> BUS
    BUS <--> REG
    BUS <--> SCHED
    SCHED --> CTX
    SCHED --> PERM
    SCHED <--> CODEX
    SCHED <--> CLI
    SCHED <--> MCP
    CTX <--> ART
    REG <--> DB
    BUS <--> DB
    ART <--> MAN
    ART <--> MEM
    ART <--> FS
    API <--> GIT
```

### 9.1 进程边界

MVP 推荐将 Orchestrator 运行在 VS Code Extension Host 内，减少进程通信和部署成本。Runtime 需要隔离或长时间运行后，再拆成 local daemon。

### 9.2 Webview 与 Extension Host 通信

Webview 不直接访问文件系统或模型密钥，只发送强类型 command：

```ts
type UiCommand =
  | { type: 'agent.create'; payload: CreateAgentInput }
  | { type: 'chat.send'; payload: SendMessageInput }
  | { type: 'delegation.create'; payload: CreateDelegationInput }
  | { type: 'run.cancel'; payload: { runId: string } }
  | { type: 'approval.resolve'; payload: ApprovalResolution };

type DomainEvent =
  | { type: 'agent.created'; payload: Agent }
  | { type: 'message.delta'; payload: MessageDelta }
  | { type: 'run.statusChanged'; payload: RunStatus }
  | { type: 'artifact.created'; payload: Artifact }
  | { type: 'approval.requested'; payload: ApprovalRequest };
```

Extension Host 负责验证 command、执行副作用并返回 event。这样可回放、测试并在未来迁移到独立 daemon。

### 9.3 VS Code API 使用

| 能力 | VS Code API |
|---|---|
| 主画布 | `WebviewPanel` / `WebviewViewProvider` |
| Agent/Delegation 列表 | `TreeDataProvider` |
| 命令 | `commands.registerCommand` |
| 项目文件 | `workspace.fs`、`workspace.findFiles` |
| 文件变化 | `FileSystemWatcher` |
| 修改预览 | `workspace.openTextDocument`、`vscode.diff` |
| Terminal | `window.createTerminal` 或 `Pseudoterminal` |
| Secret | `ExtensionContext.secrets` |
| 状态 | `workspaceState` + Project SQLite |
| Git | 内置 Git extension API 或 CLI adapter |

### 9.4 Runtime Adapter

```ts
interface AgentRuntimeAdapter {
  readonly id: string;
  capabilities(): Promise<RuntimeCapabilities>;
  createSession(input: CreateSessionInput): Promise<RuntimeSession>;
  send(input: RuntimeMessageInput): AsyncIterable<RuntimeEvent>;
  cancel(runId: string): Promise<void>;
  resume?(checkpoint: RuntimeCheckpoint): AsyncIterable<RuntimeEvent>;
}
```

UI 不依赖某个模型供应商。Runtime Event 在进入 Event Store 前被规范化。

## 10. 数据模型

核心表/聚合：

- `projects`
- `agents`
- `artifacts`
- `decisions`
- `sessions`
- `messages`
- `runs`
- `events`
- `handoffs`
- `approval_requests`
- `canvas_nodes`
- `canvas_edges`

SQLite 是运行事实源；可读的 `project.yaml`、Decision Markdown 和 Artifact 文件作为可版本化出口。UI 状态不能成为业务事实源。

## 11. 安全与权限

- Project 是默认权限边界；
- Agent 只能读取显式授权目录；
- Webview 永远不能获得 API key；
- shell、网络、写文件和删除操作独立授权；
- 所有工具调用记录输入、输出、Agent、Run 和时间；
- 删除、覆盖、外部发送等不可逆动作默认必须审批；
- 来自网页和文件的内容视为不可信数据，不能升级为系统指令；
- Handoff 可以过滤敏感 Artifact 和 transcript。

## 12. MVP 验收标准

### 功能

- 创建至少 4 个 Agent 并保持独立 session；
- 同时运行至少 3 个只读任务；
- 用户可以进入任一 Agent 的对话并继续交流；
- handoff 后目标 Agent 能引用来源 Artifact 和未决问题；
- 重启 VS Code 后恢复 Project、画布、消息和 Run 历史；
- Agent 写 workspace 文件前展示审批；
- 用户能取消运行且 UI 最终状态一致。

### 质量

- UI command 和 domain event 具有 schema 校验；
- Event Store 能回放出当前 Run 状态；
- Runtime Adapter 有 contract tests；
- 未经批准的写入测试必须失败；
- 典型项目拥有一键导出能力，不依赖隐藏全局状态。

## 13. 成功指标

首轮测试关注行为指标而不是用户量：

- 完成一次跨 Agent 项目时，手工复制粘贴上下文次数为 0；
- 用户能在 10 秒内回答“每个 Agent 正在做什么”；
- 每项最终结论都能追溯到 Agent、Run 和 Artifact；
- 至少 80% 的跨 Agent 信息通过 Handoff/Artifact/Decision 传递；
- 项目重开后不需要重新解释核心目标和既有决定。

## 14. 主要风险

| 风险 | 缓解策略 |
|---|---|
| 画布变成复杂流程编辑器 | 默认只显示 Agent 与活跃 Delegation；policy/lineage/history 按筛选展开 |
| 共享记忆污染 | Decision 需确认；上下文按需编译 |
| 多 Agent 成本失控 | 并发上限、预算、取消、usage 展示 |
| CLI session 难以稳定适配 | V0 先用一个官方 SDK；CLI 放到 V0.3 |
| Webview 与状态不同步 | Event sourcing + typed protocol |
| 并行写文件冲突 | V0.1 统一审批；V0.2 引入 worktree |
| 非代码场景被边缘化 | 首个模板选择求职/CV，而非代码 demo |

## 15. 已冻结方向与案例目录

Runtime、协议、存储、权限与进程边界由 `docs/architecture/` 和 ADR 冻结。产品行为以 `docs/product/use-case-catalog.md` 为准，当前执行顺序见 `docs/development-roadmap.md`。
