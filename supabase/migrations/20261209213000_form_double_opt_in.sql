-- Double opt-in for forms: a submission waits as `pending` (with a one-time confirm token) until the person clicks the
-- link in the confirmation mail; only then the contact / membership is made and form.submitted fires.
alter table public.form_submissions drop constraint form_submissions_status_check;
alter table public.form_submissions add constraint form_submissions_status_check check (status in ('pending', 'new', 'accepted', 'rejected'));
alter table public.form_submissions add column confirm_token text unique;
create index form_submissions_pending on public.form_submissions (created_at) where status = 'pending';

-- When the person proved the address (double opt-in confirmed).
alter table public.contacts add column email_confirmed_at timestamptz;

-- form.submitted: on insert unless pending, or when a pending one gets confirmed.
create or replace function public.form_submissions_emit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.status = 'pending' then return null; end if;
  if tg_op = 'UPDATE' and not (old.status = 'pending' and new.status <> 'pending') then return null; end if;
  perform public.emit_event(new.org_id, 'form.submitted', jsonb_build_object('submission_id', new.id, 'form_id', new.form_id,
    'form', (select title from public.forms where id = new.form_id), 'email', new.email,
    'name', nullif(trim(concat_ws(' ', new.data->'contact'->>'first_name', new.data->'contact'->>'last_name')), '')),
    'form_submissions', new.id::text);
  return null;
end $$;
revoke execute on function public.form_submissions_emit() from public, anon, authenticated;
drop trigger form_submissions_emit on public.form_submissions;
create trigger form_submissions_emit after insert or update of status on public.form_submissions for each row execute function public.form_submissions_emit();
