import type { Decision } from "@/types/contracts";

export interface LatestMeetingSummary {
  id: number;
  status: string;
  start_time?: string | null;
  contact?: string | null;
  title?: string;
}

export interface LatestActionSummary {
  title: string;
  detail: string;
  tone: "neutral" | "success" | "warn";
  source?: "meeting_cache" | "audit" | "fallback";
  meeting?: LatestMeetingSummary | null;
}

export interface ConversationCardViewModel {
  id: number;
  leadId: number;
  title: string;
  subtitle: string;
  status: string;
  userPreview: string;
  assistantPreview: string;
  decision: Decision | null;
  latestAction: LatestActionSummary;
  latestMeeting?: LatestMeetingSummary | null;
  updatedAt: string | null;
  updatedAtLabel: string;
  searchText: string;
}

export interface ConversationDetailPanelModel {
  id: number;
  leadId: number;
  status: string;
  latestMeeting?: LatestMeetingSummary | null;
  messages: Array<{
    id: number;
    role: string;
    content: string;
    created_at?: string;
    decision_json?: Decision | null;
  }>;
}
