import type { Locale } from "@/lib/i18n";

export type GuideSection = {
  id: string;
  title: string;
  summary: string;
  bullets: string[];
};

export type GuideModuleSection = {
  title: string;
  purpose: string;
  actions: string[];
};

export type GuideContent = {
  title: string;
  subtitle: string;
  toc: Array<{ id: string; label: string }>;
  quickStart: GuideSection;
  operationPath: GuideSection;
  modulesTitle: string;
  modules: GuideModuleSection[];
  businessLoop: GuideSection;
  troubleshooting: GuideSection;
};

const zhContent: GuideContent = {
  title: "NexusSales AI 使用手册",
  subtitle: "专业级 AI 销售辅助系统操作指南，实现从内容抓取到线索转化的闭环自动化。",
  toc: [
    { id: "quick-start", label: "快速上手" },
    { id: "operation-path", label: "标准业务路径" },
    { id: "modules", label: "核心功能模块" },
    { id: "business-loop", label: "自动化闭环" },
    { id: "troubleshooting", label: "常见问题排查" },
  ],
  quickStart: {
    id: "quick-start",
    title: "A. 快速上手",
    summary: "三分钟走通从舆情抓取到线索识别的完整流程。",
    bullets: [
      "系统访问：使用提供的管理员凭证登录核心工作台。",
      "核心链路：概览页 (Overview) -> 对话追踪 (Conversations) -> 线索管理 (Leads) -> 播放器 (Replay)。",
      "关键点：点击 Library 开启舆情抓取，AI 将自动分析社交媒体内容并生成线索。",
      "实时反馈：在 Conversations 栏目中查看 AI 推荐的回复内容与客户意图。",
    ],
  },
  operationPath: {
    id: "operation-path",
    title: "B. 标准业务路径",
    summary: "执行以下路径以验证 NexusSales AI 的端到端自动化能力。",
    bullets: [
      "第 1 步：在 Library 模块配置抓取任务（支持 HackerNews, Reddit, 微博等）。",
      "第 2 步：前往 Overview 查看漏斗分布和最新捕获的高热线索 (Top Hot Leads)。",
      "第 3 步：在 Conversations 模块对特定会话进行意图核对与人工接管确认。",
      "第 4 步：进入 Replay 深度复盘 AI 的决策证据链（RAG 来源、工具调用历史）。",
      "第 5 步：在 Settings 微调模型策略，通过 Dry-run 验证决策逻辑的变化。",
    ],
  },
  modulesTitle: "C. 核心功能模块",
  modules: [
    {
      title: "数据概览 (Overview)",
      purpose: "全局视角监控系统运行质量、转化漏斗及高风险预警。",
      actions: [
        "实时追踪全渠道会话覆盖情况。",
        "监控高价值线索分配与转化效率。",
        "分析检索来源 (RAG) 的精确度与覆盖广度。",
      ],
    },
    {
      title: "对话追踪 (Conversations)",
      purpose: "实时会话管理中心。AI 自动分类意图、计算评分并预置回复。",
      actions: [
        "利用标签系统快速筛选意向客户。",
        "查看 AI 的思维链 (CoT) 决策过程。",
        "一键发起人工干预或释放自动驾驶权限。",
      ],
    },
    {
      title: "回放与审计 (Replay)",
      purpose: "精细化复盘单轮对话。提供完整的决策差异化分析 (Diff)。",
      actions: [
        "查看每一轮输出后的状态包差异。",
        "验证 RAG 证据链与工具调用的真实影响。",
        "执行逻辑仿真测试 (Dry-run) 调试话术方案。",
      ],
    },
    {
      title: "知识资产 (Library)",
      purpose: "系统的大脑。管理 RAG 素材、原生文件及多平台抓取任务。",
      actions: [
        "配置多平台舆情监控（支持社交媒体、论坛）。",
        "上传并自动切割业务说明书、SOP 文件。",
        "同步并激活结构化 FAQ 与异议处理话术。",
      ],
    },
    {
      title: "系统配置 (Settings)",
      purpose: "精细化配置 AI 引擎、模型权重与风险阈值。",
      actions: [
        "配置 LLM 模型路由与 API 提供商。",
        "实时调整线索评分逻辑 (Scoring Weights)。",
        "管理全链路审计日志的导出与分析。",
      ],
    },
  ],
  businessLoop: {
    id: "business-loop",
    title: "D. 自动化闭环说明",
    summary: "NexusSales AI 采用“感知 -> 决策 -> 执行 -> 审计”的闭环架构。",
    bullets: [
      "感知：通过 Library 的抓取任务或 Chat Widget 获取原始信息。",
      "决策：Agent 调度中心整合 RAG 知识并生成结构化 Decision。",
      "执行：自动调用工具（如日程预约、CRM 录入）或生成建议回复。",
      "审计：每一步决策都有完整的证据链追踪，支持在 Replay 中 100% 复现。",
    ],
  },
  troubleshooting: {
    id: "troubleshooting",
    title: "E. 常见问题排查",
    summary: "遇到问题时，请优先检查数据链路和配置版本。",
    bullets: [
      "抓取无结果：检查平台链接是否正确，或是否存在反爬限流。建议增加 Crawl Limit。",
      "AI 回复不精准：在 Replay 核对 RAG 原始来源，确认 Library 中相关文档已激活。",
      "界面加载慢：由于数据量大，建议定期在 Settings 中导出陈旧审计日志。",
      "评分不符合直觉：在 Settings 中微调权重，并在 Replay 中拉取最新评分 Breakdown。",
    ],
  },
};

