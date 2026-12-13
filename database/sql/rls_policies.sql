-- ==============================================================================
-- PostgreSQL Row-Level Security (RLS) Policies for Multi-Tenant Isolation
-- Activated inside Prisma transactions via:
--   SET LOCAL app.current_institution_id = '<uuid>';
--   SET LOCAL app.bypass_rls = 'false'; (or 'true' only for SUPER_ADMIN platform ops)
-- ==============================================================================

CREATE OR REPLACE FUNCTION current_institution_uuid() RETURNS uuid AS $$
BEGIN
  RETURN NULLIF(current_setting('app.current_institution_id', true), '')::uuid;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$$ LANGUAGE plpgsql STABLE;

CREATE OR REPLACE FUNCTION is_rls_bypassed() RETURNS boolean AS $$
BEGIN
  RETURN COALESCE(current_setting('app.bypass_rls', true), 'false') = 'true';
END;
$$ LANGUAGE plpgsql STABLE;

DO $$
DECLARE
  tbl text;
  tenant_tables text[] := ARRAY[
    'campuses',
    'institution_settings',
    'user_memberships',
    'consent_records',
    'academic_years',
    'terms_semesters',
    'holiday_calendars',
    'departments',
    'programs_classes',
    'sections_batches',
    'subjects_courses',
    'class_subject_allocations',
    'admission_enquiries',
    'admission_applications',
    'students',
    'student_parent_links',
    'employees',
    'attendance_sessions',
    'attendance_records',
    'fee_structures',
    'fee_invoices',
    'payment_transactions',
    'circulars',
    'leave_applications',
    'issued_certificates',
    'library_books',
    'library_transactions',
    'vehicles',
    'transport_routes',
    'student_transport_assignments',
    'hostel_buildings',
    'hostel_allocations',
    'maintenance_tickets',
    'grievances',
    'workflow_definitions',
    'workflow_instances',
    'workflow_step_tasks',
    'outbox_events',
    'notifications',
    'notification_preferences',
    'documents',
    'student_update_requests',
    'certificate_requests',
    'exam_cycles',
    'meeting_records',
    'admin_tasks',
    'visitor_logs',
    'appointments',
    'inward_outward_documents',
    'employee_leave_balances',
    'employee_documents',
    'purchase_requests',
    'inventory_items',
    'stock_transactions',
    'events',
    'event_registrations',
    'exception_queue_items',
    'admission_document_verifications',
    'student_lifecycle_requests',
    'duplicate_student_flags',
    'attendance_devices',
    'attendance_correction_requests',
    'reconciliation_exceptions',
    'fee_refund_requests',
    'fee_concession_requests',
    'rooms_venues',
    'timetable_versions',
    'substitute_assignments',
    'hall_tickets',
    'exam_marks',
    'marksheets',
    'parent_feedback_forms',
    'inbound_email_triage',
    'book_reservations',
    'vehicle_maintenance_logs',
    'hostel_rooms',
    'hostel_complaints',
    'faculty_onboarding_checklists',
    'payroll_input_batches',
    'supplier_quotations',
    'goods_receipts',
    'placement_drives',
    'student_resumes',
    'compliance_documents',
    'department_report_submissions',
    'document_extractions',
    'document_chunks',
    'ai_conversations',
    'student_risk_insights',
    'attendance_anomaly_alerts',
    'vehicle_telemetry_pings',
    'voice_call_sessions',
    'accreditation_mappings',
    'equipment_sensor_alerts'
  ];
BEGIN
  FOREACH tbl IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_policy ON %I
       USING (is_rls_bypassed() OR institution_id = current_institution_uuid())
       WITH CHECK (is_rls_bypassed() OR institution_id = current_institution_uuid());',
      tbl
    );
  END LOOP;
END $$;
