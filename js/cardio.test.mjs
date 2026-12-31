import test from "node:test";
import assert from "node:assert/strict";
import * as C from "./cardio.js";
import { defaultPlan } from "./plan.js";
import { migrate } from "./storage.js";

const plan = (over) => ({ ...defaultPlan(), startDate: "2026-12-17", ...over });
const noon = (key) => new Date(`${key}T12:00:00`).toISOString();

test("entries count by local date, and form dates keep the date picked", () => {
  assert.equal(C.entryKey({ date: "2027-01-07T00:00:00.000Z" }), "2027-01-07");
  assert.equal(C.entryKey({ date: noon("2027-01-07") }), "2027-01-07");
  const e = [["2027-01-04", 30, "zone2"], ["2027-01-04", 15, "zone2"], ["2027-01-06", 20, "hard"], ["2026-12-30", 30, "zone2"]].map(([k, minutes, kind]) => ({ date: noon(k), minutes, kind, machine: "bike" }));
  assert.deepEqual(C.minutesThisCycle("kind", e, plan(), "2027-01-06"), { zone2: 45, hard: 20 }, "the last cycle's session is left out");
  assert.deepEqual(C.minutesThisCycle("kind", e, plan(), "2027-01-03"), { zone2: 30 }, "day 9 is still the old cycle");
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
  assert.deepEqual(C.minutesThisWeek("modality", e, "2026-12-30"), { sauna: 20 });
});
