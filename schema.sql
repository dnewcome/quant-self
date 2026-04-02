-- Run this in the Supabase SQL editor for your project.

-- Entries table: one row per trackable event/log entry
create table if not exists entries (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references auth.users(id) on delete cascade,
  timestamp   timestamptz not null default now(),
  category    text not null,         -- e.g. 'fitbit', 'journal', 'workout', 'finance'
  value       jsonb,                 -- flexible payload: steps, notes, amount, etc.
  is_public   boolean not null default false,
  created_at  timestamptz not null default now()
);

-- Index for heatmap queries (date range + public filter)
create index if not exists entries_timestamp_public
  on entries (timestamp, is_public);

-- Index for per-user queries on authenticated dashboard
create index if not exists entries_user_timestamp
  on entries (user_id, timestamp);

-- Enable Row Level Security
alter table entries enable row level security;

-- Public can read entries marked is_public = true
create policy "Public entries are readable by anyone"
  on entries for select
  using (is_public = true);

-- Authenticated users can read all their own entries
create policy "Users can read own entries"
  on entries for select
  to authenticated
  using (auth.uid() = user_id);

-- Authenticated users can insert their own entries
create policy "Users can insert own entries"
  on entries for insert
  to authenticated
  with check (auth.uid() = user_id);

-- Authenticated users can update their own entries
create policy "Users can update own entries"
  on entries for update
  to authenticated
  using (auth.uid() = user_id);

-- Authenticated users can delete their own entries
create policy "Users can delete own entries"
  on entries for delete
  to authenticated
  using (auth.uid() = user_id);

-- Unique index for Fitbit sync upserts: one record per user/category/day
-- Fitbit sync always writes timestamps as YYYY-MM-DDT12:00:00Z (noon UTC)
create unique index if not exists entries_user_category_timestamp
  on entries (user_id, category, timestamp);

-- ---------------------------------------------------------------------------
-- User integrations: stores OAuth tokens for external services (Fitbit, etc.)
-- ---------------------------------------------------------------------------
create table if not exists user_integrations (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users(id) on delete cascade,
  provider         text not null,         -- e.g. 'fitbit'
  access_token     text not null,
  refresh_token    text not null,
  expires_at       timestamptz not null,
  provider_user_id text,                  -- e.g. Fitbit user ID
  scope            text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique(user_id, provider)
);

alter table user_integrations enable row level security;

create policy "Users can manage own integrations"
  on user_integrations for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
