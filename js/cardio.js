// The cardio log on the Rehab tab, and dates for everything logged there.
import { CYCLE_DAYS, calendarPosition, dateOfSlot, addDays, dateKey } from "./plan.js";

/** Zone 2 minutes to aim for in each nine-day cycle. */
export const ZONE2_GOAL = 120;

export const MACHINES = [
  { key: "treadmill", label: "Incline treadmill" },
  { key: "stairmill", label: "Stairmill" },
  { key: "bike", label: "Rogue bike" },
  { key: "rower", label: "Rower" },
  { key: "skierg", label: "SkiErg" },
];
export const CARDIO_KINDS = [
  { key: "zone2", label: "Zone 2" },
  { key: "hard", label: "Hard intervals" },
];

/**
 * The local date an entry belongs to. Entries typed into a form are stored as
 * midnight UTC of the picked date, so those keep that date; reading them as a
 * moment in time would show the day before anywhere west of Greenwich.
 * The form used to offer tomorrow's date in the evening. An entry can't be
 * from after it was typed (its id is that time), so those fall back to the
 * day they were typed.
 */
export function entryKey(entry) {
  if (!entry.date.endsWith("T00:00:00.000Z")) return dateKey(entry.date);
  const picked = entry.date.slice(0, 10);
  const typed = Number(entry.id) > 1e12 ? dateKey(Number(entry.id)) : picked;
  return picked > typed ? typed : picked;
}
/** An entry's date for showing on screen. */
export const entryDateText = (entry, options) => new Date(`${entryKey(entry)}T12:00:00`).toLocaleDateString(undefined, options);
/** Newest first. */
export const newestFirst = (entries) => [...entries].sort((a, b) => entryKey(b).localeCompare(entryKey(a)) || Number(b.id) - Number(a.id));
/** Minutes by `field` ("kind" or "modality") from one date to another, both included. */
export function minutesBetween(field, entries, from, to) {
  const totals = {};
  for (const e of entries) {
    const k = entryKey(e);
    if (k >= from && k <= to) totals[e[field]] = (totals[e[field]] || 0) + e.minutes;
  }
  return totals;
}

/** The last seven days, today included. */
export const minutesThisWeek = (field, entries, todayKey) => minutesBetween(field, entries, addDays(todayKey, -6), todayKey);
/** The nine-day cycle that today falls in. */
export function minutesThisCycle(field, entries, plan, todayKey) {
  const from = dateOfSlot(plan.startDate, calendarPosition(plan.startDate, todayKey).period, 1);
  return minutesBetween(field, entries, from, addDays(from, CYCLE_DAYS - 1));
}

const labelOf = (list, key) => list.find((x) => x.key === key)?.label || key;
export const machineLabel = (key) => labelOf(MACHINES, key);
export const kindLabel = (key) => labelOf(CARDIO_KINDS, key);
