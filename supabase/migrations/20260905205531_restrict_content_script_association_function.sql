revoke all on function public.replace_content_script_association(uuid, uuid, uuid) from public;
revoke all on function public.replace_content_script_association(uuid, uuid, uuid) from anon;
revoke all on function public.replace_content_script_association(uuid, uuid, uuid) from authenticated;

grant execute on function public.replace_content_script_association(uuid, uuid, uuid) to service_role;