const enContent: GuideContent = {
  title: "NexusSales AI Handbook",
  subtitle: "Master the full automation loop from content crawling to lead conversion.",
  toc: [
    { id: "quick-start", label: "Quick Start" },
    { id: "operation-path", label: "Business Workflow" },
    { id: "modules", label: "Core Modules" },
    { id: "business-loop", label: "Traceable Loop" },
    { id: "troubleshooting", label: "Troubleshooting" },
  ],
  quickStart: {
    id: "quick-start",
    title: "A. Quick Start",
    summary: "Go from content scraping to qualified lead in 3 minutes.",
    bullets: [
      "Access: Sign in to the NexusSales AI workbench with admin credentials.",
      "Primary Path: Overview -> Conversations -> Leads -> Replay.",
      "Activation: Start a crawler in Library to feed AI with social media insights.",
      "Real-time: Monitor intent classification and suggested replies in Conversations.",
    ],
  },
  operationPath: {
    id: "operation-path",
    title: "B. Business Workflow",
    summary: "Follow these 5 steps to verify the end-to-end AI capabilities.",
    bullets: [
      "Step 1: Launch crawl tasks in Library (HackerNews, Reddit, Weibo supported).",
      "Step 2: Monitor funnel health and Top Hot Leads on the Overview page.",
      "Step 3: Audit intents and handle human-handoff flags in Conversations.",
      "Step 4: Deep dive into AI's evidence chain (RAG sources, tool logs) in Replay.",
      "Step 5: Tweak scoring weights in Settings and verify impact via Dry-run Replay.",
    ],
  },
  modulesTitle: "C. Core Modules",
  modules: [
    {
      title: "Data Overview",
      purpose: "Global monitoring of system quality, funnels, and risk signals.",
      actions: [
        "Track multi-channel conversation coverage.",
        "Monitor high-value lead distribution and efficiency.",
        "Analyze RAG source precision and document coverage.",
      ],
    },
    {
      title: "Conversations",
      purpose: "Live operational hub for intent tracking and suggested replies.",
      actions: [
        "Use tagging to filter for high-intent prospects.",
        "Inspect AI's chain-of-thought (CoT) decision logs.",
        "Take over or release autopilot control with one click.",
      ],
    },
    {
      title: "Replay & Audit",
      purpose: "Deep diagnostic tool for turn-by-turn explainability.",
      actions: [
        "Compare decision diffs between states.",
        "Verify RAG context and actual tool execution side-effects.",
        "Run Dry-run simulations for safe logic debugging.",
      ],
    },
    {
      title: "Knowledge Assets",
      purpose: "The system brain. Manage assets, docs, and external crawlers.",
      actions: [
        "Configure multi-platform crawlers (Social Media, Forums).",
        "Ingest and auto-chunk SOPs and business manuals.",
        "Sync and activate structured FAQ/Objection Handling scripts.",
      ],
    },
    {
      title: "Settings",
      purpose: "Unified management of AI engines, scoring, and risks.",
      actions: [
        "Configure Model Routing and LLM providers.",
        "Calibrate Lead Scoring weights in real-time.",
        "Manage audit logging and CSV data exports.",
      ],
    },
  ],
  businessLoop: {
    id: "business-loop",
    title: "D. Traceable Loop",
    summary: "NexusSales AI operates on a 'Percieve-Decide-Execute-Audit' architecture.",
    bullets: [
      "Perceive: Collect data via Library crawlers or Chat Widgets.",
      "Decide: Agent core integrates RAG knowledge to generate structured Decisions.",
      "Execute: Trigger tools (CRM, Calendly) or produce suggested replies.",
      "Audit: Every step is traced with an evidence chain verifiable in Replay.",
    ],
  },
  troubleshooting: {
    id: "troubleshooting",
    title: "E. Troubleshooting",
    summary: "Trace evidence first, then isolate configuration issues.",
    bullets: [
      "No crawl results: Check URL validity or rate-limit warnings. Increase Crawl Limit.",
      "Low reply accuracy: Verify RAG sources in Replay; ensure relevant docs are active in Library.",
      "Slow UI loading: For large datasets, export old logs in Settings to clear history.",
      "Score mismatch: Adjust weights in Settings and verify via Replay breakdown.",
    ],
  },
};

export function getGuideContent(locale: Locale): GuideContent {
  return locale === "zh" ? zhContent : enContent;
}

