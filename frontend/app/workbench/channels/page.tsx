"use client";

import { useEffect, useMemo, useState } from "react";

import { useLocale } from "@/components/locale-provider";
import { CollapsibleRaw } from "@/components/ui/collapsible-raw";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardBody, CardHeader, SectionHeader } from "@/components/ui/primitives";
import { API_BASE, getSystemEvents } from "@/lib/api";
import { useAdminToken } from "@/lib/use-admin-token";

function buildEmbedScript(params: {
  apiBase: string;
  position: string;
  width: number;
  height: number;
  bubbleLabel: string;
  themeColor: string;
}) {
  return `<script\n  src="http://localhost:3000/widget/embed.js"\n  data-api-base="${params.apiBase}"\n  data-position="${params.position}"\n  data-width="${params.width}"\n  data-height="${params.height}"\n  data-bubble-label="${params.bubbleLabel}"\n  data-theme-color="${params.themeColor}"\n  async\n></script>`;
}

export default function ChannelsPage() {
  const { token, loading } = useAdminToken();
  const { locale } = useLocale();

  const text = locale === "zh"
    ? {
        title: "渠道",
        subtitle: "管理 Widget 接入配置与运行风险信号。",
        status: "接入状态",
        install: "安装指引",
        config: "可复制配置",
        widgetUrl: "Widget 地址",
        apiBase: "API Base",
        recentRateLimited: "最近限流路径",
        copy: "复制",
        copied: "已复制",
        noData: "暂无数据",
        step1: "在业务网站页脚引入 embed.js。",
        step2: "按参数表填写 API 地址、位置和样式。",
        step3: "发布后在本页核对限流与会话状态。",
      }
    : {
        title: "Channels",
        subtitle: "Manage widget integration config and risk signals.",
        status: "Integration Status",
        install: "Install Steps",
        config: "Copy-ready Config",
        widgetUrl: "Widget URL",
        apiBase: "API Base",
        recentRateLimited: "Latest Rate-Limited Path",
        copy: "Copy",
        copied: "Copied",
        noData: "No data",
        step1: "Include embed.js on your website page.",
        step2: "Fill API base, position, and style from config table.",
        step3: "After release, verify rate-limit and session health on this page.",
      };

  const [copyState, setCopyState] = useState(false);
  const [ratePath, setRatePath] = useState<string>(text.noData);

  const config = useMemo(
    () => ({
      apiBase: API_BASE,
      position: "right",
      width: 360,
      height: 560,
      bubbleLabel: locale === "zh" ? "咨询" : "Support",
      themeColor: "#2563eb",
    }),
    [locale]
  );

  const scriptSnippet = useMemo(() => buildEmbedScript(config), [config]);

  useEffect(() => {
    if (!token) return;
    getSystemEvents(token, { eventType: "rate_limited", limit: 50 })
      .then((rows) => {
        const sorted = rows
          .slice()
          .sort((left, right) => Date.parse(String(right.created_at ?? "")) - Date.parse(String(left.created_at ?? "")));
        const payload = sorted[0]?.payload;
        if (!payload || typeof payload !== "object") {
          setRatePath(text.noData);
          return;
        }
        setRatePath(String((payload as Record<string, unknown>).path ?? text.noData));
      })
      .catch(() => setRatePath(text.noData));
  }, [token, text.noData]);

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(scriptSnippet);
      setCopyState(true);
      window.setTimeout(() => setCopyState(false), 1200);
    } catch {
      setCopyState(false);
    }
  };

  if (loading) return <p>{locale === "zh" ? "加载中..." : "Loading..."}</p>;

  return (
    <div className="space-y-4 p-6">
      <header>
        <h1 className="text-xl font-semibold text-zinc-900 dark:text-zinc-50">{text.title}</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-300">{text.subtitle}</p>
      </header>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card>
          <CardHeader>
            <SectionHeader title={text.status} />
          </CardHeader>
          <CardBody className="space-y-2 text-sm">
            <p><span className="text-zinc-500">{text.widgetUrl}: </span>http://localhost:3000/widget</p>
            <p><span className="text-zinc-500">{text.apiBase}: </span>{API_BASE}</p>
            <p><span className="text-zinc-500">{text.recentRateLimited}: </span>{ratePath}</p>
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <SectionHeader title={text.install} />
          </CardHeader>
          <CardBody className="space-y-2 text-sm">
            <p>1. {text.step1}</p>
            <p>2. {text.step2}</p>
            <p>3. {text.step3}</p>
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <SectionHeader
              title={text.config}
              rightSlot={
                <Button type="button" className="h-8 px-2 text-xs" onClick={onCopy}>
                  {copyState ? text.copied : text.copy}
                </Button>
              }
            />
          </CardHeader>
          <CardBody className="space-y-2 text-sm">
            <div className="rounded-xl border p-2 text-xs dark:border-zinc-700">
              <p>position: {config.position}</p>
              <p>width: {config.width}</p>
              <p>height: {config.height}</p>
              <p>bubble_label: {config.bubbleLabel}</p>
              <p>theme_color: {config.themeColor}</p>
            </div>
            <Badge variant="info">embed.js</Badge>
            <CollapsibleRaw title={locale === "zh" ? "查看嵌入脚本" : "View Embed Script"} data={{ script: scriptSnippet }} />
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
