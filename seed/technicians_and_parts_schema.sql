-- ============================================================
-- ServiceFlow: Technicians + Parts Catalog schema
-- Run this in your Supabase SQL editor once.
-- ============================================================


-- ── Technicians ──────────────────────────────────────────────

create table if not exists public.technicians (
  id                        text primary key,
  name                      text not null,
  status                    text not null default 'Available'
                              check (status in ('Available', 'Busy', 'OffShift')),
  next_available_minutes    integer not null default 0,
  certifications            text[]  not null default '{}',
  experience_tags           text[]  not null default '{}',
  cases_resolved_by_family  jsonb   not null default '{"noStart":0,"derate":0,"aftertreatment":0}',
  workload_score            integer not null default 0
                              check (workload_score between 0 and 100),
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now()
);

comment on table public.technicians is
  'Diesel service technicians — read by the supervisor team page and the assignment agent.';


-- ── Parts Catalog ─────────────────────────────────────────────

create table if not exists public.parts (
  id                   text primary key,
  name                 text not null,
  related_fault_family text not null,
  availability         text not null default 'In Stock'
                         check (availability in ('In Stock', 'Limited', 'Backorder')),
  eta_days             integer not null default 0,
  alternatives         text[]  not null default '{}',
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

comment on table public.parts is
  'Parts catalog — used by the parts recommendation agent and the workspace Parts step.';

create index if not exists idx_parts_fault_family
  on public.parts (related_fault_family);
create index if not exists idx_parts_availability
  on public.parts (availability);
