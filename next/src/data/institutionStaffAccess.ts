import type { ScreenId } from './models';

export type StaffAccessProfile = 'registrar' | 'head_of_department' | 'examinations_officer' | 'finance_officer' | 'student_affairs_officer' | 'matron' | 'timetable_coordinator' | 'independent_lecturer' | 'institution_lecturer';

export const staffAccessProfileLabels: Record<StaffAccessProfile, string> = {
  registrar: 'Academic Registrar',
  head_of_department: 'Head of Department',
  examinations_officer: 'Examinations Officer',
  finance_officer: 'Finance Officer',
  student_affairs_officer: 'Student Affairs Officer',
  matron: 'Matron / Hostel Warden',
  timetable_coordinator: 'Timetable Coordinator',
  independent_lecturer: 'Independent Lecturer',
  institution_lecturer: 'Lecturer / Tutor',
};

export const staffAccessProfileScreens: Record<StaffAccessProfile, ScreenId[]> = {
  registrar: ['overview', 'students', 'records', 'invitations'],
  head_of_department: ['overview', 'programmes', 'academics', 'lecturers', 'assessment-prep', 'assignment-support', 'timetable', 'records', 'invitations'],
  examinations_officer: ['overview', 'assessment-prep', 'records', 'timetable'],
  finance_officer: ['finance'],
  student_affairs_officer: ['overview', 'students', 'announcements', 'notifications'],
  matron: ['overview', 'hostels'],
  timetable_coordinator: ['overview', 'timetable'],
  independent_lecturer: ['overview', 'subjects', 'timetable', 'catalogue', 'assignment-support', 'shorts', 'profile'],
  institution_lecturer: ['overview', 'subjects', 'timetable', 'catalogue', 'assignment-support', 'shorts', 'profile'],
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
