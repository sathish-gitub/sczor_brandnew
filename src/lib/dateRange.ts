/**
 * IST calendar date ranges as inclusive "YYYY-MM-DD" strings, which is what the
 * report APIs take as `startDate`/`endDate`. Safe to import from client code.
 */

import { addDaysToDateString, istMonthBounds, istWeekBounds, istYearBounds, toISTDateString, todayISTDateString } from "@/lib/time";

export type DateRangePreset = "today" | "week" | "month" | "lastMonth" | "year";

export type DateStrRange = { fromStr: string; toStr: string };

export type DateStrRangeResult = ({ ok: true } & DateStrRange) | { ok: false; error: string };

/**
 * The IST range for a preset. Current periods run from their first day up to
 * today (weeks start on Monday); "lastMonth" is the whole previous month.
 */
export function getISTPresetRange(preset: DateRangePreset, todayStr: string = todayISTDateString()): DateStrRange {
  switch (preset) {
    case "today":
      return { fromStr: todayStr, toStr: todayStr };
    case "week":
      return { fromStr: toISTDateString(istWeekBounds(todayStr).start), toStr: todayStr };
    case "month":
      return { fromStr: toISTDateString(istMonthBounds(todayStr).start), toStr: todayStr };
    case "lastMonth": {
      const lastDay = addDaysToDateString(toISTDateString(istMonthBounds(todayStr).start), -1);
      return { fromStr: toISTDateString(istMonthBounds(lastDay).start), toStr: lastDay };
    }
    case "year":
      return { fromStr: toISTDateString(istYearBounds(todayStr).start), toStr: todayStr };
  }
}

/** True for a real calendar date written as "YYYY-MM-DD". */
function isDateString(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && addDaysToDateString(value, 0) === value;
}

/** Validates a user-chosen range. A missing or reversed range is an error, never a fallback to another period. */
export function checkCustomRange(fromStr: string, toStr: string): DateStrRangeResult {
  if (!isDateString(fromStr) || !isDateString(toStr)) {
    return { ok: false, error: "Select both a From date and a To date." };
  }

  if (toStr < fromStr) {
    return { ok: false, error: "The To date cannot be before the From date." };
  }

  return { ok: true, fromStr, toStr };
}
