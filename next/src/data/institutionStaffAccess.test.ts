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
    expect(allowed.has('lecturers')).toBe(true);
    expect(allowed.has('records')).toBe(true);
    expect(allowed.has('invitations')).toBe(true);
    expect(allowed.has('assignment-support')).toBe(true);
    expect(allowed.has('academics')).toBe(true);
    expect(allowed.has('timetable')).toBe(true);
    expect(allowed.has('assessment-prep')).toBe(true);
    expect(allowed.has('finance')).toBe(false);
    expect(allowed.has('users')).toBe(false);
    expect(allowed.has('institutions')).toBe(false);
  });

  it('keeps student affairs focused on student visibility and school communications', () => {
    const allowed = getStaffAccessAllowedScreens(['student_affairs_officer']);
    expect(allowed.has('students')).toBe(true);
    expect(allowed.has('announcements')).toBe(true);
    expect(allowed.has('notifications')).toBe(true);
    expect(allowed.has('records')).toBe(false);
    expect(allowed.has('invitations')).toBe(false);
  });

  it('limits timetable coordinators to school scheduling', () => {
    expect([...getStaffAccessAllowedScreens(['timetable_coordinator'])]).toEqual(['overview', 'timetable']);
  });

  it('keeps finance delegation in the finance workspace only', () => {
    const allowed = getStaffAccessAllowedScreens(['finance_officer']);
    expect([...allowed]).toEqual(['overview', 'finance']);
    expect(allowed.has('students')).toBe(false);
    expect(allowed.has('records')).toBe(false);
  });

  it("keeps a lecturer’s teaching destinations available when another school duty is assigned", () => {
    const allowed = getStaffAccessAllowedScreens(['head_of_department', 'independent_lecturer']);
    expect(allowed.has('subjects')).toBe(true);
    expect(allowed.has('catalogue')).toBe(true);
    expect(allowed.has('shorts')).toBe(true);
    expect(allowed.has('timetable')).toBe(true);
    expect(allowed.has('hostels')).toBe(false);
  });

  it('limits the matron to hostel operations', () => {
    const allowed = getStaffAccessAllowedScreens(['matron']);
    expect([...allowed]).toEqual(['overview', 'hostels']);
    expect(allowed.has('students')).toBe(false);
    expect(allowed.has('records')).toBe(false);
    expect(allowed.has('finance')).toBe(false);
  });

  it('does not grant platform administration to any delegated school profile', () => {
    for (const profile of ['registrar', 'head_of_department', 'examinations_officer', 'student_affairs_officer', 'matron', 'timetable_coordinator']) {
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
