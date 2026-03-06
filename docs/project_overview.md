# AI 销售系统 - 项目全景文档

> 最近更新：2026-03-04  
> 本文档记录项目的**真实代码结构、模块职责、数据模型与调用链路**，供后续开发参考，请随功能迭代持续更新。

---

## 1. 技术栈

| 层级 | 技术 |
|------|------|
| 前端 | TypeScript + Next.js (App Router) + Tailwind CSS |
| 后端 | Python + FastAPI + SQLAlchemy (async) |
| 数据库 | PostgreSQL + pgvector |
| 异步任务 | Redis + Celery |
| Agent 编排 | LangGraph + LangChain |
| 流式回复 | SSE (Server-Sent Events) |
| 模型 | 通义千问系列 (qwen-plus / qwen-turbo / qwen-long)，通过 OpenAI 兼容接口调用 |
| 向量 | 双轨：内置 hash 向量 (8维) + OpenAI embedding (1536维, text-embedding-3-small) |

---

## 2. 目录结构

```text
ai销售系统/
├── backend/
│   └── app/
│       ├── agents/               # LangGraph 多智能体运行时
│       │   └── runtime.py        # 状态图定义、节点编排、路由逻辑 (463行)
│       ├── api/                  # FastAPI 路由层 (17 个文件)
│       │   ├── auth.py           # 登录 JWT
│       │   ├── conversations.py  # 对话 CRUD + 流式 SSE
│       │   ├── widget.py         # Widget 会话/消息/限流 (9KB)
│       │   ├── dashboard.py      # Overview 看板数据
│       │   ├── leads.py          # 线索管理
│       │   ├── library.py        # 知识库 Asset/Document 管理
│       │   ├── tools.py          # 工具注册与测试
│       │   ├── playbooks.py      # Playbook CRUD + 版本发布
│       │   ├── automations.py    # 自动化规则
│       │   ├── crawlers.py       # 爬虫任务入口
│       │   ├── qa_logs.py        # 审计日志查询
│       │   ├── exports.py        # CSV 导出 + 导出审计
│       │   ├── settings.py       # 系统配置 + 模型路由
│       │   ├── system_events.py  # 系统事件查询
│       │   ├── tasks.py          # Celery 任务状态
│       │   └── deps.py           # 依赖注入 (DB session, auth)
│       ├── core/
│       │   ├── config.py         # Pydantic Settings (所有环境变量)
│       │   └── security.py       # JWT 签发/验证
│       ├── db/
│       │   └── session.py        # AsyncSession 工厂
│       ├── services/             # 核心业务逻辑
│       │   ├── chat_turn.py      # 对话主流程 (process_turn / stream_turn)
│       │   ├── sales_llm.py      # LLM 决策生成 + 规则降级 (423行)
│       │   ├── rag.py            # 向量检索 retrieve_top_k (双路召回)
│       │   ├── embeddings.py     # 向量计算 (hash + OpenAI 自动降级)
│       │   ├── tool_registry.py  # 工具注册中心 + 执行 (372行)
│       │   ├── automation_engine.py # 自动化触发引擎
│       │   ├── crawler_registry.py  # 爬虫适配器 (HN + Reddit)
│       │   ├── seed.py           # 初始化种子数据
│       │   ├── retrieval_evidence.py
│       │   ├── retrieval_snapshot.py
│       │   └── widget_rate_limiter.py
│       ├── tasks/
│       │   ├── celery_app.py     # Celery 实例
│       │   └── jobs.py           # 异步任务 (文档入库 + 爬虫)
│       ├── eval/                 # RAG 评估
│       ├── tests/                # 12 个测试文件
│       ├── models.py             # 17 张数据表 (254行)
│       ├── schemas.py            # Pydantic 模型 (348行)
│       └── main.py               # FastAPI 入口
├── frontend/
│   ├── app/
│   │   ├── page.tsx              # 登录页
│   │   ├── widget/               # 访客 Widget
│   │   ├── widget-demo/          # Widget 演示页
│   │   └── workbench/            # 管理台 (13 个子页面)
│   │       ├── overview/         # 全局数据看板
│   │       ├── dashboard/        # 仪表盘
│   │       ├── conversations/    # 对话列表 + 详情
│   │       ├── leads/            # 线索管理
│   │       ├── library/          # 知识库
│   │       ├── tools/            # 工具管理
│   │       ├── playbooks/        # Playbook 管理
│   │       ├── automations/      # 自动化规则
│   │       ├── qa-logs/          # 审计日志
│   │       ├── replay/           # 回放页 (6 文件)
│   │       ├── settings/         # 系统设置
│   │       ├── channels/         # 渠道管理
│   │       └── guide/            # 引导页
│   ├── components/               # UI 组件
│   ├── lib/
│   │   ├── api.ts                # 前端 API 封装 (12KB)
│   │   ├── i18n.ts               # 国际化
│   │   └── use-admin-token.ts    # Token Hook
│   └── types/                    # 类型定义
├── infra/
│   └── docker-compose.yml
├── docs/                         # 文档
├── shared/                       # 共享类型
└── 需求文档/                     # 原始需求 (3 个文件)
```

