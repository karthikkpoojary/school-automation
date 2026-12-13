import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { NotificationChannel } from '@prisma/client';
import { IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Min } from 'class-validator';
import { requireInstitutionId } from '../../common/context/tenant.context';
import { AuditService } from '../../platform/audit/audit.module';
import { NotificationService } from '../../platform/notifications/notification.module';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { PERMISSIONS } from '../../platform/rbac/permissions.catalog';
import { RequirePermissions } from '../../platform/rbac/rbac.decorators';

export class CreateBookDto {
  @IsOptional()
  @IsString()
  isbn?: string;

  @IsString()
  @IsNotEmpty()
  title!: string;

  @IsString()
  @IsNotEmpty()
  author!: string;

  @IsString()
  @IsNotEmpty()
  category!: string;

  @IsInt()
  @Min(1)
  totalCopies!: number;
}

export class IssueBookDto {
  @IsUUID()
  bookId!: string;

  @IsOptional()
  @IsUUID()
  studentId?: string;

  @IsOptional()
  @IsUUID()
  employeeId?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  loanDays?: number;
}

@Injectable()
export class LibraryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
  ) {}

  async listBooks(institutionId: string, q?: string) {
    return this.prisma.withTenant(
      (tx) =>
        tx.libraryBook.findMany({
          where: {
            institutionId,
            ...(q
              ? {
                  OR: [
                    { title: { contains: q, mode: 'insensitive' } },
                    { author: { contains: q, mode: 'insensitive' } },
                    { isbn: { contains: q, mode: 'insensitive' } },
                  ],
                }
              : {}),
          },
          orderBy: { title: 'asc' },
          take: 200,
        }),
      institutionId,
    );
  }

  async addBook(institutionId: string, dto: CreateBookDto) {
    return this.prisma.withTenant(
      (tx) =>
        tx.libraryBook.create({
          data: {
            institutionId,
            isbn: dto.isbn,
            title: dto.title,
            author: dto.author,
            category: dto.category,
            totalCopies: dto.totalCopies,
            availableCopies: dto.totalCopies,
          },
        }),
      institutionId,
    );
  }

  async listTransactions(institutionId: string, status?: string) {
    return this.prisma.withTenant(
      (tx) =>
        tx.libraryTransaction.findMany({
          where: { institutionId, ...(status ? { status } : {}) },
          include: {
            book: { select: { title: true, author: true } },
            student: { select: { firstName: true, lastName: true, admissionNumber: true } },
          },
          orderBy: { issuedAt: 'desc' },
          take: 100,
        }),
      institutionId,
    );
  }

  // L1-26: Book Issue Record with atomic availableCopies decrement
  async issueBook(institutionId: string, dto: IssueBookDto) {
    if (!dto.studentId && !dto.employeeId) {
      throw new BadRequestException('Either studentId or employeeId is required');
    }

    return this.prisma.withTenant(async (tx) => {
      const updated = await tx.libraryBook.updateMany({
        where: { id: dto.bookId, institutionId, availableCopies: { gte: 1 } },
        data: { availableCopies: { decrement: 1 } },
      });
      if (updated.count === 0) {
        throw new BadRequestException('Book unavailable or out of stock');
      }

      const dueAt = new Date(Date.now() + (dto.loanDays ?? 14) * 86400 * 1000);
      const txn = await tx.libraryTransaction.create({
        data: {
          institutionId,
          bookId: dto.bookId,
          studentId: dto.studentId,
          employeeId: dto.employeeId,
          dueAt,
          status: 'ISSUED',
        },
      });

      await this.audit.log(
        {
          action: 'LIBRARY_BOOK_ISSUED',
          resourceType: 'LibraryTransaction',
          resourceId: txn.id,
          institutionId,
        },
        tx,
      );

      return txn;
    }, institutionId);
  }

  // L1-26 & L1-28: Return book + deterministic overdue fine calculation (Rs. 10/day default after 0 grace days)
  async returnBook(institutionId: string, transactionId: string, finePerDayPaise = 1000n) {
    return this.prisma.withTenant(async (tx) => {
      const txn = await tx.libraryTransaction.findFirst({
        where: { id: transactionId, institutionId },
      });
      if (!txn) throw new NotFoundException('Library transaction not found');
      if (txn.returnedAt) throw new BadRequestException('Book already returned');

      const returnedAt = new Date();
      const overdueMs = returnedAt.getTime() - txn.dueAt.getTime();
      const overdueDays = overdueMs > 0 ? Math.ceil(overdueMs / (86400 * 1000)) : 0;
      const finePaise = BigInt(overdueDays) * finePerDayPaise;

      const updated = await tx.libraryTransaction.update({
        where: { id: txn.id },
        data: {
          returnedAt,
          finePaise,
          status: 'RETURNED',
        },
      });

      await tx.libraryBook.updateMany({
        where: { id: txn.bookId, institutionId },
        data: { availableCopies: { increment: 1 } },
      });

      await this.audit.log(
        {
          action: 'LIBRARY_BOOK_RETURNED',
          resourceType: 'LibraryTransaction',
          resourceId: txn.id,
          institutionId,
          afterState: { overdueDays, finePaise: finePaise.toString() },
        },
        tx,
      );

      return { ...updated, overdueDays, fineInr: Number(finePaise) / 100 };
    }, institutionId);
  }

  // L1-27: Overdue Book Reminders
  async sendOverdueReminders(institutionId: string) {
    const now = new Date();
    const todayKey = now.toISOString().slice(0, 10);

    return this.prisma.withTenant(async (tx) => {
      const overdueTxns = await tx.libraryTransaction.findMany({
        where: {
          institutionId,
          returnedAt: null,
          dueAt: { lt: now },
        },
        include: {
          book: { select: { title: true } },
          student: { include: { parentLinks: true } },
        },
      });

      let remindersQueued = 0;
      for (const txn of overdueTxns) {
        await tx.libraryTransaction.update({
          where: { id: txn.id },
          data: { status: 'OVERDUE' },
        });

        const recipients = new Set<string>();
        if (txn.student?.userId) recipients.add(txn.student.userId);
        txn.student?.parentLinks.forEach((p) => recipients.add(p.parentUserId));

        for (const recipientId of recipients) {
          await this.notifications.enqueue(
            {
              institutionId,
              recipientId,
              eventType: 'LIBRARY_OVERDUE_REMINDER',
              title: `Overdue Book: ${txn.book.title}`,
              body: `Book due on ${txn.dueAt.toISOString().slice(0, 10)} is overdue. Please return to library.`,
              channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH],
              idempotencyKey: `lib-overdue:${txn.id}:${recipientId}:${todayKey}`,
            },
            tx,
          );
          remindersQueued++;
        }
      }
      return { overdueCount: overdueTxns.length, remindersQueued };
    }, institutionId);
  }
}

