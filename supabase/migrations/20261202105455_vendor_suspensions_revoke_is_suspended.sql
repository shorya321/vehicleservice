-- is_vendor_suspended is only called from SECURITY DEFINER code and the
-- service role; nothing needs it over /rest/v1/rpc.
revoke all on function public.is_vendor_suspended(uuid) from public, anon, authenticated;
grant execute on function public.is_vendor_suspended(uuid) to service_role;
