create index if not exists ai_insights_organization_id_idx
  on public.ai_insights (organization_id);

create index if not exists content_metric_snapshots_organization_id_idx
  on public.content_metric_snapshots (organization_id);

create index if not exists mcp_audit_events_connection_id_idx
  on public.mcp_audit_events (connection_id);

create index if not exists organization_members_user_id_idx
  on public.organization_members (user_id);

create index if not exists platform_connection_briefs_organization_id_idx
  on public.platform_connection_briefs (organization_id);

create index if not exists scheduled_content_published_content_id_idx
  on public.scheduled_content (published_content_id);

drop index if exists public.idx_platform_daily_insights_connection_date;
