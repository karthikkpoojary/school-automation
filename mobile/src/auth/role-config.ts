export type UserRoleCode =
  | 'SUPER_ADMIN'
  | 'PRINCIPAL_ADMIN'
  | 'TEACHER_FACULTY'
  | 'STUDENT'
  | 'PARENT'
  | 'FINANCE_ACCOUNTANT'
  | 'HR_ADMIN'
  | 'TRANSPORT_MANAGER'
  | 'LIBRARIAN';

export type TabRouteName = 'home' | 'operations' | 'workflows' | 'ai-hub' | 'more';

export interface RoleTabDescriptor {
  route: TabRouteName;
  title: string;
  icon: string;
}

export const ROLE_TAB_CONFIG: Record<UserRoleCode, RoleTabDescriptor[]> = {
  SUPER_ADMIN: [
    { route: 'home', title: 'Platform', icon: 'shield-checkmark' },
    { route: 'operations', title: 'Tenants', icon: 'business' },
    { route: 'workflows', title: 'Approvals', icon: 'git-pull-request' },
    { route: 'more', title: 'Admin', icon: 'settings' },
  ],
  PRINCIPAL_ADMIN: [
    { route: 'home', title: 'Overview', icon: 'stats-chart' },
    { route: 'operations', title: 'Campus', icon: 'school' },
    { route: 'workflows', title: 'Approvals', icon: 'checkmark-done-circle' },
    { route: 'ai-hub', title: 'AI Hub', icon: 'sparkles' },
    { route: 'more', title: 'More', icon: 'grid' },
  ],
  TEACHER_FACULTY: [
    { route: 'home', title: 'Classes', icon: 'book' },
    { route: 'operations', title: 'Attendance', icon: 'checkbox' },
    { route: 'workflows', title: 'Leave', icon: 'calendar' },
    { route: 'ai-hub', title: 'Assistant', icon: 'sparkles' },
    { route: 'more', title: 'More', icon: 'menu' },
  ],
  STUDENT: [
    { route: 'home', title: 'Home', icon: 'home' },
    { route: 'operations', title: 'Academics', icon: 'library' },
    { route: 'workflows', title: 'Requests', icon: 'document-text' },
    { route: 'ai-hub', title: 'AI Tutor', icon: 'sparkles' },
    { route: 'more', title: 'More', icon: 'person-circle' },
  ],
  PARENT: [
    { route: 'home', title: 'Child', icon: 'people' },
    { route: 'operations', title: 'Fees & Bus', icon: 'card' },
    { route: 'workflows', title: 'Leave & Appt', icon: 'calendar' },
    { route: 'ai-hub', title: 'Help AI', icon: 'chatbubble-ellipses' },
    { route: 'more', title: 'More', icon: 'menu' },
  ],
  FINANCE_ACCOUNTANT: [
    { route: 'home', title: 'Finance', icon: 'cash' },
    { route: 'operations', title: 'Receipts', icon: 'receipt' },
    { route: 'workflows', title: 'Refunds', icon: 'checkmark-circle' },
    { route: 'ai-hub', title: 'Forecast AI', icon: 'analytics' },
    { route: 'more', title: 'More', icon: 'menu' },
  ],
  HR_ADMIN: [
    { route: 'home', title: 'HR', icon: 'people-circle' },
    { route: 'operations', title: 'Staff', icon: 'id-card' },
    { route: 'workflows', title: 'Leaves', icon: 'briefcase' },
    { route: 'ai-hub', title: 'Recruit AI', icon: 'sparkles' },
    { route: 'more', title: 'More', icon: 'menu' },
  ],
  TRANSPORT_MANAGER: [
    { route: 'home', title: 'Fleet', icon: 'bus' },
    { route: 'operations', title: 'Routes', icon: 'map' },
    { route: 'workflows', title: 'Tickets', icon: 'construct' },
    { route: 'ai-hub', title: 'Route Opt', icon: 'navigate' },
    { route: 'more', title: 'More', icon: 'menu' },
  ],
  LIBRARIAN: [
    { route: 'home', title: 'Library', icon: 'library' },
    { route: 'operations', title: 'Issue/Scan', icon: 'barcode' },
    { route: 'workflows', title: 'Clearances', icon: 'checkmark-done' },
    { route: 'ai-hub', title: 'Recommend', icon: 'sparkles' },
    { route: 'more', title: 'More', icon: 'menu' },
  ],
};

export function getDashboardEndpoint(role: UserRoleCode): string {
  const map: Record<UserRoleCode, string> = {
    SUPER_ADMIN: '/dashboards/super-admin',
    PRINCIPAL_ADMIN: '/dashboards/principal',
    TEACHER_FACULTY: '/dashboards/teacher',
    STUDENT: '/dashboards/student',
    PARENT: '/dashboards/parent',
    FINANCE_ACCOUNTANT: '/dashboards/finance',
    HR_ADMIN: '/dashboards/hr',
    TRANSPORT_MANAGER: '/dashboards/transport',
    LIBRARIAN: '/dashboards/library',
  };
  return map[role];
}
