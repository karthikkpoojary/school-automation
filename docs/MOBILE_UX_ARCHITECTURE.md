# MOBILE_UX_ARCHITECTURE.md — React Native (Expo) Mobile App & Design System Architecture

> **Platforms:** iOS & Android via React Native + Expo SDK + TypeScript + Expo Router + NativeWind + TanStack Query + React Hook Form + Zod + `expo-secure-store` + Expo Notifications.
> **Design Philosophy:** Clean, calm, modern Indian EdTech SaaS aesthetic (never a cluttered legacy ERP). Role-aware bottom tabs ensure each user sees only relevant, high-signal screens.

---

## 1. Visual Design System & Branding Tokens

### 1.1 Color Palette (Light & Dark Themes + Tenant Accent Override)
- **Primary Brand:** Deep Navy `#0B1F3A` (Light header/primary CTA) / `#1E3A5F` (Dark active containers)
- **Accent:** Modern EdTech Teal `#0D9488` (`#14B8A6` in Dark mode) & Sky Blue `#2563EB`
- **Light Surfaces:** Canvas `#F8FAFC`, Elevated Card `#FFFFFF`, Border `#E2E8F0`, Primary Text `#0F172A`, Muted Text `#64748B`
- **Dark Surfaces:** Canvas `#090F1A`, Elevated Card `#111C2E`, Border `#1E293B`, Primary Text `#F8FAFC`, Muted Text `#94A3B8`
- **Semantic Status Tokens:**
  - Success / Present / Paid / Approved: `#16A34A` (Soft bg `#DCFCE7`)
  - Warning / Pending / Low Confidence / Overdue Soon: `#D97706` (Soft bg `#FEF3C7`)
  - Danger / Absent / Unmatched / SLA Escalated: `#DC2626` (Soft bg `#FEE2E2`)
  - Info / In Review / AI Draft: `#0284C7` (Soft bg `#E0F2FE`)
- **Tenant Whitelabel Slot:** `institution.branding_config` can customize the institution crest/logo and secondary accent badge while preserving WCAG AA text contrast ratios.

### 1.2 Reusable Component Library (`/mobile/src/components/ui`)
- **Surfaces & Cards:** `AppCard` (16px radius, 1px hairline border, subtle shadow in light mode), `KpiMetricTile`, `StatusBadge`, `InstitutionHeaderBanner`.
- **Forms & Validation:** `FormTextField`, `FormSelectSheet`, `DatePickerField`, `DocumentUploadDropzone` (camera/gallery/PDF picker -> S3 signed upload + progress bar), `OtpInput`.
- **Data & Visualization:** `TrendChartCard` (Victory Native / SVG clean sparkline/bar/donut charts fed strictly by live API responses), `FilterChipsBar`, `InfinitePaginatedList`.
- **Mandatory Screen State Wrapper (`AsyncStateView`):** Every single data screen implements explicit **Loading** (shimmer skeletons), **Empty** (contextual icon + primary action), **Error** (actionable message + retry), and **Success/Mutation Feedback** (toast + optimistic/invalidated cache update) states. **Zero dead/decorative buttons.**

---

## 2. Expo Router Navigation Architecture & Role-Specific Bottom Tabs

```text
/mobile/app
├── index.tsx                          # Splash + session restore + tenant/role redirect
├── (auth)/
│   ├── institution-select.tsx         # Search/select registered school or college + code
│   ├── login.tsx                      # Email/Phone + Password or OTP login
│   ├── register.tsx                   # Parent/Student/Staff registration (where enabled)
│   ├── otp-verify.tsx                 # Phone/Email OTP & MFA verification
│   └── forgot-password.tsx            # Reset flow
├── (app)/
│   ├── (tabs)/                        # Dynamic role-filtered bottom tab bar (max 4-5 tabs)
│   │   ├── home.tsx                   # Role-specific Live Dashboard (9 distinct views)
│   │   ├── academics.tsx              # Role-specific Academic/Ops hub (Attendance/Classes/Fees/Fleet/Books)
│   │   ├── workflows.tsx              # Approvals / Requests / Leave / Admissions / Tickets
│   │   ├── ai-hub.tsx                 # AI Assistant Chat, Voice, Smart Search & Insights
│   │   └── more.tsx                   # Role-scoped directory of operational modules & Settings
│   ├── common/
│   │   ├── notifications.tsx          # Inbox + delivery deep links
│   │   ├── profile.tsx                # Profile + linked children/campus + DPDP consent center
│   │   ├── search.tsx                 # Smart institutional & record search (L2-56)
│   │   ├── messages.tsx               # Staff-Parent authorised threads & Circulars
│   │   ├── documents.tsx              # Personal & institution document vault
│   │   ├── settings.tsx               # Theme (Light/Dark), notification prefs, MFA, language
│   │   ├── help-support.tsx           # FAQs, escalation ticket, break-glass support
│   │   └── activity-history.tsx       # Personal audit/action log
│   ├── ops/
│   │   ├── admissions/                # Enquiries, applications, OCR verification review console, workflow timeline
│   │   ├── students/                  # Directory, profile, ID card, update requests, transfer/withdrawal, duplicates
│   │   ├── faculty/                   # Staff directory, onboarding checklists, contracts
│   │   ├── attendance/                # Roll-call marking (with offline queue), device sync status, corrections, anomalies
│   │   ├── finance/                   # Invoices, Razorpay checkout, receipts, reconciliation exceptions, concessions, refunds
│   │   ├── certificates/              # Request, no-dues clearances, PDF preview, QR scanner/verifier
│   │   ├── timetable/                 # Daily/weekly grid, solver drafts, substitute cover inbox
│   │   ├── exams/                     # Exam schedule, hall ticket, seating grid, invigilation, marks entry, marksheets
│   │   ├── leave/                     # Student/faculty leave apply, balances, approval queue
│   │   ├── library/                   # Catalog search, barcode/RFID scan issue-return, reservations, fines
│   │   ├── transport/                 # Live bus map, child ETA, driver trip mode, routes, maintenance/docs
│   │   ├── hostel/                    # Room allocation, resident directory, hostel complaints
│   │   ├── inventory-procurement/     # Stock levels, low-stock alerts, purchase requisitions, quotation comparison
│   │   ├── maintenance-grievances/    # Ticket submit, technician queue, escalation SLA, confidential grievance box
│   │   ├── events-placements/         # Event registration, QR check-in, college job drives, resumes, interviews
│   │   ├── compliance-admin/          # Front-office visitors/appointments/inward-outward, doc expiry, daily reports, minutes, tasks
│   │   └── approvals/                 # Unified multi-stage Temporal approval inbox + exception queue
│   └── ai/
│       ├── chat.tsx                   # Role-aware RAG Institutional / Admission / Student / Finance Chat + Citations
│       ├── voice.tsx                  # Speech-to-Text / TTS multilingual voice assistant (with consent banner)
│       ├── document-verify.tsx        # Camera/PDF scan + OCR extraction confidence + human review
│       ├── analytics.tsx              # Predictive attendance/risk (supportive), fee forecast, NL analytics
│       └── smart-search.tsx           # Semantic document search + Meeting assistant summaries
```

