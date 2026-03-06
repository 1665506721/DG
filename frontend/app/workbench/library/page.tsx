"use client";

import {
  BookOpen,
  CloudUpload,
  Database,
  FileSearch,
  FileText,
  Globe,
  Plus,
  RefreshCw,
} from "lucide-react";
import { FormEvent, useEffect, useState } from "react";

import { useLocale } from "@/components/locale-provider";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  backfillEmbeddings,
  createAsset,
  createCrawlerRun,
  getAssets,
  getCrawlerPlatforms,
  getCrawlerRuns,
  getDocuments,
  getEmbeddingStatus,
  ingestDocument,
  patchAsset,
  uploadDocument,
} from "@/lib/api";
import { useAdminToken } from "@/lib/use-admin-token";
import { cn } from "@/lib/utils";

type TabType = "assets" | "documents" | "crawler";

export default function LibraryPage() {
  const { token, loading } = useAdminToken();
  const { locale } = useLocale();
  const [activeTab, setActiveTab] = useState<TabType>("assets");

  const text = locale === "zh"
    ? {
      title: "知识资产中心",
      subtitle: "管理 AI 的知识储备，包括结构化素材、原始文档与外部抓取数据。",
      enqueueIngest: "解析并入库",
      createAsset: "新建知识素材",
      crawler: "舆情/内容抓取",
      enqueueCrawl: "开启抓取任务",
      crawlerRuns: "抓取历史轨迹",
      documents: "原始知识文档",
      assets: "结构化素材库",
      disable: "禁用",
      enable: "激活",
      assetTypes: {
        faq: "FAQ 问答",
        case: "业务案例",
        objection_handling: "异议话术",
        sales_sop: "销售 SOP",
        competitor_comparison: "竞品对比",
        crawler: "外源抓取",
      }
    }
    : {
      title: "Knowledge Asset Center",
      subtitle: "Manage AI knowledge reserves including structured assets, documents, and crawled data.",
      enqueueIngest: "Process & Ingest",
      createAsset: "New Knowledge Asset",
      crawler: "Content Crawler",
      enqueueCrawl: "Launch Crawler",
      crawlerRuns: "Crawl History",
      documents: "Original Documents",
      assets: "Structured Assets",
      disable: "Disable",
      enable: "Enable",
      assetTypes: {
        faq: "FAQ",
        case: "Case Study",
        objection_handling: "Objection Handling",
        sales_sop: "Sales SOP",
        competitor_comparison: "Competitor Comparison",
        crawler: "Crawler Asset",
      }
    };

  const [assets, setAssets] = useState<Array<Record<string, unknown>>>([]);
  const [documents, setDocuments] = useState<Array<Record<string, unknown>>>([]);
  const [embeddingStatus, setEmbeddingStatus] = useState<Record<string, unknown> | null>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [assetType, setAssetType] = useState("faq");
  const [assetTitle, setAssetTitle] = useState("");
  const [assetContent, setAssetContent] = useState("");
  const [platforms, setPlatforms] = useState<Array<Record<string, unknown>>>([]);
  const [runs, setRuns] = useState<Array<Record<string, unknown>>>([]);
  const [crawlPlatform, setCrawlPlatform] = useState("webpage");
  const [crawlTarget, setCrawlTarget] = useState("");
  const [crawlLimit, setCrawlLimit] = useState(50);
  const [isAutoIngest, setIsAutoIngest] = useState(false);

  const [isCreatingAsset, setIsCreatingAsset] = useState(false);
  const [isIngesting, setIsIngesting] = useState(false);
  const [isCrawling, setIsCrawling] = useState(false);
  const [isBackfilling, setIsBackfilling] = useState(false);

  // Drag and drop state
  const [dragActive, setDragActive] = useState(false);

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const file = e.dataTransfer.files[0];
      await handleFileUpload(file);
    }
  };

  const handleFileUpload = async (file: File) => {
    if (!token) return;
    setIsIngesting(true);
    try {
      const data = await uploadDocument(token, file);
      toast.success(locale === "zh"
        ? `文件已上传至解析队列：${file.name}`
        : `File uploaded to queue: ${file.name}`
      );
      refresh();
      // Switch view if needed
      setTitle("");
      setContent("");
    } catch (err: any) {
      toast.error(err.message || (locale === "zh" ? "上传失败" : "Upload failed"));
    } finally {
      setIsIngesting(false);
    }
  };

  const selectedPlatform = platforms.find((item) => String(item.platform) === crawlPlatform);

  const refresh = () => {
    if (!token) return;
    getAssets(token).then(setAssets).catch(() => setAssets([]));
    getDocuments(token).then(setDocuments).catch(() => setDocuments([]));
    getCrawlerRuns(token).then(setRuns).catch(() => setRuns([]));
    getEmbeddingStatus(token).then(setEmbeddingStatus).catch(() => setEmbeddingStatus(null));
  };

  useEffect(() => {
    if (!token) return;
    getCrawlerPlatforms(token)
      .then((rows) => {
        setPlatforms(rows);
        if (rows.length > 0 && !rows.some((row) => String(row.platform) === crawlPlatform)) {
          setCrawlPlatform(String(rows[0].platform));
        }
      })
      .catch(() => setPlatforms([]));
    refresh();
    const timer = setInterval(refresh, 5000);
    return () => clearInterval(timer);
  }, [token]);

  useEffect(() => {
    if (!selectedPlatform) return;
    const example = String(selectedPlatform.example_target || "");
    if (example && (crawlTarget === "")) {
      setCrawlTarget(example);
    }
  }, [selectedPlatform]);

  const ingest = async (event: FormEvent) => {
    event.preventDefault();
    if (!token || !title || !content) return;
    setIsIngesting(true);
    try {
      await ingestDocument(token, { title, content, source: "manual" });
      toast.success(locale === "zh" ? "文档已提交解析" : "Document submitted for ingestion");
      setTitle("");
      setContent("");
      refresh();
    } catch (err: any) {
      toast.error(err.message || (locale === "zh" ? "录入失败" : "Ingest failed"));
    } finally {
      setIsIngesting(false);
    }
  };

  const createOrUpdateAsset = async (event: FormEvent) => {
    event.preventDefault();
    if (!token || !assetTitle || !assetContent) return;
    setIsCreatingAsset(true);
    try {
      await createAsset(token, {
        asset_type: assetType,
        title: assetTitle,
        content: assetContent,
      });
      toast.success(locale === "zh" ? "知识素材已创建" : "Asset created successfully");
      setAssetTitle("");
      setAssetContent("");
      refresh();
    } catch {
      toast.error(locale === "zh" ? "素材创建失败" : "Failed to create asset");
    } finally {
      setIsCreatingAsset(false);
    }
  };

  const toggleAsset = async (assetId: number, enabled: boolean) => {
    if (!token) return;
    const action = !enabled ? "enable" : "disable";
    const promise = patchAsset(token, assetId, { is_enabled: !enabled }).then(() => {
      refresh();
    });

    toast.promise(promise, {
      loading: locale === "zh" ? "正在更新..." : "Updating...",
      success: locale === "zh" ? "状态已更新" : "Status updated",
      error: locale === "zh" ? "更新失败" : "Update failed",
    });
  };

  const crawl = async (event: FormEvent) => {
    event.preventDefault();
    if (!token || !crawlTarget) return;
    setIsCrawling(true);
    try {
      const data = await createCrawlerRun(token, {
        platform: crawlPlatform,
        target: crawlTarget,
        max_comments: crawlLimit,
        is_auto_ingest: isAutoIngest,
      });
      toast.success(locale === "zh" ? `抓取任务 #${String(data.run_id)} 已启动` : `Crawler #${String(data.run_id)} started`);
      refresh();
    } catch {
      toast.error(locale === "zh" ? "抓取任务启动失败" : "Failed to start crawler");
    } finally {
      setIsCrawling(false);
    }
  };

  const queueBackfill = async () => {
    if (!token) return;
    setIsBackfilling(true);
    try {
      const data = await backfillEmbeddings(token);
      toast.success(locale === "zh" ? `向量回填任务已入队 #${String(data.task_id)}` : `Embedding backfill queued #${String(data.task_id)}`);
      refresh();
    } catch (err: any) {
      toast.error(err.message || (locale === "zh" ? "回填任务启动失败" : "Failed to queue backfill"));
    } finally {
      setIsBackfilling(false);
    }
  };

  if (loading) return <div className="p-6 animate-pulse text-muted-foreground">{locale === "zh" ? "正在准备知识中心..." : "Preparing Knowledge Center..."}</div>;

  return (
    <div className="flex flex-col gap-8 p-2">
      <header className="flex flex-col gap-1">
        <h1 className="text-3xl font-black tracking-tight text-slate-900">{text.title}</h1>
        <p className="text-sm font-semibold text-slate-700">{text.subtitle}</p>
      </header>

      {/* Primary Tabs */}
      <div className="flex items-center gap-1 rounded-2xl bg-slate-100 p-1 w-fit shadow-inner">
        {[
          { id: "assets", label: text.assets, icon: BookOpen },
          { id: "documents", label: text.documents, icon: FileText },
          { id: "crawler", label: text.crawler, icon: Globe },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as TabType)}
            className={cn(
              "flex items-center gap-2 rounded-xl px-6 py-2.5 text-xs font-black uppercase tracking-wider transition-all duration-300",
              activeTab === tab.id
                ? "bg-white text-indigo-600 shadow-premium scale-[1.02]"
                : "text-slate-600 hover:text-slate-800"
            )}
          >
            <tab.icon className={cn("size-4", activeTab === tab.id ? "text-indigo-600" : "text-slate-500")} />
            {tab.label}
          </button>
        ))}
      </div>

      <div className="grid gap-8">
        {activeTab === "assets" && (
          <div className="flex flex-col gap-8">
            <div className="panel border-none">
              <div className="flex items-center gap-3 border-b border-slate-50 pb-6 mb-6">
                <div className="flex size-10 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
                  <Plus className="size-6" />
                </div>
                <h2 className="text-xl font-black tracking-tight text-slate-900">{text.createAsset}</h2>
              </div>
              <form className="grid gap-6 md:grid-cols-2" onSubmit={createOrUpdateAsset}>
                <div className="flex flex-col gap-2">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-600">{locale === "zh" ? "素材类型" : "Asset Type"}</label>
                  <select
                    className="w-full rounded-2xl border border-slate-100 bg-slate-50/50 px-4 py-3 text-sm font-bold text-slate-700 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 outline-none transition-all"
                    value={assetType}
                    onChange={(e) => setAssetType(e.target.value)}
                  >
                    <option value="faq">{text.assetTypes.faq}</option>
                    <option value="case">{text.assetTypes.case}</option>
                    <option value="objection_handling">{text.assetTypes.objection_handling}</option>
                    <option value="sales_sop">{text.assetTypes.sales_sop}</option>
                    <option value="competitor_comparison">{text.assetTypes.competitor_comparison}</option>
                  </select>
                </div>
                <div className="flex flex-col gap-2">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">{locale === "zh" ? "标题" : "Title"}</label>
                  <Input
                    value={assetTitle}
                    onChange={(e) => setAssetTitle(e.target.value)}
                    placeholder="e.g. Enterprise Pricing FAQ"
                    className="h-12 rounded-2xl border-slate-100 font-bold placeholder:text-slate-300"
                  />
                </div>
                <div className="flex flex-col gap-2 md:col-span-2">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">{locale === "zh" ? "核心内容" : "Content"}</label>
                  <textarea
                    className="min-h-[120px] w-full rounded-2xl border border-slate-100 bg-slate-50/50 px-4 py-3 text-sm font-medium focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 outline-none transition-all"
                    value={assetContent}
                    onChange={(e) => setAssetContent(e.target.value)}
                    placeholder="Enter asset details..."
                  />
                </div>
                <div className="md:col-span-2 flex items-center justify-end">
                  <Button type="submit" variant="primary" className="h-12 px-8 rounded-2xl font-black uppercase tracking-widest text-xs gap-3 shadow-lg shadow-indigo-200" loading={isCreatingAsset}>
                    <Plus className="size-4" />
                    {text.createAsset}
                  </Button>
                </div>
              </form>
            </div>

            <div className="panel border-none">
              <h2 className="text-xl font-black tracking-tight text-slate-900 flex items-center gap-3 mb-8">
                <Database className="size-6 text-slate-300" />
                {text.assets}
              </h2>
              <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                {assets.map((asset) => (
                  <div key={String(asset.id)} className="group flex flex-col justify-between rounded-[2rem] border border-slate-50 bg-white p-6 transition-all hover:border-indigo-100 hover:shadow-premium translate-y-0 hover:-translate-y-1">
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <span className="rounded-xl bg-slate-50 px-3 py-1 text-[10px] font-black uppercase tracking-widest text-slate-500">
                          {text.assetTypes[String(asset.asset_type) as keyof typeof text.assetTypes] || String(asset.asset_type)}
                        </span>
                        <span className="text-[10px] text-slate-300 font-black">#{String(asset.id)}</span>
                      </div>
                      <p className="font-black text-slate-900 line-clamp-2 leading-relaxed">{String(asset.title)}</p>
                    </div>
                    <div className="mt-8 flex items-center justify-between">
                      <div className="flex items-center gap-3 px-1">
                        <div className={cn("size-2 rounded-full", asset.is_enabled ? "bg-emerald-500 ring-4 ring-emerald-50" : "bg-slate-200")} />
                        <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">{asset.is_enabled ? text.enable : text.disable}</span>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 px-4 rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-indigo-50 hover:text-indigo-600 transition-colors"
                        onClick={() => toggleAsset(Number(asset.id), asset.is_enabled === true)}
                      >
                        {asset.is_enabled === true ? text.disable : text.enable}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === "documents" && (
          <div className="flex flex-col gap-8">
            <div className="panel border-none">
              <div className="flex items-center justify-between gap-4 border-b border-slate-50 pb-6 mb-6">
                <div>
                  <h2 className="text-xl font-black tracking-tight text-slate-900">
                    {locale === "zh" ? "Embedding 运维状态" : "Embedding Operations"}
                  </h2>
                  <p className="text-xs font-bold text-slate-400 mt-1">
                    {locale === "zh" ? "查看 OpenAI 向量覆盖率，并手动触发缺失回填。" : "Review OpenAI embedding coverage and queue manual backfill."}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="primary"
                  className="h-12 px-6 rounded-2xl font-black uppercase tracking-widest text-xs gap-3 shadow-lg shadow-indigo-200"
                  loading={isBackfilling}
                  onClick={queueBackfill}
                >
                  <RefreshCw className="size-4" />
                  {locale === "zh" ? "启动回填" : "Backfill Now"}
                </Button>
              </div>
              <div className="grid gap-4 md:grid-cols-3">
                <div className="rounded-[2rem] border border-slate-50 bg-white p-6">
                  <p className="text-[10px] font-black uppercase tracking-widest text-slate-300">
                    provider: {String(embeddingStatus?.embedding_provider ?? "-")}
                  </p>
                  <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Total Chunks</p>
                  <p className="mt-2 text-3xl font-black tracking-tight text-slate-900">{String(embeddingStatus?.total_chunks ?? 0)}</p>
                </div>
                <div className="rounded-[2rem] border border-slate-50 bg-white p-6">
                  <p className="text-[10px] font-black uppercase tracking-widest text-slate-300">
                    model: {String(embeddingStatus?.embedding_model ?? "-")}
                  </p>
                  <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">OpenAI Embeddings</p>
                  <p className="mt-2 text-3xl font-black tracking-tight text-emerald-600">{String(embeddingStatus?.openai_embeddings ?? 0)}</p>
                </div>
                <div className="rounded-[2rem] border border-slate-50 bg-white p-6">
                  <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Missing</p>
                  <p className="mt-2 text-3xl font-black tracking-tight text-amber-600">{String(embeddingStatus?.missing_openai_embeddings ?? 0)}</p>
                </div>
              </div>
              {embeddingStatus?.latest_backfill_event ? (
                <div className="mt-6 rounded-[2rem] border border-slate-50 bg-slate-50/60 p-5">
                  <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                    {locale === "zh" ? "最近一次回填事件" : "Latest Backfill Event"}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-3 text-xs font-bold text-slate-600">
                    <span>{String((embeddingStatus.latest_backfill_event as any).event_type)}</span>
                    <span>{String((embeddingStatus.latest_backfill_event as any).created_at ?? "-")}</span>
                    {((embeddingStatus.latest_backfill_event as any).payload?.embeddings_created !== undefined) ? (
                      <span>
                        {locale === "zh" ? "新增向量" : "created"}: {String((embeddingStatus.latest_backfill_event as any).payload.embeddings_created)}
                      </span>
                    ) : null}
                    {((embeddingStatus.latest_backfill_event as any).payload?.error) ? (
                      <span className="text-rose-500">
                        error: {String((embeddingStatus.latest_backfill_event as any).payload.error)}
                      </span>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>

            <div className="panel border-none">
              <div className="flex items-center gap-3 border-b border-slate-50 pb-6 mb-6">
                <div className="flex size-10 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
                  <CloudUpload className="size-6" />
                </div>
                <h2 className="text-xl font-black tracking-tight text-slate-900">{locale === "zh" ? "上传解析新文档" : "Upload & Ingest Document"}</h2>
              </div>
              <div
                className={cn(
                  "flex flex-col gap-6 p-8 rounded-[2.5rem] border-4 border-dashed transition-all duration-300",
                  dragActive
                    ? "border-indigo-500 bg-indigo-50/50 scale-[1.01]"
                    : "border-slate-100 bg-slate-50/30 hover:border-slate-200"
                )}
                onDragEnter={handleDrag}
                onDragLeave={handleDrag}
                onDragOver={handleDrag}
                onDrop={handleDrop}
              >
                <div className="flex flex-col items-center justify-center py-10 text-center gap-4">
                  <div className="size-16 rounded-[2rem] bg-white shadow-premium flex items-center justify-center text-indigo-500">
                    <CloudUpload className={cn("size-8 transition-transform", dragActive && "scale-125")} />
                  </div>
                  <div>
                    <p className="text-lg font-black text-slate-900">{locale === "zh" ? "拖拽文件到此处" : "Drag & Drop Files Here"}</p>
                    <p className="text-xs font-bold text-slate-400 mt-1">{locale === "zh" ? "支持 .txt, .md, .pdf 等格式" : "Supports .txt, .md, .pdf, etc."}</p>
                  </div>
                  <label className="mt-2">
                    <input
                      type="file"
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files && e.target.files[0]) handleFileUpload(e.target.files[0]);
                      }}
                    />
                    <span className="cursor-pointer rounded-2xl bg-indigo-600 px-6 py-2.5 text-xs font-black uppercase tracking-widest text-white shadow-lg shadow-indigo-200 hover:bg-indigo-700 transition-all">
                      {locale === "zh" ? "选取本地文件" : "Pick from local"}
                    </span>
                  </label>
                </div>

                <div className="relative">
                  <div className="absolute inset-0 flex items-center">
                    <span className="w-full border-t border-slate-100" />
                  </div>
                  <div className="relative flex justify-center text-[10px] font-black uppercase tracking-widest">
                    <span className="bg-transparent px-2 text-slate-300">{locale === "zh" ? "或者手动输入内容" : "Or manual entry"}</span>
                  </div>
                </div>

                <form className="flex flex-col gap-6" onSubmit={ingest}>
                  <Input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Summer Marketing SOP.pdf"
                    className="h-12 rounded-2xl border-slate-100 font-bold placeholder:text-slate-300"
                  />
                  <textarea
                    className="min-h-[150px] w-full rounded-2xl border border-slate-100 bg-white px-4 py-3 text-sm font-medium focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 outline-none transition-all"
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    placeholder="Paste document content for semantic chunking..."
                  />
                  <div className="flex items-center justify-end">
                    <Button type="submit" variant="primary" className="h-12 px-8 rounded-2xl font-black uppercase tracking-widest text-xs gap-3 shadow-lg shadow-indigo-200" loading={isIngesting}>
                      {text.enqueueIngest}
                    </Button>
                  </div>
                </form>
              </div>
            </div>

            <div className="panel border-none">
              <h2 className="text-xl font-black tracking-tight text-slate-300 flex items-center gap-3 mb-8">
                <FileSearch className="size-6" />
                {text.documents}
              </h2>
              <div className="flex flex-col gap-2">
                {documents.map((doc: any) => (
                  <div key={String(doc.id)} className="group flex items-center justify-between p-4 rounded-2xl border border-transparent hover:border-indigo-50 hover:bg-slate-50/50 transition-all">
                    <div className="flex items-center gap-4">
                      <div className="flex size-10 items-center justify-center rounded-xl bg-white shadow-sm border border-slate-50">
                        <FileText className="size-5 text-indigo-500" />
                      </div>
                      <div>
                        <p className="text-sm font-black text-slate-900">{String(doc.title)}</p>
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-tighter">
                          {String(doc.source)} • {String(doc.chunk_count)} Chunks • {String(doc.openai_embedding_count ?? 0)} OpenAI
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={cn(
                        "rounded-lg px-3 py-1 text-[10px] font-black uppercase tracking-widest",
                        doc.embedding_status === "complete"
                          ? "bg-emerald-50 text-emerald-600"
                          : doc.embedding_status === "partial"
                            ? "bg-amber-50 text-amber-600"
                            : "bg-slate-100 text-slate-500"
                      )}>
                        {String(doc.embedding_status)}
                      </span>
                      <span className={cn(
                        "rounded-lg px-3 py-1 text-[10px] font-black uppercase tracking-widest",
                        doc.status === "completed" || doc.status === "indexed" ? "bg-emerald-50 text-emerald-600" : "bg-amber-50 text-amber-600"
                      )}>
                        {String(doc.status)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === "crawler" && (
          <div className="flex flex-col gap-8">
            <div className="panel border-none">
              <div className="flex items-center gap-3 border-b border-slate-50 pb-6 mb-6">
                <div className="flex size-10 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
                  <Globe className="size-6" />
                </div>
                <h2 className="text-xl font-black tracking-tight text-slate-900">{text.crawler}</h2>
              </div>
              <form className="grid gap-6 md:grid-cols-3" onSubmit={crawl}>
                <div className="flex flex-col gap-2">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Platform</label>
                  <div className="flex flex-wrap gap-3">
                    {platforms.map((item) => {
                      const isSelected = crawlPlatform === item.platform;
                      const isDisabled = item.disabled === true;
                      return (
                        <button
                          key={String(item.platform)}
                          type="button"
                          onClick={() => {
                            if (!isDisabled) setCrawlPlatform(String(item.platform));
                          }}
                          disabled={isDisabled}
                          className={cn(
                            "px-5 py-3 rounded-2xl text-xs font-black transition-all border-2",
                            isSelected
                              ? "bg-rose-500 text-white border-rose-500 shadow-lg shadow-rose-200"
                              : isDisabled
                                ? "bg-slate-100 text-slate-300 border-slate-100 cursor-not-allowed"
                                : "bg-white text-slate-400 border-slate-100 hover:border-rose-200 hover:text-slate-600"
                          )}
                        >
                          {String(item.label)}{isDisabled ? " (disabled)" : ""}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="flex flex-col gap-2 md:col-span-2">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                    {crawlPlatform === "webpage" ? "Target URL" : "Target URL or ID"}
                  </label>
                  <Input
                    value={crawlTarget}
                    onChange={(e) => setCrawlTarget(e.target.value)}
                    placeholder={selectedPlatform?.target_hint as string || "Target URL..."}
                    className="h-12 rounded-2xl border-slate-100 font-bold placeholder:text-slate-300"
                  />
                  {Boolean(selectedPlatform?.target_hint) && (
                    <p className="text-[10px] font-bold text-slate-300 px-1 italic">{String(selectedPlatform?.target_hint)}</p>
                  )}
                  {selectedPlatform?.disabled === true && selectedPlatform?.disabled_reason ? (
                    <p className="text-[10px] font-bold text-rose-400 px-1">{String(selectedPlatform.disabled_reason)}</p>
                  ) : null}
                </div>
                <div className="flex flex-col gap-2">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                    {crawlPlatform === "webpage" ? "Max Blocks" : "Max Capacity"}
                  </label>
                  <Input
                    type="number"
                    value={crawlLimit}
                    onChange={(e) => setCrawlLimit(Number(e.target.value))}
                    className="h-12 rounded-2xl border-slate-100 font-black text-slate-700"
                  />
                </div>
                <div className="md:col-span-2 flex items-center justify-between bg-slate-50/50 p-4 rounded-2xl border border-slate-50">
                  <div className="flex items-center gap-4 px-2">
                    <input
                      type="checkbox"
                      id="auto-ingest"
                      className="size-5 rounded-lg border-slate-200 text-rose-500 focus:ring-rose-500 transition-all cursor-pointer"
                      checked={isAutoIngest}
                      onChange={(e) => setIsAutoIngest(e.target.checked)}
                    />
                    <label htmlFor="auto-ingest" className="text-xs font-black uppercase tracking-widest text-slate-400 cursor-pointer select-none">
                      {locale === "zh" ? "自动同步至素材库" : "Sync to Assets Automatically"}
                    </label>
                  </div>
                  <Button type="submit" variant="primary" className="h-12 px-8 rounded-2xl font-black uppercase tracking-widest text-xs gap-3 shadow-lg shadow-rose-200 border-none bg-rose-600 hover:bg-rose-700" loading={isCrawling} disabled={selectedPlatform?.disabled === true}>
                    <RefreshCw className="size-4" />
                    {text.enqueueCrawl}
                  </Button>
                </div>
              </form>
            </div>

            <div className="panel border-none">
              <h2 className="text-xl font-black tracking-tight text-slate-300 flex items-center gap-3 mb-8">
                <RefreshCw className="size-6" />
                {text.crawlerRuns}
              </h2>
              <div className="grid gap-4">
                {runs.map((run: any) => (
                  <div key={String(run.id)} className="group flex items-center justify-between rounded-[2rem] border border-slate-50 bg-white p-6 transition-all hover:border-rose-100 hover:shadow-premium translate-y-0 hover:-translate-y-0.5">
                    <div className="flex items-center gap-6">
                      <div className={cn(
                        "flex size-12 items-center justify-center rounded-2xl shadow-sm border border-slate-50",
                        run.status === "done" || run.status === "completed"
                          ? "bg-emerald-50 text-emerald-600"
                          : run.status === "failed"
                            ? "bg-rose-50 text-rose-600"
                            : "bg-amber-50 text-amber-600"
                      )}>
                        {run.status === "processing" || run.status === "queued"
                          ? <RefreshCw className="size-6 animate-spin" />
                          : <RefreshCw className="size-6" />}
                      </div>
                      <div>
                        <div className="flex items-center gap-3">
                          <p className="text-[10px] font-black uppercase tracking-widest text-rose-600">{String(run.platform)}</p>
                          <span className="text-[10px] font-black text-slate-300">#{String(run.id)}</span>
                          <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">{String(run.status)}</span>
                        </div>
                        <p className="text-sm font-bold text-slate-700 truncate max-w-[200px] md:max-w-md mt-0.5">{String(run.target)}</p>
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-tighter mt-1">
                          doc:{String(run.document_id ?? "-")} • asset:{String(run.asset_id ?? "-")} • auto_ingest:{String(run.is_auto_ingest)}
                        </p>
                        {run.error_message ? (
                          <p className="text-[11px] font-bold text-rose-500 mt-1">{String(run.error_message)}</p>
                        ) : null}
                      </div>
                    </div>
                    <div className="text-right px-4">
                      <p className="text-2xl font-black tracking-tighter text-slate-900">{String(run.fetched_count)}</p>
                      <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Fetched</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