@ApiTags('Library (L1-26 to L1-28)')
@ApiBearerAuth()
@Controller('library')
export class LibraryController {
  constructor(private readonly library: LibraryService) {}

  @Get('books')
  @RequirePermissions(PERMISSIONS.LIBRARY_READ)
  listBooks(@Query('q') q?: string) {
    return this.library.listBooks(requireInstitutionId(), q);
  }

  @Post('books')
  @RequirePermissions(PERMISSIONS.LIBRARY_MANAGE)
  addBook(@Body() dto: CreateBookDto) {
    return this.library.addBook(requireInstitutionId(), dto);
  }

  @Get('transactions')
  @RequirePermissions(PERMISSIONS.LIBRARY_READ)
  listTransactions(@Query('status') status?: string) {
    return this.library.listTransactions(requireInstitutionId(), status);
  }

  @Post('transactions/issue')
  @RequirePermissions(PERMISSIONS.LIBRARY_MANAGE)
  @ApiOperation({ summary: 'L1-26: Issue book and update available copies atomically' })
  issueBook(@Body() dto: IssueBookDto) {
    return this.library.issueBook(requireInstitutionId(), dto);
  }

  @Post('transactions/:id/return')
  @RequirePermissions(PERMISSIONS.LIBRARY_MANAGE)
  @ApiOperation({ summary: 'L1-26 & L1-28: Return book and calculate deterministic overdue fine' })
  returnBook(@Param('id') id: string) {
    return this.library.returnBook(requireInstitutionId(), id);
  }

  @Post('overdue-reminders/send')
  @RequirePermissions(PERMISSIONS.LIBRARY_MANAGE)
  @ApiOperation({ summary: 'L1-27: Dispatch overdue book reminders' })
  sendOverdueReminders() {
    return this.library.sendOverdueReminders(requireInstitutionId());
  }
}

@Module({
  controllers: [LibraryController],
  providers: [LibraryService],
  exports: [LibraryService],
})
export class LibraryModule {}
