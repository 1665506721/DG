import type { HTMLAttributes } from "react";

import { cn } from "@/lib/utils";

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

export function ProgressBar({
  value,
  className,
  barClassName,
  trackClassName,
  ...props
}: HTMLAttributes<HTMLDivElement> & {
  value: number;
  barClassName?: string;
  trackClassName?: string;
}) {
  const normalized = clampPercent(value);
  return (
    <div className={cn("h-2 w-full rounded-full bg-zinc-200 dark:bg-zinc-700", trackClassName, className)} {...props}>
      <div
        className={cn("h-2 rounded-full bg-emerald-500 transition-all", barClassName)}
        style={{ width: `${normalized}%` }}
      />
    </div>
  );
}
