-- CreateTable
CREATE TABLE "ai_conversations" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "assistant_type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "messages" JSONB NOT NULL DEFAULT '[]',
    "pending_action" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_risk_insights" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "risk_probability" DOUBLE PRECISION NOT NULL,
    "risk_tier" TEXT NOT NULL,
    "explainability_drivers" JSONB NOT NULL,
    "outreachStatus" TEXT NOT NULL DEFAULT 'OPEN',
    "counsellor_notes" TEXT,
    "computed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_risk_insights_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_anomaly_alerts" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "section_id" UUID,
    "anomaly_type" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'MEDIUM',
    "description" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "detected_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_anomaly_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicle_telemetry_pings" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "vehicle_id" UUID NOT NULL,
    "route_id" UUID,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "speed_kmph" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "eta_minutes" INTEGER,
    "geofence_event" TEXT,
    "recorded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vehicle_telemetry_pings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "voice_call_sessions" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "caller_user_id" UUID,
    "language_code" TEXT NOT NULL DEFAULT 'en-IN',
    "consent_granted" BOOLEAN NOT NULL DEFAULT false,
    "intent" TEXT NOT NULL,
    "transcript" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "escalated_to_human" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "voice_call_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accreditation_mappings" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "framework" TEXT NOT NULL,
    "criterion_code" TEXT NOT NULL,
    "evidence_doc_ids" TEXT[],
    "missing_gaps" TEXT[],
    "compliance_score" DOUBLE PRECISION NOT NULL,
    "verified_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "accreditation_mappings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "equipment_sensor_alerts" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "equipment_name" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "reading_summary" TEXT NOT NULL,
    "failure_risk" DOUBLE PRECISION NOT NULL,
    "recommended_action" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "equipment_sensor_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_conversations_institution_id_user_id_assistant_type_idx" ON "ai_conversations"("institution_id", "user_id", "assistant_type");

-- CreateIndex
CREATE INDEX "student_risk_insights_institution_id_risk_tier_outreachStat_idx" ON "student_risk_insights"("institution_id", "risk_tier", "outreachStatus");

-- CreateIndex
CREATE INDEX "attendance_anomaly_alerts_institution_id_status_idx" ON "attendance_anomaly_alerts"("institution_id", "status");

-- CreateIndex
CREATE INDEX "vehicle_telemetry_pings_institution_id_vehicle_id_recorded__idx" ON "vehicle_telemetry_pings"("institution_id", "vehicle_id", "recorded_at");

-- CreateIndex
CREATE INDEX "voice_call_sessions_institution_id_created_at_idx" ON "voice_call_sessions"("institution_id", "created_at");

-- CreateIndex
CREATE INDEX "accreditation_mappings_institution_id_framework_idx" ON "accreditation_mappings"("institution_id", "framework");

-- CreateIndex
CREATE INDEX "equipment_sensor_alerts_institution_id_status_idx" ON "equipment_sensor_alerts"("institution_id", "status");

-- AddForeignKey
ALTER TABLE "ai_conversations" ADD CONSTRAINT "ai_conversations_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_risk_insights" ADD CONSTRAINT "student_risk_insights_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_anomaly_alerts" ADD CONSTRAINT "attendance_anomaly_alerts_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_telemetry_pings" ADD CONSTRAINT "vehicle_telemetry_pings_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voice_call_sessions" ADD CONSTRAINT "voice_call_sessions_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accreditation_mappings" ADD CONSTRAINT "accreditation_mappings_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_sensor_alerts" ADD CONSTRAINT "equipment_sensor_alerts_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

