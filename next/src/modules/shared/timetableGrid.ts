export type TimetablePeriod = { start: string; end: string };
export type TimetableEntry = {
  dayIndex: number;
  periodIndex: number;
  span: number;
  title: string;
  classGroup: string;
  unitOfferingId: string | null;
};

const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function validateTimetableGrid(
  days: readonly string[],
  periods: readonly TimetablePeriod[],
  entries: readonly TimetableEntry[],
): string | null {
  if (days.length < 1 || days.length > 7 || days.some((day) => !day.trim() || day.length > 24)) {
    return 'A timetable needs between one and seven named days.';
  }
  if (periods.length < 1 || periods.length > 16) return 'A timetable needs between one and sixteen time intervals.';
  let previousEnd = -1;
  for (const period of periods) {
    if (!TIME_PATTERN.test(period.start) || !TIME_PATTERN.test(period.end)) return 'Enter valid start and end times.';
    const start = Number(period.start.slice(0, 2)) * 60 + Number(period.start.slice(3));
    const end = Number(period.end.slice(0, 2)) * 60 + Number(period.end.slice(3));
    if (end <= start || start < previousEnd) return 'Time intervals must be ordered and must not overlap.';
    previousEnd = end;
  }
  const occupied = new Set<string>();
  for (const entry of entries) {
    if (!Number.isInteger(entry.dayIndex) || !Number.isInteger(entry.periodIndex) ||
      !Number.isInteger(entry.span) || entry.dayIndex < 0 || entry.dayIndex >= days.length ||
      entry.periodIndex < 0 || entry.span < 1 || entry.periodIndex + entry.span > periods.length) {
      return 'A timetable cell extends beyond the grid.';
    }
    for (let index = entry.periodIndex; index < entry.periodIndex + entry.span; index += 1) {
      const key = entry.dayIndex + ':' + index;
      if (occupied.has(key)) return 'Timetable cells on the same day cannot overlap.';
      occupied.add(key);
    }
  }
  return null;
}
