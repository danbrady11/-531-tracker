import { test } from "node:test";
import assert from "node:assert/strict";
import * as P from "./plan.js";
import { dayInfo } from "./program.js";
import { migrate, retireOldSession, prepareState } from "./storage.js";

const plan = (over = {}) => ({ ...P.defaultPlan(), ...over });
const ex = (day, name) => P.PLAN_DAYS[day].accessories.find((e) => e.name === name);
const INCLINE = ex(P.UPPER_A, "Incline DB press");
const ROW = ex(P.UPPER_A, "Seated cable row (wide/neutral)");
// Not in the plan right now, but bodyweight lifts that start at 0 must keep working.
const PULLUP = { name: "Neutral-grip pull-ups", sets: 3, lo: 6, hi: 10, start: 0, step: 5, bodyweight: true, rest: "press" };

let n = 0;
/** A finished plan workout with one exercise: sets = [[weight, reps, completed?, extra?], ...] */
function log(name, sets, over = {}) {
  n += 1;
  return {
    id: `${n}`, program: P.PROGRAM_ID, dayIndex: P.UPPER_A, slot: 1, cycleNumber: 2, phase: "hard", location: "station", completed: true,
    date: new Date(Date.UTC(2026, 11, 17 + n, 18)).toISOString(), mainSets: [], supplementalSets: [],
    accessorySets: sets.map(([weight, reps, completed = true, extra], setIndex) => ({ exerciseName: name, setIndex, weight, reps, completed, ...(extra ? { extra } : {}) })),
    ...over,
  };
}
const next = (logs, e = INCLINE, place = "station") => P.suggestion(logs, e, e.name, place);

// --- program -------------------------------------------------------------------

test("planned sets per muscle for a full cycle match the plan", () => {
  assert.deepEqual(P.plannedSets(), { Chest: 22, Back: 24, "Side delts": 19, Biceps: 21, Triceps: 24, Quads: 15, Hamstrings: 13, Adductors: 3, Calves: 10, "Rear delts": 12, Abs: 12 });
});
test("cable crunches are only ever at the station", () => {
  for (const d of [P.UPPER_A, P.UPPER_B]) {
    assert.ok(P.exercisesFor(d, "station").some((e) => e.name === "Cable crunch"));
    assert.ok(!P.exercisesFor(d, "gym").some((e) => e.name === "Cable crunch"));
  }
});
test("plan days never reuse a day number from an older program", () => {
  for (const d of P.PLAN_DAY_ORDER) assert.ok(d > 13);
  assert.equal(dayInfo(1).name, "Pull A");
  assert.equal(dayInfo(6).name, "Deadlift");
  assert.equal(dayInfo(10).name, "Bench");
  assert.equal(dayInfo(P.LOWER_B).name, "Lower B");
});

// --- calendar ---------------------------------------------------------------------

test("calendar slots: start date, month end, year end, cycle wrap, and before the start", () => {
  const at = (key) => P.calendarPosition("2026-12-17", key);
  assert.deepEqual(at("2026-12-17"), { period: 0, slot: 1 });
  assert.deepEqual(at("2026-12-25"), { period: 0, slot: 9 });
  assert.deepEqual(at("2026-12-26"), { period: 1, slot: 1 });
  assert.deepEqual(at("2027-01-01"), { period: 1, slot: 7 });
  assert.deepEqual(at("2026-12-16"), { period: -1, slot: 9 });
  assert.deepEqual(P.calendarPosition("2027-03-01", "2027-04-01"), { period: 3, slot: 5 });
  assert.equal(P.dateOfSlot("2026-12-17", 1, 1), "2026-12-26");
});
test("shift days follow on-off-on-off-on-off-off-off-off, and pick the place", () => {
  const keys = Array.from({ length: 9 }, (_, i) => P.addDays("2026-12-17", i));
  assert.deepEqual(keys.map((k) => P.placeFor(plan(), k)), ["station", "gym", "station", "gym", "station", "gym", "gym", "gym", "gym"]);
});
test("overtime and vacation override single dates only, in any cycle", () => {
  const p = plan({ shiftOverrides: { "2026-12-18": "on", "2026-12-19": "off", "2026-12-26": "off" } });
  assert.equal(P.placeFor(p, "2026-12-18"), "station");
  assert.equal(P.placeFor(p, "2026-12-19"), "gym");
  assert.equal(P.placeFor(p, "2026-12-26"), "gym");
  assert.equal(P.placeFor(p, "2026-12-28"), "station");
});

