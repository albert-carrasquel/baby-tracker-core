-- ============================================================================
-- Baby Tracker Core (MVP) — Hardened Supabase PostgreSQL Schema & RLS (S7-T1)
-- ============================================================================
-- SECURITY RULES (docs/spec.md Sec. 2.1):
--   1. Zero PII, zero real emails, and zero production UUIDs in this file.
--   2. ENABLE ROW LEVEL SECURITY on EVERY table; no USING (true) policies.
--   3. baby_caregivers is strictly READ-ONLY (SELECT own rows) for clients.
--   4. baby_events enforces USING + WITH CHECK, created_by = auth.uid() on
--      INSERT, immutable identity columns on UPDATE, no physical DELETE,
--      payload <= 4096 bytes, and updated_at <= now() + 5 minutes.
--   5. syncStatus is strictly client-local (NOT stored in Supabase).
--
-- POST-SETUP CHECKLIST IN SUPABASE DASHBOARD:
--   a) Create the 2 caregiver accounts manually in Authentication -> Users.
--   b) Disable public registrations: Authentication -> Providers -> Email ->
--      turn OFF "Enable Sign Ups" (or "Allow new users to sign up").
--   c) Insert 1 row into public.babies and 2 rows into public.baby_caregivers
--      from the SQL Editor (service role) using your real user UUIDs.
--   d) Copy Project URL, Publishable/Anon Key, and Baby UUID into `.env.local`
--      (NEVER commit `.env.local` and NEVER use service_role / sb_secret_*).
-- ============================================================================

create table if not exists public.babies (
  id uuid primary key default gen_random_uuid(),
  label text not null default 'Bebe' check (char_length(label) between 1 and 80),
  created_at timestamptz not null default now()
);

create table if not exists public.baby_caregivers (
  baby_id uuid not null references public.babies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (baby_id, user_id)
);

create table if not exists public.baby_events (
  id uuid primary key,
  baby_id uuid not null references public.babies(id) on delete cascade,
  type text not null check (
    type in (
      'feeding_breast',
      'feeding_bottle',
      'pumping',
      'sleep',
      'diaper',
      'health_temp',
      'health_growth',
      'health_med',
      'note'
    )
  ),
  started_at timestamptz not null,
  ended_at timestamptz null check (ended_at is null or ended_at >= started_at),
  payload jsonb not null check (
    jsonb_typeof(payload) = 'object'
    and pg_column_size(payload) <= 4096
  ),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null,
  updated_at timestamptz not null check (updated_at <= now() + interval '5 minutes'),
  deleted_at timestamptz null
);

create index if not exists idx_baby_events_baby_updated
  on public.baby_events (baby_id, updated_at desc);

create index if not exists idx_baby_events_baby_started
  on public.baby_events (baby_id, started_at desc);

-- Enforce immutability of identity columns and server-side LWW on UPDATE
-- (prevents moving an event across babies, forging created_by, or overwriting
-- a newer server version with a stale offline edit).
create or replace function public.enforce_baby_event_immutability()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id <> old.id
     or new.baby_id <> old.baby_id
     or new.created_by <> old.created_by
     or new.created_at <> old.created_at then
    raise exception 'Immutable columns (id, baby_id, created_by, created_at) cannot be modified';
  end if;

  if new.updated_at < old.updated_at then
    return old;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_baby_events_immutable on public.baby_events;
create trigger trg_baby_events_immutable
  before update on public.baby_events
  for each row
  execute function public.enforce_baby_event_immutability();

-- ============================================================================
-- Row Level Security (RLS) & Least-Privilege Grants
-- ============================================================================

alter table public.babies enable row level security;
alter table public.baby_caregivers enable row level security;
alter table public.baby_events enable row level security;

-- Deny all anon access and deny physical DELETE / caregiver writes from client.
revoke all on public.babies from anon;
revoke all on public.baby_caregivers from anon;
revoke all on public.baby_events from anon;

revoke insert, update, delete on public.babies from authenticated;
revoke insert, update, delete on public.baby_caregivers from authenticated;
revoke delete on public.baby_events from authenticated;

-- 1. baby_caregivers: authenticated users can ONLY read their own links.
drop policy if exists "caregivers_select_own" on public.baby_caregivers;
create policy "caregivers_select_own"
  on public.baby_caregivers
  for select
  to authenticated
  using (user_id = auth.uid());

-- 2. babies: authenticated caregivers can ONLY read babies they belong to.
drop policy if exists "babies_select_caregiver" on public.babies;
create policy "babies_select_caregiver"
  on public.babies
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.baby_caregivers bc
      where bc.baby_id = babies.id
        and bc.user_id = auth.uid()
    )
  );

