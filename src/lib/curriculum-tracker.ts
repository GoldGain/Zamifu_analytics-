export type CoverageState = 'taught' | 'overdue' | 'pending';

export function weekFromTerm(startDate: string, date = new Date()): number {
  const start = new Date(`${startDate}T00:00:00`);
  const current = new Date(date);
  start.setHours(0, 0, 0, 0);
  current.setHours(0, 0, 0, 0);
  const days = Math.floor((current.getTime() - start.getTime()) / 86400000);
  return Math.max(1, Math.floor(days / 7) + 1);
}

export function coverageState(targetWeek: number, dateTaught: string | null | undefined, currentWeek: number): CoverageState {
  if (dateTaught) return 'taught';
  return targetWeek < currentWeek ? 'overdue' : 'pending';
}

export function statusForCoverage(taught: number, expected: number, overdue: number): { label: string; tone: 'green' | 'yellow' | 'red' } {
  const percent = expected ? Math.round((taught / expected) * 100) : 0;
  if (overdue > 0 || percent < 60) return { label: 'Lagging', tone: 'red' };
  if (percent < 85) return { label: 'Slightly Behind', tone: 'yellow' };
  return { label: 'On Track', tone: 'green' };
}

export function percent(taught: number, expected: number): number {
  return expected ? Math.round((taught / expected) * 100) : 0;
}
