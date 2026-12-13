import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../../../src/api/client';
import { useAuth } from '../../../src/auth/AuthContext';
import {
  AppButton,
  AppCard,
  AsyncStateView,
  FormField,
  StatusBadge,
} from '../../../src/components/ui/Primitives';
import { useAppTheme } from '../../../src/theme/ThemeProvider';
import { radii, spacing } from '../../../src/theme/tokens';

interface Citation {
  docId: string;
  title: string;
  excerpt: string;
  relevanceScore: number;
}

interface ChatResponse {
  conversationId: string;
  assistantType: string;
  grounded: boolean;
  shouldEscalate: boolean;
  answer: string;
  citations: Citation[];
  createdEnquiryId?: string | null;
}

interface AgentProposeResponse {
  conversationId: string;
  pendingAction: {
    actionKey: string;
    goal: string;
    status: string;
    confirmed: boolean;
  };
}

const ASSISTANTS = ['INSTITUTIONAL', 'ADMISSION', 'STUDENT', 'CAREER', 'HOSTEL'] as const;
const LOCALES = ['en-IN', 'hi-IN', 'kn-IN', 'ta-IN'] as const;

export default function AiChatScreen() {
  const { session } = useAuth();
  const { palette } = useAppTheme();
  const qc = useQueryClient();

  const [assistantType, setAssistantType] = useState<string>('INSTITUTIONAL');
  const [languageCode, setLanguageCode] = useState<string>('en-IN');
  const [question, setQuestion] = useState('');
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [captureLead, setCaptureLead] = useState(false);
  const [enquiryName, setEnquiryName] = useState('');
  const [enquiryPhone, setEnquiryPhone] = useState('');
  const [lastReply, setLastReply] = useState<ChatResponse | null>(null);

  const [agentGoal, setAgentGoal] = useState('');
  const [pendingProposal, setPendingProposal] = useState<AgentProposeResponse | null>(null);
  const [agentNotice, setAgentNotice] = useState<string | null>(null);

  const isAdmin =
    session?.role === 'PRINCIPAL_ADMIN' ||
    session?.role === 'FINANCE_ACCOUNTANT' ||
    session?.role === 'HR_ADMIN';

  const historyQuery = useQuery({
    queryKey: ['ai-conversations'],
    queryFn: () =>
      apiFetch<Array<{ id: string; title: string; assistantType: string; updatedAt: string }>>(
        '/l3/ai/conversations',
      ),
  });

  const chatMutation = useMutation({
    mutationFn: () =>
      apiFetch<ChatResponse>('/l3/ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          conversationId,
          assistantType,
          question,
          languageCode,
          createEnquiryIfRequested: assistantType === 'ADMISSION' && captureLead,
          enquiryName: captureLead ? enquiryName : undefined,
          enquiryPhone: captureLead ? enquiryPhone : undefined,
        }),
      }),
    onSuccess: (res) => {
      setLastReply(res);
      setConversationId(res.conversationId);
      setQuestion('');
      qc.invalidateQueries({ queryKey: ['ai-conversations'] });
    },
  });

  const proposeMutation = useMutation({
    mutationFn: () =>
      apiFetch<AgentProposeResponse>('/l3/ai/agents/propose', {
        method: 'POST',
        body: JSON.stringify({ goal: agentGoal }),
      }),
    onSuccess: (res) => {
      setPendingProposal(res);
      setAgentNotice(null);
      setAgentGoal('');
    },
  });

  const confirmMutation = useMutation({
    mutationFn: (convId: string) =>
      apiFetch<{ status: string; outcomeSummary: string }>(`/l3/ai/agents/proposals/${convId}/confirm`, {
        method: 'POST',
      }),
    onSuccess: (res) => {
      setAgentNotice(res.outcomeSummary);
      setPendingProposal(null);
    },
  });

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={styles.container}
    >
      <Text style={[styles.heading, { color: palette.text }]}>AI Institutional Assistant</Text>
      <Text style={{ color: palette.textMuted, fontSize: 13 }}>
        Grounded answers with source citations. Scoped to {session?.roleName}.
      </Text>

      <View style={styles.chipRow}>
        {ASSISTANTS.map((a) => (
          <Pressable
            key={a}
            onPress={() => setAssistantType(a)}
            style={[
              styles.chip,
              {
                backgroundColor: assistantType === a ? palette.primary : palette.surface,
                borderColor: palette.border,
              },
            ]}
          >
            <Text style={{ color: assistantType === a ? palette.textOnPrimary : palette.text, fontSize: 12, fontWeight: '600' }}>
              {a}
            </Text>
          </Pressable>
        ))}
      </View>

      <View style={styles.chipRow}>
        {LOCALES.map((loc) => (
          <Pressable
            key={loc}
            onPress={() => setLanguageCode(loc)}
            style={[
              styles.chip,
              {
                backgroundColor: languageCode === loc ? palette.accent : palette.surface,
                borderColor: palette.border,
              },
            ]}
          >
            <Text style={{ color: languageCode === loc ? palette.textOnPrimary : palette.text, fontSize: 12 }}>
              {loc}
            </Text>
          </Pressable>
        ))}
      </View>

      <AppCard style={{ gap: spacing.sm }}>
        <FormField
          label="Ask a question"
          value={question}
          onChangeText={setQuestion}
          placeholder="e.g., What is the minimum attendance policy for board exams?"
          multiline
        />

        {assistantType === 'ADMISSION' ? (
          <View style={{ gap: spacing.xs }}>
            <View style={styles.switchRow}>
              <Text style={{ color: palette.text, fontSize: 13 }}>Capture admission enquiry lead</Text>
              <Switch value={captureLead} onValueChange={setCaptureLead} />
            </View>
            {captureLead ? (
              <>
                <FormField label="Prospective Student / Parent Name" value={enquiryName} onChangeText={setEnquiryName} />
                <FormField label="Phone (+91...)" value={enquiryPhone} onChangeText={setEnquiryPhone} />
              </>
            ) : null}
          </View>
        ) : null}

        {chatMutation.isError ? (
          <Text style={{ color: palette.danger, fontSize: 13 }}>
            {chatMutation.error instanceof Error ? chatMutation.error.message : 'Unable to query assistant'}
          </Text>
        ) : null}

        <AppButton
          title="Ask Grounded Assistant"
          onPress={() => chatMutation.mutate()}
          loading={chatMutation.isPending}
          disabled={question.trim().length < 3}
        />
      </AppCard>

      {lastReply ? (
        <AppCard style={{ gap: spacing.sm }}>
          <View style={styles.rowBetween}>
            <StatusBadge
              label={lastReply.grounded ? 'Grounded in Policy' : 'Ungrounded — Staff Escalation'}
              tone={lastReply.grounded ? 'success' : 'warning'}
            />
            {lastReply.createdEnquiryId ? <StatusBadge label="Lead Logged" tone="info" /> : null}
          </View>
          <Text style={{ color: palette.text, fontSize: 14, lineHeight: 20 }}>{lastReply.answer}</Text>
          {lastReply.citations.length > 0 ? (
            <View style={{ gap: 6, marginTop: 4 }}>
              <Text style={{ color: palette.textMuted, fontSize: 12, fontWeight: '700' }}>Verified Sources:</Text>
              {lastReply.citations.map((c) => (
                <View key={c.docId} style={[styles.citationBox, { borderColor: palette.border }]}>
                  <Text style={{ color: palette.text, fontSize: 12, fontWeight: '700' }}>
                    {c.title} ({Math.round(c.relevanceScore * 100)}% match)
                  </Text>
                  <Text style={{ color: palette.textMuted, fontSize: 12 }}>{c.excerpt}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </AppCard>
      ) : null}

      {isAdmin ? (
        <AppCard style={{ gap: spacing.sm }}>
          <StatusBadge label="L3-33 & L3-37 Human-Confirmed Agent" tone="info" />
          <Text style={{ color: palette.text, fontWeight: '700', fontSize: 15 }}>
            Draft Multi-Step Admin Action
          </Text>
          <FormField
            label="Operational Goal (requires confirmation before execution)"
            value={agentGoal}
            onChangeText={setAgentGoal}
            placeholder="e.g., Draft holiday circular for winter camp"
          />
          {proposeMutation.isError ? (
            <Text style={{ color: palette.danger, fontSize: 13 }}>
              {proposeMutation.error instanceof Error ? proposeMutation.error.message : 'Proposal rejected'}
            </Text>
          ) : null}
          <AppButton
            title="Propose Action Plan"
            variant="outline"
            onPress={() => proposeMutation.mutate()}
            loading={proposeMutation.isPending}
            disabled={agentGoal.trim().length < 5}
          />
          {pendingProposal ? (
            <View style={[styles.citationBox, { borderColor: palette.accent, gap: spacing.xs }]}>
              <Text style={{ color: palette.text, fontWeight: '700', fontSize: 13 }}>
                Pending Approval: {pendingProposal.pendingAction.actionKey}
              </Text>
              <Text style={{ color: palette.textMuted, fontSize: 12 }}>{pendingProposal.pendingAction.goal}</Text>
              {session?.role === 'PRINCIPAL_ADMIN' ? (
                <AppButton
                  title="Approve & Execute Proposal"
                  variant="accent"
                  onPress={() => confirmMutation.mutate(pendingProposal.conversationId)}
                  loading={confirmMutation.isPending}
                />
              ) : (
                <Text style={{ color: palette.warning, fontSize: 12 }}>Awaiting Principal final confirmation.</Text>
              )}
            </View>
          ) : null}
          {agentNotice ? <StatusBadge label={agentNotice} tone="success" /> : null}
        </AppCard>
      ) : null}

      <Text style={[styles.subhead, { color: palette.text }]}>Recent Sessions</Text>
      <AsyncStateView
        isLoading={historyQuery.isLoading}
        isError={historyQuery.isError}
        data={historyQuery.data}
        isEmpty={historyQuery.data?.length === 0}
        emptyTitle="No AI conversations yet"
        emptySubtitle="Ask your first institutional question above."
        onRetry={historyQuery.refetch}
      >
        {(rows) => (
          <View style={{ gap: spacing.xs }}>
            {rows.slice(0, 6).map((row) => (
              <AppCard key={row.id} style={{ gap: 4 }}>
                <StatusBadge label={row.assistantType} tone="info" />
                <Text style={{ color: palette.text, fontWeight: '600', fontSize: 13 }}>{row.title}</Text>
              </AppCard>
            ))}
          </View>
        )}
      </AsyncStateView>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.lg, gap: spacing.md },
  heading: { fontSize: 22, fontWeight: '800' },
  subhead: { fontSize: 16, fontWeight: '700', marginTop: 4 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: radii.full, borderWidth: 1 },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  citationBox: { padding: spacing.sm, borderWidth: 1, borderRadius: radii.md, gap: 4 },
});
