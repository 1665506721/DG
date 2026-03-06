export type Stage = "new" | "qualify" | "recommend" | "objection" | "close" | "followup" | "lost";

export type SalesStage = "cold" | "engaged" | "qualified" | "proposal" | "closing" | "won" | "lost";

export interface Decision {
  schema_version?: string;
  sales_stage?: SalesStage;
  lead_score?: number;
  _meta?: {
    provider?: string;
    model_used?: string;
    fallback_model?: string;
    fallback_reason?: string;
    stream_strategy?: string;
    agent_models?: Record<string, string>;
    agent_model_fallbacks?: Record<string, string>;
    agent_runs?: Record<
      string,
      {
        provider?: string;
        model_used?: string;
        fallback_model?: string;
        fallback_reason?: string;
      }
    >;
    retrieval?: {
      requested_provider?: string;
      requested_model?: string;
      query_provider?: string;
      ranking_provider?: string;
      strategy?: string;
      fallback_reason?: string;
    };
    playbook?: {
      playbook_id?: number | null;
      version?: number | null;
      stage_label?: string | null;
    };
    score_breakdown?: {
      final_score?: number;
      items?: Array<{
        key?: string;
        applied?: boolean;
        delta?: number;
        threshold?: number;
      }>;
      weights?: Record<string, number>;
    };
  };
  stage: Stage;
  intent: string;
  confidence: number;
  missing_fields: string[];
  next_action: string;
  cta?: {
    type: string;
    label: string;
    url?: string;
  } | null;
  asset_refs: number[];
  tool_calls: Array<{
    tool_name: string;
    input: Record<string, unknown>;
    output: Record<string, unknown>;
  }>;
  risk_flags: string[];
  predicted_needs: string[];
  next_best_action: string;
  win_probability: number;
  message_to_user: string;
}

export interface Lead {
  id: number;
  name: string | null;
  email: string | null;
  phone: string | null;
  stage: Stage;
  score: number;
  tags?: Record<string, unknown>;
}

export interface ConversationSummary {
  id: number;
  lead_id: number;
  status: string;
  lead_name: string | null;
  lead_stage: string | null;
}
