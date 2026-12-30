import { describe, expect, it } from 'vitest';
import { navigation } from '../../components/Sidebar';
import type { ScreenId } from '../../data/models';
import { hasModuleWorkspace } from './ModuleWorkspace';

const existingScreens = new Set<ScreenId>([
  'overview', 'catalogue', 'learning', 'saved', 'materials', 'workspace',
  'activity', 'profile', 'assignments', 'subjects', 'resources', 'upload',
  'students-activity', 'student-records', 'programmes', 'students', 'lecturers', 'codes',
  'academics', 'records', 'invitations', 'registrations', 'catalogue-admin',
  'content-management', 'recovery-cases', 'users', 'institutions',
  'platform-analytics',
]);

describe('portal navigation', () => {
  it('maps every visible navigation item to an implemented screen or an explicit module skeleton', () => {
    const screens = Object.values(navigation).flatMap((portal) =>
      portal.items.map(([screen]) => screen),
    );

    const missing = screens.filter(
      (screen) => !existingScreens.has(screen) && !hasModuleWorkspace(screen),
    );

    expect(missing).toEqual([]);
  });

  it('keeps lecturer destinations direct and includes teaching materials', () => {
    expect(navigation.lecturer.items.map(([screen]) => screen)).toEqual([
      'overview',
      'subjects',
      'students-activity',
      'student-records',
      'assessment-prep',
      'timetable',
      'catalogue',
      'resources',
      'assignment-support',
      'shorts',
      'subscription',
      'staff-reports',
      'profile',
    ]);
    expect(navigation.lecturer.items.some(([screen]) => screen === 'resources')).toBe(true);
  });

  it('keeps institution administration focused on school operations and people access', () => {
    expect(navigation.admin.items.map(([screen]) => screen)).toEqual([
      'overview',
      'results-oversight',
      'staff-reports',
      'programmes',
      'academics',
      'students',
      'lecturers',
      'assessment-prep',
      'assignment-support',
      'timetable',
      'hostels',
      'finance',
      'records',
      'invitations',
      'profile',
    ]);
  });

  it('provides institution operations and governance workspaces without expanding the main sidebar', () => {
    expect(hasModuleWorkspace('academic-years')).toBe(true);
    expect(hasModuleWorkspace('intakes')).toBe(true);
    expect(hasModuleWorkspace('institution-analytics')).toBe(true);
    expect(hasModuleWorkspace('audit-log')).toBe(true);
    expect(hasModuleWorkspace('system-activity')).toBe(true);
    expect(hasModuleWorkspace('support')).toBe(true);
    expect(hasModuleWorkspace('resource-review')).toBe(true);
    expect(hasModuleWorkspace('moderation')).toBe(true);
    expect(hasModuleWorkspace('publications-admin')).toBe(true);
  });

  it('keeps the agreed student destinations and study materials accessible', () => {
    const studentScreens = navigation.student.items.map(([screen]) => screen);

    expect(studentScreens).toEqual([
      'overview',
      'catalogue',
      'shorts',
      'exams',
      'research',
      'progress',
      'materials',
      'timetable',
      'fee-structure',
      'subscription',
    ]);

    expect(hasModuleWorkspace('materials')).toBe(true);
  });
});