---

## 3. 数据模型 (17 张表)

| 表名 | 核心字段 | 用途 |
|------|----------|------|
| `leads` | visitor_id, name, email, phone, stage, score, tags | 线索/客户 |
| `conversations` | lead_id, status | 对话会话 |
| `messages` | conversation_id, role, content, decision_json | 消息 (含结构化决策) |
| `playbooks` | name, is_active | 销售剧本 |
| `playbook_versions` | playbook_id, version, config_json | 剧本版本 |
| `assets` | asset_type, title, content, is_enabled | 知识资产 (FAQ/话术) |
| `documents` | title, source, status | 文档 (RAG 知识源) |
| `chunks` | document_id, chunk_index, text, embedding(8维) | 文档分块 + hash 向量 |
| `chunk_embeddings` | chunk_id, provider, embedding(1536维) | 多 provider 向量扩展表 |
| `retrieval_logs` | conversation_id, chunk_id, score | 检索命中记录 |
| `tool_definitions` | name, input/output_schema, rate_limit | 工具注册表 |
| `tool_call_logs` | conversation_id, tool_name, input/output_json, status | 工具调用审计 |
| `audit_logs` | decision/routing/retrieval/tool_calls/qa/analyst_json | 全链路审计 (每轮一条) |
| `meetings` | lead_id, title, start_time, contact, status | 预约会议 |
| `events` | lead_id, conversation_id, event_type, payload | 业务事件 |
| `system_events` | event_type, payload | 系统事件 (限流等) |
| `tasks` | lead_id, title, status, due_at | 待办任务 |
| `settings` | timezone, quiet_hours, scoring_weights, model_config_json | 全局配置 |
| `export_audit_logs` | exported_by, export_type, filters | 导出审计 |
| `crawl_runs` | platform, target, status, fetched_count, document_id | 爬虫任务记录 |

---

## 4. 核心调用链

### 4.1 对话主链 (同步)
```
POST /api/conversations/{id}/messages
  → chat_turn.process_turn()
    → _load_turn_context() → 获取 Conversation + Lead
    → agents/runtime.run_agent_turn()
      → supervisor_node: infer_intent() → 路由决策
      → retriever_node: rag.retrieve_top_k() → 双路向量检索
      → tool_node: tool_registry.execute_tool() → 工具调用
      → sales_node: sales_llm.generate_sales_decision() → LLM 生成决策
      → qa_node: 合规检查 + compute_lead_score_with_breakdown()
      → analyst_node: 汇总元信息
    → _persist_turn_result()
      → 写 Message (含 decision_json)
      → 更新 Lead.stage + Lead.score
      → automation_engine.evaluate_automations() → 自动化触发
      → 写 AuditLog (全字段)
    → commit
```

### 4.2 对话主链 (流式 SSE)
```
POST /api/conversations/{id}/assistant/stream
  → chat_turn.stream_turn()
    → run_agent_turn(stream_callback=on_chunk)
    → SSE 事件序列: chunk* → decision → done
```

