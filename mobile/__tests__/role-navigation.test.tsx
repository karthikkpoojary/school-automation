import React from 'react';
import { render } from '@testing-library/react-native';
import { ROLE_TAB_CONFIG, getDashboardEndpoint, UserRoleCode } from '../src/auth/role-config';
import { AsyncStateView, KpiMetricTile } from '../src/components/ui/Primitives';
import { ThemeProvider } from '../src/theme/ThemeProvider';

describe('Role-based mobile navigation & UI primitives', () => {
  it('assigns distinct role-scoped tabs and never exposes admin tabs to students or parents', () => {
    const studentTabs = ROLE_TAB_CONFIG.STUDENT.map((t) => t.title);
    const parentTabs = ROLE_TAB_CONFIG.PARENT.map((t) => t.title);
    const superAdminTabs = ROLE_TAB_CONFIG.SUPER_ADMIN.map((t) => t.title);

    expect(studentTabs).not.toContain('Tenants');
    expect(parentTabs).not.toContain('Tenants');
    expect(superAdminTabs).toContain('Platform');
    expect(superAdminTabs).toContain('Tenants');

    const roles: UserRoleCode[] = [
      'SUPER_ADMIN',
      'PRINCIPAL_ADMIN',
      'TEACHER_FACULTY',
      'STUDENT',
      'PARENT',
      'FINANCE_ACCOUNTANT',
      'HR_ADMIN',
      'TRANSPORT_MANAGER',
      'LIBRARIAN',
    ];
    roles.forEach((role) => {
      expect(ROLE_TAB_CONFIG[role].length).toBeGreaterThanOrEqual(4);
      expect(getDashboardEndpoint(role)).toMatch(/^\/dashboards\//);
    });
  });

  it('renders loading, error, empty and KPI states cleanly', async () => {
    const { getByText, rerender } = await render(
      <ThemeProvider>
        <AsyncStateView isLoading={true} isError={false} data={undefined}>
          {() => null}
        </AsyncStateView>
      </ThemeProvider>,
    );
    expect(getByText('Loading live data...')).toBeTruthy();

    await rerender(
      <ThemeProvider>
        <AsyncStateView
          isLoading={false}
          isError={true}
          errorMessage="Network timeout"
          data={undefined}
        >
          {() => null}
        </AsyncStateView>
      </ThemeProvider>,
    );
    expect(getByText('Unable to load')).toBeTruthy();
    expect(getByText('Network timeout')).toBeTruthy();

    await rerender(
      <ThemeProvider>
        <KpiMetricTile label="Active Students" value={420} />
      </ThemeProvider>,
    );
    expect(getByText('Active Students')).toBeTruthy();
    expect(getByText('420')).toBeTruthy();
  });
});