// --- cycle ---------------------------------------------------------------------------

test("workouts run in slot order and the cycle rolls over after the optional day", () => {
  let p = plan();
  const seen = [];
  for (let i = 0; i < 6; i++) {
    seen.push(P.nextSlot(p).slot);
    p = P.completeSlot(p, P.nextSlot(p).slot);
  }
  assert.deepEqual(seen, [1, 2, 3, 5, 6, 8]);
  assert.equal(p.cycleNumber, 2);
  assert.deepEqual(p.doneSlots, []);
});
test("doing another day fills its lowest open slot; a missed one stays next", () => {
  let p = plan({ doneSlots: [1] });
  assert.equal(P.slotForDay(p, P.UPPER_B), 3);
  p = P.completeSlot(p, 3);
  assert.equal(P.nextSlot(p).slot, 2);
  assert.equal(P.slotForDay(plan({ doneSlots: [2] }), P.LOWER_A), null);
  assert.deepEqual(P.completeSlot(p, null), p);
});
test("an unused optional day is skipped once its nine days are over, not before", () => {
  const p = plan({ doneSlots: [1, 2, 3, 5, 6] });
  const logs = [log("Curls", [[30, 12]], { cycleNumber: 1, date: new Date(2026, 11, 17, 12).toISOString() })];
  assert.equal(P.autoAdvance(p, logs, "2026-12-25"), p);
  assert.equal(P.autoAdvance(p, logs, "2026-12-26").cycleNumber, 2);
  const behind = plan({ doneSlots: [1, 2, 3, 5] });
  assert.equal(P.autoAdvance(behind, logs, "2026-12-30"), behind, "required workouts are never skipped");
});
test("phases: full sets from cycle 1, five building cycles, then a deload", () => {
  assert.deepEqual([1, 2, 5, 6, 7, 11, 12].map((c) => P.phaseFor(c)), ["hard", "hard", "hard", "deload", "hard", "hard", "deload"]);
  assert.equal(P.phaseFor(3, true), "deload");
  assert.equal(P.phaseFor(6, false), "hard");
  assert.deepEqual([P.setsForPhase(3, "hard"), P.setsForPhase(3, "deload"), P.setsForPhase(5, "deload")], [3, 2, 3]);
});

// --- leg day notice ---------------------------------------------------------------------

test("leg day notice: station, recovery, and what to do instead", () => {
  const on = (key, over) => log("Curls", [[30, 12]], { date: new Date(`${key}T12:00:00`).toISOString(), ...over });
  assert.equal(P.legNotice(plan(), [], P.UPPER_A, "station", "2026-12-18"), null);
  assert.equal(P.legNotice(plan(), [], P.LOWER_A, "gym", "2026-12-18"), null);
  assert.deepEqual(P.legNotice(plan({ doneSlots: [1] }), [on("2026-12-17")], P.LOWER_A, "station", "2026-12-18"), { reason: "station", suggestion: "rest" });
  assert.deepEqual(P.legNotice(plan({ doneSlots: [1] }), [on("2026-12-17")], P.LOWER_A, "station", "2026-12-19"), { reason: "station", suggestion: P.UPPER_B });
  const legs = on("2026-12-20", { dayIndex: P.LOWER_A });
  assert.equal(P.legNotice(plan(), [legs], P.LOWER_B, "gym", "2026-12-22").reason, "recovery");
  assert.equal(P.legNotice(plan(), [legs], P.LOWER_B, "gym", "2026-12-23"), null);
  const oldSquat = { completed: true, lift: "squat", dayIndex: 3, date: new Date("2026-12-17T12:00:00").toISOString() };
  assert.equal(P.legNotice(plan(), [oldSquat], P.LOWER_A, "gym", "2026-12-18").reason, "recovery");
});

// --- weight suggestions --------------------------------------------------------------------

