-- The signature belongs to letters in general, not to the invoice settings: store it on the org (not anon-readable).
alter table public.orgs add column signature_path text;
alter table public.org_billing drop column signature_path;
