-- A contact's language (ISO 639-1, the list lives in src/lib/languages.ts).
alter table public.contacts add column language text check (language ~ '^[a-z]{2}$');
