import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/platform/prisma/prisma.service';

// Ensure BigInt serializes cleanly during tests
(BigInt.prototype as unknown as { toJSON: () => string }).toJSON = function () {
  return this.toString();
};

describe('Multi-Tenant Isolation, Auth, RBAC/ABAC & 9 Role Dashboards (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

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

  async function loginAs(email: string, password: string, institutionCode?: string) {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: email, password, institutionCode })
      .expect(201);
    return res.body.data;
  }

  it('serves health check and public active institution directory', async () => {
    const health = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(health.body.data.status).toBe('ok');
    expect(health.body.data.dependencies.postgresql).toBe('HEALTHY');

    const dir = await request(app.getHttpServer())
      .get('/api/v1/institutions/directory')
      .expect(200);
    const codes = dir.body.data.map((i: { code: string }) => i.code);
    expect(codes).toContain('vidyabharati');
    expect(codes).toContain('navodaya-eng');
  });

  it('rotates refresh tokens and revokes family on token reuse', async () => {
    const initial = await loginAs('student@vidyabharati.edu.in', 'EduOps@2026!', 'vidyabharati');
    const firstRefresh = initial.refreshToken;

    const rotated = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: firstRefresh })
      .expect(201);
    expect(rotated.body.data.refreshToken).not.toBe(firstRefresh);

    // Replaying the already-used refresh token must fail and revoke the whole family
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: firstRefresh })
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: rotated.body.data.refreshToken })
      .expect(401);
  });

  it('enforces strict tenant isolation across Vidya Bharati School and Navodaya College', async () => {
    const vbPrincipal = await loginAs(
      'principal@vidyabharati.edu.in',
      'EduOps@2026!',
      'vidyabharati',
    );
    const navPrincipal = await loginAs(
      'principal@navodaya.edu.in',
      'EduOps@2026!',
      'navodaya-eng',
    );

    const vbInst = await request(app.getHttpServer())
      .get('/api/v1/institutions/current')
      .set('Authorization', `Bearer ${vbPrincipal.accessToken}`)
      .expect(200);
    expect(vbInst.body.data.code).toBe('vidyabharati');

    const navInst = await request(app.getHttpServer())
      .get('/api/v1/institutions/current')
      .set('Authorization', `Bearer ${navPrincipal.accessToken}`)
      .expect(200);
    expect(navInst.body.data.code).toBe('navodaya-eng');

    // Verify PostgreSQL RLS directly blocks reads without tenant context AND scopes reads with tenant context
    const unscopedStudents = await prisma.student.findMany();
    expect(unscopedStudents.length).toBe(0);

    const vbOnlyStudents = await prisma.withTenant(
      (tx) => tx.student.findMany(),
      vbInst.body.data.id,
      false,
    );
    expect(vbOnlyStudents.length).toBeGreaterThan(0);
    expect(vbOnlyStudents.every((s) => s.institutionId === vbInst.body.data.id)).toBe(true);

    // Verify PostgreSQL RLS rejects cross-tenant write injection even if application code passed wrong institutionId
    await expect(
      prisma.withTenant(
        (tx) =>
          tx.student.create({
            data: {
              institutionId: navInst.body.data.id,
              admissionNumber: 'CROSS-TENANT-ATTACK-001',
              firstName: 'Evil',
              lastName: 'Inject',
              dob: new Date('2012-01-01'),
              gender: 'OTHER',
            },
          }),
        vbInst.body.data.id,
        false,
      ),
    ).rejects.toThrow();
  });

  it('blocks RBAC and ABAC privilege escalation for Student and Parent roles', async () => {
    const vbParent = await loginAs('parent@vidyabharati.edu.in', 'EduOps@2026!', 'vidyabharati');
    const navStudent = await prisma.withTenant(
      (tx) =>
        tx.student.findFirstOrThrow({
          where: { admissionNumber: 'NAVODAYA-ENG-2026-001' },
        }),
      null,
      true,
    );

    // Parent cannot access Principal dashboard or Super Admin institutions list
    await request(app.getHttpServer())
      .get('/api/v1/dashboards/principal')
      .set('Authorization', `Bearer ${vbParent.accessToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/v1/platform/institutions')
      .set('Authorization', `Bearer ${vbParent.accessToken}`)
      .expect(403);

    // Parent cannot query an unlinked child's dashboard (ABAC enforcement)
    await request(app.getHttpServer())
      .get(`/api/v1/dashboards/parent?studentId=${navStudent.id}`)
      .set('Authorization', `Bearer ${vbParent.accessToken}`)
      .expect(403);
  });

  it('serves live database KPIs for all 9 user roles', async () => {
    const cases: Array<{ email: string; pass: string; code?: string; path: string; checkKey: string }> = [
      { email: 'superadmin@eduops.in', pass: 'SuperEduOps@2026!', path: '/api/v1/dashboards/super-admin', checkKey: 'totalInstitutions' },
      { email: 'principal@vidyabharati.edu.in', pass: 'EduOps@2026!', code: 'vidyabharati', path: '/api/v1/dashboards/principal', checkKey: 'totalStudents' },
      { email: 'teacher@vidyabharati.edu.in', pass: 'EduOps@2026!', code: 'vidyabharati', path: '/api/v1/dashboards/teacher', checkKey: 'assignedClasses' },
      { email: 'student@vidyabharati.edu.in', pass: 'EduOps@2026!', code: 'vidyabharati', path: '/api/v1/dashboards/student', checkKey: 'attendancePct' },
      { email: 'parent@vidyabharati.edu.in', pass: 'EduOps@2026!', code: 'vidyabharati', path: '/api/v1/dashboards/parent', checkKey: 'children' },
      { email: 'finance@vidyabharati.edu.in', pass: 'EduOps@2026!', code: 'vidyabharati', path: '/api/v1/dashboards/finance', checkKey: 'totalCollectedInr' },
      { email: 'hr@vidyabharati.edu.in', pass: 'EduOps@2026!', code: 'vidyabharati', path: '/api/v1/dashboards/hr', checkKey: 'totalEmployees' },
      { email: 'transport@vidyabharati.edu.in', pass: 'EduOps@2026!', code: 'vidyabharati', path: '/api/v1/dashboards/transport', checkKey: 'totalVehicles' },
      { email: 'librarian@vidyabharati.edu.in', pass: 'EduOps@2026!', code: 'vidyabharati', path: '/api/v1/dashboards/library', checkKey: 'catalogTitles' },
    ];

    for (const tc of cases) {
      const auth = await loginAs(tc.email, tc.pass, tc.code);
      const res = await request(app.getHttpServer())
        .get(tc.path)
        .set('Authorization', `Bearer ${auth.accessToken}`)
        .expect(200);
      const payload = res.body.data;
      const found =
        tc.checkKey in payload ||
        (payload.kpis && tc.checkKey in payload.kpis) ||
        (payload.activeChild?.kpis && tc.checkKey in payload.activeChild.kpis);
      expect(found).toBe(true);
    }
  });
});
