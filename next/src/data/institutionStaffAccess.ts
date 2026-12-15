import type { ScreenId } from './models';

export type StaffAccessProfile = 'registrar' | 'head_of_department' | 'examinations_officer' | 'finance_officer' | 'student_affairs_officer';

export const staffAccessProfileLabels: Record<StaffAccessProfile, string> = {
  registrar: 'Academic Registrar',
  head_of_department: 'Head of Department',
  examinations_officer: 'Examinations Officer',
  finance_officer: 'Finance Officer',
  student_affairs_officer: 'Student Affairs Officer',
};

export const staffAccessProfileScreens: Record<StaffAccessProfile, ScreenId[]> = {
  registrar: ['overview', 'students', 'records', 'invitations'],
  head_of_department: ['overview', 'programmes', 'academics', 'lecturers', 'timetable', 'assignment-support', 'assessment-prep'],
  examinations_officer: ['overview', 'assessment-prep'],
  finance_officer: ['finance'],
  student_affairs_officer: ['overview', 'students', 'announcements', 'notifications'],
};

export function getStaffAccessAllowedScreens(profiles: readonly string[]) {
  const allowed = new Set<ScreenId>(['overview']);
  for (const profile of profiles) {
    if (profile in staffAccessProfileScreens) {
      for (const screen of staffAccessProfileScreens[profile as StaffAccessProfile]) allowed.add(screen);
    }
  }
  return allowed;
}
