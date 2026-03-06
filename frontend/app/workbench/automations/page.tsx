"use client";

import { useEffect, useState } from "react";
import { useLocale } from "@/components/locale-provider";
import { Button } from "@/components/ui/button";
import { getAutomationRules, getAutomationTasks, patchTaskStatus } from "@/lib/api";
import { useAdminToken } from "@/lib/use-admin-token";
import { cn } from "@/lib/utils";

type AutomationRule = {
  id: string;
  name: string;
  condition: string;
  action: string;
};

type AutomationTask = {
  id: number;
  lead_id: number;
  title: string;
  status: "pending" | "completed" | "cancelled";
  due_at: string | null;
  created_at: string;
};

import { Activity, Bell, CheckCircle2, Play, Plus, Search, Timer, Zap } from "lucide-react";

export default function AutomationsPage() {
  const { token, loading } = useAdminToken();
  const { locale } = useLocale();
  const text = locale === "zh"
    ? {
      title: "自动化工作流",
      subtitle: "配置基于事件的自动执行策略，提升销售全链路转化效率。",
      rules: "自动执行规则",
      tasks: "触发执行历史",
      ifLabel: "触发条件",
      thenLabel: "执行动作",
      complete: "已处理",
      cancel: "忽略",
      loading: "同步工作流中...",
      stats: {
        active: "活跃规则",
        executions: "累计执行",
        success: "成功率",
      },
      create: "新建自动化",
    }
    : {
      title: "Automations & Workflows",
      subtitle: "Configure event-based automation policies to drive sales conversion.",
      rules: "Automation Rules",
      tasks: "Execution History",
      ifLabel: "TRIGGER",
      thenLabel: "ACTION",
      complete: "Handled",
      cancel: "Dismiss",
      loading: "Syncing workflows...",
      stats: {
        active: "Active Rules",
        executions: "Total Executions",
        success: "Success Rate",
      },
      create: "New Automation",
    };

  const [rules, setRules] = useState<AutomationRule[]>([]);
  const [tasks, setTasks] = useState<AutomationTask[]>([]);
  const [mutatingId, setMutatingId] = useState<number | null>(null);

  const loadData = () => {
    if (!token) return;
    getAutomationRules(token)
      .then((rows) => setRules(rows as unknown as AutomationRule[]))
      .catch(() => setRules([]));
    getAutomationTasks(token)
      .then((rows) => setTasks(rows as unknown as AutomationTask[]))
      .catch(() => setTasks([]));
  };

  useEffect(() => {
    loadData();
  }, [token]);

  const updateTaskStatus = async (
    taskId: number,
    status: "pending" | "completed" | "cancelled"
  ) => {
    if (!token) return;
    setMutatingId(taskId);
    try {
      await patchTaskStatus(token, taskId, status);
      loadData();
    } finally {
      setMutatingId(null);
    }
  };

  if (loading) return <div className="p-6 animate-pulse text-muted-foreground">{text.loading}</div>;

  return (
    <div className="flex flex-col gap-8 p-2">
      <header className="flex flex-wrap items-end justify-between gap-6 px-1">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl font-black tracking-tight text-slate-900">{text.title}</h1>
          <p className="text-sm font-semibold text-slate-500">{text.subtitle}</p>
        </div>
        <Button variant="primary" className="h-12 px-6 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-black uppercase tracking-widest text-xs gap-3 shadow-lg shadow-indigo-100 border-none">
          <Plus className="size-4" />
          {text.create}
        </Button>
      </header>

      {/* Stats Quick View */}
      <div className="grid gap-6 md:grid-cols-3">
        {[
          { label: text.stats.active, value: rules.length, icon: Zap, color: "text-amber-500", bg: "bg-amber-50" },
          { label: text.stats.executions, value: tasks.length, icon: Activity, color: "text-indigo-500", bg: "bg-indigo-50" },
          { label: text.stats.success, value: "98.4%", icon: CheckCircle2, color: "text-emerald-500", bg: "bg-emerald-50" },
        ].map((stat) => (
          <div key={stat.label} className="panel border-none flex items-center gap-5 p-6 shadow-premium-hover translate-y-0 hover:-translate-y-1 transition-all">
            <div className={cn("flex size-14 items-center justify-center rounded-[1.25rem] shadow-sm", stat.bg)}>
              <stat.icon className={cn("size-7", stat.color)} />
            </div>
            <div>
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">{stat.label}</p>
              <p className="text-2xl font-black text-slate-900 tracking-tighter">{stat.value}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="grid gap-8 lg:grid-cols-[1fr_400px]">
        {/* Rules Section */}
        <div className="panel border-none">
          <h2 className="text-xl font-black tracking-tight text-slate-900 flex items-center gap-3 mb-8 pb-6 border-b border-slate-50">
            <Play className="size-5 text-indigo-500" />
            {text.rules}
          </h2>
          <div className="grid gap-6 md:grid-cols-2">
            {rules.map((rule) => (
              <div key={rule.id} className="group flex flex-col justify-between rounded-[2rem] border border-slate-50 bg-white p-6 transition-all hover:border-indigo-100 hover:shadow-premium">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <p className="text-lg font-black text-slate-900">{rule.name}</p>
                    <span className="text-[10px] font-black text-slate-300 uppercase">#{rule.id.slice(0, 8)}</span>
                  </div>
                  <div className="space-y-3">
                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-100/50">
                      <p className="text-[9px] font-black text-indigo-500 uppercase tracking-widest mb-1">{text.ifLabel}</p>
                      <p className="text-xs font-bold text-slate-700 line-clamp-2 leading-relaxed">{rule.condition}</p>
                    </div>
                    <div className="p-3 bg-indigo-50/30 rounded-xl border border-indigo-100/50">
                      <p className="text-[9px] font-black text-indigo-600 uppercase tracking-widest mb-1">{text.thenLabel}</p>
                      <p className="text-xs font-bold text-slate-800 line-clamp-2 leading-relaxed">{rule.action}</p>
                    </div>
                  </div>
                </div>
                <div className="mt-6 flex items-center justify-end">
                  <Button variant="ghost" size="sm" className="h-8 px-4 rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-slate-100">
                    Edit Strategy
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Task Execution History */}
        <div className="panel border-none bg-slate-50/30">
          <h2 className="text-xl font-black tracking-tight text-slate-900 flex items-center gap-3 mb-8 pb-6 border-b border-slate-100">
            <Timer className="size-5 text-slate-400" />
            {text.tasks}
          </h2>
          <div className="space-y-4">
            {tasks.map((task) => (
              <div key={task.id} className="group relative bg-white border border-slate-100 rounded-3xl p-5 shadow-sm hover:shadow-premium transition-all">
                <div className="flex flex-col gap-4">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <div className={cn(
                        "flex size-10 items-center justify-center rounded-xl",
                        task.status === "completed" ? "bg-emerald-50 text-emerald-600" : "bg-indigo-50 text-indigo-600"
                      )}>
                        {task.status === "completed" ? <CheckCircle2 className="size-5" /> : <Bell className="size-5" />}
                      </div>
                      <div>
                        <p className="text-sm font-black text-slate-900">{task.title}</p>
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-tighter">Lead #{task.lead_id}</p>
                      </div>
                    </div>
                    <span className={cn(
                      "rounded-lg px-2 py-1 text-[9px] font-black uppercase tracking-widest",
                      task.status === "completed" ? "bg-emerald-50 text-emerald-600" : "bg-amber-50 text-amber-600"
                    )}>
                      {task.status}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-4 pt-2 border-t border-slate-50">
                    <div className="text-[9px] font-black text-slate-300 uppercase tracking-widest">
                      {task.created_at.slice(0, 10)}
                    </div>
                    <div className="flex gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 px-3 rounded-lg text-[9px] font-black uppercase tracking-widest hover:bg-rose-50 hover:text-rose-600"
                        disabled={task.status !== "pending" || mutatingId === task.id}
                        onClick={() => updateTaskStatus(task.id, "cancelled")}
                      >
                        {text.cancel}
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        className="h-8 px-3 rounded-lg text-[9px] font-black uppercase tracking-widest bg-emerald-600 hover:bg-emerald-700 text-white border-none shadow-sm"
                        disabled={task.status !== "pending" || mutatingId === task.id}
                        onClick={() => updateTaskStatus(task.id, "completed")}
                      >
                        {text.complete}
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

