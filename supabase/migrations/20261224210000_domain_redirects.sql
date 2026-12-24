-- Earlier addresses of an org's site (after moving to another domain): they stay on the Vercel project as redirects to
-- the org's domain, so links in mails already sent keep working.
alter table public.org_domains add column redirects text[] not null default '{}';
