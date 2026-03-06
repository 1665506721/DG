import Link from "next/link";

import { useLocale } from "@/components/locale-provider";
import { cn } from "@/lib/utils";
import {
  Badge,
  Card,
  CardBody,
  CardHeader,
  ProgressBar,
  SectionHeader,
} from "@/components/ui/primitives";
import type { SalesStage } from "@/types/contracts";

import type { ConversationCardViewModel } from "./types";

type ConversationCardProps = {
  item: ConversationCardViewModel;
  active: boolean;
  onSelect: (id: number) => void;
};

function toPercent(value: number | null | undefined): number | null {
  if (typeof value !== "number" || Number.isNaN(value)) return null;
  if (value >= 0 && value <= 1) return Math.round(value * 100);
  return Math.max(0, Math.min(100, Math.round(value)));
}

const salesStageBadgeClass: Record<SalesStage, string> = {
  cold: "border-slate-200 bg-slate-50 text-slate-500 font-black",
  engaged: "border-sky-100 bg-sky-50 text-sky-600 font-black",
  qualified: "border-indigo-100 bg-indigo-50 text-indigo-600 font-black",
  proposal: "border-amber-100 bg-amber-50 text-amber-600 font-black",
  closing: "border-purple-100 bg-purple-50 text-purple-600 font-black",
  won: "border-emerald-100 bg-emerald-50 text-emerald-700 font-black",
  lost: "border-rose-100 bg-rose-50 text-rose-600 font-black",
};

function resolveSalesStage(stage: string | undefined): SalesStage {
  if (!stage) return "cold";
  const normalized = stage.toLowerCase() as SalesStage;
  return normalized in salesStageBadgeClass ? normalized : "cold";
}

function actionToneToVariant(tone: "neutral" | "success" | "warn") {
  if (tone === "success") return "success";
  if (tone === "warn") return "warn";
  return "neutral";
}

function TwoLineText({ label, value, user = false }: { label: string; value: string; user?: boolean }) {
  return (
    <div className="rounded-xl border border-slate-50 bg-slate-50/30 p-2.5 text-[11px] font-semibold leading-relaxed">
      <p className={cn("font-black uppercase tracking-widest text-[9px] mb-0.5", user ? "text-indigo-500" : "text-slate-600")}>
        {label}
      </p>
      <p
        className="overflow-hidden text-slate-700"
        style={{
          display: "-webkit-box",
          WebkitLineClamp: 2,
          WebkitBoxOrient: "vertical",
        }}
      >
        {value}
      </p>
    </div>
  );
}

export function ConversationCard({ item, active, onSelect }: ConversationCardProps) {
  const { locale } = useLocale();
  const text =
    locale === "zh"
      ? {
        replay: "回放 REPLAY",
        decisionSummary: "决策摘要",
        latestAction: "最新动作",
        noDecision: "暂无决策",
        leadScore: "活跃评分",
        confidence: "置信度",
        winProbability: "转化概率",
      }
      : {
        replay: "REPLAY",
        decisionSummary: "Decision Summary",
        latestAction: "Latest Action",
        noDecision: "No decision yet",
        leadScore: "Lead Score",
        confidence: "Confidence",
        winProbability: "Win Probability",
      };
  const confidence = toPercent(item.decision?.confidence);
  const winProbability = toPercent(item.decision?.win_probability);
  const leadScore = toPercent(item.decision?.lead_score);
  const salesStage = resolveSalesStage(item.decision?.sales_stage);
  const isMeetingFromCache = item.latestAction.source === "meeting_cache" && Boolean(item.latestAction.meeting);
  const meetingDetailLines = item.latestAction.detail
    .split("|")
    .map((line) => line.trim())
    .filter(Boolean);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect(item.id)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect(item.id);
        }
      }}
      className="w-full text-left"
    >
      <Card
        className={cn(
          "transition-all border-none",
          active
            ? "bg-white shadow-premium ring-2 ring-indigo-500/20"
            : "bg-white/60 hover:bg-white hover:shadow-premium-hover opacity-80 hover:opacity-100"
        )}
      >
        <CardHeader className="items-start">
          <div className="flex-1">
            <p className="text-sm font-black text-slate-900 tracking-tight">{item.title}</p>
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-600 mt-1">
              Lead #{item.leadId} • {item.subtitle} • {item.updatedAtLabel}
            </p>
          </div>
          <Link
            href={`/workbench/replay/${item.id}`}
            onClick={(event) => event.stopPropagation()}
            className="rounded-xl border border-indigo-50 bg-indigo-50 px-3 py-1.5 text-[10px] font-black text-indigo-600 hover:bg-indigo-600 hover:text-white transition-all shadow-sm"
          >
            {text.replay}
          </Link>
        </CardHeader>

        <CardBody className="pt-0">
          <div className="space-y-2 mb-4">
            <TwoLineText label="USER" value={item.userPreview} user />
            <TwoLineText label="AGENT" value={item.assistantPreview} />
          </div>

          <div className="grid gap-4">
            <div className="space-y-3 rounded-2xl border border-slate-50 bg-slate-50/20 p-4">
              <SectionHeader title={text.decisionSummary} className="text-[10px] font-black uppercase tracking-widest text-slate-600" />
              {item.decision ? (
                <>
                  <div className="flex flex-wrap gap-2">
                    <Badge className={cn("px-2 py-0.5 text-[9px] border", salesStageBadgeClass[salesStage])}>{salesStage}</Badge>
                    <Badge variant="neutral" className="px-2 py-0.5 text-[9px] bg-white border-slate-50 text-slate-500 font-black">{item.decision.stage}</Badge>
                    <Badge variant="info" className="px-2 py-0.5 text-[9px] bg-blue-50 text-blue-600 border-none font-black">{item.decision.intent}</Badge>
                  </div>
                  <div className="space-y-1.5 mt-2">
                    <div className="flex items-center justify-between">
                      <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                        {text.leadScore}
                      </p>
                      <span className="text-xs font-black text-slate-900">{leadScore === null ? "0%" : `${leadScore}%`}</span>
                    </div>
                    <ProgressBar value={leadScore ?? 0} />
                  </div>
                </>
              ) : (
                <p className="text-[10px] font-black text-slate-500 italic uppercase tracking-widest text-center py-2">{text.noDecision}</p>
              )}
            </div>

            <div className="space-y-3 rounded-2xl border border-slate-50 bg-slate-50/20 p-4">
              <SectionHeader title={text.latestAction} className="text-[10px] font-black uppercase tracking-widest text-slate-600" />
              <Badge variant={actionToneToVariant(item.latestAction.tone)} className="text-[9px] px-3 font-black uppercase tracking-widest">{item.latestAction.title}</Badge>
              {isMeetingFromCache ? (
                <div className="space-y-1 text-[11px] font-semibold text-slate-600">
                  {meetingDetailLines.map((line) => (
                    <p key={line} className="truncate">{line}</p>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] font-semibold text-slate-600 italic truncate">{item.latestAction.detail}</p>
              )}
            </div>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
