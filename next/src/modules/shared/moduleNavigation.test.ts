import { describe, expect, it } from 'vitest';
import { navigation } from '../../components/Sidebar';
import type { ScreenId } from '../../data/models';
import { hasModuleWorkspace } from './ModuleWorkspace';

const existingScreens = new Set<ScreenId>([
  'overview', 'catalogue', 'learning', 'saved', 'materials', 'workspace',
  'activity', 'profile', 'assignments', 'subjects', 'resources', 'upload',
  'students-activity', 'programmes', 'students', 'lecturers', 'codes',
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

  it('keeps lecturer destinations direct and removes overlapping resource/history links', () => {
    expect(navigation.lecturer.items.map(([screen]) => screen)).toEqual([
      'overview',
      'subjects',
      'catalogue',
      'assignment-support',
      'assessment-prep',
      'timetable',
      'students-activity',
      'shorts',
      'announcements',
      'notifications',
      'profile',
    ]);
  });

  it('keeps institution administration focused on school operations and people access', () => {
    expect(navigation.admin.items.map(([screen]) => screen)).toEqual([
      'overview',
      'profile',
      'programmes',
      'academics',
      'assessment-prep',
      'assignment-support',
      'students',
      'lecturers',
      'records',
      'invitations',
      'timetable',
      'finance',
      'announcements',
      'notifications',
    ]);
  });

  it('keeps the agreed nine student destinations and study materials accessible', () => {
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
      'subscription',
    ]);

    expect(hasModuleWorkspace('materials')).toBe(true);
  });
});
