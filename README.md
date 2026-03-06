# DecisionGraph

DecisionGraph 是一个面向销售流程的多 Agent AI 工作台。

它不是把所有事情都塞进一个“大模型对话框”里，而是把一次用户消息拆成一条可回放、可审计、可诊断的 Agent 链路：意图判断、检索、工具执行、回复生成、合规复核、回合总结分别由不同节点负责。

当前运行时基于 LangGraph 实现，真实拓扑定义在 `backend/app/agents/runtime.py`。

## 项目定位

这个项目解决的不是“AI 会不会聊天”，而是下面这些更接近业务系统的问题：

- 一条销售对话是否有明确的决策过程
- 工具调用是否有前置判断，而不是模型随意编造
- 检索结果是否能进入回答链路，并在回放里看见证据
- 合规检查是否独立于生成过程，避免生成和审查混在一起
- 出现 fallback、工具失败、检索失败时，系统是否能明确暴露原因

因此，这个仓库的核心不是单个 prompt，而是一个多 Agent 运行时。

## 多 Agent 拓扑

单轮消息的实际执行链路如下：

```mermaid
flowchart LR
    START([START]) --> SUP["supervisor"]

    SUP -->|"needs_rag = true"| RET["retriever"]
    SUP -->|"needs_rag = false and needs_tool = true"| TOOL["tool_executor"]
    SUP -->|"otherwise"| SALES["sales"]

    RET -->|"needs_tool = true"| TOOL
    RET -->|"otherwise"| SALES

    TOOL --> SALES
    SALES --> QA["qa"]
    QA --> ANA["analyst"]
    ANA --> END([END])
```

对应的路由条件是：

- `supervisor -> retriever`: `needs_rag = true`
- `supervisor -> tool_executor`: `needs_rag = false and needs_tool = true`
- `supervisor -> sales`: 其余情况
- `retriever -> tool_executor`: `needs_tool = true`
- `retriever -> sales`: 其余情况
- 固定主链：`tool_executor -> sales -> qa -> analyst -> END`

这套拓扑定义在：
- `backend/app/agents/runtime.py`

## 为什么要拆成多个 Agent

如果只用一个大模型节点，系统会面临几个典型问题：

- 路由、检索、工具调用、生成、审查混在一起，失败时很难定位问题
- 工具参数容易被模型“顺手编出来”，而不是经过结构化提取
- 合规审查会被生成结果污染，难以形成独立复核
- 回放里只能看到最终一句话，看不到中间决策
- 很难针对不同节点做模型选型、fallback 和运维诊断

DecisionGraph 把这些职责拆开，是为了让每个节点做单一职责的事情，并且保留节点级元数据。

## 每个 Agent 的设计

### 1. Supervisor

职责：判断这一轮用户消息是什么意图，是否需要检索，是否需要工具。

在当前实现里，`supervisor` 会输出这些关键字段：

- `intent`
- `needs_rag`
- `needs_tool`
- `asset_type`
- 节点级 `provider / model_used / fallback_reason`

输入：
- 用户当前消息 `user_message`

输出：
- 路由决策
- 后续节点所需的基础上下文

为什么必须独立：
- 路由是整条链路的入口，错误会放大到后面所有节点
- 需要单独记录“为什么走检索”“为什么走工具”
- 这类任务更适合短上下文、强结构化输出，不应该和文案生成混在一起

对应代码：
- `backend/app/agents/runtime.py`
- `backend/app/services/sales_llm.py`

### 2. Retriever

职责：当消息需要知识库证据时，从文档和 chunk 中检索相关内容。

输入：
- `conversation_id`
- `user_message`
- `asset_type`
- embedding 配置

输出：
- `retrieval_sources`
- `retrieval_meta`

`retrieval_meta` 会记录：
- 请求的 embedding provider / model
- 实际命中的 provider / model
- 检索策略
- fallback 原因

为什么必须独立：
- 检索和生成是两种完全不同的任务
- RAG 的问题首先要判断是“没检到”还是“生成没用上”
- embedding fallback、向量回填、source ranking 都需要独立诊断

