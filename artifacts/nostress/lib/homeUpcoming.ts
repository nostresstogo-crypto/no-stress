import { parseDateLocal } from "./formatDate";

export const HOME_UPCOMING_LIMIT = 20;

/** Keep today's and future dated events, nearest first, without mutating input. */
export function selectHomeUpcoming<T extends { date?: string | null }>(
  events: readonly T[],
  now = new Date(),
): T[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return events
    .map((event) => ({ event, time: parseDateLocal(event.date)?.getTime() }))
    .filter((entry): entry is { event: T; time: number } =>
      entry.time != null && Number.isFinite(entry.time) && entry.time >= today)
    .sort((a, b) => a.time - b.time)
    .slice(0, HOME_UPCOMING_LIMIT)
    .map(({ event }) => event);
}
