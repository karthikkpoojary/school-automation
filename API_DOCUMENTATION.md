# API_DOCUMENTATION.md — API Contract & Integration Specification

> **Base URL:** `https://api.<domain>/api/v1` (Swagger / OpenAPI 3.1 served at `/api/docs` in non-production / authenticated admin environments).
> **Content-Type:** `application/json` (Multipart via S3 pre-signed URL upload flow).

---

## 1. Cross-Cutting API Standards

### 1.1 Standard Headers
- `Authorization: Bearer <jwt_access_token>` (embeds `institutionId`, `campusId`, `userId`, `role`)
- `Idempotency-Key: <uuid-v4>` (Mandatory on all payment, admission conversion, certificate issue, refund, and workflow action `POST` endpoints; cached 24h in Redis/DB)
- `X-Correlation-Id: <uuid>` (Propagated across Mobile -> NestJS -> Temporal -> BullMQ -> FastAPI -> Audit Logs)

### 1.2 Standard Response & Error Envelopes
```json
{
  "success": true,
  "data": { "...": "..." },
  "meta": { "page": 1, "limit": 20, "total": 142, "correlationId": "..." }
}
```
```json
{
  "success": false,
  "error": {
    "code": "TENANT_SCOPE_FORBIDDEN",
    "message": "Human-readable message without leaking sensitive stack/cross-tenant data",
    "details": [],
    "correlationId": "..."
  }
}
```

---

## 2. Core Platform & Domain Endpoint Catalog (Mapped to 141 Automations)

### 2.1 Auth, Tenancy & Super Admin (`/v1/auth`, `/v1/platform`, `/v1/institutions`)
- `POST /v1/auth/login` | `POST /v1/auth/otp/request` | `POST /v1/auth/otp/verify` | `POST /v1/auth/mfa/verify`
- `POST /v1/auth/refresh` | `POST /v1/auth/logout` | `POST /v1/auth/switch-context`
- `GET /v1/platform/institutions` | `POST /v1/platform/institutions` | `PATCH /v1/platform/institutions/:id/status` *(Super Admin)*
- `GET /v1/platform/analytics` | `GET /v1/platform/integrations/health` *(Super Admin)*
- `GET /v1/institutions/current` | `PATCH /v1/institutions/current/settings` | `POST /v1/institutions/current/campuses`
- `GET /v1/institutions/current/roles` | `PUT /v1/institutions/current/roles/:id/permissions`
- `GET /v1/privacy/consents` | `POST /v1/privacy/consents` | `POST /v1/privacy/erasure-requests` *(DPDP)*

### 2.2 Dashboards (`/v1/dashboards`) — Live Database Queries Only
- `GET /v1/dashboards/super-admin` | `GET /v1/dashboards/principal` | `GET /v1/dashboards/teacher`
- `GET /v1/dashboards/student` | `GET /v1/dashboards/parent?studentId=...`
- `GET /v1/dashboards/finance` | `GET /v1/dashboards/hr` | `GET /v1/dashboards/transport` | `GET /v1/dashboards/library`

### 2.3 Admissions & Student Lifecycle (`L1-01..08`, `L2-01..08`, `L3-01..05`)
- `POST /v1/admissions/enquiries` (`L1-01`, `L1-02`) | `GET /v1/admissions/enquiries` | `PATCH /v1/admissions/enquiries/:id/followup` (`L1-03`)
- `POST /v1/admissions/applications` | `POST /v1/admissions/applications/:id/documents/upload-url` | `POST /v1/admissions/applications/:id/documents/:docId/verify` (`L2-01` OCR + human review)
- `POST /v1/admissions/applications/:id/evaluate-eligibility` (`L2-02`, `L3-02`) | `POST /v1/admissions/applications/:id/transition` (`L1-04`, `L2-04`)
- `POST /v1/admissions/applications/:id/enroll` (`L1-05`, `L1-07`, `L2-03` Admission Letter)
- `GET /v1/students` (`L1-08` list + export) | `GET /v1/students/:id` | `POST /v1/students/:id/update-requests` (`L1-06`)
- `POST /v1/students/:id/transfer` (`L2-06`) | `POST /v1/students/:id/withdraw` (`L2-07`)
- `GET /v1/students/duplicates` | `POST /v1/students/duplicates/:flagId/resolve` (`L2-08`)
- `GET /v1/students/risk-insights` (`L3-05` gated counsellor scope)

