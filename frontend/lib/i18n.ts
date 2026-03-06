export type Locale = "zh" | "en";

export const LOCALE_STORAGE_KEY = "ui_locale";

type Messages = Record<string, string>;

const zh: Messages = {
  "nav.workbench": "工作台",
  "nav.overview": "总览",
  "nav.guide": "使用文档",
  "nav.dashboard": "看板",
  "nav.conversations": "会话",
  "nav.leads": "线索",
  "nav.playbooks": "话术",
  "nav.library": "知识库",
  "nav.tools": "工具",
  "nav.automations": "自动化",
  "nav.channels": "渠道",
  "nav.qa_logs": "质量与日志",
  "nav.settings": "设置",

  "common.sign_out": "退出登录",
  "common.language": "语言",
  "common.loading": "加载中...",
  "common.no_data": "暂无数据",
  "common.copy": "复制",
  "common.copied": "已复制",
  "common.show": "显示",
  "common.hide": "隐藏",
  "common.search": "搜索",

  "login.title": "管理员登录",
  "login.username": "账号",
  "login.password": "密码",
  "login.sign_in": "登录",
  "login.signing_in": "登录中...",
  "login.failed": "登录失败",

  "guide.badge": "业务操作手册",
  "guide.toc_title": "快速导航",
  "guide.open_link": "查看使用文档",

  "settings.title": "设置",
  "settings.admin_timezone": "管理员时区",
  "settings.quiet_start": "静默开始时间 (0-23)",
  "settings.quiet_end": "静默结束时间 (0-23)",
  "settings.max_automation": "每线索每日自动化上限",
  "settings.model_config": "模型配置",
  "settings.llm_provider": "LLM 提供方",
  "settings.llm_api_base": "API Base URL",
  "settings.llm_api_key": "API Key",
  "settings.embedding_provider": "Embedding 提供方",
  "settings.embedding_model": "Embedding 模型",
  "settings.agent_models": "Agent 模型",
  "settings.agent_model_fallbacks": "Agent 回退模型",
  "settings.agent_effective": "实际生效",
  "settings.routing_profile": "路由档位",
  "settings.model_profile": "模型档位",
  "settings.model_main": "主模型",
  "settings.model_main_fallback": "主模型回退",
  "settings.model_fast": "快速模型",
  "settings.model_fast_fallback": "快速模型回退",
  "settings.model_long_context": "长上下文模型",
  "settings.model_long_context_fallback": "长上下文回退",
  "settings.model_reasoning": "推理模型",
  "settings.model_reasoning_fallback": "推理模型回退",
  "settings.agent.supervisor": "Supervisor 模型",
  "settings.agent.sales": "Sales 模型",
  "settings.agent.retriever": "Retriever 模型",
  "settings.agent.qa": "QA 模型",
  "settings.agent.analyst": "Analyst 模型",
  "settings.save": "保存",
  "settings.csv_export": "CSV 导出",
  "settings.export": "导出",
};

const en: Messages = {
  "nav.workbench": "Workbench",
  "nav.overview": "Overview",
  "nav.guide": "Guide",
  "nav.dashboard": "Dashboard",
  "nav.conversations": "Conversations",
  "nav.leads": "Leads",
  "nav.playbooks": "Playbooks",
  "nav.library": "Library",
  "nav.tools": "Tools",
  "nav.automations": "Automations",
  "nav.channels": "Channels",
  "nav.qa_logs": "QA & Logs",
  "nav.settings": "Settings",

  "common.sign_out": "Sign out",
  "common.language": "Language",
  "common.loading": "Loading...",
  "common.no_data": "No data",
  "common.copy": "Copy",
  "common.copied": "Copied",
  "common.show": "Show",
  "common.hide": "Hide",
  "common.search": "Search",

  "login.title": "Admin Login",
  "login.username": "Username",
  "login.password": "Password",
  "login.sign_in": "Sign in",
  "login.signing_in": "Signing in...",
  "login.failed": "Login failed",

  "guide.badge": "Business Operation Manual",
  "guide.toc_title": "Quick Navigation",
  "guide.open_link": "Open Usage Guide",

  "settings.title": "Settings",
  "settings.admin_timezone": "Admin Timezone",
  "settings.quiet_start": "Quiet Hours Start (0-23)",
  "settings.quiet_end": "Quiet Hours End (0-23)",
  "settings.max_automation": "Max Automation per Lead per Day",
  "settings.model_config": "Model Configuration",
  "settings.llm_provider": "LLM Provider",
  "settings.llm_api_base": "API Base URL",
  "settings.llm_api_key": "API Key",
  "settings.embedding_provider": "Embedding Provider",
  "settings.embedding_model": "Embedding Model",
  "settings.agent_models": "Agent Models",
  "settings.agent_model_fallbacks": "Agent Fallback Models",
  "settings.agent_effective": "Effective",
  "settings.routing_profile": "Routing Profile",
  "settings.model_profile": "Model Profile",
  "settings.model_main": "Model Main",
  "settings.model_main_fallback": "Model Main Fallback",
  "settings.model_fast": "Model Fast",
  "settings.model_fast_fallback": "Model Fast Fallback",
  "settings.model_long_context": "Model Long Context",
  "settings.model_long_context_fallback": "Model Long Context Fallback",
  "settings.model_reasoning": "Model Reasoning",
  "settings.model_reasoning_fallback": "Model Reasoning Fallback",
  "settings.agent.supervisor": "Supervisor Model",
  "settings.agent.sales": "Sales Model",
  "settings.agent.retriever": "Retriever Model",
  "settings.agent.qa": "QA Model",
  "settings.agent.analyst": "Analyst Model",
  "settings.save": "Save",
  "settings.csv_export": "CSV Export",
  "settings.export": "Export",
};

export const MESSAGES: Record<Locale, Messages> = { zh, en };

export function normalizeLocale(input: string | null | undefined): Locale {
  return input === "zh" ? "zh" : "en";
}

export function detectBrowserLocale(input: string | null | undefined): Locale {
  if (!input) return "en";
  const normalized = input.toLowerCase();
  return normalized.startsWith("zh") ? "zh" : "en";
}
