-- Second step, pushed once the App no longer reads these columns (the code of the same change is live).
alter table public.memberships drop column paused_by;
alter table public.member_dues drop column cancel_reason;
