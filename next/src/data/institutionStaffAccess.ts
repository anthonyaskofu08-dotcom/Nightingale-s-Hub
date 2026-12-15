import type { ScreenId } from './models';

export type StaffAccessProfile = 'registrar' | 'head_of_department' | 'examinations_officer';

export const staffAccessProfileScreens: Record<StaffAccessProfile, ScreenId[]> = {
  registrar: ['overview', 'students', 'records', 'invitations', 'profile'],
  head_of_department: ['overview', 'programmes', 'academics', 'lecturers', 'timetable', 'assessment-prep', 'profile'],
  examinations_officer: ['overview', 'assessment-prep', 'records', 'profile'],
};

export function getStaffAccessAllowedScreens(profiles: readonly string[]) {
  const allowed = new Set<ScreenId>(['overview', 'profile']);
  for (const profile of profiles) {
    if (profile in staffAccessProfileScreens) {
      for (const screen of staffAccessProfileScreens[profile as StaffAccessProfile]) allowed.add(screen);
    }
  }
  return allowed;
}
