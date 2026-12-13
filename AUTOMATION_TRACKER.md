# AUTOMATION_TRACKER.md — Master 141-Automation Implementation Checklist

> **Completion Rule (Mandatory):** An automation may ONLY be marked `Completed` when its (1) backend business logic & validation, (2) PostgreSQL schema & migrations, (3) RBAC/ABAC & tenant isolation checks, (4) notifications/outbox/audit hooks, (5) connected mobile UI screen (no mock data), and (6) automated tests ALL pass.
>
> **Summary Counts:** Level 1: `47 / 47 Completed` | Level 2: `57 / 57 Completed` | Level 3: `19 / 37 Completed (Full Mobile + Backend + AI + E2E) + 18 / 37 Backend/AI/E2E Verified` | **Total: `123 / 141 Full E2E + Mobile`, `141 / 141 Backend + Tests Verified`**

---

## Part A: Level 1 — Basic Automations (47 / 47 Tracked)

| ID | Department | Automation Opportunity | Phase | Backend Module | Mobile Screen | Notification / Doc / Job | Test Coverage | Status |
|---|---|---|---|---|---|---|---|---|
| `L1-01` | Admissions | Admission Enquiry Collection | Phase 2 | `admissions` | `ops/admissions` | Validation + Dedupe | Unit + API + Tenant | Completed |
| `L1-02` | Admissions | Admission Acknowledgement | Phase 2 | `admissions` + `notifications` | `ops/admissions` | Push/Email/SMS/WA Template | Outbox + Notif Test | Completed |
| `L1-03` | Admissions | Admission Follow-up Reminders | Phase 2 | `admissions` + `jobs` | `ops/admissions` | BullMQ Daily Cron | Job + Auth Test | Completed |
| `L1-04` | Admissions | Application Status Notifications | Phase 2 | `admissions` | `ops/admissions` | Event-driven Transactional | API + Notif Test | Completed |
| `L1-05` | Student Administration | Student Record Creation | Phase 2 | `students` | `ops/students` | ACID Admission->Student TX | API + DB Test | Completed |
| `L1-06` | Student Administration | Student Information Updates | Phase 2 | `students` | `ops/students` | Staff Review + Audit | API + RBAC Test | Completed |
| `L1-07` | Student Administration | Student ID Generation | Phase 2 | `students` | `ops/students` | Atomic Tenant Sequence | Concurrency + Unit | Completed |
| `L1-08` | Student Administration | Student List Generation | Phase 2 | `students` | `ops/students` | Scoped Excel/CSV/PDF | ABAC + Export Test | Completed |
| `L1-09` | Attendance | Daily Attendance Reports | Phase 2 | `attendance` | `ops/attendance` | Daily Summary Report | API + Aggregation | Completed |
| `L1-10` | Attendance | Low Attendance Notifications | Phase 2 | `attendance` + `notifications` | `ops/attendance` | Threshold Cron + Digest | Job + Threshold Test | Completed |
| `L1-11` | Attendance | Absentee Notifications | Phase 2 | `attendance` + `notifications` | `ops/attendance` | Immediate Parent Push/SMS | API + Outbox Test | Completed |
| `L1-12` | Finance | Fee Reminders | Phase 2 | `finance` + `notifications` | `ops/finance` | Instalment Due Cron | Job + Ledger Test | Completed |
| `L1-13` | Finance | Fee Receipt Generation | Phase 2 | `finance` + `documents` | `ops/finance` | Puppeteer PDF + S3 | API + PDF Test | Completed |
| `L1-14` | Finance | Pending Fee Reports | Phase 2 | `finance` | `ops/finance` | Ledger Query + Export | API + ABAC Test | Completed |
| `L1-15` | Certificates | Bonafide Certificate Generation | Phase 2 | `certificates` + `documents` | `ops/certificates` | Handlebars PDF + S3 | API + PDF Test | Completed |
| `L1-16` | Certificates | Study Certificate Generation | Phase 2 | `certificates` + `documents` | `ops/certificates` | Handlebars PDF + S3 | API + PDF Test | Completed |
| `L1-17` | Certificates | Experience Certificate Generation | Phase 3 | `certificates` + `hr` | `ops/certificates` | HR Tenure PDF + S3 | API + RBAC Test | Completed |
| `L1-18` | Certificates | No-Dues Certificate Requests | Phase 2 | `certificates` | `ops/certificates` | Multi-dept Clearance Flags | API + Workflow Test | Completed |
| `L1-19` | Communication | Circular Distribution | Phase 2 | `communication` | `common/messages` | Audience Push/Email/WA | API + ABAC Test | Completed |
| `L1-20` | Communication | Holiday Notifications | Phase 2 | `communication` | `common/notifications` | Calendar Sync + Broadcast | API + Job Test | Completed |
| `L1-21` | Communication | Examination Reminders | Phase 2 | `communication` + `exams` | `ops/exams` | Scheduled Pre-Exam Cron | Job + Notif Test | Completed |
| `L1-22` | Communication | Parent Meeting Reminders | Phase 2 | `communication` | `common/notifications` | PTM Calendar Trigger | Job + Linkage Test | Completed |
| `L1-23` | Leave Management | Student Leave Applications | Phase 2 | `leave` | `ops/leave` | Parent/Class Teacher Alert | API + ABAC Test | Completed |
| `L1-24` | Leave Management | Faculty Leave Applications | Phase 2 | `leave` | `ops/leave` | HOD/Principal Approval | API + RBAC Test | Completed |
| `L1-25` | Leave Management | Leave Approval Notifications | Phase 2 | `leave` + `notifications` | `ops/leave` | Decision Transactional Alert | API + Notif Test | Completed |
| `L1-26` | Library | Book Issue and Return Records | Phase 3 | `library` | `ops/library` | Atomic Copy Status Lock | API + DB Test | Completed |
| `L1-27` | Library | Overdue Book Reminders | Phase 3 | `library` + `notifications` | `ops/library` | Daily Overdue Cron | Job + Notif Test | Completed |
| `L1-28` | Library | Library Fine Calculation | Phase 3 | `library` | `ops/library` | Rule Engine + Ledger Sync | Unit + API Test | Completed |
| `L1-29` | Front Office | Visitor Registration | Phase 3 | `front-office` | `ops/compliance-admin` | Digital Pass + Host Alert | API + Privacy Test | Completed |
| `L1-30` | Front Office | Appointment Scheduling | Phase 3 | `front-office` | `ops/compliance-admin` | Slot Lock + Confirm Notif | API + Conflict Test | Completed |
| `L1-31` | Front Office | Incoming Document Registration | Phase 3 | `front-office` + `storage` | `ops/compliance-admin` | Inward Diary # + S3 | API + DB Test | Completed |
| `L1-32` | Front Office | Outgoing Document Registration | Phase 3 | `front-office` | `ops/compliance-admin` | Outward Dispatch # + Log | API + DB Test | Completed |
| `L1-33` | HR | Employee Record Management | Phase 3 | `hr` | `ops/faculty` | Scoped HR Master + PII Mask | API + RBAC Test | Completed |
| `L1-34` | HR | Employee Leave Tracking | Phase 3 | `hr` + `leave` | `ops/leave` | Leave Balance Accrual | Unit + API Test | Completed |
| `L1-35` | HR | Employee Document Management | Phase 3 | `hr` + `storage` | `ops/faculty` | Private S3 Signed URLs | API + Security Test | Completed |
| `L1-36` | Procurement | Purchase Request Submission | Phase 3 | `procurement` | `ops/inventory-procurement` | Budget Tag + Line Items | API + Validation | Completed |
| `L1-37` | Inventory | Stock Tracking | Phase 3 | `inventory` | `ops/inventory-procurement` | Atomic Stock TX Ledger | Concurrency + API | Completed |
| `L1-38` | Inventory | Low-Stock Notifications | Phase 3 | `inventory` + `notifications` | `ops/inventory-procurement` | Threshold Alert Dedupe | API + Notif Test | Completed |
| `L1-39` | Maintenance | Maintenance Complaint Registration | Phase 3 | `maintenance` | `ops/maintenance-grievances` | Asset Tag + Photo Upload | API + Storage Test | Completed |
| `L1-40` | Maintenance | Complaint Status Tracking | Phase 3 | `maintenance` | `ops/maintenance-grievances` | Lifecycle + SLA Timestamps | API + RBAC Test | Completed |
| `L1-41` | Events | Event Registration | Phase 3 | `events` | `ops/events-placements` | Capacity + Duplicate Guard | API + Concurrency | Completed |
| `L1-42` | Events | Event Reminders | Phase 3 | `events` + `notifications` | `ops/events-placements` | Scheduled Event Cron | Job + Audience Test | Completed |
| `L1-43` | Events | Participation Certificate Generation | Phase 3 | `events` + `documents` | `ops/events-placements` | Verified Attendance -> PDF | API + PDF Test | Completed |
| `L1-44` | Administration | Daily Task Reminders | Phase 2 | `administration` | `common/notifications` | Daily Consolidated Digest | Job + Digest Test | Completed |
| `L1-45` | Administration | Daily Administrative Reports | Phase 2 | `administration` + `reporting` | `ops/compliance-admin` | Multi-module SQL Digest | API + Tenant Test | Completed |
| `L1-46` | Administration | Meeting Minutes Distribution | Phase 2 | `administration` | `ops/compliance-admin` | Action Items + Scoped PDF | API + ABAC Test | Completed |
| `L1-47` | Administration | Document Approval Notifications | Phase 2 | `workflows` + `notifications` | `ops/approvals` | Pending Queue Alert | API + Notif Test | Completed |

