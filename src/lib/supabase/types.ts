import type {
  AnalysisEvidenceMode,
  AnalysisStatus,
  ConnectionStatus,
  MetricMap,
  Platform,
  AgentType,
  TextSourceType,
} from "@/lib/types";

export type ContentRow = {
  id: string;
  platform: Platform;
  connection_id: string | null;
  external_id: string;
  published_at: string;
  title: string | null;
  description: string | null;
  caption: string | null;
  duration_seconds: number | null;
  permalink: string | null;
  thumbnail_url: string | null;
  media_url: string | null;
  status: string;
  analysis_status: AnalysisStatus;
  analysis_input_text: string | null;
  raw_payload: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type SnapshotRow = {
  id: string;
  content_item_id: string;
  source_platform: Platform;
  captured_at: string;
  metrics: MetricMap;
  raw_payload: Record<string, unknown>;
  created_at: string;
};

export type TextAssetRow = {
  id: string;
  content_item_id: string;
  source_type: TextSourceType;
  content: string;
  language: string | null;
  raw_payload: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type AIInsightRow = {
  id: string;
  content_item_id: string;
  summary: string;
  strengths: string[];
  weaknesses: string[];
  improvements: string[];
  topics: string[];
  hooks: string[];
  hook_type: string | null;
  hook_assessment: string | null;
  evidence_mode: AnalysisEvidenceMode;
  confidence: number;
  model: string;
  raw_payload: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type SyncRunRow = {
  id: string;
  platform: Platform;
  connection_id: string | null;
  status: "running" | "completed" | "failed";
  started_at: string;
  completed_at: string | null;
  items_processed: number;
  items_succeeded: number;
  error_message: string | null;
  metadata: Record<string, unknown>;
};

export type ConnectionRow = {
  id: string;
  platform: Platform;
  account_external_id: string;
  account_username: string | null;
  display_name: string | null;
  access_token_encrypted: string;
  refresh_token_encrypted: string | null;
  token_expires_at: string | null;
  refresh_token_expires_at: string | null;
  scopes: string[];
  status: ConnectionStatus;
  raw_profile: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type ConnectionBriefRow = {
  id: string;
  connection_id: string;
  offer: string;
  ideal_customer_profile: string;
  core_pain: string;
  desired_outcome: string;
  differentiator: string;
  tone_guidelines: string;
  avoid_guidelines: string;
  primary_cta: string;
  notes: string;
  created_at: string;
  updated_at: string;
};

export type PlatformDailyInsightRow = {
  id: string;
  platform: Platform;
  connection_id: string;
  insight_date: string;
  period: "day";
  views: number | null;
  impressions: number | null;
  reach: number | null;
  content_interactions: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  profile_visits: number | null;
  link_clicks: number | null;
  follows: number | null;
  follower_count: number | null;
  watch_time_minutes: number | null;
  average_view_duration_seconds: number | null;
  raw_payload: Record<string, unknown>;
  subscribers_gained: number | null;
  subscribers_lost: number | null;
  created_at: string;
  updated_at: string;
};

export type SupabaseErrorLike = {
  message: string;
  code?: string | null;
} | null;


export type PlatformCommentRow = {
  id: string;
  platform: Platform;
  connection_id: string;
  content_item_id: string;
  external_comment_id: string;
  author_username: string | null;
  author_display_name: string | null;
  text: string;
  commented_at: string;
  like_count: number;
  is_reply: boolean;
  parent_comment_external_id: string | null;
  raw_payload: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type SparkThreadRow = {
  id: string;
  title: string;
  agent_type?: AgentType | null;
  platform: Platform;
  connection_id: string | null;
  created_at: string;
  updated_at: string;
};

export type SparkMessageRow = {
  id: string;
  thread_id: string;
  role: "system" | "user" | "assistant";
  content: string;
  model: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
};
