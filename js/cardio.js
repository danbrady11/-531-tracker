// The cardio and recovery that go with the nine-day plan. Both follow the
// calendar (station days, and the morning after one), not which workout is
// next, so falling behind on lifting doesn't move them.
import { CYCLE_DAYS, calendarPosition, dateOfSlot, isWorking, addDays, dateKey } from "./plan.js";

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
const ZONE2_CUE = "Easy enough to talk in full sentences, about 60–70% of max heart rate.";

// The same routine every shift, and another every morning he leaves one,
// overtime included.
const SHIFT = {
  kind: "zone2", minutes: 45, machine: "treadmill",
  cue: `After lifting, then red light and sauna. ${ZONE2_CUE}`,
  recovery: [{ modality: "redLight", minutes: 10 }, { modality: "sauna", minutes: 15 }, { modality: "iceBath", minutes: 2, optional: true }],
};
const MORNING = {
  kind: "zone2", minutes: 30, machine: "treadmill",
  cue: `After red light, then sauna and ice bath. ${ZONE2_CUE}`,
  recovery: [{ modality: "redLight", minutes: 10 }, { modality: "sauna", minutes: 15 }, { modality: "iceBath", minutes: 2 }],
};

/** The cardio and recovery for a date, or null. Shifts marked off by hand have none. */
export function cardioFor(plan, key) {
  if (isWorking(plan, key)) return SHIFT;
  return isWorking(plan, addDays(key, -1)) ? MORNING : null;
}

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
export const entriesOn = (entries, key) => entries.filter((e) => entryKey(e) === key);

/** Cardio days done and planned in the nine-day block that `key` falls in. */
export function cardioCount(plan, entries, key) {
  const { period } = calendarPosition(plan.startDate, key);
  const keys = Array.from({ length: CYCLE_DAYS }, (_, i) => dateOfSlot(plan.startDate, period, i + 1));
  const done = new Set(entries.map(entryKey));
  return { done: keys.filter((k) => done.has(k)).length, planned: keys.filter((k) => cardioFor(plan, k)).length };
}

/** Minutes by `field` ("kind" or "modality") over the last `days` days, today included. */
export function minutesBy(field, entries, todayKey, days = 7) {
  const from = addDays(todayKey, 1 - days);
  const totals = {};
  for (const e of entries) {
    const k = entryKey(e);
    if (k >= from && k <= todayKey) totals[e[field]] = (totals[e[field]] || 0) + e.minutes;
  }
  return totals;
}

const labelOf = (list, key) => list.find((x) => x.key === key)?.label || key;
export const machineLabel = (key) => labelOf(MACHINES, key);
export const kindLabel = (key) => labelOf(CARDIO_KINDS, key);