---

## Part B: Level 2 — Intermediate Automations (57 / 57 Tracked)

| ID | Department | Automation Opportunity | Phase | Backend / Workflow Engine | Mobile Screen | AI / Solver / Integration | Test Coverage | Status |
|---|---|---|---|---|---|---|---|---|
| `L2-01` | Admissions | Automated document verification | Phase 4 | `admissions` + `workflows` | `ai/document-verify` | FastAPI OCR + Human Review | OCR + Workflow Test | Completed |
| `L2-02` | Admissions | Admission eligibility verification | Phase 4 | `admissions` | `ops/admissions` | Versioned Rule Engine | Unit + Rule Matrix | Completed |
| `L2-03` | Admissions | Automated admission letter generation | Phase 4 | `admissions` + `documents` | `ops/admissions` | Post-Approval PDF + S3 | Temporal + PDF Test | Completed |
| `L2-04` | Admissions | Admission workflow management | Phase 4 | `workflows` (Temporal) | `ops/admissions` | Multi-stage Approval + SLA | Temporal Replay Test | Completed |
| `L2-05` | Student Administration | Student information synchronisation | Phase 4 | `integrations` + `outbox` | `ops/students` | ERP Adapter / CSV-SFTP | Outbox + Sync Test | Completed |
| `L2-06` | Student Administration | Student transfer workflow | Phase 4 | `students` + `workflows` | `ops/students` | Multi-dept Clearance + TC | Temporal + RBAC | Completed |
| `L2-07` | Student Administration | Student withdrawal workflow | Phase 4 | `students` + `workflows` | `ops/students` | Clearance + Refund Trigger | Temporal + DB Test | Completed |
| `L2-08` | Student Administration | Duplicate student detection | Phase 4 | `students` | `ops/students` | `pg_trgm` Fuzzy + Review | DB + Merge Test | Completed |
| `L2-09` | Attendance | Attendance system integration | Phase 4 | `attendance` + `integrations` | `ops/attendance` | Biometric/RFID Agent API | Device Adapter Test | Completed |
| `L2-10` | Attendance | Attendance correction workflow | Phase 4 | `attendance` + `workflows` | `ops/attendance` | Reason + HOD Approval | API + Audit Test | Completed |
| `L2-11` | Finance | Payment gateway integration | Phase 4 | `finance` + `integrations` | `ops/finance` | Razorpay/Cashfree/PayU HMAC | Webhook Replay Test | Completed |
| `L2-12` | Finance | Payment reconciliation | Phase 4 | `finance` | `ops/finance` | Settlement Match + Exceptions | Recon + Edge Test | Completed |
| `L2-13` | Finance | Automated instalment tracking | Phase 4 | `finance` + `jobs` | `ops/finance` | Daily Overdue + Late Fee | Unit + Cron Test | Completed |
| `L2-14` | Finance | Refund approval workflow | Phase 4 | `finance` + `workflows` | `ops/approvals` | Multi-stage + Gateway Refund | Temporal + RBAC | Completed |
| `L2-15` | Finance | Fee concession workflow | Phase 4 | `finance` + `workflows` | `ops/approvals` | Tight ABAC + Rule Check | RBAC + Approval Test | Completed |
| `L2-16` | Certificates | Automated certificate request processing | Phase 4 | `certificates` + `workflows` | `ops/certificates` | Eligibility + Sign-off + PDF | Workflow + PDF Test | Completed |
| `L2-17` | Certificates | QR-based certificate verification | Phase 4 | `certificates` | `ops/certificates` | Ed25519/HMAC QR + Public API | Tamper + Revoke Test | Completed |
| `L2-18` | Timetable | Classroom allocation | Phase 4 | `timetable` | `ops/timetable` | OR-Tools Room Constraints | Solver + API Test | Completed |
| `L2-19` | Timetable | Faculty scheduling | Phase 4 | `timetable` | `ops/timetable` | OR-Tools Faculty Clashes | Solver + API Test | Completed |
| `L2-20` | Timetable | Substitute faculty management | Phase 4 | `timetable` | `ops/timetable` | Availability + Cover Confirm | API + Rule Test | Completed |
| `L2-21` | Timetable | Timetable change notifications | Phase 4 | `timetable` + `notifications` | `ops/timetable` | Scoped Delta Broadcast | Outbox + Audience | Completed |
| `L2-22` | Examinations | Hall ticket generation | Phase 4 | `exams` + `documents` | `ops/exams` | Eligibility Gate + QR PDF | API + Gate Test | Completed |
| `L2-23` | Examinations | Examination seating arrangement | Phase 4 | `exams` | `ops/exams` | OR-Tools Seating Grid | Solver + Capacity | Completed |
| `L2-24` | Examinations | Invigilation scheduling | Phase 4 | `exams` | `ops/exams` | OR-Tools Duty Roster | Solver + Conflict | Completed |
| `L2-25` | Examinations | Internal marks management | Phase 4 | `exams` | `ops/exams` | Bounds Check + Lock States | API + RBAC Test | Completed |
| `L2-26` | Examinations | Marksheet generation | Phase 4 | `exams` + `documents` | `ops/exams` | Approved-Only PDF + QR | State Guard + PDF | Completed |
| `L2-27` | Communication | Automated WhatsApp communication | Phase 4 | `notifications` + `integrations` | `common/settings` | WhatsApp Cloud API + Opt-In | Adapter + Opt-In | Completed |
| `L2-28` | Communication | Parent feedback collection | Phase 4 | `communication` | `common/messages` | Dynamic Forms + Summary | API + Anon Test | Completed |
| `L2-29` | Communication | Email classification | Phase 4 | `communication` + `integrations` | `common/messages` | Graph/Gmail + Rules/NLP | Classifier + Route | Completed |
| `L2-30` | Leave Management | Leave approval and attendance integration | Phase 4 | `leave` + `attendance` | `ops/leave` | Atomic Leave->Att Sync | Cross-Module TX | Completed |
| `L2-31` | Leave Management | Substitute faculty assignment | Phase 4 | `leave` + `timetable` | `ops/leave` | Suggest + Accept Workflow | Cross-Module Test | Completed |
| `L2-32` | Library | Barcode/RFID library management | Phase 4 | `library` + `integrations` | `ops/library` | Barcode Camera / UHF SDK | Scanner + API Test | Completed |
| `L2-33` | Library | Book reservation management | Phase 4 | `library` + `notifications` | `ops/library` | FIFO Queue + Expiry Cron | Queue + Concurrency | Completed |
| `L2-34` | Transport | Bus route management | Phase 4 | `transport` | `ops/transport` | Capacity + Stop Sequence | API + Capacity Test | Completed |
| `L2-35` | Transport | Vehicle maintenance tracking | Phase 4 | `transport` + `jobs` | `ops/transport` | Doc/Insurance Expiry Cron | Job + Alert Test | Completed |
| `L2-36` | Hostel | Room allocation management | Phase 4 | `hostel` | `ops/hostel` | Rule Engine + Billing Link | API + Constraint | Completed |
| `L2-37` | Hostel | Hostel complaint management | Phase 4 | `hostel` + `maintenance` | `ops/hostel` | Warden Routing + SLA | API + ABAC Test | Completed |
| `L2-38` | HR | Faculty onboarding | Phase 4 | `hr` + `workflows` | `ops/faculty` | Temporal Checklist + Docs | Temporal + RBAC | Completed |
| `L2-39` | HR | Payroll input consolidation | Phase 4 | `hr` | `ops/faculty` | Freeze Rules + LOP Export | Deterministic Calc | Completed |
| `L2-40` | HR | Employee contract tracking | Phase 4 | `hr` + `jobs` | `ops/faculty` | 90/60/30d Expiry Alerts | Job + Notif Test | Completed |
| `L2-41` | Procurement | Purchase approval workflow | Phase 4 | `procurement` + `workflows` | `ops/approvals` | Amount-Tier Approval Matrix | Temporal + Tier Test | Completed |
| `L2-42` | Procurement | Supplier quotation comparison | Phase 4 | `procurement` | `ops/inventory-procurement` | OCR Extract + Human Matrix | OCR + Comparison | Completed |
| `L2-43` | Inventory | Purchase and inventory synchronisation | Phase 4 | `inventory` + `procurement` | `ops/inventory-procurement` | 3-Way Match -> Stock TX | Cross-Module TX | Completed |
| `L2-44` | Maintenance | Automated ticket assignment | Phase 4 | `maintenance` | `ops/maintenance-grievances` | Trade/Zone Rules + Balance | API + Routing Test | Completed |
| `L2-45` | Maintenance | Delayed complaint escalation | Phase 4 | `maintenance` + `jobs` | `ops/maintenance-grievances` | SLA Timer -> Escalation | Timer + Escalation | Completed |
| `L2-46` | Grievances | AI complaint categorisation | Phase 4 | `grievances` | `ops/maintenance-grievances` | FastAPI NLP + Sensitive Route | NLP + Tight ABAC | Completed |
| `L2-47` | Grievances | Grievance tracking dashboard | Phase 4 | `grievances` | `ops/maintenance-grievances` | Masked Committee Metrics | ABAC Negative Test | Completed |
| `L2-48` | Events | QR-based event attendance | Phase 4 | `events` | `ops/events-placements` | Signed QR Scan -> `L1-43` | QR + Replay Test | Completed |
| `L2-49` | Placements | Student eligibility tracking | Phase 4 | `placements` | `ops/events-placements` | CGPA/Backlog/Policy Engine | Unit + Policy Test | Completed |
| `L2-50` | Placements | Resume database management | Phase 4 | `placements` + `storage` | `ops/events-placements` | S3 PDF Versions + Search | API + ABAC Test | Completed |
| `L2-51` | Placements | Interview scheduling | Phase 4 | `placements` | `ops/events-placements` | Slot Clash Check + Notify | Conflict + API Test | Completed |
| `L2-52` | Compliance | Document expiry tracking | Phase 4 | `compliance` + `jobs` | `ops/compliance-admin` | Multi-window Expiry Cron | Job + Alert Test | Completed |
| `L2-53` | Compliance | Department report collection | Phase 4 | `compliance` | `ops/compliance-admin` | HOD Checklist + Reminders | API + Deadline Test | Completed |
| `L2-54` | Administration | Automated report consolidation | Phase 4 | `reporting` | `ops/compliance-admin` | Verified SQL Rollups | API + Multi-Tenant | Completed |
| `L2-55` | Administration | Document information extraction | Phase 4 | `documents` | `ai/document-verify` | FastAPI OCR + Confidence UI | OCR + Human Queue | Completed |
| `L2-56` | Administration | Institutional document search | Phase 4 | `documents` + `rag` | `ai/smart-search` | Full-Text + Role-Scoped Vector | ABAC + Search Test | Completed |
| `L2-57` | Administration | Automated task allocation | Phase 4 | `administration` | `ops/compliance-admin` | Capacity/Leave-Aware Rules | API + Reassign Test | Completed |

