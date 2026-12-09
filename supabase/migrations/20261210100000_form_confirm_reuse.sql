-- Double opt-in links stay usable for 30 days: confirmed_at marks the confirmation (claimed once), the token stays so a
-- later click signs the person in again and continues to the form's next step.
alter table public.form_submissions add column confirmed_at timestamptz;