-- 3. baby_events: SELECT / INSERT / UPDATE restricted to linked caregivers.
drop policy if exists "events_select_caregiver" on public.baby_events;
create policy "events_select_caregiver"
  on public.baby_events
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.baby_caregivers bc
      where bc.baby_id = baby_events.baby_id
        and bc.user_id = auth.uid()
    )
  );

drop policy if exists "events_insert_caregiver" on public.baby_events;
create policy "events_insert_caregiver"
  on public.baby_events
  for insert
  to authenticated
  with check (
    created_by = auth.uid()
    and exists (
      select 1
      from public.baby_caregivers bc
      where bc.baby_id = baby_events.baby_id
        and bc.user_id = auth.uid()
    )
  );

drop policy if exists "events_update_caregiver" on public.baby_events;
create policy "events_update_caregiver"
  on public.baby_events
  for update
  to authenticated
  using (
    exists (
      select 1
      from public.baby_caregivers bc
      where bc.baby_id = baby_events.baby_id
        and bc.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1
      from public.baby_caregivers bc
      where bc.baby_id = baby_events.baby_id
        and bc.user_id = auth.uid()
    )
  );


-- =====================================================================
-- 4. baby_list_items (Slice 10: Shared Shopping & To-Do Lists)
-- =====================================================================
create table if not exists public.baby_list_items (
  id uuid primary key,
  baby_id uuid not null references public.babies(id) on delete cascade,
  list_kind text not null check (list_kind in ('shopping', 'todo')),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  note text check (note is null or char_length(note) <= 240),
  completed boolean not null default false,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
    check (updated_at <= now() + interval '5 minutes'),
  deleted_at timestamptz
);

create index if not exists idx_baby_list_items_baby_updated
  on public.baby_list_items (baby_id, updated_at desc);

alter table public.baby_list_items enable row level security;

create or replace function public.enforce_baby_list_items_update_guard()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.id <> old.id
     or new.baby_id <> old.baby_id
     or new.created_by <> old.created_by
     or new.created_at <> old.created_at then
    raise exception 'Immutable identity columns cannot be modified.';
  end if;

  if new.updated_at < old.updated_at then
    return old;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_baby_list_items_update_guard on public.baby_list_items;
create trigger trg_baby_list_items_update_guard
  before update on public.baby_list_items
  for each row
  execute function public.enforce_baby_list_items_update_guard();

revoke delete on public.baby_list_items from authenticated, anon;

drop policy if exists "list_items_select_caregiver" on public.baby_list_items;
create policy "list_items_select_caregiver"
  on public.baby_list_items
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.baby_caregivers bc
      where bc.baby_id = baby_list_items.baby_id
        and bc.user_id = auth.uid()
    )
  );

drop policy if exists "list_items_insert_caregiver" on public.baby_list_items;
create policy "list_items_insert_caregiver"
  on public.baby_list_items
  for insert
  to authenticated
  with check (
    created_by = auth.uid()
    and exists (
      select 1
      from public.baby_caregivers bc
      where bc.baby_id = baby_list_items.baby_id
        and bc.user_id = auth.uid()
    )
  );

drop policy if exists "list_items_update_caregiver" on public.baby_list_items;
create policy "list_items_update_caregiver"
  on public.baby_list_items
  for update
  to authenticated
  using (
    exists (
      select 1
      from public.baby_caregivers bc
      where bc.baby_id = baby_list_items.baby_id
        and bc.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1
      from public.baby_caregivers bc
      where bc.baby_id = baby_list_items.baby_id
        and bc.user_id = auth.uid()
    )
  );


-- =====================================================================
-- 5. baby_inventory_items (Slice 11: Consumables Stock / Inventory)
-- =====================================================================
create table if not exists public.baby_inventory_items (
  id uuid primary key,
  baby_id uuid not null references public.babies(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  quantity integer not null check (quantity between 0 and 9999),
  unit text check (unit is null or char_length(unit) <= 24),
  low_threshold integer check (low_threshold is null or low_threshold between 0 and 9999),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
    check (updated_at <= now() + interval '5 minutes'),
  deleted_at timestamptz
);

create index if not exists idx_baby_inventory_items_baby_updated
  on public.baby_inventory_items (baby_id, updated_at desc);

alter table public.baby_inventory_items enable row level security;

create or replace function public.enforce_baby_inventory_items_update_guard()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.id <> old.id
     or new.baby_id <> old.baby_id
     or new.created_by <> old.created_by
     or new.created_at <> old.created_at then
    raise exception 'Immutable identity columns cannot be modified.';
  end if;

  if new.updated_at < old.updated_at then
    return old;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_baby_inventory_items_update_guard on public.baby_inventory_items;
create trigger trg_baby_inventory_items_update_guard
  before update on public.baby_inventory_items
  for each row
  execute function public.enforce_baby_inventory_items_update_guard();

revoke delete on public.baby_inventory_items from authenticated, anon;

drop policy if exists "inventory_items_select_caregiver" on public.baby_inventory_items;
create policy "inventory_items_select_caregiver"
  on public.baby_inventory_items
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.baby_caregivers bc
      where bc.baby_id = baby_inventory_items.baby_id
        and bc.user_id = auth.uid()
    )
  );

