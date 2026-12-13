# ARCHITECTURE.md — End-to-End Platform Architecture

> **Design Philosophy:** One unified, multi-tenant, modular-monolith backend paired with a cross-platform React Native (Expo) mobile app and a specialised Python (FastAPI) intelligence/optimisation runtime. No premature microservices; clean module boundaries so specialised workloads (OCR, LLM/RAG, Voice, ML, OR-Tools, Computer Vision) scale independently without duplicating domain logic or risking data inconsistency.

---

## 1. High-Level System Architecture

```mermaid
flowchart TB
    subgraph Clients["Mobile & Admin Channels"]
        M["React Native Mobile App (iOS & Android)<br/>Expo Router + NativeWind + TanStack Query"]
        H["Hardware & Edge Agents<br/>Biometric/RFID Local Agent, Barcode/UHF, GPS Trackers, Driver App"]
        W["External Callbacks<br/>Razorpay/Cashfree/PayU, Meta WhatsApp, Telephony, Email"]
    end

    subgraph Edge["Edge & API Gateway (AWS WAF + CloudFront + ALB/NGINX)"]
        GW["TLS 1.3 + Rate Limiting + WAF + Webhook Signature Pre-Check"]
    end

    subgraph CoreBackend["NestJS Modular Monolith (Node.js 22 + TypeScript)"]
        AUTH["Identity, Auth & Policy Engine<br/>JWT, MFA, RBAC + ABAC, Tenant Context"]
        MODS["Domain Modules (21 Functional Domains)<br/>Admissions, Students, Attendance, Finance, Certificates,<br/>Timetable, Exams, Comms, Leave, Library, Transport,<br/>Hostel, HR, Procurement, Inventory, Maintenance,<br/>Grievances, Events, Placements, Compliance, Admin"]
        WF["Workflow & Approval Coordinator<br/>Config Matrix + Temporal Client + Exception Queue"]
        OUTBOX["Transactional Outbox Relay & BullMQ Workers<br/>Retries, DLQ, Cron Schedules, Digest Jobs"]
        NOTIF["Central Notification Hub<br/>Push (Expo/FCM/APNs), In-App, Email, SMS, WhatsApp"]
        DOC["Document & PDF Engine<br/>Handlebars + Puppeteer/PDFKit + QR Signer + ExcelJS"]
        IGW["Integration Gateway & Connector Framework<br/>ERP/SIS Sync, Payment, Biometric/RFID, NAD/ABC, CSV/SFTP"]
    end

    subgraph Durable["Workflow & Queue Infrastructure"]
        TEMP["Temporal Server + Workers<br/>Admissions, Transfers, Refunds, Procurement, Onboarding"]
        REDIS["Redis Cluster<br/>BullMQ Queues, Rate Limits, Ephemeral Cache, Locks"]
    end

    subgraph AIService["Python FastAPI Intelligence & Optimisation Service"]
        LLM["Provider-Agnostic LLM Adapter<br/>OpenAI / Azure OpenAI / Anthropic / Gemini / Local"]
        RAG["Permission-Aware RAG + pgvector<br/>Document Indexing, Reranking, Citations, Refusal Guard"]
        OCR["Document Intelligence<br/>OpenCV + PyMuPDF + Textract/DocAI/PaddleOCR"]
        OPT["OR-Tools CP-SAT & VRP Solvers<br/>Timetables, Seating, Invigilation, Substitutes, Bus Routes"]
        ML["Predictive Analytics & Explainability<br/>scikit-learn / XGBoost / Statsmodels / SHAP / MLflow"]
        VOICE["Speech & Multilingual Adapter<br/>Whisper/Google/Azure/Bhashini + Telephony Controls"]
        CV["Vision Service (Opt-In Late Stage)<br/>Face Match + Liveness + Mandatory Manual Fallback"]
    end

    subgraph DataLayer["Data & Object Storage"]
        PG[("PostgreSQL 16 + pgvector<br/>Multi-Tenant System of Record + RLS + Outbox + Audit")]
        S3[("AWS S3 / S3-Compatible Object Storage<br/>Private Buckets, KMS Encryption, Pre-Signed URLs")]
    end

    M --> GW
    H --> GW
    W --> GW
    GW --> AUTH --> MODS
    MODS --> PG
    MODS --> WF
    WF --> TEMP
    MODS --> OUTBOX
    OUTBOX --> REDIS
    REDIS --> NOTIF
    MODS --> DOC --> S3
    MODS --> IGW
    MODS --> AIService
    AIService --> PG
    AIService --> S3
    TEMP --> MODS
```

