import { describe, expect, it } from 'vitest';
import { navigation } from '../components/Sidebar';
import { getStaffAccessAllowedScreens } from './institutionStaffAccess';

describe('institution staff access profiles', () => {
  it('keeps receptionist access limited to the student register and activation', () => {
    expect([...getStaffAccessAllowedScreens(['registrar'])]).toEqual([
      'overview',
      'students',
      'academics',
      'records',
      'fee-structure',
      'staff-reports',
    ]);
  });

  it('combines every active appointment without losing permissions from another appointment', () => {
    const allowed = getStaffAccessAllowedScreens(['registrar', 'head_of_department', 'institution_lecturer']);
    expect(allowed.has('students')).toBe(true);
    expect(allowed.has('records')).toBe(true);
    expect(allowed.has('academics')).toBe(true);
    expect(allowed.has('timetable')).toBe(true);
    expect(allowed.has('assessment-prep')).toBe(true);
    expect(allowed.has('student-records')).toBe(true);
    expect(allowed.has('finance')).toBe(false);
  });

  it('gives department heads programme-scoped academic and timetable access', () => {
    const allowed = getStaffAccessAllowedScreens(['head_of_department']);
    expect([...allowed]).toEqual(['overview', 'academics', 'timetable', 'staff-reports']);
    expect(allowed.has('programmes')).toBe(false);
    expect(allowed.has('lecturers')).toBe(false);
    expect(allowed.has('records')).toBe(false);
    expect(allowed.has('invitations')).toBe(false);
    expect(allowed.has('finance')).toBe(false);
    expect(allowed.has('timetable')).toBe(true);
  });

  it('keeps student affairs focused on student visibility and school communications', () => {
    const allowed = getStaffAccessAllowedScreens(['student_affairs_officer']);
    expect(allowed.has('students')).toBe(true);
    expect(allowed.has('announcements')).toBe(true);
    expect(allowed.has('notifications')).toBe(true);
    expect(allowed.has('records')).toBe(false);
    expect(allowed.has('invitations')).toBe(false);
  });

  it('keeps finance delegation in the finance workspace only', () => {
    const allowed = getStaffAccessAllowedScreens(['finance_officer']);
    expect([...allowed]).toEqual(['overview', 'finance', 'fee-structure', 'staff-reports']);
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
    expect([...allowed]).toEqual(['overview', 'hostels', 'staff-reports']);
    expect(allowed.has('students')).toBe(false);
    expect(allowed.has('records')).toBe(false);
    expect(allowed.has('finance')).toBe(false);
  });

  it('does not grant platform administration to any delegated school profile', () => {
    for (const profile of ['registrar', 'head_of_department', 'examinations_officer', 'student_affairs_officer', 'matron']) {
      const allowed = getStaffAccessAllowedScreens([profile]);
      expect(allowed.has('users')).toBe(false);
      expect(allowed.has('institutions')).toBe(false);
      expect(allowed.has('content-management')).toBe(false);
      expect(allowed.has('finance')).toBe(false);
    }
  });

  it('gives every institutional Tutor the shared teaching workspace and read-only student records', () => {
    const allowed = getStaffAccessAllowedScreens(['institution_lecturer']);
    expect(allowed.has('student-records')).toBe(true);
    expect(allowed.has('assessment-prep')).toBe(true);
    expect(allowed.has('staff-reports')).toBe(true);
  });

  it('gives Principals institution-wide read-only oversight destinations', () => {
    const allowed = getStaffAccessAllowedScreens(['principal']);
    expect(allowed.has('results-oversight')).toBe(true);
    expect(allowed.has('finance')).toBe(true);
    expect(allowed.has('fee-structure')).toBe(true);
    expect(allowed.has('staff-reports')).toBe(true);
    expect(allowed.has('students')).toBe(false);
  });

  it('limits fee schedule maintenance to the Accountant while granting the requested read-only appointments', () => {
    const accountant = getStaffAccessAllowedScreens(['finance_officer']);
    const registrar = getStaffAccessAllowedScreens(['registrar']);
    const principal = getStaffAccessAllowedScreens(['principal']);
    const deputy = getStaffAccessAllowedScreens(['deputy_principal']);
    const other = getStaffAccessAllowedScreens(['matron']);
    const expresslyAuthorised = getStaffAccessAllowedScreens(['fee_schedule_viewer']);
    expect(accountant.has('fee-structure')).toBe(true);
    expect(registrar.has('fee-structure')).toBe(true);
    expect(principal.has('fee-structure')).toBe(true);
    expect(deputy.has('fee-structure')).toBe(true);
    expect(other.has('fee-structure')).toBe(false);
    expect(expresslyAuthorised.has('fee-structure')).toBe(true);
    expect(expresslyAuthorised.has('finance')).toBe(false);
  });

  it('shows fee structures to students and finance users but not the School Administrator by default', () => {
    expect(navigation.student.items.some(([screen]) => screen === 'fee-structure')).toBe(true);
    expect(navigation.finance.items.some(([screen]) => screen === 'fee-structure')).toBe(true);
    expect(navigation.admin.items.some(([screen]) => screen === 'fee-structure')).toBe(false);
  });

  it('keeps each full portal menu free of duplicate destinations', () => {
    for (const portal of Object.values(navigation)) {
      const ids = portal.items.map(([screen]) => screen);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});
