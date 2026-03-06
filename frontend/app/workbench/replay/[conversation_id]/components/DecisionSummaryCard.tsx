import { Button } from "@/components/ui/button";
import { useLocale } from "@/components/locale-provider";
import {
  Badge,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  MonoKey,
  Pill,
  ProgressBar,
  SectionHeader,
} from "@/components/ui/primitives";
import type { SalesStage } from "@/types/contracts";

import { JsonViewer } from "./JsonViewer";
import type { DecisionSummaryCardProps } from "./types";

function toPercent(value: number | null | undefined): number | null {
  if (typeof value !== "number" || Number.isNaN(value)) return null;
  if (value >= 0 && value <= 1) return Math.round(value * 100);
  return Math.max(0, Math.min(100, Math.round(value)));
}

const salesStageBadgeClass: Record<SalesStage, string> = {
  cold: "border-zinc-300 bg-zinc-100 text-zinc-700 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-200",
  engaged: "border-sky-300 bg-sky-50 text-sky-700 dark:border-sky-700/50 dark:bg-sky-900/30 dark:text-sky-300",
  qualified:
    "border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700/50 dark:bg-indigo-900/30 dark:text-indigo-300",
  proposal:
    "border-orange-300 bg-orange-50 text-orange-700 dark:border-orange-700/50 dark:bg-orange-900/30 dark:text-orange-300",
  closing:
    "border-purple-300 bg-purple-50 text-purple-700 dark:border-purple-700/50 dark:bg-purple-900/30 dark:text-purple-300",
  won: "border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-700/50 dark:bg-emerald-900/30 dark:text-emerald-300",
  lost: "border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-700/50 dark:bg-rose-900/30 dark:text-rose-300",
};

function resolveSalesStage(stage: string | undefined): SalesStage {
  if (!stage) return "cold";
  const normalized = stage.toLowerCase() as SalesStage;
  return normalized in salesStageBadgeClass ? normalized : "cold";
}

function PercentBlock({ label, value }: { label: string; value: number | null }) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs text-zinc-600 dark:text-zinc-300">
        <span>{label}</span>
        <span className="font-medium">{value === null ? "-" : `${value}%`}</span>
      </div>
      <ProgressBar value={value ?? 0} />
    </div>
  );
}

