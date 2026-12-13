import React from 'react';
import { render } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AiHubScreen from '../app/(app)/(tabs)/ai-hub';
import VoiceAssistantScreen from '../app/(app)/ai/voice';
import { ThemeProvider } from '../src/theme/ThemeProvider';

const mockUseAuth = jest.fn();

jest.mock('../src/auth/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));

describe('Phase 5 Level 3 AI mobile screens', () => {
  it('hides staff analytics and OCR audit cards from students while showing AI Hub cards to principals', async () => {
    mockUseAuth.mockReturnValue({
      session: { role: 'STUDENT', roleName: 'Student', institutionName: 'Vidya Bharati' },
    });
    const studentView = await render(
      <ThemeProvider>
        <AiHubScreen />
      </ThemeProvider>,
    );
    expect(studentView.getByText('Institutional & Admission Assistant')).toBeTruthy();
    expect(studentView.queryByText('Predictive Support & Cashflow')).toBeNull();
    expect(studentView.queryByText('Document Verification & NAAC Audit')).toBeNull();

    mockUseAuth.mockReturnValue({
      session: { role: 'PRINCIPAL_ADMIN', roleName: 'Principal', institutionName: 'Vidya Bharati' },
    });
    const principalView = await render(
      <ThemeProvider>
        <AiHubScreen />
      </ThemeProvider>,
    );
    expect(principalView.getByText('Predictive Support & Cashflow')).toBeTruthy();
    expect(principalView.getByText('Document Verification & NAAC Audit')).toBeTruthy();
  });

  it('displays explicit AI disclosure and consent toggle on Voice Helpdesk screen', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = await render(
      <QueryClientProvider client={qc}>
        <ThemeProvider>
          <VoiceAssistantScreen />
        </ThemeProvider>
      </QueryClientProvider>,
    );
    expect(view.getByText('Mandatory AI Disclosure & Recording Control')).toBeTruthy();
    expect(view.getByText('Caller Consent Granted')).toBeTruthy();
    expect(view.getByText('hi-IN')).toBeTruthy();
  });
});
