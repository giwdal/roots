-- Form invites: a form with settings.invite_only opens only through a personal link (/f/<slug>?i=<token>). The team
-- creates one per person (email + name prefill the form); the link works once (used_at) and for 30 days.
-- Checked and used by the public server action with the service role; people manage them in the App.
create table public.form_invites (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs on delete cascade,
  form_id uuid not null references public.forms on delete cascade,
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  email text check (length(email) <= 320),
  first_name text check (length(first_name) <= 100),
  last_name text check (length(last_name) <= 100),
  expires_at timestamptz not null default now() + interval '30 days',
  used_at timestamptz,
  submission_id uuid references public.form_submissions on delete set null,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid
);
create index form_invites_form on public.form_invites (form_id, created_at desc);
create index form_invites_org on public.form_invites (org_id);
create index form_invites_submission on public.form_invites (submission_id);
select public.enable_audit('public.form_invites');

alter table public.form_invites enable row level security;
revoke all on public.form_invites from anon;
create policy "members view form invites" on public.form_invites for select to authenticated
  using (public.module_enabled(org_id, 'forms') and public.has_perm(org_id, 'forms.view'));
create policy "managers add form invites" on public.form_invites for insert to authenticated
  with check (public.module_enabled(org_id, 'forms') and public.has_perm(org_id, 'forms.manage')
    and exists (select 1 from public.forms f where f.id = form_id and f.org_id = form_invites.org_id));
create policy "managers delete form invites" on public.form_invites for delete to authenticated
  using (public.module_enabled(org_id, 'forms') and public.has_perm(org_id, 'forms.manage'));
