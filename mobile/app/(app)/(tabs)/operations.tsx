import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../../../src/auth/AuthContext';
import { AppCard, StatusBadge } from '../../../src/components/ui/Primitives';
import { useAppTheme } from '../../../src/theme/ThemeProvider';
import { spacing } from '../../../src/theme/tokens';

interface OpLink {
  title: string;
  badge: string;
  summary: string;
  route?: string;
}

const ROLE_MODULES: Record<string, OpLink[]> = {
  SUPER_ADMIN: [
    { title: 'Institution Onboarding & Approval', badge: 'Live', summary: 'Approve or suspend registered schools and colleges.' },
    { title: 'Integration Health & Platform Usage', badge: 'Live', summary: 'Monitor storage, notifications, and connector readiness.' },
  ],
  PRINCIPAL_ADMIN: [
    { title: 'Admissions & Enquiries', badge: 'L1-01..04', summary: 'Capture enquiries, send reminders and enroll students.', route: '/(app)/ops/admissions' },
    { title: 'Student Directory & Updates', badge: 'L1-05..08', summary: 'Class lists, profiles and update approvals.', route: '/(app)/ops/students' },
    { title: 'Daily Attendance & Alerts', badge: 'L1-09..11', summary: 'View daily attendance reports and trigger low-attendance notices.', route: '/(app)/ops/attendance' },
    { title: 'Fee Collection & Pending Dues', badge: 'L1-12..14', summary: 'Invoices, digital receipts and fee payment reminders.', route: '/(app)/ops/finance' },
    { title: 'Certificates & No-Dues', badge: 'L1-15..18', summary: 'Issue Bonafide, Study, Experience and No-Dues certificates.', route: '/(app)/ops/certificates' },
    { title: 'Leave Management', badge: 'L1-23..25', summary: 'Approve student and faculty leave requests.', route: '/(app)/ops/leave' },
    { title: 'Circulars & Announcements', badge: 'L1-19..22', summary: 'Publish circulars, holidays and meeting notices.', route: '/(app)/ops/circulars' },
    { title: 'Daily Administrative Reports', badge: 'L1-44..47', summary: 'Cross-module daily operational digest.', route: '/(app)/ops/admin-reports' },
    { title: 'Library & Inventory', badge: 'L1-26..28, 36..38', summary: 'Library circulation, stock & purchase requests.', route: '/(app)/ops/inventory-procurement' },
    { title: 'Front Office & Events', badge: 'L1-29..32, 41..43', summary: 'Visitor passes, correspondence & campus events.', route: '/(app)/ops/front-office' },
    { title: 'Maintenance Tickets', badge: 'L1-39..40', summary: 'Log and track campus maintenance complaints.', route: '/(app)/ops/maintenance' },
    { title: 'Timetable & Exam Scheduling', badge: 'L2-18..26', summary: 'OR-Tools timetable draft, exam seating and marksheets.', route: '/(app)/ops/timetable-exams' },
    { title: 'Transport Fleet & GPS', badge: 'L3-19..20', summary: 'Live fleet coordinates, geofence alerts and bus routes.', route: '/(app)/ops/transport' },
    { title: 'Grievances & Document Search', badge: 'L2-46..56', summary: 'Confidential grievance tracking & institutional doc search.', route: '/(app)/ops/smart-search' },
  ],
  TEACHER_FACULTY: [
    { title: 'Mark Attendance & Daily Report', badge: 'L1-09..11', summary: 'Submit class attendance and notify parents of absentees.', route: '/(app)/ops/attendance' },
    { title: 'Assigned Students', badge: 'L1-08', summary: 'View authorised student profiles in your classes.', route: '/(app)/ops/students' },
    { title: 'Leave Applications', badge: 'L1-23..25', summary: 'Apply for leave or review student leave requests.', route: '/(app)/ops/leave' },
    { title: 'Circulars & Notices', badge: 'L1-19', summary: 'View and send class circulars.', route: '/(app)/ops/circulars' },
    { title: 'Maintenance Issues', badge: 'L1-39..40', summary: 'Report classroom or lab maintenance issues.', route: '/(app)/ops/maintenance' },
  ],
  STUDENT: [
    { title: 'Attendance Summary', badge: 'L1-09', summary: 'View your attendance history.', route: '/(app)/ops/attendance' },
    { title: 'Fees & Payment Receipts', badge: 'L1-13', summary: 'Check fee dues and receipts.', route: '/(app)/ops/finance' },
    { title: 'Certificates & No-Dues', badge: 'L1-15..18', summary: 'Request Bonafide, Study or No-Dues certificates.', route: '/(app)/ops/certificates' },
    { title: 'Apply for Leave', badge: 'L1-23', summary: 'Submit online leave requests.', route: '/(app)/ops/leave' },
    { title: 'Library & Events', badge: 'L1-26, 41..43', summary: 'Search books and register for campus events.', route: '/(app)/ops/events' },
    { title: 'Grievances', badge: 'L2-46..47', summary: 'Submit and track confidential student grievances.', route: '/(app)/ops/grievances' },
    { title: 'Policy Document Search', badge: 'L2-56', summary: 'Search approved handbooks & circulars.', route: '/(app)/ops/smart-search' },
    { title: 'Circulars & Announcements', badge: 'L1-19', summary: 'Read latest institutional circulars.', route: '/(app)/ops/circulars' },
  ],
  PARENT: [
    { title: 'Child Attendance', badge: 'L1-09..11', summary: 'Track child attendance and absentee alerts.', route: '/(app)/ops/attendance' },
    { title: 'Fees & Authorised Payments', badge: 'L1-12..14', summary: 'View fee balance, pay and download receipts.', route: '/(app)/ops/finance' },
    { title: 'Certificates', badge: 'L1-15..18', summary: 'Request Bonafide or Study certificates.', route: '/(app)/ops/certificates' },
    { title: 'Child Leave Requests', badge: 'L1-23', summary: 'Submit leave request for your child.', route: '/(app)/ops/leave' },
    { title: 'School Bus Tracking', badge: 'L3-19', summary: 'Track only your linked child bus route and live ETA.', route: '/(app)/ops/transport' },
    { title: 'Appointments & Circulars', badge: 'L1-19, 30', summary: 'Read circulars and schedule parent appointments.', route: '/(app)/ops/circulars' },
  ],
  FINANCE_ACCOUNTANT: [
    { title: 'Invoices, Receipts & Reminders', badge: 'L1-12..14', summary: 'Record payments, view pending dues and send reminders.', route: '/(app)/ops/finance' },
    { title: 'Student Fee Directory', badge: 'L1-08', summary: 'Look up student fee profiles.', route: '/(app)/ops/students' },
    { title: 'Daily Collection Summary', badge: 'L1-45', summary: 'View daily administrative finance totals.', route: '/(app)/ops/admin-reports' },
  ],
  HR_ADMIN: [
    { title: 'Employee Directory & Docs', badge: 'L1-33..35', summary: 'Manage employee profiles, leave balances and documents.', route: '/(app)/ops/hr' },
    { title: 'Staff Leave Management', badge: 'L1-24..25', summary: 'Approve or reject faculty/staff leave applications.', route: '/(app)/ops/leave' },
    { title: 'Experience Certificates', badge: 'L1-17', summary: 'Issue employee experience certificates.', route: '/(app)/ops/certificates' },
  ],
  TRANSPORT_MANAGER: [
    { title: 'Live GPS Fleet & Routes', badge: 'L3-19..20', summary: 'Monitor bus locations, geofence ETAs and telemetry.', route: '/(app)/ops/transport' },
    { title: 'Maintenance & Fleet Alerts', badge: 'L1-39..40', summary: 'Log vehicle/campus maintenance tickets.', route: '/(app)/ops/maintenance' },
    { title: 'Circulars & Route Alerts', badge: 'L1-19', summary: 'Broadcast route notifications.', route: '/(app)/ops/circulars' },
  ],
  LIBRARIAN: [
    { title: 'Library Issue, Return & Fines', badge: 'L1-26..28', summary: 'Track book circulation, overdue notices and fines.', route: '/(app)/ops/library' },
    { title: 'No-Dues Clearances', badge: 'L1-18', summary: 'Review student no-dues library clearance requests.', route: '/(app)/ops/certificates' },
    { title: 'Student Directory', badge: 'L1-08', summary: 'Look up authorised student borrowers.', route: '/(app)/ops/students' },
  ],
};

export default function OperationsScreen() {
  const { session } = useAuth();
  const { palette } = useAppTheme();
  const router = useRouter();
  const items = (session && ROLE_MODULES[session.role]) || [];

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={styles.container}
    >
      <Text style={[styles.heading, { color: palette.text }]}>Campus Operations</Text>
      <Text style={[styles.sub, { color: palette.textMuted }]}>
        Tap any operational module enabled for {session?.roleName}
      </Text>
      {items.map((item) => (
        <Pressable
          key={item.title}
          onPress={() => {
            if (item.route) router.push(item.route as never);
          }}
        >
          <AppCard style={{ gap: 6 }}>
            <StatusBadge label={item.badge} tone="info" />
            <Text style={[styles.cardTitle, { color: palette.text }]}>{item.title}</Text>
            <Text style={{ color: palette.textMuted, fontSize: 13 }}>{item.summary}</Text>
          </AppCard>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.lg, gap: spacing.md },
  heading: { fontSize: 22, fontWeight: '800' },
  sub: { fontSize: 13, marginBottom: spacing.xs },
  cardTitle: { fontSize: 16, fontWeight: '700', marginTop: 4 },
});
