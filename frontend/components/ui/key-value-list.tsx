import { useLocale } from "@/components/locale-provider";
import { Badge } from "@/components/ui/primitives";

export type KeyValueItem = {
  label: string;
  value: string;
  variant?: "neutral" | "success" | "warn" | "danger" | "info";
};

export function KeyValueList({
  items,
  emptyText,
}: {
  items: KeyValueItem[];
  emptyText?: string;
}) {
  const { locale } = useLocale();
  const resolvedEmpty = emptyText ?? (locale === "zh" ? "暂无数据" : "No data");

  if (items.length === 0) {
    return <p className="text-xs text-zinc-500 dark:text-zinc-400">{resolvedEmpty}</p>;
  }

  return (
    <div className="space-y-1">
      {items.map((item) => (
        <div key={`${item.label}-${item.value}`} className="flex items-center justify-between gap-2 text-xs">
          <span className="text-zinc-500 dark:text-zinc-400">{item.label}</span>
          <Badge variant={item.variant ?? "neutral"}>{item.value}</Badge>
        </div>
      ))}
    </div>
  );
}
