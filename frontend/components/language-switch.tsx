"use client";

import { Button } from "@/components/ui/button";
import { useLocale } from "@/components/locale-provider";
import { cn } from "@/lib/utils";

export function LanguageSwitch({ className }: { className?: string }) {
  const { locale, setLocale, t } = useLocale();

  return (
    <div className={cn("inline-flex items-center gap-1 rounded-full border border-zinc-300 bg-white/90 p-1 text-xs shadow-sm backdrop-blur dark:border-zinc-700 dark:bg-zinc-900/80", className)}>
      <span className="px-2 text-zinc-500 dark:text-zinc-300">{t("common.language")}</span>
      <Button
        type="button"
        className={cn(
          "h-7 rounded-full border px-2 text-xs",
          locale === "zh"
            ? "border-zinc-900 bg-zinc-900 text-white hover:bg-zinc-800"
            : "border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100"
        )}
        onClick={() => setLocale("zh")}
      >
        中文
      </Button>
      <Button
        type="button"
        className={cn(
          "h-7 rounded-full border px-2 text-xs",
          locale === "en"
            ? "border-zinc-900 bg-zinc-900 text-white hover:bg-zinc-800"
            : "border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100"
        )}
        onClick={() => setLocale("en")}
      >
        EN
      </Button>
    </div>
  );
}
