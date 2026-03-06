import type { ReactNode } from "react";

import { useLocale } from "@/components/locale-provider";
import { Badge, Card, CardBody, CardHeader, CardTitle, SectionHeader } from "@/components/ui/primitives";

import type { EvidenceTimelineProps } from "./types";

function formatTime(value?: string | null): string {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value ?? {}, null, 2);
  } catch {
    return "{}";
  }
}

function TimelineWrap({ children }: { children: ReactNode }) {
  return (
    <div className="relative space-y-3 pl-6 before:absolute before:bottom-1 before:left-2 before:top-1 before:w-px before:bg-zinc-200 dark:before:bg-zinc-700">
      {children}
    </div>
  );
}

function TimelineNode({
  title,
  meta,
  badges,
  at,
  details,
}: {
  title: string;
  meta?: string;
  badges?: Array<{ label: string; variant?: "neutral" | "success" | "warn" | "danger" | "info" }>;
  at?: string | null;
  details?: ReactNode;
}) {
  return (
    <div className="relative rounded-xl border bg-white p-3 dark:border-zinc-700 dark:bg-zinc-900/30">
      <span className="absolute -left-[19px] top-4 h-2.5 w-2.5 rounded-full border border-zinc-300 bg-white dark:border-zinc-500 dark:bg-zinc-900" />
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">{title}</p>
        {badges?.map((badge) => (
          <Badge key={badge.label} variant={badge.variant ?? "neutral"}>
            {badge.label}
          </Badge>
        ))}
      </div>
      {meta ? <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-300">{meta}</p> : null}
      <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">{formatTime(at)}</p>
      {details ? <div className="mt-2">{details}</div> : null}
    </div>
  );
}

export function EvidenceTimeline({ retrievalItems, toolCallItems, eventItems }: EvidenceTimelineProps) {
  const { locale } = useLocale();
  const text =
    locale === "zh"
      ? {
          title: "?????",
          retrieval: "????",
          tools: "????",
          events: "??",
          noRetrieval: "???????",
          noTools: "???????",
          noEvents: "?????",
          snippet: "??",
          planned: "????",
          result: "??",
          payload: "????",
          success: "??",
          failed: "??",
          unknown: "??",
          simulated: "??",
        }
      : {
          title: "Evidence Timeline",
          retrieval: "Retrieval",
          tools: "Tool Calls",
          events: "Events",
          noRetrieval: "No retrieval evidence.",
          noTools: "No tool calls.",
          noEvents: "No events.",
          snippet: "Snippet",
          planned: "planned_payload",
          result: "result",
          payload: "payload",
          success: "success",
          failed: "failure",
          unknown: "unknown",
          simulated: "simulated",
        };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">{text.title}</CardTitle>
      </CardHeader>
      <CardBody className="space-y-5">
        <section className="space-y-3">
          <SectionHeader title={text.retrieval} count={retrievalItems.length} />
          {retrievalItems.length === 0 ? (
            <div className="rounded-xl border border-dashed p-3 text-xs text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
              {text.noRetrieval}
            </div>
          ) : (
            <TimelineWrap>
              {retrievalItems.map((item) => (
                <TimelineNode
                  key={item.id}
                  title={item.source}
                  at={item.at}
                  meta={`doc=${item.document} | score=${item.score} | requested=${item.requestedProvider}/${item.requestedModel} | actual=${item.queryProvider}->${item.rankingProvider}`}
                  badges={[
                    { label: `strategy:${item.providerStrategy}`, variant: "info" },
                    ...(item.fallbackReason ? [{ label: `fallback:${item.fallbackReason}`, variant: "warn" as const }] : []),
                  ]}
                  details={
                    item.snippet ? (
                      <details className="text-xs text-zinc-700 dark:text-zinc-200">
                        <summary className="cursor-pointer text-zinc-500 dark:text-zinc-400">{text.snippet}</summary>
                        <p className="mt-1 whitespace-pre-wrap rounded-lg border bg-zinc-50 p-2 dark:border-zinc-700 dark:bg-zinc-900/60">
                          {item.snippet}
                        </p>
                      </details>
                    ) : null
                  }
                />
              ))}
            </TimelineWrap>
          )}
        </section>

        <section className="space-y-3">
          <SectionHeader title={text.tools} count={toolCallItems.length} />
          {toolCallItems.length === 0 ? (
            <div className="rounded-xl border border-dashed p-3 text-xs text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
              {text.noTools}
            </div>
          ) : (
            <TimelineWrap>
              {toolCallItems.map((item) => {
                const badges: Array<{ label: string; variant?: "neutral" | "success" | "warn" | "danger" | "info" }> = [
                  {
                    label: item.success === null ? text.unknown : item.success ? text.success : text.failed,
                    variant: item.success === null ? "neutral" : item.success ? "success" : "danger",
                  },
                  { label: `${item.elapsedMs ?? "-"}ms`, variant: "neutral" },
                ];
                if (item.simulated) badges.push({ label: text.simulated, variant: "warn" });
                return (
                  <TimelineNode
                    key={item.id}
                    title={item.toolName}
                    at={item.at}
                    badges={badges}
                    details={
                      <div className="space-y-2">
                        {item.plannedPayload ? (
                          <details className="text-xs text-zinc-700 dark:text-zinc-200">
                            <summary className="cursor-pointer text-zinc-500 dark:text-zinc-400">{text.planned}</summary>
                            <pre className="mt-1 overflow-auto rounded-lg border bg-zinc-50 p-2 dark:border-zinc-700 dark:bg-zinc-900/60">
                              {safeJson(item.plannedPayload)}
                            </pre>
                          </details>
                        ) : null}
                        {item.result ? (
                          <details className="text-xs text-zinc-700 dark:text-zinc-200">
                            <summary className="cursor-pointer text-zinc-500 dark:text-zinc-400">{text.result}</summary>
                            <pre className="mt-1 overflow-auto rounded-lg border bg-zinc-50 p-2 dark:border-zinc-700 dark:bg-zinc-900/60">
                              {safeJson(item.result)}
                            </pre>
                          </details>
                        ) : null}
                      </div>
                    }
                  />
                );
              })}
            </TimelineWrap>
          )}
        </section>

        <section className="space-y-3">
          <SectionHeader title={text.events} count={eventItems.length} />
          {eventItems.length === 0 ? (
            <div className="rounded-xl border border-dashed p-3 text-xs text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
              {text.noEvents}
            </div>
          ) : (
            <TimelineWrap>
              {eventItems.map((item) => (
                <TimelineNode
                  key={item.id}
                  title={item.eventType}
                  at={item.at}
                  badges={[
                    {
                      label: item.eventType,
                      variant: item.eventType.includes("rate")
                        ? "warn"
                        : item.eventType.includes("meeting")
                          ? "success"
                          : "neutral",
                    },
                  ]}
                  details={
                    <details className="text-xs text-zinc-700 dark:text-zinc-200">
                      <summary className="cursor-pointer text-zinc-500 dark:text-zinc-400">{text.payload}</summary>
                      <pre className="mt-1 overflow-auto rounded-lg border bg-zinc-50 p-2 dark:border-zinc-700 dark:bg-zinc-900/60">
                        {safeJson(item.payload)}
                      </pre>
                    </details>
                  }
                />
              ))}
            </TimelineWrap>
          )}
        </section>
      </CardBody>
    </Card>
  );
}
