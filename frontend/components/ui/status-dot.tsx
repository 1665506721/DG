import { cn } from "@/lib/utils";

export function StatusDot({
  tone = "neutral",
  label,
}: {
  tone?: "neutral" | "success" | "warn" | "danger" | "info";
  label?: string;
}) {
  const colorMap: Record<string, string> = {
    neutral: "bg-zinc-400",
    success: "bg-emerald-500",
    warn: "bg-amber-500",
    danger: "bg-rose-500",
    info: "bg-sky-500",
  };

  return (
    <span className="inline-flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
      <span className={cn("h-2 w-2 rounded-full", colorMap[tone] ?? colorMap.neutral)} />
      {label ?? tone}
    </span>
  );
}
