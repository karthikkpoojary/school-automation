import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/platform/prisma/prisma.service';

(BigInt.prototype as unknown as { toJSON: () => string }).toJSON = function () {
  return this.toString();
};

describe('Phase 3 Remaining Level 1 Workflows (e2e)', () => {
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

  it('executes Library (L1-26..28) issue, overdue alert and fine calculation', async () => {
    const librarian = await login('librarian@vidyabharati.edu.in', 'vidyabharati');
    const vbId = librarian.session.institutionId as string;

    const book = await prisma.withTenant(
      (tx) => tx.libraryBook.findFirstOrThrow({ where: { institutionId: vbId } }),
      vbId,
    );
    const student = await prisma.withTenant(
      (tx) => tx.student.findFirstOrThrow({ where: { institutionId: vbId } }),
      vbId,
    );

    const issued = await request(app.getHttpServer())
      .post('/api/v1/library/transactions/issue')
      .set('Authorization', `Bearer ${librarian.accessToken}`)
      .send({ bookId: book.id, studentId: student.id, loanDays: 7 })
      .expect(201);

    // Force dueAt into the past by 3 days to verify L1-27 & L1-28 deterministically
    await prisma.withTenant(
      (tx) =>
        tx.libraryTransaction.update({
          where: { id: issued.body.data.id },
          data: { dueAt: new Date(Date.now() - 3 * 86400 * 1000) },
        }),
      vbId,
    );

    const overdueRes = await request(app.getHttpServer())
      .post('/api/v1/library/overdue-reminders/send')
      .set('Authorization', `Bearer ${librarian.accessToken}`)
      .expect(201);
    expect(overdueRes.body.data.overdueCount).toBeGreaterThanOrEqual(1);

    const ret = await request(app.getHttpServer())
      .post(`/api/v1/library/transactions/${issued.body.data.id}/return`)
      .set('Authorization', `Bearer ${librarian.accessToken}`)
      .expect(201);
    expect(ret.body.data.overdueDays).toBeGreaterThanOrEqual(3);
    expect(ret.body.data.fineInr).toBeGreaterThanOrEqual(30);
  });

  it('executes Front Office (L1-29..32) and HR (L1-33..35, L1-17)', async () => {
    const principal = await login('principal@vidyabharati.edu.in', 'vidyabharati');
    const parent = await login('parent@vidyabharati.edu.in', 'vidyabharati');
    const hr = await login('hr@vidyabharati.edu.in', 'vidyabharati');
    const teacher = await login('teacher@vidyabharati.edu.in', 'vidyabharati');

    // L1-29 Visitor + checkout
    const vis = await request(app.getHttpServer())
      .post('/api/v1/front-office/visitors')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({
        visitorName: 'Smt. Radha Iyer',
        visitorPhone: '+919900223344',
        purpose: 'Admissions inquiry',
        hostUserId: principal.session.userId,
      })
      .expect(201);
    await request(app.getHttpServer())
      .patch(`/api/v1/front-office/visitors/${vis.body.data.id}/checkout`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(200);

    // L1-30 Appointment conflict check (unique future slot per test run)
    const slot = new Date(Date.now() + 10 * 86400 * 1000 + Math.floor(Math.random() * 10000) * 60000).toISOString();
    await request(app.getHttpServer())
      .post('/api/v1/front-office/appointments')
      .set('Authorization', `Bearer ${parent.accessToken}`)
      .send({ staffUserId: teacher.session.userId, scheduledAt: slot, purpose: 'Math progress review' })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/front-office/appointments')
      .set('Authorization', `Bearer ${parent.accessToken}`)
      .send({ staffUserId: teacher.session.userId, scheduledAt: slot, purpose: 'Duplicate slot' })
      .expect(400);

    // L1-31 & L1-32 Inward/Outward docs
    const inw = await request(app.getHttpServer())
      .post('/api/v1/front-office/documents')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ direction: 'INCOMING', subject: 'CBSE Circular 2026', counterparty: 'CBSE RO', departmentName: 'Admin' })
      .expect(201);
    expect(inw.body.data.diaryNumber).toMatch(/^INW-/);

    const outw = await request(app.getHttpServer())
      .post('/api/v1/front-office/documents')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ direction: 'OUTGOING', subject: 'TC Dispatch', counterparty: 'Parent Address', departmentName: 'Admissions', courierOrMode: 'SpeedPost' })
      .expect(201);
    expect(outw.body.data.diaryNumber).toMatch(/^OUT-/);

    // L1-33..35 & L1-17 HR + Experience Certificate
    const emp = await request(app.getHttpServer())
      .post('/api/v1/hr/employees')
      .set('Authorization', `Bearer ${hr.accessToken}`)
      .send({
        firstName: 'Kiran',
        lastName: 'Patil',
        designation: 'Physics Lecturer',
        employeeType: 'TEACHING',
        joiningDate: '2025-07-01',
      })
      .expect(201);

    const bals = await request(app.getHttpServer())
      .get(`/api/v1/hr/employees/${emp.body.data.id}/leave-balances`)
      .set('Authorization', `Bearer ${hr.accessToken}`)
      .expect(200);
    expect(bals.body.data.length).toBeGreaterThanOrEqual(2);

    const docRes = await request(app.getHttpServer())
      .post(`/api/v1/hr/employees/${emp.body.data.id}/documents`)
      .set('Authorization', `Bearer ${hr.accessToken}`)
      .send({ docType: 'DEGREE', title: 'M.Sc Physics', filename: 'msc.pdf', mimeType: 'application/pdf' })
      .expect(201);
    expect(docRes.body.data.uploadTarget.key).toContain(hr.session.institutionId);

    const expReq = await request(app.getHttpServer())
      .post('/api/v1/certificates/requests')
      .set('Authorization', `Bearer ${hr.accessToken}`)
      .send({ employeeId: emp.body.data.id, certificateType: 'EXPERIENCE', purpose: 'Academic verification' })
      .expect(201);
    const issuedExp = await request(app.getHttpServer())
      .post(`/api/v1/certificates/requests/${expReq.body.data.id}/issue`)
      .set('Authorization', `Bearer ${hr.accessToken}`)
      .expect(201);
    expect(issuedExp.body.data.certificateType).toBe('EXPERIENCE');
  });

  it('executes Procurement & Inventory (L1-36..38), Maintenance (L1-39..40) and Events (L1-41..43)', async () => {
    const principal = await login('principal@vidyabharati.edu.in', 'vidyabharati');
    const teacher = await login('teacher@vidyabharati.edu.in', 'vidyabharati');
    const student = await login('student@vidyabharati.edu.in', 'vidyabharati');

    // L1-36 Purchase Request
    const pr = await request(app.getHttpServer())
      .post('/api/v1/procurement/requests')
      .set('Authorization', `Bearer ${teacher.accessToken}`)
      .send({
        departmentName: 'Physics Lab',
        items: [{ name: 'Optical Bench', quantity: 5, unitPriceInr: 2500 }],
      })
      .expect(201);
    expect(pr.body.data.estimatedInr).toBe(12500);

    // L1-37 & L1-38 Atomic Stock + Low-Stock Alert
    const item = await request(app.getHttpServer())
      .post('/api/v1/inventory/items')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({
        sku: `CHALK-${Date.now()}`,
        name: 'Whiteboard Markers',
        category: 'Stationery',
        unit: 'BOX',
        initialQty: 10,
        reorderLevel: 4,
      })
      .expect(201);

    const issueStock = await request(app.getHttpServer())
      .post(`/api/v1/inventory/items/${item.body.data.id}/transactions`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ txType: 'OUT', quantity: 7, reference: 'DEPT-ISSUE-01' })
      .expect(201);
    expect(issueStock.body.data.item.quantityOnHand).toBe(3);
    expect(issueStock.body.data.lowStockTriggered).toBe(true);

    // Prevent negative stock
    await request(app.getHttpServer())
      .post(`/api/v1/inventory/items/${item.body.data.id}/transactions`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ txType: 'OUT', quantity: 10, reference: 'OVERDRAW' })
      .expect(400);

    // L1-39 & L1-40 Maintenance
    const ticket = await request(app.getHttpServer())
      .post('/api/v1/maintenance/tickets')
      .set('Authorization', `Bearer ${teacher.accessToken}`)
      .send({
        title: 'Projector Bulb Fault',
        description: 'Room 104 projector flickering',
        location: 'Block A - Room 104',
        category: 'AV_EQUIPMENT',
        priority: 'HIGH',
      })
      .expect(201);

    const updatedTicket = await request(app.getHttpServer())
      .patch(`/api/v1/maintenance/tickets/${ticket.body.data.id}/status`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({ status: 'RESOLVED' })
      .expect(200);
    expect(updatedTicket.body.data.status).toBe('RESOLVED');

    // L1-41..43 Events + Participation Certificate PDF
    const ev = await request(app.getHttpServer())
      .post('/api/v1/events')
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .send({
        title: 'National Science Exhibition',
        description: 'Inter-school robotics and science fair',
        eventDate: '2026-12-28',
        venue: 'Science Block',
        capacity: 50,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/events/${ev.body.data.id}/register`)
      .set('Authorization', `Bearer ${student.accessToken}`)
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/events/${ev.body.data.id}/reminders/send`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(201);

    // Cannot get participation cert before attendance verified
    await request(app.getHttpServer())
      .get(`/api/v1/events/${ev.body.data.id}/participation-certificate.pdf`)
      .set('Authorization', `Bearer ${student.accessToken}`)
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/api/v1/events/${ev.body.data.id}/attendees/${student.session.userId}`)
      .set('Authorization', `Bearer ${principal.accessToken}`)
      .expect(200);

    const certPdf = await request(app.getHttpServer())
      .get(`/api/v1/events/${ev.body.data.id}/participation-certificate.pdf`)
      .set('Authorization', `Bearer ${student.accessToken}`)
      .expect(200);
    expect(certPdf.body.slice(0, 5).toString()).toBe('%PDF-');
  });
});
