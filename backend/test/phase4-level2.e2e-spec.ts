import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { RoleCode } from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { hmacSha256Hex } from '../src/common/crypto/crypto.util';
import { PrismaService } from '../src/platform/prisma/prisma.service';

(BigInt.prototype as unknown as { toJSON: () => string }).toJSON = function () {
  return this.toString();
};

describe('Phase 4 All 57 Level 2 Workflows (e2e)', () => {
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

  it('executes L2-01..L2-08 Admissions Verification, Workflow, Offer Letter, Sync, Transfer & Duplicate Detection', async () => {
    const principal = await login('principal@vidyabharati.edu.in', 'vidyabharati');
    const vbId = principal.session.institutionId as string;

    const program = await prisma.withTenant(
      (tx) => tx.programClass.findFirstOrThrow({ where: { institutionId: vbId } }),
      vbId,
    );
    const appRes = await request(app.getHttpServer())
      .post('/api/v1/admissions/applications')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({
        applicantName: 'Diya Nair',
        dob: '2011-05-10',
        parentName: 'Suresh Nair',
        parentPhone: '+919845098450',
        programClassId: program.id,
      })
      .expect(201);
    const appId = appRes.body.data.id;

    // L2-01 OCR document verification + human review
    const docVer = await request(app.getHttpServer())
      .post(`/api/v1/l2/lifecycle/admissions/${appId}/verify-document`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({
        documentType: 'BIRTH_CERTIFICATE',
        s3Key: `institutions/${vbId}/docs/bc.pdf`,
        rawText: 'Name: Diya Nair\nDOB: 2011-05-10',
      })
      .expect(201);
    expect(docVer.body.data.minConfidence).toBeGreaterThanOrEqual(0.85);

    await request(app.getHttpServer())
      .patch(`/api/v1/l2/lifecycle/admissions/doc-verifications/${docVer.body.data.id}/review`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ reviewStatus: 'VERIFIED', reviewNotes: 'Original matched' })
      .expect(200);

    // L2-02 Eligibility verification
    const elig = await request(app.getHttpServer())
      .post(`/api/v1/l2/lifecycle/admissions/${appId}/eligibility`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ minAgeYears: 10, applicantPercentage: 88, minPercentage: 60 })
      .expect(201);
    expect(elig.body.data.eligible).toBe(true);

    // L2-04 Multi-stage admission workflow + task approval + L2-03 offer letter PDF
    await request(app.getHttpServer())
      .post(`/api/v1/l2/lifecycle/admissions/${appId}/workflow/start`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(201);

    const inbox = await request(app.getHttpServer())
      .get('/api/v1/workflows/inbox')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(200);
    expect(inbox.body.data.length).toBeGreaterThanOrEqual(1);

    await request(app.getHttpServer())
      .post(`/api/v1/workflows/tasks/${inbox.body.data[0].id}/act`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ decision: 'APPROVE', comment: 'Stage 1 approved' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/admissions/applications/${appId}/transition`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ status: 'APPROVED' })
      .expect(201);

    const letterPdf = await request(app.getHttpServer())
      .get(`/api/v1/l2/lifecycle/admissions/${appId}/offer-letter.pdf`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(200);
    expect(letterPdf.body.slice(0, 5).toString()).toBe('%PDF-');

    // L2-05 Sync, L2-06/07 Transfer/Withdrawal, L2-08 Duplicate scan
    const stu = await prisma.withTenant(
      (tx) =>
        tx.student.findFirstOrThrow({
          where: { institutionId: vbId, admissionNumber: 'VIDYABHARATI-2026-001' },
        }),
      vbId,
    );
    const syncRes = await request(app.getHttpServer())
      .post(`/api/v1/l2/lifecycle/students/${stu.id}/sync`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(201);
    expect(syncRes.body.data.synced).toBe(true);

    await request(app.getHttpServer())
      .post('/api/v1/l2/lifecycle/students/duplicates/scan')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(201);

    // L2-06 & L2-07 Student Transfer / Withdrawal workflow with departmental clearance
    const tcStu = await prisma.withTenant(
      (tx) =>
        tx.student.create({
          data: {
            institutionId: vbId,
            campusId: stu.campusId,
            admissionNumber: `TC-${Date.now()}`,
            firstName: 'Karan',
            lastName: 'Verma',
            dob: new Date('2011-02-15'),
            gender: 'MALE',
            currentProgramClassId: stu.currentProgramClassId,
            currentSectionId: stu.currentSectionId,
            status: 'ACTIVE',
          },
        }),
      vbId,
    );
    const lcReq = await request(app.getHttpServer())
      .post('/api/v1/l2/lifecycle/students/lifecycle-requests')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ studentId: tcStu.id, requestType: 'TRANSFER', reason: 'Parent relocated', destination: 'Delhi Public School' })
      .expect(201);
    for (const department of ['library', 'finance', 'hostel', 'transport']) {
      await request(app.getHttpServer())
        .patch(`/api/v1/l2/lifecycle/students/lifecycle-requests/${lcReq.body.data.id}/clearances`)
        .set('Authorization', `Bearer ${principal.accessToken}`)
        .send({ department, cleared: true })
        .expect(200);
    }
    const finalizedTc = await request(app.getHttpServer())
      .post(`/api/v1/l2/lifecycle/students/lifecycle-requests/${lcReq.body.data.id}/finalize`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(201);
    expect(finalizedTc.body.data.status).toBe('COMPLETED');
  });

  it('executes L2-09..L2-15 Biometric Device Sync, HMAC Payment Webhook, Reconciliation, Refunds & Concessions', async () => {
    const principal = await login('principal@vidyabharati.edu.in', 'vidyabharati');
    const finance = await login('finance@vidyabharati.edu.in', 'vidyabharati');
    const vbId = principal.session.institutionId as string;

    const stu = await prisma.withTenant(
      (tx) =>
        tx.student.findFirstOrThrow({
          where: { institutionId: vbId, admissionNumber: 'VIDYABHARATI-2026-001' },
        }),
      vbId,
    );

    // L2-09 Biometric device registration + ingest
    const deviceCode = `ZK-${Date.now()}`;
    await request(app.getHttpServer())
      .post('/api/v1/l2/attendance/devices')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ deviceCode, vendor: 'ZKTECO', location: 'Main Gate', apiKey: 'dev-device-secret' })
      .expect(201);

    const punch = await request(app.getHttpServer())
      .post('/api/v1/l2/attendance/devices/ingest')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .set('x-device-api-key', 'dev-device-secret')
      .send({
        deviceCode,
        sectionBatchId: stu.currentSectionId,
        punches: [{ admissionNumber: stu.admissionNumber, timestamp: new Date().toISOString(), status: 'PRESENT' }],
      })
      .expect(201);
    expect(punch.body.data.syncedCount).toBe(1);

    // L2-10 Attendance Correction
    const corr = await request(app.getHttpServer())
      .post('/api/v1/l2/attendance/corrections')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({
        sessionId: punch.body.data.sessionId,
        studentId: stu.id,
        proposedStatus: 'LATE',
        reason: 'Bus arrived 5m late',
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/l2/attendance/corrections/${corr.body.data.id}/decision`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ decision: 'APPROVED' })
      .expect(201);

    // L2-11 Payment Gateway HMAC Webhook + Replay Idempotency + L2-12 Reconciliation
    const inv = await request(app.getHttpServer())
      .post('/api/v1/finance/invoices')
      .set('Authorization', `Bearer ${finance.accessToken}`)
      .send({ studentId: stu.id, title: 'Term 2 Tuition', amountPaise: 500000, dueDate: '2026-12-31' })
      .expect(201);

    const gwPayId = `pay_rzp_${Date.now()}`;
    const webhookBody = {
      eventId: `evt_${Date.now()}`,
      event: 'payment.captured',
      institutionId: vbId,
      invoiceId: inv.body.data.id,
      providerPaymentId: gwPayId,
      amountPaise: 500000,
    };

    // Invalid signature must be rejected 401
    await request(app.getHttpServer())
      .post('/api/v1/webhooks/payments/razorpay')
      .set('x-razorpay-signature', 'bad-sig')
      .send(webhookBody)
      .expect(401);

    const validSig = hmacSha256Hex(JSON.stringify(webhookBody), 'dev-razorpay-webhook-secret');
    const wh1 = await request(app.getHttpServer())
      .post('/api/v1/webhooks/payments/razorpay')
      .set('x-razorpay-signature', validSig)
      .send(webhookBody)
      .expect(201);
    expect(wh1.body.data.duplicate).toBe(false);

    // Duplicate replay must be idempotent
    const wh2 = await request(app.getHttpServer())
      .post('/api/v1/webhooks/payments/razorpay')
      .set('x-razorpay-signature', validSig)
      .send(webhookBody)
      .expect(201);
    expect(wh2.body.data.duplicate).toBe(true);

    // Reconcile matched + unmatched row
    const recon = await request(app.getHttpServer())
      .post('/api/v1/l2/finance/reconcile')
      .set('Authorization', `Bearer ${finance.accessToken}`)
      .send({
        provider: 'razorpay',
        settlementRows: [
          { providerPaymentId: gwPayId, amountPaise: 500000 },
          { providerPaymentId: 'pay_unknown_999', amountPaise: 120000 },
        ],
      })
      .expect(201);
    expect(recon.body.data.matched).toBe(1);
    expect(recon.body.data.exceptions).toBe(1);

    // L2-13, L2-14, L2-15 Overdue tracking, Refund & Concession
    await request(app.getHttpServer())
      .post('/api/v1/l2/finance/instalments/track-overdue')
      .set('Authorization', `Bearer ${finance.accessToken}`)
      .expect(201);

    const txn = await prisma.withTenant(
      (tx) => tx.paymentTransaction.findFirstOrThrow({ where: { institutionId: vbId, providerPaymentId: gwPayId } }),
      vbId,
    );
    const refund = await request(app.getHttpServer())
      .post('/api/v1/l2/finance/refunds')
      .set('Authorization', `Bearer ${finance.accessToken}`)
      .send({ transactionId: txn.id, amountPaise: 100000, reason: 'Excess fee paid' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/l2/finance/refunds/${refund.body.data.id}/decision`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ decision: 'APPROVED' })
      .expect(201);

    // L2-15 Fee Concession request & approval
    const invCon = await request(app.getHttpServer())
      .post('/api/v1/finance/invoices')
      .set('Authorization', `Bearer ${finance.accessToken}`)
      .send({ studentId: stu.id, title: 'Merit Term Fee', amountPaise: 400000, dueDate: '2026-12-31' })
      .expect(201);
    const conc = await request(app.getHttpServer())
      .post('/api/v1/l2/finance/concessions')
      .set('Authorization', `Bearer ${finance.accessToken}`)
      .send({ invoiceId: invCon.body.data.id, category: 'MERIT', discountPaise: 100000, reason: 'District topper scholarship' })
      .expect(201);
    const concDec = await request(app.getHttpServer())
      .post(`/api/v1/l2/finance/concessions/${conc.body.data.id}/decision`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ decision: 'APPROVED' })
      .expect(201);
    expect(concDec.body.data.status).toBe('APPROVED');
  });

  it('executes L2-18..L2-31 Timetable, Exams, Marks, Marksheet PDF & Comms + L2-32..L2-57 Campus Ops', async () => {
    const principal = await login('principal@vidyabharati.edu.in', 'vidyabharati');
    const teacher = await login('teacher@vidyabharati.edu.in', 'vidyabharati');
    const student = await login('student@vidyabharati.edu.in', 'vidyabharati');
    const vbId = principal.session.institutionId as string;

    const stu = await prisma.withTenant(
      (tx) =>
        tx.student.findFirstOrThrow({
          where: { institutionId: vbId, admissionNumber: 'VIDYABHARATI-2026-001' },
        }),
      vbId,
    );

    // L2-18..21 Room + Timetable + Publish
    await request(app.getHttpServer())
      .post('/api/v1/l2/academics/rooms')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ code: `RM-${Date.now()}`, name: 'Room 201', roomType: 'CLASSROOM', capacity: 45, examCapacity: 30 })
      .expect(201);

    const tt = await request(app.getHttpServer())
      .post('/api/v1/l2/academics/timetable/generate')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ name: 'Term 2 Schedule' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/l2/academics/timetable/${tt.body.data.id}/publish`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(201);

    // L2-22..26 Exam Hall Tickets, Seating, Marks & Marksheet PDF
    const cycle = await prisma.withTenant(
      (tx) => tx.examCycle.findFirstOrThrow({ where: { institutionId: vbId } }),
      vbId,
    );
    await request(app.getHttpServer())
      .post(`/api/v1/l2/academics/exams/${cycle.id}/hall-tickets`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/l2/academics/exams/${cycle.id}/seating-invigilation`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/l2/academics/exams/marks')
      .set('Authorization', `Bearer ${teacher.accessToken}`)
      .send({
        examCycleId: cycle.id,
        entries: [{ studentId: stu.id, subjectCode: 'MATH-10', maxMarks: 100, obtainedMarks: 94 }],
      })
      .expect(201);
    const msRes = await request(app.getHttpServer())
      .post(`/api/v1/l2/academics/exams/${cycle.id}/marksheets/publish`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(201);
    const msPdf = await request(app.getHttpServer())
      .get(`/api/v1/l2/academics/exams/marksheets/${msRes.body.data.marksheets[0].id}/download.pdf`)
      .set('Authorization', `Bearer ${student.accessToken}`)
      .expect(200);
    expect(msPdf.body.slice(0, 5).toString()).toBe('%PDF-');

    // L2-27..29 WhatsApp, Feedback, Email Classification
    await request(app.getHttpServer())
      .post('/api/v1/l2/academics/communication/whatsapp')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ recipientId: student.session.userId, templateName: 'exam_schedule', bodyPreview: 'Exam schedule updated' })
      .expect(201);

    const triaged = await request(app.getHttpServer())
      .post('/api/v1/l2/academics/communication/inbound-emails/triage')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ senderEmail: 'parent@example.com', subject: 'Urgent fee refund', body: 'Need fee receipt refund urgently' })
      .expect(201);
    expect(triaged.body.data.predictedDept).toBe('FINANCE');

    // L2-46 & L2-47 Confidential Grievance Isolation
    await request(app.getHttpServer())
      .post('/api/v1/l2/ops/grievances')
      .set('Authorization', `Bearer ${student.accessToken}`)
      .send({ subject: 'Safety Harassment Complaint', description: 'Reporting ragging incident near block B' })
      .expect(201);

    const principalGrievanceDash = await request(app.getHttpServer())
      .get('/api/v1/l2/ops/grievances/dashboard')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(200);
    // Principal without sensitiveGrievanceAccess sees sensitive count redacted
    expect(principalGrievanceDash.body.data.sensitiveRedactedCount).toBeGreaterThanOrEqual(1);

    // L2-49..51 College Placement Drive & Eligibility
    const drive = await request(app.getHttpServer())
      .post('/api/v1/l2/ops/placements/drives')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({
        companyName: 'Infosys',
        roleTitle: 'Systems Engineer',
        minPercentage: 70,
        requiredSkills: ['TypeScript', 'PostgreSQL'],
        driveDate: '2026-12-30',
      })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/l2/ops/placements/resumes')
      .set('Authorization', `Bearer ${student.accessToken}`)
      .send({
        studentId: stu.id,
        s3Key: `institutions/${vbId}/resumes/stu.pdf`,
        parsedSkills: ['TypeScript', 'PostgreSQL', 'React Native'],
        summaryText: 'Full-stack student developer',
      })
      .expect(201);
    const eligible = await request(app.getHttpServer())
      .get(`/api/v1/l2/ops/placements/drives/${drive.body.data.id}/eligible-students`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(200);
    expect(eligible.body.data.length).toBeGreaterThanOrEqual(1);

    // L2-52..57 Compliance, Dept Reports, Doc Search, Task Allocation
    await request(app.getHttpServer())
      .post('/api/v1/l2/ops/documents/index')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({
        title: 'Attendance & Exam Policy 2026',
        rawText: 'Students must maintain minimum 75 percent attendance to appear in final board examinations.',
        visibilityRoles: ['STUDENT', 'PARENT', 'TEACHER_FACULTY', 'PRINCIPAL_ADMIN'],
      })
      .expect(201);
    const searchRes = await request(app.getHttpServer())
      .get('/api/v1/l2/ops/documents/search?q=attendance')
      .set('Authorization', `Bearer ${student.accessToken}`)
      .expect(200);
    expect(searchRes.body.data.length).toBeGreaterThanOrEqual(1);

    await request(app.getHttpServer())
      .post('/api/v1/l2/ops/tasks/auto-allocate')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ title: 'Audit lab stock', targetRole: RoleCode.TEACHER_FACULTY })
      .expect(201);

    // L2-16 Automated Certificate Request Processing & QR Verify (L2-17)
    const certReq = await request(app.getHttpServer())
      .post('/api/v1/certificates/requests')
      .set('Authorization', `Bearer ${student.accessToken}`)
      .send({ studentId: stu.id, certificateType: 'NO_DUES', purpose: 'College application L2-16' })
      .expect(201);
    for (const department of ['library', 'finance', 'hostel', 'transport']) {
      await request(app.getHttpServer())
        .patch(`/api/v1/certificates/requests/${certReq.body.data.id}/clearances`)
        .set('Authorization', `Bearer ${principal.accessToken}`)
        .send({ department, cleared: true })
        .expect(200);
    }
    const certIssued = await request(app.getHttpServer())
      .post(`/api/v1/certificates/requests/${certReq.body.data.id}/issue`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(201);
    expect(certIssued.body.data.verificationToken).toBeDefined();
    await request(app.getHttpServer())
      .get(`/api/v1/public/certificates/verify/${certIssued.body.data.verificationToken}`)
      .expect(200);

    // L2-20, L2-30, L2-31 Leave->Attendance Sync & Substitute Assignment
    const teacherEmp = await prisma.withTenant(
      (tx) => tx.employee.findFirstOrThrow({ where: { institutionId: vbId, userId: teacher.session.userId } }),
      vbId,
    );
    await prisma.withTenant(
      (tx) =>
        tx.employee.create({
          data: {
            institutionId: vbId,
            campusId: teacherEmp.campusId,
            employeeCode: `SUB-${Date.now()}`,
            firstName: 'Vikram',
            lastName: 'SubFaculty',
            employeeType: 'TEACHING',
            designation: 'Lecturer',
            joiningDate: new Date('2025-01-01'),
            contractEndAt: new Date(Date.now() + 20 * 86400 * 1000),
          },
        }),
      vbId,
    );
    const stuLeaveApp = await request(app.getHttpServer())
      .post('/api/v1/leave/applications')
      .set('Authorization', `Bearer ${student.accessToken}`)
      .send({ studentId: stu.id, leaveType: 'SICK', startDate: '2026-12-20', endDate: '2026-12-20', reason: 'Fever' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/leave/applications/${stuLeaveApp.body.data.id}/decision`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ decision: 'APPROVED' })
      .expect(201);
    const syncLeaveRes = await request(app.getHttpServer())
      .post(`/api/v1/l2/academics/leave/${stuLeaveApp.body.data.id}/sync-attendance`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(201);
    expect(syncLeaveRes.body.data.synced).toBe(true);

    const subProp = await request(app.getHttpServer())
      .post('/api/v1/l2/academics/substitutes/propose')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({
        absentEmployeeId: teacherEmp.id,
        sectionBatchId: stu.currentSectionId,
        dutyDate: '2026-12-20',
        periodNo: 2,
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/l2/academics/substitutes/${subProp.body.data.id}/confirm`)
      .set('Authorization', `Bearer ${teacher.accessToken}`)
      .expect(201);

    // L2-28 Parent Feedback Collection
    const parent = await login('parent@vidyabharati.edu.in', 'vidyabharati');
    const fbForm = await request(app.getHttpServer())
      .post('/api/v1/l2/academics/communication/feedback-forms')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ title: 'Term 2 PTM Survey', questions: [{ id: 'q1', prompt: 'Transport safety rating', type: 'RATING' }] })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/l2/academics/communication/feedback-forms/${fbForm.body.data.id}/responses`)
      .set('Authorization', `Bearer ${parent.accessToken}`)
      .send({ answers: [{ questionId: 'q1', ratingOrText: 5 }] })
      .expect(201);

    // L2-32..33 Library Barcode Issue & Reservation
    const librarian = await login('librarian@vidyabharati.edu.in', 'vidyabharati');
    const libIsbn = `9788177${Date.now().toString().slice(-6)}`;
    const libBook = await prisma.withTenant(
      (tx) =>
        tx.libraryBook.create({
          data: {
            institutionId: vbId,
            isbn: libIsbn,
            title: 'Discrete Mathematics',
            author: 'Kenneth Rosen',
            category: 'Mathematics',
            totalCopies: 3,
            availableCopies: 3,
          },
        }),
      vbId,
    );
    await request(app.getHttpServer())
      .post('/api/v1/l2/ops/library/barcode-issue')
      .set('Authorization', `Bearer ${librarian.accessToken}`)
      .send({ isbnOrCode: libIsbn, studentId: stu.id })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/l2/ops/library/reservations')
      .set('Authorization', `Bearer ${student.accessToken}`)
      .send({ bookId: libBook.id })
      .expect(201);

    // L2-34..35 Transport Route Assignment & Maintenance Log
    const transportMgr = await login('transport@vidyabharati.edu.in', 'vidyabharati');
    const route = await prisma.withTenant(
      (tx) => tx.transportRoute.findFirstOrThrow({ where: { institutionId: vbId } }),
      vbId,
    );
    await request(app.getHttpServer())
      .post('/api/v1/l2/ops/transport/assign-route')
      .set('Authorization', `Bearer ${transportMgr.accessToken}`)
      .send({ studentId: stu.id, routeId: route.id, stopName: 'Indiranagar 100ft Road' })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/l2/ops/transport/maintenance-logs')
      .set('Authorization', `Bearer ${transportMgr.accessToken}`)
      .send({
        vehicleId: route.vehicleId,
        serviceType: 'BRAKE_AND_TIRE_CHECK',
        serviceDate: '2026-12-10',
        nextDueDate: '2027-03-10',
        costInr: 4500,
      })
      .expect(201);

    // L2-36..37 Hostel Room, Allocation & Maintenance Complaint
    const hRoom = await request(app.getHttpServer())
      .post('/api/v1/l2/ops/hostel/rooms')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ buildingName: 'Aryabhatta Boys Hostel', genderScope: 'MALE', roomNo: `H-${Date.now().toString().slice(-4)}`, capacity: 2 })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/l2/ops/hostel/allocations')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ roomId: hRoom.body.data.id, studentId: stu.id })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/l2/ops/hostel/complaints')
      .set('Authorization', `Bearer ${student.accessToken}`)
      .send({
        studentId: stu.id,
        buildingId: hRoom.body.data.buildingId,
        roomNo: hRoom.body.data.roomNo,
        category: 'PLUMBING',
        description: 'Tap leakage in bathroom',
      })
      .expect(201);

    // L2-38..40 HR Onboarding, Payroll & Expiring Contracts
    const hr = await login('hr@vidyabharati.edu.in', 'vidyabharati');
    await request(app.getHttpServer())
      .post(`/api/v1/l2/ops/hr/employees/${teacherEmp.id}/onboarding`)
      .set('Authorization', `Bearer ${hr.accessToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/l2/ops/hr/payroll/2026-12/consolidate')
      .set('Authorization', `Bearer ${hr.accessToken}`)
      .expect(201);
    const expContracts = await request(app.getHttpServer())
      .get('/api/v1/l2/ops/hr/contracts/expiring')
      .set('Authorization', `Bearer ${hr.accessToken}`)
      .expect(200);
    expect(expContracts.body.data.length).toBeGreaterThanOrEqual(1);

    // L2-41..43 Procurement PO Approval, Quotation Comparison & 3-Way GRN Stock Sync
    const prRes = await request(app.getHttpServer())
      .post('/api/v1/procurement/requests')
      .set('Authorization', `Bearer ${teacher.accessToken}`)
      .send({
        departmentName: 'Chemistry Lab',
        items: [{ name: 'Borosilicate Flask', quantity: 10, unitPriceInr: 400 }],
      })
      .expect(201);
    const pr = prRes.body.data;
    const invItem = await request(app.getHttpServer())
      .post('/api/v1/inventory/items')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({
        sku: `FLASK-${Date.now()}`,
        name: 'Borosilicate Flask',
        category: 'Lab Glassware',
        unit: 'PCS',
        initialQty: 5,
        reorderLevel: 3,
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/l2/ops/procurement/requests/${pr.id}/approval-workflow`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/l2/ops/procurement/quotations')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ purchaseRequestId: pr.id, vendorName: 'Borosil Direct', quotedInr: 3800, deliveryDays: 3 })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/l2/ops/inventory/goods-receipts')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ purchaseRequestId: pr.id, receivedItems: [{ inventoryItemId: invItem.body.data.id, quantity: 10 }] })
      .expect(201);
    const updatedItem = await prisma.withTenant(
      (tx) => tx.inventoryItem.findFirstOrThrow({ where: { id: invItem.body.data.id } }),
      vbId,
    );
    expect(updatedItem.quantityOnHand).toBe(15);

    // L2-44..45 Maintenance Auto-Assign & SLA Escalation
    await prisma.withTenant(
      (tx) =>
        tx.maintenanceTicket.create({
          data: {
            institutionId: vbId,
            reportedById: student.session.userId,
            title: 'Breached Electrical Panel',
            description: 'Main breaker warming up',
            location: 'Block B',
            category: 'ELECTRICAL',
            priority: 'HIGH',
            slaDueAt: new Date(Date.now() - 3600 * 1000),
          },
        }),
      vbId,
    );
    const escRes = await request(app.getHttpServer())
      .post('/api/v1/l2/ops/maintenance/auto-assign-escalate')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(201);
    expect(escRes.body.data.escalatedCount).toBeGreaterThanOrEqual(1);

    // L2-48 QR Event Check-in
    const qrEv = await request(app.getHttpServer())
      .post('/api/v1/events')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ title: 'AI Symposium', description: 'Tech showcase', eventDate: '2026-12-29', venue: 'Main Hall', capacity: 100 })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/events/${qrEv.body.data.id}/register`)
      .set('Authorization', `Bearer ${student.accessToken}`)
      .expect(201);
    const qrCheck = await request(app.getHttpServer())
      .patch(`/api/v1/l2/ops/events/${qrEv.body.data.id}/qr-checkin/${student.session.userId}`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(200);
    expect(qrCheck.body.data.checkedIn).toBe(true);

    // L2-51 Placement Interview Scheduling + Slot Clash Guard
    await request(app.getHttpServer())
      .post(`/api/v1/l2/ops/placements/drives/${drive.body.data.id}/interviews`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ studentId: stu.id, slotIso: '2026-12-30T10:00:00Z', panelName: 'Panel A', venueOrLink: 'Room P1' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/l2/ops/placements/drives/${drive.body.data.id}/interviews`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ studentId: stu.id, slotIso: '2026-12-30T10:15:00Z', panelName: 'Panel B', venueOrLink: 'Room P2' })
      .expect(400);

    // L2-52, L2-53, L2-54 Compliance Expiry & Department Consolidation
    await request(app.getHttpServer())
      .post('/api/v1/l2/ops/compliance/documents')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ category: 'FIRE_SAFETY', title: 'Fire NOC 2026', expiresAt: new Date(Date.now() + 15 * 86400 * 1000).toISOString(), ownerDept: 'ADMIN' })
      .expect(201);
    const expDocs = await request(app.getHttpServer())
      .get('/api/v1/l2/ops/compliance/documents/expiring')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(200);
    expect(expDocs.body.data.length).toBeGreaterThanOrEqual(1);

    await request(app.getHttpServer())
      .post('/api/v1/l2/ops/compliance/department-reports')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ periodKey: '2026-Q4', departmentName: 'Science', summary: 'All labs inspected', metrics: { passPct: 98 } })
      .expect(201);
    const consolidated = await request(app.getHttpServer())
      .get('/api/v1/l2/ops/compliance/consolidated/2026-Q4')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(200);
    expect(consolidated.body.data.departmentsReported).toBeGreaterThanOrEqual(1);
  });
});
