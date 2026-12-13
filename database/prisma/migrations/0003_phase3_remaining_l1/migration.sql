-- CreateTable
CREATE TABLE "visitor_logs" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "visitor_name" TEXT NOT NULL,
    "visitor_phone" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "host_user_id" UUID,
    "badge_number" TEXT NOT NULL,
    "checked_in_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "checked_out_at" TIMESTAMP(3),

    CONSTRAINT "visitor_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointments" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "requester_id" UUID NOT NULL,
    "staff_user_id" UUID NOT NULL,
    "scheduled_at" TIMESTAMP(3) NOT NULL,
    "purpose" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'BOOKED',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "appointments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inward_outward_documents" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "direction" TEXT NOT NULL,
    "diary_number" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "counterparty" TEXT NOT NULL,
    "department_name" TEXT NOT NULL,
    "courier_or_mode" TEXT,
    "registered_by_id" UUID NOT NULL,
    "registered_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inward_outward_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_leave_balances" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "leave_type" TEXT NOT NULL,
    "allocated_days" INTEGER NOT NULL,
    "used_days" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "employee_leave_balances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_documents" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "doc_type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "s3_key" TEXT NOT NULL,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "uploaded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_requests" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "request_number" TEXT NOT NULL,
    "department_name" TEXT NOT NULL,
    "requested_by_id" UUID NOT NULL,
    "items" JSONB NOT NULL,
    "estimated_inr" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "purchase_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_items" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "sku" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'PCS',
    "quantity_on_hand" INTEGER NOT NULL DEFAULT 0,
    "reorder_level" INTEGER NOT NULL DEFAULT 5,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inventory_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_transactions" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "tx_type" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "reference" TEXT NOT NULL,
    "recorded_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "events" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "event_date" TIMESTAMP(3) NOT NULL,
    "venue" TEXT NOT NULL,
    "capacity" INTEGER NOT NULL DEFAULT 100,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "event_registrations" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "attended" BOOLEAN NOT NULL DEFAULT false,
    "certificate_serial" TEXT,
    "registered_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_registrations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "visitor_logs_institution_id_checked_in_at_idx" ON "visitor_logs"("institution_id", "checked_in_at");

-- CreateIndex
CREATE INDEX "appointments_institution_id_requester_id_idx" ON "appointments"("institution_id", "requester_id");

-- CreateIndex
CREATE UNIQUE INDEX "appointments_institution_id_staff_user_id_scheduled_at_key" ON "appointments"("institution_id", "staff_user_id", "scheduled_at");

-- CreateIndex
CREATE INDEX "inward_outward_documents_institution_id_direction_registere_idx" ON "inward_outward_documents"("institution_id", "direction", "registered_at");

-- CreateIndex
CREATE UNIQUE INDEX "inward_outward_documents_institution_id_diary_number_key" ON "inward_outward_documents"("institution_id", "diary_number");

-- CreateIndex
CREATE UNIQUE INDEX "employee_leave_balances_institution_id_employee_id_year_lea_key" ON "employee_leave_balances"("institution_id", "employee_id", "year", "leave_type");

-- CreateIndex
CREATE INDEX "employee_documents_institution_id_employee_id_idx" ON "employee_documents"("institution_id", "employee_id");

-- CreateIndex
CREATE INDEX "purchase_requests_institution_id_status_idx" ON "purchase_requests"("institution_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_requests_institution_id_request_number_key" ON "purchase_requests"("institution_id", "request_number");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_items_institution_id_sku_key" ON "inventory_items"("institution_id", "sku");

-- CreateIndex
CREATE INDEX "stock_transactions_institution_id_item_id_idx" ON "stock_transactions"("institution_id", "item_id");

-- CreateIndex
CREATE INDEX "events_institution_id_event_date_idx" ON "events"("institution_id", "event_date");

-- CreateIndex
CREATE INDEX "event_registrations_institution_id_event_id_idx" ON "event_registrations"("institution_id", "event_id");

-- CreateIndex
CREATE UNIQUE INDEX "event_registrations_event_id_user_id_key" ON "event_registrations"("event_id", "user_id");

-- AddForeignKey
ALTER TABLE "visitor_logs" ADD CONSTRAINT "visitor_logs_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inward_outward_documents" ADD CONSTRAINT "inward_outward_documents_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_leave_balances" ADD CONSTRAINT "employee_leave_balances_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_documents" ADD CONSTRAINT "employee_documents_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transactions" ADD CONSTRAINT "stock_transactions_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "inventory_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "events" ADD CONSTRAINT "events_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_registrations" ADD CONSTRAINT "event_registrations_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

