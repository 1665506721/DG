import type { HTMLAttributes } from "react";

import { cn } from "@/lib/utils";

export function MonoKey({ className, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md border border-zinc-300 bg-zinc-100 px-1.5 py-0.5 font-mono text-xs text-zinc-700 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-200",
        className
      )}
      {...props}
    />
  );
}
