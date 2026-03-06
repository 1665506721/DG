import { cn } from "@/lib/utils";
import { useLocale } from "@/components/locale-provider";
import { Card, CardBody, CardHeader, SectionHeader } from "@/components/ui/primitives";

import type { TurnListProps } from "./types";

function formatTime(value?: string | null): string {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export function TurnList({ items, selectedId, onSelect }: TurnListProps) {
  const { locale } = useLocale();
  return (
    <Card>
      <CardHeader>
        <SectionHeader title={locale === "zh" ? "轮次" : "Turns"} count={items.length} />
      </CardHeader>
      <CardBody className="max-h-[70vh] overflow-auto pr-1 pt-0">
        {items.length === 0 ? (
          <div className="rounded-xl border border-dashed p-3 text-xs text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
            {locale === "zh" ? "暂无轮次。" : "No turns."}
          </div>
        ) : null}
        {items.map((item) => {
          const isActive = item.id === selectedId;
          return (
            <button
              key={item.id}
              onClick={() => onSelect(item.id)}
              className={cn(
                "w-full rounded-xl border p-3 text-left transition-colors",
                "hover:border-zinc-300 hover:bg-zinc-50 dark:hover:border-zinc-600 dark:hover:bg-zinc-900/40",
                isActive
                  ? "border-zinc-400 bg-zinc-100 dark:border-zinc-500 dark:bg-zinc-800/70"
                  : "border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-900/20"
              )}
            >
              <p className="text-xs text-zinc-500 dark:text-zinc-400">#{item.id} | {formatTime(item.createdAt)}</p>
              <p className="mt-1 truncate text-xs text-sky-700 dark:text-sky-400">U: {item.userPreview}</p>
              <p className="truncate text-xs text-zinc-800 dark:text-zinc-200">A: {item.assistantPreview}</p>
            </button>
          );
        })}
      </CardBody>
    </Card>
  );
}
