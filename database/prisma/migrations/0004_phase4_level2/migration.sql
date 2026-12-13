-- CreateTable
CREATE TABLE "exception_queue_items" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "source_module" TEXT NOT NULL,
    "reference_id" TEXT NOT NULL,
    "error_code" TEXT NOT NULL,
    "error_message" TEXT NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "resolved_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "exception_queue_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admission_document_verifications" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "document_type" TEXT NOT NULL,
    "s3_key" TEXT NOT NULL,
    "extracted_fields" JSONB NOT NULL DEFAULT '{}',
    "min_confidence" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "missing_fields" TEXT[],
    "reviewStatus" TEXT NOT NULL DEFAULT 'NEEDS_HUMAN_REVIEW',
    "reviewed_by_id" UUID,
    "review_notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admission_document_verifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_lifecycle_requests" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "request_type" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "destination" TEXT,
    "clearances" JSONB NOT NULL DEFAULT '{"library":false,"finance":false,"hostel":false,"transport":false}',
    "status" TEXT NOT NULL DEFAULT 'CLEARANCE_PENDING',
    "approved_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_lifecycle_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "duplicate_student_flags" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "primary_student_id" UUID NOT NULL,
    "candidate_student_id" UUID NOT NULL,
    "similarity_score" DOUBLE PRECISION NOT NULL,
    "match_reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "resolved_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "duplicate_student_flags_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_devices" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "device_code" TEXT NOT NULL,
    "vendor" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "api_key_hash" TEXT NOT NULL,
    "last_heartbeat" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',

    CONSTRAINT "attendance_devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_correction_requests" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "requested_by_id" UUID NOT NULL,
    "proposed_status" "AttendanceStatus" NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reviewed_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_correction_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reconciliation_exceptions" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_payment_id" TEXT NOT NULL,
    "amount_paise" BIGINT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "resolved_by_id" UUID,
    "resolution_notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reconciliation_exceptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fee_refund_requests" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "transaction_id" UUID NOT NULL,
    "amount_paise" BIGINT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "workflow_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fee_refund_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fee_concession_requests" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "discount_paise" BIGINT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reviewed_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fee_concession_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rooms_venues" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "room_type" TEXT NOT NULL,
    "capacity" INTEGER NOT NULL,
    "exam_capacity" INTEGER NOT NULL,

    CONSTRAINT "rooms_venues_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "timetable_versions" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "slots" JSONB NOT NULL DEFAULT '[]',
    "solver_summary" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "timetable_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "substitute_assignments" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "absent_employee_id" UUID NOT NULL,
    "substitute_employee_id" UUID NOT NULL,
    "section_batch_id" UUID NOT NULL,
    "subject_id" UUID,
    "duty_date" DATE NOT NULL,
    "period_no" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PROPOSED',
    "confirmed_by_id" UUID,

    CONSTRAINT "substitute_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hall_tickets" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "exam_cycle_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "ticket_number" TEXT NOT NULL,
    "seat_no" TEXT,
    "room_code" TEXT,
    "qr_token" TEXT NOT NULL,
    "issued_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hall_tickets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exam_marks" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "exam_cycle_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "subject_code" TEXT NOT NULL,
    "max_marks" DOUBLE PRECISION NOT NULL,
    "obtained_marks" DOUBLE PRECISION NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
    "entered_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exam_marks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marksheets" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "exam_cycle_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "serial_number" TEXT NOT NULL,
    "total_obtained" DOUBLE PRECISION NOT NULL,
    "total_max" DOUBLE PRECISION NOT NULL,
    "percentage" DOUBLE PRECISION NOT NULL,
    "grade" TEXT NOT NULL,
    "qr_token" TEXT NOT NULL,
    "published_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "marksheets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "parent_feedback_forms" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "questions" JSONB NOT NULL,
    "responses" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "parent_feedback_forms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inbound_email_triage" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "sender_email" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "predicted_dept" TEXT NOT NULL,
    "urgency" TEXT NOT NULL DEFAULT 'NORMAL',
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0.8,
    "extracted_deadlines" JSONB NOT NULL DEFAULT '[]',
    "draft_reply" TEXT,
    "status" TEXT NOT NULL DEFAULT 'TRIAGED',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inbound_email_triage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "book_reservations" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "book_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'WAITING',
    "expires_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "book_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicle_maintenance_logs" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "vehicle_id" UUID NOT NULL,
    "service_type" TEXT NOT NULL,
    "service_date" DATE NOT NULL,
    "next_due_date" DATE NOT NULL,
    "cost_inr" INTEGER NOT NULL,
    "notes" TEXT,

    CONSTRAINT "vehicle_maintenance_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hostel_rooms" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "building_id" UUID NOT NULL,
    "room_no" TEXT NOT NULL,
    "capacity" INTEGER NOT NULL,
    "occupied_count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "hostel_rooms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hostel_complaints" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "building_id" UUID NOT NULL,
    "room_no" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "assigned_to_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hostel_complaints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "faculty_onboarding_checklists" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "tasks" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'IN_PROGRESS',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "faculty_onboarding_checklists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_input_batches" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "month_year" TEXT NOT NULL,
    "rows" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'GENERATED',
    "generated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_input_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_quotations" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "purchase_request_id" UUID NOT NULL,
    "vendor_name" TEXT NOT NULL,
    "quoted_inr" INTEGER NOT NULL,
    "delivery_days" INTEGER NOT NULL,
    "warranty_months" INTEGER NOT NULL DEFAULT 12,
    "extracted_lines" JSONB NOT NULL DEFAULT '[]',
    "selected" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_quotations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goods_receipts" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "purchase_request_id" UUID NOT NULL,
    "grn_number" TEXT NOT NULL,
    "received_items" JSONB NOT NULL,
    "received_by_id" UUID NOT NULL,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "goods_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "placement_drives" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "company_name" TEXT NOT NULL,
    "role_title" TEXT NOT NULL,
    "min_percentage" DOUBLE PRECISION NOT NULL DEFAULT 60,
    "required_skills" TEXT[],
    "drive_date" TIMESTAMP(3) NOT NULL,
    "applications" JSONB NOT NULL DEFAULT '[]',
    "interviews" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "placement_drives_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_resumes" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "s3_key" TEXT NOT NULL,
    "parsed_skills" TEXT[],
    "summary_text" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "student_resumes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compliance_documents" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "expires_at" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'VALID',
    "owner_dept" TEXT NOT NULL,

    CONSTRAINT "compliance_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "department_report_submissions" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "period_key" TEXT NOT NULL,
    "department_name" TEXT NOT NULL,
    "submitted_by_id" UUID NOT NULL,
    "metrics" JSONB NOT NULL,
    "summary" TEXT NOT NULL,
    "submitted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "department_report_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_extractions" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "extractor" TEXT NOT NULL,
    "extracted_json" JSONB NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'NEEDS_REVIEW',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_extractions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_chunks" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "chunk_index" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "visibility_roles" TEXT[],
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_chunks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "exception_queue_items_institution_id_status_source_module_idx" ON "exception_queue_items"("institution_id", "status", "source_module");

