"use client";

import { useEffect, useMemo, useState } from "react";

import { useLocale } from "@/components/locale-provider";
import { CollapsibleRaw } from "@/components/ui/collapsible-raw";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardBody, CardHeader, SectionHeader } from "@/components/ui/primitives";
import { API_BASE, getTools } from "@/lib/api";
import { useAdminToken } from "@/lib/use-admin-token";

type ToolRow = {
  id: number;
  name: string;
  description?: string;
  is_enabled: boolean;
  is_sensitive?: boolean;
  rate_limit?: number;
  input_schema?: Record<string, unknown>;
  output_schema?: Record<string, unknown>;
};

type ToolTestResult = {
  tool?: string;
  success?: boolean;
  elapsed_ms?: number;
  error_code?: string;
  message?: string;
  raw: Record<string, unknown> | null;
};

function asSchemaFields(schema: Record<string, unknown> | undefined): Array<{ key: string; required: boolean; type: string }> {
  if (!schema) return [];
  const properties = schema.properties;
  const required = Array.isArray(schema.required) ? schema.required.map((item) => String(item)) : [];
  if (!properties || typeof properties !== "object" || Array.isArray(properties)) return [];
  return Object.entries(properties as Record<string, unknown>).map(([key, value]) => {
    const row = value as Record<string, unknown>;
    return {
      key,
      required: required.includes(key),
      type: String(row?.type ?? "unknown"),
    };
  });
}

function buildTestInput(toolName: string) {
  if (toolName === "calc_quote") {
    return { plan: "growth", seats: 3, discount: 0.1 };
  }
  if (toolName === "create_checkout_link") {
    return { lead_id: 1, amount: 100 };
  }
  return { lead_email: "lead@example.com", slot: "2026-03-01T10:00:00Z", title: "Product consultation" };
}

