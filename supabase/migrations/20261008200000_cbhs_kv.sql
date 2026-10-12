-- CanBlackHomeScraper (hosted mode): a tiny key/value store for the web
-- app's state -- checked-off assignments, disconnected sources, and the
-- (app-encrypted) credentials each source was connected with.
--
-- Shares a Supabase project with other apps, so everything is prefixed
-- `cbhs_`. Nothing here is reachable through the public API directly: the
-- tables have RLS on with no policies, and the functions below only work
-- when called with the server's secret key (CBHS_DB_KEY on Vercel), whose
-- SHA-256 is stored in cbhs_access. Set it once with:
--   insert into public.cbhs_access (key_hash)
--   values (encode(extensions.digest('<CBHS_DB_KEY>', 'sha256'), 'hex'));

create table public.cbhs_access (
  key_hash text primary key
);
alter table public.cbhs_access enable row level security;

create table public.cbhs_kv (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.cbhs_kv enable row level security;

create or replace function public.cbhs_check(p_secret text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.cbhs_access
    where key_hash = encode(extensions.digest(p_secret, 'sha256'), 'hex')
  ) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.cbhs_kv_get(p_secret text, p_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.cbhs_check(p_secret);
  return (select value from public.cbhs_kv where key = p_key);
end;
$$;

create or replace function public.cbhs_kv_set(p_secret text, p_key text, p_value jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.cbhs_check(p_secret);
  if p_value is null then
    delete from public.cbhs_kv where key = p_key;
  else
    insert into public.cbhs_kv (key, value, updated_at)
    values (p_key, p_value, now())
    on conflict (key) do update set value = excluded.value, updated_at = now();
  end if;
end;
$$;

-- Only the key/value functions are callable; the check is internal.
revoke execute on function public.cbhs_check(text) from public, anon, authenticated;
revoke execute on function public.cbhs_kv_get(text, text) from public;
revoke execute on function public.cbhs_kv_set(text, text, jsonb) from public;
grant execute on function public.cbhs_kv_get(text, text) to anon, authenticated;
grant execute on function public.cbhs_kv_set(text, text, jsonb) to anon, authenticated;
