"use client";

import {
  Cog,
  Database,
  Download,
  Globe,
  Lock,
  Moon,
  Save,
  Shield,
  Zap,
  Clock,
  ChevronRight,
  Info,
} from "lucide-react";
import { FormEvent, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLocale } from "@/components/locale-provider";
import { toast } from "sonner";
import { downloadCsvExport, getSettings, listExportTypes, patchSettings } from "@/lib/api";
import { useAdminToken } from "@/lib/use-admin-token";

type AgentModelConfig = {
  supervisor: string;
  sales: string;
  retriever: string;
  qa: string;
  analyst: string;
};

type AgentModelFallbackConfig = AgentModelConfig;

type SettingsResponse = {
  timezone?: unknown;
  quiet_hours_start?: unknown;
  quiet_hours_end?: unknown;
  max_automation_per_day?: unknown;
  llm_provider?: unknown;
  provider?: unknown;
  llm_api_base?: unknown;
  llm_api_key?: unknown;
  embedding_provider?: unknown;
  embedding_model?: unknown;
  scoring_weights?: unknown;
  model_profile?: unknown;
  model_main?: unknown;
  model_main_fallback?: unknown;
  model_fast?: unknown;
  model_fast_fallback?: unknown;
  model_long_context?: unknown;
  model_long_context_fallback?: unknown;
  model_reasoning?: unknown;
  model_reasoning_fallback?: unknown;
  agent_models?: Record<string, unknown>;
  agent_model_fallbacks?: Record<string, unknown>;
  effective_llm_provider?: unknown;
  effective_llm_api_base?: unknown;
  effective_embedding_provider?: unknown;
  effective_embedding_model?: unknown;
  effective_agent_models?: Record<string, unknown>;
  effective_agent_model_fallbacks?: Record<string, unknown>;
};

const DEFAULT_AGENT_MODELS: AgentModelConfig = {
  supervisor: "qwen-plus-latest",
  sales: "qwen-plus-latest",
  retriever: "text-embedding-v4",
  qa: "qwen-plus-latest",
  analyst: "qwen-plus-latest",
};

const DEFAULT_AGENT_MODEL_FALLBACKS: AgentModelFallbackConfig = {
  supervisor: "qwen-turbo-latest",
  sales: "qwen-turbo-latest",
  retriever: "text-embedding-v4",
  qa: "qwen-turbo-latest",
  analyst: "qwen-turbo-latest",
};

