import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export function SectionHeader({
  title,
  description,
  count,
  rightSlot,
  className,
}: {
  title: string;
  description?: string;
  count?: number | string;
  rightSlot?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-start justify-between gap-3", className)}>
      <div className="space-y-0.5">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">{title}</h2>
          {count !== undefined ? <span className="text-xs text-zinc-500 dark:text-zinc-400">{count}</span> : null}
        </div>
        {description ? <p className="text-xs text-zinc-600 dark:text-zinc-300">{description}</p> : null}
      </div>
      {rightSlot ? <div className="shrink-0">{rightSlot}</div> : null}
    </div>
  );
}
