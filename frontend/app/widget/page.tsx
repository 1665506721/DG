"use client";

import {
  MessageCircle,
  Send,
  User,
  X,
  Phone,
  Mail,
  UserCheck,
} from "lucide-react";
import { FormEvent, useEffect, useMemo, useState, useRef } from "react";

import { useLocale } from "@/components/locale-provider";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

function makeVisitorId() {
  return `visitor_${Math.random().toString(36).slice(2, 10)}`;
}

type ChatRow = { role: "user" | "assistant" | "system"; content: string };

type LeadCapture = {
  name: string;
  email: string;
  phone: string;
};

export default function WidgetPage() {
  const { locale } = useLocale();
  const scrollRef = useRef<HTMLDivElement>(null);

  const text = locale === "zh"
    ? {
      welcome: "您好，有什么我可以帮您的吗？您可以询问价格、功能或预约演示。",
      title: "智能销售助手",
      conversation: "会话编号",
      starting: "正在接入...",
      leaveContact: "联系我",
      contactTitle: "完善联系方式",
      name: "您的姓名",
      email: "电子邮箱",
      phone: "电话号码",
      saveContact: "立即提交",
      saved: "信息已同步",
      placeholder: "在此输入您的问题...",
      send: "发送",
    }
    : {
      welcome: "Hello! How can I assist you today? Feel free to ask about pricing, features, or scheduling.",
      title: "AI Sales Assistant",
      conversation: "Session ID",
      starting: "Starting...",
      leaveContact: "Contact Me",
      contactTitle: "Share Contact Info",
      name: "Full Name",
      email: "Email Address",
      phone: "Phone Number",
      saveContact: "Submit",
      saved: "Synced",
      placeholder: "Type your message...",
      send: "Send",
    };

  const [apiBaseFromQuery, setApiBaseFromQuery] = useState("");
  const [themeColor, setThemeColor] = useState("#4f46e5");

  const apiBase = useMemo(
    () => apiBaseFromQuery || process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000",
    [apiBaseFromQuery]
  );

  const [conversationId, setConversationId] = useState<number | null>(null);
  const [leadId, setLeadId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatRow[]>([{ role: "system", content: text.welcome }]);
  const [draft, setDraft] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [showCapture, setShowCapture] = useState(false);
  const [captureSaved, setCaptureSaved] = useState(false);
  const [capture, setCapture] = useState<LeadCapture>({ name: "", email: "", phone: "" });
  const [proactiveTriggered, setProactiveTriggered] = useState(false);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const rawApiBase = params.get("apiBase") || "";
    const rawThemeColor = params.get("themeColor") || "";
    setApiBaseFromQuery(rawApiBase);
    if (rawThemeColor) {
      setThemeColor(rawThemeColor);
    }
  }, []);

  useEffect(() => {
    const visitorKey = "ai_sales_widget_visitor_id";
    const convKey = "ai_sales_widget_conversation_id";
    const leadKey = "ai_sales_widget_lead_id";

    const storedVisitor = localStorage.getItem(visitorKey) || makeVisitorId();
    localStorage.setItem(visitorKey, storedVisitor);

    const existingConversation = localStorage.getItem(convKey);
    const existingLead = localStorage.getItem(leadKey);

    if (existingConversation && existingLead) {
      setConversationId(Number(existingConversation));
      setLeadId(Number(existingLead));
      return;
    }

    fetch(`${apiBase}/api/widget/sessions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ visitor_id: storedVisitor })
    })
      .then((res) => res.json())
      .then((data) => {
        setConversationId(data.conversation_id);
        setLeadId(data.lead_id);
        localStorage.setItem(convKey, String(data.conversation_id));
        localStorage.setItem(leadKey, String(data.lead_id));
      });
  }, [apiBase]);

  useEffect(() => {
    if (!conversationId || proactiveTriggered || messages.length > 1) return;

    const visitorKey = "ai_sales_widget_visitor_id";
    const visitorId = localStorage.getItem(visitorKey);

    const timer = setTimeout(async () => {
      if (messages.length > 1) return;

      try {
        const res = await fetch(`${apiBase}/api/widget/proactive-trigger`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            visitor_id: visitorId,
            trigger_type: "pricing_dwell",
            context: { page: window.location.pathname }
          })
        });
        const data = await res.json();
        if (data.ok && data.message) {
          setMessages((prev) => [...prev, { role: "assistant", content: data.message }]);
          setProactiveTriggered(true);
        }
      } catch (err) {
        console.error("Proactive trigger failed", err);
      }
    }, 8000);

    return () => clearTimeout(timer);
  }, [conversationId, proactiveTriggered, messages.length, apiBase]);

  const onSend = (event: FormEvent) => {
    event.preventDefault();
    if (!conversationId || !draft.trim()) return;

    const textInput = draft.trim();
    setMessages((prev) => [...prev, { role: "user", content: textInput }]);
    setDraft("");
    setStreaming(true);

    const source = new EventSource(
      `${apiBase}/api/widget/conversations/${conversationId}/stream?message=${encodeURIComponent(textInput)}`
    );

    let assistantText = "";
    source.addEventListener("chunk", (evt) => {
      const payload = JSON.parse((evt as MessageEvent).data) as { value: string };
      assistantText += payload.value;
      setMessages((prev) => {
        const arr = [...prev];
        if (arr.length > 0 && arr[arr.length - 1].role === "assistant") {
          arr[arr.length - 1] = { role: "assistant", content: assistantText };
          return arr;
        }
        return [...arr, { role: "assistant", content: assistantText }];
      });
    });

    source.addEventListener("done", async () => {
      source.close();
      setStreaming(false);
      if (leadId && conversationId) {
        await fetch(`${apiBase}/api/widget/events`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            lead_id: leadId,
            conversation_id: conversationId,
            event_type: "message_sent",
            payload: { source: "embed_widget" }
          })
        });
      }
    });

    source.onerror = () => {
      source.close();
      setStreaming(false);
    };
  };

  const onCapture = async (event: FormEvent) => {
    event.preventDefault();
    if (!leadId) return;

    const res = await fetch(`${apiBase}/api/widget/leads/${leadId}/capture`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(capture)
    });

    if (res.ok) {
      setCaptureSaved(true);
      setShowCapture(false);
      if (conversationId) {
        await fetch(`${apiBase}/api/widget/events`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            lead_id: leadId,
            conversation_id: conversationId,
            event_type: "lead_captured",
            payload: { source: "embed_widget" }
          })
        });
      }
    }
  };

  return (
    <main className="flex h-screen flex-col bg-slate-50 font-sans shadow-2xl">
      <header
        className="flex items-center justify-between px-6 py-4 shadow-sm"
        style={{ background: `linear-gradient(135deg, ${themeColor}, ${themeColor}dd)` }}
      >
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-full bg-white/20 backdrop-blur-sm">
            <MessageCircle className="size-6 text-white" />
          </div>
          <div>
            <h1 className="text-sm font-bold tracking-tight text-white">{text.title}</h1>
            <div className="flex items-center gap-1.5">
              <div className="size-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <p className="text-[10px] text-white/70 uppercase font-bold tracking-widest leading-none">
                {conversationId ? `Online #${String(conversationId).slice(0, 4)}` : text.starting}
              </p>
            </div>
          </div>
        </div>
      </header>

      <section ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-6 space-y-6">
        {messages.map((m, idx) => (
          <div
            key={`${m.role}-${idx}`}
            className={cn(
              "flex flex-col gap-1.5 max-w-[85%]",
              m.role === "user" ? "ml-auto items-end" : "items-start"
            )}
          >
            <div className={cn(
              "rounded-2xl px-4 py-2.5 text-sm shadow-sm transition-all duration-300",
              m.role === "user"
                ? "bg-indigo-600 text-white rounded-tr-none"
                : m.role === "system"
                  ? "bg-stone-100 text-stone-500 border border-stone-200/50"
                  : "bg-white text-slate-800 border border-slate-100 rounded-tl-none"
            )}>
              {m.content}
            </div>
            {m.role !== "system" && (
              <span className="text-[10px] font-bold text-muted-foreground/40 uppercase tracking-tighter">
                {m.role === "assistant" ? "AI Agent" : "You"}
              </span>
            )}
          </div>
        ))}
        {streaming && (
          <div className="flex items-start gap-2 max-w-[85%]">
            <div className="bg-white px-4 py-2.5 rounded-2xl rounded-tl-none border border-slate-100 shadow-sm flex gap-1">
              <div className="size-1.5 rounded-full bg-indigo-400 animate-bounce" style={{ animationDelay: "0ms" }} />
              <div className="size-1.5 rounded-full bg-indigo-400 animate-bounce" style={{ animationDelay: "150ms" }} />
              <div className="size-1.5 rounded-full bg-indigo-400 animate-bounce" style={{ animationDelay: "300ms" }} />
            </div>
          </div>
        )}
      </section>

      <div className="px-4 py-2 bg-transparent">
        {showCapture ? (
          <div className="panel !p-4 !bg-white space-y-4 animate-in slide-in-from-bottom-4 duration-300">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-bold uppercase tracking-widest text-slate-400">{text.contactTitle}</h3>
              <button onClick={() => setShowCapture(false)}><X className="size-4 text-slate-400" /></button>
            </div>
            <div className="space-y-2">
              <div className="relative">
                <User className="absolute left-3 top-2.5 size-4 text-slate-400" />
                <input
                  className="w-full rounded-xl border border-slate-200 pl-10 pr-4 py-2.5 text-xs outline-none focus:border-indigo-500"
                  placeholder={text.name}
                  value={capture.name}
                  onChange={(e) => setCapture((prev) => ({ ...prev, name: e.target.value }))}
                />
              </div>
              <div className="relative">
                <Mail className="absolute left-3 top-2.5 size-4 text-slate-400" />
                <input
                  className="w-full rounded-xl border border-slate-200 pl-10 pr-4 py-2.5 text-xs outline-none focus:border-indigo-500"
                  placeholder={text.email}
                  value={capture.email}
                  onChange={(e) => setCapture((prev) => ({ ...prev, email: e.target.value }))}
                />
              </div>
              <div className="relative">
                <Phone className="absolute left-3 top-2.5 size-4 text-slate-400" />
                <input
                  className="w-full rounded-xl border border-slate-200 pl-10 pr-4 py-2.5 text-xs outline-none focus:border-indigo-500"
                  placeholder={text.phone}
                  value={capture.phone}
                  onChange={(e) => setCapture((prev) => ({ ...prev, phone: e.target.value }))}
                />
              </div>
            </div>
            <Button
              className="w-full h-10 rounded-xl font-bold uppercase tracking-wider text-xs"
              style={{ backgroundColor: themeColor }}
              onClick={onCapture}
            >
              {text.saveContact}
            </Button>
          </div>
        ) : (
          <div className="flex items-center justify-center h-8">
            {!captureSaved ? (
              <button
                className="text-[10px] font-bold uppercase tracking-widest text-indigo-600 hover:text-indigo-800 transition-colors flex items-center gap-1"
                onClick={() => setShowCapture(true)}
              >
                <UserCheck className="size-3" />
                {text.leaveContact}
              </button>
            ) : (
              <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-600 flex items-center gap-1">
                <UserCheck className="size-3" />
                {text.saved}
              </span>
            )}
          </div>
        )}
      </div>

      <footer className="p-4 bg-white border-t border-slate-100">
        <form className="flex gap-2" onSubmit={onSend}>
          <input
            className="flex-1 rounded-xl bg-slate-50 border-none px-4 py-3 text-sm focus:ring-2 focus:ring-indigo-500/20 outline-none transition-all"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={text.placeholder}
          />
          <button
            className="flex size-11 items-center justify-center rounded-xl text-white shadow-lg shadow-indigo-500/20 transition-all hover:scale-105 active:scale-95 disabled:opacity-50"
            style={{ backgroundColor: themeColor }}
            disabled={!conversationId || streaming || !draft.trim()}
            type="submit"
          >
            <Send className="size-5" />
          </button>
        </form>
      </footer>
    </main>
  );
}
