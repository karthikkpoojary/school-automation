# SECURITY_AND_DPDP.md — Security, RBAC/ABAC, Indian DPDP Compliance & AI Governance

> **Scope:** Security and data-protection architecture handling sensitive student (including minors), parent, financial, employee, grievance, medical/health, transport location, voice, and optional biometric records in India.

---

## 1. Multi-Tenant & Identity Security Architecture

### 1.1 Authentication & Session Lifecycle
- **Password Hashing:** `Argon2id` (memory-hard) with per-user salt; password policy enforced via Zod/backend validators; never store or log plain-text passwords.
- **OTP & Phone/Email Verification:** 6-digit CSPRNG OTP stored as `HMAC-SHA256(otp)` in Redis/PostgreSQL with 5-minute TTL, max 5 failed attempts, and per-phone/IP rate limits.
- **MFA Enforcement:** Mandatory TOTP / WebAuthn / verified OTP step-up for privileged roles: `SUPER_ADMIN`, `PRINCIPAL_ADMIN`, `FINANCE_ACCOUNTANT`, `HR_ADMIN` (and configurable for other roles).
- **JWT + Rotating Refresh Tokens:**
  - Short-lived `accessToken` (15 minutes, RS256/EdDSA signed) containing `sub` (`userId`), `iid` (`institutionId`), `cid` (`campusId`), `role`, `mfaVerified`, `jti`.
  - Opaque `refreshToken` (14–30 days, hashed with SHA-256 in `refresh_tokens`) stored exclusively in **`expo-secure-store`** (iOS Keychain / Android Keystore) on mobile.
  - Automatic reuse detection: presenting an already-rotated refresh token revokes the entire token family immediately and triggers a security alert.
- **Institution Switching:** Users belonging to multiple campuses or institutions (e.g., parent with children in two schools of a trust, or Super Admin) explicitly invoke `/v1/auth/switch-context` to mint a newly scoped JWT—never switching tenant via untrusted client headers alone.

---

## 2. Backend-Enforced RBAC + ABAC Authorization Matrix

**Golden Rule:** Mobile UI hides unauthorized tabs/actions only for clean UX. **Every endpoint, report export, S3 signed URL generator, WebSocket room, and AI tool validates both RBAC permission and ABAC ownership/scope on the backend.**

### 2.1 Primary Role Access Summary (9 Core Roles)

| Domain / Resource | `SUPER_ADMIN` | `PRINCIPAL_ADMIN` | `TEACHER_FACULTY` | `STUDENT` | `PARENT` | `FINANCE_ACCOUNTANT` | `HR_ADMIN` | `TRANSPORT_MANAGER` | `LIBRARIAN` |
|---|---|---|---|---|---|---|---|---|---|
| Platform Tenants / Plans | Full | - | - | - | - | - | - | - | - |
| Institution Config & Workflows | - | Full (own tenant) | - | - | - | Read Fee Config | Read HR Config | Read Route Config | Read Lib Config |
| Admissions & Doc Review | - | Full | - | - | Own Enquiry/App | View Fee Status | - | - | - |
| Student Profiles | - | Full | Assigned Classes (Masked PII) | Self Only | Linked Children Only | Fee-Required Fields | - | Transport-Linked List | Lib Card ID/Name |
| Attendance Marking & Alerts | - | Full + Override | Assigned Classes | View Self | View Linked Child | - | View Staff Att. | - | - |
| Finance, Fees, Receipts | - | Approve Refunds/Concessions | - | View Self Invoices/Receipts | View/Pay Linked Child | Full Operations | Payroll Input Only | Bus Fee Tier Read | Fine Post Only |
| Exams & Marks | - | Publish / Lock | Assigned Subject Marks | Self Hall Ticket & Published Marks | Linked Child Published Marks | Exam Fee Eligibility Check | - | - | - |
| Certificates & No-Dues | - | Full + Sign-off | - | Request / Download Self | Download Linked Child | Finance No-Dues Sign-off | Exp. Cert Issue | Transport No-Dues | Lib No-Dues Sign-off |
| Leave Management | - | Approve Faculty / Override | Apply Self + Approve Class Student Leave | Apply Self | Co-sign / View Child | - | Full Staff Leave Balances | Driver Leave View | - |
| Library | - | Summary Read | Borrow Self | Reserve / Borrow Self | Child Borrowing Read | Fine Sync Read | - | - | Full Operations |
| Transport & Live GPS | - | Fleet Oversight | - | Assigned Bus ETA (if college) | **Linked Child Active Bus Only** | Fee Linkage | Driver Docs Link | Full Fleet, GPS & Routes | - |
| HR & Payroll Inputs | - | Approve Hiring / Contracts | Self Profile / Payslip Inputs | - | - | Payroll Summary Read | Full HR Operations | - | - |
| Confidential Grievances / Health | - | Designated Committee Only | - | Submit Self + View Own | Submit/View Child's | - | Staff Grievance Committee | Transport Complaints Only | - |
| AI Assistants | Platform Usage Stats | Institution AI + Analytics | Class/Policy AI | Scoped Student AI | Scoped Parent/Admission AI | Finance Semantic AI | HR/Recruitment Assist | Route Optimiser | Library Recommender |

