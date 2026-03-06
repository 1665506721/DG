"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { Card, Pill, Skeleton } from "@/components/ui/primitives";
import { useLocale } from "@/components/locale-provider";
import { getAuditLogs, getConversationDetail, replayConversationTurn } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useAdminToken } from "@/lib/use-admin-token";
import type { Decision } from "@/types/contracts";

import { DecisionSummaryCard } from "./components/DecisionSummaryCard";
import { EvidenceTimeline } from "./components/EvidenceTimeline";
import { TurnList } from "./components/TurnList";
import type {
  ConversationDetail,
  EventItem,
  GenericRecord,
  ReplayResponse,
  ReplayViewModel,
  RetrievalItem,
  ToolCallItem,
  TurnLog,
} from "./components/types";

function getChangedDecisionFields(before?: Decision | null, after?: Decision | null): string[] {
  if (!before || !after) return [];
  const keys = new Set<string>([...Object.keys(before), ...Object.keys(after)]);
  const changed: string[] = [];
  for (const key of keys) {
    const prev = JSON.stringify((before as unknown as Record<string, unknown>)[key]);
    const next = JSON.stringify((after as unknown as Record<string, unknown>)[key]);
    if (prev !== next) changed.push(key);
  }
  return changed;
}

function asRecord(value: unknown): GenericRecord | null {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as GenericRecord;
  }
  return null;
}

function asText(value: unknown, fallback = "-"): string {
  if (typeof value === "string" && value.trim().length > 0) return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return fallback;
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return null;
}

function toDisplayTime(value?: string | null): string {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function resolveSalesStage(decision?: Decision | null): string {
  const stage = decision?.sales_stage;
  return typeof stage === "string" && stage.trim().length > 0 ? stage : "cold";
}

function sortByAt<T extends { at?: string | null }>(items: T[]): T[] {
  return [...items].sort((left, right) => {
    const leftTime = left.at ? new Date(left.at).getTime() : Number.POSITIVE_INFINITY;
    const rightTime = right.at ? new Date(right.at).getTime() : Number.POSITIVE_INFINITY;
    if (leftTime === rightTime) return 0;
    return leftTime < rightTime ? -1 : 1;
  });
}

function ReplayPanelSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-[320px] w-full rounded-2xl" />
      <Skeleton className="h-[420px] w-full rounded-2xl" />
    </div>
  );
}

