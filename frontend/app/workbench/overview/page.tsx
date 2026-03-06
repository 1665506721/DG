"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { useLocale } from "@/components/locale-provider";
import {
  Badge,
  Card,
  CardBody,
  CardHeader,
  CardMetric,
  ProgressBar,
  SectionHeader,
  Skeleton,
} from "@/components/ui/primitives";
import { getAuditLogs, getConversations, getSystemEvents } from "@/lib/api";
import { useAdminToken } from "@/lib/use-admin-token";
import type { ConversationSummary } from "@/types/contracts";

type AuditRow = {
  conversation_id: number;
  lead_id?: number;
  created_at?: string;
  decision?: Record<string, unknown>;
  retrieval?: { sources?: Array<Record<string, unknown>> } | Record<string, unknown>;
  tool_calls?: { calls?: Array<Record<string, unknown>> } | Record<string, unknown>;
};

type SystemEventRow = {
  event_type: string;
  created_at?: string;
  payload?: Record<string, unknown>;
};

type HighRiskItem = {
  conversationId: number;
  stage: string;
  intent: string;
  flags: string[];
  createdAt: string;
};

type HotLeadItem = {
  leadId: number;
  conversationId: number;
  score: number;
  salesStage: string;
  createdAt: string;
};

function parseTimestamp(value?: string): number {
  if (!value) return 0;
  return Date.parse(value) || 0;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown, fallback = "-"): string {
  if (typeof value === "string" && value.trim()) return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return fallback;
}

