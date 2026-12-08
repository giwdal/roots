-- A letter template's language: the filled values (dates, amounts, term sentences) follow it, not the viewer's language.
alter table public.letter_templates add column locale text not null default 'de' check (locale in ('de', 'en'));
