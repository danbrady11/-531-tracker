import test from "node:test";
import assert from "node:assert/strict";
import * as C from "./cardio.js";
import { defaultPlan } from "./plan.js";
import { migrate } from "./storage.js";

const plan = (over) => ({ ...defaultPlan(), startDate: "2026-12-17", ...over });
const noon = (key) => new Date(`${key}T12:00:00`).toISOString();

test("cardio lands on days 1, 3, 4 and 5 of the nine", () => {
  const kinds = Array.from({ length: 9 }, (_, i) => C.cardioFor(plan(), `2027-01-${String(4 + i).padStart(2, "0")}`));
  assert.deepEqual(kinds.map((d) => d?.kind ? [d.kind, d.minutes, d.machine] : null), [
    ["zone2", 30, "treadmill"], null, ["hard", 20, "bike"], ["zone2", 45, "stairmill"], ["zone2", 30, "treadmill"], null, null, null, null,
  ]);
});
test("a shift marked off drops its cardio, and day 4 needs day 3 worked", () => {
  assert.equal(C.cardioFor(plan({ shiftOverrides: { "2027-01-04": "off" } }), "2027-01-04"), null);
  const p = plan({ shiftOverrides: { "2027-01-06": "off" } });
  assert.equal(C.cardioFor(p, "2027-01-06")?.kind, undefined);
  assert.equal(C.cardioFor(p, "2027-01-07"), null);
  assert.equal(C.cardioCount(p, [], "2027-01-05").planned, 2);
});
test("ice bath is only ever offered on day 4, never on a lifting day", () => {
  for (let i = 0; i < 9; i++) {
    const d = C.cardioFor(plan(), `2027-01-${String(4 + i).padStart(2, "0")}`);
    assert.equal(!!d?.recovery.some((r) => r.modality === "iceBath"), i === 3);
  }
});
test("entries count by local date, and form dates keep the date picked", () => {
  assert.equal(C.entryKey({ date: "2027-01-07T00:00:00.000Z" }), "2027-01-07");
  assert.equal(C.entryKey({ date: noon("2027-01-07") }), "2027-01-07");
  const e = [["2027-01-04", 30, "zone2"], ["2027-01-04", 15, "zone2"], ["2027-01-06", 20, "hard"], ["2026-12-30", 30, "zone2"]].map(([k, minutes, kind]) => ({ date: noon(k), minutes, kind, machine: "bike" }));
  assert.deepEqual(C.cardioCount(plan(), e, "2027-01-06"), { done: 2, planned: 4 });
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

test("red light goes with every shift and every morning after one", () => {
  const red = (p) => Array.from({ length: 9 }, (_, i) => i + 1).filter((d) => C.cardioFor(p, `2027-01-${String(3 + d).padStart(2, "0")}`)?.recovery.some((r) => r.modality === "redLight"));
  assert.deepEqual(red(plan()), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(red(plan({ shiftOverrides: { "2027-01-11": "on" } })), [1, 2, 3, 4, 5, 6, 8, 9], "overtime on day 8");
  assert.deepEqual(red(plan({ shiftOverrides: { "2027-01-08": "off" } })), [1, 2, 3, 4], "day 5 off");
});
