"use client";

import {
  Calendar,
  History as LucideHistory,
  Info,
  Layers,
  ListFilter,
  Mail,
  MessageSquare,
  Phone,
  Search,
  Tag,
  Target,
  User,
  ArrowUpRight,
  Plus,
} from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { useLocale } from "@/components/locale-provider";
import { CollapsibleRaw } from "@/components/ui/collapsible-raw";
import { KeyValueList } from "@/components/ui/key-value-list";
import { Input } from "@/components/ui/input";
import { Badge, ProgressBar } from "@/components/ui/primitives";
import { getLeadDetail, getLeads, createLead } from "@/lib/api";
import { useAdminToken } from "@/lib/use-admin-token";
import type { Lead } from "@/types/contracts";
import { cn } from "@/lib/utils";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

type LeadDetail = {
  id: number;
  name: string | null;
  email: string | null;
  phone: string | null;
  stage: string;
  score: number;
  tags: Record<string, unknown>;
  conversations: Array<{ id: number; status: string; created_at: string }>;
  tasks: Array<{ id: number; title: string; status: string; due_at: string | null; created_at: string }>;
  events: Array<{ id: number; event_type: string; payload: Record<string, unknown>; created_at: string }>;
  latest_decision?: Record<string, unknown> | null;
};

function formatTime(value?: string | null): string {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString() + " " + date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function asDecisionSummary(value: Record<string, unknown> | null | undefined) {
  if (!value) return [];
  return [
    { label: "stage", value: String(value.stage ?? "-") },
    { label: "sales_stage", value: String(value.sales_stage ?? "cold") },
    { label: "intent", value: String(value.intent ?? "-") },
    { label: "lead_score", value: String(value.lead_score ?? 0) },
    { label: "confidence", value: String(value.confidence ?? "-") },
  ];
}

export default function LeadsPage() {
  const { token, loading } = useAdminToken();
  const { locale } = useLocale();
  const router = useRouter();
  const text = locale === "zh"
    ? {
      title: "全渠道线索管理",
      subtitle: "深度全景视窗，掌握每一个转化的微小信号。",
      list: "资源池",
      detail: "全景详情",
      timeline: "行为轨迹",
      tasks: "协作任务",
      conversations: "对话记录",
      latestDecision: "AI 决策洞察",
      noEvents: "暂无行为轨迹",
      noTasks: "暂无协作任务",
      noConversations: "暂无对话记录",
      noDecision: "等待 AI 评估",
      searchPlaceholder: "查找姓名、邮箱或阶段...",
      name: "姓名",
      email: "邮箱",
      phone: "联系电话",
      stage: "当前阶段",
      score: "活跃分值",
    }
    : {
      title: "Multi-channel Lead CRM",
      subtitle: "Deep panoramic view of every conversion signal.",
      list: "Lead Pool",
      detail: "Lead Profile",
      timeline: "Activity Timeline",
      tasks: "Collaborative Tasks",
      conversations: "Chat Records",
      latestDecision: "AI Decision Insights",
      noEvents: "No activities",
      noTasks: "No tasks",
      noConversations: "No chats",
      noDecision: "Awaiting AI pulse",
      searchPlaceholder: "Search name, email, stage...",
      name: "Name",
      email: "Email",
      phone: "Phone",
      stage: "Stage",
      score: "Score",
    };

  const [leads, setLeads] = useState<Lead[]>([]);
  const [search, setSearch] = useState("");
  const [activeLeadId, setActiveLeadId] = useState<number | null>(null);
  const [detail, setDetail] = useState<LeadDetail | null>(null);

  // Lead creation state
  const [isNewLeadModalOpen, setIsNewLeadModalOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!token) return;
    getLeads(token)
      .then((rows) => {
        setLeads(rows);
        if (rows.length > 0) setActiveLeadId(rows[0].id);
      })
      .catch(() => setLeads([]));
  }, [token]);

  useEffect(() => {
    if (!token || !activeLeadId) return;
    getLeadDetail(token, activeLeadId)
      .then((data) => setDetail(data as unknown as LeadDetail))
      .catch(() => setDetail(null));
  }, [token, activeLeadId]);

  const filteredLeads = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    if (!keyword) return leads;
    return leads.filter((lead) =>
      [lead.name, lead.email, lead.phone, lead.stage, String(lead.id)]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(keyword)
    );
  }, [search, leads]);

  const activeSummary = useMemo(
    () => leads.find((item) => item.id === activeLeadId) ?? null,
    [leads, activeLeadId]
  );

  const handleCreateLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setIsSubmitting(true);
    try {
      const newLead = await createLead(token, {
        name: newName,
        email: newEmail,
        phone: newPhone,
        stage: "new"
      });
      toast.success(locale === "zh" ? "线索添加成功" : "Lead added successfully");
      setLeads([newLead, ...leads]);
      setActiveLeadId(newLead.id);
      setIsNewLeadModalOpen(false);
      setNewName("");
      setNewEmail("");
      setNewPhone("");
    } catch {
      toast.error(locale === "zh" ? "添加失败" : "Failed to add lead");
    } finally {
      setIsSubmitting(false);
    }
  };

  const leadScore = Math.max(0, Math.min(100, Math.round((detail?.score ?? activeSummary?.score ?? 0))));

  if (loading) return <div className="p-6 animate-pulse text-muted-foreground">{locale === "zh" ? "加载线索中..." : "Loading CRM..."}</div>;

  return (
    <div className="flex flex-col gap-8 p-2">
      <header className="flex flex-col gap-1">
        <h1 className="text-3xl font-bold tracking-tight text-foreground">{text.title}</h1>
        <p className="text-slate-700">{text.subtitle}</p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        <div className="panel flex flex-col gap-5 h-fit lg:sticky lg:top-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold flex items-center gap-2">
              <ListFilter className="size-4 text-slate-600" />
              {text.list}
            </h2>
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                className="size-8 p-0 rounded-xl hover:bg-slate-900 hover:text-white transition-all"
                onClick={() => setIsNewLeadModalOpen(true)}
              >
                <Plus className="size-4" />
              </Button>
              <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-bold text-slate-600">
                {filteredLeads.length}
              </span>
            </div>
          </div>
          <div className="relative">
            <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground/50" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={text.searchPlaceholder}
              className="pl-9 bg-background/50 border-border"
            />
          </div>
          <div className="max-h-[60vh] space-y-1 overflow-auto pr-2 custom-scrollbar">
            {filteredLeads.map((lead) => <button
              key={lead.id}
              onClick={() => setActiveLeadId(lead.id)}
              className={cn(
                "w-full rounded-2xl border p-4 text-left transition-all duration-300",
                lead.id === activeLeadId
                  ? "border-slate-900 bg-slate-900 text-white shadow-xl scale-[1.02] z-10"
                  : "border-transparent hover:bg-slate-100/80 text-slate-600 hover:text-slate-900"
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <p className={cn("text-sm font-black", lead.id === activeLeadId ? "text-white" : "text-slate-900")}>
                  {lead.name || "Anonymous"}
                </p>
                <Badge variant={lead.score >= 70 ? "success" : lead.score >= 40 ? "info" : "neutral"} className={lead.id === activeLeadId ? "bg-white/20 border-none text-white" : ""}>
                  {lead.score}
                </Badge>
              </div>
              <p className={cn("mt-1 truncate text-xs font-medium", lead.id === activeLeadId ? "text-slate-300" : "text-slate-500")}>
                {lead.email}
              </p>
              <div className="mt-2 flex items-center gap-2">
                <span className={cn("text-[10px] font-bold uppercase tracking-widest", lead.id === activeLeadId ? "text-slate-400" : "text-slate-400")}>
                  {lead.stage}
                </span>
              </div>
            </button>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-6">
          <div className="panel flex flex-col gap-6">
            <div className="flex items-center justify-between border-b border-border pb-4">
              <h2 className="text-xl font-bold flex items-center gap-2">
                <User className="size-5 text-primary" />
                {detail?.name ?? activeSummary?.name ?? "Resource Detail"}
              </h2>
              <div className="flex items-center gap-4">
                <div className="flex flex-col items-end">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-slate-600">{text.score}</p>
                  <p className="text-xl font-black text-primary">{leadScore}</p>
                </div>
                <Badge className="h-fit px-3 py-1 text-xs uppercase" variant="info">{detail?.stage ?? activeSummary?.stage}</Badge>
              </div>
            </div>

            <div className="grid gap-6 md:grid-cols-2">
              <div className="space-y-4">
                <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground/40">{locale === "zh" ? "核心联络" : "Contact Information"}</p>
                <div className="grid gap-3">
                  <div className="flex items-center gap-3 text-sm">
                    <div className="flex size-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-500">
                      <Mail className="size-4" />
                    </div>
                    <span className="font-medium">{detail?.email ?? activeSummary?.email ?? "-"}</span>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    <div className="flex size-8 items-center justify-center rounded-lg bg-violet-50 text-violet-500">
                      <Phone className="size-4" />
                    </div>
                    <span className="font-medium">{detail?.phone ?? "-"}</span>
                  </div>
                </div>
              </div>
              <div className="space-y-4">
                <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground/40">{locale === "zh" ? "系统标签" : "System Tags"}</p>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(detail?.tags ?? {}).length === 0 ? (
                    <p className="text-xs text-muted-foreground italic">{locale === "zh" ? "暂无语义标签" : "No semantic tags"}</p>
                  ) : (
                    Object.entries(detail?.tags ?? {}).slice(0, 8).map(([label, value]) => (
                      <div key={label} className="flex items-center gap-1.5 rounded-lg border border-border bg-secondary/30 px-2 py-1 text-[10px] font-semibold text-muted-foreground">
                        <Tag className="size-3 opacity-30" />
                        {label}: {String(value)}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            <CollapsibleRaw title={locale === "zh" ? "展开查看全量元数据" : "View Full Raw Metadata"} data={detail?.tags ?? {}} />
          </div>

          <div className="panel flex flex-col gap-6 border-l-4 border-l-indigo-500">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold flex items-center gap-2">
                <Target className="size-5 text-indigo-500" />
                {text.latestDecision}
              </h2>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-5">
              {asDecisionSummary(detail?.latest_decision ?? null).map((item) => (
                <div key={item.label} className="flex flex-col rounded-xl bg-indigo-50/30 p-3 text-center border border-indigo-100/50">
                  <p className="text-[9px] font-bold uppercase tracking-wider text-indigo-400 mb-1">{item.label}</p>
                  <p className="text-sm font-black text-indigo-700 truncate">{item.value}</p>
                </div>
              ))}
            </div>
            <CollapsibleRaw title={locale === "zh" ? "展开 AI 决策原始逻辑" : "Review AI Pulse Raw"} data={detail?.latest_decision ?? {}} emptyText={text.noDecision} />
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <div className="panel flex flex-col gap-5 border-none shadow-premium">
              <h2 className="text-sm font-black uppercase tracking-widest text-slate-400 flex items-center gap-2">
                <Layers className="size-4" />
                {text.tasks} ({detail?.tasks?.length ?? 0})
              </h2>
              {(detail?.tasks ?? []).length === 0 ? (
                <p className="text-xs text-slate-400/50 py-10 text-center font-bold tracking-widest uppercase">{text.noTasks}</p>
              ) : (
                <div className="space-y-3">
                  {(detail?.tasks ?? []).map((task) => (
                    <div key={task.id} className="group flex items-center justify-between rounded-2xl border border-slate-100 bg-slate-50/50 px-4 py-3.5 transition-all hover:bg-slate-100">
                      <div className="flex flex-col gap-0.5">
                        <p className="text-sm font-bold text-slate-900">{task.title}</p>
                        <p className="text-[10px] text-slate-500 font-black uppercase tracking-tighter">
                          {task.status} • {formatTime(task.due_at)}
                        </p>
                      </div>
                      <Calendar className="size-4 text-slate-300 group-hover:text-indigo-500 transition-colors" />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="panel flex flex-col gap-5 border-none shadow-premium">
              <h2 className="text-sm font-black uppercase tracking-widest text-slate-400 flex items-center gap-2">
                <MessageSquare className="size-4" />
                {text.conversations} ({detail?.conversations?.length ?? 0})
              </h2>
              {(detail?.conversations ?? []).length === 0 ? (
                <p className="text-xs text-slate-400/50 py-10 text-center font-bold tracking-widest uppercase">{text.noConversations}</p>
              ) : (
                <div className="space-y-3">
                  {(detail?.conversations ?? []).map((conv) => (
                    <div key={conv.id} className="group flex items-center justify-between rounded-2xl border border-slate-100 bg-slate-50/50 px-4 py-3.5 transition-all hover:bg-slate-100 cursor-pointer" onClick={() => router.push(`/workbench/replay/${conv.id}`)}>
                      <div className="flex flex-col gap-0.5">
                        <p className="text-sm font-bold text-slate-900">Session #{conv.id}</p>
                        <p className="text-[10px] text-slate-500 font-black uppercase tracking-tighter">
                          {conv.status} • {formatTime(conv.created_at)}
                        </p>
                      </div>
                      <ArrowUpRight className="size-4 text-slate-300 group-hover:text-indigo-500 transition-colors" />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="panel flex flex-col gap-8 border-none shadow-premium">
            <h2 className="text-xl font-black flex items-center gap-3">
              <LucideHistory className="size-6 text-slate-400" />
              {text.timeline}
            </h2>
            {(detail?.events ?? []).length === 0 ? (
              <p className="text-xs text-slate-400/50 py-20 text-center font-bold tracking-widest uppercase">{text.noEvents}</p>
            ) : (
              <div className="space-y-8 pl-4">
                {(detail?.events ?? []).map((event) => (
                  <div key={event.id} className="relative pl-10 pb-10 border-l-2 border-slate-100 last:pb-0">
                    <div className="absolute left-[-21px] top-0 flex size-10 items-center justify-center rounded-2xl bg-white border border-slate-200 shadow-lg group">
                      <Info className={cn("size-5 transition-transform group-hover:scale-110", event.event_type.includes("rate") ? "text-rose-500" : "text-indigo-600")} />
                    </div>
                    <div className="flex flex-col gap-4">
                      <div className="flex items-center justify-between">
                        <p className="text-sm font-black uppercase tracking-tighter text-slate-900">{event.event_type.replace(/_/g, " ")}</p>
                        <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">{formatTime(event.created_at)}</span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {Object.entries(event.payload ?? {}).slice(0, 4).map(([label, value]) => (
                          <span key={label} className="text-[10px] font-bold text-slate-500 bg-slate-100 px-3 py-1 rounded-lg">
                            {label}: <span className="text-slate-900">{String(value)}</span>
                          </span>
                        ))}
                      </div>
                      <div className="p-4 rounded-xl bg-slate-50/50 border border-slate-100">
                        <CollapsibleRaw title={locale === "zh" ? "查看原始 Payload" : "View Raw Payload"} data={event.payload ?? {}} />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <Modal
        isOpen={isNewLeadModalOpen}
        onClose={() => setIsNewLeadModalOpen(false)}
        title={locale === "zh" ? "新增销售线索" : "Add New Sales Lead"}
      >
        <form onSubmit={handleCreateLead} className="flex flex-col gap-6">
          <div className="flex flex-col gap-2">
            <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">
              {locale === "zh" ? "姓名 / 昵称" : "NAME / NICKNAME"}
            </label>
            <Input
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. John Doe"
              className="h-12 rounded-2xl border-slate-100 font-bold"
            />
          </div>
          <div className="flex flex-col gap-2">
            <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">
              {locale === "zh" ? "电子邮箱" : "EMAIL ADDRESS"}
            </label>
            <Input
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="john@example.com"
              className="h-12 rounded-2xl border-slate-100 font-bold"
            />
          </div>
          <div className="flex flex-col gap-2">
            <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">
              {locale === "zh" ? "联系电话" : "PHONE NUMBER"}
            </label>
            <Input
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              placeholder="+86 123..."
              className="h-12 rounded-2xl border-slate-100 font-bold"
            />
          </div>
          <Button
            type="submit"
            variant="primary"
            className="h-14 rounded-[1.5rem] font-black uppercase tracking-widest mt-4 shadow-xl shadow-indigo-200"
            loading={isSubmitting}
          >
            {locale === "zh" ? "确认添加" : "CONFIRM & ADD"}
          </Button>
        </form>
      </Modal>
    </div>
  );
}

