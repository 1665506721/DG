import type { Decision } from "@/types/contracts";

export type GenericRecord = Record<string, unknown>;

export interface TurnLog {
  id: number;
  conversation_id: number;
  user_message: string;
  assistant_message: string;
  decision: Decision;
  retrieval?: { sources?: GenericRecord[] } | null;
  tool_calls?: { calls?: GenericRecord[] } | null;
  created_at: string;
}

export interface ConversationEvent {
  id: number;
  event_type: string;
  payload: GenericRecord;
  created_at: string;
}

export interface ConversationDetail {
  id: number;
  lead_id: number;
  status: string;
  events?: ConversationEvent[];
}

export interface ReplayResponse {
  replay: boolean;
  conversation_id: number;
  source_message_id?: number | null;
  user_message: string;
  assistant_message: string;
  decision: Decision;
  retrieval?: { sources?: GenericRecord[] } | null;
  tool_calls?: { calls?: GenericRecord[] } | null;
  events?: ConversationEvent[];
  replay_meta?: {
    dry_run: boolean;
    side_effects_blocked: boolean;
    note: string;
  };
}

export interface TurnListItem {
  id: number;
  createdAt?: string | null;
  userPreview: string;
  assistantPreview: string;
}

export interface RetrievalItem {
  id: string;
  at?: string | null;
  source: string;
  document: string;
  score: string;
  providerStrategy: string;
  requestedProvider: string;
  requestedModel: string;
  queryProvider: string;
  rankingProvider: string;
  fallbackReason?: string | null;
  snippet?: string | null;
}

export interface ToolCallItem {
  id: string;
  at?: string | null;
  toolName: string;
  success: boolean | null;
  elapsedMs: number | null;
  simulated: boolean;
  plannedPayload?: GenericRecord | null;
  result?: GenericRecord | null;
}

export interface EventItem {
  id: string;
  at?: string | null;
  eventType: string;
  payload?: GenericRecord | null;
}

export interface ReplayViewModel {
  normalizedTurns: TurnListItem[];
  selectedDecision: Decision | null;
  retrievalItems: RetrievalItem[];
  toolCallItems: ToolCallItem[];
  eventItems: EventItem[];
  timelineGroups: {
    retrieval: RetrievalItem[];
    toolCalls: ToolCallItem[];
    events: EventItem[];
  };
  diffFields: string[];
}

export interface TurnListProps {
  items: TurnListItem[];
  selectedId: number | null;
  onSelect: (id: number) => void;
}

export interface JsonViewerProps {
  title: string;
  data: unknown;
  defaultOpen?: boolean;
}

export interface DecisionSummaryCardProps {
  decision: Decision | null;
  replaying: boolean;
  canReplay: boolean;
  onReplay: () => void;
  replayNote?: string | null;
  sideEffectsBlocked?: boolean;
  diffFields: string[];
  stageChanged?: boolean;
  stageChangeLabel?: string | null;
}

export interface EvidenceTimelineProps {
  retrievalItems: RetrievalItem[];
  toolCallItems: ToolCallItem[];
  eventItems: EventItem[];
}
