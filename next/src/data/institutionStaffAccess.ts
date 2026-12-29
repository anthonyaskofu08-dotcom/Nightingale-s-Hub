import type { ScreenId } from './models';

export type StaffAccessProfile =
  | 'registrar' | 'head_of_department' | 'examinations_officer' | 'finance_officer'
  | 'student_affairs_officer' | 'matron' | 'timetable_coordinator'
  | 'principal' | 'deputy_principal' | 'clinical_instructor' | 'clinical_placement_coordinator'
  | 'skills_lab_instructor' | 'research_coordinator' | 'quality_assurance_officer' | 'ict_technician'
  | 'librarian' | 'procurement_officer' | 'human_resources_officer' | 'secretary' | 'stores_officer'
  | 'maintenance_officer' | 'security_officer' | 'groundskeeper' | 'driver'
  | 'independent_lecturer' | 'institution_lecturer';

export const staffAccessProfileLabels: Record<StaffAccessProfile, string> = {
  registrar: 'Registrar / Receptionist',
  head_of_department: 'Head of Department',
  examinations_officer: 'Examinations Officer',
  finance_officer: 'Accountant',
  student_affairs_officer: 'Student Affairs Officer',
  matron: 'Matron',
  timetable_coordinator: 'Timetable Coordinator',
  principal: 'Principal',
  deputy_principal: 'Deputy Principal',
  clinical_instructor: 'Clinical Instructor',
  clinical_placement_coordinator: 'Clinical Placement Coordinator',
  skills_lab_instructor: 'Skills Laboratory Instructor',
  research_coordinator: 'Research Coordinator',
  quality_assurance_officer: 'Quality Assurance Officer',
  ict_technician: 'ICT Technician',
  librarian: 'Librarian',
  procurement_officer: 'Procurement Officer',
  human_resources_officer: 'Human Resource Officer',
  secretary: 'Secretary',
  stores_officer: 'Stores Officer',
  maintenance_officer: 'Maintenance Officer',
  security_officer: 'Security Officer',
  groundskeeper: 'Groundskeeper',
  driver: 'Driver',
  independent_lecturer: 'Independent Lecturer',
  institution_lecturer: 'Tutor',
};

export const staffAccessProfileScreens: Record<StaffAccessProfile, ScreenId[]> = {
  registrar: ['overview', 'students', 'records', 'staff-reports'],
  head_of_department: ['overview', 'programmes', 'academics', 'lecturers', 'assessment-prep', 'assignment-support', 'timetable', 'records', 'invitations', 'staff-reports'],
  examinations_officer: ['overview', 'assessment-prep', 'records', 'timetable', 'staff-reports'],
  finance_officer: ['finance', 'staff-reports'],
  student_affairs_officer: ['overview', 'students', 'announcements', 'notifications', 'staff-reports'],
  matron: ['overview', 'hostels', 'staff-reports'],
  timetable_coordinator: ['overview', 'timetable', 'staff-reports'],
  principal: ['overview', 'results-oversight', 'finance', 'staff-reports'],
  deputy_principal: ['overview', 'results-oversight', 'staff-reports'],
  clinical_instructor: ['overview', 'subjects', 'timetable', 'staff-reports'],
  clinical_placement_coordinator: ['overview', 'staff-reports'],
  skills_lab_instructor: ['overview', 'subjects', 'staff-reports'],
  research_coordinator: ['overview', 'staff-reports'],
  quality_assurance_officer: ['overview', 'staff-reports'],
  ict_technician: ['overview', 'staff-reports'],
  librarian: ['overview', 'staff-reports'],
  procurement_officer: ['overview', 'staff-reports'],
  human_resources_officer: ['overview', 'staff-reports'],
  secretary: ['overview', 'staff-reports'],
  stores_officer: ['overview', 'staff-reports'],
  maintenance_officer: ['overview', 'staff-reports'],
  security_officer: ['overview', 'staff-reports'],
  groundskeeper: ['overview', 'staff-reports'],
  driver: ['overview', 'staff-reports'],
  independent_lecturer: ['overview', 'subjects', 'timetable', 'catalogue', 'assignment-support', 'shorts', 'profile'],
  institution_lecturer: ['overview', 'subjects', 'students-activity', 'student-records', 'timetable', 'catalogue', 'resources', 'assignment-support', 'shorts', 'subscription', 'profile', 'staff-reports'],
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
