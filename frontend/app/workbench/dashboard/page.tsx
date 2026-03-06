"use client";

import {
  Activity,
  ArrowUpRight,
  BarChart3,
  MessageSquare,
  MousePointer2,
  TrendingUp,
  Users,
  PieChart as PieIcon,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { useLocale } from "@/components/locale-provider";
import { Card, CardBody, CardHeader, CardMetric, ProgressBar, SectionHeader } from "@/components/ui/primitives";
import { API_BASE, getDashboardKpis, getPredictionSummary, getSystemEvents } from "@/lib/api";
import { useAdminToken } from "@/lib/use-admin-token";

type PredictionSummary = {
  high_win_count: number;
  avg_win_probability: number;
  needs_distribution: Record<string, number>;
};

function asNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function asRecord(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const rows = value as Record<string, unknown>;
  const out: Record<string, number> = {};
  for (const [key, item] of Object.entries(rows)) {
    out[key] = asNumber(item);
  }
  return out;
}

const COLORS = ["#4f46e5", "#7c3aed", "#db2777", "#e11d48", "#d97706", "#059669"]; // More vibrant version of the palette

export default function DashboardPage() {
  const { token, loading } = useAdminToken();
  const { locale } = useLocale();

  const text = locale === "zh"
    ? {
      title: "数据可视化画布",
      subtitle: "多维业务指标交互监控，实时捕捉转化潜力与阻力。",
      leads: "累计导入线索",
      conversations: "对话总额",
      followups: "高优待跟进",
      conversion: "预期总转化率",
      funnel: "业务转化漏斗",
      funnelDesc: "实时同步业务漏斗最新状态与流转效率。",
      predictions: "AI 获客预测分析",
      highWin: "高潜力转化 (Prob > 80%)",
      avgWin: "全局平均成交概率",
      needs: "意图分布分布图",
      risk: "合规与系统异常侦测",
      rateLimited: "外部拦截统计",
      latestPath: "异常触达路径",
      noData: "等待指标录入",
    }
    : {
      title: "Visual Intelligence Canvas",
      subtitle: "Multi-dimensional interactive monitoring for real-time potential and barriers.",
      leads: "Total Leads",
      conversations: "Total Chats",
      followups: "Priority Follow-ups",
      conversion: "Conversion Rate",
      funnel: "Sales Conversion Funnel",
      funnelDesc: "Real-time sync of sales funnel status and efficiency.",
      predictions: "AI Predictive Analytics",
      highWin: "High-Potential (Win > 80%)",
      avgWin: "Avg. Win Probability",
      needs: "Intent Distribution Map",
      risk: "Compliance & System Anomalies",
      rateLimited: "Intercept Stats",
      latestPath: "Abnormal Entry Path",
      noData: "Waiting for data",
    };

  const [kpis, setKpis] = useState<Record<string, number> | null>(null);
  const [funnel, setFunnel] = useState<Record<string, number> | null>(null);
  const [predictions, setPredictions] = useState<PredictionSummary | null>(null);
  const [rateLimited, setRateLimited] = useState<Array<Record<string, unknown>>>([]);

  useEffect(() => {
    if (!token) return;

    getDashboardKpis(token).then(setKpis).catch(() => setKpis(null));
    getPredictionSummary(token)
      .then((data) => setPredictions(data as unknown as PredictionSummary))
      .catch(() => setPredictions(null));
    getSystemEvents(token, { eventType: "rate_limited", limit: 100 }).then(setRateLimited).catch(() => setRateLimited([]));

    fetch(`${API_BASE}/api/dashboard/funnel`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store"
    })
      .then((res) => res.json())
      .then((data) => setFunnel(asRecord(data)))
      .catch(() => setFunnel(null));
  }, [token]);

  const funnelChartData = useMemo(() => {
    return Object.entries(funnel ?? {}).map(([name, value]) => ({ name, value }));
  }, [funnel]);

  const pieData = useMemo(() => {
    const entries = Object.entries(predictions?.needs_distribution ?? {});
    return entries
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name, value]) => ({ name, value }));
  }, [predictions]);

  const latestRateLimitedPath = useMemo(() => {
    if (rateLimited.length === 0) return text.noData;
    const latest = rateLimited
      .slice()
      .sort((left, right) => Date.parse(String(right.created_at ?? "")) - Date.parse(String(left.created_at ?? "")))[0];
    const payload = latest?.payload;
    if (!payload || typeof payload !== "object") return text.noData;
    return String((payload as Record<string, unknown>).path ?? text.noData);
  }, [rateLimited, text.noData]);

  const stats = [
    { label: text.leads, value: kpis?.leads ?? 0, icon: Users, color: "text-blue-600", bg: "bg-blue-100" },
    { label: text.conversations, value: kpis?.conversations ?? 0, icon: MessageSquare, color: "text-indigo-600", bg: "bg-indigo-100" },
    { label: text.followups, value: kpis?.pending_followups ?? 0, icon: TrendingUp, color: "text-violet-600", bg: "bg-violet-100" },
    { label: text.conversion, value: `${(kpis?.conversion_rate ?? 0).toFixed(1)}%`, icon: ArrowUpRight, color: "text-emerald-600", bg: "bg-emerald-100" },
  ];

  if (loading) return <div className="animate-pulse p-6 bg-secondary/20 h-screen rounded-2xl m-2" />;

  return (
    <div className="flex flex-col gap-8 p-2">
      <header className="flex flex-col gap-1 px-1">
        <h1 className="text-4xl font-black tracking-tighter text-foreground">{text.title}</h1>
        <p className="text-muted-foreground font-medium">{text.subtitle}</p>
      </header>

      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
        {stats.map((item) => (
          <div key={item.label} className="panel group flex items-center justify-between !p-6 border-none shadow-lg hover:shadow-2xl transition-all">
            <div className="space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-slate-500">{item.label}</p>
              <p className="text-4xl font-black tracking-tighter text-slate-900">{item.value}</p>
            </div>
            <div className={`rounded-2xl ${item.bg} p-4 transition-all duration-500 group-hover:rotate-12 group-hover:scale-110 ${item.color}`}>
              <item.icon className="size-6" />
            </div>
          </div>
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <div className="panel flex flex-col gap-8 !p-8 border-none shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
          <div className="flex items-center justify-between">
            <div className="space-y-1">
              <h3 className="text-xl font-black tracking-tight">{text.funnel}</h3>
              <p className="text-sm text-muted-foreground">{text.funnelDesc}</p>
            </div>
            <div className="size-10 rounded-full bg-secondary/50 flex items-center justify-center">
              <BarChart3 className="size-5 text-muted-foreground/50" />
            </div>
          </div>

          <div className="h-[300px] w-full">
            {funnelChartData.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-muted-foreground/30">
                <Activity className="mb-2 size-8 animate-pulse" />
                <p className="text-xs font-black uppercase tracking-widest">{text.noData}</p>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={funnelChartData} layout="vertical" margin={{ left: 20, right: 40 }}>
                  <XAxis type="number" hide />
                  <YAxis
                    dataKey="name"
                    type="category"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fontWeight: 800, fill: '#334155' }}
                    width={100}
                  />
                  <Tooltip
                    cursor={{ fill: 'transparent' }}
                    content={({ active, payload }) => {
                      if (active && payload && payload.length) {
                        return (
                          <div className="bg-white/90 backdrop-blur-md border border-border p-3 rounded-xl shadow-xl">
                            <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">{payload[0].payload.name}</p>
                            <p className="text-lg font-black text-foreground">{payload[0].value}</p>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Bar dataKey="value" radius={[0, 8, 8, 0]} barSize={32}>
                    {funnelChartData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} fillOpacity={0.8} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="panel flex flex-col gap-8 !p-8 border-none shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
          <div className="flex items-center justify-between">
            <div className="space-y-1">
              <h3 className="text-xl font-black tracking-tight">{text.predictions}</h3>
              <p className="text-sm text-muted-foreground">{text.avgWin}: <strong className="text-foreground">{((predictions?.avg_win_probability ?? 0) * 100).toFixed(1)}%</strong></p>
            </div>
            <div className="size-10 rounded-full bg-secondary/50 flex items-center justify-center">
              <PieIcon className="size-5 text-muted-foreground/50" />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-center">
            <div className="h-[240px]">
              {pieData.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center text-muted-foreground/30">
                  <p className="text-[10px] font-black uppercase tracking-widest">{text.noData}</p>
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pieData}
                      cx="50%"
                      cy="50%"
                      innerRadius={60}
                      outerRadius={80}
                      paddingAngle={5}
                      dataKey="value"
                    >
                      {pieData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      content={({ active, payload }) => {
                        if (active && payload && payload.length) {
                          return (
                            <div className="bg-white/90 backdrop-blur-md border border-border p-3 rounded-xl shadow-xl">
                              <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">{payload[0].name}</p>
                              <p className="text-lg font-black text-foreground">{payload[0].value}</p>
                            </div>
                          );
                        }
                        return null;
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </div>

            <div className="space-y-6">
              <div className="rounded-[2rem] border-none bg-indigo-600 p-8 flex flex-col gap-2 relative overflow-hidden shadow-xl shadow-indigo-600/20">
                <p className="text-[10px] font-black uppercase tracking-widest text-indigo-100/60">{text.highWin}</p>
                <div className="flex items-baseline gap-2">
                  <p className="text-6xl font-black text-white tracking-tighter">{predictions?.high_win_count ?? 0}</p>
                  <span className="text-xs font-bold text-indigo-200">leads</span>
                </div>
                <Users className="absolute -bottom-6 -right-6 size-32 text-white/10 -rotate-12 px-2" />
              </div>

              <div className="space-y-4">
                <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/40">{text.needs}</p>
                <div className="grid grid-cols-2 gap-3">
                  {pieData.map((row, index) => (
                    <div key={row.name} className="flex items-center gap-2">
                      <div className="size-2 rounded-full" style={{ backgroundColor: COLORS[index % COLORS.length] }} />
                      <span className="text-xs font-bold text-slate-600 truncate">{row.name}</span>
                      <span className="text-[10px] font-mono text-slate-400 ml-auto">{row.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="panel flex flex-col gap-6 !p-8 border-none shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
        <div className="flex items-center justify-between">
          <div className="space-y-1">
            <h3 className="text-xl font-black tracking-tight">{text.risk}</h3>
            <p className="text-sm text-muted-foreground">{text.rateLimited}: <strong className="text-destructive">{rateLimited.length}</strong></p>
          </div>
          <div className="size-10 rounded-full bg-destructive/10 flex items-center justify-center">
            <Activity className="size-5 text-destructive" />
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/40">{text.latestPath}</p>
          <div className="flex items-center gap-3 rounded-2xl border border-destructive/10 bg-destructive/5 p-5 text-sm font-mono text-destructive dark:bg-destructive/10 overflow-hidden text-ellipsis">
            <MousePointer2 className="size-4 shrink-0" />
            <span className="truncate">{latestRateLimitedPath}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