function asScore(value: unknown): number {
  if (typeof value === "string") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return Math.max(0, Math.min(100, Math.round(parsed)));
    }
    return 0;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function formatTime(value?: string): string {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function summarizeMeetingOutput(output: Record<string, unknown>) {
  const id = output.meeting_id;
  const status = asString(output.status, "-");
  const start = asString(output.start_time, "-");
  const contact = asString(output.contact, "-");
  const idLabel = id !== undefined && id !== null ? `#${String(id)}` : "-";
  return `id=${idLabel} | status=${status} | start=${start} | contact=${contact}`;
}

function CounterBars({
  title,
  rows,
  noData,
}: {
  title: string;
  rows: Array<[string, number]>;
  noData: string;
}) {
  const max = rows[0]?.[1] ?? 0;
  return (
    <div className="space-y-2">
      <p className="text-xs text-slate-600 dark:text-slate-400">{title}</p>
      {rows.length === 0 ? (
        <p className="text-xs text-slate-600 dark:text-slate-400">{noData}</p>
      ) : (
        rows.map(([name, count]) => {
          const percent = max > 0 ? (count / max) * 100 : 0;
          return (
            <div key={name} className="space-y-1">
              <div className="flex items-center justify-between text-xs text-zinc-700 dark:text-zinc-200">
                <span>{name}</span>
                <span>{count}</span>
              </div>
              <ProgressBar value={percent} />
            </div>
          );
        })
      )}
    </div>
  );
}

export default function OverviewPage() {
  const { token, loading } = useAdminToken();
  const { locale, t } = useLocale();
  const text =
    locale === "zh"
      ? {
        title: "总览",
        subtitle: "最近 7 天：决策分布、工具结果、检索覆盖与风险信号",
        noData: "暂无数据",
        conversations: "会话覆盖",
        decisions: "决策分布",
        meetings: "已安排会议",
        rateLimited: "限流事件",
        salesFunnel: "销售漏斗",
        hotLeads: "高热线索",
        topSources: "检索来源 Top",
        highRisk: "高风险决策",
        latestPath: "最近路径",
        stageTop3: "阶段 Top3",
        intentTop3: "意图 Top3",
        stageDistribution: "阶段分布",
      }
      : {
        title: "Overview",
        subtitle: "Last 7 days: decision distribution, tool outcomes, retrieval coverage and risk signals",
        noData: "No data yet",
        conversations: "Conversations",
        decisions: "Decisions",
        meetings: "Meetings Scheduled",
        rateLimited: "Rate Limited",
        salesFunnel: "Sales Funnel",
        hotLeads: "Top Hot Leads",
        topSources: "Top Retrieval Sources",
        highRisk: "Recent High-Risk Decisions",
        latestPath: "latest path",
        stageTop3: "Stage Top3",
        intentTop3: "Intent Top3",
        stageDistribution: "Stage Distribution",
      };

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([]);
  const [systemEvents, setSystemEvents] = useState<SystemEventRow[]>([]);
  const [fetching, setFetching] = useState(true);

  useEffect(() => {
    if (!token) return;
    setFetching(true);
    Promise.all([
      getConversations(token).catch(() => [] as ConversationSummary[]),
      getAuditLogs(token, { limit: 300 }).catch(() => [] as Array<Record<string, unknown>>),
      getSystemEvents(token, { eventType: "rate_limited", limit: 200 }).catch(
        () => [] as Array<Record<string, unknown>>
      ),
    ])
      .then(([conversationRows, auditRows, eventRows]) => {
        setConversations(conversationRows);
        setAuditLogs(auditRows as unknown as AuditRow[]);
        setSystemEvents(eventRows as unknown as SystemEventRow[]);
      })
      .finally(() => setFetching(false));
  }, [token]);

  const metrics = useMemo(() => {
    const now = Date.now();
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    const cutoff = now - sevenDaysMs;

    const conversationMap = new Map<number, ConversationSummary>(
      conversations.map((item) => [item.id, item] as const)
    );

    const recentAuditLogs = auditLogs.filter((row) => parseTimestamp(row.created_at) >= cutoff);
    const recentSystemEvents = systemEvents.filter((row) => parseTimestamp(row.created_at) >= cutoff);

    const coveredConversationIds = new Set<number>();
    for (const row of recentAuditLogs) {
      if (typeof row.conversation_id === "number") coveredConversationIds.add(row.conversation_id);
    }
    const coveredCount = coveredConversationIds.size;

    let latestAudit: AuditRow | null = null;
    for (const row of recentAuditLogs) {
      if (!latestAudit) {
        latestAudit = row;
        continue;
      }
      if (parseTimestamp(row.created_at) > parseTimestamp(latestAudit.created_at)) {
        latestAudit = row;
      }
    }

    const stageCount = new Map<string, number>();
    const salesStageCount = new Map<string, number>();
    const intentCount = new Map<string, number>();
    const highRiskItems: HighRiskItem[] = [];
    const hotLeadByLeadId = new Map<number, HotLeadItem>();
    const retrievalSourceCount = new Map<string, number>();
    let meetingCount = 0;
    let latestMeetingSummary = text.noData;
    let latestMeetingAt = 0;

    for (const row of recentAuditLogs) {
      const decision = asRecord(row.decision);
      const stage = asString(decision?.stage, "");
      const salesStage = asString(decision?.sales_stage, "cold");
      const leadScore = asScore(decision?.lead_score);
      const intent = asString(decision?.intent, "");
      if (stage) {
        stageCount.set(stage, (stageCount.get(stage) ?? 0) + 1);
      }
      salesStageCount.set(salesStage, (salesStageCount.get(salesStage) ?? 0) + 1);
      if (intent) {
        intentCount.set(intent, (intentCount.get(intent) ?? 0) + 1);
      }

      const leadIdCandidate =
        typeof row.lead_id === "number" ? row.lead_id : conversationMap.get(row.conversation_id)?.lead_id;
      if (typeof leadIdCandidate === "number") {
        const existing = hotLeadByLeadId.get(leadIdCandidate);
        const candidate: HotLeadItem = {
          leadId: leadIdCandidate,
          conversationId: row.conversation_id,
          score: leadScore,
          salesStage,
          createdAt: row.created_at ?? "",
        };
        if (!existing) {
          hotLeadByLeadId.set(leadIdCandidate, candidate);
        } else {
          const existingTs = parseTimestamp(existing.createdAt);
          const candidateTs = parseTimestamp(candidate.createdAt);
          if (candidate.score > existing.score || (candidate.score === existing.score && candidateTs > existingTs)) {
            hotLeadByLeadId.set(leadIdCandidate, candidate);
          }
        }
      }

      const riskFlags = asArray(decision?.risk_flags).filter(
        (item): item is string => typeof item === "string" && item.length > 0
      );
      if (riskFlags.length > 0 && typeof row.conversation_id === "number") {
        highRiskItems.push({
          conversationId: row.conversation_id,
          stage: stage || "-",
          intent: intent || "-",
          flags: riskFlags,
          createdAt: row.created_at ?? "",
        });
      }

      const retrieval = asRecord(row.retrieval);
      const sources = asArray(retrieval?.sources);
      for (const source of sources) {
        const sourceRecord = asRecord(source) ?? {};
        const sourceLabel = asString(sourceRecord.source ?? sourceRecord.document_id ?? sourceRecord.chunk_id, "");
        if (!sourceLabel) continue;
        retrievalSourceCount.set(sourceLabel, (retrievalSourceCount.get(sourceLabel) ?? 0) + 1);
      }

      const toolCalls = asRecord(row.tool_calls);
      const calls = asArray(toolCalls?.calls);
      for (const call of calls) {
        const callRecord = asRecord(call);
        if (!callRecord) continue;
        if (asString(callRecord.tool_name, "") !== "schedule_meeting") continue;
        const output = asRecord(callRecord.output) ?? {};
        const success = output.success === true;
        const simulated = output.simulated === true;
        if (!success || simulated) continue;

        meetingCount += 1;
        const eventTs = parseTimestamp(row.created_at);
        if (eventTs >= latestMeetingAt) {
          latestMeetingAt = eventTs;
          latestMeetingSummary = summarizeMeetingOutput(output);
        }
      }
    }

    const top3 = (counter: Map<string, number>) =>
      [...counter.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
    const top5 = (counter: Map<string, number>) =>
      [...counter.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);

    const topStages = top3(stageCount);
    const salesFunnelOrder = ["cold", "engaged", "qualified", "proposal", "closing", "won", "lost"];
    const salesFunnelRows = salesFunnelOrder
      .map((name) => [name, salesStageCount.get(name) ?? 0] as [string, number])
      .filter(([, count]) => count > 0);
    const topIntents = top3(intentCount);
    const topRetrievalSources = top5(retrievalSourceCount);
    const topHotLeads = [...hotLeadByLeadId.values()]
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return parseTimestamp(b.createdAt) - parseTimestamp(a.createdAt);
      })
      .slice(0, 5);

    highRiskItems.sort((a, b) => parseTimestamp(b.createdAt) - parseTimestamp(a.createdAt));

    const latestRateLimited = recentSystemEvents
      .slice()
      .sort((a, b) => parseTimestamp(b.created_at) - parseTimestamp(a.created_at))[0];
    const latestRateLimitedPath = asString(asRecord(latestRateLimited?.payload)?.path, text.noData);

    const latestConversationLabel = latestAudit
      ? (() => {
        const conversationId = latestAudit?.conversation_id;
        const metadata =
          typeof conversationId === "number" ? conversationMap.get(conversationId) : undefined;
        const leadName = metadata?.lead_name ?? (metadata ? `Lead #${metadata.lead_id}` : "");
        return `${leadName ? `${leadName} | ` : ""}Conv #${conversationId} | ${formatTime(latestAudit.created_at)}`;
      })()
      : text.noData;

    return {
      coveredCount,
      latestConversationLabel,
      topStages,
      topIntents,
      mostCommonStage: topStages[0]?.[0] ?? "-",
      mostCommonIntent: topIntents[0]?.[0] ?? "-",
      salesFunnelRows,
      topHotLeads,
      meetingCount,
      latestMeetingSummary,
      rateLimitedCount: recentSystemEvents.length,
      latestRateLimitedPath,
      topRetrievalSources,
      highRiskItems: highRiskItems.slice(0, 5),
    };
  }, [conversations, auditLogs, systemEvents, text.noData]);

  if (loading) return <p>{locale === "zh" ? "加载中..." : "Loading..."}</p>;

  return (
    <div className="flex flex-col gap-8 p-2">
      <header className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-3xl font-black tracking-tight text-slate-900">{text.title}</h1>
          <Link href="/workbench/guide" className="text-sm font-bold text-indigo-600 hover:text-indigo-700 underline underline-offset-4 decoration-2">
            {t("guide.open_link")}
          </Link>
        </div>
        <p className="text-sm font-semibold text-slate-500">{text.subtitle}</p>
      </header>

      {fetching ? (
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <Card key={index} className="border-none">
              <CardBody className="space-y-4">
                <Skeleton className="h-4 w-28 bg-slate-100" />
                <Skeleton className="h-10 w-20 bg-slate-100" />
                <Skeleton className="h-3 w-full bg-slate-100" />
              </CardBody>
            </Card>
          ))}
        </div>
      ) : null}

      {!fetching ? (
        <>
          <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
            <Card className="border-none">
              <CardBody className="flex flex-col justify-between">
                <CardMetric label={text.conversations} value={metrics.coveredCount} />
                <p className="mt-4 text-xs font-bold text-slate-600">{metrics.latestConversationLabel}</p>
              </CardBody>
            </Card>

            <Card className="border-none">
              <CardBody className="space-y-6">
                <CardMetric label={text.decisions} value={`${metrics.mostCommonStage} / ${metrics.mostCommonIntent}`} />
                <div className="grid gap-4">
                  <CounterBars title={text.stageTop3} rows={metrics.topStages} noData={text.noData} />
                  <CounterBars title={text.intentTop3} rows={metrics.topIntents} noData={text.noData} />
                </div>
              </CardBody>
            </Card>

            <Card className="border-none">
              <CardBody className="flex flex-col justify-between">
                <CardMetric label={text.meetings} value={metrics.meetingCount} />
                <p className="mt-4 text-xs font-bold text-slate-600">{metrics.latestMeetingSummary}</p>
              </CardBody>
            </Card>

            <Card className="border-none">
              <CardBody className="flex flex-col justify-between">
                <CardMetric label={text.rateLimited} value={metrics.rateLimitedCount} />
                <p className="mt-4 text-xs font-bold text-slate-600">
                  {text.latestPath}: {metrics.latestRateLimitedPath}
                </p>
              </CardBody>
            </Card>

            <Card className="border-none">
              <CardBody className="space-y-6">
                <CardMetric label={text.salesFunnel} value={metrics.salesFunnelRows.length} />
                <CounterBars title={text.stageDistribution} rows={metrics.salesFunnelRows} noData={text.noData} />
              </CardBody>
            </Card>

            <Card className="border-none">
              <CardBody className="space-y-6">
                <CardMetric label={text.hotLeads} value={metrics.topHotLeads.length} />
                {metrics.topHotLeads.length === 0 ? (
                  <p className="text-xs font-bold text-slate-500 italic">{text.noData}</p>
                ) : (
                  <div className="flex flex-col gap-3">
                    {metrics.topHotLeads.map((item) => (
                      <Link
                        key={`${item.leadId}-${item.conversationId}-${item.createdAt}`}
                        href={`/workbench/replay/${item.conversationId}`}
                        className="group block rounded-2xl border border-slate-50 p-3 transition-all hover:bg-slate-50 hover:border-slate-100"
                      >
                        <p className="text-sm font-black text-slate-900 group-hover:text-indigo-600">
                          Lead #{item.leadId} - {item.score}
                        </p>
                        <div className="mt-2 flex items-center gap-2 text-[10px] font-bold text-slate-600">
                          <Badge variant="neutral" className="bg-slate-100 text-slate-500 border-none">{item.salesStage}</Badge>
                          <span>{formatTime(item.createdAt)}</span>
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
              </CardBody>
            </Card>
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <Card className="border-none">
              <CardHeader className="border-b border-slate-50 pb-6 mb-6">
                <SectionHeader title={text.topSources} count={metrics.topRetrievalSources.length} />
              </CardHeader>
              <CardBody>
                {metrics.topRetrievalSources.length === 0 ? (
                  <p className="text-sm font-bold text-slate-500 italic">{text.noData}</p>
                ) : (
                  <div className="space-y-6">
                    {metrics.topRetrievalSources.map(([source, count]) => {
                      const max = metrics.topRetrievalSources[0]?.[1] ?? 1;
                      return (
                        <div key={source} className="space-y-2">
                          <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                            <p className="truncate max-w-[80%]">{source}</p>
                            <p className="text-slate-600">{count}</p>
                          </div>
                          <ProgressBar value={(count / max) * 100} className="h-1.5" />
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardBody>
            </Card>

            <Card className="border-none">
              <CardHeader className="border-b border-slate-50 pb-6 mb-6">
                <SectionHeader title={text.highRisk} count={metrics.highRiskItems.length} />
              </CardHeader>
              <CardBody>
                {metrics.highRiskItems.length === 0 ? (
                  <p className="text-sm font-bold text-slate-500 italic">{text.noData}</p>
                ) : (
                  <div className="flex flex-col gap-4">
                    {metrics.highRiskItems.map((item) => (
                      <Link
                        key={`${item.conversationId}-${item.createdAt}`}
                        href={`/workbench/replay/${item.conversationId}`}
                        className="group block rounded-2xl border border-slate-50 p-4 transition-all hover:bg-slate-50 hover:border-slate-100"
                      >
                        <div className="flex items-center justify-between">
                          <p className="text-sm font-black text-slate-900 group-hover:text-rose-600">Conv #{item.conversationId}</p>
                          <p className="text-[10px] font-bold text-slate-600">{formatTime(item.createdAt)}</p>
                        </div>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <Badge variant="neutral" className="bg-slate-100 text-slate-600 border-none">{item.stage}</Badge>
                          <Badge variant="info" className="bg-blue-50 text-blue-600 border-none">{item.intent}</Badge>
                          {item.flags.map((flag) => (
                            <Badge key={flag} variant="danger" className="bg-rose-50 text-rose-600 border-none">
                              {flag}
                            </Badge>
                          ))}
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
              </CardBody>
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
}

