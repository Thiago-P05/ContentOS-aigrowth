revoke all on function public.acquire_sync_execution_lock(uuid, integer) from public, anon, authenticated;
revoke all on function public.release_sync_execution_lock(uuid) from public, anon, authenticated;

grant execute on function public.acquire_sync_execution_lock(uuid, integer) to service_role;
grant execute on function public.release_sync_execution_lock(uuid) to service_role;
