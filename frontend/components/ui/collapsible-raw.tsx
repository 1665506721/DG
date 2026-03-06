"use client";

import { useMemo, useState } from "react";

import { useLocale } from "@/components/locale-provider";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, SectionHeader } from "@/components/ui/primitives";

function stringifyPayload(data: unknown): string {
  try {
    return JSON.stringify(data ?? {}, null, 2);
  } catch {
    return "{}";
  }
}

export function CollapsibleRaw({
  title,
  data,
  defaultOpen = false,
  emptyText = "No raw data",
}: {
  title: string;
  data: unknown;
  defaultOpen?: boolean;
  emptyText?: string;
}) {
  const { locale } = useLocale();
  const [open, setOpen] = useState(defaultOpen);
  const [copied, setCopied] = useState(false);
  const json = useMemo(() => stringifyPayload(data), [data]);
  const hasData = json !== "{}";

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(json);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Card className="border-zinc-200 bg-zinc-50/70 dark:border-zinc-700 dark:bg-zinc-900/40">
      <CardHeader>
        <SectionHeader
          title={title}
          description={open ? (locale === "zh" ? "原始视图" : "Raw view") : locale === "zh" ? "先看摘要" : "Summary first"}
          rightSlot={
            <div className="flex items-center gap-2">
              <Button type="button" className="h-7 rounded-md px-2 py-1 text-xs" onClick={() => setOpen((prev) => !prev)}>
                {open ? (locale === "zh" ? "隐藏" : "Hide") : locale === "zh" ? "显示" : "Show"}
              </Button>
              <Button type="button" className="h-7 rounded-md px-2 py-1 text-xs" onClick={onCopy}>
                {copied ? (locale === "zh" ? "已复制" : "Copied") : locale === "zh" ? "复制" : "Copy"}
              </Button>
            </div>
          }
        />
      </CardHeader>
      {open ? (
        <CardBody className="pt-0">
          {hasData ? (
            <pre className="max-h-80 overflow-auto rounded-lg border bg-white p-2 text-xs text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100">
              {json}
            </pre>
          ) : (
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{emptyText}</p>
          )}
        </CardBody>
      ) : null}
    </Card>
  );
}
