"use client";

import { motion } from "framer-motion";
import {
    CheckCircle2,
    ChevronRight,
    MessageSquare,
    Target,
    ShieldCheck,
    Handshake,
    Zap,
    Info,
    Clock,
    ArrowRight,
    Sparkles,
    Activity
} from "lucide-react";
import { useState } from "react";
import { useLocale } from "@/components/locale-provider";
import { Badge, Card, CardBody, CardHeader, CardTitle } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

interface SOPStep {
    id: string;
    icon: any;
    title: Record<string, string>;
    description: Record<string, string>;
    triggers: Record<string, string[]>;
    color: string;
}

const steps: SOPStep[] = [
    {
        id: "opening",
        icon: MessageSquare,
        title: { zh: "需求开场", en: "Opening" },
        description: { zh: "建立信任，确认用户核心痛点与咨询意图。", en: "Build trust and identify core pain points." },
        triggers: {
            zh: ["主动问候", "确认行业", "分析痛点"],
            en: ["Proactive Greeting", "Identify Industry", "Analyze Pain Points"]
        },
        color: "indigo"
    },
    {
        id: "qualification",
        icon: Target,
        title: { zh: "线索评估", en: "Qualification" },
        description: { zh: "通过多轮对话确定线索质量分与购买意图。", en: "Qualify leads and purchase intent through chat." },
        triggers: {
            zh: ["意图识别", "线索打分", "需求分类"],
            en: ["Intent Recognition", "Lead Scoring", "Demand Taxonomy"]
        },
        color: "blue"
    },
    {
        id: "solution",
        icon: Zap,
        title: { zh: "方案呈报", en: "Solution" },
        description: { zh: "针对用户痛点提供最匹配的产品解决方案。", en: "Present product solutions tailored to pain points." },
        triggers: {
            zh: ["RAG 检索", "产品对比", "案例展示"],
            en: ["RAG Retrieval", "Product Comparison", "Case Study"]
        },
        color: "amber"
    },
    {
        id: "objection",
        icon: ShieldCheck,
        title: { zh: "异议处理", en: "Objections" },
        description: { zh: "针对价格、竞品、信任度问题进行专业解答。", en: "Handle concerns regarding price or competitors." },
        triggers: {
            zh: ["QA 库检索", "风险侦测", "安抚策略"],
            en: ["QA Lookup", "Risk Detection", "Pacification"]
        },
        color: "rose"
    },
    {
        id: "closing",
        icon: Handshake,
        title: { zh: "临门一脚", en: "Closing" },
        description: { zh: "促成预约会议或直接留资转化。", en: "Drive conversion to meeting or sign-up." },
        triggers: {
            zh: ["预约会议", "留资引导", "转人工接管"],
            en: ["Book Meeting", "Lead Capture", "Human Handoff"]
        },
        color: "emerald"
    }
];

