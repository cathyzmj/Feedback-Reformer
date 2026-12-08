-- Run once in Supabase: SQL editor → New query → paste → Run.
-- The app talks to these tables only from server routes, using the service-role key.

create table if not exists responses (
  id text primary key,
  source text not null check (source in ('sim', 'real')),
  variant text not null check (variant in ('A', 'B')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  effort_score int,
  band text,
  modules_completed int not null default 0,
  sim_is_careless boolean,
  record jsonb not null
);
create index if not exists responses_source_idx on responses (source);
create index if not exists responses_updated_idx on responses (updated_at desc);

create table if not exists counters (
  name text primary key,
  value bigint not null default 0
);
insert into counters (name, value) values ('ab', 0) on conflict do nothing;

-- Atomic counter for alternating A/B assignment
create or replace function next_ab() returns bigint
language sql as $$
  update counters set value = value + 1 where name = 'ab' returning value;
$$;

create table if not exists analysis_cache (
  id int primary key,
  data jsonb not null
);

-- Lock the tables to the service role: no access with the public anon key.
alter table responses enable row level security;
alter table counters enable row level security;
alter table analysis_cache enable row level security;

-- 3D playtest runs. summary = everything except samples (small, for the
-- dashboard list); samples = the movement trace (only loaded for replays).
create table if not exists playtest_runs (
  id text primary key,
  source text not null check (source in ('sim', 'real')),
  variant text not null check (variant in ('A', 'B')),
  live boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  summary jsonb not null,
  samples jsonb not null
);
create index if not exists playtest_runs_updated_idx on playtest_runs (updated_at desc);
alter table playtest_runs enable row level security;
