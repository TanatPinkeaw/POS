// Seam under test: how long a customer waited, from the two instants a walk-in
// bill already records (ADR 0018). The rule is pure, so every case below is a
// pair of dates rather than a database — including the two that only exist
// because the clock is not trusted: a device whose `ready_at` lands before the
// sale, and a day with no bills at all.
import { describe, expect, it } from 'vitest';

import { summariseWaitingTimes, waitingMinutes } from '@/lib/waiting-times';

describe('waitingMinutes', () => {
  it('counts the minutes between the sale and the goods being ready', () => {
    expect(
      waitingMinutes({
        soldAt: new Date('2026-09-27T07:00:00Z'),
        readyAt: new Date('2026-09-27T07:04:30Z'),
      }),
    ).toBe(5);
  });

  it('counts a wait under half a minute as zero rather than as negative time', () => {
    expect(
      waitingMinutes({
        soldAt: new Date('2026-09-27T07:00:00Z'),
        readyAt: new Date('2026-09-27T07:00:10Z'),
      }),
    ).toBe(0);
  });

  it('clamps a ready instant before the sale to zero', () => {
    // One device's clock disagreeing with the server's. The bill is real; the
    // negative minute is not.
    expect(
      waitingMinutes({
        soldAt: new Date('2026-09-27T07:00:00Z'),
        readyAt: new Date('2026-09-27T06:55:00Z'),
      }),
    ).toBe(0);
  });
});

describe('summariseWaitingTimes', () => {
  // 08:00 Bangkok on two different days, so a row is a Bangkok day and not a
  // UTC one: the first instant is 01:00 UTC, which is still the same day.
  const at = (day: string, hourBangkok: number, minutes: number): Date =>
    new Date(`${day}T${String(hourBangkok - 7).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:00Z`);

  it('reports one row per day, oldest first', () => {
    const rows = summariseWaitingTimes([
      { soldAt: at('2026-09-27', 8, 0), readyAt: at('2026-09-27', 8, 3) },
      { soldAt: at('2026-09-26', 9, 0), readyAt: at('2026-09-26', 9, 10) },
    ]);

    expect(rows.map((row) => row.day)).toEqual(['2026-09-26', '2026-09-27']);
    expect(rows.map((row) => row.dayLabel)).toEqual(['26/09/2026', '27/09/2026']);
  });

  it('gives the mean, the longest and the median of a day', () => {
    const rows = summariseWaitingTimes([
      { soldAt: at('2026-09-27', 8, 0), readyAt: at('2026-09-27', 8, 2) },
      { soldAt: at('2026-09-27', 8, 10), readyAt: at('2026-09-27', 8, 14) },
      { soldAt: at('2026-09-27', 8, 20), readyAt: at('2026-09-27', 8, 29) },
    ]);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      bills: 3,
      averageMinutes: 5,
      longestMinutes: 9,
      medianMinutes: 4,
    });
  });

  it('averages the two middle waits when a day has an even count', () => {
    const rows = summariseWaitingTimes([
      { soldAt: at('2026-09-27', 8, 0), readyAt: at('2026-09-27', 8, 1) },
      { soldAt: at('2026-09-27', 8, 10), readyAt: at('2026-09-27', 8, 13) },
      { soldAt: at('2026-09-27', 8, 20), readyAt: at('2026-09-27', 8, 26) },
      { soldAt: at('2026-09-27', 8, 30), readyAt: at('2026-09-27', 8, 40) },
    ]);

    // Middle pair is 3 and 6 minutes.
    expect(rows[0]?.medianMinutes).toBe(4.5);
  });

  it('files a late-evening bill under the Bangkok day it was sold', () => {
    // 21:00 Bangkok on the 27th is 14:00 UTC, but 23:30 Bangkok is already the
    // 28th in UTC's own date — the boundary every day bucket here has to survive.
    const rows = summariseWaitingTimes([
      { soldAt: at('2026-09-27', 23, 30), readyAt: at('2026-09-27', 23, 34) },
    ]);

    expect(rows[0]?.day).toBe('2026-09-27');
    expect(rows[0]?.dayLabel).toBe('27/09/2026');
  });

  it('says nothing about a day with no bills', () => {
    // An empty row would read as "customers waited no time" on a day the shop
    // was shut.
    expect(summariseWaitingTimes([])).toEqual([]);
  });
});