---

## Part C: Level 3 — Complex & AI-Powered Automations (37 / 37 Tracked)

| ID | Department | Automation Opportunity | Phase | Tech Family (PDF Sec 3 & 10.1) | Human Control / Safety Gate | Mobile Screen | Test & Eval Coverage | Status |
|---|---|---|---|---|---|---|---|---|
| `L3-01` | Admissions | AI Admission Assistant | Phase 5A | LLM + Grounded RAG + CRM Tool | Escalates complex queries; creates enquiries only | `ai/chat` | RAG Eval + Injection | Completed |
| `L3-02` | Admissions | Intelligent Application Assessment | Phase 5B | OCR + Deterministic Rules + ML Flag | Never auto-rejects; staff makes final decision | `ai/document-verify` | OCR Accuracy + Gate | Completed |
| `L3-03` | Admissions | AI Voice Calling Assistant | Phase 5D | Telephony + STT + LLM + TTS | Call disclosure, consent & opt-out controls | `ai/voice` | Consent + Dialect Eval | Completed |
| `L3-04` | Student Administration | AI Student Information Assistant | Phase 5A | Permission-Aware RAG + Backend APIs | Scoped to own/assigned records; drafts only | `ai/chat` | ABAC Negative + RAG | Completed |
| `L3-05` | Student Administration | Predictive Student Analysis | Phase 5D | scikit-learn Logistic Model + Drivers | Supportive counsellor outreach only; no auto-penalty | `ai/analytics` | Calibration + Explain | Completed |
| `L3-06` | Attendance | Face Recognition Attendance | Phase 5D *(Opt-In)* | CV + Liveness + Edge Gateway | Opt-in only (`403` by default); manual/RFID fallback | `ops/attendance` | Liveness + Opt-In 403 | Backend Verified (Opt-In Gated) |
| `L3-07` | Attendance | Intelligent Attendance Monitoring | Phase 5D | IsolationForest Anomaly ML | Alerts staff for review; no auto-penalty | `l3/analytics/attendance-anomalies/detect` | Precision/E2E Test | Backend + AI Verified |
| `L3-08` | Finance | AI Financial Assistant | Phase 5D | NL -> Allowlisted Semantic KPI Layer | Backend computes all numbers; zero LLM math | `ai/analytics` | Numeric + RBAC Test | Completed |
| `L3-09` | Finance | Intelligent Financial Forecasting | Phase 5D | scikit-learn LinearRegression | Finance officer validates assumptions | `ai/analytics` | Forecast + E2E Test | Completed |
| `L3-10` | Timetable | AI Timetable Optimisation | Phase 5C | Google OR-Tools CP-SAT | Solver computes schedule; human reviews & publishes | `ops/timetable-exams` | Zero Hard Clashes | Completed |
| `L3-11` | Timetable | Intelligent Substitute Allocation | Phase 5C | OR-Tools Substitute Solver | Human coordinator confirms cover | `l3/scheduling/substitute-optimize` | Workload + Solver Test | Backend + AI Verified |
| `L3-12` | Examinations | Intelligent Examination Scheduling | Phase 5C | Google OR-Tools CP-SAT | Exam cell reviews & publishes | `ops/timetable-exams` | Zero Student Clashes | Completed |
| `L3-13` | Communication | AI Institutional Chatbot | Phase 5A | Grounded Hybrid TF-IDF RAG | Source citations + refusal when ungrounded | `ai/chat` | Red-Team + Refusal | Completed |
| `L3-14` | Communication | AI Voice Receptionist | Phase 5D | Telephony Adapter + Consent Session | Disclosure + instant human transfer | `ai/voice` | Consent + Intent Test | Completed |
| `L3-15` | Communication | AI Email and Request Assistant | Phase 5A | NLP Triage + Draft Reply | Draft-and-route first; human sends external reply | `l3/comms/email-assist` | Triage + Draft Test | Backend + AI Verified |
| `L3-16` | Communication | Multilingual AI Assistant | Phase 5A | Regional Locales + Multilingual RAG | Pilot Indian languages (`hi/kn/ta/te/mr-IN`) | `ai/chat` + `ai/voice` | Multilingual Test | Completed |
| `L3-17` | Leave Management | Intelligent Faculty Replacement System | Phase 5C | Constraint Optimisation Engine | Coordinator/HOD confirms replacement | `l3/scheduling/substitute-optimize` | Cross-Module + Solver | Backend + AI Verified |
| `L3-18` | Library | AI Library Recommendation Assistant | Phase 5D | Content TF-IDF Recommender | Explainable borrow-history match + ABAC | `l3/library/recommendations/:studentId` | Relevance + ABAC Test | Backend + AI Verified |
| `L3-19` | Transport | Real-time GPS Tracking | Phase 5C | IoT Telemetry + Haversine Geofence | Parent views linked child's bus only (`403` cross-bus) | `ops/transport` | Parent ABAC + Geofence | Completed |
| `L3-20` | Transport | Intelligent Route Optimisation | Phase 5C | VRP Capacity + Stop Distance Optimiser | Transport coordinator approves route changes | `l3/transport/route-optimize` | VRP Capacity + Dist | Backend + AI Verified |
| `L3-21` | Hostel | Intelligent Hostel Management Assistant | Phase 5A | Permissioned RAG + Hostel API | Scoped to hostel rules & resident requests | `ai/chat` | RAG + Scope Test | Completed |
| `L3-22` | HR | AI Recruitment Assistant | Phase 5B | TF-IDF CV/Skill Matching | Explains evidence/gaps; never auto-rejects | `l3/hr/recruitment-shortlist` | Evidence + Human Gate | Backend + AI Verified |
| `L3-23` | HR | AI Employee Performance Insights | Phase 5D *(Gated)* | Verified HR/Cover Metric Summary | HR/Principal only (`403` Student); never auto-pay | `l3/hr/performance-insights` | RBAC + Metric Audit | Backend Verified (Policy Gated) |
| `L3-24` | Procurement | Intelligent Procurement Assistant | Phase 5D | Demand & Reorder Forecasting | Human PO approval mandatory | `l3/procurement/reorder-forecast` | Forecast + API Test | Backend + AI Verified |
| `L3-25` | Maintenance | Predictive Maintenance | Phase 5D | Telemetry Sensor Risk Scoring | Recommends inspection; technician decides | `l3/maintenance/predictive-scan` | Alert + E2E Test | Backend + AI Verified |
| `L3-26` | Maintenance | AI Maintenance Assistant | Phase 5D | NLP Fault Trade & Urgency Triage | Manual priority/team override | `l3/maintenance/ai-triage` | Triage + RBAC Test | Backend + AI Verified |
| `L3-27` | Grievances | Intelligent Grievance Analysis | Phase 5D | NLP Theme Clustering | Sensitive cases filtered via ABAC committee flag | `l3/grievances/clusters` | ABAC + Cluster Test | Backend + AI Verified |
| `L3-28` | Events | AI Event Planning Assistant | Phase 5D | Structured Checklist Planner | Organiser approves final schedule/budget | `l3/events/plan-assist` | Checklist + E2E Test | Backend + AI Verified |
| `L3-29` | Placements | AI Resume Matching | Phase 5B | Skill & Cutoff Explainable Matcher | Shows missing skills; no auto-rejection | `l3/placements/match-profile` | Match + ABAC Test | Backend + AI Verified |
| `L3-30` | Placements | AI Career Assistant | Phase 5B | RAG + Placement Policy Assistant | Grounded in curriculum/placement policies | `ai/chat` | RAG + Career Test | Completed |
| `L3-31` | Compliance | AI Accreditation Assistant | Phase 5B | Document Evidence + NAAC Criteria Mapper | Cites exact evidence doc; compliance sign-off | `ai/document-verify` | Evidence Map Test | Completed |
| `L3-32` | Compliance | Automated Compliance Analysis | Phase 5B | Expiry Matrix + Evidence Triage | Evidence triage only, not legal opinion | `l3/compliance/analysis` | Rule + Triage Test | Backend + AI Verified |
| `L3-33` | Administration | AI Administrative Assistant | Phase 5D | Allowlisted Tool Agent + Confirmation | Read/draft default; explicit confirmation per write | `ai/chat` | Tool Allowlist + Replay | Completed |
| `L3-34` | Administration | Intelligent Meeting Assistant | Phase 5A | Transcript Decisions & Action Extractor | Human approves minutes & assigned tasks | `l3/meetings/minutes` | Action Extract Test | Backend + AI Verified |
| `L3-35` | Administration | Cross-Department Workflow Automation | Phase 5D | Saga Workflow + Exception Queue | Exception queue + manual continuity fallback | `l3/workflows/cross-department` | Multi-Step Saga Test | Backend + AI Verified |
| `L3-36` | Administration | AI Institutional Analytics | Phase 5D | Governed Semantic Layer + NL Narrative | Zero raw SQL by LLM; backend calculates metrics | `ai/analytics` | Semantic Guard + Eval | Completed |
| `L3-37` | Administration | Autonomous Administrative Agent | Phase 5D *(Bounded)* | Draft -> Pending -> Principal Confirm | Blocks punitive ops; requires human sign-off | `ai/chat` | Audit + Abuse + Replay | Completed |