export default function SettingsPage() {
  const { token, loading } = useAdminToken();
  const { locale, t } = useLocale();

  const [timezone, setTimezone] = useState("Asia/Shanghai");
  const [quietHoursStart, setQuietHoursStart] = useState(22);
  const [quietHoursEnd, setQuietHoursEnd] = useState(8);
  const [maxAutomationPerDay, setMaxAutomationPerDay] = useState(3);
  const [llmProvider, setLlmProvider] = useState("openai");
  const [llmApiBase, setLlmApiBase] = useState("");
  const [llmApiKey, setLlmApiKey] = useState("");
  const [embeddingProvider, setEmbeddingProvider] = useState("hash");
  const [embeddingModel, setEmbeddingModel] = useState("text-embedding-v4");
  const [modelProfile, setModelProfile] = useState("plan_a_cost_latency");
  const [modelMain, setModelMain] = useState("qwen-plus-latest");
  const [modelMainFallback, setModelMainFallback] = useState("qwen-turbo-latest");
  const [modelFast, setModelFast] = useState("qwen-turbo-latest");
  const [modelFastFallback, setModelFastFallback] = useState("qwen-plus-latest");
  const [modelLongContext, setModelLongContext] = useState("qwen-max-latest");
  const [modelLongContextFallback, setModelLongContextFallback] = useState("qwen-plus-latest");
  const [modelReasoning, setModelReasoning] = useState("qwen-plus-latest");
  const [modelReasoningFallback, setModelReasoningFallback] = useState("qwen-turbo-latest");
  const [agentModels, setAgentModels] = useState<AgentModelConfig>(DEFAULT_AGENT_MODELS);
  const [agentModelFallbacks, setAgentModelFallbacks] = useState<AgentModelFallbackConfig>(DEFAULT_AGENT_MODEL_FALLBACKS);
  const [effectiveLlmProvider, setEffectiveLlmProvider] = useState("openai");
  const [effectiveLlmApiBase, setEffectiveLlmApiBase] = useState("https://dashscope.aliyuncs.com/compatible-mode/v1");
  const [effectiveEmbeddingProvider, setEffectiveEmbeddingProvider] = useState("hash");
  const [effectiveEmbeddingModel, setEffectiveEmbeddingModel] = useState("text-embedding-v4");
  const [effectiveAgentModels, setEffectiveAgentModels] = useState<AgentModelConfig>(DEFAULT_AGENT_MODELS);
  const [effectiveAgentFallbacks, setEffectiveAgentFallbacks] = useState<AgentModelFallbackConfig>(DEFAULT_AGENT_MODEL_FALLBACKS);
  const [scoringWeightsText, setScoringWeightsText] = useState("");
  const [exportTypes, setExportTypes] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const previewAgentModels: AgentModelConfig = {
    supervisor: agentModels.supervisor || modelReasoning,
    sales: agentModels.sales || modelMain,
    retriever: agentModels.retriever || embeddingModel,
    qa: agentModels.qa || modelReasoning,
    analyst: agentModels.analyst || modelReasoning,
  };

  const previewAgentFallbacks: AgentModelFallbackConfig = {
    supervisor: agentModelFallbacks.supervisor || modelFast,
    sales: agentModelFallbacks.sales || modelMainFallback,
    retriever: agentModelFallbacks.retriever || embeddingModel,
    qa: agentModelFallbacks.qa || modelFast,
    analyst: agentModelFallbacks.analyst || modelFast,
  };

  useEffect(() => {
    if (!token) return;
    getSettings(token)
      .then((data) => {
        const payload = data as SettingsResponse;
        setTimezone(String(data.timezone ?? "Asia/Shanghai"));
        setQuietHoursStart(Number(data.quiet_hours_start ?? 22));
        setQuietHoursEnd(Number(data.quiet_hours_end ?? 8));
        setMaxAutomationPerDay(Number(data.max_automation_per_day ?? 3));
        setLlmProvider(String(data.llm_provider ?? data.provider ?? "openai"));
        setLlmApiBase(String(data.llm_api_base ?? ""));
        setLlmApiKey(String(data.llm_api_key ?? ""));
        setEmbeddingProvider(String(data.embedding_provider ?? "hash"));
        setEmbeddingModel(String(data.embedding_model ?? "text-embedding-v4"));
        setScoringWeightsText(
          JSON.stringify(
            (data.scoring_weights as Record<string, unknown> | undefined) ?? {
              intent_pricing_quote: 20,
              intent_schedule_or_tool: 30,
              confidence_high: 10,
              risk_flags: -20,
              stage_proposal_closing: 10,
              confidence_threshold: 0.7,
            },
            null,
            2
          )
        );
        setModelProfile(String(data.model_profile ?? "plan_a_cost_latency"));
        setModelMain(String(data.model_main ?? "qwen-plus-latest"));
        setModelMainFallback(String(data.model_main_fallback ?? "qwen-turbo-latest"));
        setModelFast(String(data.model_fast ?? "qwen-turbo-latest"));
        setModelFastFallback(String(data.model_fast_fallback ?? "qwen-plus-latest"));
        setModelLongContext(String(data.model_long_context ?? "qwen-max-latest"));
        setModelLongContextFallback(String(data.model_long_context_fallback ?? "qwen-plus-latest"));
        setModelReasoning(String(data.model_reasoning ?? "qwen-plus-latest"));
        setModelReasoningFallback(String(data.model_reasoning_fallback ?? "qwen-turbo-latest"));
        const rawAgentModels = (data.agent_models ?? {}) as Record<string, unknown>;
        const rawAgentModelFallbacks = (data.agent_model_fallbacks ?? {}) as Record<string, unknown>;
        setAgentModels({
          supervisor: String(rawAgentModels.supervisor ?? DEFAULT_AGENT_MODELS.supervisor),
          sales: String(rawAgentModels.sales ?? DEFAULT_AGENT_MODELS.sales),
          retriever: String(rawAgentModels.retriever ?? DEFAULT_AGENT_MODELS.retriever),
          qa: String(rawAgentModels.qa ?? DEFAULT_AGENT_MODELS.qa),
          analyst: String(rawAgentModels.analyst ?? DEFAULT_AGENT_MODELS.analyst),
        });
        setAgentModelFallbacks({
          supervisor: String(rawAgentModelFallbacks.supervisor ?? DEFAULT_AGENT_MODEL_FALLBACKS.supervisor),
          sales: String(rawAgentModelFallbacks.sales ?? DEFAULT_AGENT_MODEL_FALLBACKS.sales),
          retriever: String(rawAgentModelFallbacks.retriever ?? DEFAULT_AGENT_MODEL_FALLBACKS.retriever),
          qa: String(rawAgentModelFallbacks.qa ?? DEFAULT_AGENT_MODEL_FALLBACKS.qa),
          analyst: String(rawAgentModelFallbacks.analyst ?? DEFAULT_AGENT_MODEL_FALLBACKS.analyst),
        });
        const rawEffectiveModels = (payload.effective_agent_models ?? {}) as Record<string, unknown>;
        const rawEffectiveFallbacks = (payload.effective_agent_model_fallbacks ?? {}) as Record<string, unknown>;
        setEffectiveLlmProvider(String(payload.effective_llm_provider ?? data.llm_provider ?? data.provider ?? "openai"));
        setEffectiveLlmApiBase(String(payload.effective_llm_api_base ?? data.llm_api_base ?? "https://dashscope.aliyuncs.com/compatible-mode/v1"));
        setEffectiveEmbeddingProvider(String(payload.effective_embedding_provider ?? data.embedding_provider ?? "hash"));
        setEffectiveEmbeddingModel(String(payload.effective_embedding_model ?? data.embedding_model ?? "text-embedding-v4"));
        setEffectiveAgentModels({
          supervisor: String(rawEffectiveModels.supervisor ?? DEFAULT_AGENT_MODELS.supervisor),
          sales: String(rawEffectiveModels.sales ?? DEFAULT_AGENT_MODELS.sales),
          retriever: String(rawEffectiveModels.retriever ?? DEFAULT_AGENT_MODELS.retriever),
          qa: String(rawEffectiveModels.qa ?? DEFAULT_AGENT_MODELS.qa),
          analyst: String(rawEffectiveModels.analyst ?? DEFAULT_AGENT_MODELS.analyst),
        });
        setEffectiveAgentFallbacks({
          supervisor: String(rawEffectiveFallbacks.supervisor ?? DEFAULT_AGENT_MODEL_FALLBACKS.supervisor),
          sales: String(rawEffectiveFallbacks.sales ?? DEFAULT_AGENT_MODEL_FALLBACKS.sales),
          retriever: String(rawEffectiveFallbacks.retriever ?? DEFAULT_AGENT_MODEL_FALLBACKS.retriever),
          qa: String(rawEffectiveFallbacks.qa ?? DEFAULT_AGENT_MODEL_FALLBACKS.qa),
          analyst: String(rawEffectiveFallbacks.analyst ?? DEFAULT_AGENT_MODEL_FALLBACKS.analyst),
        });
      })
      .catch(() => undefined);
    listExportTypes(token)
      .then(setExportTypes)
      .catch(() => setExportTypes([]));
  }, [token]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!token) return;
    setSaving(true);
    let scoringWeights: Record<string, unknown> | null = null;
    try {
      const parsed = JSON.parse(scoringWeightsText);
      scoringWeights = parsed as Record<string, unknown>;
    } catch {
      toast.error(locale === "zh" ? "无效的 JSON 格式" : "Invalid JSON format");
      setSaving(false);
      return;
    }

    try {
      await patchSettings(token, {
        timezone,
        quiet_hours_start: quietHoursStart,
        quiet_hours_end: quietHoursEnd,
        scoring_weights: scoringWeights,
        max_automation_per_day: maxAutomationPerDay,
        llm_provider: llmProvider,
        llm_api_base: llmApiBase,
        llm_api_key: llmApiKey,
        embedding_provider: embeddingProvider,
        embedding_model: embeddingModel,
        model_profile: modelProfile,
        model_main: modelMain,
        model_main_fallback: modelMainFallback,
        model_fast: modelFast,
        model_fast_fallback: modelFastFallback,
        model_long_context: modelLongContext,
        model_long_context_fallback: modelLongContextFallback,
        model_reasoning: modelReasoning,
        model_reasoning_fallback: modelReasoningFallback,
        agent_models: agentModels,
        agent_model_fallbacks: agentModelFallbacks,
      });
      toast.success(locale === "zh" ? "设置已成功保存" : "Settings saved successfully");
    } catch {
      toast.error(locale === "zh" ? "保存设置失败" : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  };

  const doExport = async (exportType: string) => {
    if (!token) return;
    const promise = downloadCsvExport(token, exportType).then((blob) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${exportType}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    });

    toast.promise(promise, {
      loading: locale === "zh" ? `正在导出 ${exportType}...` : `Exporting ${exportType}...`,
      success: locale === "zh" ? "导出成功" : "Exported successfully",
      error: locale === "zh" ? "导出失败" : "Export failed",
    });
  };

  if (loading) return <div className="p-6 animate-pulse text-muted-foreground">{locale === "zh" ? "加载设置中..." : "Loading Settings..."}</div>;

  return (
    <div className="flex flex-col gap-8 p-2">
      <header className="flex items-center justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl font-black tracking-tight text-slate-900">{t("settings.title")}</h1>
          <p className="text-sm font-semibold text-slate-500">{locale === "zh" ? "管理系统全局配置、模型路由与数据导出。" : "Global system config, model routing, and exports."}</p>
        </div>
        <Button onClick={save} loading={saving} className="flex items-center gap-3 px-8 h-12 rounded-2xl font-black uppercase tracking-widest text-xs shadow-lg shadow-indigo-100 transition-all active:scale-95">
          <Save className="size-4" />
          {t("settings.save")}
        </Button>
      </header>

      <form className="grid gap-8 lg:grid-cols-[1fr_360px]" onSubmit={save}>
        <div className="flex flex-col gap-8">
          <section className="panel border-none">
            <h2 className="text-xl font-black tracking-tight text-slate-900 flex items-center gap-3 border-b border-slate-50 pb-6 mb-8">
              <div className="flex size-10 items-center justify-center rounded-2xl bg-amber-50 text-amber-500">
                <Zap className="size-6" />
              </div>
              {t("settings.model_config")}
            </h2>

            <div className="grid gap-8 md:grid-cols-2">
              <div className="space-y-2">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1">{t("settings.llm_provider")}</label>
                <div className="relative">
                  <Globe className="absolute left-4 top-4 size-4 text-slate-300" />
                  <Input value={llmProvider} onChange={(e) => setLlmProvider(e.target.value)} className="pl-12 h-12 rounded-2xl border-slate-100 font-bold bg-slate-50/50" />
                </div>
              </div>
              <div className="space-y-2">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1">{t("settings.llm_api_base")}</label>
                <div className="relative">
                  <Database className="absolute left-4 top-4 size-4 text-slate-300" />
                  <Input value={llmApiBase} onChange={(e) => setLlmApiBase(e.target.value)} className="pl-12 h-12 rounded-2xl border-slate-100 font-bold bg-slate-50/50" placeholder="https://dashscope.aliyuncs.com/compatible-mode/v1" />
                </div>
              </div>
              <div className="space-y-2 md:col-span-2">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1">{t("settings.llm_api_key")}</label>
                <div className="relative">
                  <Lock className="absolute left-4 top-4 size-4 text-slate-300" />
                  <Input type="password" value={llmApiKey} onChange={(e) => setLlmApiKey(e.target.value)} className="pl-12 h-12 rounded-2xl border-slate-100 font-bold bg-slate-50/50" />
                </div>
              </div>
            </div>

            <div className="grid gap-8 md:grid-cols-2 mt-8 py-8 border-t border-slate-50">
              <div className="space-y-2">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1">{t("settings.embedding_provider")}</label>
                <Input value={embeddingProvider} onChange={(e) => setEmbeddingProvider(e.target.value)} className="h-12 rounded-2xl border-slate-100 font-bold bg-slate-50/50" />
                <p className="text-xs text-slate-500">{locale === "zh" ? "`openai` 表示百炼 OpenAI 兼容模式；`hash` 表示本地降级。" : "`openai` maps to Bailian's OpenAI-compatible endpoint; `hash` is local fallback."}</p>
              </div>
              <div className="space-y-2">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1">{t("settings.embedding_model")}</label>
                <Input value={embeddingModel} onChange={(e) => setEmbeddingModel(e.target.value)} className="h-12 rounded-2xl border-slate-100 font-bold bg-slate-50/50" />
                <p className="text-xs text-slate-500">{locale === "zh" ? "建议百炼 Embedding 使用 text-embedding-v4。" : "Use text-embedding-v4 for Bailian embeddings."}</p>
              </div>
            </div>
          </section>

          <section className="panel border-none">
            <h2 className="text-xl font-black tracking-tight text-slate-900 flex items-center gap-3 border-b border-slate-50 pb-6 mb-8">
              <div className="flex size-10 items-center justify-center rounded-2xl bg-sky-50 text-sky-500">
                <Cog className="size-6" />
              </div>
              {t("settings.routing_profile")}
            </h2>
            <div className="grid gap-6 md:grid-cols-2">
              <div className="space-y-2">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1">{t("settings.model_profile")}</label>
                <Input value={modelProfile} onChange={(e) => setModelProfile(e.target.value)} className="h-12 rounded-2xl border-slate-100 font-bold bg-slate-50/80" />
              </div>
              <div className="space-y-2">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1">{t("settings.model_main")}</label>
                <Input value={modelMain} onChange={(e) => setModelMain(e.target.value)} className="h-12 rounded-2xl border-slate-100 font-bold bg-slate-50/80" />
              </div>
              <div className="space-y-2">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1">{t("settings.model_main_fallback")}</label>
                <Input value={modelMainFallback} onChange={(e) => setModelMainFallback(e.target.value)} className="h-12 rounded-2xl border-slate-100 font-bold bg-slate-50/80" />
              </div>
              <div className="space-y-2">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1">{t("settings.model_fast")}</label>
                <Input value={modelFast} onChange={(e) => setModelFast(e.target.value)} className="h-12 rounded-2xl border-slate-100 font-bold bg-slate-50/80" />
              </div>
              <div className="space-y-2">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1">{t("settings.model_fast_fallback")}</label>
                <Input value={modelFastFallback} onChange={(e) => setModelFastFallback(e.target.value)} className="h-12 rounded-2xl border-slate-100 font-bold bg-slate-50/80" />
              </div>
              <div className="space-y-2">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1">{t("settings.model_long_context")}</label>
                <Input value={modelLongContext} onChange={(e) => setModelLongContext(e.target.value)} className="h-12 rounded-2xl border-slate-100 font-bold bg-slate-50/80" />
              </div>
              <div className="space-y-2">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1">{t("settings.model_long_context_fallback")}</label>
                <Input value={modelLongContextFallback} onChange={(e) => setModelLongContextFallback(e.target.value)} className="h-12 rounded-2xl border-slate-100 font-bold bg-slate-50/80" />
              </div>
              <div className="space-y-2">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1">{t("settings.model_reasoning")}</label>
                <Input value={modelReasoning} onChange={(e) => setModelReasoning(e.target.value)} className="h-12 rounded-2xl border-slate-100 font-bold bg-slate-50/80" />
              </div>
              <div className="space-y-2">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1">{t("settings.model_reasoning_fallback")}</label>
                <Input value={modelReasoningFallback} onChange={(e) => setModelReasoningFallback(e.target.value)} className="h-12 rounded-2xl border-slate-100 font-bold bg-slate-50/80" />
              </div>
            </div>
          </section>

          <section className="panel border-none">
            <h2 className="text-xl font-black tracking-tight text-slate-900 flex items-center gap-3 border-b border-slate-50 pb-6 mb-8">
              <div className="flex size-10 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-500">
                <Shield className="size-6" />
              </div>
              {t("settings.agent_models")}
            </h2>
            <div className="grid gap-6">
              {Object.entries(agentModels).map(([key, value]) => (
                <div key={key} className="grid gap-4 rounded-3xl border border-slate-100 p-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]">
                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1">{t(`settings.agent.${key}`)}</label>
                    <Input
                      value={value}
                      onChange={(e) => setAgentModels(prev => ({ ...prev, [key]: e.target.value }))}
                      className="h-12 rounded-2xl border-slate-100 font-bold text-xs bg-slate-50/80"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1">{t("settings.agent_model_fallbacks")}</label>
                    <Input
                      value={agentModelFallbacks[key as keyof AgentModelFallbackConfig]}
                      onChange={(e) => setAgentModelFallbacks(prev => ({ ...prev, [key]: e.target.value }))}
                      className="h-12 rounded-2xl border-slate-100 font-bold text-xs bg-slate-50/80"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1">{t("settings.agent_effective")}</label>
                    <div className="flex h-12 items-center rounded-2xl border border-slate-100 bg-slate-50/80 px-4 text-xs font-bold text-slate-700">
                      preview {previewAgentModels[key as keyof AgentModelConfig]} | fallback {previewAgentFallbacks[key as keyof AgentModelFallbackConfig]}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="panel border-none space-y-4">
            <h2 className="text-[10px] font-black uppercase tracking-widest text-slate-400">{locale === "zh" ? "权重引擎核心参数 (JSON)" : "Weight Engine Payload (JSON)"}</h2>
            <textarea
              className="min-h-[400px] w-full rounded-[2rem] border border-slate-100 bg-slate-900/5 p-8 text-xs font-mono focus:ring-4 focus:ring-indigo-500/10 transition-all outline-none"
              value={scoringWeightsText}
              onChange={(e) => setScoringWeightsText(e.target.value)}
              spellCheck={false}
            />
          </section>
        </div>

        <aside className="flex flex-col gap-8 lg:sticky lg:top-8 h-fit">
          <div className="panel border-none flex flex-col gap-6">
            <h2 className="text-sm font-black uppercase tracking-widest text-indigo-600 flex items-center gap-2 mb-2">
              <Globe className="size-5" />
              {t("settings.admin_timezone")}
            </h2>
            <div className="space-y-6">
              <div className="space-y-2">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">{t("settings.admin_timezone")}</label>
                <Input value={timezone} onChange={(e) => setTimezone(e.target.value)} className="h-12 rounded-2xl border-slate-100 font-bold" />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1 flex items-center gap-1">
                    <Moon className="size-3" /> {t("settings.quiet_start")}
                  </label>
                  <Input type="number" value={quietHoursStart} onChange={(e) => setQuietHoursStart(Number(e.target.value))} className="h-12 rounded-2xl border-slate-100 font-black" />
                </div>
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1 flex items-center gap-1">
                    <Clock className="size-3" /> {t("settings.quiet_end")}
                  </label>
                  <Input type="number" value={quietHoursEnd} onChange={(e) => setQuietHoursEnd(Number(e.target.value))} className="h-12 rounded-2xl border-slate-100 font-black" />
                </div>
              </div>
              <div className="space-y-2">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">{t("settings.max_automation")}</label>
                <Input type="number" value={maxAutomationPerDay} onChange={(e) => setMaxAutomationPerDay(Number(e.target.value))} className="h-12 rounded-2xl border-slate-100 font-black" />
              </div>
            </div>
          </div>

          <div className="panel border-none flex flex-col gap-6 bg-indigo-600 shadow-xl shadow-indigo-200">
            <h2 className="text-sm font-black uppercase tracking-widest text-white/50 flex items-center gap-2">
              <Download className="size-5" />
              {t("settings.csv_export")}
            </h2>
            <div className="flex flex-col gap-3">
              {exportTypes.map((item) => (
                <button
                  key={item}
                  onClick={() => doExport(item)}
                  className="flex items-center justify-between px-6 py-4 rounded-2xl bg-white/10 hover:bg-white/20 text-white text-xs font-black uppercase tracking-widest transition-all border border-white/5 active:scale-95"
                >
                  {t("settings.export")} {item.toUpperCase()}
                  <ChevronRight className="size-4 opacity-40" />
                </button>
              ))}
            </div>
          </div>

          <div className="panel border-none flex flex-col gap-4">
            <h2 className="text-sm font-black uppercase tracking-widest text-slate-700 flex items-center gap-2">
              <Database className="size-5" />
              {locale === "zh" ? "当前生效配置" : "Effective Runtime"}
            </h2>
            <div className="space-y-3 text-xs text-slate-600">
              <p><span className="font-black text-slate-900">LLM</span> {effectiveLlmProvider} | {effectiveLlmApiBase}</p>
              <p><span className="font-black text-slate-900">Embedding</span> {effectiveEmbeddingProvider} | {effectiveEmbeddingModel}</p>
              {Object.entries(effectiveAgentModels).map(([key, value]) => (
                <p key={`effective-${key}`}>
                  <span className="font-black text-slate-900">{t(`settings.agent.${key}`)}</span> {value} | fallback {effectiveAgentFallbacks[key as keyof AgentModelFallbackConfig]}
                </p>
              ))}
            </div>
          </div>

          <div className="panel border-none flex flex-col gap-4 border-l-4 border-l-amber-400 bg-amber-50/30">
            <div className="flex items-center gap-2">
              <Info className="size-4 text-amber-500" />
              <span className="text-[10px] font-black uppercase tracking-widest text-amber-600">Routing Profile</span>
            </div>
            <p className="text-[12px] text-slate-600 font-semibold leading-relaxed">
              Using <code className="bg-white px-2 py-0.5 rounded-lg border border-amber-100 text-amber-600 shadow-sm">{modelProfile}</code>.
              Advanced fallback tuning requires infra clearance.
            </p>
          </div>
        </aside>
      </form>
    </div>
  );
}
