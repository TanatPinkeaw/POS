/**
 * How long a customer waited — ADR 0018.
 *
 * A walk-in bill already records both ends of the wait: `sold_at` is when the
 * customer paid (and, for a replayed bill, the device's own instant), and
 * `ready_at` is when the goods were ready — the same column a packed pre-order
 * writes. Both columns were being written with nothing reading them, so this
 * module is the rule that turns the pair into minutes and one row per Bangkok
 * day. It is the answer to "how long do people actually stand here", which the
 * shop could not ask before.
 *
 * The day a bill belongs to is `saleDay` (ADR 0019 decision 4): a bill closed at
 * 21:00 and synced at 08:12 is yesterday's wait, not this morning's.
 *
 * Pure: no Prisma, no `node:` imports.
 */
import { bangkokDayString } from './bangkok-time';
import { saleDay } from './sale-instant';

/** One bill's two instants, as the report reads them. */
export interface WaitSample {
  /** When the customer paid — the instant the clock starts. */
  readonly soldAt: Date;
  /** When the goods were ready to hand over — the instant it stops. */
  readonly readyAt: Date;
}

/** One Bangkok day of waits, already summarised for the sheet. */
export interface DailyWaiting {
  /** `YYYY-MM-DD`, the Bangkok day the bills were sold. */
  readonly day: string;
  /** `DD/MM/YYYY`, the same day as every other report prints a date. */
  readonly dayLabel: string;
  /** How many bills that day that have both ends of the wait. */
  readonly bills: number;
  /** Mean wait in minutes, to one decimal. */
  readonly averageMinutes: number;
  /** The longest single wait, in whole minutes. */
  readonly longestMinutes: number;
  /** The middle wait, in minutes to one decimal — the average a rush cannot pull. */
  readonly medianMinutes: number;
}

/**
 * Waiting time for one bill, in whole minutes.
 *
 * A `ready_at` **before** `sold_at` is not a negative wait: it is one device's
 * clock disagreeing with the server's, and the bill is still a bill. It counts
 * as zero, which is the same refusal to invent a number that `saleInstant`
 * makes about a future sale.
 */
export function waitingMinutes(sample: WaitSample): number {
  const elapsed = sample.readyAt.getTime() - sample.soldAt.getTime();
  return elapsed <= 0 ? 0 : Math.round(elapsed / 60_000);
}

/**
 * One row per Bangkok day, oldest first.
 *
 * A day with no bills is absent rather than a row of zeroes: an empty row would
 * read as "customers waited no time" on the day the shop was shut. Aggregated in
 * JS for the reason `productPerformanceRows` is — a month is a few thousand
 * bills, and the rule then lives beside its test.
 */
export function summariseWaitingTimes(samples: readonly WaitSample[]): DailyWaiting[] {
  const byDay = new Map<string, { label: string; minutes: number[] }>();

  for (const sample of samples) {
    const day = saleDay(sample.soldAt);
    const bucket = byDay.get(day) ?? { label: bangkokDayString(sample.soldAt), minutes: [] };
    bucket.minutes.push(waitingMinutes(sample));
    byDay.set(day, bucket);
  }

  return [...byDay.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([day, bucket]) => {
      const minutes = [...bucket.minutes].sort((a, b) => a - b);
      const total = minutes.reduce((sum, value) => sum + value, 0);
      return {
        day,
        dayLabel: bucket.label,
        bills: minutes.length,
        averageMinutes: round1(total / minutes.length),
        longestMinutes: minutes[minutes.length - 1] ?? 0,
        medianMinutes: median(minutes),
      };
    });
}

function median(sorted: readonly number[]): number {
  if (sorted.length === 0) {
    return 0;
  }
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[middle] ?? 0;
  }
  return round1(((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2);
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
