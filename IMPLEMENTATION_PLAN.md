# IMPLEMENTATION_PLAN.md — Phased Engineering & Delivery Plan

> **Guiding Principle (From Research & Product Spec):** Do not generate 141 disconnected untested modules in one shot. Build the shared multi-tenant platform foundation once, deliver the 141 automations in 6 tested waves, validate backend logic + DB + permissions + notifications + automated tests at every phase, and continuously maintain `AUTOMATION_TRACKER.md`.

---

## 1. Local Environment Baseline (Observed Before Code Execution)

| Tool | Observed Status | Engineering Action in Phase 1 |
|---|---|---|
| `node` / `npm` / `npx` | Installed (`v22.22.3`) | Ready for NestJS backend & Expo React Native workspaces |
| `python3` / `pip3` | Installed (`3.14.6`) | Create isolated `.venv` for FastAPI AI services; target Python 3.12+ in Docker for ML/OR-Tools wheel compatibility |
| `git` | Installed (`/opt/homebrew/bin/git`) | Initialize dedicated Git repo inside `/Users/karthikk/school-automation` only |
| `docker` / `docker-compose` | Missing locally | Install Docker Desktop / Colima or provision PostgreSQL (`pgvector`), Redis, MinIO & Temporal via Homebrew/Docker before Phase 1 DB verification |
| `psql` / `redis-server` | Missing locally | Install via Homebrew/Docker in Phase 1 infra setup so migrations & tests run against real engines |
| `uv` | Missing locally | Optional: use `python3 -m venv` or install `uv` for fast Python dependency locking |

---

## 2. Six-Phase Execution Roadmap

### Phase 1: Foundation (Platform Architecture, Multi-Tenancy, Auth, Design System & Navigation)
- **Deliverables:**
  - Monorepo folder structure (`/mobile`, `/backend`, `/ai-services`, `/database`, `/infrastructure`, `/tests`, `.env.example`, `README.md`).
  - `docker-compose.yml` (`pgvector/pgvector:pg16`, `redis:7`, `minio`, `temporal`) + AWS Terraform skeleton.
  - Core Prisma schema & initial migrations (`institutions`, `campuses`, `users`, `user_memberships`, `roles`, `permissions`, `refresh_tokens`, `audit_logs`, `outbox_events`, `consent_records`, `notifications`, `documents`) + PostgreSQL RLS policy script.
  - NestJS Modular Monolith core: Auth (Argon2id, JWT + rotating refresh, OTP/MFA), Tenancy context middleware, RBAC + ABAC guards, Swagger/OpenAPI, Health checks, S3 Storage Adapter, Audit Interceptor, Outbox + BullMQ + Notification Hub skeleton.
  - Expo React Native App skeleton: Light/Dark Deep Navy & Teal Design System, `AsyncStateView` (Loading/Empty/Error/Success), `expo-secure-store`, Auth screens (Splash, Institution Picker, Login, Register, OTP/MFA, Forgot Password), Role-specific Bottom Tabs & 9 Role Dashboard shells wired to live `/v1/dashboards/*` endpoints, Expo Notifications registration.
  - Seed script creating 2 isolated demo institutions (1 School + 1 College) with all 9 roles for immediate multi-tenant verification.
- **Exit Gate & Tests:** Unit tests + Supertest API tests + **Cross-Tenant Isolation negative tests** + RBAC/ABAC negative tests + Mobile navigation/auth smoke tests passing.

### Phase 2: Core Level 1 (High-Frequency Foundation — Pilot Wedge of 24 Level 1 Workflows)
- **Scope (`L1-01` to `L1-25` minus `L1-17` or including all 47 grouped logically — specifically):**
  - Admissions (`L1-01..04`), Student Admin (`L1-05..08`), Attendance (`L1-09..11`), Finance (`L1-12..14`), Certificates (`L1-15..18`), Communication (`L1-19..22`), Leave (`L1-23..25`), Core Admin Reports (`L1-44..47`).
