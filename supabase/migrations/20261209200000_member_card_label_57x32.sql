-- Member card PDF: Dymo 11354 / S0722540 (57 × 32 mm multi-purpose labels) as a fourth label roll.
-- The old check was declared inline with the column, so look its name up instead of guessing it.
do $$
declare c text;
begin
  for c in select conname from pg_constraint
    where conrelid = 'public.member_settings'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%card_label%'
  loop
    execute format('alter table public.member_settings drop constraint %I', c);
  end loop;
end $$;
alter table public.member_settings
  add constraint member_settings_card_label_check check (card_label in ('s0929100', 's0722560', 's0929110', 's0722540'));

-- 57 × 32 mm is the standard roll now. Orgs still on the old default (the feature is one day old, nobody picked it on
-- purpose) move with it.
alter table public.member_settings alter column card_label set default 's0722540';
update public.member_settings set card_label = 's0722540' where card_label = 's0929100';