---

## 2. Architectural Principles & Hard Boundaries

1. **Modular Monolith Core (NestJS):**
   - Single deployable core API + single worker process at launch (can be scaled horizontally as stateless containers).
   - Strict module encapsulation: domain modules interact via exported NestJS service interfaces or typed domain events (never reaching directly into another module's internal tables without an explicit contract).
   - Shared platform cross-cutting modules: `TenancyModule`, `AuthModule`, `RbacAbacModule`, `AuditModule`, `WorkflowModule`, `NotificationModule`, `DocumentModule`, `StorageModule`, `OutboxModule`, `IntegrationGatewayModule`, `ReportingModule`.

2. **Non-Negotiable Source of Truth:**
   - Only the **NestJS backend** writes authoritative records to **PostgreSQL**.
   - Python **AI/ML/OCR/Voice services** are stateless/read-mostly analytical processors returning structured JSON, confidence scores, citations, candidate drafts, or solver schedules. They **never** write directly to student, fee, marks, or HR tables.
   - All agentic tool invocations (`L3-33`, `L3-37`) execute exclusively through **typed, allowlisted NestJS backend endpoints** authenticated on behalf of the invoking user (`On-Behalf-Of` JWT + ABAC/RBAC check) and pause at human approval gates for any sensitive mutation.

3. **No Silent Workflow Failures:**
   - Every mutation that emits an integration call, notification, or workflow step uses the **Transactional Outbox pattern** (`domain_events` / `outbox_events` written in the same PostgreSQL ACID transaction as the business state change).
   - Every webhook and external mutation requires an **Idempotency-Key** or provider event ID deduplication record.
   - Failed background jobs retry with exponential backoff + jitter and move to a tenant-visible **Dead-Letter / Exception Queue** (`exception_queue_items`) with replay & manual override capabilities.

4. **School vs. College Configurability:**
   - Every institution tenant carries an `institution_profile` + `institution_feature_config` record controlling enabled modules, academic hierarchy labels (`Class/Section` vs `Program/Department/Semester`), grading rules (CCE/Marks vs CGPA/SGPA/Credits), compliance regimes (DPDP minor consent vs college adult student + NAAC/NBA/ABC-APAAR), and role label aliases.

---

## 3. Repository & Monorepo Directory Structure

Aligned strictly to Section 17 deliverables:

```text
/school-automation
├── README.md
├── REQUIREMENTS.md
├── ARCHITECTURE.md
├── IMPLEMENTATION_PLAN.md
├── AUTOMATION_TRACKER.md
├── API_DOCUMENTATION.md
├── .env.example
├── /docs
│   ├── DATABASE_DESIGN.md
│   ├── SECURITY_AND_DPDP.md
│   └── MOBILE_UX_ARCHITECTURE.md
├── /database
│   ├── prisma/
│   │   ├── schema.prisma
│   │   ├── migrations/
│   │   └── seeds/
│   └── sql/
│       └── rls_policies.sql
├── /backend                     # NestJS Modular Monolith + BullMQ Workers + Temporal Workers
│   ├── src/
│   │   ├── main.ts
│   │   ├── app.module.ts
│   │   ├── common/              # Guards, interceptors, tenant context, pipes, crypto, filters
│   │   ├── platform/            # Auth, Tenancy, RBAC/ABAC, Audit, Outbox, Storage, Docs, Notifications
│   │   ├── workflows/           # Configurable workflow definitions, Temporal client/activities, approvals
│   │   ├── integrations/        # Razorpay, WhatsApp, SMS, Email, Biometric/RFID, GPS, ERP/SFTP, NAD
│   │   └── modules/             # 21 domain modules mapping cleanly to L1/L2/L3 workflows
│   └── test/
├── /ai-services                 # Python FastAPI Intelligence, OCR, Voice, ML & OR-Tools Service
│   ├── app/
│   │   ├── main.py
│   │   ├── core/                # Config, auth verification, logging, telemetry
│   │   ├── providers/           # Pluggable LLM, Embeddings, OCR, STT/TTS, Maps adapters
│   │   ├── services/
│   │   │   ├── rag/             # Permissioned chunking, pgvector search, citation verifier
│   │   │   ├── agents/          # LangGraph bounded agents + allowlisted tool caller
│   │   │   ├── ocr/             # OpenCV preprocessing + extraction + confidence scoring
│   │   │   ├── solvers/         # Google OR-Tools CP-SAT (timetable/exam/seating/sub) & VRP (bus)
│   │   │   ├── ml/              # Predictive student risk, fee forecasting, maintenance, recommenders
│   │   │   ├── nlp/             # Grievance/email/ticket triage, resume skill matching
│   │   │   ├── speech/          # Whisper/Bhashini STT/TTS + meeting diarisation + voice guardrails
│   │   │   └── vision/          # Opt-in face match + liveness (gated by tenant policy)
│   │   └── schemas/             # Strict Pydantic request/response contracts
│   └── tests/
├── /mobile                      # React Native + Expo + TypeScript + Expo Router
│   ├── app/                     # File-based Expo Router routes ((auth), (tabs), domain stacks)
│   ├── src/
│   │   ├── api/                 # Typed API client + React Query hooks + Zod schemas
│   │   ├── components/          # Design system primitives (Navy/Teal cards, charts, states)
│   │   ├── theme/               # Light & Dark design tokens, typography, spacing
│   │   ├── auth/                # SecureStore session, role switcher, MFA, institution picker
│   │   ├── notifications/       # Expo Notifications registration & deep-link router
│   │   └── offline/             # Draft queue for attendance/offline resilience
│   └── __tests__/
├── /infrastructure
│   ├── docker/                  # Dockerfiles + docker-compose.yml (Postgres+pgvector, Redis, MinIO, Temporal)
│   ├── terraform/               # AWS VPC, ECS Fargate, RDS, ElastiCache, S3, KMS, WAF, ALB
│   └── ci/                      # GitHub Actions workflows (lint, typecheck, test, ZAP, build)
└── /tests
    ├── integration/             # Cross-service API + DB + Workflow + Tenant Isolation suites
    ├── security/                # RBAC/ABAC negative tests, prompt injection red-team suite
    ├── load/                    # k6 performance scripts
    └── ai-eval/                 # Ragas/DeepEval datasets (Indian English, Hindi/regional edge cases)
```

---

## 4. Core Component Communication Flows

### 4.1 Multi-Step Workflow Engine (`Temporal` + `Approval Config Matrix`)
Every multi-stage workflow (`L2-04`, `L2-06`, `L2-07`, `L2-14`, `L2-15`, `L2-38`, `L2-41`, `L3-35`) follows an 11-step lifecycle:
1. **Trigger:** API mutation, scheduled job, or verified webhook (`admission_submitted`, `refund_requested`, `purchase_requested`, `transfer_requested`).
2. **Data Validation:** Zod/class-validator structural check + deterministic domain rule check (e.g., fee balance >= refund amount, student active status).
3. **Permission Validation:** RBAC permission + ABAC scope check (`institution_id`, `campus_id`, `department_id`, student/child link).
4. **Workflow Initiation:** Creates a `workflow_instances` row with `idempotency_key`, resolves the institution's `workflow_definitions` (stages, approver roles/users, SLA hours, escalation targets), and starts a durable **Temporal Workflow**.
5. **Department Routing:** Temporal activates Stage 1 tasks in `workflow_step_tasks` and dispatches stage notifications via outbox.
6. **Approval / Rejection / Rework:** Approvers act from the Mobile App Approvals Inbox. Temporal handles:
   - `APPROVE` -> advance to next stage or complete.
   - `REJECT` -> record mandatory reason, execute compensation/notification, terminate cleanly.
   - `REQUEST_CHANGES` -> route back to submitter with rework SLA.
   - `DELEGATE` -> transfer within configured backup approver policy.
   - `TIMEOUT` (Temporal durable timer) -> auto-escalate to configured escalation role (`L2-45`).
7. **Automated Actions:** On final approval, Temporal executes deterministic domain activities (e.g., create Student ID `L1-07`, generate Admission Letter PDF `L2-03`, sync ERP `L2-05`).
8. **Notification Delivery:** Transactional outbox triggers Central Notification Service respecting channel preferences & consent.
9. **Exception Handling:** Activity failures retry with Temporal backoff; terminal errors flag `FAILED_NEEDS_INTERVENTION` in Exception Queue for manual completion/retry.
10. **Completion Tracking:** Real-time timeline visible in mobile UI (`Submitted -> Doc Check -> Finance Clearance -> Principal Approved`).
11. **Audit Logging:** Every trigger, route, timer, escalation, approval, override, and activity outcome appends to `audit_logs`.

### 4.2 Admission Document OCR + Human Review Flow (`L2-01`, `L3-02`)
```mermaid
sequenceDiagram
    actor Applicant as Parent / Student
    participant Mobile as Expo Mobile App
    participant API as NestJS Core API
    participant S3 as Private S3 Bucket
    participant AI as FastAPI OCR Service
    participant DB as PostgreSQL
    actor Officer as Admissions Officer

    Applicant->>Mobile: Upload Marksheet / TC / Aadhaar-Masked / Birth Cert
    Mobile->>API: POST /admissions/:id/documents/upload-url
    API->>S3: Generate short-lived PUT pre-signed URL
    API-->>Mobile: Signed URL + document_id
    Mobile->>S3: Direct encrypted upload
    Mobile->>API: POST /admissions/:id/documents/:docId/confirm
    API->>DB: Save doc metadata + Create outbox event (OCR_EXTRACT)
    API-->>AI: Async job: extract structured fields (document_type, rules)
    AI->>S3: Fetch doc via internal short-lived GET URL
    AI->>AI: OpenCV deskew/quality check -> OCR Adapter -> Pydantic check
    AI-->>API: Extraction JSON + per-field confidence + missing checklist
    API->>DB: Store ai_document_extractions + deterministic eligibility check
    alt All required fields >= threshold & match application
        API->>DB: Mark DOC_VERIFIED_SUGGESTED -> Queue final officer sign-off
    else Low confidence / mismatch / unreadable scan
        API->>DB: Route to ADMISSION_REVIEW_QUEUE with source image link
    end
    Officer->>Mobile: Side-by-side image vs extracted fields review
    Officer->>API: Confirm / Correct / Request Re-upload
    API->>DB: Audit log + Advance Admission Workflow (Temporal)
```

### 4.3 Payment Gateway Webhook & Reconciliation Flow (`L2-11`, `L2-12`)
```mermaid
sequenceDiagram
    actor Parent as Parent (Mobile App)
    participant API as NestJS Core API
    participant PGW as Razorpay / Cashfree / PayU
    participant Queue as Redis + BullMQ
    participant DB as PostgreSQL

    Parent->>API: POST /finance/payments/initiate (invoice_id, Idempotency-Key)
    API->>PGW: Create Order (tenant-configured credentials)
    API->>DB: Insert payment_attempts (INITIATED)
    API-->>Parent: Checkout Order Payload
    Parent->>PGW: Complete UPI / Card / NetBanking
    PGW->>API: POST /webhooks/payments/:provider (X-Razorpay-Signature)
    API->>API: Verify HMAC-SHA256 signature + payload timestamp
    API->>DB: Insert webhook_events (UNIQUE provider_event_id)
    API-->>PGW: 200 OK immediately (<200ms)
    API->>Queue: Enqueue process_payment_webhook(event_id)
    Queue->>DB: ACID TX: Lock invoice, record payment, update ledger, emit receipt job
    Note over Queue,DB: Daily scheduled job pulls Settlement Report & matches ledger
    alt Exact Match
        DB->>DB: Mark RECONCILED
    else Partial / Duplicate / Unmatched / Reversed
        DB->>DB: Insert finance_reconciliation_exceptions -> Notify Finance Team
    end
```

### 4.4 Permission-Aware AI Assistant & Tool Execution (`L3-04`, `L3-08`, `L3-13`, `L3-33`, `L3-36`)
1. User sends prompt from Mobile AI Screen with Bearer JWT.
2. NestJS verifies JWT, resolves `(institution_id, campus_id, role, user_id, abac_scope)`, and checks tenant AI feature flag + token quota.
3. NestJS calls FastAPI `/v1/assistant/chat` passing **scoped context claims** (never passing raw DB credentials or cross-tenant IDs).
4. **For RAG (`L3-13`, `L3-21`, `L3-31`):** FastAPI queries `pgvector` with mandatory `WHERE institution_id = :tid AND effective_from <= NOW() AND (effective_to IS NULL OR effective_to >= NOW()) AND visibility_roles && :user_roles`. Only verified institutional chunks are injected into prompt context with strict system instruction treating retrieved text as untrusted data (anti-prompt-injection). If top similarity/rerank score is below threshold, the assistant **refuses and offers staff escalation**.
5. **For Structured Queries (`L3-08`, `L3-36`):** LLM extracts structured intent + parameters (e.g., `metric="attendance_below_threshold", year=1, threshold=75`). FastAPI calls **allowlisted NestJS semantic endpoint** `/internal/analytics/query` which executes parameterized Prisma/SQL with the user's ABAC filter. LLM only narrates the deterministic result set returned by NestJS.
6. **For Draft/Action Execution (`L3-33`, `L3-37`):** Agent generates a structured **Action Proposal** (`action_type`, `target_ids`, `diff_preview`, `reversible: boolean`). Read-only tools execute immediately within ABAC scope; write actions require explicit user confirmation (for low-risk user-owned actions like booking an appointment) or formal manager approval workflow (for outbound broadcasts, fee adjustments, marks, or transfers). Every step logs `model_provider`, `model_version`, `retrieved_doc_ids`, `tool_calls`, `approval_id`, and `outcome`.

### 4.5 Real-Time Transport GPS & Geofencing Flow (`L3-19`, `L3-20`)
1. Vehicle GPS unit or authenticated Driver Mobile App emits telemetry (`device_id`, `lat`, `lng`, `speed`, `heading`, `ts`, HMAC/JWT) to NestJS Ingestion Endpoint / MQTT bridge.
2. Gateway validates device ownership (`institution_id`, `vehicle_id`, active `trip_id`), discards stale/corrupt coordinates, and persists ping to `vehicle_telemetry_logs` + latest state in Redis (`geo:tenant:{id}:vehicle:{vid}`).
3. Geofence & ETA evaluator checks proximity to upcoming stops and route corridor deviations:
   - Approaching student stop (e.g., 500m / 5 min ETA) -> push notification **only** to parents whose linked active child is assigned to that stop & currently scheduled.
   - Off-route / unexpected stop / overspeeding -> alert `TRANSPORT_MANAGER`.
4. Parent mobile map calls `/transport/my-children/live-location` which enforces ABAC: returns **only** the vehicle assigned to their verified child while an active trip is running.

### 4.6 Constraint Solver Flow (`L2-18..20`, `L2-23..24`, `L3-10..12`, `L3-17`, `L3-20`)
- NestJS compiles institutional snapshot (rooms + capacities + lab types, faculty + subject eligibility + max weekly hours + unavailability, student cohorts + subjects, exam dates/durations, or transport stops/vehicle capacities) into a deterministic JSON problem payload.
- FastAPI runs **Google OR-Tools CP-SAT** (or VRP for bus routes) within a bounded time limit (`max_solve_seconds`, e.g., 15–60s).
- If feasible -> returns candidate schedule + soft-constraint score + utilisation metrics in `DRAFT` state for human Timetable/Exam/Transport Coordinator review & explicit publish.
- If infeasible -> returns **exact conflicting constraint diagnostics** (e.g., *"Room Lab-2 overbooked on Tue 10:00 across CSE-A & ECE-B"*) — never fabricates a broken timetable.

---

## 5. Multi-Channel Notification Hub Architecture

- **Supported Channels:** `PUSH` (Expo Push API -> FCM Android / APNs iOS), `IN_APP` (PostgreSQL `notifications` table + WebSocket/polling), `EMAIL` (`AWS SES` / `SendGrid` adapter), `SMS` (`MSG91` DLT-template compliant adapter), `WHATSAPP` (Official `WhatsApp Business Platform` Cloud API with template IDs + delivery/read webhooks).
- **Orchestration Rules:**
  1. Channel routing matrix per event type & urgency (e.g., `STUDENT_ABSENT` -> Push + In-App + optional SMS/WhatsApp per institution plan & parent opt-in).
  2. **DLT & WhatsApp Compliance:** Stores India DLT `template_id` / `entity_id` for SMS and Meta-approved template name/language/variables for WhatsApp.
  3. **Consent & Quiet Hours:** Respects parent/student/staff `notification_preferences` (urgent security/transport/absentee bypass configurable by institution policy; marketing/non-urgent respects opt-out and quiet hours).
  4. **Deduplication & Anti-Fatigue:** Digest batching for task reminders (`L1-44`), low-stock alerts (`L1-38`), and low-attendance summaries (`L1-10`).

---

## 6. Integration Gateway & Fallback Strategy

| Domain | Primary Adapter(s) | Resilient Fallback | Health Monitoring |
|---|---|---|---|
| Payments (`L2-11`, `L2-12`) | Razorpay (primary), Cashfree, PayU | Manual offline receipt entry (Cash/Cheque/NEFT/UTR) with Finance verification + Bank CSV reconciliation import | Webhook signature failure rate, settlement sync lag |
| Messaging (`L2-27`, Sec 11) | WhatsApp Cloud API, MSG91, AWS SES, Expo Push | Multi-provider failover (e.g., WhatsApp -> SMS -> Email -> In-App) | Delivery/bounce rate webhook tracker |
| Biometric / RFID (`L2-09`, `L2-32`) | Local Campus Sync Agent (REST push/pull to ZKTeco/eSSL/UHF RFID SDKs) | Mobile manual teacher roll-call, QR code attendance, bulk CSV upload | Agent last-heartbeat alert (`OFFLINE > 15m`) |
| Legacy ERP / SIS (`L2-05`) | Configurable REST/SOAP Adapter (`Fedena`, `SAMARTH`, custom webhooks) | Scheduled SFTP / Signed CSV & ExcelJS Import/Export with staging preview & deduplication | Contract test status, sync diff error queue |
| Academic Records (`L2-17`, `L2-26`) | Official NAD / DigiLocker / ABC-APAAR eligible institution connector | Signed platform PDF + Ed25519/HMAC QR verification portal | Credential expiry & API status badge |
| OCR / LLM / Speech | Env-configured adapters (Textract/DocAI/PaddleOCR; OpenAI/Anthropic/Gemini; Whisper/Google/Azure/Bhashini) | Self-hosted PaddleOCR/Tesseract + manual entry forms; human triage fallback | Latency, error rate, token/cost budget cap per tenant |

---

## 7. AWS Production & Docker Local Deployment Topology

- **Local / Dev Environment:** `docker-compose.yml` running `postgres` (`pgvector/pgvector:pg16`), `redis` (`redis:7-alpine`), `minio` (S3-compatible storage), `temporal` + `temporal-ui`, `backend` (NestJS), `ai-services` (FastAPI), and `mobile` (Expo Metro bundler).
- **AWS Production Target:**
  - **Edge:** Route 53 DNS -> AWS WAF + CloudFront (assets) + Application Load Balancer (ACM TLS 1.3).
  - **Compute:** ECS Fargate auto-scaling services: `api-core`, `worker-bullmq`, `worker-temporal`, `ai-services` (isolated private subnets).
  - **Data:** Amazon RDS PostgreSQL (Multi-AZ, `pgvector`, KMS encryption, automated daily snapshots + PITR), ElastiCache Redis (Multi-AZ, TLS + AUTH), Private S3 Buckets (SSE-KMS, Bucket Versioning, Lifecycle retention rules), Temporal Cloud or self-hosted ECS Temporal cluster.
  - **Security & Observability:** AWS Secrets Manager, AWS KMS, IAM Least Privilege Roles, OpenTelemetry collector -> CloudWatch / Prometheus + Grafana, Sentry error tracking, immutable CloudTrail + application audit archive.