- **Deliverables:**
  - Academic structure (Years, Terms, Departments, Classes, Sections, Subjects, Parent-Child links).
  - Student ID sequence generator, live daily attendance roll-call (with offline queue sync), instant absentee Push/SMS/WhatsApp/Email dispatch, BullMQ low-attendance & fee-reminder cron jobs.
  - Fee structures, student invoices, manual/digital payment recording, Handlebars+Puppeteer PDF receipts (`L1-13`) & certificates (`L1-15..18`) stored in private S3.
  - Live Principal, Teacher, Student, Parent & Finance dashboards querying real PostgreSQL aggregates.
  - Connected Mobile operational screens for Admissions, Students, Attendance, Fees, Certificates, Leave, Circulars, and Reports.
- **Exit Gate & Tests:** API integration tests, PDF generation tests, notification dispatch mock/sandbox tests, multi-institution isolation checks on student/fee/attendance endpoints.

### Phase 3: Remaining Level 1 (Campus Operations — Remaining 19 Level 1 Workflows -> 47/47 Complete)
- **Scope:** Library (`L1-26..28`), Front Office (`L1-29..32`), HR (`L1-33..35`), Procurement (`L1-36`), Inventory (`L1-37..38`), Maintenance (`L1-39..40`), Events (`L1-41..43`).
- **Deliverables:**
  - Book catalog, issue/return, deterministic fine rules & overdue reminders.
  - Visitor pass registration, parent-staff appointment booking, inward/outward document diary.
  - Employee records, leave balance ledger, HR document vault, experience certificates (`L1-17`).
  - Purchase requisitions, atomic stock tracking & low-stock alerts, maintenance tickets & SLA tracking, event registration & participation certificates.
  - Connected HR, Library & operational Mobile screens.
- **Exit Gate & Tests:** Full 47/47 Level 1 test pass + role permission matrix verification (HR/Librarian/Parent isolation).

### Phase 4: Level 2 (Durable Workflow Engine, Payment Webhooks, Solvers & 57 Intermediate Workflows)
- **Scope (`L2-01` to `L2-57` -> 104/141 Complete):**
  - **Wave A (Student & Finance):** Temporal Approval Engine (11-step lifecycle, configurable SLAs/escalations, exception queue), Admission workflow + eligibility rules + admission letter (`L2-02..04`), Document OCR intake + human review queue (`L2-01`, `L2-55`), Student sync/transfer/withdrawal/pg_trgm duplicate detection (`L2-05..08`), Razorpay/Cashfree/PayU HMAC webhook + idempotency + daily settlement reconciliation (`L2-11..12`), instalments/refunds/concessions (`L2-13..15`), certificate request workflow + Ed25519/HMAC QR verification (`L2-16..17`).
  - **Wave B (Academics & Campus Ops):** Biometric/RFID local agent API + attendance corrections (`L2-09..10`), Classroom/Faculty/Substitute timetable & Exam seating/Invigilation + Hall tickets + Internal marks + Marksheets (`L2-18..26`), WhatsApp Business API + parent feedback + email classification (`L2-27..29`), Leave->Attendance->Substitute sync (`L2-30..31`), Library barcode/RFID + reservations (`L2-32..33`), Bus route management + vehicle maintenance (`L2-34..35`), Hostel room allocation + complaints (`L2-36..37`).
  - **Wave C (People, Procurement & Governance):** Faculty onboarding, payroll consolidation, contract expiry (`L2-38..40`), Multi-level PO approval, quotation extraction/comparison, PO-GRN-inventory sync (`L2-41..43`), Maintenance auto-assign + escalation (`L2-44..45`), Confidential grievance triage + dashboard (`L2-46..47`), QR event attendance (`L2-48`), College Placement eligibility/resumes/interviews (`L2-49..51`), Compliance expiry + dept report consolidation + document search + task allocation (`L2-52..57`).
- **Exit Gate & Tests:** Temporal workflow replay/escalation tests, Razorpay webhook duplicate/out-of-order replay tests, QR verification tamper tests, confidential grievance ABAC negative tests.

