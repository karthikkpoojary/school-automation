import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/platform/prisma/prisma.service';

(BigInt.prototype as unknown as { toJSON: () => string }).toJSON = function () {
  return this.toString();
};

describe('Phase 2 Core Level 1 Workflows (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  async function login(email: string, code: string) {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: email, password: 'EduOps@2026!', institutionCode: code })
      .expect(201);
    return res.body.data;
  }

  it('executes Admissions (L1-01..05, L1-07) and Student Management + Excel export (L1-06, L1-08)', async () => {
    const principal = await login('principal@vidyabharati.edu.in', 'vidyabharati');
    const parent = await login('parent@vidyabharati.edu.in', 'vidyabharati');
    const vbId = principal.session.institutionId as string;

    const program = await prisma.withTenant(
      (tx) => tx.programClass.findFirstOrThrow({ where: { institutionId: vbId } }),
      vbId,
    );
    const section = await prisma.withTenant(
      (tx) => tx.sectionBatch.findFirstOrThrow({ where: { institutionId: vbId } }),
      vbId,
    );

    // L1-01 & L1-02: Enquiry + outbox ack
    const enq = await request(app.getHttpServer())
      .post('/api/v1/admissions/enquiries')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({
        applicantName: 'Kabir Rao',
        parentName: 'Vikram Rao',
        parentPhone: '+919880011223',
        parentEmail: 'vikram.rao@example.com',
        targetProgramName: 'Grade 10',
        nextFollowupAt: new Date(Date.now() - 3600_000).toISOString(),
      })
      .expect(201);
    expect(enq.body.data.enquiryNo).toMatch(/^ENQ-/);

    // L1-03: Follow-up reminder job
    const followups = await request(app.getHttpServer())
      .post('/api/v1/admissions/enquiries/followup-reminders/run')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(201);
    expect(followups.body.data.remindersQueued).toBeGreaterThanOrEqual(1);

    // L1-04 & L1-05 & L1-07: Application -> Status transition -> Enroll Student
    const appRes = await request(app.getHttpServer())
      .post('/api/v1/admissions/applications')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({
        enquiryId: enq.body.data.id,
        applicantName: 'Kabir Rao',
        dob: '2011-04-12',
        parentName: 'Vikram Rao',
        parentPhone: '+919880011223',
        programClassId: program.id,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/admissions/applications/${appRes.body.data.id}/transition`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ status: 'APPROVED' })
      .expect(201);

    const enrolled = await request(app.getHttpServer())
      .post(`/api/v1/admissions/applications/${appRes.body.data.id}/enroll`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ sectionBatchId: section.id, gender: 'MALE' })
      .expect(201);
    expect(enrolled.body.data.admissionNumber).toContain('VIDYABHARATI-');

    // L1-08: ABAC-scoped parent student list & Principal Excel export
    const parentList = await request(app.getHttpServer())
      .get('/api/v1/students')
      .set('Authorization', `Bearer ${parent.accessToken}`)
      .expect(200);
    expect(parentList.body.data.length).toBe(1); // Only linked child Aaradhya

    const xlsxRes = await request(app.getHttpServer())
      .get('/api/v1/students/export/xlsx')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(200);
    expect(xlsxRes.headers['content-type']).toContain('spreadsheetml');

    // L1-06: Student update request + approval
    const updReq = await request(app.getHttpServer())
      .post(`/api/v1/students/${parentList.body.data[0].id}/update-requests`)
      .set('Authorization', `Bearer ${parent.accessToken}`)
      .send({ proposedChanges: { rollNumber: '02' }, reason: 'Updated roll list' })
      .expect(201);

    const decidedUpd = await request(app.getHttpServer())
      .post(`/api/v1/students/update-requests/${updReq.body.data.id}/decision`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ decision: 'APPROVED' })
      .expect(201);
    expect(decidedUpd.body.data.status).toBe('APPROVED');
  });

  it('executes Attendance (L1-09..11) and triggers parent absentee + low attendance notifications', async () => {
    const teacher = await login('teacher@vidyabharati.edu.in', 'vidyabharati');
    const parent = await login('parent@vidyabharati.edu.in', 'vidyabharati');
    const navTeacher = await login('teacher@navodaya.edu.in', 'navodaya-eng');
    const vbId = teacher.session.institutionId as string;

    const stu = await prisma.withTenant(
      (tx) =>
        tx.student.findFirstOrThrow({
          where: { institutionId: vbId, admissionNumber: 'VIDYABHARATI-2026-001' },
        }),
      vbId,
    );

    // Cross-tenant teacher must be blocked from marking Vidya Bharati section
    await request(app.getHttpServer())
      .post('/api/v1/attendance/sessions')
      .set('Authorization', `Bearer ${navTeacher.accessToken}`)
      .send({
        attendanceDate: new Date().toISOString().slice(0, 10),
        sectionBatchId: stu.currentSectionId,
        entries: [{ studentId: stu.id, status: 'ABSENT' }],
      })
      .expect(400);

    // L1-11: Mark absent -> notify parent
    const markRes = await request(app.getHttpServer())
      .post('/api/v1/attendance/sessions')
      .set('Authorization', `Bearer ${teacher.accessToken}`)
      .send({
        attendanceDate: new Date().toISOString().slice(0, 10),
        sectionBatchId: stu.currentSectionId,
        entries: [{ studentId: stu.id, status: 'ABSENT' }],
      })
      .expect(201);
    expect(markRes.body.data.absentCount).toBe(1);
    expect(markRes.body.data.notificationsQueued).toBeGreaterThanOrEqual(1);

    // Verify parent inbox received Absentee Alert
    const notifs = await request(app.getHttpServer())
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${parent.accessToken}`)
      .expect(200);
    expect(notifs.body.data.some((n: { eventType: string }) => n.eventType === 'STUDENT_ABSENT')).toBe(true);

    // L1-09 & L1-10: Daily report + Low attendance notification
    const daily = await request(app.getHttpServer())
      .get('/api/v1/attendance/reports/daily')
      .set('Authorization', `Bearer ${teacher.accessToken}`)
      .expect(200);
    expect(daily.body.data.summary.totalAbsent).toBeGreaterThanOrEqual(1);

    const low = await request(app.getHttpServer())
      .post('/api/v1/attendance/low-attendance/notify')
      .set('Authorization', `Bearer ${teacher.accessToken}`)
      .send({ thresholdPct: 75 })
      .expect(201);
    expect(low.body.data.flaggedCount).toBeGreaterThanOrEqual(1);
  });

  it('executes Finance (L1-12..14) including PDF Receipt & Certificates (L1-15..18, L2-17)', async () => {
    const finance = await login('finance@vidyabharati.edu.in', 'vidyabharati');
    const principal = await login('principal@vidyabharati.edu.in', 'vidyabharati');
    const parent = await login('parent@vidyabharati.edu.in', 'vidyabharati');
    const student = await login('student@vidyabharati.edu.in', 'vidyabharati');
    const vbId = finance.session.institutionId as string;

    const stu = await prisma.withTenant(
      (tx) =>
        tx.student.findFirstOrThrow({
          where: { institutionId: vbId, admissionNumber: 'VIDYABHARATI-2026-001' },
        }),
      vbId,
    );

    // Issue fresh invoice + send L1-12 reminder + L1-14 pending report
    const inv = await request(app.getHttpServer())
      .post('/api/v1/finance/invoices')
      .set('Authorization', `Bearer ${finance.accessToken}`)
      .send({
        studentId: stu.id,
        title: 'Lab & Exam Fee',
        amountPaise: 250000,
        dueDate: '2026-12-31',
      })
      .expect(201);

    const pending = await request(app.getHttpServer())
      .get('/api/v1/finance/reports/pending')
      .set('Authorization', `Bearer ${finance.accessToken}`)
      .expect(200);
    expect(pending.body.data.totalOutstandingInr).toBeGreaterThan(0);

    await request(app.getHttpServer())
      .post('/api/v1/finance/reminders/send')
      .set('Authorization', `Bearer ${finance.accessToken}`)
      .expect(201);

    // Parent pays invoice -> L1-13 PDF Receipt
    const payment = await request(app.getHttpServer())
      .post('/api/v1/finance/payments/record')
      .set('Authorization', `Bearer ${parent.accessToken}`)
      .set('Idempotency-Key', `test-pay-${inv.body.data.id}`)
      .send({ invoiceId: inv.body.data.id, amountPaise: 250000, paymentMode: 'UPI_MANUAL' })
      .expect(201);

    const receiptPdf = await request(app.getHttpServer())
      .get(`/api/v1/finance/payments/${payment.body.data.id}/receipt.pdf`)
      .set('Authorization', `Bearer ${parent.accessToken}`)
      .expect(200);
    expect(receiptPdf.headers['content-type']).toContain('application/pdf');
    expect(receiptPdf.body.slice(0, 5).toString()).toBe('%PDF-');

    // L1-18 No-Dues Clearance guard + L1-15 Certificate PDF + L2-17 QR Verification
    const noDues = await request(app.getHttpServer())
      .post('/api/v1/certificates/requests')
      .set('Authorization', `Bearer ${student.accessToken}`)
      .send({ studentId: stu.id, certificateType: 'NO_DUES', purpose: 'Transfer clearance' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/certificates/requests/${noDues.body.data.id}/issue`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(400); // Must complete clearances first

    for (const dept of ['library', 'finance', 'hostel', 'transport'] as const) {
      await request(app.getHttpServer())
        .patch(`/api/v1/certificates/requests/${noDues.body.data.id}/clearances`)
        .set('Authorization', `Bearer ${principal.accessToken}`)
        .send({ department: dept, cleared: true })
        .expect(200);
    }

    const issued = await request(app.getHttpServer())
      .post(`/api/v1/certificates/requests/${noDues.body.data.id}/issue`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(201);

    const certPdf = await request(app.getHttpServer())
      .get(`/api/v1/certificates/issued/${issued.body.data.id}/download.pdf`)
      .set('Authorization', `Bearer ${student.accessToken}`)
      .expect(200);
    expect(certPdf.body.slice(0, 5).toString()).toBe('%PDF-');

    const verified = await request(app.getHttpServer())
      .get(`/api/v1/public/certificates/verify/${issued.body.data.verificationToken}`)
      .expect(200);
    expect(verified.body.data.valid).toBe(true);
  });

  it('executes Communication (L1-19..22), Leave (L1-23..25) and Administration (L1-44..47)', async () => {
    const principal = await login('principal@vidyabharati.edu.in', 'vidyabharati');
    const teacher = await login('teacher@vidyabharati.edu.in', 'vidyabharati');
    const student = await login('student@vidyabharati.edu.in', 'vidyabharati');

    const circ = await request(app.getHttpServer())
      .post('/api/v1/communication/circulars')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({
        title: 'Annual Sports Day',
        body: 'Scheduled on 22 Dec 2026.',
        audienceRoles: ['STUDENT', 'PARENT'],
      })
      .expect(201);
    expect(circ.body.data.recipientsNotified).toBeGreaterThanOrEqual(2);

    await request(app.getHttpServer())
      .post('/api/v1/communication/holidays')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ holidayDate: '2026-12-25', title: 'Christmas Holiday', holidayType: 'PUBLIC' })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/communication/exam-cycles')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({
        name: 'Term 2 Finals',
        startDate: '2026-12-20',
        endDate: '2026-12-30',
        papers: [{ subjectCode: 'MATH-10', subjectName: 'Mathematics', examDate: '2026-12-20', startTime: '09:30' }],
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/communication/exam-reminders/send')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/communication/ptm-reminders/send')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ meetingDate: '2026-12-19', title: 'Term 2 PTM', venueOrLink: 'Main Auditorium' })
      .expect(201);

    // Leave L1-23..25
    const stuLeave = await request(app.getHttpServer())
      .post('/api/v1/leave/applications')
      .set('Authorization', `Bearer ${student.accessToken}`)
      .send({ leaveType: 'SICK', startDate: '2026-12-15', endDate: '2026-12-16', reason: 'Fever' })
      .expect(201);

    const facLeave = await request(app.getHttpServer())
      .post('/api/v1/leave/applications')
      .set('Authorization', `Bearer ${teacher.accessToken}`)
      .send({ leaveType: 'CASUAL', startDate: '2026-12-18', endDate: '2026-12-18', reason: 'Family event' })
      .expect(201);

    // Student teacher cannot approve employee leave -> 403
    await request(app.getHttpServer())
      .post(`/api/v1/leave/applications/${facLeave.body.data.id}/decision`)
      .set('Authorization', `Bearer ${teacher.accessToken}`)
      .send({ decision: 'APPROVED' })
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/v1/leave/applications/${stuLeave.body.data.id}/decision`)
      .set('Authorization', `Bearer ${teacher.accessToken}`)
      .send({ decision: 'APPROVED' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/leave/applications/${facLeave.body.data.id}/decision`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ decision: 'APPROVED' })
      .expect(201);

    // Administration L1-44..47
    await request(app.getHttpServer())
      .post('/api/v1/admin/tasks')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ assigneeId: teacher.session.userId, title: 'Submit term marks', dueDate: '2026-12-22' })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/admin/tasks/reminders/send')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(201);

    const report = await request(app.getHttpServer())
      .get('/api/v1/admin/reports/daily')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(200);
    expect(report.body.data.finance.collectedInr).toBeGreaterThan(0);

    await request(app.getHttpServer())
      .post('/api/v1/admin/meetings')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({
        title: 'Academic Review',
        meetingDate: '2026-12-13T10:00:00Z',
        attendeeUserIds: [teacher.session.userId],
        minutesText: 'Reviewed term 2 schedules and attendance follow-up actions.',
        actionItems: [{ ownerId: teacher.session.userId, task: 'Verify lab schedules' }],
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/admin/approvals/reminders/send')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(201);
  });
});
