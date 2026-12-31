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

// Slot 4 is the morning he leaves the station; the rest are shift days.
const DAYS = {
  1: { kind: "zone2", minutes: 30, machine: "treadmill", cue: `After lifting. ${ZONE2_CUE}`, recovery: [{ modality: "redLight", minutes: 10 }] },
  3: { kind: "hard", minutes: 20, machine: "bike", cue: "After lifting. 10 rounds: 1 minute hard, 1 minute easy. About 8 out of 10, not all-out. Let your legs do the work.", recovery: [{ modality: "redLight", minutes: 10 }] },
  4: { kind: "zone2", minutes: 45, machine: "stairmill", cue: `Before you head home. ${ZONE2_CUE}`, afterShift: true, recovery: [{ modality: "sauna", minutes: 15 }, { modality: "iceBath", minutes: 3 }] },
  5: { kind: "zone2", minutes: 30, machine: "treadmill", cue: `After lifting. ${ZONE2_CUE}`, recovery: [{ modality: "redLight", minutes: 10 }] },
};

/** The cardio and recovery for a date, or null. Days marked off by hand have none. */
export function cardioFor(plan, key) {
  const { slot } = calendarPosition(plan.startDate, key);
  const day = DAYS[slot];
  if (!day || !isWorking(plan, day.afterShift ? addDays(key, -1) : key)) return null;
  return { slot, ...day };
}

/**
 * The local date an entry belongs to. Entries typed into the Rehab form are
 * stored as midnight UTC of the picked date, so those keep that date.
 */
export function entryKey(entry) {
  return entry.date.endsWith("T00:00:00.000Z") ? entry.date.slice(0, 10) : dateKey(entry.date);
}
export const entriesOn = (entries, key) => entries.filter((e) => entryKey(e) === key);

/** Cardio days done and planned in the nine-day block that `key` falls in. */
export function cardioCount(plan, entries, key) {
  const { period } = calendarPosition(plan.startDate, key);
  const keys = Array.from({ length: CYCLE_DAYS }, (_, i) => dateOfSlot(plan.startDate, period, i + 1));
  const done = new Set(entries.map(entryKey));
  return { done: keys.filter((k) => done.has(k)).length, planned: keys.filter((k) => cardioFor(plan, k)).length };
}

/** Minutes of each kind over the last `days` days, today included. */
export function cardioMinutes(entries, todayKey, days = 7) {
  const from = addDays(todayKey, 1 - days);
  const totals = { zone2: 0, hard: 0 };
  for (const e of entries) {
    const k = entryKey(e);
    if (k >= from && k <= todayKey) totals[e.kind] = (totals[e.kind] || 0) + e.minutes;
  }
  return totals;
}

const labelOf = (list, key) => list.find((x) => x.key === key)?.label || key;
export const machineLabel = (key) => labelOf(MACHINES, key);
export const kindLabel = (key) => labelOf(CARDIO_KINDS, key);
