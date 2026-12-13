# DATABASE_DESIGN.md — Normalized Multi-Tenant PostgreSQL + pgvector Schema Architecture

> **Database Engine:** PostgreSQL 16 with `pgvector`, `pg_trgm` (for fuzzy duplicate detection `L2-08`), and `uuid-ossp`/`pgcrypto`.
> **ORM & Migrations:** Prisma ORM (`/database/prisma/schema.prisma`) + raw SQL migration extensions for PostgreSQL **Row-Level Security (RLS)**, partial indexes, and `pgvector` HNSW indexes.

---

## 1. Multi-Tenancy & Isolation Architecture

Every institution-owned table enforces **two layers of tenant isolation**:
1. **Application Layer (Prisma Client Extension + NestJS AsyncLocalStorage Tenant Context):** Automatically injects `institution_id` (and optional `campus_id`) on every `find`, `count`, `update`, and `delete` unless explicitly running inside a `SUPER_ADMIN` platform-level context.
2. **Database Layer (PostgreSQL RLS):** Session variable `SET LOCAL app.current_institution_id = '<uuid>'` is set inside every Prisma transaction callback (`$transaction`), enforced by PostgreSQL Row-Level Security policies so even a bug in application SQL cannot leak cross-tenant rows.

### Global Conventions Across All Entities
- Primary Keys: `id UUID` (UUIDv7 time-ordered where high-write, UUIDv4 otherwise).
- Mandatory Tenant Columns (on all tenant-owned tables): `institution_id UUID NOT NULL REFERENCES institutions(id)` and nullable `campus_id UUID REFERENCES campuses(id)`.
- Standard Audit Columns: `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `updated_at TIMESTAMPTZ NOT NULL`, `created_by UUID`, `updated_by UUID`, `deleted_at TIMESTAMPTZ` (soft-delete only where legally permitted; hard purge jobs for DPDP erasure).
- Financial & Ledger Immutability: Payment transactions, ledger entries, receipt sequences, and audit logs are **append-only** (corrections via compensating credit/debit entries, never silent `UPDATE`/`DELETE`).

---

## 2. Core Entity Groups & Table Catalog

### Group A: Tenancy, Governance & Subscriptions
1. **`institutions`**: `id`, `code` (unique slug), `name`, `institution_type` (`SCHOOL`, `COLLEGE`, `UNIVERSITY`, `TRUST`), `board_or_affiliation` (CBSE, ICSE, State, AICTE, UGC, NAAC), `udise_code`, `aishe_code`, `sats_id`, `nad_institution_id`, `status` (`PENDING_APPROVAL`, `ACTIVE`, `SUSPENDED`, `ARCHIVED`), `branding_config JSONB` (logo S3 key, primary/accent hex, address, signature assets), `feature_flags JSONB`, `dpdp_settings JSONB`.
2. **`campuses`**: `id`, `institution_id`, `name`, `code`, `address`, `city`, `state`, `pincode`, `timezone` (default `Asia/Kolkata`), `is_primary BOOLEAN`.
3. **`subscription_plans` & `institution_subscriptions`**: plan tiers, module entitlements, active user/student quotas, AI token/OCR monthly limits, billing status.
4. **`institution_settings`**: versioned policy key-value/JSONB settings (`attendance_threshold_pct`, `late_fee_rules`, `leave_policies`, `quiet_hours`, `student_id_format`, `receipt_prefix`).

### Group B: Identity, RBAC, ABAC & Consent
5. **`users`**: `id`, `email` (nullable), `phone_e164` (nullable), `password_hash` (Argon2id), `mfa_enabled`, `mfa_secret_encrypted`, `status` (`ACTIVE`, `LOCKED`, `SUSPENDED`), `last_login_at`. *(Note: A user may hold scoped memberships across roles or institutions via `user_memberships`.)*
6. **`user_memberships`**: `id`, `user_id`, `institution_id`, `campus_id`, `role_id`, `department_id`, `is_primary`, `status`, `abac_scope JSONB` (e.g., `{"classSectionIds": [...], "hostelBlockIds": [...]}`).
7. **`roles` & `permissions` & `role_permissions`**: System-seeded base roles (9 primary + departmental specialist roles) + custom institutional roles mapped to granular `resource:action:scope` permissions.
8. **`refresh_tokens` & `otp_challenges` & `user_devices`**: Hashed rotating refresh tokens (family revocation on reuse), hashed OTP codes with attempt limit, Expo Push tokens & device metadata.
9. **`consent_records`**: `id`, `institution_id`, `subject_user_id`, `student_id`, `guardian_user_id`, `purpose` (`ADMISSION_PROCESSING`, `CHILD_EDUCATION_CORE`, `WHATSAPP_COMMS`, `TRANSPORT_GPS`, `VOICE_RECORDING`, `FACE_BIOMETRICS`), `status` (`GRANTED`, `WITHDRAWN`, `EXPIRED`), `verifiable_method`, `evidence_ref`, `granted_at`, `withdrawn_at`.

### Group C: Academic Structure
10. **`academic_years`**: `id`, `institution_id`, `name` (e.g., `2026-27`), `start_date`, `end_date`, `is_current`.
11. **`terms_semesters`**: `id`, `institution_id`, `academic_year_id`, `name` (`Term 1`, `Semester 3`), `sequence_no`, `start_date`, `end_date`.
12. **`holiday_calendars`**: `id`, `institution_id`, `campus_id`, `academic_year_id`, `holiday_date`, `title`, `holiday_type` (`PUBLIC`, `INSTITUTION`, `EXAM_PREP`), `applies_to_staff BOOLEAN`.
13. **`departments`**: `id`, `institution_id`, `campus_id`, `code`, `name`, `hod_employee_id`.
14. **`programs_classes`**: `id`, `institution_id`, `campus_id`, `department_id`, `name` (`Grade 10`, `B.Tech CSE`), `level_type` (`SCHOOL_GRADE`, `UG`, `PG`, `DIPLOMA`), `duration_years`.
15. **`sections_batches`**: `id`, `institution_id`, `academic_year_id`, `program_class_id`, `name` (`A`, `Batch 2026-A`), `class_teacher_id`, `capacity`, `home_room_id`.
16. **`subjects_courses`**: `id`, `institution_id`, `department_id`, `code`, `name`, `credits`, `subject_type` (`THEORY`, `LAB`, `ELECTIVE`), `is_mandatory`.
17. **`class_subject_allocations`**: Links `section_batch_id` + `subject_course_id` + `faculty_employee_id` + `term_semester_id` (source of truth for Teacher ABAC access!).

### Group D: Students, Parents, Admissions & Lifecycle (`L1-01..08`, `L2-01..08`)
18. **`admission_enquiries`**: `id`, `institution_id`, `campus_id`, `enquiry_no`, `applicant_name`, `dob`, `target_program_id`, `parent_name`, `parent_phone`, `parent_email`, `source` (`MOBILE`, `CHATBOT`, `VOICE_AI`, `WALKIN`, `WEB`), `assigned_counsellor_id`, `next_followup_at`, `stage` (`NEW`, `CONTACTED`, `VISIT_SCHEDULED`, `CONVERTED`, `LOST`), `ai_summary TEXT`.
19. **`admission_applications`**: `id`, `institution_id`, `campus_id`, `academic_year_id`, `enquiry_id`, `application_no`, `program_class_id`, `applicant_data JSONB`, `eligibility_status` (`PENDING`, `ELIGIBLE`, `INELIGIBLE_REVIEW`, `MANUAL_OVERRIDE`), `eligibility_reasons JSONB`, `workflow_instance_id`, `status` (`DRAFT`, `SUBMITTED`, `DOC_VERIFICATION`, `INTERVIEW`, `APPROVED`, `WAITLISTED`, `REJECTED`, `ENROLLED`).
20. **`students`**: `id`, `institution_id`, `campus_id`, `user_id`, `admission_number` (unique per `institution_id`), `apaar_abc_id`, `sats_student_id`, `first_name`, `last_name`, `dob`, `gender`, `blood_group`, `category`, `current_program_class_id`, `current_section_id`, `roll_number`, `status` (`ACTIVE`, `ON_LEAVE`, `TRANSFERRED`, `WITHDRAWN`, `ALUMNI`), `enrolled_at`, `exited_at`.
21. **`parents_guardians` & `student_parent_links`**: Links `user_id` (Parent role) to `student_id` with `relationship` (`MOTHER`, `FATHER`, `LEGAL_GUARDIAN`), `is_primary_contact`, `can_view_finance`, `can_track_transport`, `verified_at`.
22. **`student_update_requests` (`L1-06`) & `student_lifecycle_requests` (`L2-06`, `L2-07`) & `duplicate_candidate_flags` (`L2-08`)**: Tracks profile change approvals, transfer/withdrawal multi-department clearances (`Library`, `Finance`, `Hostel`, `Lab`, `Transport`), and pg_trgm/rule fuzzy duplicate pairs awaiting merge review.

### Group E: Attendance & Biometric Devices (`L1-09..11`, `L2-09..10`, `L3-06..07`)
23. **`attendance_sessions`**: `id`, `institution_id`, `campus_id`, `attendance_date`, `section_batch_id`, `subject_course_id` (nullable for daily school roll-call), `period_no`, `marked_by_user_id`, `source` (`MOBILE_APP`, `BIOMETRIC_RFID`, `QR`, `FACE_OPT_IN`, `MANUAL_IMPORT`), `is_finalised`.
24. **`attendance_records`**: `id`, `institution_id`, `session_id`, `student_id`, `status` (`PRESENT`, `ABSENT`, `LATE`, `HALF_DAY`, `EXCUSED_LEAVE`, `ON_DUTY`), `device_event_id`, `confidence_score`, `remarks`. *(Unique index `(session_id, student_id)`).*
25. **`attendance_devices` & `biometric_raw_events`**: Registered biometric/RFID/camera devices, heartbeat timestamps, vendor adapter type, raw device log + deduplication hash + sync status.
26. **`attendance_correction_requests` (`L2-10`) & `attendance_anomaly_alerts` (`L3-07`)**: Correction request workflow + ML/pattern absence cluster alerts for human review.

### Group F: Finance, Fee Ledger & Reconciliation (`L1-12..14`, `L2-11..15`)
27. **`fee_structures` & `fee_heads` & `fee_instalment_schedules`**: Per academic year & program/class fee breakdown, GST/tax flags if applicable, due dates, late-fee rules.
28. **`student_fee_accounts` & `fee_invoices` & `fee_invoice_items`**: Assigned student obligations, instalment invoices, balance due, overdue flags.
29. **`payment_transactions`**: `id`, `institution_id`, `student_id`, `invoice_id`, `receipt_number` (atomic unique per tenant/FY), `amount_paise BIGINT` (stored as integer paise — never floating-point currency!), `currency CHAR(3) DEFAULT 'INR'`, `payment_mode` (`RAZORPAY`, `CASHFREE`, `PAYU`, `UPI_MANUAL`, `NEFT`, `CASH`, `CHEQUE`), `provider_payment_id`, `provider_order_id`, `status` (`INITIATED`, `CAPTURED`, `FAILED`, `REFUNDED`), `idempotency_key`, `paid_at`.
30. **`payment_webhook_events` & `reconciliation_batches` & `reconciliation_exceptions` (`L2-11`, `L2-12`)**: Raw signed webhook payloads (unique `(provider, provider_event_id)`), settlement file matching, and Finance Exception Queue.
31. **`fee_concession_requests` (`L2-15`) & `refund_requests` (`L2-14`)**: Tightly scoped approval records with mandatory supporting documents and workflow linkage.

### Group G: Certificates, Timetable & Examinations (`L1-15..18`, `L2-16..26`, `L3-10..12`)
32. **`certificate_templates` & `certificate_requests` & `issued_certificates`**: Template HTML/Handlebars versions, request status, cross-dept `no_dues_clearances` JSONB/table, unique certificate serial, SHA-256 PDF hash, `verification_token` (signed QR code payload `L2-17`), `revoked_at`.
33. **`rooms_venues`**: `id`, `institution_id`, `campus_id`, `code`, `name`, `room_type` (`CLASSROOM`, `LAB`, `AUDITORIUM`, `EXAM_HALL`), `seating_capacity`, `exam_capacity`, `equipment_tags`.
34. **`timetable_versions` & `timetable_slots` & `substitute_assignments` (`L2-18..21`, `L3-10..11`, `L3-17`)**: Draft/Published solver schedules, day-of-week + period slots, room & faculty assignment, and substitute cover acceptance records.
35. **`exam_cycles` & `exam_papers` & `hall_tickets` & `exam_seating_plans` & `invigilation_duties` (`L2-22..24`, `L3-12`)**: Exam schedules, eligibility gate results, QR hall tickets, OR-Tools seating grid `(room_id, bench_row, bench_col, student_id)`, faculty duty roster.
36. **`exam_marks` & `marksheets` (`L2-25..26`)**: Subject marks (theory/practical/internal), moderation/HOD/Exam-Controller lock state (`DRAFT -> SUBMITTED -> VERIFIED -> PUBLISHED`), generated marksheet PDF + QR hash.

### Group H: Communication, Leave, Library & Front Office (`L1-19..32`, `L2-27..33`)
37. **`circulars` & `circular_deliveries` & `feedback_forms` & `feedback_responses` & `inbound_email_triage`**: Audience-targeted circulars with read tracking, PTM/event surveys, classified inbound emails (`L2-29`, `L3-15`).
38. **`leave_applications` & `employee_leave_balances`**: Student and employee leave requests, leave type (`CL`, `EL`, `ML`, `OD`, `SICK`), balance ledger, approval workflow link, auto-sync trigger to `attendance_records` (`L2-30`) and `substitute_assignments` (`L2-31`).
39. **`library_books` & `library_book_copies` & `library_transactions` & `library_reservations`**: Catalog ISBN/tags, physical copy barcode/RFID EPC tags (`L2-32`), issue/return/due dates, deterministic fine calculation (`L1-28`), FIFO reservations (`L2-33`).
40. **`visitors` & `appointments` & `inward_outward_register` (`L1-29..32`)**: Visitor pass logs, parent-staff appointment slots, inward/outward correspondence diary numbers.

### Group I: Campus Operations (Transport, Hostel, HR, Procurement, Inventory, Maintenance, Grievances, Events, Placements, Compliance)
41. **`vehicles`, `drivers`, `vehicle_maintenance_logs`, `transport_routes`, `route_stops`, `student_transport_assignments`, `transport_trips`, `vehicle_telemetry_logs`, `geofence_events`**: Fleet, document expiry (`L2-35`), route stop sequence (`L2-34`), student-bus links, active trip GPS tracking (`L3-19`), OR-Tools route versions (`L3-20`).
42. **`hostel_buildings`, `hostel_rooms`, `hostel_allocations`, `hostel_complaints` (`L2-36..37`, `L3-21`)**: Room capacity/gender/year constraints, allocations, hostel tickets.
43. **`employees`, `employee_documents`, `employee_contracts`, `faculty_onboarding_checklists`, `payroll_input_batches`, `job_postings`, `recruitment_candidates`, `performance_insight_snapshots`**: HR master (`L1-33..35`), onboarding (`L2-38`), monthly payroll freeze (`L2-39`), contract expiry (`L2-40`), AI recruitment summaries (`L3-22`), agreed performance summaries (`L3-23`).
44. **`purchase_requisitions`, `supplier_quotations`, `purchase_orders`, `inventory_items`, `stock_transactions`, `goods_receipts`**: Requisitions (`L1-36`), multi-tier PO approvals (`L2-41`), quotation extraction & comparison (`L2-42`), atomic stock ledger & low-stock alerts (`L1-37..38`, `L2-43`), reorder forecast (`L3-24`).
45. **`maintenance_tickets`, `equipment_assets`, `sensor_telemetry`, `grievances`**: Tickets (`L1-39..40`, `L2-44..45`), predictive maintenance anomalies (`L3-25..26`), confidential/restricted-scope grievances (`L2-46..47`, `L3-27`).
46. **`events`, `event_registrations`, `placement_companies`, `placement_drives`, `student_resumes`, `placement_applications`, `interview_schedules`**: Events + QR attendance (`L1-41..43`, `L2-48`, `L3-28`), College Placements (`L2-49..51`, `L3-29..30`).
47. **`compliance_documents`, `department_report_submissions`, `accreditation_criteria_mappings`, `daily_admin_reports`, `meetings_and_minutes`, `admin_tasks`**: Compliance expiry (`L2-52`), dept report collection (`L2-53`), consolidated reports (`L1-45`, `L2-54`), accreditation RAG mapping (`L3-31..32`), meeting minutes (`L1-46`, `L3-34`), tasks (`L1-44`, `L2-57`).

### Group J: Workflow Engine, Outbox, Notifications, Documents, AI & Audit
48. **`workflow_definitions`, `workflow_instances`, `workflow_step_tasks`, `exception_queue_items`**: Versioned institutional approval matrices, Temporal execution IDs, SLAs, dead-letter/manual override queue.
49. **`outbox_events`**: `id`, `institution_id`, `aggregate_type`, `aggregate_id`, `event_type`, `payload JSONB`, `idempotency_key`, `status` (`PENDING`, `DISPATCHED`, `FAILED`), `attempts`, `next_retry_at`.
50. **`notifications` & `notification_delivery_logs`**: In-app feed + per-channel delivery attempt status (Expo Push, SES, MSG91, WhatsApp webhook statuses).
51. **`documents` & `document_chunks` & `ai_document_extractions`**: Private S3 keys, OCR extraction JSON + confidence + reviewer action, **`embedding VECTOR(1536)`** (configurable dimension) with `institution_id`, `visibility_roles TEXT[]`, `effective_from`, `effective_to`, HNSW index for `pgvector`.
52. **`ai_conversations`, `ai_messages`, `ai_tool_executions`, `ml_predictions`, `solver_runs`, `voice_call_logs`**: Complete AI observability, prompt/model version logging, SHAP explanation payloads for predictions, OR-Tools solver run diagnostics, consent-logged call transcripts.
53. **`audit_logs` & `integration_configs` & `integration_sync_logs`**: Immutable append-only audit trail (actor, role, institution, IP/device, action, target, before/after diff, AI model metadata) + encrypted tenant integration secrets (AES-256-GCM envelope using KMS key) + connector health telemetry.

---

## 3. Critical Constraints & Indexing Strategy

- **Tenant Composite Indexes:** Almost every secondary index starts with `(institution_id, ...)` to prevent full-table scans across tenants (e.g., `(institution_id, attendance_date, section_batch_id)`, `(institution_id, status, created_at)`).
- **Monetary Precision:** All fee amounts, fines, refunds, and payroll totals use integer `BIGINT` in **paise** (1 INR = 100 paise) — zero floating-point rounding drift.
- **Unique Constraints:**
  - `(institution_id, admission_number)` on `students`
  - `(institution_id, receipt_number)` on `payment_transactions`
  - `(provider, provider_event_id)` on `payment_webhook_events`
  - `(institution_id, certificate_serial)` on `issued_certificates`
  - `(session_id, student_id)` on `attendance_records`
- **Data Retention & Erasure Readiness:** Partition `audit_logs`, `vehicle_telemetry_logs`, and `biometric_raw_events` monthly by timestamp so retention windows (`dpdp_settings`) drop expired partitions cleanly, and maintain a cascade tombstone/purge worker that propagates deletions across PostgreSQL, `document_chunks` (`pgvector`), Redis caches, and S3 objects.
