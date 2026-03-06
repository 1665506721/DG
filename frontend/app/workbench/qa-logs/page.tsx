"use client";

import { useEffect, useMemo, useState } from "react";

import { useLocale } from "@/components/locale-provider";
import { CollapsibleRaw } from "@/components/ui/collapsible-raw";
import { Input } from "@/components/ui/input";
import { Badge, Card, CardBody, CardHeader, SectionHeader } from "@/components/ui/primitives";
import { getAuditLogDetail, getAuditLogs } from "@/lib/api";
import { useAdminToken } from "@/lib/use-admin-token";

type AuditLogListItem = {
  id: number;
  lead_id: number;
  conversation_id: number;
  assistant_message: string;
  decision?: Record<string, unknown>;
  created_at: string;
};

type AuditLogDetail = {
  id: number;
  lead_id: number;
  conversation_id: number;
  user_message: string;
  assistant_message: string;
  decision: Record<string, unknown>;
  routing: Record<string, unknown>;
  retrieval: Record<string, unknown>;
  tool_calls: Record<string, unknown>;
  qa: Record<string, unknown>;
  analyst: Record<string, unknown>;
  created_at: string;
};

function formatTime(value?: string | null): string {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function getDecisionSummary(decision?: Record<string, unknown> | null) {
  if (!decision) return [] as Array<{ label: string; value: string }>;
  return [
    { label: "stage", value: String(decision.stage ?? "-") },
    { label: "sales_stage", value: String(decision.sales_stage ?? "cold") },
    { label: "lead_score", value: String(decision.lead_score ?? 0) },
    { label: "intent", value: String(decision.intent ?? "-") },
    { label: "confidence", value: String(decision.confidence ?? "-") },
  ];
}

function countRetrievalSources(retrieval?: Record<string, unknown> | null): number {
  const sources = retrieval?.sources;
  return Array.isArray(sources) ? sources.length : 0;
}

function summarizeToolCalls(toolCalls?: Record<string, unknown> | null): {
  total: number;
  success: number;
  failed: number;
} {
  const calls = Array.isArray(toolCalls?.calls) ? toolCalls?.calls : [];
  let success = 0;
  let failed = 0;
  for (const call of calls) {
    if (!call || typeof call !== "object") continue;
    const output = (call as Record<string, unknown>).output;
    const ok = !!(output && typeof output === "object" && (output as Record<string, unknown>).success === true);
    if (ok) success += 1;
    else failed += 1;
  }
  return { total: calls.length, success, failed };
}

export default function QALogsPage() {
  const { token, loading } = useAdminToken();
  const { locale } = useLocale();

  const text = locale === "zh"
    ? {
        title: "质量与日志",
        subtitle: "从审计日志复盘决策、证据链和工具执行。",
        list: "日志列表",
        replay: "复盘详情",
        search: "按会话ID、助理回复搜索",
        time: "时间",
        lead: "线索",
        conversation: "会话",
        userMsg: "用户消息",
        assistantMsg: "助手消息",
        decision: "决策摘要",
        retrieval: "证据摘要",
        tool: "工具摘要",
        qa: "质量结论",
        analyst: "分析结论",
        noData: "暂无数据",
      }
    : {
        title: "QA & Logs",
        subtitle: "Review decisions, evidence, and tool executions from audit logs.",
        list: "Audit Logs",
        replay: "Replay Detail",
        search: "Search by conversation id or assistant text",
        time: "Time",
        lead: "Lead",
        conversation: "Conversation",
        userMsg: "User Message",
        assistantMsg: "Assistant Message",
        decision: "Decision Summary",
        retrieval: "Evidence Summary",
        tool: "Tool Summary",
        qa: "QA Notes",
        analyst: "Analyst Notes",
        noData: "No data",
      };

  const [logs, setLogs] = useState<AuditLogListItem[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [detail, setDetail] = useState<AuditLogDetail | null>(null);
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (!token) return;
    getAuditLogs(token)
      .then((rows) => {
        const list = rows as unknown as AuditLogListItem[];
        setLogs(list);
        if (list.length > 0) setActiveId(list[0].id);
      })
      .catch(() => setLogs([]));
  }, [token]);

  useEffect(() => {
    if (!token || !activeId) return;
    getAuditLogDetail(token, activeId)
      .then((data) => setDetail(data as unknown as AuditLogDetail))
      .catch(() => setDetail(null));
  }, [token, activeId]);

  const filteredLogs = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    if (!keyword) return logs;
    return logs.filter((log) =>
      [String(log.conversation_id), String(log.lead_id), log.assistant_message ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(keyword)
    );
  }, [logs, search]);

  const decisionSummary = useMemo(() => getDecisionSummary(detail?.decision ?? null), [detail?.decision]);
  const retrievalCount = useMemo(() => countRetrievalSources(detail?.retrieval ?? null), [detail?.retrieval]);
  const toolSummary = useMemo(() => summarizeToolCalls(detail?.tool_calls ?? null), [detail?.tool_calls]);

  if (loading) return <p>{locale === "zh" ? "加载中..." : "Loading..."}</p>;

  return (
    <div className="space-y-4 p-6">
      <header>
        <h1 className="text-xl font-semibold text-zinc-900 dark:text-zinc-50">{text.title}</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-300">{text.subtitle}</p>
      </header>

      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <Card>
          <CardHeader>
            <SectionHeader title={text.list} count={filteredLogs.length} />
          </CardHeader>
          <CardBody className="space-y-3">
            <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={text.search} />
            <div className="max-h-[70vh] space-y-2 overflow-auto pr-1">
              {filteredLogs.map((log) => {
                const score = Number(log.decision?.lead_score ?? 0);
                return (
                  <button
                    key={log.id}
                    onClick={() => setActiveId(log.id)}
                    className={`w-full rounded-xl border p-3 text-left ${log.id === activeId ? "border-zinc-900 bg-zinc-50 dark:border-zinc-400 dark:bg-zinc-800/40" : ""}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Log #{log.id}</p>
                      <Badge variant={score >= 70 ? "success" : score >= 40 ? "info" : "neutral"}>{score}</Badge>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs text-zinc-600 dark:text-zinc-300">{log.assistant_message}</p>
                    <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                      Lead #{log.lead_id} | Conv #{log.conversation_id}
                    </p>
                  </button>
                );
              })}
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <SectionHeader title={text.replay} />
          </CardHeader>
          <CardBody className="space-y-3">
            {!detail ? (
              <p className="text-sm text-zinc-500 dark:text-zinc-400">{text.noData}</p>
            ) : (
              <>
                <div className="grid gap-2 rounded-xl border p-3 text-xs dark:border-zinc-700 md:grid-cols-2">
                  <p>{text.time}: {formatTime(detail.created_at)}</p>
                  <p>{text.lead}: #{detail.lead_id}</p>
                  <p>{text.conversation}: #{detail.conversation_id}</p>
                </div>

                <div className="rounded-xl border p-3 text-sm dark:border-zinc-700">
                  <p className="mb-1 font-medium text-zinc-900 dark:text-zinc-100">{text.userMsg}</p>
                  <p className="text-zinc-700 dark:text-zinc-300">{detail.user_message || "-"}</p>
                </div>

                <div className="rounded-xl border p-3 text-sm dark:border-zinc-700">
                  <p className="mb-1 font-medium text-zinc-900 dark:text-zinc-100">{text.assistantMsg}</p>
                  <p className="text-zinc-700 dark:text-zinc-300">{detail.assistant_message || "-"}</p>
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  <div className="rounded-xl border p-3 text-xs dark:border-zinc-700">
                    <p className="mb-2 font-medium text-zinc-900 dark:text-zinc-100">{text.decision}</p>
                    <div className="space-y-1">
                      {decisionSummary.map((item) => (
                        <p key={item.label} className="text-zinc-600 dark:text-zinc-300">
                          {item.label}: {item.value}
                        </p>
                      ))}
                    </div>
                  </div>
                  <div className="rounded-xl border p-3 text-xs dark:border-zinc-700">
                    <p className="mb-2 font-medium text-zinc-900 dark:text-zinc-100">{text.retrieval}</p>
                    <p className="text-zinc-600 dark:text-zinc-300">sources: {retrievalCount}</p>
                    <p className="mt-2 font-medium text-zinc-900 dark:text-zinc-100">{text.tool}</p>
                    <p className="text-zinc-600 dark:text-zinc-300">total: {toolSummary.total}</p>
                    <p className="text-zinc-600 dark:text-zinc-300">success: {toolSummary.success}</p>
                    <p className="text-zinc-600 dark:text-zinc-300">failed: {toolSummary.failed}</p>
                  </div>
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  <CollapsibleRaw title={text.qa} data={detail.qa ?? {}} emptyText={text.noData} />
                  <CollapsibleRaw title={text.analyst} data={detail.analyst ?? {}} emptyText={text.noData} />
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  <CollapsibleRaw title={locale === "zh" ? "查看决策原始数据" : "View Decision Raw"} data={detail.decision ?? {}} emptyText={text.noData} />
                  <CollapsibleRaw title={locale === "zh" ? "查看路由原始数据" : "View Routing Raw"} data={detail.routing ?? {}} emptyText={text.noData} />
                  <CollapsibleRaw title={locale === "zh" ? "查看证据原始数据" : "View Retrieval Raw"} data={detail.retrieval ?? {}} emptyText={text.noData} />
                  <CollapsibleRaw title={locale === "zh" ? "查看工具原始数据" : "View Tool Calls Raw"} data={detail.tool_calls ?? {}} emptyText={text.noData} />
                </div>
              </>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