### 2.4 Attendance & Biometric Devices (`L1-09..11`, `L2-09..10`, `L3-06..07`)
- `POST /v1/attendance/sessions` (`MOBILE_APP`, `QR`, `OFFLINE_SYNC`) | `GET /v1/attendance/reports/daily` (`L1-09`)
- `POST /v1/attendance/devices/events` (Biometric/RFID/Face opt-in edge agent ingest `L2-09`, `L3-06`)
- `POST /v1/attendance/corrections` | `POST /v1/attendance/corrections/:id/decision` (`L2-10`)
- `GET /v1/attendance/anomalies` (`L3-07`) | Triggered jobs: `L1-10` Low Attendance, `L1-11` Absentee Alert

### 2.5 Finance, Payments & Reconciliation (`L1-12..14`, `L2-11..15`, `L3-08..09`)
- `GET /v1/finance/fee-structures` | `POST /v1/finance/fee-structures` | `GET /v1/finance/invoices` | `GET /v1/finance/reports/pending` (`L1-14`)
- `POST /v1/finance/payments/initiate` (`L2-11`) | `POST /v1/finance/payments/manual` | `GET /v1/finance/payments/:id/receipt` (`L1-13` PDF)
- `POST /v1/webhooks/payments/:provider` (`Razorpay`/`Cashfree`/`PayU` signed HMAC webhook)
- `POST /v1/finance/reconciliation/run` | `GET /v1/finance/reconciliation/exceptions` | `POST /v1/finance/reconciliation/exceptions/:id/resolve` (`L2-12`)
- `GET /v1/finance/instalments/overdue` (`L2-13`) | `POST /v1/finance/refunds` (`L2-14`) | `POST /v1/finance/concessions` (`L2-15`)
- `GET /v1/finance/forecasts` (`L3-09`)

### 2.6 Certificates, Timetable & Examinations (`L1-15..18`, `L2-16..26`, `L3-10..12`)
- `POST /v1/certificates/requests` (`L1-15..18`, `L2-16`) | `GET /v1/certificates/issued/:id/download`
- `GET /v1/public/certificates/verify/:token` (`L2-17` minimal public verification response)
- `POST /v1/timetable/optimize` (`L2-18..19`, `L3-10` OR-Tools job) | `POST /v1/timetable/versions/:id/publish` (`L2-21`)
- `POST /v1/timetable/substitutes/suggest` | `POST /v1/timetable/substitutes/:id/confirm` (`L2-20`, `L2-31`, `L3-11`, `L3-17`)
- `POST /v1/exams/cycles/:id/schedule` (`L3-12`) | `POST /v1/exams/cycles/:id/hall-tickets/generate` (`L2-22`)
- `POST /v1/exams/cycles/:id/seating/generate` (`L2-23`) | `POST /v1/exams/cycles/:id/invigilation/generate` (`L2-24`)
- `PUT /v1/exams/marks` (`L2-25`) | `POST /v1/exams/cycles/:id/marksheets/publish` (`L2-26`)

### 2.7 Communication, Leave, Library & Front Office (`L1-19..32`, `L2-27..33`, `L3-13..18`)
- `POST /v1/communication/circulars` (`L1-19`, `L1-20`, `L2-27`) | `POST /v1/communication/feedback` (`L2-28`)
- `POST /v1/webhooks/whatsapp` | `POST /v1/communication/inbound-emails/ingest` (`L2-29`, `L3-15`)
- `POST /v1/leave/applications` (`L1-23..24`) | `POST /v1/leave/applications/:id/decision` (`L1-25`, `L2-30`, `L2-31`)
- `POST /v1/library/transactions/issue` | `POST /v1/library/transactions/return` (`L1-26..28`, `L2-32`) | `POST /v1/library/reservations` (`L2-33`) | `GET /v1/library/recommendations` (`L3-18`)
- `POST /v1/front-office/visitors` (`L1-29`) | `POST /v1/front-office/appointments` (`L1-30`) | `POST /v1/front-office/documents` (`L1-31..32`)