test("first time uses the starting weight; an old machine weight is only a hint", () => {
  assert.equal(next([]).weight, 65);
  const old = { completed: true, dayIndex: 1, date: "2026-12-13T12:00:00.000Z", accessorySets: [{ exerciseName: ROW.name, setIndex: 0, weight: 130, reps: 12, completed: true }] };
  const s = next([old], ROW);
  assert.deepEqual([s.weight, s.guess, s.up], [null, 130, false]);
});
test("goes up only when every set hits the top at one weight", () => {
  const up = next([log(INCLINE.name, [[65, 12], [65, 12], [65, 12]])]);
  assert.deepEqual([up.weight, up.up, up.from], [70, true, 65]);
  assert.equal(next([log(INCLINE.name, [[65, 12], [65, 12], [65, 11]])]).weight, 65);
  assert.equal(next([log(INCLINE.name, [[65, 12], [65, 12], [65, 12, false]])]).weight, 65, "an unchecked set is not done");
  const mixed = next([log(INCLINE.name, [[65, 12], [60, 12], [60, 12]])]);
  assert.deepEqual([mixed.weight, mixed.up], [65, false], "mixed weights repeat the heaviest");
});
test("extra sets never help or hurt", () => {
  assert.equal(next([log(INCLINE.name, [[65, 12], [65, 12], [65, 12], [50, 6, true, true]])]).weight, 70);
  assert.equal(next([log(INCLINE.name, [[65, 12], [65, 12], [65, 12], [65, null, false, true]])]).weight, 70);
  assert.equal(next([log(INCLINE.name, [[65, 10], [65, 10], [65, 10], [80, 12, true, true]])]).weight, 65);
});
test("deloads are ignored when picking the next weight", () => {
  const hard = log(INCLINE.name, [[70, 10], [70, 9], [70, 8]]);
  const easy = log(INCLINE.name, [[70, 12], [70, 12]], { phase: "deload" });
  assert.equal(next([hard, easy]).weight, 70);
});
test("cables and machines keep separate weights per place; free weights share one", () => {
  const logs = [log(ROW.name, [[130, 12], [130, 12], [130, 12]]), log(ROW.name, [[200, 9], [200, 8], [200, 8]], { location: "gym" })];
  assert.equal(next(logs, ROW, "station").weight, 140);
  assert.equal(next(logs, ROW, "gym").weight, 200);
  assert.equal(next([log(INCLINE.name, [[65, 12], [65, 12], [65, 12]])], INCLINE, "gym").weight, 70);
});
test("bodyweight starts at 0 and the first step adds 5 lb", () => {
  assert.equal(next([], PULLUP).weight, 0);
  assert.equal(next([log(PULLUP.name, [[0, 10], [0, 10], [0, 10]])], PULLUP).weight, 5);
});
test("incline tops out at the station's 75s, then builds to 20 reps", () => {
  assert.equal(next([log(INCLINE.name, [[70, 12], [70, 12], [70, 12]])]).weight, 75);
  const first = next([log(INCLINE.name, [[75, 10], [75, 9], [75, 8]])]);
  assert.deepEqual([first.weight, first.goal], [75, 12]);
  const capped = next([log(INCLINE.name, [[75, 12], [75, 12], [75, 12]])]);
  assert.deepEqual([capped.weight, capped.goal, capped.up], [75, 20, false]);
});
test("stuck: three workouts at one weight without more reps per set", () => {
  const at = (w, r) => log(INCLINE.name, [[w, r], [w, r], [w, r]]);
  const stuck = (logs) => P.isStuck(P.countedSessions(logs, INCLINE, INCLINE.name, "station"));
  assert.equal(stuck([at(65, 10), at(65, 10)]), false);
  assert.equal(stuck([at(65, 10), at(65, 10), at(65, 10)]), true);
  assert.equal(stuck([at(65, 9), at(65, 10), at(65, 11)]), false);
  assert.equal(stuck([at(60, 12), at(65, 10), at(65, 10)]), false);
});

// --- sessions -----------------------------------------------------------------------------------

