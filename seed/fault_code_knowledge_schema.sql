-- Synthetic fault code knowledge table for AI triage.
-- Codes are fictional (2000–9000 / 0–20) and do not match any real manufacturer set.

create table if not exists public.fault_code_knowledge (
  id                text primary key default gen_random_uuid()::text,
  fault_code        int not null,
  sub_code          int not null,
  description       text not null,
  fault_family      text not null,
  severity          text not null check (severity in ('low', 'medium', 'high', 'critical')),
  common_causes     jsonb not null default '[]',
  evidence_checks   jsonb not null default '[]',
  related_parts     jsonb not null default '[]',
  created_at        timestamptz not null default now()
);

create index if not exists idx_fault_code_knowledge_fault_code
  on public.fault_code_knowledge (fault_code, sub_code);
create index if not exists idx_fault_code_knowledge_fault_family
  on public.fault_code_knowledge (fault_family);

comment on table public.fault_code_knowledge is 'Synthetic diagnostic code dataset for triage agent: map codes to fault family, hypotheses, evidence checklist, and parts.';
