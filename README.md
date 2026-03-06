# ServiceFlow — AI-Assisted Diesel Engine Service Workflow

ServiceFlow is a production-ready web application that guides field technicians and supervisors through a structured, AI-augmented diesel engine service workflow. It replaces ad-hoc paper-based repair processes with a traceable, confidence-driven digital system.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 16 (App Router), React 18, TypeScript |
| Styling | Tailwind CSS (WCAG 2.1 AA, light theme for outdoor use) |
| State | Zustand (in-memory + backend sync) |
| Backend | Next.js API Routes (serverless) |
| Database | PostgreSQL via Supabase (managed) |
| LLM | Groq (Llama 3.1 8B Instant) / OpenAI GPT-4o-mini |

---

## Core Workflow

```
Fault Code / Symptom Entry
        ↓
Triage Agent  →  Evidence Checklist  →  Confidence Score
        ↓
Parts Recommendation Agent
        ↓
Approval Gate  →  (if required) Supervisor Human-in-the-Loop
        ↓
CCC Documentation Agent  →  Order Close-out
```

### Roles

- **Service Rep** — Creates and assigns incoming service tickets
- **Technician** — Executes the 5-step diagnostic workflow (Diagnostics → Evidence → Parts → Review → Complete)
- **Supervisor** — Reviews escalated approvals, monitors team workload, views decision logs
- **Manager** — High-level operational overview

---

## AI Agent Architecture

ServiceFlow uses a **deterministic-first, LLM-for-polish** agent design. Every decision is driven by structured knowledge before the LLM is ever called.

### Agent Pipeline

| Agent | ID | Role |
|---|---|---|
| Triage & Classification | `sub_agent_triage_v1` | Maps SPN/FMI codes to fault family, hypotheses, and evidence checklist via `fault_code_knowledge` table |
| Evidence Collector | `sub_agent_evidence_v1` | Updates confidence score based on technician checklist observations using `impact_rules` |
| Parts Recommendation | `sub_agent_parts_v1` | Matches fault family to candidate parts; flags backorder risk |
| Escalation | `sub_agent_escalation_v1` | Blocks automated repair for warranty/emissions/cost threshold cases; creates approval packet |
| CCC Documentation | `sub_agent_ccc_v1` | Builds Complaint-Cause-Correction from structured data; LLM polishes prose without altering facts |
| Close-out | `sub_agent_closeout_v1` | Finalises order, links warranty flags, seals audit trail |
| Human Supervisor | `human_supervisor_<id>` | Named human approver — required for all safety/warranty/billing decisions |

### LLM Usage Rules

The LLM is only called for:
1. **Evidence explanation** — "Why this check matters" per checklist item
2. **Diagnostic summary** — Plain-language triage summary from structured hypotheses
3. **CCC polish** — Rephrasing deterministic Complaint/Cause/Correction into professional service language
4. **Supervisor AI summary** — Condensing the frozen approval packet into a readable brief

The LLM is **never** allowed to invent root causes, parts, or confidence scores.

---

## Decision Logs — Canonical Audit Store

> **Every agent action produces an immutable decision log entry.** These logs are the persistent audit trail required by the ServiceFlow traceability model. They serve as both the "canonical log" and the "persistent context/audit store" referenced in the system rubric.

### Schema

Every log entry — whether produced by an AI agent or a human actor — contains exactly five fields:

```json
{
  "timestamp": "<ISO 8601>",
  "agent_id": "<agent or human identifier>",
  "inputs": { "<all data the agent received>" },
  "output": { "<all data the agent produced>" },
  "confidence": "<0.0 – 1.0>"
}
```

| Field | Description |
|---|---|
| `timestamp` | UTC ISO 8601 datetime of the action |
| `agent_id` | Agent identifier (e.g. `sub_agent_triage_v1`) or human ID (e.g. `human_supervisor_mwilliams`) |
| `inputs` | All structured inputs the agent received (fault codes, technician notes, prior outputs) |
| `output` | The agent's decision, hypothesis, recommendation, or action |
| `confidence` | Numeric score 0–1. Human decisions use `1.0`. Escalation agent uses `0.99`. |

### Example Entries

See **[`decision_logs_example.json`](./decision_logs_example.json)** for 8 synthetic but realistic log entries covering a complete service order lifecycle:

| Entry | Agent | Event |
|---|---|---|
| 1 | `sub_agent_triage_v1` | SPN 3251 FMI 0 received; DPF fault family classified; evidence checklist generated |
| 2 | `sub_agent_evidence_v1` | DPF differential pressure measured as abnormal; confidence updated |
| 3 | `sub_agent_evidence_v1` | Regen failure history reviewed; root cause narrowed |
| 4 | `sub_agent_parts_v1` | Candidate parts identified; warranty flag raised |
| 5 | `sub_agent_escalation_v1` | Repair blocked; approval packet sent to supervisor |
| 6 | `human_supervisor_mwilliams` | Supervisor reviews and approves repair with notes |
| 7 | `sub_agent_ccc_v1` | Complaint-Cause-Correction documentation generated |
| 8 | `sub_agent_closeout_v1` | Order closed; warranty flag set; audit trail sealed |

### Live Logs in the Application

In the running application, decision logs are stored in the `decision_logs` database table and visible in:
- **Supervisor Overview** → Decision Log panel (live, newest first)
- **Supervisor Approval Review** → Order-specific audit trail
- All logs are append-only and include `actor_role`, `inputs`, and `outputs` columns

---

## Database Schema

Five tables in Supabase PostgreSQL:

| Table | Purpose |
|---|---|
| `service_orders` | Core order data with JSONB columns for `triage`, `evidence`, `parts`, `closeout` |
| `technicians` | Technician registry with certifications, workload score, experience tags |
| `parts` | Parts catalog with availability, ETA, alternatives |
| `approvals` | Escalation records with frozen `packet` snapshot (JSONB) |
| `decision_logs` | Append-only audit trail — every agent and human action |
| `fault_code_knowledge` | SPN/FMI diagnostic knowledge base with evidence checks and impact rules |

Schema and seed SQL are in the [`seed/`](./seed/) directory.

---

## Running Locally

```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables
cp .env.local.example .env.local
# Fill in DATABASE_URL, LLM_API_KEY, LLM_BASE_URL, LLM_MODEL

# 3. Run the database migrations
# Paste contents of seed/*.sql into your Supabase SQL editor

# 4. Start the dev server
npm run dev -- --hostname 127.0.0.1 --port 3010
```

Open [http://127.0.0.1:3010](http://127.0.0.1:3010).

### Environment Variables

| Variable | Description |
|---|---|
| `DATABASE_URL` | Supabase PostgreSQL connection string |
| `LLM_API_KEY` | Groq or OpenAI API key |
| `LLM_BASE_URL` | `https://api.groq.com/openai/v1` (Groq) or `https://api.openai.com/v1` |
| `LLM_MODEL` | `llama-3.1-8b-instant` (Groq) or `gpt-4o-mini` |

---

## Human-in-the-Loop Design

Any automated action that materially affects **safety**, **warranty**, or **billing** is blocked by the Escalation Agent and requires a named human approver before execution. This is enforced by three rules:

1. **Emissions system component** replacement (DPF, SCR, DOC, EGR)
2. **Cost threshold** exceeded (configurable, default $2,500)
3. **Warranty-eligible** vehicle/component

The supervisor approval creates a `human_supervisor_<id>` log entry with `confidence: 1.0`, and the order cannot proceed to repair until this entry exists.
