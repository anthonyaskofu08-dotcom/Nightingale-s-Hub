import { describe, expect, it } from 'vitest';
import { validateTimetableGrid, type TimetableEntry, type TimetablePeriod } from './timetableGrid';

const days = ['Monday', 'Tuesday'];
const periods: TimetablePeriod[] = [
  { start: '08:00', end: '09:00' },
  { start: '09:00', end: '10:00' },
  { start: '10:30', end: '11:30' },
];
const entry = (dayIndex: number, periodIndex: number, span = 1): TimetableEntry => ({
  dayIndex, periodIndex, span, title: 'Adult health nursing', classGroup: 'Year 1', unitOfferingId: 'offering-1',
});

describe('weekly timetable grid validation', () => {
  it('accepts a valid weekly grid with a merged longer session', () => {
    expect(validateTimetableGrid(days, periods, [entry(0, 0, 2), entry(1, 2)])).toBeNull();
  });

  it('rejects overlapping time intervals', () => {
    expect(validateTimetableGrid(days, [
      { start: '08:00', end: '09:30' },
      { start: '09:00', end: '10:00' },
    ], [])).toContain('must be ordered');
  });

  it('rejects overlapping cells on the same day', () => {
    expect(validateTimetableGrid(days, periods, [entry(0, 0, 2), entry(0, 1)])).toContain('cannot overlap');
  });

  it('allows the same time interval on different days', () => {
    expect(validateTimetableGrid(days, periods, [entry(0, 0, 2), entry(1, 0, 2)])).toBeNull();
  });

  it('rejects merged cells that extend beyond the last interval', () => {
    expect(validateTimetableGrid(days, periods, [entry(0, 2, 2)])).toContain('extends beyond');
  });

  it('requires a usable day and a valid time range', () => {
    expect(validateTimetableGrid([''], periods, [])).toContain('named days');
    expect(validateTimetableGrid(days, [{ start: '09:00', end: '09:00' }], [])).toContain('must not overlap');
  });
});
