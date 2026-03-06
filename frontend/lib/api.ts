import type { ConversationSummary, Lead } from "@/types/contracts";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

function withAuthHeaders(token: string) {
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };
}

export async function apiLogin(username: string, password: string): Promise<string> {
  const res = await fetch(`${API_BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  if (!res.ok) {
    throw new Error("Login failed");
  }
  const data = await res.json();
  return data.access_token as string;
}

export async function getLeads(token: string): Promise<Lead[]> {
  const res = await fetch(`${API_BASE}/api/leads`, { headers: withAuthHeaders(token), cache: "no-store" });
  if (!res.ok) {
    throw new Error("Failed to load leads");
  }
  return (await res.json()) as Lead[];
}

export async function createLead(token: string, payload: Partial<Lead>): Promise<Lead> {
  const res = await fetch(`${API_BASE}/api/leads`, {
    method: "POST",
    headers: withAuthHeaders(token),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error("Failed to create lead");
  }
  return (await res.json()) as Lead;
}

export async function patchLead(token: string, leadId: number, payload: Partial<Lead>): Promise<Lead> {
  const res = await fetch(`${API_BASE}/api/leads/${leadId}`, {
    method: "PATCH",
    headers: withAuthHeaders(token),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error("Failed to patch lead");
  }
  return (await res.json()) as Lead;
}

export async function getLeadDetail(token: string, leadId: number): Promise<Record<string, unknown>> {
  const res = await fetch(`${API_BASE}/api/leads/${leadId}`, {
    headers: withAuthHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error("Failed to load lead detail");
  }
  return (await res.json()) as Record<string, unknown>;
}

export async function getConversations(token: string): Promise<ConversationSummary[]> {
  const res = await fetch(`${API_BASE}/api/conversations`, {
    headers: withAuthHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error("Failed to load conversations");
  }
  return (await res.json()) as ConversationSummary[];
}

export async function getConversationDetail(
  token: string,
  conversationId: number
): Promise<Record<string, unknown>> {
  const res = await fetch(`${API_BASE}/api/conversations/${conversationId}`, {
    headers: withAuthHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error("Failed to load conversation detail");
  }
  return (await res.json()) as Record<string, unknown>;
}

export async function replayConversationTurn(
  token: string,
  conversationId: number,
  payload: { user_message: string; source_message_id?: number | null; dry_run?: boolean }
): Promise<Record<string, unknown>> {
  const res = await fetch(`${API_BASE}/api/conversations/${conversationId}/replay`, {
    method: "POST",
    headers: withAuthHeaders(token),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error("Failed to replay turn");
  }
  return (await res.json()) as Record<string, unknown>;
}

export async function postMessage(
  token: string,
  conversationId: number,
  content: string
): Promise<{ message: string; decision: any }> {
  const res = await fetch(`${API_BASE}/api/conversations/${conversationId}/messages`, {
    method: "POST",
    headers: withAuthHeaders(token),
    body: JSON.stringify({ content }),
  });
  if (!res.ok) {
    throw new Error("Failed to post message");
  }
  return await res.json();
}

export async function createConversation(
  token: string,
  leadId: number
): Promise<{ id: number; lead_id: number; status: string }> {
  const res = await fetch(`${API_BASE}/api/conversations?lead_id=${leadId}`, {
    method: "POST",
    headers: withAuthHeaders(token),
  });
  if (!res.ok) {
    throw new Error("Failed to create conversation");
  }
  return await res.json();
}

export async function getDashboardKpis(token: string): Promise<Record<string, number>> {
  const res = await fetch(`${API_BASE}/api/dashboard/kpis`, {
    headers: withAuthHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error("Failed to load dashboard");
  }
  return (await res.json()) as Record<string, number>;
}

export async function getPredictionSummary(token: string): Promise<Record<string, unknown>> {
  const res = await fetch(`${API_BASE}/api/dashboard/predictions`, {
    headers: withAuthHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error("Failed to load prediction summary");
  }
  return (await res.json()) as Record<string, unknown>;
}

export async function getTools(token: string): Promise<Array<Record<string, unknown>>> {
  const res = await fetch(`${API_BASE}/api/tools`, { headers: withAuthHeaders(token), cache: "no-store" });
  if (!res.ok) {
    throw new Error("Failed to load tools");
  }
  return (await res.json()) as Array<Record<string, unknown>>;
}

export async function getAuditLogs(
  token: string,
  options?: { conversationId?: number; limit?: number }
): Promise<Array<Record<string, unknown>>> {
  const params = new URLSearchParams();
  if (options?.conversationId !== undefined) {
    params.set("conversation_id", String(options.conversationId));
  }
  if (options?.limit !== undefined) {
    params.set("limit", String(options.limit));
  }
  const suffix = params.toString() ? `?${params.toString()}` : "";
  const res = await fetch(`${API_BASE}/api/qa/logs${suffix}`, {
    headers: withAuthHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error("Failed to load logs");
  }
  return (await res.json()) as Array<Record<string, unknown>>;
}

export async function getSystemEvents(
  token: string,
  options?: { eventType?: string; limit?: number }
): Promise<Array<Record<string, unknown>>> {
  const params = new URLSearchParams();
  if (options?.eventType) {
    params.set("event_type", options.eventType);
  }
  if (options?.limit !== undefined) {
    params.set("limit", String(options.limit));
  }
  const suffix = params.toString() ? `?${params.toString()}` : "";
  const res = await fetch(`${API_BASE}/api/system/events${suffix}`, {
    headers: withAuthHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error("Failed to load system events");
  }
  return (await res.json()) as Array<Record<string, unknown>>;
}

export async function uploadDocument(
  token: string,
  file: File,
  assetId?: number
): Promise<Record<string, unknown>> {
  const formData = new FormData();
  formData.append("file", file);
  if (assetId !== undefined) {
    formData.append("asset_id", String(assetId));
  }
  const res = await fetch(`${API_BASE}/api/library/upload`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });
  if (!res.ok) {
    throw new Error("Failed to upload document");
  }
  return (await res.json()) as Record<string, unknown>;
}

export async function ingestDocument(
  token: string,
  payload: { title: string; content: string; asset_id?: number; source?: string }
): Promise<Record<string, unknown>> {
  const res = await fetch(`${API_BASE}/api/library/ingest`, {
    method: "POST",
    headers: withAuthHeaders(token),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error("Failed to ingest document");
  }
  return (await res.json()) as Record<string, unknown>;
}

export async function getAuditLogDetail(token: string, logId: number): Promise<Record<string, unknown>> {
  const res = await fetch(`${API_BASE}/api/qa/logs/${logId}`, {
    headers: withAuthHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error("Failed to load log detail");
  }
  return (await res.json()) as Record<string, unknown>;
}

export async function getPlaybooks(token: string): Promise<Array<Record<string, unknown>>> {
  const res = await fetch(`${API_BASE}/api/playbooks`, {
    headers: withAuthHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error("Failed to load playbooks");
  }
  return (await res.json()) as Array<Record<string, unknown>>;
}

export async function createPlaybook(
  token: string,
  payload: { name: string; is_active?: boolean; config_json?: Record<string, unknown> | null }
): Promise<Record<string, unknown>> {
  const res = await fetch(`${API_BASE}/api/playbooks`, {
    method: "POST",
    headers: withAuthHeaders(token),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error("Failed to create playbook");
  }
  return (await res.json()) as Record<string, unknown>;
}

export async function patchPlaybook(
  token: string,
  playbookId: number,
  payload: { name?: string; is_active?: boolean }
): Promise<Record<string, unknown>> {
  const res = await fetch(`${API_BASE}/api/playbooks/${playbookId}`, {
    method: "PATCH",
    headers: withAuthHeaders(token),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error("Failed to patch playbook");
  }
  return (await res.json()) as Record<string, unknown>;
}

export async function getAssets(token: string): Promise<Array<Record<string, unknown>>> {
  const res = await fetch(`${API_BASE}/api/library/assets`, {
    headers: withAuthHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error("Failed to load assets");
  }
  return (await res.json()) as Array<Record<string, unknown>>;
}

export async function createAsset(
  token: string,
  payload: { asset_type: string; title: string; content: string; version?: number; is_enabled?: boolean }
): Promise<Record<string, unknown>> {
  const res = await fetch(`${API_BASE}/api/library/assets`, {
    method: "POST",
    headers: withAuthHeaders(token),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error("Failed to create asset");
  }
  return (await res.json()) as Record<string, unknown>;
}

export async function patchAsset(
  token: string,
  assetId: number,
  payload: { title?: string; content?: string; version?: number; is_enabled?: boolean; asset_type?: string }
): Promise<Record<string, unknown>> {
  const res = await fetch(`${API_BASE}/api/library/assets/${assetId}`, {
    method: "PATCH",
    headers: withAuthHeaders(token),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error("Failed to patch asset");
  }
  return (await res.json()) as Record<string, unknown>;
}

export async function getDocuments(token: string): Promise<Array<Record<string, unknown>>> {
  const res = await fetch(`${API_BASE}/api/library/documents`, {
    headers: withAuthHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error("Failed to load documents");
  }
  return (await res.json()) as Array<Record<string, unknown>>;
}

export async function getEmbeddingStatus(token: string): Promise<Record<string, unknown>> {
  const res = await fetch(`${API_BASE}/api/library/embeddings/status`, {
    headers: withAuthHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error("Failed to load embedding status");
  }
  return (await res.json()) as Record<string, unknown>;
}

export async function backfillEmbeddings(
  token: string,
  options?: { documentId?: number; chunkLimit?: number }
): Promise<Record<string, unknown>> {
  const params = new URLSearchParams();
  if (options?.documentId !== undefined) {
    params.set("document_id", String(options.documentId));
  }
  if (options?.chunkLimit !== undefined) {
    params.set("chunk_limit", String(options.chunkLimit));
  }
  const suffix = params.toString() ? `?${params.toString()}` : "";
  const res = await fetch(`${API_BASE}/api/library/embeddings/backfill${suffix}`, {
    method: "POST",
    headers: withAuthHeaders(token),
  });
  if (!res.ok) {
    throw new Error("Failed to queue embedding backfill");
  }
  return (await res.json()) as Record<string, unknown>;
}

export async function getCrawlerPlatforms(token: string): Promise<Array<Record<string, unknown>>> {
  const res = await fetch(`${API_BASE}/api/crawlers/platforms`, {
    headers: withAuthHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error("Failed to load crawler platforms");
  }
  return (await res.json()) as Array<Record<string, unknown>>;
}

export async function getCrawlerRuns(token: string): Promise<Array<Record<string, unknown>>> {
  const res = await fetch(`${API_BASE}/api/crawlers/runs`, {
    headers: withAuthHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error("Failed to load crawler runs");
  }
  return (await res.json()) as Array<Record<string, unknown>>;
}

export async function createCrawlerRun(
  token: string,
  payload: { platform: string; target: string; max_comments: number; is_auto_ingest?: boolean }
): Promise<Record<string, unknown>> {
  const res = await fetch(`${API_BASE}/api/crawlers/runs`, {
    method: "POST",
    headers: withAuthHeaders(token),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error("Failed to create crawler run");
  }
  return (await res.json()) as Record<string, unknown>;
}

export async function getAutomationRules(token: string): Promise<Array<Record<string, unknown>>> {
  const res = await fetch(`${API_BASE}/api/automations/rules`, {
    headers: withAuthHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error("Failed to load automation rules");
  }
  return (await res.json()) as Array<Record<string, unknown>>;
}

export async function getAutomationTasks(token: string): Promise<Array<Record<string, unknown>>> {
  const res = await fetch(`${API_BASE}/api/automations/tasks`, {
    headers: withAuthHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error("Failed to load automation tasks");
  }
  return (await res.json()) as Array<Record<string, unknown>>;
}

export async function patchTaskStatus(
  token: string,
  taskId: number,
  status: "pending" | "completed" | "cancelled"
): Promise<void> {
  const res = await fetch(`${API_BASE}/api/tasks/${taskId}`, {
    method: "PATCH",
    headers: withAuthHeaders(token),
    body: JSON.stringify({ status }),
  });
  if (!res.ok) {
    throw new Error("Failed to patch task");
  }
}

export async function getSettings(token: string): Promise<Record<string, unknown>> {
  const res = await fetch(`${API_BASE}/api/settings`, {
    headers: withAuthHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error("Failed to load settings");
  }
  return (await res.json()) as Record<string, unknown>;
}

export async function patchSettings(token: string, payload: Record<string, unknown>): Promise<void> {
  const res = await fetch(`${API_BASE}/api/settings`, {
    method: "PATCH",
    headers: withAuthHeaders(token),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error("Failed to patch settings");
  }
}

export async function listExportTypes(token: string): Promise<string[]> {
  const res = await fetch(`${API_BASE}/api/exports`, {
    headers: withAuthHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error("Failed to load export types");
  }
  const data = (await res.json()) as { types?: string[] };
  return data.types ?? [];
}

export async function downloadCsvExport(token: string, exportType: string): Promise<Blob> {
  const res = await fetch(`${API_BASE}/api/exports/${exportType}.csv`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Failed to export ${exportType}`);
  }
  return await res.blob();
}

export { API_BASE };
