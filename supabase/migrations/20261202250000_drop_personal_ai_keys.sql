-- Personal Sprout keys are replaced by org keys (org_ai_keys); drop them and their Vault secrets.
delete from vault.secrets where id in (select secret_id from public.ai_keys);
drop function public.save_ai_key(text, text, text, jsonb);
drop function public.delete_ai_key(text);
drop function public.get_ai_key(uuid, text);
drop table public.ai_keys;
