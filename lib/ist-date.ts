/**
 * IST (Asia/Kolkata, UTC+05:30) date utilities enforcing official Dellivery constraints:
 * - Re-attempt dates must be today through 3 days ahead in IST.
 * - Sundays are strictly prohibited for re-attempts.
 */

const IST_OFFSET_MS = 5.5 * 3600_000;

export function getTodayIstDate(nowMs = Date.now()): string {
  const ist = new Date(nowMs + IST_OFFSET_MS);
  return ist.toISOString().slice(0, 10);
}

export function addDaysIst(baseIstDate: string, days: number): string {
  const d = new Date(`${baseIstDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function getIstDayOfWeek(isoDate: string): number {
  const d = new Date(`${isoDate}T12:00:00Z`);
  return d.getUTCDay(); // 0 = Sunday
}

export function isSundayIst(isoDate: string): boolean {
  return getIstDayOfWeek(isoDate) === 0;
}

export interface RescheduleDateValidation {
  valid: boolean;
  reason?: 'PAST_DATE' | 'TOO_FAR' | 'SUNDAY' | 'INVALID_FORMAT';
  message?: string;
  minDate: string;
  maxDate: string;
  suggestedDate?: string;
}

export function findNextValidDateIst(fromDate: string, baseTodayIst: string): string {
  let candidate = fromDate < baseTodayIst ? baseTodayIst : fromDate;
  const maxDate = addDaysIst(baseTodayIst, 3);
  while (candidate <= maxDate) {
    if (!isSundayIst(candidate)) return candidate;
    candidate = addDaysIst(candidate, 1);
  }
  // Fallback to previous valid day within window
  candidate = maxDate;
  while (candidate >= baseTodayIst) {
    if (!isSundayIst(candidate)) return candidate;
    candidate = addDaysIst(candidate, -1);
  }
  return baseTodayIst;
}

export function validateRescheduleDateIst(isoDate: string, todayIst = getTodayIstDate()): RescheduleDateValidation {
  const minDate = todayIst;
  const maxDate = addDaysIst(todayIst, 3);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    return {
      valid: false,
      reason: 'INVALID_FORMAT',
      message: 'Date must be in YYYY-MM-DD format.',
      minDate,
      maxDate,
      suggestedDate: findNextValidDateIst(todayIst, todayIst),
    };
  }

  if (isoDate < minDate) {
    return {
      valid: false,
      reason: 'PAST_DATE',
      message: `Date ${isoDate} is in the past (IST today is ${todayIst}).`,
      minDate,
      maxDate,
      suggestedDate: findNextValidDateIst(todayIst, todayIst),
    };
  }

  if (isoDate > maxDate) {
    return {
      valid: false,
      reason: 'TOO_FAR',
      message: `Date ${isoDate} is beyond the 3-day window (${minDate} to ${maxDate} IST).`,
      minDate,
      maxDate,
      suggestedDate: findNextValidDateIst(maxDate, todayIst),
    };
  }

  if (isSundayIst(isoDate)) {
    return {
      valid: false,
      reason: 'SUNDAY',
      message: `Sunday deliveries are not available (${isoDate} is a Sunday).`,
      minDate,
      maxDate,
      suggestedDate: findNextValidDateIst(addDaysIst(isoDate, 1), todayIst),
    };
  }

  return { valid: true, minDate, maxDate };
}
