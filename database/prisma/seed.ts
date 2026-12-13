import {
  AttendanceStatus,
  InstitutionStatus,
  InstitutionType,
  InvoiceStatus,
  PaymentMode,
  PaymentStatus,
  Prisma,
  PrismaClient,
  RoleCode,
} from '@prisma/client';
import { randomBytes, scryptSync } from 'node:crypto';

const prisma = new PrismaClient();
type DbClient = Prisma.TransactionClient;

function hashPassword(plain: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(plain, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt$16384$8$1$${salt}$${derived}`;
}

const ROLE_DEFS: Array<{ code: RoleCode; name: string }> = [
  { code: RoleCode.PRINCIPAL_ADMIN, name: 'Principal / Institution Admin' },
  { code: RoleCode.TEACHER_FACULTY, name: 'Teacher / Faculty' },
  { code: RoleCode.STUDENT, name: 'Student' },
  { code: RoleCode.PARENT, name: 'Parent / Guardian' },
  { code: RoleCode.FINANCE_ACCOUNTANT, name: 'Accountant / Finance' },
  { code: RoleCode.HR_ADMIN, name: 'HR / Staff Administration' },
  { code: RoleCode.TRANSPORT_MANAGER, name: 'Transport Manager' },
  { code: RoleCode.LIBRARIAN, name: 'Librarian' },
];

async function seedInstitution(
  db: DbClient,
  params: {
    code: string;
    name: string;
    type: InstitutionType;
    board: string;
    city: string;
    state: string;
    emailDomain: string;
    programName: string;
    sectionName: string;
    subjectCode: string;
    subjectName: string;
    studentName: [string, string];
    parentName: string;
    teacherName: [string, string];
    feeAmountPaise: bigint;
    planId: string;
  },
) {
  const existing = await db.institution.findUnique({ where: { code: params.code } });
  if (existing) return existing;

  const inst = await db.institution.create({
    data: {
      code: params.code,
      name: params.name,
      institutionType: params.type,
      boardOrAffiliation: params.board,
      email: `info@${params.emailDomain}`,
      phone: '+918040001000',
      city: params.city,
      state: params.state,
      status: InstitutionStatus.ACTIVE,
      brandingConfig: {
        primaryHex: '#0B1F3A',
        accentHex: '#0D9488',
      },
      featureFlags: {
        allowSelfRegistration: true,
        schoolMode: params.type === InstitutionType.SCHOOL,
        collegeMode: params.type !== InstitutionType.SCHOOL,
        hostelEnabled: params.type !== InstitutionType.SCHOOL,
        placementsEnabled: params.type !== InstitutionType.SCHOOL,
        transportEnabled: true,
        faceRecognitionEnabled: false,
      },
    },
  });

  await db.institutionSubscription.create({
    data: {
      institutionId: inst.id,
      planId: params.planId,
      startsAt: new Date(),
    },
  });

  const campus = await db.campus.create({
    data: {
      institutionId: inst.id,
      code: 'MAIN',
      name: `${params.name} - Main Campus`,
      address: `MG Road, ${params.city}`,
      city: params.city,
      state: params.state,
      pincode: '560001',
      isPrimary: true,
    },
  });

  const rolesMap = new Map<RoleCode, string>();
  for (const r of ROLE_DEFS) {
    const role = await db.role.create({
      data: { institutionId: inst.id, code: r.code, name: r.name, isSystem: true },
    });
    rolesMap.set(r.code, role.id);
  }

  const defaultPass = hashPassword('EduOps@2026!');

  const createStaffUser = async (
    prefix: string,
    fullName: string,
    roleCode: RoleCode,
    empCode?: string,
    empType = 'NON_TEACHING',
    designation = roleCode.toString(),
  ) => {
    const u = await db.user.create({
      data: {
        email: `${prefix}@${params.emailDomain}`,
        fullName,
        passwordHash: defaultPass,
      },
    });
    await db.userMembership.create({
      data: {
        userId: u.id,
        institutionId: inst.id,
        campusId: campus.id,
        roleId: rolesMap.get(roleCode)!,
        isPrimary: true,
      },
    });
    if (empCode) {
      const [firstName, ...rest] = fullName.split(' ');
      return {
        user: u,
        employee: await db.employee.create({
          data: {
            institutionId: inst.id,
            campusId: campus.id,
            userId: u.id,
            employeeCode: empCode,
            firstName,
            lastName: rest.join(' ') || 'Staff',
            designation,
            employeeType: empType,
            joiningDate: new Date('2024-06-01'),
          },
        }),
      };
    }
    return { user: u, employee: null };
  };

  const principal = await createStaffUser(
    'principal',
    `Dr. Ananya Sharma (${params.code})`,
    RoleCode.PRINCIPAL_ADMIN,
    'EMP-001',
    'NON_TEACHING',
    'Principal',
  );
  const teacher = await createStaffUser(
    'teacher',
    `${params.teacherName[0]} ${params.teacherName[1]}`,
    RoleCode.TEACHER_FACULTY,
    'EMP-002',
    'TEACHING',
    'Senior Faculty',
  );
  await createStaffUser(
    'finance',
    'Ramesh Kulkarni',
    RoleCode.FINANCE_ACCOUNTANT,
    'EMP-003',
    'NON_TEACHING',
    'Accounts Officer',
  );
  await createStaffUser(
    'hr',
    'Meera Nair',
    RoleCode.HR_ADMIN,
    'EMP-004',
    'NON_TEACHING',
    'HR Manager',
  );
  await createStaffUser(
    'transport',
    'Suresh Gowda',
    RoleCode.TRANSPORT_MANAGER,
    'EMP-005',
    'NON_TEACHING',
    'Transport Manager',
  );
  await createStaffUser(
    'librarian',
    'Lakshmi Iyer',
    RoleCode.LIBRARIAN,
    'EMP-006',
    'NON_TEACHING',
    'Chief Librarian',
  );

  // Academic Year, Class/Program, Section, Subject
  const ay = await db.academicYear.create({
    data: {
      institutionId: inst.id,
      name: '2026-27',
      startDate: new Date('2026-06-01'),
      endDate: new Date('2027-04-30'),
      isCurrent: true,
    },
  });

  const dept = await db.department.create({
    data: {
      institutionId: inst.id,
      campusId: campus.id,
      code: 'GEN',
      name: params.type === InstitutionType.SCHOOL ? 'High School' : 'Computer Science & Engineering',
    },
  });

  const program = await db.programClass.create({
    data: {
      institutionId: inst.id,
      campusId: campus.id,
      departmentId: dept.id,
      name: params.programName,
      levelType: params.type === InstitutionType.SCHOOL ? 'SCHOOL_GRADE' : 'UG',
    },
  });

  const section = await db.sectionBatch.create({
    data: {
      institutionId: inst.id,
      academicYearId: ay.id,
      programClassId: program.id,
      name: params.sectionName,
      classTeacherId: teacher.employee?.id,
    },
  });

  const subject = await db.subjectCourse.create({
    data: {
      institutionId: inst.id,
      departmentId: dept.id,
      code: params.subjectCode,
      name: params.subjectName,
    },
  });

  if (teacher.employee) {
    await db.classSubjectAllocation.create({
      data: {
        institutionId: inst.id,
        sectionBatchId: section.id,
        subjectCourseId: subject.id,
        facultyEmployeeId: teacher.employee.id,
      },
    });
  }

  // Student + Parent
  const studentUser = await db.user.create({
    data: {
      email: `student@${params.emailDomain}`,
      fullName: `${params.studentName[0]} ${params.studentName[1]}`,
      passwordHash: defaultPass,
    },
  });
  await db.userMembership.create({
    data: {
      userId: studentUser.id,
      institutionId: inst.id,
      campusId: campus.id,
      roleId: rolesMap.get(RoleCode.STUDENT)!,
      isPrimary: true,
    },
  });

  const student = await db.student.create({
    data: {
      institutionId: inst.id,
      campusId: campus.id,
      userId: studentUser.id,
      admissionNumber: `${params.code.toUpperCase()}-2026-001`,
      firstName: params.studentName[0],
      lastName: params.studentName[1],
      dob: new Date('2011-08-15'),
      gender: 'FEMALE',
      currentProgramClassId: program.id,
      currentSectionId: section.id,
      rollNumber: '01',
    },
  });

  const parentUser = await db.user.create({
    data: {
      email: `parent@${params.emailDomain}`,
      fullName: params.parentName,
      passwordHash: defaultPass,
    },
  });
  await db.userMembership.create({
    data: {
      userId: parentUser.id,
      institutionId: inst.id,
      campusId: campus.id,
      roleId: rolesMap.get(RoleCode.PARENT)!,
      isPrimary: true,
    },
  });
  await db.studentParentLink.create({
    data: {
      institutionId: inst.id,
      studentId: student.id,
      parentUserId: parentUser.id,
      relationship: 'MOTHER',
      isPrimaryContact: true,
    },
  });

  // Sample live attendance, fee invoice, payment, library book, vehicle & circular
  const attSession = await db.attendanceSession.create({
    data: {
      institutionId: inst.id,
      attendanceDate: new Date(),
      sectionBatchId: section.id,
      markedByUserId: teacher.user.id,
    },
  });
  await db.attendanceRecord.create({
    data: {
      institutionId: inst.id,
      sessionId: attSession.id,
      studentId: student.id,
      status: AttendanceStatus.PRESENT,
    },
  });

  const invoice = await db.feeInvoice.create({
    data: {
      institutionId: inst.id,
      studentId: student.id,
      invoiceNo: `${params.code.toUpperCase()}-INV-001`,
      title: 'Academic Term 1 Tuition Fee',
      amountPaise: params.feeAmountPaise,
      paidPaise: params.feeAmountPaise / 2n,
      dueDate: new Date('2026-12-31'),
      status: InvoiceStatus.PARTIALLY_PAID,
    },
  });

  await db.paymentTransaction.create({
    data: {
      institutionId: inst.id,
      studentId: student.id,
      invoiceId: invoice.id,
      receiptNumber: `${params.code.toUpperCase()}-RCPT-001`,
      amountPaise: params.feeAmountPaise / 2n,
      paymentMode: PaymentMode.UPI_MANUAL,
      idempotencyKey: `seed-${params.code}-pmt-1`,
      status: PaymentStatus.CAPTURED,
      reconciled: true,
      paidAt: new Date(),
    },
  });

  await db.circular.create({
    data: {
      institutionId: inst.id,
      title: `Welcome to ${params.name} Digital Campus`,
      body: 'Academic calendar, fee schedules and exam updates are now available on the mobile app.',
      audienceRoles: ['STUDENT', 'PARENT', 'TEACHER_FACULTY'],
      publishedById: principal.user.id,
      publishedAt: new Date(),
    },
  });

  await db.libraryBook.create({
    data: {
      institutionId: inst.id,
      isbn: '978-0134685991',
      title: params.type === InstitutionType.SCHOOL ? 'NCERT Mathematics Exemplar' : 'Designing Data-Intensive Applications',
      author: params.type === InstitutionType.SCHOOL ? 'NCERT Editorial' : 'Martin Kleppmann',
      category: 'Academics',
      totalCopies: 10,
      availableCopies: 9,
    },
  });

  const vehicle = await db.vehicle.create({
    data: {
      institutionId: inst.id,
      registrationNo: params.type === InstitutionType.SCHOOL ? 'KA-01-ED-1010' : 'KA-01-CL-2020',
      capacity: 40,
      driverName: 'Manjunath K',
      driverPhone: '+919900112233',
    },
  });

  const route = await db.transportRoute.create({
    data: {
      institutionId: inst.id,
      vehicleId: vehicle.id,
      routeName: 'Route 1 — Indiranagar Express',
      stops: [{ name: 'Indiranagar Metro', eta: '07:45' }, { name: 'Campus Gate', eta: '08:15' }],
    },
  });

  await db.studentTransportAssignment.create({
    data: {
      institutionId: inst.id,
      studentId: student.id,
      routeId: route.id,
      stopName: 'Indiranagar Metro',
    },
  });

  return inst;
}

async function main() {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'true', true)`;

    const plan = await tx.subscriptionPlan.upsert({
      where: { code: 'ENTERPRISE_COMPLETE' },
      update: {},
      create: {
        code: 'ENTERPRISE_COMPLETE',
        name: 'Complete Campus (L1 + L2 + L3)',
        maxStudents: 10000,
        maxStaff: 1000,
        aiMonthlyQuota: 100000,
        enabledLevels: ['L1', 'L2', 'L3'],
        priceMonthlyInr: 25000,
      },
    });

    // Super Admin platform user
    const superEmail = 'superadmin@eduops.in';
    let superUser = await tx.user.findUnique({ where: { email: superEmail } });
    if (!superUser) {
      let superRole = await tx.role.findFirst({
        where: { institutionId: null, code: RoleCode.SUPER_ADMIN },
      });
      if (!superRole) {
        superRole = await tx.role.create({
          data: {
            institutionId: null,
            code: RoleCode.SUPER_ADMIN,
            name: 'Platform Super Administrator',
            isSystem: true,
          },
        });
      }
      superUser = await tx.user.create({
        data: {
          email: superEmail,
          fullName: 'Platform Super Admin',
          passwordHash: hashPassword('SuperEduOps@2026!'),
        },
      });
      await tx.userMembership.create({
        data: {
          userId: superUser.id,
          institutionId: null,
          roleId: superRole.id,
          isPrimary: true,
        },
      });
    }

    // Tenant 1: School
    await seedInstitution(tx, {
      code: 'vidyabharati',
      name: 'Vidya Bharati Public School',
      type: InstitutionType.SCHOOL,
      board: 'CBSE',
      city: 'Bengaluru',
      state: 'Karnataka',
      emailDomain: 'vidyabharati.edu.in',
      programName: 'Grade 10',
      sectionName: 'A',
      subjectCode: 'MATH-10',
      subjectName: 'Mathematics',
      studentName: ['Aaradhya', 'Menon'],
      parentName: 'Priya Menon',
      teacherName: ['Arvind', 'Desai'],
      feeAmountPaise: 4500000n,
      planId: plan.id,
    });

    // Tenant 2: College
    await seedInstitution(tx, {
      code: 'navodaya-eng',
      name: 'Navodaya Institute of Engineering & Technology',
      type: InstitutionType.COLLEGE,
      board: 'VTU / AICTE',
      city: 'Mysuru',
      state: 'Karnataka',
      emailDomain: 'navodaya.edu.in',
      programName: 'B.Tech CSE - Sem 5',
      sectionName: 'CSE-A',
      subjectCode: 'CS501',
      subjectName: 'Database Management Systems',
      studentName: ['Rohan', 'Verma'],
      parentName: 'Sunita Verma',
      teacherName: ['Prof. Deepa', 'Krishnan'],
      feeAmountPaise: 9500000n,
      planId: plan.id,
    });
  }, { maxWait: 10000, timeout: 60000 });

  console.log('Seeded Super Admin + 2 isolated institutions (Vidya Bharati School & Navodaya College).');
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