### 2.8 Campus Ops: Transport, Hostel, HR, Procurement, Inventory, Maintenance, Grievances, Events, Placements, Compliance, Admin
- `GET /v1/transport/my-children/live` (`L3-19` parent-scoped) | `POST /v1/transport/telemetry` (`L3-19`) | `POST /v1/transport/routes/optimize` (`L3-20`) | `GET/POST /v1/transport/vehicles/maintenance` (`L2-35`)
- `POST /v1/hostel/allocations` (`L2-36`) | `POST /v1/hostel/complaints` (`L2-37`)
- `GET/POST /v1/hr/employees` (`L1-33..35`, `L2-40`) | `POST /v1/hr/onboarding` (`L2-38`) | `POST /v1/hr/payroll-batches/consolidate` (`L2-39`) | `POST /v1/hr/recruitment/screen` (`L3-22`) | `GET /v1/hr/performance-insights` (`L3-23`)
- `POST /v1/procurement/requisitions` (`L1-36`, `L2-41`) | `POST /v1/procurement/quotations/compare` (`L2-42`) | `GET /v1/procurement/reorder-suggestions` (`L3-24`)
- `GET/POST /v1/inventory/stock` (`L1-37..38`, `L2-43`)
- `POST /v1/maintenance/tickets` (`L1-39..40`, `L2-44..45`, `L3-26`) | `GET /v1/maintenance/predictive-alerts` (`L3-25`)
- `POST /v1/grievances` (`L2-46..47`, `L3-27`)
- `POST /v1/events` | `POST /v1/events/:id/register` (`L1-41..43`) | `POST /v1/events/:id/qr-attendance` (`L2-48`)
- `GET /v1/placements/drives/:id/eligible-students` (`L2-49`) | `POST /v1/placements/resumes/match` (`L2-50`, `L3-29..30`) | `POST /v1/placements/interviews/schedule` (`L2-51`)
- `GET/POST /v1/compliance/documents` (`L2-52`) | `POST /v1/compliance/accreditation/map` (`L3-31`) | `POST /v1/compliance/analyze` (`L3-32`)
- `GET /v1/admin/reports/daily` (`L1-45`, `L2-53..54`) | `POST /v1/admin/meetings/:id/minutes` (`L1-46`, `L3-34`) | `GET/POST /v1/admin/tasks` (`L1-44`, `L2-57`)
- `GET /v1/workflows/inbox` | `POST /v1/workflows/tasks/:id/act` (`L1-47`, `L2-04`, `L3-35`) | `GET /v1/workflows/exceptions`

### 2.9 AI & Intelligence Gateway (`/v1/ai` -> Internal FastAPI `/internal/v1/*`)
- `POST /v1/ai/chat` (`L3-01`, `L3-04`, `L3-08`, `L3-13`, `L3-16`, `L3-21`, `L3-30`, `L3-33`, `L3-36`)
- `POST /v1/ai/search` (`L2-56`)
- `POST /v1/ai/documents/extract` (`L2-55`, `L2-01`, `L2-42`)
- `POST /v1/ai/voice/session` | `POST /v1/webhooks/telephony/:provider` (`L3-03`, `L3-14`, `L3-16`, `L3-34` with mandatory consent flags)
- `POST /v1/ai/agents/proposals/:id/confirm` (`L3-33`, `L3-37` explicit human approval gate)
- `GET /v1/integrations/connectors` | `POST /v1/integrations/connectors/:type/test` | `POST /v1/integrations/csv-import`
