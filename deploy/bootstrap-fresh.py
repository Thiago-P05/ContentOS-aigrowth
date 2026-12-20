#!/usr/bin/env python3
"""Emit a single transactional psql script for a *fresh* Supabase project only."""
from pathlib import Path
import hashlib
import sys

root = Path(__file__).resolve().parent.parent
migrations = root / "supabase/migrations"
# Full names matter: several legacy migrations share a short numeric prefix.
order = """
20260326_init.sql
20260326_embeddings_3072.sql
20260328_oauth_connections.sql
20260330_phase2_performance.sql
20260331_comments_and_spark.sql
20260403_platform_metric_expansion.sql
20260403_spark_agent_type.sql
20260404_connection_briefs_and_strategic_analysis.sql
20260409_remove_youtube_support.sql
20260419_content_assistant_agent.sql
20260422_reel_transcription_status.sql
20260424_competition_analysis.sql
20260424_two_agents_only.sql
20260426_automations.sql
20260430_super_assistant_automation.sql
20260504_lock_down_public_access.sql
20260724_youtube_support.sql
20260724_tiktok_account_metrics.sql
20260725030445_add_agent_settings.sql
20260725090000_mcp_audit_events.sql
20260726232921_remove_content_assistant.sql
20260805212932_add_content_scripts.sql
20260805231510_link_scripts_content_items.sql
20260805234442_add_content_item_format.sql
20260808230935_add_script_assets_storage.sql
20260904040000_add_sync_execution_lock.sql
20260904050000_add_script_workflow_columns.sql
20260904183500_restrict_sync_lock_function_access.sql
20260904184000_optimize_foreign_key_indexes.sql
20260904210000_enforce_unique_script_content_association.sql
20260904220000_replace_content_script_association.sql
20260904221000_restrict_content_script_association_function.sql
20261121230000_create_workspaces.sql
20261121231000_add_private_workspace_logos.sql
20261121232000_add_workspace_connections.sql
20261121233000_create_workspace_credentials.sql
20261121234000_workspace_connection_app_provenance.sql
20261123143820_nullable_script_workflow_column.sql
20261123145107_workspace_openrouter_models.sql
20261123173106_script_publish_jobs_and_private_media.sql
20261124210903_standalone_publications.sql
20261129033334_dashboard_schedule.sql
20261209160000_mcp_oauth_hook.sql
20261209215901_content_item_script_links.sql
20261213120000_transcript_link_requests.sql
20261219120000_copy_linked_script_format.sql
20261219130000_sync_script_formats.sql
""".split()

if set(order) != {p.name for p in migrations.glob("*.sql")} or len(order) != len(set(order)):
    sys.exit("Migration list differs from files: review dependencies and update bootstrap before use.")

exceptions = {
    "20260409_remove_youtube_support.sql": "d6198a774980f876e62001dd758731cc450da7cda4d16c35a2efcdd54575aea5",
    "20260904184000_optimize_foreign_key_indexes.sql": "448457aafb4ad9adbef9e10aaebe39c5b0c5fc7abe99b671068d0c053468e355",
}
parts = []
for name in order:
    raw = (migrations / name).read_bytes()
    if name in exceptions and hashlib.sha256(raw).hexdigest() != exceptions[name]:
        sys.exit(f"{name} changed: review fresh-only exception before updating its checksum.")
    # Several historical files carry their own BOM. A concatenated psql stream
    # must strip each file's leading BOM, not just the first one.
    sql = raw.decode("utf-8-sig")
    if name == "20260409_remove_youtube_support.sql":
        # platform_daily_insights is first introduced later; it cannot contain data.
        sql = sql.replace("delete from public.platform_daily_insights\nwhere platform = 'youtube';\n", "", 1)
    elif name == "20260904184000_optimize_foreign_key_indexes.sql":
        # Other indexes reference objects/columns absent from this repository's fresh schema.
        sql = """create index if not exists mcp_audit_events_connection_id_idx
  on public.mcp_audit_events (connection_id);
drop index if exists public.idx_platform_daily_insights_connection_date;
"""
    elif name == "20261124210903_standalone_publications.sql":
        # Keep the outer bootstrap transaction intact.
        if not sql.startswith("begin;\n") or not sql.rstrip().endswith("commit;"):
            sys.exit(f"{name} transaction boundaries changed: review bootstrap.")
        sql = sql[len("begin;\n"):].rstrip()[:-len("commit;")] + "\n"
    parts.append(f"\n-- {name}\n{sql}\n")

guard = r"""
\set ON_ERROR_STOP on
begin;
do $$
begin
  if exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')
      and not exists (
        select 1 from pg_depend d where d.classid = 'pg_class'::regclass
          and d.objid = c.oid and d.deptype = 'e'
      )
  ) then
    raise exception 'FRESH ONLY: public schema already contains relations; aborting';
  end if;
end $$;
"""
print(guard + "".join(parts) + "\n-- legacy service grants\n" +
      (root / "deploy/legacy-service-grants.sql").read_text() + "\ncommit;")
