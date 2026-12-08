-- CrowBound (Valdecuervo) Supabase Cloud Sync Schema
-- Run once in the Supabase SQL Editor (linked via Vercel Storage -> Supabase)

create table if not exists public.crowbound_worlds (
  sync_code text primary key,
  settlement_name text not null default 'Valdecuervo',
  day integer not null default 1,
  population integer not null default 4,
  state_json jsonb not null,
  updated_at timestamptz not null default now()
);

create index if not exists idx_crowbound_worlds_updated_at
  on public.crowbound_worlds (updated_at desc);

alter table public.crowbound_worlds enable row level security;

-- Allow serverless service-role full access, and optional anon access scoped by sync_code
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'crowbound_worlds'
      and policyname = 'crowbound_sync_code_rw'
  ) then
    create policy crowbound_sync_code_rw
      on public.crowbound_worlds
      for all
      using (true)
      with check (length(sync_code) >= 4 and length(sync_code) <= 16);
  end if;
end $$;
