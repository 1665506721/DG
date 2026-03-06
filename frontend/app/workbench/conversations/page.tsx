"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";

import { useLocale } from "@/components/locale-provider";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import {
  Badge,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  SectionHeader,
  Skeleton,
} from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import {
  getAuditLogs,
  getConversations,
  getSystemEvents,
  getConversationDetail,
  postMessage,
  createConversation,
  getLeads,
} from "@/lib/api";
import { useAdminToken } from "@/lib/use-admin-token";
import type { ConversationSummary, Decision, Lead } from "@/types/contracts";

import { ConversationCard } from "./components/ConversationCard";
import { cn } from "@/lib/utils";
import { Modal } from "@/components/ui/modal";
import type {
  ConversationCardViewModel,
  ConversationDetailPanelModel,
  LatestActionSummary,
  LatestMeetingSummary,
} from "./components/types";

import {
  Activity,
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  Info,
  Layers,
  MessageCircle,
  RefreshCcw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  User,
  UserPlus,
  Zap,
} from "lucide-react";

type AuditLogSummary = {
  id: number;
  conversation_id: number;
  lead_id: number;
  user_message?: string;
  assistant_message?: string;
  decision?: Decision;
  retrieval?: { sources?: Array<Record<string, unknown>> } | Record<string, unknown>;
  tool_calls?: { calls?: Array<Record<string, unknown>> } | Record<string, unknown>;
  created_at?: string;
};

type ConversationDetailResponse = {
  id: number;
  lead_id: number;
  status: string;
  messages?: Array<{
    id: number;
    role: string;
    content: string;
    created_at?: string;
    decision_json?: Decision | null;
  }>;
  latest_meeting?: LatestMeetingSummary | null;
};

function formatTime(value?: string | null): string {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function safeDecision(value: unknown): Decision | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const maybeDecision = value as Partial<Decision>;
  if (!maybeDecision.stage || !maybeDecision.intent) return null;
  return maybeDecision as Decision;
}

function safeCalls(value: AuditLogSummary["tool_calls"]): Array<Record<string, unknown>> {
  if (!value || typeof value !== "object") return [];
  const raw = (value as { calls?: unknown }).calls;
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null);
}

function safeRetrievalSources(value: unknown): Array<Record<string, unknown>> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const raw = (value as { sources?: unknown }).sources;
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null);
}

function normalizeLatestMeeting(raw: unknown): LatestMeetingSummary | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  if (typeof value.id !== "number" || !Number.isFinite(value.id)) return null;
  if (typeof value.status !== "string") return null;
  return {
    id: value.id,
    status: value.status,
    start_time: typeof value.start_time === "string" ? value.start_time : null,
    contact: typeof value.contact === "string" ? value.contact : null,
    title: typeof value.title === "string" ? value.title : undefined,
  };
}

function formatMeetingDetail(meeting: LatestMeetingSummary): string {
  return [
    `id=#${meeting.id}`,
    `status=${meeting.status}`,
    `start=${meeting.start_time ? formatTime(meeting.start_time) : "-"}`,
    `contact=${meeting.contact ?? "-"}`,
  ].join(" | ");
}

function buildLatestActionFromMeeting(meeting: LatestMeetingSummary): LatestActionSummary {
  return {
    title: `meeting #${meeting.id}`,
    detail: formatMeetingDetail(meeting),
    tone: "success",
    source: "meeting_cache",
    meeting,
  };
}

function summarizeLatestAction(audit: AuditLogSummary | null, locale: "zh" | "en"): LatestActionSummary {
  const noAction = locale === "zh" ? "暂无动作" : "No action";
  const noMeeting = locale === "zh" ? "暂无会议" : "No meeting";
  if (!audit) {
    return {
      title: noAction,
      detail: noMeeting,
      tone: "neutral",
      source: "fallback",
      meeting: null,
    };
  }

  const calls = safeCalls(audit.tool_calls);
  const scheduleCall = calls.find((call) => String(call.tool_name ?? "") === "schedule_meeting");
  const topCall = scheduleCall ?? calls[0];

  if (!topCall) {
    return {
      title: noAction,
      detail: noMeeting,
      tone: "neutral",
      source: "fallback",
      meeting: null,
    };
  }

  const output = (topCall.output ?? {}) as Record<string, unknown>;
  const success = output.success === true;
  const status = String(output.status ?? (success ? "ok" : "failed"));
  const meetingId = output.meeting_id;
  const toolName = String(topCall.tool_name ?? "tool");

  if (toolName === "schedule_meeting") {
    const maybeMeeting = normalizeLatestMeeting({
      id: meetingId,
      status,
      start_time: output.start_time,
      contact: output.contact,
      title: output.title,
    });
    return {
      title: meetingId !== undefined && meetingId !== null ? `meeting #${String(meetingId)}` : "meeting planned",
      detail: maybeMeeting ? formatMeetingDetail(maybeMeeting) : `schedule_meeting (${status})`,
      tone: success ? "success" : "warn",
      source: "audit",
      meeting: maybeMeeting,
    };
  }

  return {
    title: toolName,
    detail: `status=${status}`,
    tone: success ? "success" : "warn",
    source: "audit",
    meeting: null,
  };
}