drop policy if exists "inventory_items_insert_caregiver" on public.baby_inventory_items;
create policy "inventory_items_insert_caregiver"
  on public.baby_inventory_items
  for insert
  to authenticated
  with check (
    created_by = auth.uid()
    and exists (
      select 1
      from public.baby_caregivers bc
      where bc.baby_id = baby_inventory_items.baby_id
        and bc.user_id = auth.uid()
    )
  );

drop policy if exists "inventory_items_update_caregiver" on public.baby_inventory_items;
create policy "inventory_items_update_caregiver"
  on public.baby_inventory_items
  for update
  to authenticated
  using (
    exists (
      select 1
      from public.baby_caregivers bc
      where bc.baby_id = baby_inventory_items.baby_id
        and bc.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1
      from public.baby_caregivers bc
      where bc.baby_id = baby_inventory_items.baby_id
        and bc.user_id = auth.uid()
    )
  );


-- =====================================================================
-- 6. baby_care_milestones (Slice 13: Checkups & Vaccines Checklist)
-- =====================================================================
create table if not exists public.baby_care_milestones (
  id uuid primary key,
  baby_id uuid not null references public.babies(id) on delete cascade,
  stage text not null check (char_length(btrim(stage)) between 1 and 40),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  completed boolean not null default false,
  completed_date text check (completed_date is null or completed_date ~ '^\d{4}-\d{2}-\d{2}$'),
  note text check (note is null or char_length(note) <= 240),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
    check (updated_at <= now() + interval '5 minutes'),
  deleted_at timestamptz
);

create index if not exists idx_baby_care_milestones_baby_updated
  on public.baby_care_milestones (baby_id, updated_at desc);

alter table public.baby_care_milestones enable row level security;

create or replace function public.enforce_baby_care_milestones_update_guard()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.id <> old.id
     or new.baby_id <> old.baby_id
     or new.created_by <> old.created_by
     or new.created_at <> old.created_at then
    raise exception 'Immutable identity columns cannot be modified.';
  end if;

  if new.updated_at < old.updated_at then
    return old;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_baby_care_milestones_update_guard on public.baby_care_milestones;
create trigger trg_baby_care_milestones_update_guard
  before update on public.baby_care_milestones
  for each row
  execute function public.enforce_baby_care_milestones_update_guard();

revoke delete on public.baby_care_milestones from authenticated, anon;

drop policy if exists "care_milestones_select_caregiver" on public.baby_care_milestones;
create policy "care_milestones_select_caregiver"
  on public.baby_care_milestones
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.baby_caregivers bc
      where bc.baby_id = baby_care_milestones.baby_id
        and bc.user_id = auth.uid()
    )
  );

drop policy if exists "care_milestones_insert_caregiver" on public.baby_care_milestones;
create policy "care_milestones_insert_caregiver"
  on public.baby_care_milestones
  for insert
  to authenticated
  with check (
    created_by = auth.uid()
    and exists (
      select 1
      from public.baby_caregivers bc
      where bc.baby_id = baby_care_milestones.baby_id
        and bc.user_id = auth.uid()
    )
  );

drop policy if exists "care_milestones_update_caregiver" on public.baby_care_milestones;
create policy "care_milestones_update_caregiver"
  on public.baby_care_milestones
  for update
  to authenticated
  using (
    exists (
      select 1
      from public.baby_caregivers bc
      where bc.baby_id = baby_care_milestones.baby_id
        and bc.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1
      from public.baby_caregivers bc
      where bc.baby_id = baby_care_milestones.baby_id
        and bc.user_id = auth.uid()
    )
  );


-- =====================================================================
-- 7. babies.birth_date (Synced baby birth date for exact age & reports)
-- =====================================================================
alter table public.babies
  add column if not exists birth_date text
  check (birth_date is null or birth_date ~ '^\d{4}-\d{2}-\d{2}$');

drop policy if exists "babies_update_caregiver" on public.babies;
create policy "babies_update_caregiver"
  on public.babies
  for update
  to authenticated
  using (
    exists (
      select 1
      from public.baby_caregivers bc
      where bc.baby_id = babies.id
        and bc.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1
      from public.baby_caregivers bc
      where bc.baby_id = babies.id
        and bc.user_id = auth.uid()
    )
  );
