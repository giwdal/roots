-- Form invites → personal form links: not only invitations. A form with settings.access = 'link' opens only through
-- one (/f/<slug>?l=<token>), made by the team, the API or an automation step (e.g. after a purchase).
alter table public.form_invites rename to form_links;
alter index public.form_invites_form rename to form_links_form;
alter index public.form_invites_org rename to form_links_org;
alter index public.form_invites_submission rename to form_links_submission;
alter policy "members view form invites" on public.form_links rename to "members view form links";
alter policy "managers add form invites" on public.form_links rename to "managers add form links";
alter policy "managers delete form invites" on public.form_links rename to "managers delete form links";
-- The run's person, so a link from an automation or a contact page knows who it was for.
alter table public.form_links add column contact_id uuid references public.contacts on delete set null;
create index form_links_contact on public.form_links (contact_id);