test("a new workout has the right sets, weights and labels", () => {
  const s = P.buildPlanSession({ dayIndex: P.UPPER_A, place: "station", plan: plan(), sessionLogs: [] });
  assert.equal(s.accessorySets.length, 31);
  assert.deepEqual([s.program, s.slot, s.phase, s.location, s.completed], ["ul9", 1, "hard", "station", false]);
  assert.equal(P.buildPlanSession({ dayIndex: P.UPPER_A, place: "station", plan: plan({ cycleNumber: 2 }), sessionLogs: [] }).accessorySets.length, 31);
});
test("switching place keeps checked sets, reloads the rest, and adds or drops crunches", () => {
  const logs = [log(ROW.name, [[130, 10], [130, 10], [130, 10]]), log(ROW.name, [[200, 10], [200, 10], [200, 10]], { location: "gym" })];
  const s = P.buildPlanSession({ dayIndex: P.UPPER_A, place: "station", plan: plan({ cycleNumber: 3 }), sessionLogs: logs });
  const rows = (x) => x.accessorySets.filter((e) => e.exerciseName === ROW.name);
  Object.assign(rows(s)[0], { completed: true, reps: 12 });
  const gym = P.switchPlace(s, "gym", logs);
  assert.deepEqual(rows(gym).map((e) => [e.weight, e.location]), [[130, "station"], [200, undefined], [200, undefined]]);
  assert.equal(gym.accessorySets.some((e) => e.exerciseName === "Cable crunch"), false);
  const back = P.switchPlace(gym, "station", logs);
  assert.deepEqual(rows(back).map((e) => [e.weight, e.location]), [[130, undefined], [130, undefined], [130, undefined]]);
  assert.equal(back.accessorySets.filter((e) => e.exerciseName === "Cable crunch").length, 4);
  const crunch = s.accessorySets.find((e) => e.exerciseName === "Cable crunch");
  Object.assign(crunch, { completed: true, reps: 15, weight: 150 });
  assert.ok(P.switchPlace(s, "gym", logs).accessorySets.some((e) => e.exerciseName === "Cable crunch"), "never dropped once a set is checked");
});
test("done sets count checked sets and extras, for the current cycle only", () => {
  const logs = [log("Bench press", [[205, 10], [205, 10], [205, 9, false], [205, 8, true, true]]), log("Bench press", [[205, 10]], { cycleNumber: 1 })];
  const done = P.doneSets(logs, 2);
  assert.deepEqual([done.Chest, done.Triceps], [3, 1.5]);
});

// --- existing data --------------------------------------------------------------------------------

const DONE_FLAGS = { _dayOrderRotatedV1: true, _dayCount5MigrationV1: true, _dayCount4MigrationV1: true, _dayCount5ReintroduceV1: true, _accessoryBonusMigrationV1: true, _pplRestructureV1: true, _pplRestructureCycleFixV1: true };
const oldLog = (dayIndex, lift) => ({ id: `old-${dayIndex}`, date: "2026-12-01T12:00:00.000Z", dayIndex, weekIndex: 1, cycleNumber: 4, lift, completed: true, mainSets: [], supplementalSets: [], accessorySets: [], notes: "" });

test("existing workouts come through the switch unchanged, with their names", () => {
  const logs = [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13].map((d) => oldLog(d, null));
  const state = { ...DONE_FLAGS, sessionLogs: logs, bodyweightEntries: [{ date: "x", weight: 1 }], rehabEntries: [{ id: "r" }] };
  const once = prepareState(state);
  assert.deepEqual(once.sessionLogs, logs);
  assert.deepEqual(once.bodyweightEntries, state.bodyweightEntries);
  assert.deepEqual(once.rehabEntries, state.rehabEntries);
  assert.deepEqual(once.sessionLogs.map((l) => dayInfo(l.dayIndex).name), ["Pull A", "Bench", "Squat", "Pull B", "Press", "Deadlift", "Accessory", "Recovery", "Bench", "Squat", "Press", "Deadlift"]);
  assert.deepEqual(prepareState(once), once, "a second run changes nothing");
});
test("a workout left open in the old program is kept if any set was done, otherwise cleared", () => {
  const open = { ...oldLog(3, "squat"), completed: false, accessorySets: [{ exerciseName: "RDL", setIndex: 0, completed: false }] };
  assert.deepEqual(retireOldSession({ sessionLogs: [], currentSession: open }), { sessionLogs: [], currentSession: null });
  const worked = { ...open, mainSets: [{ completed: true, weight: 125, actualReps: 5 }] };
  const kept = retireOldSession({ sessionLogs: [], currentSession: worked });
  assert.equal(kept.currentSession, null);
  assert.deepEqual(kept.sessionLogs, [{ ...worked, completed: true }]);
});
test("a plan workout in progress survives a reload", () => {
  const currentSession = P.buildPlanSession({ dayIndex: P.LOWER_A, place: "gym", plan: plan(), sessionLogs: [] });
  assert.deepEqual(prepareState({ ...DONE_FLAGS, plan: plan(), currentSession }).currentSession, currentSession);
});
test("plan fields that cloud sync drops for being empty are refilled", () => {
  const p = migrate({ ...DONE_FLAGS, plan: { startDate: "2026-12-17", cycleNumber: 3 } }).plan;
  assert.deepEqual([p.doneSlots, p.shiftOverrides, p.deloadOverride, p.cycleNumber], [[], {}, null, 3]);
});
test("exercise history joins the old barbell lifts and leaves out deloads", () => {
  const old = (weekIndex, weight, reps, d) => ({ completed: true, lift: "bench", dayIndex: 2, weekIndex, date: `2026-12-0${d}T12:00:00.000Z`, mainSets: [{ weight, actualReps: reps, completed: true }], accessorySets: [] });
  const h = P.exerciseHistory([old(1, 235, 9, 1), old(4, 155, 5, 2), log("Bench press", [[205, 10]]), log("Bench press", [[100, 5]], { phase: "deload" })]).get("Bench press");
  assert.deepEqual(h.map((e) => e.e1rm), [306, 273]);
});