export default function SOPPage() {
    const { locale } = useLocale();
    const [activeStep, setActiveStep] = useState<string | null>("opening");
    const [isSaving, setIsSaving] = useState(false);

    const t = locale === "zh" ? {
        title: "SOP 流程配置",
        subtitle: "定义 AI 销售的标准化沟通逻辑与转化引擎。",
        save: "保存配置",
        saving: "保存中...",
        preview: "流程流转预览",
        triggers: "触发机制",
        description: "阶段描述",
        success: "SOP 配置已生效",
    } : {
        title: "SOP Configuration",
        subtitle: "Define standardized AI sales logic and conversion engine.",
        save: "Save Config",
        saving: "Saving...",
        preview: "Flow Preview",
        triggers: "Triggers",
        description: "Description",
        success: "SOP configuration active",
    };

    const handleSave = () => {
        setIsSaving(true);
        setTimeout(() => {
            setIsSaving(false);
            toast.success(t.success);
        }, 1500);
    };

    const activeData = steps.find(s => s.id === activeStep) || steps[0];

    return (
        <div className="flex flex-col gap-8 p-2">
            <header className="flex flex-wrap items-end justify-between gap-6 px-1">
                <div className="flex flex-col gap-1">
                    <h1 className="text-3xl font-bold tracking-tight text-foreground">{t.title}</h1>
                    <p className="text-muted-foreground">{t.subtitle}</p>
                </div>
                <Button
                    onClick={handleSave}
                    loading={isSaving}
                    className="rounded-xl shadow-lg shadow-indigo-500/10"
                >
                    {isSaving ? t.saving : t.save}
                </Button>
            </header>

            {/* Visual Flow Pipeline */}
            <div className="relative flex flex-wrap lg:flex-nowrap items-center justify-between gap-1 p-4 bg-white rounded-[2rem] border border-border shadow-sm overflow-hidden">
                {steps.map((step, idx) => (
                    <div key={step.id} className="flex-1 flex items-center group">
                        <button
                            onClick={() => setActiveStep(step.id)}
                            className={`relative flex flex-col items-center gap-3 p-4 rounded-2xl transition-all duration-500 w-full ${activeStep === step.id
                                ? "bg-secondary/40 shadow-inner translate-y-[-4px]"
                                : "hover:bg-secondary/20"
                                }`}
                        >
                            <div className={`size-12 rounded-xl flex items-center justify-center transition-all duration-500 ${activeStep === step.id
                                ? `bg-${step.color}-500 text-white shadow-lg shadow-${step.color}-500/40`
                                : `bg-${step.color}-50 text-${step.color}-500 group-hover:bg-${step.color}-100`
                                }`}>
                                <step.icon className="size-6" />
                            </div>
                            <div className="text-center">
                                <p className={`text-xs font-black uppercase tracking-widest ${activeStep === step.id ? "text-foreground" : "text-muted-foreground"}`}>
                                    {step.title[locale]}
                                </p>
                            </div>

                            {activeStep === step.id && (
                                <motion.div
                                    layoutId="indicator"
                                    className={`absolute -bottom-4 w-1 h-1 rounded-full bg-${step.color}-500 shadow-[0_0_10px_rgba(var(--color-${step.color}-500),0.5)]`}
                                />
                            )}
                        </button>

                        {idx < steps.length - 1 && (
                            <div className="hidden lg:flex items-center text-border mx-[-8px]">
                                <ChevronRight className="size-5" />
                            </div>
                        )}
                    </div>
                ))}

                {/* Decorative background glow */}
                <div className="absolute top-0 left-0 w-full h-full opacity-[0.03] pointer-events-none">
                    <div className="absolute top-[-50%] left-[-10%] w-[40%] h-[200%] bg-indigo-500 blur-[120px] rounded-full rotate-12" />
                    <div className="absolute bottom-[-50%] right-[-10%] w-[40%] h-[200%] bg-amber-500 blur-[120px] rounded-full -rotate-12" />
                </div>
            </div>

            <div className="grid gap-8 lg:grid-cols-2">
                {/* Detail Panel */}
                <motion.div
                    key={activeStep}
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.4 }}
                >
                    <Card className="!p-8 h-full border-none shadow-xl bg-white relative overflow-hidden">
                        <div className="relative z-10 flex flex-col gap-8">
                            <div className="flex items-center gap-4">
                                <div className={`size-14 rounded-2xl bg-${activeData.color}-100 text-${activeData.color}-600 flex items-center justify-center shadow-sm`}>
                                    <activeData.icon className="size-7" />
                                </div>
                                <div>
                                    <h3 className="text-2xl font-black text-foreground">{activeData.title[locale]}</h3>
                                    <Badge variant="neutral" className="mt-1">PHASE-0{steps.indexOf(activeData) + 1}</Badge>
                                </div>
                            </div>

                            <div className="space-y-3">
                                <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/50 flex items-center gap-2">
                                    <Info className="size-3" />
                                    {t.description}
                                </p>
                                <p className="text-lg leading-relaxed text-slate-900 font-bold">
                                    {activeData.description[locale]}
                                </p>
                            </div>

                            <div className="space-y-4">
                                <p className="text-[10px] font-black uppercase tracking-widest text-indigo-500/60 flex items-center gap-2">
                                    <Zap className="size-3" />
                                    {t.triggers}
                                </p>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    {activeData.triggers[locale].map((trigger, idx) => (
                                        <div
                                            key={idx}
                                            className="group flex items-center justify-between p-4 rounded-xl bg-indigo-50/30 border border-indigo-100/50 hover:bg-indigo-50 transition-colors"
                                        >
                                            <span className="text-sm font-bold text-slate-900">{trigger}</span>
                                            <CheckCircle2 className="size-4 text-indigo-600 opacity-0 group-hover:opacity-100 transition-opacity" />
                                        </div>
                                    ))}
                                </div>
                            </div>

                            <div className="pt-6 border-t border-border mt-auto">
                                <div className="flex items-center justify-between text-xs text-muted-foreground">
                                    <div className="flex items-center gap-2">
                                        <Clock className="size-3" />
                                        <span>Last edited: 2 hours ago</span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <span>Status:</span>
                                        <span className="text-emerald-500 font-bold uppercase">Active</span>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Subtle background icon */}
                        <activeData.icon className={`absolute -bottom-10 -right-10 size-48 text-${activeData.color}-500 opacity-[0.03] rotate-12`} />
                    </Card>
                </motion.div>

                {/* Flow Preview Terminal */}
                <Card className="!p-8 bg-slate-900 border-none shadow-2xl relative overflow-hidden">
                    <div className="flex items-center justify-between mb-8">
                        <div className="flex items-center gap-2">
                            <div className="flex gap-1.5">
                                <div className="size-2.5 rounded-full bg-rose-500" />
                                <div className="size-2.5 rounded-full bg-amber-500" />
                                <div className="size-2.5 rounded-full bg-emerald-500" />
                            </div>
                            <span className="ml-2 text-[10px] font-black uppercase tracking-widest text-slate-500">{t.preview}</span>
                        </div>
                        <Sparkles className="size-4 text-indigo-400 animate-pulse" />
                    </div>

                    <div className="space-y-6 font-mono">
                        {steps.slice(0, steps.indexOf(activeData) + 1).map((s, i) => (
                            <motion.div
                                initial={{ opacity: 0, x: -10 }}
                                animate={{ opacity: 1, x: 0 }}
                                transition={{ delay: i * 0.1 }}
                                key={s.id}
                                className="flex gap-4 relative"
                            >
                                {i < steps.indexOf(activeData) && (
                                    <div className="absolute left-[11px] top-6 bottom-[-24px] w-px bg-slate-800" />
                                )}
                                <div className={`mt-1 size-[23px] rounded-full flex items-center justify-center shrink-0 border-2 ${i === steps.indexOf(activeData)
                                    ? `border-${s.color}-500 bg-slate-900 ring-4 ring-${s.color}-500/20`
                                    : "border-slate-800 bg-slate-800"
                                    }`}>
                                    {i < steps.indexOf(activeData) ? (
                                        <CheckCircle2 className="size-3 text-emerald-500" />
                                    ) : (
                                        <div className={`size-1.5 rounded-full bg-${s.color}-500 animate-pulse`} />
                                    )}
                                </div>
                                <div className="flex flex-col gap-1.5">
                                    <div className="flex items-center gap-2">
                                        <span className={`text-xs font-black uppercase tracking-tighter ${i === steps.indexOf(activeData) ? `text-${s.color}-400` : "text-slate-500"
                                            }`}>
                                            {s.title[locale]}
                                        </span>
                                        <span className="text-[9px] text-slate-600">09:4{i}:12</span>
                                    </div>
                                    <div className={`p-4 rounded-xl text-[11px] leading-relaxed max-w-sm ${i === steps.indexOf(activeData) ? "bg-slate-800/50 text-slate-300 border border-slate-700/50" : "text-slate-500"
                                        }`}>
                                        {i === 0 && (locale === "zh" ? "系统初始化成功，正在接入用户流..." : "System init success, hooking user stream...")}
                                        {i === 1 && (locale === "zh" ? "意图匹配完毕：[购买产品]，置信度 98%" : "Intent matched: [Product Purchase], conf 98%")}
                                        {i === 2 && (locale === "zh" ? "RAG 证据调取完毕：[Price_Plan_2024.pdf]" : "RAG evidence fetched: [Price_Plan_2024.pdf]")}
                                        {i === 3 && (locale === "zh" ? "风险识别：暂无竞争对手提及，信任值 +15" : "Risk check: No competitor mentioned, trust +15")}
                                        {i === 4 && (locale === "zh" ? "动作触发：[Book_Calendar_Invite]" : "Trigger active: [Book_Calendar_Invite]")}
                                    </div>
                                </div>
                            </motion.div>
                        ))}
                    </div>

                    <div className="absolute bottom-4 right-8">
                        <div className="flex items-center gap-2 text-[10px] text-emerald-500/50 font-black uppercase">
                            <Activity className="size-3 animate-pulse" />
                            Live Engine Ready
                        </div>
                    </div>
                </Card>
            </div>
        </div>
    );
}