export default function ToolsPage() {
  const { token, loading } = useAdminToken();
  const { locale } = useLocale();
  const text = locale === "zh"
    ? {
      title: "插件与工具中心",
      subtitle: "管理 AI 销售员的可调用工具，包括实时报价、支付链接生成与自动邀约。",
      noData: "暂无可用工具",
      enable: "启用",
      disable: "停用",
      test: "运行测试",
      enabled: "允许调用",
      disabled: "暂停使用",
      sensitive: "敏感接口",
      normal: "通用工具",
      inputSchema: "输入参数定义",
      outputSchema: "输出数据结构",
      required: "必填",
      optional: "可选",
      testResult: "测试运行日志",
      noOutput: "暂无最近运行记录",
      rateLimit: "频率限制 (QPM)",
      status: "执行状态",
    }
    : {
      title: "Tools & Functions",
      subtitle: "Manage tools available to your AI agents, including quoting, payments, and scheduling.",
      noData: "No tools configured",
      enable: "Enable",
      disable: "Disable",
      test: "Run Test",
      enabled: "Active",
      disabled: "Inactive",
      sensitive: "Sensitive",
      normal: "General",
      inputSchema: "Input Schema",
      outputSchema: "Output Schema",
      required: "Required",
      optional: "Optional",
      testResult: "Test Outcomes",
      noOutput: "No test records",
      rateLimit: "Rate Limit (QPM)",
      status: "Status",
    };

  const [tools, setTools] = useState<ToolRow[]>([]);
  const [activeTool, setActiveTool] = useState<string | null>(null);
  const [result, setResult] = useState<ToolTestResult | null>(null);

  const refresh = () => {
    if (!token) return;
    getTools(token).then((rows) => setTools(rows as unknown as ToolRow[])).catch(() => setTools([]));
  };

  useEffect(() => {
    refresh();
  }, [token]);

  const toggleTool = async (toolName: string, nextEnabled: boolean) => {
    if (!token) return;
    await fetch(`${API_BASE}/api/tools/${toolName}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ is_enabled: nextEnabled })
    });
    refresh();
  };

  const testTool = async (toolName: string) => {
    if (!token) return;
    setActiveTool(toolName);

    const res = await fetch(`${API_BASE}/api/tools/${toolName}/test`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ input: buildTestInput(toolName) })
    });

    const data = (await res.json()) as Record<string, unknown>;
    const output = (data.output ?? {}) as Record<string, unknown>;
    setResult({
      tool: toolName,
      success: output.success === true,
      elapsed_ms: typeof output.elapsed_ms === "number" ? output.elapsed_ms : undefined,
      error_code: typeof output.error_code === "string" ? output.error_code : undefined,
      message: typeof output.message === "string" ? output.message : undefined,
      raw: data,
    });
  };

  const selectedTool = useMemo(() => {
    if (!activeTool) return null;
    return tools.find((tool) => tool.name === activeTool) ?? null;
  }, [tools, activeTool]);

  if (loading) return <div className="p-6 animate-pulse text-muted-foreground">{locale === "zh" ? "加载工具引擎..." : "Warming up tool engine..."}</div>;

  return (
    <div className="flex flex-col gap-8 p-2">
      <header className="flex flex-col gap-1">
        <h1 className="text-3xl font-black tracking-tight text-slate-900">{text.title}</h1>
        <p className="text-sm font-semibold text-slate-500">{text.subtitle}</p>
      </header>

      <div className="grid gap-8 lg:grid-cols-[1fr_420px]">
        <div className="panel border-none">
          <div className="flex items-center justify-between mb-8 pb-6 border-b border-slate-50">
            <h2 className="text-xl font-black tracking-tight text-slate-900 flex items-center gap-3">
              <span className="flex size-8 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 text-sm">
                {tools.length}
              </span>
              {locale === "zh" ? "已集成工具库" : "Integrated Toolset"}
            </h2>
          </div>

          <div className="space-y-6">
            {tools.length === 0 ? (
              <div className="py-12 text-center bg-slate-50/50 rounded-3xl border border-dashed border-slate-200">
                <p className="text-xs font-black uppercase tracking-widest text-slate-400">{text.noData}</p>
              </div>
            ) : (
              tools.map((tool) => {
                const inputFields = asSchemaFields(tool.input_schema);
                const outputFields = asSchemaFields(tool.output_schema);
                return (
                  <div key={tool.name} className="group relative rounded-[2rem] border border-slate-50 bg-white p-6 transition-all hover:border-indigo-100 hover:shadow-premium">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="flex-1 min-w-[200px]">
                        <p className="text-lg font-black text-slate-900">{tool.name}</p>
                        <p className="mt-1 text-sm font-bold text-slate-700 leading-relaxed">{tool.description || "-"}</p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Badge variant={tool.is_enabled ? "success" : "neutral"} className="px-3 py-1 text-[10px] font-black uppercase tracking-widest">
                          {tool.is_enabled ? text.enabled : text.disabled}
                        </Badge>
                        <Badge variant={tool.is_sensitive ? "warn" : "info"} className="px-3 py-1 text-[10px] font-black uppercase tracking-widest">
                          {tool.is_sensitive ? text.sensitive : text.normal}
                        </Badge>
                      </div>
                    </div>

                    <div className="mt-8 grid gap-8 md:grid-cols-2 bg-slate-50/50 rounded-2xl p-6 border border-slate-100/50">
                      <div>
                        <p className="mb-3 text-[10px] font-black uppercase tracking-widest text-slate-400">{text.inputSchema}</p>
                        <div className="space-y-2">
                          {inputFields.length === 0 ? (
                            <p className="text-xs font-bold text-slate-300">-</p>
                          ) : (
                            inputFields.map((field) => (
                              <div key={field.key} className="flex items-center justify-between text-xs font-bold text-slate-800">
                                <span className="text-indigo-600">{field.key}</span>
                                <span className="text-[10px] text-slate-400 uppercase tracking-tighter">
                                  {field.type} • {field.required ? text.required : text.optional}
                                </span>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                      <div>
                        <p className="mb-3 text-[10px] font-black uppercase tracking-widest text-slate-400">{text.outputSchema}</p>
                        <div className="space-y-2">
                          {outputFields.length === 0 ? (
                            <p className="text-xs font-bold text-slate-300">-</p>
                          ) : (
                            outputFields.map((field) => (
                              <div key={field.key} className="flex items-center justify-between text-xs font-bold text-slate-800">
                                <span className="text-emerald-600">{field.key}</span>
                                <span className="text-[10px] text-slate-400 uppercase tracking-tighter">{field.type}</span>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">{text.rateLimit}:</span>
                        <span className="text-xs font-black text-indigo-600">{tool.rate_limit ?? "∞"}</span>
                      </div>
                      <div className="flex gap-3">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-10 px-6 rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-slate-100"
                          onClick={() => toggleTool(tool.name, !tool.is_enabled)}
                        >
                          {tool.is_enabled ? text.disable : text.enable}
                        </Button>
                        <Button
                          variant="primary"
                          size="sm"
                          className="h-10 px-6 rounded-xl text-[10px] font-black uppercase tracking-widest bg-indigo-600 hover:bg-indigo-700 text-white shadow-lg shadow-indigo-100 border-none"
                          onClick={() => testTool(tool.name)}
                          disabled={!tool.is_enabled}
                        >
                          {text.test}
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="flex flex-col gap-8">
          <div className="panel border-none">
            <h2 className="text-xl font-black tracking-tight text-slate-900 flex items-center gap-3 mb-8">
              {text.testResult}
            </h2>
            <div className="space-y-6">
              {!result ? (
                <div className="py-24 text-center border-2 border-dashed border-slate-100 rounded-[2.5rem] flex flex-col items-center gap-4">
                  <div className="size-12 rounded-2xl bg-slate-50 flex items-center justify-center text-slate-300">
                    <span className="text-2xl font-black">?</span>
                  </div>
                  <p className="text-xs font-black uppercase tracking-widest text-slate-400">{text.noOutput}</p>
                </div>
              ) : (
                <>
                  <div className="rounded-3xl border border-slate-100 bg-white p-6 shadow-premium">
                    <div className="flex items-center justify-between mb-4">
                      <p className="text-sm font-black text-slate-900">{result.tool}</p>
                      <Badge variant={result.success ? "success" : "danger"} className="px-3 py-1 text-[9px] font-black uppercase tracking-widest">
                        {text.status}: {String(result.success)}
                      </Badge>
                    </div>
                    <div className="grid grid-cols-2 gap-4 mb-4">
                      <div className="p-3 bg-slate-50 rounded-xl">
                        <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">Elapsed</p>
                        <p className="text-sm font-black text-indigo-600">{result.elapsed_ms ?? "-"} ms</p>
                      </div>
                      <div className="p-3 bg-slate-50 rounded-xl">
                        <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">Code</p>
                        <p className="text-sm font-black text-slate-700">{result.error_code ?? "200"}</p>
                      </div>
                    </div>
                    {result.message ? (
                      <div className="p-4 bg-slate-900 rounded-2xl">
                        <p className="text-xs font-bold text-slate-300 leading-relaxed font-mono">{result.message}</p>
                      </div>
                    ) : null}
                  </div>
                  <CollapsibleRaw title={locale === "zh" ? "查看测试原始结果" : "View Test Raw"} data={result.raw ?? {}} />
                </>
              )}

              {selectedTool ? (
                <div className="mt-4">
                  <CollapsibleRaw title={locale === "zh" ? "查看工具定义原始数据" : "View Tool Raw Definition"} data={selectedTool} />
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