-- CreateIndex
CREATE INDEX "admission_document_verifications_institution_id_application_idx" ON "admission_document_verifications"("institution_id", "application_id", "reviewStatus");

-- CreateIndex
CREATE INDEX "student_lifecycle_requests_institution_id_status_idx" ON "student_lifecycle_requests"("institution_id", "status");

-- CreateIndex
CREATE INDEX "duplicate_student_flags_institution_id_status_idx" ON "duplicate_student_flags"("institution_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_devices_institution_id_device_code_key" ON "attendance_devices"("institution_id", "device_code");

-- CreateIndex
CREATE INDEX "attendance_correction_requests_institution_id_status_idx" ON "attendance_correction_requests"("institution_id", "status");

-- CreateIndex
CREATE INDEX "reconciliation_exceptions_institution_id_status_idx" ON "reconciliation_exceptions"("institution_id", "status");

-- CreateIndex
CREATE INDEX "fee_refund_requests_institution_id_status_idx" ON "fee_refund_requests"("institution_id", "status");

-- CreateIndex
CREATE INDEX "fee_concession_requests_institution_id_status_idx" ON "fee_concession_requests"("institution_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "rooms_venues_institution_id_code_key" ON "rooms_venues"("institution_id", "code");

-- CreateIndex
CREATE INDEX "timetable_versions_institution_id_status_idx" ON "timetable_versions"("institution_id", "status");

-- CreateIndex
CREATE INDEX "substitute_assignments_institution_id_duty_date_status_idx" ON "substitute_assignments"("institution_id", "duty_date", "status");

-- CreateIndex
CREATE UNIQUE INDEX "hall_tickets_qr_token_key" ON "hall_tickets"("qr_token");

-- CreateIndex
CREATE UNIQUE INDEX "hall_tickets_exam_cycle_id_student_id_key" ON "hall_tickets"("exam_cycle_id", "student_id");

-- CreateIndex
CREATE INDEX "exam_marks_institution_id_exam_cycle_id_idx" ON "exam_marks"("institution_id", "exam_cycle_id");

-- CreateIndex
CREATE UNIQUE INDEX "exam_marks_exam_cycle_id_student_id_subject_code_key" ON "exam_marks"("exam_cycle_id", "student_id", "subject_code");

-- CreateIndex
CREATE UNIQUE INDEX "marksheets_qr_token_key" ON "marksheets"("qr_token");

-- CreateIndex
CREATE UNIQUE INDEX "marksheets_exam_cycle_id_student_id_key" ON "marksheets"("exam_cycle_id", "student_id");

-- CreateIndex
CREATE INDEX "parent_feedback_forms_institution_id_idx" ON "parent_feedback_forms"("institution_id");

-- CreateIndex
CREATE INDEX "inbound_email_triage_institution_id_predicted_dept_idx" ON "inbound_email_triage"("institution_id", "predicted_dept");

-- CreateIndex
CREATE INDEX "book_reservations_institution_id_book_id_status_idx" ON "book_reservations"("institution_id", "book_id", "status");

-- CreateIndex
CREATE INDEX "vehicle_maintenance_logs_institution_id_next_due_date_idx" ON "vehicle_maintenance_logs"("institution_id", "next_due_date");

-- CreateIndex
CREATE UNIQUE INDEX "hostel_rooms_building_id_room_no_key" ON "hostel_rooms"("building_id", "room_no");

-- CreateIndex
CREATE INDEX "hostel_complaints_institution_id_status_idx" ON "hostel_complaints"("institution_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "faculty_onboarding_checklists_institution_id_employee_id_key" ON "faculty_onboarding_checklists"("institution_id", "employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_input_batches_institution_id_month_year_key" ON "payroll_input_batches"("institution_id", "month_year");

-- CreateIndex
CREATE INDEX "supplier_quotations_institution_id_purchase_request_id_idx" ON "supplier_quotations"("institution_id", "purchase_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "goods_receipts_institution_id_grn_number_key" ON "goods_receipts"("institution_id", "grn_number");

-- CreateIndex
CREATE INDEX "placement_drives_institution_id_drive_date_idx" ON "placement_drives"("institution_id", "drive_date");

-- CreateIndex
CREATE UNIQUE INDEX "student_resumes_institution_id_student_id_key" ON "student_resumes"("institution_id", "student_id");

-- CreateIndex
CREATE INDEX "compliance_documents_institution_id_expires_at_idx" ON "compliance_documents"("institution_id", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "department_report_submissions_institution_id_period_key_dep_key" ON "department_report_submissions"("institution_id", "period_key", "department_name");

-- CreateIndex
CREATE INDEX "document_extractions_institution_id_document_id_idx" ON "document_extractions"("institution_id", "document_id");

-- CreateIndex
CREATE INDEX "document_chunks_institution_id_document_id_idx" ON "document_chunks"("institution_id", "document_id");

-- AddForeignKey
ALTER TABLE "exception_queue_items" ADD CONSTRAINT "exception_queue_items_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admission_document_verifications" ADD CONSTRAINT "admission_document_verifications_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_lifecycle_requests" ADD CONSTRAINT "student_lifecycle_requests_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duplicate_student_flags" ADD CONSTRAINT "duplicate_student_flags_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_devices" ADD CONSTRAINT "attendance_devices_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_correction_requests" ADD CONSTRAINT "attendance_correction_requests_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reconciliation_exceptions" ADD CONSTRAINT "reconciliation_exceptions_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fee_refund_requests" ADD CONSTRAINT "fee_refund_requests_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fee_concession_requests" ADD CONSTRAINT "fee_concession_requests_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rooms_venues" ADD CONSTRAINT "rooms_venues_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timetable_versions" ADD CONSTRAINT "timetable_versions_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "substitute_assignments" ADD CONSTRAINT "substitute_assignments_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hall_tickets" ADD CONSTRAINT "hall_tickets_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_marks" ADD CONSTRAINT "exam_marks_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marksheets" ADD CONSTRAINT "marksheets_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parent_feedback_forms" ADD CONSTRAINT "parent_feedback_forms_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbound_email_triage" ADD CONSTRAINT "inbound_email_triage_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "book_reservations" ADD CONSTRAINT "book_reservations_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_maintenance_logs" ADD CONSTRAINT "vehicle_maintenance_logs_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hostel_rooms" ADD CONSTRAINT "hostel_rooms_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hostel_complaints" ADD CONSTRAINT "hostel_complaints_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "faculty_onboarding_checklists" ADD CONSTRAINT "faculty_onboarding_checklists_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_input_batches" ADD CONSTRAINT "payroll_input_batches_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_quotations" ADD CONSTRAINT "supplier_quotations_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "placement_drives" ADD CONSTRAINT "placement_drives_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_resumes" ADD CONSTRAINT "student_resumes_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compliance_documents" ADD CONSTRAINT "compliance_documents_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "department_report_submissions" ADD CONSTRAINT "department_report_submissions_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_extractions" ADD CONSTRAINT "document_extractions_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_chunks" ADD CONSTRAINT "document_chunks_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