export function DecisionSummaryCard({
  decision,
  replaying,
  canReplay,
  onReplay,
  replayNote,
  sideEffectsBlocked,
  diffFields,
  stageChanged,
  stageChangeLabel,
}: DecisionSummaryCardProps) {
  const { locale } = useLocale();
  const text =
    locale === "zh"
      ? {
          title: "????",
          replay: "????",
          replaying: "???...",
          salesStage: "????",
          stage: "??",
          intent: "??",
          leadScore: "????",
          confidence: "???",
          winProbability: "????",
          action: "????? / CTA",
          risks: "????",
          noRisks: "???",
          scoreBreakdown: "????",
          noBreakdown: "????",
          diff: "????",
          changed: "?????",
          none: "?",
          raw: "??????",
        }
      : {
          title: "Decision Summary",
          replay: "Replay This Turn",
          replaying: "Replaying...",
          salesStage: "Sales Stage",
          stage: "Stage",
          intent: "Intent",
          leadScore: "Lead Score",
          confidence: "Confidence",
          winProbability: "Win Probability",
          action: "Next Action / CTA",
          risks: "Risk Flags",
          noRisks: "No risks",
          scoreBreakdown: "Score Breakdown",
          noBreakdown: "No breakdown",
          diff: "Diff Summary",
          changed: "Changed fields",
          none: "none",
          raw: "View Raw JSON",
        };
  const confidence = toPercent(decision?.confidence);
  const winProbability = toPercent(decision?.win_probability);
  const leadScore = toPercent(decision?.lead_score);
  const salesStage = resolveSalesStage(decision?.sales_stage);
  const risks = decision?.risk_flags ?? [];
  const cta = decision?.cta?.label ?? decision?.next_action ?? "-";
  const playbook = decision?._meta?.playbook;
  const scoreBreakdown = decision?._meta?.score_breakdown;
  const scoreItems = scoreBreakdown?.items ?? [];

  return (
    <Card>
      <CardHeader>
        <SectionHeader
          title={text.title}
          rightSlot={
            <Button type="button" onClick={onReplay} disabled={!canReplay || replaying}>
              {replaying ? text.replaying : text.replay}
            </Button>
          }
        />
      </CardHeader>
      <CardBody>
        {replayNote ? <Pill variant="warn">{replayNote}</Pill> : null}
        {sideEffectsBlocked !== undefined ? (
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            side_effects_blocked={String(sideEffectsBlocked)}
          </p>
        ) : null}

        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-2 rounded-xl border p-3 dark:border-zinc-700">
            <CardTitle className="text-xs text-zinc-500 dark:text-zinc-400">{text.salesStage}</CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              <Badge className={salesStageBadgeClass[salesStage]}>{salesStage}</Badge>
              {stageChanged ? (
                <Pill variant="warn">{stageChangeLabel ?? (locale === "zh" ? "?????" : "Stage Changed")}</Pill>
              ) : null}
            </div>
          </div>
          <div className="space-y-2 rounded-xl border p-3 dark:border-zinc-700">
            <CardTitle className="text-xs text-zinc-500 dark:text-zinc-400">{text.stage}</CardTitle>
            <Badge variant="neutral">{decision?.stage ?? "-"}</Badge>
          </div>
          <div className="space-y-2 rounded-xl border p-3 dark:border-zinc-700">
            <CardTitle className="text-xs text-zinc-500 dark:text-zinc-400">{text.intent}</CardTitle>
            <Badge variant="info">{decision?.intent ?? "-"}</Badge>
          </div>
          <div className="space-y-1 rounded-xl border p-3 dark:border-zinc-700">
            <CardTitle className="text-xs text-zinc-500 dark:text-zinc-400">{text.leadScore}</CardTitle>
            <div className="flex items-center justify-between text-xs text-zinc-600 dark:text-zinc-300">
              <span>score</span>
              <span className="font-medium">{leadScore === null ? "0%" : `${leadScore}%`}</span>
            </div>
            <ProgressBar value={leadScore ?? 0} />
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <PercentBlock label={text.confidence} value={confidence} />
          <PercentBlock label={text.winProbability} value={winProbability} />
        </div>

        <div className="rounded-xl border p-3 dark:border-zinc-700">
          <CardTitle className="text-xs text-zinc-500 dark:text-zinc-400">{text.action}</CardTitle>
          <p className="mt-1 text-sm font-medium text-zinc-900 dark:text-zinc-100">{cta}</p>
        </div>

        <div className="rounded-xl border p-3 dark:border-zinc-700">
          <CardTitle className="text-xs text-zinc-500 dark:text-zinc-400">{text.risks}</CardTitle>
          <div className="mt-2 flex flex-wrap gap-2">
            {risks.length === 0 ? <Badge variant="neutral">{text.noRisks}</Badge> : null}
            {risks.map((risk) => (
              <Badge key={risk} variant="warn">
                {risk}
              </Badge>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-2 text-xs text-zinc-600 dark:text-zinc-300">
          <span>schema_version: {decision?.schema_version ?? "-"}</span>
          <Badge variant="neutral">provider: {decision?._meta?.provider ?? "-"}</Badge>
          <Badge variant="neutral">model: {decision?._meta?.model_used ?? "-"}</Badge>
          <Badge variant="neutral">fallback_model: {decision?._meta?.fallback_model ?? "-"}</Badge>
          <Badge variant="neutral">stream: {decision?._meta?.stream_strategy ?? "-"}</Badge>
          <Badge variant="neutral">retrieval.requested: {decision?._meta?.retrieval?.requested_provider ?? "-"} / {decision?._meta?.retrieval?.requested_model ?? "-"}</Badge>
          <Badge variant="neutral">retrieval.actual: {decision?._meta?.retrieval?.query_provider ?? "-"} -&gt; {decision?._meta?.retrieval?.ranking_provider ?? "-"}</Badge>
          <Badge variant="neutral">retrieval.strategy: {decision?._meta?.retrieval?.strategy ?? "-"}</Badge>
          <Badge variant="neutral">
            playbook: {playbook?.playbook_id ? `#${playbook.playbook_id}` : "-"} / v{playbook?.version ?? "-"}
          </Badge>
          <Badge variant="neutral">stage_label: {playbook?.stage_label ?? "-"}</Badge>
        </div>
        {decision?._meta?.fallback_reason ? (
          <div className="flex flex-wrap gap-2 text-xs">
            <Badge variant="warn">fallback_reason: {decision._meta.fallback_reason}</Badge>
          </div>
        ) : null}
        {decision?._meta?.retrieval?.fallback_reason ? (
          <div className="flex flex-wrap gap-2 text-xs">
            <Badge variant="warn">retrieval_fallback: {decision._meta.retrieval.fallback_reason}</Badge>
          </div>
        ) : null}
        {decision?._meta?.agent_models ? (
          <div className="flex flex-wrap gap-2 text-xs">
            {Object.entries(decision._meta.agent_models).map(([agent, model]) => (
              <Badge key={agent} variant="neutral">
                {agent}:{model}
              </Badge>
            ))}
          </div>
        ) : null}
        {decision?._meta?.agent_model_fallbacks ? (
          <div className="flex flex-wrap gap-2 text-xs">
            {Object.entries(decision._meta.agent_model_fallbacks).map(([agent, model]) => (
              <Badge key={`${agent}-fallback`} variant="neutral">
                {agent}.fallback:{model}
              </Badge>
            ))}
          </div>
        ) : null}

        <div className="rounded-xl border p-3 dark:border-zinc-700">
          <CardTitle className="text-xs text-zinc-500 dark:text-zinc-400">{text.scoreBreakdown}</CardTitle>
          {scoreItems.length === 0 ? (
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{text.noBreakdown}</p>
          ) : (
            <div className="mt-2 space-y-1 text-xs text-zinc-700 dark:text-zinc-200">
              {scoreItems.map((item, index) => (
                <p key={`${item.key ?? "item"}-${index}`}>
                  {item.key ?? "-"} | applied={String(item.applied)} | delta={String(item.delta ?? 0)}
                </p>
              ))}
              <p className="font-medium">
                final_score={String(scoreBreakdown?.final_score ?? decision?.lead_score ?? 0)}
              </p>
            </div>
          )}
        </div>

        <div className="rounded-xl border bg-zinc-50/70 p-3 dark:border-zinc-700 dark:bg-zinc-900/40">
          <CardTitle className="text-xs text-zinc-500 dark:text-zinc-400">{text.diff}</CardTitle>
          <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">{text.changed}: {diffFields.length}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {diffFields.length > 0 ? (
              diffFields.map((field) => <MonoKey key={field}>{field}</MonoKey>)
            ) : (
              <MonoKey>{text.none}</MonoKey>
            )}
          </div>
        </div>

        <JsonViewer title={text.raw} data={decision ?? {}} />
      </CardBody>
    </Card>
  );
}