### 4.3 爬虫链路
```
POST /api/crawlers/runs
  → 创建 CrawlRun 记录
  → Celery: crawl_comments_task()
    → crawler_registry.crawl_comments(platform, target, max_comments)
      → HackerNews: hn.algolia.com API (递归评论树)
      → Reddit: {url}.json 原生接口
    → 合并评论文本 → 创建 Document
    → _chunk_text(220字符) → 写 Chunk + embedding
    → 更新 CrawlRun.status = "done"
```

### 4.4 文档入库链路
```
POST /api/library/documents
  → 创建 Document 记录
  → Celery: ingest_document_task()
    → 删除旧 Chunk → _chunk_text()
    → 每个 chunk:
      → embed_text(hash) → 写入 Chunk.embedding
      → embed_text_with_provider(openai) → 写入 ChunkEmbedding
    → Document.status = "indexed"
```

---

## 5. 多智能体架构 (LangGraph)

### 5.1 状态图节点

```mermaid
graph LR
    START --> supervisor
    supervisor -->|needs_rag| retriever
    supervisor -->|needs_tool| tool_executor
    supervisor -->|direct| sales
    retriever -->|needs_tool| tool_executor
    retriever -->|no_tool| sales
    tool_executor --> sales
    sales --> qa
    qa --> analyst
    analyst --> END
```

### 5.2 各节点职责

| 节点 | 模型分配 | 职责 |
|------|----------|------|
| `supervisor` | model_fast (qwen-turbo) | 意图推断 (关键词规则)、路由决策 |
| `retriever` | embedding model | 调用 `retrieve_top_k` 做向量检索 |
| `tool_executor` | - | 按 intent 执行工具 (calc_quote / create_checkout_link / schedule_meeting) |
| `sales` | model_main (qwen-plus) | 调用 LLM 生成结构化 Decision JSON |
| `qa` | model_fast (qwen-turbo) | 合规审核 (违禁词检测) + lead_score 计算 |
| `analyst` | model_reasoning (qwen-plus) | 汇总 playbook/score_breakdown/agent_models 信息 |

### 5.3 意图识别规则 (`infer_intent`)

| 关键词 | Intent | 触发 RAG | 触发 Tool |
|--------|--------|----------|-----------|
| price/pricing/quote/cost/discount | `pricing` | ✅ | ✅ (calc_quote + create_checkout_link) |
| schedule/meeting/demo | `schedule` | ❌ | ✅ (schedule_meeting) |
| case/example/success | `case` | ✅ | ❌ |
| refund/cancel | `refund` | ✅ | ❌ |
| 其他 | `faq` | ✅ | ❌ |

---

## 6. RAG 检索机制

### 6.1 Embedding 双轨制
- **入库时**：每个 Chunk 无条件生成 `hash` 向量 (8维, SHA256)，同时按配置生成 `OpenAI` 向量 (1536维)
- **检索时**：优先 OpenAI 向量搜索，不足 k 条时用 hash 向量回补 (Backfill)
- **降级**：OpenAI API Key 缺失或调用失败时自动退至 hash

### 6.2 检索策略标签
- `openai_vector_search` — OpenAI 向量命中
- `hash_backfill_for_missing_openai_embeddings` — OpenAI 不足时的 hash 补充
- `hash_vector_search_fallback` — OpenAI 不可用降级
- `hash_vector_search` — 纯 hash 检索

### 6.3 当前局限
- **Chunking 策略**：固定 220 字符硬切，无 overlap，语义割裂风险高
- **无 Rerank**：检索后未做精排，topK 质量全靠向量距离

---

## 7. 爬虫模块

### 7.1 已支持平台

| 平台 | 接口 | 解析方式 |
|------|------|----------|
| HackerNews | `hn.algolia.com/api/v1/items/{id}` | 递归遍历 `children` 评论树 |
| Reddit | `{url}.json` 原生接口 | 递归遍历 `replies` 评论树 |

### 7.2 当前局限
- **无重试**：`raise_for_status()` 直接失败，缺少 Exponential Backoff
- **无代理池**：直连易触发 IP 封禁
- **无增量**：每次全量爬取，无去重机制
- **仅支持 2 个平台**：缺少通用适配器模式

---

## 8. 工具系统

### 8.1 内置工具