export default function ReplayPage() {
  const params = useParams<{ conversation_id: string }>();
  const conversationId = Number(params.conversation_id);
  const { token, loading } = useAdminToken();
  const { locale } = useLocale();
  const text =
    locale === "zh"
      ? {
          loading: "加载中...",
          invalid: "会话 ID 无效。",
          title: "回放",
          noTurn: "未选择轮次",
          dryRun: "Dry-run 回放（无副作用）",
          back: "返回会话",
        }
      : {
          loading: "Loading...",
          invalid: "Invalid conversation id.",
          title: "Replay",
          noTurn: "No turn selected",
          dryRun: "Dry-run Replay (no side effects)",
          back: "Back to Conversations",
        };

  const [turns, setTurns] = useState<TurnLog[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [replayResult, setReplayResult] = useState<ReplayResponse | null>(null);
  const [replaying, setReplaying] = useState(false);
  const [switching, setSwitching] = useState(false);
  const switchTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!token || !Number.isFinite(conversationId)) return;

    getAuditLogs(token, { conversationId, limit: 100 })
      .then((rows) => {
        const data = rows as unknown as TurnLog[];
        setTurns(data);
        setSelectedId(data.length > 0 ? data[0].id : null);
        setReplayResult(null);
      })
      .catch(() => setTurns([]));

    getConversationDetail(token, conversationId)
      .then((data) => setDetail(data as unknown as ConversationDetail))
      .catch(() => setDetail(null));
  }, [token, conversationId]);

  useEffect(() => {
    return () => {
      if (switchTimerRef.current !== null) {
        window.clearTimeout(switchTimerRef.current);
      }
    };
  }, []);

  const selectedTurn = useMemo(
    () => turns.find((item) => item.id === selectedId) ?? null,
    [turns, selectedId]
  );
  const previousAssistantDecision = useMemo(() => {
    if (!selectedTurn) return null;
    const ordered = [...turns].sort(
      (left, right) => new Date(left.created_at).getTime() - new Date(right.created_at).getTime()
    );
    const selectedIndex = ordered.findIndex((turn) => turn.id === selectedTurn.id);
    if (selectedIndex <= 0) return null;
    return ordered[selectedIndex - 1]?.decision ?? null;
  }, [turns, selectedTurn]);

  const viewModel = useMemo<ReplayViewModel>(() => {
    const normalizedTurns = turns.map((turn) => ({
      id: turn.id,
      createdAt: turn.created_at,
      userPreview: turn.user_message || "-",
      assistantPreview: turn.assistant_message || "-",
    }));

    const selectedDecision = replayResult?.decision ?? selectedTurn?.decision ?? null;
    const activeRetrievalSources =
      replayResult?.retrieval?.sources ?? selectedTurn?.retrieval?.sources ?? [];
    const activeToolCalls = replayResult?.tool_calls?.calls ?? selectedTurn?.tool_calls?.calls ?? [];

    const retrievalItems: RetrievalItem[] = (activeRetrievalSources ?? []).map((raw, index) => {
      const source = asRecord(raw) ?? {};
      const provider = asRecord(source.provider);
      const scoreValue = source.score;
      const score =
        typeof scoreValue === "number" ? scoreValue.toFixed(3) : asText(scoreValue, "-");
      const snippetRaw = source.snippet ?? source.content ?? source.chunk_text ?? null;
      const snippet =
        typeof snippetRaw === "string" ? snippetRaw : snippetRaw ? JSON.stringify(snippetRaw) : null;
      return {
        id: `retrieval-${index}`,
        at: selectedTurn?.created_at ?? null,
        source: asText(source.source, "-"),
        document: asText(source.document_id ?? source.asset_id ?? source.chunk_id, "-"),
        score,
        providerStrategy: asText(provider?.strategy ?? source.provider_strategy, "-"),
        requestedProvider: asText(provider?.requested_embedding_provider, "-"),
        requestedModel: asText(provider?.requested_embedding_model, "-"),
        queryProvider: asText(provider?.query_embedding_provider, "-"),
        rankingProvider: asText(provider?.ranking_embedding_provider, "-"),
        fallbackReason: asText(provider?.fallback_reason, ""),
        snippet,
      };
    });

    const toolCallItems: ToolCallItem[] = (activeToolCalls ?? []).map((raw, index) => {
      const toolCall = asRecord(raw) ?? {};
      const output = asRecord(toolCall.output ?? toolCall.result) ?? {};
      const plannedPayload = asRecord(output.planned_payload ?? toolCall.planned_payload);
      const successRaw = toolCall.success ?? output.success;
      const success = typeof successRaw === "boolean" ? successRaw : null;
      const elapsedRaw = toolCall.elapsed_ms ?? output.elapsed_ms;
      return {
        id: `tool-${index}`,
        at: asText(toolCall.created_at, selectedTurn?.created_at ?? "-"),
        toolName: asText(toolCall.tool_name ?? toolCall.name, "tool"),
        success,
        elapsedMs: asNumber(elapsedRaw),
        simulated: (toolCall.simulated ?? output.simulated) === true,
        plannedPayload,
        result: Object.keys(output).length > 0 ? output : asRecord(toolCall.result),
      };
    });

    const eventRows = replayResult?.events ?? detail?.events ?? [];
    const eventItems: EventItem[] = eventRows.map((event, index) => ({
      id: `event-${event.id ?? index}`,
      at: event.created_at,
      eventType: asText(event.event_type, "event"),
      payload: asRecord(event.payload),
    }));

    const diffFields = getChangedDecisionFields(selectedTurn?.decision ?? null, replayResult?.decision ?? null);

    return {
      normalizedTurns,
      selectedDecision,
      retrievalItems: sortByAt(retrievalItems),
      toolCallItems: sortByAt(toolCallItems),
      eventItems: sortByAt(eventItems),
      timelineGroups: {
        retrieval: sortByAt(retrievalItems),
        toolCalls: sortByAt(toolCallItems),
        events: sortByAt(eventItems),
      },
      diffFields,
    };
  }, [turns, selectedTurn, replayResult, detail]);

  const stageChangeInfo = useMemo(() => {
    if (!selectedTurn?.decision) {
      return { changed: false, label: null as string | null };
    }

    if (!replayResult && !previousAssistantDecision) {
      return { changed: false, label: null as string | null };
    }

    const from = replayResult
      ? resolveSalesStage(selectedTurn.decision)
      : resolveSalesStage(previousAssistantDecision);
    const to = replayResult
      ? resolveSalesStage(replayResult.decision)
      : resolveSalesStage(selectedTurn.decision);

    if (from === to) {
      return { changed: false, label: null as string | null };
    }
    return {
      changed: true,
      label: `Stage Changed: ${from} -> ${to}`,
    };
  }, [selectedTurn, replayResult, previousAssistantDecision]);

  const handleSelectTurn = (turnId: number) => {
    setSelectedId(turnId);
    setReplayResult(null);
    setSwitching(true);
    if (switchTimerRef.current !== null) {
      window.clearTimeout(switchTimerRef.current);
    }
    switchTimerRef.current = window.setTimeout(() => {
      setSwitching(false);
      switchTimerRef.current = null;
    }, 160);
  };

  const onReplay = async () => {
    if (!token || !selectedTurn || replaying) return;
    setReplaying(true);
    try {
      const replay = (await replayConversationTurn(token, conversationId, {
        user_message: selectedTurn.user_message,
        source_message_id: null,
        dry_run: true,
      })) as unknown as ReplayResponse;
      setReplayResult(replay);
    } finally {
      setReplaying(false);
    }
  };

  if (loading) return <p>{text.loading}</p>;
  if (!Number.isFinite(conversationId)) return <p>{text.invalid}</p>;

  return (
    <div className="space-y-4 p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-zinc-900 dark:text-zinc-50">{text.title}</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-300">
            Conversation #{conversationId} | {selectedTurn ? `Turn #${selectedTurn.id}` : text.noTurn} |{" "}
            {toDisplayTime(selectedTurn?.created_at)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Pill variant="warn">{text.dryRun}</Pill>
          <Link href="/workbench/conversations" className="text-sm text-blue-700 underline">
            {text.back}
          </Link>
        </div>
      </header>

      <div className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
        <TurnList items={viewModel.normalizedTurns} selectedId={selectedId} onSelect={handleSelectTurn} />

        <div className={cn("space-y-4 transition-opacity duration-200", switching ? "opacity-70" : "opacity-100")}>
          {switching ? (
            <ReplayPanelSkeleton />
          ) : (
            <>
              <DecisionSummaryCard
                decision={viewModel.selectedDecision}
                replaying={replaying}
                canReplay={Boolean(selectedTurn)}
                onReplay={onReplay}
                replayNote={replayResult?.replay_meta?.note ?? null}
                sideEffectsBlocked={replayResult?.replay_meta?.side_effects_blocked}
                diffFields={viewModel.diffFields}
                stageChanged={stageChangeInfo.changed}
                stageChangeLabel={stageChangeInfo.label}
              />
              <EvidenceTimeline
                retrievalItems={viewModel.timelineGroups.retrieval}
                toolCallItems={viewModel.timelineGroups.toolCalls}
                eventItems={viewModel.timelineGroups.events}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
