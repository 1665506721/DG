"use client";

import { FormEvent, useMemo, useState } from "react";

import { useLocale } from "@/components/locale-provider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { API_BASE } from "@/lib/api";

function randomVisitorId() {
  return `visitor_${Math.random().toString(36).slice(2, 10)}`;
}

export default function WidgetDemoPage() {
  const { locale } = useLocale();
  const text = locale === "zh"
    ? {
        title: "Widget 测试页",
        visitor: "访客 ID",
        conversation: "会话",
        notStarted: "未开始",
        startSession: "开始会话",
        messagePlaceholder: "输入访客消息",
        send: "发送",
        streaming: "流式中",
      }
    : {
        title: "Widget Sandbox",
        visitor: "Visitor ID",
        conversation: "Conversation",
        notStarted: "not started",
        startSession: "Start Session",
        messagePlaceholder: "Type a visitor message",
        send: "Send",
        streaming: "Streaming",
      };

  const [visitorId] = useState(randomVisitorId());
  const [conversationId, setConversationId] = useState<number | null>(null);
  const [leadId, setLeadId] = useState<number | null>(null);
  const [messages, setMessages] = useState<Array<{ role: string; content: string }>>([]);
  const [input, setInput] = useState(locale === "zh" ? "我想了解三人版的价格。" : "I want pricing details for 3 users.");
  const [streaming, setStreaming] = useState(false);

  const streamUrl = useMemo(() => {
    if (!conversationId) return "";
    return `${API_BASE}/api/widget/conversations/${conversationId}/stream`;
  }, [conversationId]);

  const startSession = async () => {
    const res = await fetch(`${API_BASE}/api/widget/sessions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ visitor_id: visitorId }),
    });
    const data = await res.json();
    setConversationId(data.conversation_id);
    setLeadId(data.lead_id);
    setMessages([
      {
        role: "system",
        content:
          locale === "zh"
            ? `会话已创建：${data.conversation_id}`
            : `Session created: conversation ${data.conversation_id}`,
      },
    ]);
  };

  const send = (event: FormEvent) => {
    event.preventDefault();
    if (!conversationId || !input || !streamUrl) return;

    const userInput = input;
    setMessages((prev) => [...prev, { role: "user", content: userInput }]);
    setInput("");
    setStreaming(true);

    const source = new EventSource(`${streamUrl}?message=${encodeURIComponent(userInput)}`);

    let assistantText = "";
    source.addEventListener("chunk", (evt) => {
      const payload = JSON.parse((evt as MessageEvent).data) as { value: string };
      assistantText += payload.value;
      setMessages((prev) => {
        const cloned = [...prev];
        if (cloned.length > 0 && cloned[cloned.length - 1].role === "assistant") {
          cloned[cloned.length - 1] = { role: "assistant", content: assistantText };
          return cloned;
        }
        return [...cloned, { role: "assistant", content: assistantText }];
      });
    });

    source.addEventListener("done", async () => {
      source.close();
      setStreaming(false);
      if (leadId && conversationId) {
        await fetch(`${API_BASE}/api/widget/events`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            lead_id: leadId,
            conversation_id: conversationId,
            event_type: "message_sent",
            payload: { source: "widget-sandbox" },
          }),
        });
      }
    });

    source.onerror = () => {
      source.close();
      setStreaming(false);
    };
  };

  return (
    <main className="mx-auto grid max-w-3xl gap-4 p-6">
      <h1 className="text-2xl font-semibold">{text.title}</h1>
      <Card>
        <p className="text-sm">{text.visitor}: {visitorId}</p>
        <p className="text-sm">{text.conversation}: {conversationId ?? text.notStarted}</p>
        <Button className="mt-2" onClick={startSession}>
          {text.startSession}
        </Button>
      </Card>

      <Card>
        <div className="mb-3 max-h-[360px] space-y-2 overflow-auto rounded border p-3 text-sm">
          {messages.map((item, idx) => (
            <div key={`${item.role}-${idx}`}>
              <strong>{item.role}:</strong> {item.content}
            </div>
          ))}
        </div>

        <form className="flex gap-2" onSubmit={send}>
          <Input
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder={text.messagePlaceholder}
          />
          <Button disabled={!conversationId || streaming} type="submit">
            {streaming ? text.streaming : text.send}
          </Button>
        </form>
      </Card>
    </main>
  );
}
