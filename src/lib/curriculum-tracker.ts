export type CoverageState = 'taught' | 'overdue' | 'pending';

export type TermWindow = {
  startDate: string;
  endDate?: string | null;
};

function dateOnly(value: string | Date | null | undefined): Date {
  if (value instanceof Date) {
    if (!Number.isNaN(value.getTime())) return new Date(Date.UTC(value.getFullYear(), value.getMonth(), value.getDate()));
    return new Date(Date.UTC(1970, 0, 1));
  }
  const [year, month, day] = String(value || '').slice(0, 10).split('-').map(Number);
  if (!year || !month || !day || month < 1 || month > 12 || day < 1 || day > 31) return new Date(Date.UTC(1970, 0, 1));
  return new Date(Date.UTC(year, month - 1, day));
}

/** Returns the school calendar week, never less than week 1. */
export function weekFromTerm(startDate: string | null | undefined, asOf: string | Date = new Date()): number {
  if (!startDate) return 1;
  const start = dateOnly(startDate);
  const current = dateOnly(asOf);
  const days = Math.floor((current.getTime() - start.getTime()) / 86400000);
  return Math.max(1, Math.floor(days / 7) + 1);
}

export function weeksInTerm(term: TermWindow): number {
  if (!term?.startDate || !term.endDate) return 13;
  return Math.max(1, weekFromTerm(term.startDate, term.endDate));
}

export function currentTermWeek(term: TermWindow, asOf: string | Date = new Date()): number {
  return Math.min(weeksInTerm(term), weekFromTerm(term.startDate, asOf));
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '';
  return dateOnly(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export function coverageState(targetWeek: number, dateTaught: string | null | undefined, currentWeek: number): CoverageState {
  if (dateTaught) return 'taught';
  return targetWeek < currentWeek ? 'overdue' : 'pending';
}

export function overdueWeeks(targetWeek: number, currentWeek: number): number {
  return Math.max(0, currentWeek - targetWeek);
}

export function statusForCoverage(taught: number, expected: number, overdue: number): { label: string; tone: 'green' | 'yellow' | 'red' } {
  const completion = percent(taught, expected);
  if (overdue > 0) return { label: 'Needs attention', tone: 'red' };
  if (completion < 60) return { label: 'Behind schedule', tone: 'red' };
  if (completion < 85) return { label: 'Slightly behind', tone: 'yellow' };
  return { label: 'On track', tone: 'green' };
}

export function percent(taught: number, expected: number): number {
  return expected ? Math.min(100, Math.round((taught / expected) * 100)) : 0;
}
