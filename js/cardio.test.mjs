import test from "node:test";
import assert from "node:assert/strict";
import * as C from "./cardio.js";
import { defaultPlan } from "./plan.js";
import { migrate } from "./storage.js";

const plan = (over) => ({ ...defaultPlan(), startDate: "2026-12-17", ...over });
const noon = (key) => new Date(`${key}T12:00:00`).toISOString();

const JAN = (d) => `2027-01-${String(3 + d).padStart(2, "0")}`; // day d of the cycle starting Jan 4
const minutes = (p) => Array.from({ length: 9 }, (_, i) => C.cardioFor(p, JAN(i + 1))?.minutes ?? 0);

test("45 minutes of zone 2 each shift, 30 each morning after one", () => {
  assert.deepEqual(minutes(plan()), [45, 30, 45, 30, 45, 30, 0, 0, 0]);
  assert.equal(C.cardioCount(plan(), [], JAN(2)).planned, 6);
});
test("the routine follows shift changes", () => {
  assert.deepEqual(minutes(plan({ shiftOverrides: { [JAN(8)]: "on" } })), [45, 30, 45, 30, 45, 30, 0, 45, 30], "overtime on day 8");
  assert.deepEqual(minutes(plan({ shiftOverrides: { [JAN(3)]: "off" } })), [45, 30, 0, 0, 45, 30, 0, 0, 0], "day 3 off");
  assert.deepEqual(minutes(plan({ shiftOverrides: { [JAN(2)]: "on" } })), [45, 45, 45, 30, 45, 30, 0, 0, 0], "a 48");
});
test("recovery runs red light, sauna, ice bath, and only the shift ice bath is optional", () => {
  const list = (d) => C.cardioFor(plan(), JAN(d)).recovery.map((r) => `${r.modality} ${r.minutes}${r.optional ? "?" : ""}`);
  assert.deepEqual(list(1), ["redLight 10", "sauna 15", "iceBath 2?"]);
  assert.deepEqual(list(2), ["redLight 10", "sauna 15", "iceBath 2"]);
});
test("entries count by local date, and form dates keep the date picked", () => {
  assert.equal(C.entryKey({ date: "2027-01-07T00:00:00.000Z" }), "2027-01-07");
  assert.equal(C.entryKey({ date: noon("2027-01-07") }), "2027-01-07");
  const e = [["2027-01-04", 30, "zone2"], ["2027-01-04", 15, "zone2"], ["2027-01-06", 20, "hard"], ["2026-12-30", 30, "zone2"]].map(([k, minutes, kind]) => ({ date: noon(k), minutes, kind, machine: "bike" }));
  assert.deepEqual(C.cardioCount(plan(), e, "2027-01-06"), { done: 2, planned: 6 });
  assert.deepEqual(C.minutesBy("kind", e, "2027-01-06"), { zone2: 45, hard: 20 });
});
test("saved data from before cardio existed gets an empty cardio log and keeps the rest", () => {
  const m = migrate({ sessionLogs: [], rehabEntries: [{ id: "1", date: noon("2026-12-19"), modality: "sauna", minutes: 30 }] });
  assert.deepEqual(m.cardioEntries, []);
  assert.equal(m.rehabEntries.length, 1);
  assert.equal(migrate({ ...m, cardioEntries: [{ id: "2" }] }).cardioEntries.length, 1);
});

test("an entry typed in the evening under tomorrow's date shows the day it was typed", () => {
  const typed = (y, m, d, h) => String(new Date(y, m - 1, d, h).getTime());
  assert.equal(C.entryKey({ id: typed(2026, 11, 20, 17), date: "2026-11-21T00:00:00.000Z" }), "2026-11-20");
  assert.equal(C.entryKey({ id: typed(2026, 11, 24, 19), date: "2026-11-24T00:00:00.000Z" }), "2026-11-24");
  assert.equal(C.entryKey({ id: typed(2026, 11, 13, 16), date: "2026-11-11T00:00:00.000Z" }), "2026-11-11", "backdated entries keep their date");
  assert.equal(C.entryKey({ date: "2026-09-21T00:00:00.000Z" }), "2026-09-21", "weigh-ins have no id");
});
test("last-7-days totals include today and drop the eighth day back", () => {
  const e = ["2026-12-30", "2026-12-24", "2026-12-23"].map((k) => ({ date: `${k}T00:00:00.000Z`, modality: "sauna", minutes: 10 }));
  assert.deepEqual(C.minutesBy("modality", e, "2026-12-30"), { sauna: 20 });
});