### Phase 5: Level 3 (AI, RAG, OCR, Voice, Solvers, Predictive ML & IoT — 37 Complex Workflows -> 141/141 Complete)
- **Wave 5A (Early Commercial Wedge — Grounded Assistants & Triage):**
  - Python FastAPI service + Pluggable LLM Adapter (env-driven) + `pgvector` permissioned RAG (`L3-13` Institutional Chatbot, `L3-01` AI Admission Assistant, `L3-04` Student Info Assistant, `L3-21` Hostel Assistant, `L3-15` Email & Request Assistant, `L3-34` Meeting Assistant, `L3-16` Multilingual Adapter).
- **Wave 5B (Document Intelligence, Accreditation & Career):**
  - OCR & Document Intelligence (`L3-02` Application Assessment with mandatory human review, `L3-31` Accreditation Evidence Mapper with citations, `L3-32` Compliance Analysis triage, `L3-29..30` Resume Matching & Career Assistant, `L3-22` HR Recruitment Shortlisting).
- **Wave 5C (Optimisation Solvers & IoT Telemetry):**
  - `Google OR-Tools CP-SAT` & `VRP` endpoints (`L3-10` Timetable Optimisation, `L3-11` / `L3-17` Substitute & Faculty Replacement, `L3-12` Exam Scheduling, `L3-20` Bus Route Optimisation).
  - Real-time GPS Tracking + Geofencing + Parent-Scoped Map (`L3-19`).
- **Wave 5D (Voice, Predictive ML, Gated CV & Bounded Agents):**
  - Voice Calling & Receptionist with consent/disclosure/escalation (`L3-03`, `L3-14`).
  - Explainable ML (`scikit-learn`/`XGBoost`/`Statsmodels` + `SHAP` + `MLflow`) (`L3-05` Supportive Student Risk, `L3-07` Attendance Anomaly Detection, `L3-08..09` Finance Semantic Assistant & Cashflow Forecast, `L3-18` Library Recommender, `L3-24` Procurement Reorder, `L3-25..26` Predictive/AI Maintenance, `L3-27` Grievance Trend Analysis, `L3-28` Event Planner, `L3-36` Institutional NL Analytics).
  - Late-Stage Opt-In Gated Modules: `L3-23` Agreed HR Performance Summaries, `L3-06` Face Recognition Attendance (opt-in flag + liveness + manual fallback), `L3-33` / `L3-35` / `L3-37` Bounded LangGraph Agents with allowlisted tools, confirmation gates, and rollback.
- **Exit Gate & Tests:** AI evaluation harness (Ragas/DeepEval), Indian English & regional test dataset, prompt-injection red-team suite, OR-Tools zero hard-constraint violation tests, parent GPS scoping negative tests.

### Phase 6: Production Readiness, Hardening & Mobile Release Packaging
- **Deliverables:**
  - Security verification (OWASP ZAP baseline scan, rate limit stress test, secrets audit, DPDP deletion propagation verification).
  - Load testing (`k6` scripts simulating morning attendance spike + fee deadline webhook burst).
  - Automated backup & restore drill documentation, Sentry + OpenTelemetry dashboards, CI/CD GitHub Actions pipelines.
  - EAS / Expo Android (`.aab`/`.apk`) and iOS (`.ipa`) build configurations and institutional deployment playbooks.

---

## 3. Pilot Strategy & Quantitative KPIs (From Level 1, 2 & 3 Research)
Consistent with all three reports, real-world rollout prioritizes **1 school + 1 college** piloting core measurable workflows (attendance + absentee alerts, admission doc verification, fee payments + reconciliation, grounded institutional/admission assistant, leave + substitute cover) and measuring:
- Processing time reduction & manual steps eliminated
- Auto-reconciliation match rate & zero duplicate ledger postings
- AI verified answer citation rate, refusal accuracy, and human override rate
- OR-Tools zero hard-constraint violations
- Cross-tenant and RBAC/ABAC zero leakage