### 2.2 Tightened Access Groups (Sensitive Data Isolation)
As mandated by Level 2 Sec 4.3 & Level 3 Sec 8:
- **Grievance, Disciplinary, Disability/Health & Financial Concession Records:** Protected by **explicit ABAC access groups** (`sensitive_case_committee_members`). Even a general administrator or teacher cannot view sealed grievance attachments, POSH/anti-ragging complaints, student health records, or family income proofs for concessions unless explicitly assigned.
- **Super Admin Privacy Boundary:** `SUPER_ADMIN` can inspect aggregate telemetry, billing, health metrics, and institution onboarding metadata. Accessing tenant PII for support requires a time-bound, tenant-approved **Break-Glass Support Token** logged in both platform and tenant `audit_logs`.

---

## 3. Indian DPDP Act 2023 & DPDP Rules 2025 Compliance Controls

*(Research Note: Level 1, Level 2 & Level 3 reports explicitly observe phased commencement under DPDP Rules 2025 with 18-month provisions scheduled through May 2027 and advise confirming exact institution/vendor obligations with Indian privacy counsel prior to commercial launch.)*

1. **Purpose Limitation & Data Minimisation:**
   - Separate core educational/statutory fields from optional modules (marketing, voice recording, camera biometrics).
   - Never send full student profiles, Aadhaar numbers, or bulk database tables to external LLMs.
2. **Verifiable Parental Consent (Minors / School Tenants):**
   - For school students (`< 18` years), parent-child identity linkage (`student_parent_links`) records explicit consent timestamps, verification method (e.g., DigiLocker/parent verified OTP + institution admission verification), and granular toggles for non-exempt optional processing (`WHATSAPP_COMMS`, `AI_VOICE_CALLING`, `FACE_BIOMETRICS_OPT_IN`).
   - Respect MeitY-noted limited statutory/safety exemptions (core educational tracking & transport safety tracking) strictly within scope—never repurposing child data for behavioural profiling, ads, or unreviewed high-stakes decisions.
3. **Right to Access, Correction, Withdrawal & Erasure:**
   - Mobile **Privacy & Consent Center** screen allowing parents/adult students/employees to view processing purposes, download their personal data export (`L1-06` correction workflow), withdraw optional consents, and submit institutional deletion requests (respecting statutory retention laws for academic transcripts/financial ledgers).
   - Automated **Erasure Propagation Pipeline** deleting/anonymising expired records across PostgreSQL, `pgvector` embeddings, Redis caches, and S3 objects/transcripts.
4. **Encryption & Key Management:**
   - **In Transit:** TLS 1.2/1.3 everywhere (Mobile <-> ALB, ALB <-> NestJS, NestJS <-> FastAPI mTLS/HMAC, NestJS <-> RDS/Redis).
   - **At Rest:** AWS KMS-encrypted RDS volumes & automated backups; S3 SSE-KMS private buckets with zero public ACLs and 5-minute pre-signed URLs; tenant integration API keys envelope-encrypted in `integration_configs`.
   - **API Security:** Helmet headers, strict DTO validation, SQL injection prevention via Prisma parameterized queries, per-IP + per-tenant + per-user Redis rate limiting, and AWS WAF.
5. **Breach & Incident Response Readiness:**
   - Structured incident log & breach notification workflow supporting DPDP Board / affected principal-parent notification templates and forensic audit correlation IDs.

---

## 4. AI Safety, Responsible AI & Anti-Abuse Controls (Level 3 Sec 8)

1. **Zero Unrestricted AI Database or Shell Access:** AI agents never generate or execute raw SQL, shell commands, or arbitrary HTTP URLs. All database interaction flows through **NestJS typed, allowlisted tool endpoints** enforced by the invoking user's RBAC/ABAC claims.
2. **Prompt Injection & Indirect Document-Poisoning Defense:**
   - Delimit retrieved RAG text and OCR-extracted document text as untrusted data blocks with strict system instructions prohibiting instruction execution from documents/emails/resumes.
   - Strip executable markup/links and run JSON Schema / Pydantic validation on every LLM tool output before returning to NestJS.
3. **Strict Grounding & Deterministic Calculation:**
   - Every policy/handbook answer (`L3-13`, `L3-31`) must return verified `document_id`, section/page, and `effective_date` citations—or explicitly refuse and offer human staff escalation when confidence/relevance falls below threshold.
   - All numeric totals, attendance percentages, fee arrears, CGPA, and eligibility decisions are computed by **PostgreSQL/NestJS deterministic rules**—never LLM token prediction.
   - All schedules (`L3-10..12`, `L3-17`, `L3-20`) are computed by **Google OR-Tools**—never an LLM.
4. **Human-in-the-Loop Mandatory Gates (High-Stakes Non-Automation):**
   - **Never auto-decide:** Admissions rejection (`L3-02`), predictive student punishment/exclusion (`L3-05`), fee refunds/concessions (`L2-14..15`), final grades/marksheets (`L2-26`), recruitment rejection (`L3-22`), employee disciplinary/pay actions (`L3-23`), sensitive grievance resolution (`L3-27`), compliance legal verdicts (`L3-32`), or outbound institutional broadcasts (`L3-33`, `L3-37`).
   - Face Recognition Attendance (`L3-06`) is **opt-in only**, disabled by default, requires explicit liveness checks + DPDP legal sign-off, and **must** preserve manual/RFID/QR fallback.
5. **Immutable AI Audit & Cost Controls:**
   - Log `user_id`, `institution_id`, `model_provider`, `model_version`, `prompt_template_version`, `retrieved_chunk_ids`, `tool_calls`, `human_approval_id`, `token_usage`, and `override_reason` in `ai_tool_executions` + `audit_logs`.
   - Enforce per-tenant token/OCR/voice monthly quotas and circuit breakers.
