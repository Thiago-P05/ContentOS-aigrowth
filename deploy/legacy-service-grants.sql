-- Explicit PostgREST privileges for the legacy server-side repository.
-- Does not grant anything to anon/authenticated or change their RLS policies.
grant usage on schema public to service_role;
grant select, insert, update, delete on
  public.content_items, public.content_metric_snapshots, public.content_text_assets,
  public.ai_insights, public.embeddings, public.sync_runs,
  public.platform_connections, public.platform_comments, public.platform_daily_insights,
  public.platform_connection_briefs, public.competitor_profiles,
  public.competitor_analysis_runs, public.competitor_content_snapshots,
  public.automation_runs, public.automation_outputs, public.automation_run_items,
  public.content_scripts, public.script_workflow_columns
to service_role;
grant select on public.latest_content_metric_snapshots to service_role;
grant select, insert on public.mcp_audit_events to service_role;