test("hip adduction is optional on Lower B: left out until added, and never planned", () => {
  const session = P.buildPlanSession({ dayIndex: P.LOWER_B, place: "gym", plan: plan(), sessionLogs: [] });
  const has = (s) => s.accessorySets.filter((x) => x.exerciseName === "Hip adduction").length;
  assert.equal(has(session), 0);
  assert.equal(P.plannedSets().Adductors, 3, "only Lower A counts as planned");
  const logs = [log("Hip adduction", [[100, 15], [100, 15], [100, 15]], { dayIndex: P.LOWER_A, location: "gym" })];
  const added = P.addOptional(session, "Hip adduction", logs);
  assert.equal(has(added), 3);
  assert.equal(added.accessorySets.at(-1).weight, 110, "uses Lower A's progress");
  assert.ok(!P.optionalFor(added).some((e) => e.name === "Hip adduction"));
  assert.equal(has(P.addOptional(added, "Hip adduction", logs)), 3, "can't be added twice");
  assert.equal(has(P.switchPlace(session, "station", logs)), 0, "switching places doesn't add it");
  const lowerA = P.buildPlanSession({ dayIndex: P.LOWER_A, place: "gym", plan: plan(), sessionLogs: [] });
  assert.equal(has(lowerA), 3);
  assert.ok(!P.optionalFor(lowerA).some((e) => e.name === "Hip adduction"));
});

test("lateral raises are planned on upper days and optional on leg days", () => {
  const sets = (s) => s.accessorySets.filter((x) => x.exerciseName === "Lateral raise").length;
  const build = (dayIndex) => P.buildPlanSession({ dayIndex, place: "gym", plan: plan(), sessionLogs: [] });
  for (const d of [P.UPPER_A, P.UPPER_B]) assert.equal(sets(build(d)), 4);
  for (const d of [P.LOWER_A, P.LOWER_B]) {
    assert.equal(sets(build(d)), 0);
    assert.equal(sets(P.addOptional(build(d), "Lateral raise", [])), 3);
  }
});

test("the strip puts a workout on the day it was done", () => {
  const p = { ...plan(), startDate: "2026-12-17", cycleNumber: 2, doneSlots: [1, 2, 3, 5, 6] };
  const on = (key, slot, dayIndex, over) => ({ program: "ul9", completed: true, cycleNumber: 2, slot, dayIndex, date: new Date(`${key}T12:00:00`).toISOString(), ...over });
  const early = [on("2026-12-26", 1, P.UPPER_A), on("2026-12-27", 2, P.LOWER_A), on("2026-12-28", 3, P.UPPER_B), on("2026-12-30", 5, P.UPPER_A)];
  const show = (pl, logs) => P.cycleDays(pl, logs, 1).map((d) => (d.done ? "x" : d.day ? P.PLAN_DAYS[d.day].short : "-")).join(" ");
  assert.equal(show(p, [...early, on("2026-12-31", 6, P.LOWER_B)]), "x x x - x x - UB -", "on time");
  const late = [...early, on("2027-01-01", 6, P.LOWER_B)];
  assert.equal(show(p, late), "x x x - x - x UB -", "a day late");
  assert.equal(P.cycleDays(p, late, 1)[6].day, P.LOWER_B);
  assert.equal(show({ ...p, doneSlots: [1, 2, 3, 5] }, early), "x x x - x LB - UB -", "still to do");
  assert.equal(show(p, early), "x x x - x x - UB -", "marked done without a workout");
  assert.equal(show(p, [...early, on("2026-12-23", 6, P.LOWER_B, { cycleNumber: 1 })]), "x x x - x x - UB -", "last cycle's doesn't count");
  const shifted = [on("2026-12-27", 1, P.UPPER_A), on("2026-12-28", 2, P.LOWER_A)];
  assert.equal(show({ ...p, doneSlots: [1, 2] }, shifted), "- x x - UA LB - UB -", "everything a day late");
});
