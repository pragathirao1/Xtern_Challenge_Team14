# Seed Data

Run these SQL files in order in your **Supabase SQL editor**.

---

## 1. Technicians + Parts Catalog

### Files

- **`technicians_and_parts_schema.sql`** — Creates `public.technicians` and `public.parts` tables.
- **`technicians_and_parts_seed.sql`** — Inserts 5 technicians and 31 parts. Safe to re-run (uses `ON CONFLICT DO NOTHING`).

### Steps

1. Run `technicians_and_parts_schema.sql` in the Supabase SQL editor.
2. Run `technicians_and_parts_seed.sql` in the Supabase SQL editor.
3. The app will automatically load from these tables on next page refresh (falls back to built-in seed data if the table is empty).

---

## 2. Fault Code Knowledge

Synthetic diagnostic code dataset for the AI triage system. All codes are **fictional** (fault_code 2000–9000, sub_code 0–20) and must not be confused with real manufacturer codes.

### Files

- **`fault_code_knowledge_schema.sql`** — Creates the `fault_code_knowledge` table.
- **`fault_code_knowledge_seed.json`** — 21 records across 6 fault families. Load via a Node script or the Supabase dashboard.

### Steps

1. Run `fault_code_knowledge_schema.sql` in the Supabase SQL editor.
2. Insert the JSON records from `fault_code_knowledge_seed.json` into the table (use Supabase dashboard → Table Editor → Import, or a small Node script).

---

## What each table is used for

| Table | Used by |
|---|---|
| `technicians` | Supervisor Team page, assignment agent, workload bars |
| `parts` | Workspace Parts step, parts recommendation agent |
| `service_orders` | All workflow steps — orders, triage, evidence, parts, closeout |
| `approvals` | Supervisor Approval Queue + Review, technician Approvals page |
| `fault_code_knowledge` | AI Triage agent — maps SPN/FMI codes to hypotheses + evidence checklist |
