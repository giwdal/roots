-- Forwarding earlier addresses was not built after all: the column goes again.
alter table public.org_domains drop column redirects;
