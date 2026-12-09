-- Member card PDF: the Dymo label roll the org prints on (src/members/card-pdf.ts LABELS).
alter table public.member_settings
  add column card_label text not null default 's0929100'
  check (card_label in ('s0929100', 's0722560', 's0929110'));