---

## 3. Role-Specific Bottom Navigation & Dashboard Blueprint

| Role | Tab 1 (`home`) | Tab 2 (`academics` / primary op) | Tab 3 (`workflows`) | Tab 4 (`ai-hub` / tools) | Tab 5 (`more`) |
|---|---|---|---|---|---|
| `SUPER_ADMIN` | Platform Health, Institutions, Subscriptions, Errors | Institutions Onboarding & Feature Flags | Tenant Approvals & Support | Platform Usage & Integration Health | Global Config, Settings |
| `PRINCIPAL_ADMIN` | Total Students/Faculty, Today Att., Fee Coll., Pending Approvals, Open Tickets | Admissions & Academics Overview | Unified Approval Inbox & Exceptions | AI Admin Assistant, Analytics, Smart Search | Reports, Compliance, All Dept Ops |
| `TEACHER_FACULTY` | Assigned Classes, Today Timetable, Pending Attendance, Leave Status | Mark Attendance & Internal Marks | Leave & Substitute Requests | AI Teaching/Policy Assistant & Meeting Notes | Circulars, Messages, Students |
| `STUDENT` | Today Classes, Att. %, Fee Due, Upcoming Exams, Notices | Timetable, Exams & Results | Leave, Certificates & Grievances | AI Student & Career Assistant | Library, Events, Placements, Profile |
| `PARENT` | Linked Child Switcher: Att. %, Fee Due, Live Bus Card, Notices | Child Attendance & Exam Schedule | Pay Fees, Receipts, Leave & Appointments | AI Admission / Parent Assistant (Multilingual) | Certificates, Transport Map, Consent |
| `FINANCE_ACCOUNTANT` | Collections Today/Month, Outstanding Fees, Exceptions, Pending Refunds | Invoices, Payments & Reconciliation Queue | Refunds & Fee Concessions Approvals | AI Finance Assistant & Cashflow Forecast | Fee Structures, Financial Reports |
| `HR_ADMIN` | Staff Headcount, Present Today, Pending Leaves, Expiring Contracts | Employee Directory & Attendance/Payroll | Onboarding Checklists & Leave Approvals | AI Recruitment & Performance Insights | Experience Certs, HR Docs |
| `TRANSPORT_MANAGER` | Active Buses, On-Time Trips, Geofence Alerts, Expiring Vehicle Docs | Live Fleet Map & Route Management | Driver/Vehicle Maintenance & Complaints | Route Optimisation Proposal Tool | Student Bus Roster, Notifications |
| `LIBRARIAN` | Books Issued Today, Overdue Count, Reservations Ready, Fines | Scan Issue/Return (Barcode/QR/RFID) | Reservations & No-Dues Clearances | AI Library Recommender & Catalog Search | Inventory, Overdue Reminders |

---

## 4. Mobile Resilience & Offline Fallbacks (Research Sec 4.2 & 8.2)
- **Offline Attendance Queue:** Remember UDISE+ reported ~32.6% of schools lacked reliable internet access (`Level 1/3` reports). Teachers can load cached daily section rosters via TanStack Query persistence, mark attendance offline, and sync deterministically with `Idempotency-Key` once connectivity resumes.
- **QR & Barcode Camera Support:** Built-in `expo-camera` scanner reused across Event Check-In (`L2-48`), Certificate Verification (`L2-17`), Library Issue/Return (`L2-32`), and Manual QR Attendance fallback (`L3-06`).
- **Accessibility & Multilingual Ready:** Minimum 44x44pt touch targets, dynamic font scaling support, high-contrast status labels (never color-only), and i18n string keys supporting English + configurable Indian regional languages for Parent/Student/Voice UI.
