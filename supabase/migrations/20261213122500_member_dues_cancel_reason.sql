-- Why a due was cancelled: 'pause' = by an additional membership's pause (may be repriced); null = by hand (stays cancelled).
alter table public.member_dues add column cancel_reason text check (cancel_reason in ('pause'));
