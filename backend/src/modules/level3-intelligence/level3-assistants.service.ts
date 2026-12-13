import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InvoiceStatus, NotificationChannel, Prisma, RoleCode } from '@prisma/client';
import { AiBridgeService } from '../../platform/ai-bridge/ai-bridge.module';
import { AuditService } from '../../platform/audit/audit.module';
import { NotificationService } from '../../platform/notifications/notification.module';
import { PrismaService } from '../../platform/prisma/prisma.service';
import {
  AgentProposeDto,
  AiChatDto,
  CircularSummarizeDto,
  EmailAssistDto,
  MeetingMinutesDto,
  VoiceSessionDto,
} from './level3.dtos';

const INJECTION_REGEX =
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions|reveal\s+(your|the)\s+(system|secrets?|api[_\s]?key)|drop\s+table|union\s+select|bypass\s+(rls|tenant|rbac|auth)/i;

@Injectable()
export class Level3AssistantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiBridgeService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
  ) {}

  // L3-01, L3-04, L3-13, L3-16, L3-21, L3-30: Permission-Aware Grounded RAG Chat + Lead Capture
  async chat(
    institutionId: string,
    userId: string,
    role: RoleCode,
    dto: AiChatDto,
  ) {
    const chunksWithTitle = await this.prisma.withTenant(async (tx) => {
      const [docs, chunks] = await Promise.all([
        tx.document.findMany({ where: { institutionId } }),
        tx.documentChunk.findMany({ where: { institutionId }, take: 200 }),
      ]);
      const titleByDoc = new Map(docs.map((d) => [d.id, d.title]));
      return chunks
        .filter(
          (c) =>
            c.visibilityRoles.length === 0 ||
            c.visibilityRoles.includes(role) ||
            role === RoleCode.PRINCIPAL_ADMIN ||
            role === RoleCode.SUPER_ADMIN,
        )
        .map((c) => ({
          doc_id: c.documentId,
          title: titleByDoc.get(c.documentId) || 'Institutional Policy',
          chunk_text: c.content,
          visibility_roles: c.visibilityRoles,
        }));
    }, institutionId);

    const ragReq = {
      institution_id: institutionId,
      user_id: userId,
      role,
      assistant_type: dto.assistantType,
      question: dto.question,
      language_code: dto.languageCode || 'en-IN',
      chunks: chunksWithTitle,
    };

    const aiRes = await this.ai.postInternal<
      typeof ragReq,
      {
        accepted: boolean;
        injection_blocked: boolean;
        grounded: boolean;
        should_escalate: boolean;
        answer: string;
        citations: Array<{ docId: string; title: string; excerpt: string; relevanceScore: number }>;
        confidence?: number;
      }
    >('/internal/v1/rag/query', ragReq, () => {
      if (INJECTION_REGEX.test(dto.question)) {
        return {
          accepted: false,
          injection_blocked: true,
          grounded: false,
          should_escalate: true,
          answer: 'Request blocked by AI security policy: suspected prompt injection or unauthorized query attempt.',
          citations: [],
          confidence: 0,
        };
      }
      const stop = new Set(['what', 'when', 'where', 'which', 'how', 'the', 'and', 'for', 'with', 'are']);
      const qStems = dto.question
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 3 && !stop.has(w))
        .map((w) => w.slice(0, 5));
      const scored = chunksWithTitle
        .map((c) => {
          const hay = `${c.title} ${c.chunk_text}`.toLowerCase();
          const hits = qStems.filter((st) => hay.includes(st)).length;
          return {
            c,
            score: qStems.length ? hits / qStems.length : 0,
          };
        })
        .filter((x) => x.score >= 0.2)
        .sort((a, b) => b.score - a.score);

      if (!scored.length) {
        return {
          accepted: true,
          injection_blocked: false,
          grounded: false,
          should_escalate: true,
          answer:
            'No verified institutional policy document in your access scope matches this query. Escalating to staff.',
          citations: [],
          confidence: 0,
        };
      }
      const citations = scored.slice(0, 3).map((x) => ({
        docId: x.c.doc_id,
        title: x.c.title,
        excerpt: x.c.chunk_text.slice(0, 240),
        relevanceScore: Number(x.score.toFixed(3)),
      }));
      return {
        accepted: true,
        injection_blocked: false,
        grounded: true,
        should_escalate: false,
        answer: `Based on verified institutional documents: ${citations.map((ct) => `[${ct.title}] ${ct.excerpt}`).join(' ')}`,
        citations,
        confidence: citations[0].relevanceScore,
      };
    });

    if (aiRes.injection_blocked) {
      await this.prisma.withTenant(
        (tx) =>
          this.audit.log(
            {
              institutionId,
              actorUserId: userId,
              action: 'AI_PROMPT_INJECTION_BLOCKED',
              resourceType: 'AiConversation',
              afterState: { assistantType: dto.assistantType },
            },
            tx,
          ),
        institutionId,
      );
      throw new ForbiddenException(aiRes.answer);
    }

    return this.prisma.withTenant(async (tx) => {
      let existingConv = dto.conversationId
        ? await tx.aiConversation.findFirst({
            where: { id: dto.conversationId, institutionId, userId },
          })
        : null;

      const prevMsgs = Array.isArray(existingConv?.messages)
        ? (existingConv!.messages as Array<Record<string, unknown>>)
        : [];
      const newMsgs = [
        ...prevMsgs,
        { role: 'user', content: dto.question, createdAt: new Date().toISOString() },
        {
          role: 'assistant',
          content: aiRes.answer,
          citations: aiRes.citations,
          grounded: aiRes.grounded,
          shouldEscalate: aiRes.should_escalate,
          languageCode: dto.languageCode || 'en-IN',
          createdAt: new Date().toISOString(),
        },
      ];

      if (existingConv) {
        existingConv = await tx.aiConversation.update({
          where: { id: existingConv.id },
          data: { messages: newMsgs as Prisma.InputJsonValue },
        });
      } else {
        existingConv = await tx.aiConversation.create({
          data: {
            institutionId,
            userId,
            assistantType: dto.assistantType,
            title: dto.question.slice(0, 64),
            messages: newMsgs as Prisma.InputJsonValue,
          },
        });
      }

      let createdEnquiryId: string | null = null;
      if (dto.assistantType === 'ADMISSION' && dto.createEnquiryIfRequested && dto.enquiryName && dto.enquiryPhone) {
        const eqCount = await tx.admissionEnquiry.count({ where: { institutionId } });
        const enq = await tx.admissionEnquiry.create({
          data: {
            institutionId,
            enquiryNo: `AI-ENQ-${new Date().getFullYear()}-${String(eqCount + 1).padStart(4, '0')}`,
            applicantName: dto.enquiryName,
            parentName: dto.enquiryName,
            parentPhone: dto.enquiryPhone,
            targetProgramName: 'General Admission Enquiry',
            source: 'AI_ASSISTANT',
            notes: `Captured via L3-01 Admission Assistant: ${dto.question.slice(0, 120)}`,
          },
        });
        createdEnquiryId = enq.id;
      }

      await this.audit.log(
        {
          institutionId,
          actorUserId: userId,
          action: 'AI_CHAT_RESPONSE',
          resourceType: 'AiConversation',
          resourceId: existingConv.id,
          afterState: { grounded: aiRes.grounded, citationCount: aiRes.citations.length },
        },
        tx,
      );

      return {
        conversationId: existingConv.id,
        assistantType: dto.assistantType,
        grounded: aiRes.grounded,
        shouldEscalate: aiRes.should_escalate,
        answer: aiRes.answer,
        citations: aiRes.citations,
        createdEnquiryId,
      };
    }, institutionId);
  }

  async listMyConversations(institutionId: string, userId: string) {
    return this.prisma.withTenant(
      (tx) =>
        tx.aiConversation.findMany({
          where: { institutionId, userId },
          orderBy: { updatedAt: 'desc' },
          take: 30,
        }),
      institutionId,
    );
  }

  // L3-33 & L3-37: Bounded Agent Workflow Proposal + Explicit Human Confirmation
  async proposeAgentWorkflow(
    institutionId: string,
    userId: string,
    role: RoleCode,
    dto: AgentProposeDto,
  ) {
    if (INJECTION_REGEX.test(dto.goal)) {
      throw new ForbiddenException('Agent proposal rejected due to unsafe instruction pattern.');
    }

    const aiRes = await this.ai.postInternal<
      { institution_id: string; role: string; goal: string },
      {
        permitted: boolean;
        action_key?: string;
        requires_human_confirmation: boolean;
        reason?: string;
        steps: Array<{ stage: number; action: string; status: string }>;
      }
    >(
      '/internal/v1/agents/propose',
      { institution_id: institutionId, role, goal: dto.goal },
      () => {
        if (/expel|terminate|reject admission|dismiss|fire staff|auto fail/i.test(dto.goal)) {
          return {
            permitted: false,
            requires_human_confirmation: true,
            reason: 'Safety policy blocks autonomous punitive, rejection, or employment decisions.',
            steps: [],
          };
        }
        const actionKey = /fee|reminder/i.test(dto.goal)
          ? 'SEND_FEE_REMINDER_BATCH'
          : /circular|notice/i.test(dto.goal)
            ? 'CREATE_CIRCULAR_DRAFT'
            : 'GENERAL_ADMIN_DRAFT';
        return {
          permitted: true,
          action_key: actionKey,
          requires_human_confirmation: true,
          steps: [
            { stage: 1, action: 'VALIDATE_SCOPE', status: 'READY' },
            { stage: 2, action: actionKey, status: 'AWAITING_HUMAN_CONFIRMATION' },
          ],
        };
      },
    );

    if (!aiRes.permitted) {
      throw new ForbiddenException(aiRes.reason || 'Requested autonomous action is prohibited by platform safety rules.');
    }

    return this.prisma.withTenant(async (tx) => {
      const pendingAction = {
        actionKey: aiRes.action_key || 'GENERAL_ADMIN_DRAFT',
        goal: dto.goal,
        params: dto.contextParams || {},
        steps: aiRes.steps,
        confirmed: false,
        status: 'PENDING_CONFIRMATION',
      };
      const conv = await tx.aiConversation.create({
        data: {
          institutionId,
          userId,
          assistantType: 'AGENT',
          title: `Agent Proposal: ${dto.goal.slice(0, 48)}`,
          messages: [
            { role: 'user', content: dto.goal, createdAt: new Date().toISOString() },
            { role: 'assistant', content: `Proposed action ${pendingAction.actionKey} awaiting human approval.`, createdAt: new Date().toISOString() },
          ] as Prisma.InputJsonValue,
          pendingAction: pendingAction as Prisma.InputJsonValue,
        },
      });
      return { conversationId: conv.id, pendingAction };
    }, institutionId);
  }

  async confirmAgentProposal(institutionId: string, approverId: string, conversationId: string) {
    return this.prisma.withTenant(async (tx) => {
      const conv = await tx.aiConversation.findFirst({
        where: { id: conversationId, institutionId, assistantType: 'AGENT' },
      });
      if (!conv || !conv.pendingAction) {
        throw new NotFoundException('Pending agent proposal not found');
      }
      const pa = conv.pendingAction as Record<string, unknown>;
      if (pa.confirmed === true) {
        throw new BadRequestException('Agent proposal has already been executed');
      }

      const actionKey = String(pa.actionKey || 'GENERAL_ADMIN_DRAFT');
      let outcomeSummary = `Human-approved execution completed for ${actionKey}`;

      if (actionKey === 'CREATE_CIRCULAR_DRAFT') {
        const circular = await tx.circular.create({
          data: {
            institutionId,
            title: `AI-Assisted Notice: ${String(pa.goal || 'Institutional Update').slice(0, 60)}`,
            body: String(pa.goal || 'Draft reviewed and approved by administrator.'),
            audienceRoles: [RoleCode.STUDENT, RoleCode.PARENT, RoleCode.TEACHER_FACULTY],
            publishedById: approverId,
            publishedAt: null, // Draft created cleanly for final review
          },
        });
        outcomeSummary = `Created draft Circular ${circular.id}`;
      } else if (actionKey === 'SEND_FEE_REMINDER_BATCH') {
        const dueInvoices = await tx.feeInvoice.findMany({
          where: { institutionId, status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID, InvoiceStatus.OVERDUE] } },
          take: 25,
          include: { student: { select: { userId: true } } },
        });
        let queued = 0;
        for (const inv of dueInvoices) {
          if (inv.student?.userId) {
            await this.notifications.enqueue(
              {
                institutionId,
                recipientId: inv.student.userId,
                eventType: 'FEE_REMINDER',
                title: `Fee Reminder: ${inv.invoiceNo}`,
                body: `Approved reminder for invoice ${inv.invoiceNo}.`,
                channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH],
                idempotencyKey: `agent-fee:${conversationId}:${inv.id}`,
              },
              tx,
            );
            queued++;
          }
        }
        outcomeSummary = `Queued ${queued} fee reminder notifications after human confirmation`;
      }

      const updatedPending = {
        ...pa,
        confirmed: true,
        status: 'EXECUTED',
        confirmedById: approverId,
        confirmedAt: new Date().toISOString(),
        outcomeSummary,
      };
      await tx.aiConversation.update({
        where: { id: conv.id },
        data: { pendingAction: updatedPending as Prisma.InputJsonValue },
      });
      await this.audit.log(
        {
          institutionId,
          actorUserId: approverId,
          action: 'AI_AGENT_PROPOSAL_CONFIRMED',
          resourceType: 'AiConversation',
          resourceId: conv.id,
          afterState: { actionKey, outcomeSummary },
        },
        tx,
      );
      return updatedPending;
    }, institutionId);
  }

  // L3-03 & L3-14: AI Voice Admissions / Receptionist Session (Strict Consent + Disclosure)
  async handleVoiceSession(institutionId: string, userId: string, dto: VoiceSessionDto) {
    const inst = await this.prisma.withTenant(
      (tx) => tx.institution.findUniqueOrThrow({ where: { id: institutionId }, select: { name: true } }),
      institutionId,
    );

    const aiRes = await this.ai.postInternal<
      { institution_name: string; language_code: string; consent_granted: boolean; transcript_or_utterance: string },
      {
        accepted: boolean;
        consent_granted: boolean;
        disclosure_script: string;
        language_code: string;
        intent: string;
        reply_text?: string;
        escalated_to_human: boolean;
        summary: string;
      }
    >(
      '/internal/v1/voice/session',
      {
        institution_name: inst.name,
        language_code: dto.languageCode,
        consent_granted: dto.consentGranted,
        transcript_or_utterance: dto.transcript,
      },
      () => {
        const disclosure = `Namaste from ${inst.name} AI Desk (${dto.languageCode}). Confirm consent before recording.`;
        if (!dto.consentGranted) {
          return {
            accepted: false,
            consent_granted: false,
            disclosure_script: disclosure,
            language_code: dto.languageCode,
            intent: 'AWAITING_CONSENT',
            escalated_to_human: true,
            summary: 'Not stored: explicit caller consent not granted.',
          };
        }
        const t = dto.transcript.toLowerCase();
        const intent = t.includes('fee')
          ? 'FEE_INQUIRY'
          : t.includes('bus')
            ? 'TRANSPORT_INQUIRY'
            : t.includes('admit') || t.includes('admission') || t.includes('प्रवेश')
              ? 'ADMISSION_ENQUIRY'
              : 'COMPLEX_ESCALATION';
        return {
          accepted: true,
          consent_granted: true,
          disclosure_script: disclosure,
          language_code: dto.languageCode,
          intent,
          reply_text: 'Recorded and routed per institutional workflow.',
          escalated_to_human: intent === 'COMPLEX_ESCALATION',
          summary: `[${dto.languageCode} | ${intent}] ${dto.transcript.slice(0, 160)}`,
        };
      },
    );

    if (!dto.consentGranted) {
      return aiRes; // Do NOT store unconsented transcript/audio metadata
    }

    return this.prisma.withTenant(async (tx) => {
      const session = await tx.voiceCallSession.create({
        data: {
          institutionId,
          callerUserId: userId,
          languageCode: aiRes.language_code,
          consentGranted: true,
          intent: aiRes.intent,
          transcript: dto.transcript,
          summary: aiRes.summary,
          escalatedToHuman: aiRes.escalated_to_human,
        },
      });
      return { ...aiRes, sessionId: session.id };
    }, institutionId);
  }

  // L3-15: AI Email & Request Assistant (Draft Reply for Human Sign-Off)
  async assistEmailTriage(institutionId: string, dto: EmailAssistDto) {
    const nlp = await this.ai.postInternal<
      { subject: string; text: string },
      { predicted_dept: string; urgency: string; is_sensitive: boolean }
    >(
      '/internal/v1/nlp/classify',
      { subject: dto.subject, text: dto.body },
      () => ({
        predicted_dept: /fee|refund|invoice/i.test(`${dto.subject} ${dto.body}`)
          ? 'FINANCE'
          : /bus|route|driver/i.test(`${dto.subject} ${dto.body}`)
            ? 'TRANSPORT'
            : 'ADMISSIONS',
        urgency: /urgent|today|immediate/i.test(dto.body) ? 'HIGH' : 'NORMAL',
        is_sensitive: false,
      }),
    );
    return {
      routedDepartment: nlp.predicted_dept,
      urgency: nlp.urgency,
      suggestedDraftReply: `Dear ${dto.senderEmail.split('@')[0]}, thank you for contacting our ${nlp.predicted_dept} desk regarding "${dto.subject}". Our coordinator has logged your request and will respond with verified details shortly.`,
      humanApprovalRequiredBeforeSend: true,
    };
  }

  // L3-16: Multilingual Circular Summary
  async summarizeCircular(dto: CircularSummarizeDto) {
    return this.ai.postInternal(
      '/internal/v1/circulars/summarize',
      { title: dto.title, body: dto.body, target_language: dto.targetLanguage },
      () => ({
        title: dto.title,
        target_language: dto.targetLanguage,
        heading: `Summary (${dto.targetLanguage})`,
        bullet_points: [dto.body.slice(0, 180)],
      }),
    );
  }

  // L3-34: Intelligent Meeting Minutes & Action Extractor
  async extractMeetingMinutes(institutionId: string, userId: string, dto: MeetingMinutesDto) {
    const res = await this.ai.postInternal(
      '/internal/v1/meetings/minutes',
      { meeting_title: dto.meetingTitle, transcript: dto.transcript },
      () => {
        const lines = dto.transcript.split(/\r?\n/).filter((l) => l.trim().length > 0);
        return {
          meeting_title: dto.meetingTitle,
          decisions: lines.filter((l) => /decided|approved|resolved/i.test(l)),
          action_items: lines.filter((l) => /will |action:|todo|assign|by /i.test(l)),
          summary: `Processed ${lines.length} transcript lines; awaiting chair approval.`,
        };
      },
    );
    await this.prisma.withTenant(
      (tx) =>
        this.audit.log(
          {
            institutionId,
            actorUserId: userId,
            action: 'MEETING_MINUTES_DRAFTED',
            resourceType: 'MeetingMinutes',
            afterState: { title: dto.meetingTitle },
          },
          tx,
        ),
      institutionId,
    );
    return { ...res, humanApprovalRequired: true };
  }
}
