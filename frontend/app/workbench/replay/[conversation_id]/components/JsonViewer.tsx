"use client";

import { useMemo, useState } from "react";

import { useLocale } from "@/components/locale-provider";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Badge, Card, CardBody, CardHeader, SectionHeader } from "@/components/ui/primitives";

import type { JsonViewerProps } from "./types";

function stringifyPayload(data: unknown): string {
  try {
    return JSON.stringify(data ?? {}, null, 2);
  } catch {
    return "{}";
  }
}

export function JsonViewer({ title, data, defaultOpen = false }: JsonViewerProps) {
  const { locale } = useLocale();
  const [open, setOpen] = useState(defaultOpen);
  const [copied, setCopied] = useState(false);
  const json = useMemo(() => stringifyPayload(data), [data]);

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(json);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Card className="border-zinc-200 bg-zinc-50/70 dark:border-zinc-700 dark:bg-zinc-900/40">
      <CardHeader>
        <SectionHeader
          title={`${title} (${open ? (locale === "zh" ? "隐藏" : "Hide") : locale === "zh" ? "显示" : "Show"})`}
          rightSlot={
            <div className="flex items-center gap-2">
              {copied ? <Badge variant="success">{locale === "zh" ? "已复制" : "Copied"}</Badge> : null}
              <Button type="button" className="h-7 rounded-md px-2 py-1 text-xs" onClick={onCopy}>
                {locale === "zh" ? "复制" : "Copy"}
              </Button>
            </div>
          }
        />
      </CardHeader>
      <CardBody className="pt-0">
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className="text-xs font-medium text-zinc-700 underline-offset-2 hover:underline dark:text-zinc-200"
        >
          {locale === "zh" ? "展开/收起" : "Toggle"}
        </button>
      <div
        className={cn(
          "grid overflow-hidden transition-all duration-200",
          open ? "grid-rows-[1fr] pt-2" : "grid-rows-[0fr]"
        )}
      >
        <pre className="overflow-auto rounded-lg border bg-white p-2 text-xs text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100">
          {json}
        </pre>
      </div>
      </CardBody>
    </Card>
  );
}
