-- Decision logs table: append-only audit trail for every agent and human action.
-- Every row represents one event: triage, evidence update, parts check,
-- escalation, supervisor decision, CCC generation, or order close-out.
-- Columns map directly to the required five-field schema:
--   timestamp | agent_id | inputs | outputs | confidence

create table if not exists public.decision_logs (
  id           text primary key,
  order_id     text not null,
  timestamp    timestamptz not null default now(),
  actor_role   text not null,          -- "Technician" | "Supervisor" | "Service Rep" | "Manager"
  agent_id     text,                   -- e.g. "sub_agent_triage_v1", "human_supervisor_mwilliams"
  action       text not null,          -- human-readable event label
  inputs       jsonb,                  -- all data the agent received
  outputs      jsonb,                  -- all data the agent produced
  confidence   numeric(4,2)            -- 0.00 – 1.00 (null = not applicable)
);

-- Index for fetching all logs for a specific order quickly.
create index if not exists idx_decision_logs_order_id
  on public.decision_logs (order_id, timestamp desc);

-- Index for supervisor overview sorted by newest first.
create index if not exists idx_decision_logs_timestamp
  on public.decision_logs (timestamp desc);

comment on table public.decision_logs is
  'Append-only audit trail. Every AI agent action and human decision is recorded here. '
  'This is the canonical log and persistent context/audit store for the ServiceFlow system.';
