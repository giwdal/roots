-- Auto signature: the org's signature image (Finanzen › Einstellungen, PNG in the images bucket under orgs/<org>/)
-- and per letter template whether it is placed at {signature} (with place + date at {signed_on}).
alter table public.org_billing add column signature_path text;
alter table public.letter_templates add column sign boolean not null default false;