对应代码：
- `backend/app/agents/runtime.py`
- `backend/app/services/rag.py`
- `backend/app/services/embeddings.py`

### 3. Tool Executor

职责：把“需要调用业务工具”这件事从纯文本生成里拿出来，先做结构化抽取，再决定是否真正执行工具。

当前主要处理两类场景：
- `pricing`
- `schedule`

输入：
- `intent`
- `user_message`
- 当前线索信息，例如 `lead_email`

输出：
- `tool_calls`
- `tool_requirements`

当参数不完整时：
- 不执行工具
- 只返回缺失字段，由 `sales` 继续追问

当参数完整时：
- 触发 `calc_quote`
- 触发 `create_checkout_link`
- 或触发 `schedule_meeting`

为什么必须独立：
- 工具调用的关键不是“能不能调”，而是“什么时候调、参数是否齐全”
- 把工具执行放进生成节点，模型很容易编造金额、时间、邮箱等关键字段
- 独立节点可以显式区分“未执行”和“执行失败”

对应代码：
- `backend/app/agents/runtime.py`
- `backend/app/services/tool_registry.py`

### 4. Sales

职责：基于用户消息、检索证据、工具结果和销售上下文，生成结构化销售决策和最终回复。

这是当前系统里最核心的生成节点。

输入：
- `user_message`
- `intent`
- `lead_stage`
- `retrieval_sources`
- `tool_calls`
- `tool_requirements`
- scoring weights
- playbook context

输出：
- `DecisionModel`
- `message_to_user`
- 节点级模型元数据

`DecisionModel` 是整条链路的核心结构化产物，里面会包含：
- 下一阶段建议
- 用户回复文案
- lead score
- 风险标记等决策字段

为什么必须独立：
- 这是唯一真正负责“对用户说什么”的节点
- 它需要消费前面节点的结果，但不应该兼任检索和审查
- 这个节点需要支持真实流式输出，并保留结构化 JSON 校验与 fallback

对应代码：
- `backend/app/agents/runtime.py`
- `backend/app/services/sales_llm.py`
- `backend/app/schemas.py`

### 5. QA

职责：对 `sales` 生成的结果做独立复核，而不是默认相信生成结果。

输入：
- `DecisionModel`
- 用户当前消息

输出：
- `QAReview`
- 修订后的 `decision`
- `risk_flags`
- 重算后的 score breakdown

如果 QA 判断不能直接放行：
- 可以改写 `message_to_user`
- 可以补充风险标记
- 可以阻止不合规表达直接发给用户

为什么必须独立：
- 生成和审查混在一个节点里，很难保证“第二视角”
- 销售类场景对承诺、措辞、风险表述更敏感
- 把 QA 单独拆出来，后续才能继续扩展成更强的审计节点

对应代码：
- `backend/app/agents/runtime.py`
- `backend/app/services/sales_llm.py`

### 6. Analyst

职责：在回合结束后，生成一个更适合运营和复盘的总结视图。

输入：
- `decision`
- `retrieval_sources`
- `tool_calls`
- `qa_review`
- `routing_nodes`

输出：
- `summary`
- `objection`
- `missing_fields`
- `recommended_followup`
- playbook 命中信息
- score breakdown

为什么必须独立：
- 面向用户的回复，和面向运营的回放摘要，不应该是同一种输出
- analyst 负责把一轮对话“翻译”为业务可读的总结
- 这也是 replay 页面可解释性的基础

对应代码：
- `backend/app/agents/runtime.py`
- `backend/app/services/sales_llm.py`

## 节点之间如何协作

### 路由字段

链路主要靠这些状态字段协作：

- `intent`
- `needs_rag`
- `needs_tool`
- `asset_type`
- `tool_requirements`
- `retrieval_sources`
- `decision`
- `qa`
- `analyst`

其中最关键的两个分流条件是：

- `needs_rag = true` 时，先走 `retriever`
- `needs_tool = true` 时，进入 `tool_executor`

### 节点级元数据

