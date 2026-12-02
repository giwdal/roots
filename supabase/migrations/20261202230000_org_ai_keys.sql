-- Sprout's own AI keys belong to the org, not to a person: people who manage integrations add them (Settings →
-- Organisation → KI), Sprout offers their models to the whole team. The key lives in Vault, the row keeps a hint and the
-- models. People connect their own AI only through MCP (orgs.allow_ai). Personal keys (ai_keys) are no longer used.
create table public.org_ai_keys (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs on delete cascade,
  provider text not null check (provider in ('anthropic', 'openai', 'google', 'xai')),
  hint text not null default '' check (length(hint) <= 20),
  secret_id uuid,
  models jsonb not null default '[]' check (jsonb_typeof(models) = 'array'),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  unique (org_id, provider)
);
select public.enable_audit('public.org_ai_keys');
alter table public.org_ai_keys enable row level security;
revoke all on public.org_ai_keys from anon;
revoke insert, update, delete on public.org_ai_keys from authenticated;
-- The team sees which providers/models exist (Sprout's picker); never the key (Vault).
create policy "members see org ai keys" on public.org_ai_keys for select to authenticated using (public.is_member(org_id));

create function public.save_org_ai_key(p_org uuid, p_provider text, p_key text, p_hint text, p_models jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_secret uuid;
begin
  if not public.has_perm(p_org, 'org.integrations.manage') then raise exception 'not_allowed'; end if;
  select secret_id into v_secret from public.org_ai_keys where org_id = p_org and provider = p_provider;
  if v_secret is null then v_secret := vault.create_secret(p_key, 'org_ai_key:' || p_org || ':' || p_provider);
  else perform vault.update_secret(v_secret, p_key); end if;
  insert into public.org_ai_keys (org_id, provider, hint, secret_id, models) values (p_org, p_provider, left(p_hint, 20), v_secret, coalesce(p_models, '[]'))
  on conflict (org_id, provider) do update set hint = excluded.hint, secret_id = excluded.secret_id, models = excluded.models, updated_at = now();
end $$;

create function public.delete_org_ai_key(p_org uuid, p_provider text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_secret uuid;
begin
  if not public.has_perm(p_org, 'org.integrations.manage') then raise exception 'not_allowed'; end if;
  delete from public.org_ai_keys where org_id = p_org and provider = p_provider returning secret_id into v_secret;
  if v_secret is not null then delete from vault.secrets where id = v_secret; end if;
end $$;

create function public.get_org_ai_key(p_org uuid, p_provider text) returns text
language sql stable security definer set search_path = '' as $$
  select s.decrypted_secret from public.org_ai_keys k join vault.decrypted_secrets s on s.id = k.secret_id
  where k.org_id = p_org and k.provider = p_provider;
$$;

revoke execute on function public.save_org_ai_key(uuid, text, text, text, jsonb), public.delete_org_ai_key(uuid, text) from public, anon;
grant execute on function public.save_org_ai_key(uuid, text, text, text, jsonb), public.delete_org_ai_key(uuid, text) to authenticated;
revoke execute on function public.get_org_ai_key(uuid, text) from public, anon, authenticated;
grant execute on function public.get_org_ai_key(uuid, text) to service_role;