function buildSearchText(item: ConversationCardViewModel): string {
  const decision = item.decision;
  return [
    item.id,
    item.leadId,
    item.title,
    item.subtitle,
    item.userPreview,
    item.assistantPreview,
    decision?.stage ?? "",
    decision?.intent ?? "",
    decision?.next_action ?? "",
  ]
    .join(" ")
    .toLowerCase();
}

function ConversationsPageContent() {
  const { token, loading } = useAdminToken();
  const { locale } = useLocale();
  const text =
    locale === "zh"
      ? {
        loading: "加载中...",
        title: "全量会话洞察",
        subtitle: "深度解构 AI 与客户的每一次交互，实时复盘业务逻辑。",
        search: "搜索线索、消息、意图或阶段...",
        list: "即时会话",
        listDesc: "按时间流序排列。",
        noConversations: "暂无在线会话",
        chatContext: "交互视窗",
        replay: "回顾详情",
        selectConversation: "请选择左侧会话以展开交互视窗。",
        loadingDetail: "正在读取上下文...",
        aiReply: "AI 决策建议",
        copy: "复制建议",
        copied: "已复制",
        noSuggestion: "进行中...",
        noMessages: "无聊天记录",
        customerCard: "特征画像",
        selectCustomer: "选择会话查看画像。",
        noDecision: "尚未生成决策",
        latestMeeting: "最近业务触达",
        noMeeting: "暂无会议预约",
        missingFields: "关键信息缺失",
        riskFlags: "风险侦测",
        noRisks: "运行平稳",
        retrieval: "RAG 检索证据",
        noRetrieval: "未触发检索",
        toolResults: "函数调用响应",
        noToolCalls: "无外部调用",
        none: "无",
      }
      : {
        loading: "Loading...",
        title: "Conversation Insights",
        subtitle: "Deconstruct AI-customer interactions with real-time logic audit.",
        search: "Search lead, message, intent, or stage...",
        list: "Live Sessions",
        listDesc: "Ordered by recency.",
        noConversations: "No active sessions found.",
        chatContext: "Interaction View",
        replay: "Full Replay",
        selectConversation: "Select a session to inspect the interaction.",
        loadingDetail: "Reading context...",
        aiReply: "AI Decision/Reply",
        copy: "Copy Reply",
        copied: "Copied!",
        noSuggestion: "In progress...",
        noMessages: "No chat history.",
        customerCard: "Feature Profile",
        selectCustomer: "Select a session to view profile.",
        noDecision: "No decision generated",
        latestMeeting: "Latest Touchpoint",
        noMeeting: "No meetings scheduled",
        missingFields: "Missing Critical Data",
        riskFlags: "Risk Detection",
        noRisks: "Smooth Sailing",
        retrieval: "RAG Retrieval Proof",
        noRetrieval: "No retrieval triggered",
        toolResults: "Tool Call Response",
        noToolCalls: "No external calls",
        none: "None",
      };

  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const queryConversationId = Number(searchParams.get("conversation_id"));

  const [items, setItems] = useState<ConversationSummary[]>([]);
  const [auditRows, setAuditRows] = useState<AuditLogSummary[]>([]);
  const [meetingByConversationId, setMeetingByConversationId] = useState<Record<string, LatestMeetingSummary>>({});
  const [replyInput, setReplyInput] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [showSandbox, setShowSandbox] = useState(false);
  const [availableLeads, setAvailableLeads] = useState<Lead[]>([]);
  const [creatingSession, setCreatingSession] = useState(false);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [detail, setDetail] = useState<ConversationDetailPanelModel | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [selectedSource, setSelectedSource] = useState<Record<string, unknown> | null>(null);

  const fetchLeads = async () => {
    if (!token) return;
    try {
      const rows = await getLeads(token);
      setAvailableLeads(rows);
    } catch {
      setAvailableLeads([]);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !activeId || !replyInput.trim() || isSending) return;
    setIsSending(true);
    try {
      await postMessage(token, activeId, replyInput.trim());
      setReplyInput("");
      refreshDetail();
      refresh();
    } catch (err: any) {
      toast.error(err.message || (locale === "zh" ? "发送失败" : "Send failed"));
    } finally {
      setIsSending(false);
    }
  };

  const startSandbox = async (leadId: number) => {
    if (!token || creatingSession) return;
    setCreatingSession(true);
    try {
      const conv = await createConversation(token, leadId);
      toast.success(locale === "zh" ? "沙盒会话已开启" : "Sandbox session created");
      setShowSandbox(false);
      refresh();
      setActiveId(conv.id);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setCreatingSession(false);
    }
  };

  useEffect(() => {
    if (!token) return;

    Promise.all([
      getConversations(token),
      getAuditLogs(token, { limit: 300 }).catch(() => [] as Array<Record<string, unknown>>),
    ])
      .then(([conversations, logs]) => {
        setItems(conversations);
        setAuditRows(logs as unknown as AuditLogSummary[]);
        setMeetingByConversationId({});

        if (conversations.length === 0) {
          setActiveId(null);
          return;
        }

        const exists = Number.isFinite(queryConversationId)
          ? conversations.some((item) => item.id === queryConversationId)
          : false;
        setActiveId(exists ? queryConversationId : null);
      })
      .catch(() => {
        setItems([]);
        setAuditRows([]);
        setMeetingByConversationId({});
        setActiveId(null);
      });
  }, [token]);

  useEffect(() => {
    if (!Number.isFinite(queryConversationId) || items.length === 0) return;
    if (!items.some((item) => item.id === queryConversationId)) return;
    if (activeId === queryConversationId) return;
    setActiveId(queryConversationId);
  }, [queryConversationId, items, activeId]);

  const refresh = () => {
    if (!token) return;
    getConversations(token)
      .then(setItems)
      .catch(() => setItems([]));
    getAuditLogs(token, { limit: 300 })
      .then((logs) => setAuditRows(logs as unknown as AuditLogSummary[]))
      .catch(() => setAuditRows([]));
  };

  const refreshDetail = () => {
    if (!token || !activeId) {
      setDetail(null);
      return;
    }
    setDetailLoading(true);
    getConversationDetail(token, activeId)
      .then((data) => {
        const row = data as unknown as ConversationDetailResponse;
        const normalizedMeeting = normalizeLatestMeeting(row.latest_meeting);
        const panel: ConversationDetailPanelModel = {
          id: row.id,
          leadId: row.lead_id,
          status: row.status,
          latestMeeting: normalizedMeeting,
          messages: row.messages ?? [],
        };
        setDetail(panel);
        if (normalizedMeeting) {
          setMeetingByConversationId((prev) => ({
            ...prev,
            [String(row.id)]: normalizedMeeting,
          }));
        }
      })
      .catch(() => setDetail(null))
      .finally(() => setDetailLoading(false));
  };

  useEffect(() => {
    refreshDetail();
  }, [token, activeId]);

  useEffect(() => {
    if (!activeId) return;
    const params = new URLSearchParams(searchParams.toString());
    if (params.get("conversation_id") === String(activeId)) return;
    params.set("conversation_id", String(activeId));
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }, [activeId, searchParams, router, pathname]);

  const latestAuditByConversation = useMemo(() => {
    const byConversation = new Map<number, AuditLogSummary>();
    for (const row of auditRows) {
      const current = byConversation.get(row.conversation_id);
      if (!current) {
        byConversation.set(row.conversation_id, row);
        continue;
      }
      const currentTs = Date.parse(current.created_at ?? "") || 0;
      const nextTs = Date.parse(row.created_at ?? "") || 0;
      if (nextTs >= currentTs) {
        byConversation.set(row.conversation_id, row);
      }
    }
    return byConversation;
  }, [auditRows]);

  const cards = useMemo(() => {
    const mapped = items.map((item, index): ConversationCardViewModel & { originalIndex: number } => {
      const latestAudit = latestAuditByConversation.get(item.id) ?? null;
      const decision = safeDecision(latestAudit?.decision);
      const cachedMeeting = meetingByConversationId[String(item.id)] ?? null;
      const auditAction = summarizeLatestAction(latestAudit, locale);
      const latestAction = cachedMeeting ? buildLatestActionFromMeeting(cachedMeeting) : auditAction;
      const vm: ConversationCardViewModel & { originalIndex: number } = {
        id: item.id,
        leadId: item.lead_id,
        title: item.lead_name ?? `Lead #${item.lead_id}`,
        subtitle: item.status,
        status: item.status,
        userPreview: latestAudit?.user_message || (locale === "zh" ? "暂无用户消息" : "No user message yet"),
        assistantPreview:
          latestAudit?.assistant_message || (locale === "zh" ? "暂无助手消息" : "No assistant message yet"),
        decision,
        latestAction,
        latestMeeting: cachedMeeting,
        updatedAt: latestAudit?.created_at ?? null,
        updatedAtLabel: formatTime(latestAudit?.created_at ?? null),
        searchText: "",
        originalIndex: index,
      };
      vm.searchText = buildSearchText(vm);
      return vm;
    });

    const keyword = search.trim().toLowerCase();
    const filtered = keyword ? mapped.filter((item) => item.searchText.includes(keyword)) : mapped;

    filtered.sort((left, right) => {
      const leftTs = Date.parse(left.updatedAt ?? "") || 0;
      const rightTs = Date.parse(right.updatedAt ?? "") || 0;
      if (leftTs !== rightTs) return rightTs - leftTs;
      return left.originalIndex - right.originalIndex;
    });

    return filtered;
  }, [items, latestAuditByConversation, meetingByConversationId, search, locale]);

  const activeCard = useMemo(() => cards.find((item) => item.id === activeId) ?? null, [cards, activeId]);
  const displayMeeting = useMemo(() => {
    if (!activeId) return null;
    return detail?.latestMeeting ?? meetingByConversationId[String(activeId)] ?? null;
  }, [detail, activeId, meetingByConversationId]);
  const latestDetailDecision = useMemo(() => {
    if (!detail?.messages?.length) return null;
    const candidates = detail.messages
      .map((message) => message.decision_json)
      .filter((value): value is Decision => Boolean(value));
    return candidates.length > 0 ? candidates[candidates.length - 1] : null;
  }, [detail]);
  const activeAudit = useMemo(() => {
    if (!activeId) return null;
    return latestAuditByConversation.get(activeId) ?? null;
  }, [activeId, latestAuditByConversation]);
  const activeRetrievalSources = useMemo(
    () => safeRetrievalSources((activeAudit as { retrieval?: unknown } | null)?.retrieval),
    [activeAudit]
  );
  const activeToolCalls = useMemo(() => safeCalls((activeAudit as AuditLogSummary | null)?.tool_calls), [activeAudit]);
  const effectiveDecision = latestDetailDecision ?? activeCard?.decision ?? null;

  const copySuggestedReply = async () => {
    if (!effectiveDecision?.message_to_user) return;
    try {
      await navigator.clipboard.writeText(effectiveDecision.message_to_user);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      setCopied(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col gap-8 p-6 animate-pulse">
        <div className="h-10 w-48 bg-secondary rounded-lg" />
        <div className="grid gap-6 lg:grid-cols-[340px_1fr_340px]">
          <div className="h-[600px] bg-secondary/50 rounded-2xl" />
          <div className="h-[600px] bg-secondary/50 rounded-2xl" />
          <div className="h-[600px] bg-secondary/50 rounded-2xl" />
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="flex flex-col gap-8 p-2">
        {/* Source Preview Overlay */}
        <AnimatePresence>
          {selectedSource && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-slate-900/60 backdrop-blur-sm">
              <motion.div
                initial={{ opacity: 0, scale: 0.9, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.9, y: 20 }}
                className="panel w-full max-w-2xl shadow-2xl border-indigo-500/20 max-h-[80vh] flex flex-col p-0 overflow-hidden"
              >
                <div className="flex items-center justify-between p-6 border-b border-border bg-indigo-50/30">
                  <div className="flex items-center gap-3">
                    <div className="size-10 rounded-xl bg-indigo-500 flex items-center justify-center text-white">
                      <BookOpen className="size-5" />
                    </div>
                    <div>
                      <h3 className="text-lg font-bold text-slate-900">{locale === "zh" ? "RAG 证据溯源" : "RAG Evidence Source"}</h3>
                      <p className="text-[10px] font-black uppercase tracking-widest text-indigo-500/60">
                        ID: {String(selectedSource.document_id ?? selectedSource.chunk_id ?? "-")}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => setSelectedSource(null)}
                    className="size-8 flex items-center justify-center rounded-lg hover:bg-slate-200 transition-colors text-slate-400"
                  >
                    <RefreshCcw className="size-4 rotate-45" />
                  </button>
                </div>
                <div className="p-8 overflow-y-auto custom-scrollbar flex-1 bg-white">
                  <div className="flex items-center gap-4 mb-6">
                    <div className="flex-1">
                      <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/50 mb-1">{locale === "zh" ? "匹配分值" : "Relevance Score"}</p>
                      <div className="flex items-center gap-3">
                        <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div className="h-full bg-indigo-500" style={{ width: `${Math.min(100, (Number(selectedSource.score) || 0) * 100)}%` }} />
                        </div>
                        <span className="font-mono text-xs font-black text-indigo-600">{(Number(selectedSource.score) || 0).toFixed(4)}</span>
                      </div>
                    </div>
                  </div>
                  <div className="space-y-4">
                    <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/50">{locale === "zh" ? "原始片段" : "Raw Snippet"}</p>
                    <div className="rounded-2xl bg-zinc-50 border border-zinc-100 p-6 text-sm leading-relaxed text-slate-700 whitespace-pre-wrap font-medium">
                      {String(selectedSource.content ?? (locale === "zh" ? "无正文内容" : "No content available"))}
                    </div>
                  </div>
                </div>
                <div className="p-4 bg-slate-50 border-t border-border flex justify-end">
                  <Button variant="ghost" size="sm" onClick={() => setSelectedSource(null)}>
                    {locale === "zh" ? "关闭受控视窗" : "Close Overlay"}
                  </Button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        <header className="flex flex-wrap items-end justify-between gap-6 px-1">
          <div className="flex flex-col gap-1">
            <h1 className="text-3xl font-black tracking-tight text-slate-900">{text.title}</h1>
            <p className="text-sm font-semibold text-slate-500">{text.subtitle}</p>
          </div>
          <div className="flex items-center gap-4 flex-1 max-w-2xl">
            <div className="relative flex-1">
              <Search className="absolute left-4 top-4 size-4 text-slate-300" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={text.search}
                className="pl-12 h-12 bg-white border-slate-100 shadow-premium-hover rounded-2xl font-bold placeholder:text-slate-300"
              />
            </div>
            <Button
              variant="primary"
              className="h-12 px-6 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-black uppercase tracking-widest text-xs gap-3 shadow-lg shadow-indigo-100 border-none"
              onClick={() => {
                fetchLeads();
                setShowSandbox(true);
              }}
            >
              <UserPlus className="size-4" />
              {locale === "zh" ? "创建沙盒" : "New Sandbox"}
            </Button>
          </div>
        </header>

        <div className="grid gap-8 lg:grid-cols-[minmax(320px,380px)_minmax(0,1fr)_minmax(320px,380px)]">
          <section className="flex flex-col gap-6 overflow-hidden">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-2">
                <Activity className="size-4" />
                {text.list}
              </h2>
              <Badge variant="neutral" className="bg-slate-100 text-slate-500 border-none font-black">{cards.length}</Badge>
            </div>
            <div className="space-y-4 overflow-y-auto max-h-[75vh] pr-2 custom-scrollbar">
              {cards.length === 0 ? (
                <div className="panel border-dashed border-slate-100 text-center py-24 flex flex-col items-center gap-4 bg-slate-50/30 border-none shadow-none">
                  <RefreshCcw className="size-10 text-slate-200 animate-spin-slow" />
                  <p className="text-xs font-black uppercase tracking-widest text-slate-400">{text.noConversations}</p>
                </div>
              ) : (
                cards.map((item) => (
                  <ConversationCard key={item.id} item={item} active={item.id === activeId} onSelect={setActiveId} />
                ))
              )}
            </div>
          </section>

          <section className="flex flex-col gap-6">
            {!activeId ? (
              <div className="panel flex-1 flex flex-col items-center justify-center text-center gap-8 py-48 border-none bg-slate-50/50">
                <div className="size-24 rounded-[2.5rem] bg-white flex items-center justify-center shadow-premium-hover ring-8 ring-slate-100/50">
                  <MessageCircle className="size-12 text-indigo-500" />
                </div>
                <div className="space-y-2">
                  <h3 className="text-xl font-black text-slate-900">{text.chatContext}</h3>
                  <p className="text-sm font-semibold text-slate-400 max-w-[260px] leading-relaxed mx-auto">{text.selectConversation}</p>
                </div>
              </div>
            ) : detailLoading ? (
              <div className="panel flex-1 flex flex-col items-center justify-center text-center gap-4 py-40">
                <RefreshCcw className="size-8 text-indigo-500 animate-spin" />
                <p className="text-sm text-muted-foreground uppercase font-black tracking-widest">{text.loadingDetail}</p>
              </div>
            ) : (
              <div className="flex flex-col gap-8">
                <div className="panel !p-8 flex flex-col gap-8 relative overflow-hidden border-none shadow-premium">
                  <div className="absolute top-0 right-0 p-6">
                    <Link
                      className="group flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-indigo-600 hover:text-indigo-800 transition-all bg-indigo-50 px-3 py-1.5 rounded-xl hover:shadow-sm"
                      href={`/workbench/replay/${activeId}`}
                    >
                      {text.replay}
                      <ExternalLink className="size-3 group-hover:translate-x-0.5 transition-transform" />
                    </Link>
                  </div>

                  <div className="flex items-center gap-10 border-b border-slate-50 pb-8">
                    <div className="flex flex-col gap-1">
                      <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Sessions</p>
                      <p className="text-lg font-black text-slate-900">#{activeId}</p>
                    </div>
                    <div className="flex flex-col gap-1">
                      <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Lead</p>
                      <p className="text-lg font-black text-slate-900 group">
                        #{activeCard?.leadId ?? detail?.leadId ?? "-"}
                      </p>
                    </div>
                    <div className="flex flex-col gap-1">
                      <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Last Active</p>
                      <p className="text-sm font-black text-slate-900 truncate">{activeCard?.updatedAtLabel ?? "-"}</p>
                    </div>
                  </div>

                  <div className="flex flex-col gap-5 bg-indigo-50/50 rounded-[2rem] p-8 border border-indigo-100/30 relative">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-3">
                        <div className="size-2.5 bg-indigo-500 rounded-full animate-pulse shadow-[0_0_8px_rgba(99,102,241,0.5)]" />
                        <span className="text-[10px] font-black uppercase tracking-widest text-indigo-900/60">{text.aiReply}</span>
                      </div>
                      <button
                        type="button"
                        className="flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-[10px] font-black uppercase tracking-widest text-indigo-600 shadow-premium-hover border border-indigo-50 hover:bg-indigo-600 hover:text-white transition-all active:scale-95"
                        onClick={copySuggestedReply}
                        disabled={!effectiveDecision?.message_to_user}
                      >
                        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                        {copied ? text.copied : text.copy}
                      </button>
                    </div>
                    <p className="text-sm leading-relaxed font-semibold text-slate-800 whitespace-pre-wrap">
                      {effectiveDecision?.message_to_user ?? text.noSuggestion}
                    </p>
                    <Sparkles className="absolute bottom-6 right-6 size-8 text-indigo-500/10" />
                  </div>

                  <div className="flex flex-col gap-6">
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-2 ml-1">
                      <Clock className="size-4" />
                      {text.chatContext}
                    </p>
                    <div className="flex flex-col gap-4 max-h-[500px] overflow-y-auto pr-2 custom-scrollbar px-1">
                      {(detail?.messages ?? []).length === 0 ? (
                        <p className="text-sm font-semibold text-slate-300 py-16 text-center italic">{text.noMessages}</p>
                      ) : (
                        (detail?.messages ?? []).map((message) => (
                          <div
                            key={message.id}
                            className={cn(
                              "flex flex-col gap-2 max-w-[92%]",
                              message.role === "user" ? "ml-auto items-end text-right" : "items-start"
                            )}
                          >
                            <div className={cn(
                              "rounded-[1.5rem] px-5 py-4 text-sm transition-all duration-300 font-semibold leading-relaxed",
                              message.role === "user"
                                ? "bg-slate-900 text-white rounded-tr-none shadow-lg shadow-slate-200"
                                : "bg-white border border-slate-100 text-slate-800 rounded-tl-none shadow-premium translate-x-0"
                            )}>
                              {message.content}
                            </div>
                            <span className="text-[9px] font-black text-slate-300 uppercase tracking-widest px-2">
                              {message.role === "assistant" ? "AI Agent" : "Lead"} • {formatTime(message.created_at ?? null)}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>

          <section className="flex flex-col gap-8">
            <div className="flex items-center gap-2 px-1">
              <h2 className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-2">
                <User className="size-4" />
                {text.customerCard}
              </h2>
            </div>

            {!activeId ? (
              <div className="panel flex-1 flex flex-col items-center justify-center text-center gap-6 py-24 grayscale opacity-40 border-none bg-slate-50/20">
                <AlertCircle className="size-10 text-slate-300" />
                <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 leading-relaxed max-w-[140px]">{text.selectCustomer}</p>
              </div>
            ) : (
              <div className="flex flex-col gap-8">
                <div className="panel !p-8 flex flex-col gap-8 border-none shadow-premium">
                  <div className="flex flex-col gap-6">
                    <div className="grid grid-cols-2 gap-4">
                      <div className="flex flex-col rounded-[2rem] bg-slate-50/50 p-6 border border-slate-100 shadow-sm">
                        <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-2">{locale === "zh" ? "活跃分" : "Lead Score"}</p>
                        <p className="text-3xl font-black text-slate-900 tracking-tighter">{Math.max(0, Math.min(100, Math.round(effectiveDecision?.lead_score ?? 0)))}</p>
                      </div>
                      <div className="flex flex-col rounded-[2rem] bg-emerald-50/50 p-6 border border-emerald-100/50 shadow-sm">
                        <p className="text-[10px] font-black uppercase tracking-widest text-emerald-600/60 mb-2">{locale === "zh" ? "成交率" : "Confidence"}</p>
                        <p className="text-3xl font-black text-emerald-700 tracking-tighter">{effectiveDecision?.confidence ?? "85%"}</p>
                      </div>
                    </div>
                    <div className="rounded-[2rem] border border-slate-50 p-6 space-y-4 bg-slate-50/30">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">{locale === "zh" ? "用户意图" : "Intent"}</span>
                        <span className="font-black text-slate-900 uppercase tracking-tighter px-3 py-1 bg-white rounded-xl shadow-sm border border-slate-50">{effectiveDecision?.intent ?? "-"}</span>
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">{locale === "zh" ? "转化阶段" : "Stage"}</span>
                        <Badge variant="info" className="px-4 py-1 text-[10px] font-black uppercase tracking-widest rounded-xl bg-blue-50 text-blue-600 border-none">{effectiveDecision?.stage ?? text.noDecision}</Badge>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-6">
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-2 ml-1">
                      <Clock className="size-4" />
                      {text.latestMeeting}
                    </p>
                    {displayMeeting ? (
                      <div className="rounded-[2rem] border border-slate-100 p-5 bg-white shadow-premium flex items-center gap-4 group hover:border-emerald-200 transition-all">
                        <div className="flex size-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 shadow-lg shadow-emerald-50">
                          <CheckCircle2 className="size-6" />
                        </div>
                        <div className="flex flex-col">
                          <p className="text-sm font-black text-slate-900 truncate tracking-tight">{displayMeeting.title || "Meeting Booked"}</p>
                          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-0.5">{formatTime(displayMeeting.start_time)}</p>
                        </div>
                      </div>
                    ) : (
                      <p className="text-[10px] font-black uppercase tracking-widest text-slate-300 py-4 text-center border-2 border-dashed border-slate-50 rounded-[2rem]">{text.noMeeting}</p>
                    )}
                  </div>

                  <div className="space-y-6">
                    <p className="text-[10px] font-black uppercase tracking-widest text-rose-400 flex items-center gap-2 ml-1">
                      <AlertCircle className="size-4" />
                      {text.riskFlags}
                    </p>
                    <div className="flex flex-wrap gap-3">
                      {(effectiveDecision?.risk_flags ?? []).length === 0 ? (
                        <div className="flex items-center gap-2 px-4 py-2 bg-emerald-50 rounded-2xl text-[10px] text-emerald-600 font-black uppercase tracking-widest">
                          <ShieldCheck className="size-4" />
                          {text.noRisks}
                        </div>
                      ) : (
                        (effectiveDecision?.risk_flags ?? []).map((item) => (
                          <Badge key={item} variant="danger" className="text-[10px] font-black uppercase tracking-widest px-4 py-1.5 border-none shadow-lg shadow-rose-100">{item}</Badge>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="space-y-6 border-t border-slate-50 pt-8 mt-4">
                    <h3 className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-2 ml-1">
                      <Zap className="size-4 text-amber-500" />
                      {text.retrieval} ({activeRetrievalSources.length})
                    </h3>
                    <div className="space-y-3">
                      {activeRetrievalSources.slice(0, 5).map((item, index) => (
                        <button
                          key={index}
                          onClick={() => setSelectedSource(item)}
                          className="w-full h-auto flex flex-col gap-2 p-5 rounded-[1.5rem] bg-white border border-slate-100 hover:border-indigo-400 transition-all text-left group shadow-sm hover:shadow-premium"
                        >
                          <div className="flex items-center justify-between">
                            <p className="text-[10px] font-black uppercase tracking-widest text-slate-500 truncate max-w-[180px]">
                              {String(item.source ?? item.document_id ?? item.chunk_id ?? "-")}
                            </p>
                            <ChevronRight className="size-4 text-slate-200 group-hover:text-indigo-500 group-hover:translate-x-1 transition-all" />
                          </div>
                          <div className="flex items-center gap-3">
                            <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                              <div className="h-full bg-amber-400 shadow-[0_0_4px_rgba(251,191,36,0.6)]" style={{ width: `${Math.min(100, (Number(item.score) || 0) * 100)}%` }} />
                            </div>
                            <span className="text-[10px] font-mono font-black text-slate-400">{(Number(item.score) || 0).toFixed(2)}</span>
                          </div>
                        </button>
                      ))}
                      {activeRetrievalSources.length === 0 && <p className="text-[10px] font-black uppercase tracking-widest text-slate-300 italic px-4 py-2 border border-dashed border-slate-50 rounded-xl">{text.noRetrieval}</p>}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>

      <Modal
        isOpen={showSandbox}
        onClose={() => setShowSandbox(false)}
        title={locale === "zh" ? "开启沙盒测试会话" : "Create Sandbox Session"}
      >
        <div className="flex flex-col gap-6">
          <p className="text-xs font-semibold text-slate-500 leading-relaxed">
            {locale === "zh"
              ? "选择一个现有客户开启模拟对话。在此模式下，您可以直接向 Agent 输入消息，观察其如何利用知识库 (RAG) 进行决策。"
              : "Select a lead to start a simulated conversation. You can input messages directly to test the Agent's RAG-based reasoning."}
          </p>
          <div className="max-h-[300px] overflow-y-auto pr-2 custom-scrollbar space-y-3">
            {availableLeads.map((lead) => (
              <button
                key={lead.id}
                onClick={() => startSandbox(lead.id)}
                className="w-full flex items-center justify-between p-4 rounded-2xl border border-slate-100 hover:border-indigo-200 hover:bg-slate-50 transition-all text-left"
              >
                <div>
                  <p className="text-sm font-black text-slate-900">{lead.name}</p>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-0.5">{lead.email || lead.phone || `ID: ${lead.id}`}</p>
                </div>
                <Badge variant="neutral" className="bg-slate-100 text-slate-500 border-none font-black">{lead.stage}</Badge>
              </button>
            ))}
            {availableLeads.length === 0 && (
              <p className="text-center py-8 text-xs font-black text-slate-300 uppercase tracking-widest">{locale === "zh" ? "暂无可用的客户线索" : "No leads available"}</p>
            )}
          </div>
          <div className="pt-4 flex justify-end">
            <Button variant="ghost" onClick={() => setShowSandbox(false)}>
              {locale === "zh" ? "取消" : "Cancel"}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

export default function ConversationsPage() {
  const { locale } = useLocale();
  return (
    <Suspense fallback={
      <div className="flex flex-col gap-8 p-6 animate-pulse">
        <div className="h-10 w-48 bg-secondary rounded-lg" />
        <div className="grid gap-6 lg:grid-cols-[340px_1fr_340px]">
          <div className="h-40 bg-secondary/50 rounded-2xl" />
          <div className="h-40 bg-secondary/50 rounded-2xl" />
          <div className="h-40 bg-secondary/50 rounded-2xl" />
        </div>
      </div>
    }>
      <ConversationsPageContent />
    </Suspense>
  );
}