每个关键节点都会保留自己的运行信息，便于回放和诊断：

- `provider`
- `model_used`
- `fallback_model`
- `fallback_reason`

这意味着你不仅能看到“最后回复是什么”，还能看到：
- 哪个节点用了什么模型
- 有没有触发 fallback
- 是模型失败、配置缺失，还是检索失败

## 当前支持的业务能力

### 销售对话
- FAQ / comparison / case 等通用销售问答
- 报价咨询
- 预约演示

### RAG 与知识库
- 手动录入文档
- 文件上传入库
- chunk 与 embedding
- openai 兼容 embedding 与 hash fallback
- embedding backfill
- retrieval timeline 与来源可视化

### Crawler
- `webpage`：导入公开网页正文
- `hackernews`
- `reddit`

### 运维与审计
- replay 回放
- tool calls 可视化
- retrieval fallback 诊断
- agent fallback 诊断
- system events

## 技术栈

### 后端
- FastAPI
- SQLAlchemy Async
- LangGraph
- Celery
- PostgreSQL
- Redis

### 前端
- Next.js 15
- React 19
- TypeScript
- Tailwind CSS

### 模型接入
- 阿里云百炼（DashScope）OpenAI 兼容接口
- Qwen 系列模型
- `text-embedding-v4`

## 快速启动

### 1. 创建 `.env`

```powershell
Copy-Item .env.template .env
```

### 2. 填写最小配置

```env
OPENAI_API_KEY=你的百炼Key
OPENAI_API_BASE=https://dashscope.aliyuncs.com/compatible-mode/v1
SECRET_KEY=替换成你自己的随机密钥
ADMIN_USERNAME=admin
ADMIN_PASSWORD=替换成你自己的管理员密码
CORS_ALLOWED_ORIGINS=http://localhost:3300,http://127.0.0.1:3300
```

如果你希望 RAG 使用远程 embedding：

```env
EMBEDDING_PROVIDER=openai
OPENAI_EMBEDDING_MODEL=text-embedding-v4
```

### 3. 启动

```powershell
docker compose up -d --build
```

默认地址：
- 前端：`http://localhost:3300`
- 后端：`http://localhost:8000`
- 健康检查：`http://localhost:8000/health`

## 建议验证路径

### 1. 报价链路

向对话发送：

```text
Please quote the growth plan for 3 seats with 10% discount.
```

预期：
- supervisor 路由到 `pricing`
- tool executor 触发 `calc_quote` 和 `create_checkout_link`
- sales 生成结构化回复
- qa 和 analyst 在 replay 中可见

### 2. 预约链路

```text
Book a demo at 2026-03-10T09:00:00Z for demo@example.com.
```

预期：
- 路由到 `schedule`
- tool executor 触发 `schedule_meeting`
- replay 中能看到工具结果和节点元数据

### 3. RAG 链路

- 在知识库中导入文档或网页
- 确认 embedding 覆盖率
- 在会话里问一个依赖知识库的问题

预期：
- replay 中能看到 retrieval timeline
- 能看到 requested provider 和 actual provider
- 成功时 `fallback_reason` 为空

## 当前状态

这个仓库目前已经达到较强的 MVP / Demo Ready 状态：

- 多 Agent 运行时已接入真实模型链路
- 报价、预约、RAG、crawler 主链路可运行
- system events、fallback、retrieval、tool calls 可诊断
- Docker 启动可用
- 前后端都可以独立验证

## 当前边界

- `webpage` crawler 只支持静态 HTML，不支持重度 JS 渲染页面
- 数据库 settings 非空时优先于 `.env`
- 这里的 `openai` 指 OpenAI 兼容接口形态，在本项目里可以直接接阿里云百炼
- 如果要直接用于生产环境，还需要继续收紧密钥管理、监控、域名和部署策略

## 项目结构

```text
backend/    FastAPI 后端、LangGraph runtime、工具、任务、API
frontend/   Next.js 管理后台与前端 widget
infra/      备用 compose 配置
shared/     共享资源
docs/       补充文档
```