| 工具名 | 功能 | 是否有副作用 |
|--------|------|-------------|
| `calc_quote` | 计算报价 (plan × seats × discount × tax) | ❌ 纯计算 |
| `create_checkout_link` | 生成支付链接 (Mock) | ❌ Mock 返回 |
| `schedule_meeting` | 预约会议 (真实写库 + 幂等校验) | ✅ 写 meetings + events |

### 8.2 执行模式
- **Live 模式**：真实写库，适配幂等 (同 contact+start_time 不重复写入)
- **Dry-run 模式**：返回 `simulated=true` + `planned_payload`，不产生副作用
- **全程审计**：每次调用记录到 `tool_call_logs`

---

## 9. 自动化引擎

### 9.1 当前规则 (硬编码)

| 规则 ID | 触发条件 | 动作 |
|---------|----------|------|
| `high_win_probability` | `decision.win_probability >= 0.75` | 创建待办：2小时内跟进 |
| `need_social_proof` | `'social_proof' in predicted_needs` | 创建待办：分享案例包 |
| `need_risk_control` | `'risk_control' in predicted_needs` | 创建待办：发送异议处理资料 |

### 9.2 防护机制
- **静默时段**：`quiet_hours_start` ~ `quiet_hours_end` 内跳过，支持时区
- **日频控**：每个 Lead 每天最多 N 次自动化触发
- **事件审计**：所有触发/跳过均记录到 `events` 表

---

## 10. 测试覆盖 (12 个测试文件)

| 文件 | 覆盖范围 |
|------|----------|
| `test_crawler_registry.py` | 爬虫 URL 解析与适配 |
| `test_decision_schema.py` | Decision JSON schema 验证 |
| `test_embeddings_and_rag.py` | Embedding 计算与 RAG 检索 |
| `test_playbook_and_library_api.py` | Playbook + Library API 集成 |
| `test_playbook_runtime.py` | Playbook 运行时加载 |
| `test_replay_dry_run.py` | Replay Dry-run 流程 |
| `test_retrieval_replay_contract.py` | 检索回放契约 |
| `test_sales_llm.py` | LLM 决策生成 |
| `test_sales_model.py` | 销售模型计算 |
| `test_sse_streaming.py` | SSE 流式协议 |
| `test_tool_registry.py` | 工具注册与执行 |
| `test_widget_rate_limit.py` | Widget 限流 |

运行命令：`python -m pytest backend/app/tests -q`

---

## 11. 配置项速查 (config.py)

| 配置 | 默认值 | 说明 |
|------|--------|------|
| `admin_username` / `admin_password` | admin / admin123 | 登录凭据 |
| `embedding_provider` | hash | 向量 provider (hash/openai) |
| `embedding_dimensions` | 8 | hash 向量维度 |
| `embedding_openai_dimensions` | 1536 | OpenAI 向量维度 |
| `rag_top_k` | 3 | 检索返回条数 |
| `model_main` | qwen-plus-latest | 主模型 (sales 节点) |
| `model_fast` | qwen-turbo-latest | 快速模型 (supervisor/qa 节点) |
| `model_reasoning` | qwen-plus-latest | 推理模型 (analyst 节点) |
| `widget_rate_limit_visitor_per_min` | 30 | Widget 访客限流 |
| `widget_rate_limit_ip_per_min` | 60 | Widget IP 限流 |

---

## 12. 已知待优化项

### 工程层
- [ ] Chunking 策略需升级（加 overlap、按语义切分）
- [ ] 爬虫缺少重试、代理池、增量去重机制
- [ ] `infer_intent` 纯关键词匹配，不支持中文也不支持语义
- [ ] 自动化规则硬编码，无 UI 配置能力
- [ ] QA 节点仅做违禁词匹配，合规策略过于简单

### 产品层
- [ ] 缺少转人工机制 (Human-in-the-Loop)
- [ ] 无 CRM/IM 外部系统集成
- [ ] 知识库缺少销售 SOP / 异议处理库
- [ ] 无访客画像记忆 (跨会话上下文)
- [ ] Widget 仅被动响应，无主动营销触达
- [ ] Dashboard 缺少转化漏斗分析
- [ ] 无 A/B Test 和批量 Dry-run 回放对比能力
