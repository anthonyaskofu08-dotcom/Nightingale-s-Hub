import { describe, expect, it } from 'vitest';
import { navigation } from '../components/Sidebar';
import { getStaffAccessAllowedScreens } from './institutionStaffAccess';

describe('institution staff access profiles', () => {
  it('keeps registrar access focused on student records and account setup', () => {
    expect([...getStaffAccessAllowedScreens(['registrar'])]).toEqual([
      'overview',
      'students',
      'records',
      'invitations',
    ]);
  });

  it('limits department heads to academic and teaching operations', () => {
    const allowed = getStaffAccessAllowedScreens(['head_of_department']);
    expect(allowed.has('programmes')).toBe(true);
    expect(allowed.has('academics')).toBe(true);
    expect(allowed.has('lecturers')).toBe(true);
    expect(allowed.has('timetable')).toBe(true);
    expect(allowed.has('assessment-prep')).toBe(true);
    expect(allowed.has('assignment-support')).toBe(true);
    expect(allowed.has('finance')).toBe(false);
    expect(allowed.has('users')).toBe(false);
    expect(allowed.has('institutions')).toBe(false);
  });

  it('does not grant platform administration to any delegated school profile', () => {
    for (const profile of ['registrar', 'head_of_department', 'examinations_officer', 'finance_officer', 'student_affairs_officer']) {
      const allowed = getStaffAccessAllowedScreens([profile]);
      expect(allowed.has('users')).toBe(false);
      expect(allowed.has('institutions')).toBe(false);
      expect(allowed.has('content-management')).toBe(false);
      expect(allowed.has('finance')).toBe(false);
    }
  });

  it('keeps each full portal menu free of duplicate destinations', () => {
    for (const portal of Object.values(navigation)) {
      const ids = portal.items.map(([screen]) => screen);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});
