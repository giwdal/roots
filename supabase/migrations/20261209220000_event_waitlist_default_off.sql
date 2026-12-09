-- The waiting list is opt-in: new events start without it (switch on in Tickets when an event can sell out).
alter table public.events alter column waitlist set default false;
