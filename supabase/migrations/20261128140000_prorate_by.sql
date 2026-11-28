-- Pro-rata on joining: how the joining month counts (whole month, thirds, days). The public form gets it so the
-- sign-up form can show the first amount before paying.
alter table public.membership_types add column prorate_by text not null default 'months' check (prorate_by in ('months', 'thirds', 'days'));

create or replace function public.public_form(p_org uuid, p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', f.id, 'title', f.title, 'intro', f.intro, 'purpose', f.purpose, 'elements', f.elements, 'success_text', f.success_text,
    'custom_fields', coalesce((select jsonb_agg(jsonb_build_object('key', c.key, 'label', c.label, 'type', c.type, 'options', c.options))
      from public.custom_fields c where c.org_id = f.org_id and c.entity = 'contacts'
        and exists (select 1 from jsonb_array_elements(f.elements) e where e->>'field' = 'custom.' || c.key)), '[]'),
    'types', case when f.purpose = 'membership' then coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'fee_cents', t.fee_cents, 'interval', t.interval, 'entry_fee_cents', t.entry_fee_cents, 'prorate', t.prorate, 'prorate_by', t.prorate_by) order by t.name)
      from public.membership_types t where t.org_id = f.org_id and t.active), '[]') else '[]' end,
    'creditor', case when f.purpose = 'membership' then (select jsonb_build_object('name', s.creditor_name, 'id', s.creditor_id)
      from public.member_settings s where s.org_id = f.org_id) end
  )
  from public.forms f
  where f.org_id = p_org and f.slug = p_slug and f.status = 'published' and f.deleted_at is null
    and public.module_enabled(f.org_id, 'forms') and public.org_alive(f.org_id)
$$;
