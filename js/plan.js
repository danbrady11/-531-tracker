// The 9-day upper/lower hypertrophy plan: schedule, workouts, weight
// suggestions and set counting. Pure functions only (no DOM, no storage), so
// everything here is testable in isolation — see plan.test.mjs.
//
// Plan days use their own day numbers (21-24) that no earlier program ever
// used. That is deliberate: every workout logged under an older program keeps
// its original dayIndex, so switching to this plan never rewrites history.
import { epleyE1RM } from "./calc.js";

export const PROGRAM_ID = "ul9";
export const CYCLE_DAYS = 9;
export const DEFAULT_START_DATE = "2026-12-17";
export const METCON_NAME = "Metcon: KB swing / Assault bike EMOM";

export const UPPER_A = 21;
export const LOWER_A = 22;
export const UPPER_B = 23;
export const LOWER_B = 24;
export const PLAN_DAY_ORDER = [UPPER_A, LOWER_A, UPPER_B, LOWER_B];

// type "machine" = cables/machines, whose stacks differ between the station
// and the gym, so their history is kept per place. Everything else ("free")
// shares one history. `rest` is a key into settings.planRestSec.
const INCLINE = { name: "Incline DB press", sets: 3, lo: 8, hi: 12, start: 65, step: 5, max: 75, maxHi: 20, rest: "press", cue: "Bench at 30°. Same notch every time." };
const LATERAL = { name: "Lateral raise", sets: 4, lo: 12, hi: 20, start: 15, step: 2.5, rest: "small" };
const REVERSE_FLY = { name: "Reverse pec deck / cable reverse fly", label: "Reverse fly", sets: 3, lo: 12, hi: 20, step: 10, type: "machine", rest: "small" };
const CRUNCH = { name: "Cable crunch", sets: 4, lo: 10, hi: 15, step: 10, type: "machine", rest: "small", stationOnly: true };
const LEG_CURL = { name: "Machine leg curl", label: "Leg curl", sets: 4, lo: 10, hi: 15, step: 10, type: "machine", rest: "isolation", cue: "Use the seated one if there's a choice." };
const LEG_EXTENSION = { name: "Leg extension", sets: 4, lo: 10, hi: 15, step: 10, type: "machine", rest: "isolation" };
const HIP_ADDUCTION = { name: "Hip adduction", sets: 3, lo: 12, hi: 15, step: 10, type: "machine", rest: "isolation", cue: "Control the stretch at the open position." };
const CALF = { name: "Standing calf raise", sets: 5, lo: 10, hi: 15, step: 10, type: "machine", rest: "small", variants: ["Standing calf raise", "Seated calf raise"], cue: "Knees straight, full stretch at the bottom." };

export const PLAN_DAYS = {
  [UPPER_A]: {
    name: "Upper A", short: "UA", kind: "plan", region: "upper", lift: null, supplemental: null,
    accessories: [
      INCLINE,
      { name: "Straight-arm pulldown", sets: 3, lo: 12, hi: 15, step: 5, type: "machine", rest: "isolation", cue: "Loose grip or straps. Slight fixed elbow bend, 3 seconds back up." },
      { name: "Bench press", sets: 3, lo: 8, hi: 10, start: 205, step: 5, barbell: true, rest: "press" },
      { name: "Seated cable row (wide/neutral)", label: "Wide cable row", sets: 3, lo: 8, hi: 12, step: 10, type: "machine", rest: "compound" },
      LATERAL,
      { name: "Cable fly (mid-height)", label: "Cable fly", sets: 2, lo: 12, hi: 15, step: 10, type: "machine", rest: "isolation" },
      REVERSE_FLY,
      { name: "Cable rope overhead extension", label: "Overhead extension", sets: 3, lo: 10, hi: 15, step: 10, type: "machine", rest: "isolation" },
      { name: "Curls", sets: 3, lo: 8, hi: 12, start: 30, step: 5, rest: "isolation" },
      CRUNCH,
    ],
  },
  [LOWER_A]: {
    name: "Lower A", short: "LA", kind: "plan", region: "lower", lift: null, supplemental: null,
    accessories: [
      { name: "Squat", sets: 4, lo: 6, hi: 10, start: 245, step: 5, barbell: true, rest: "heavy" },
      { ...LEG_CURL, sets: 5 },
      LEG_EXTENSION,
      HIP_ADDUCTION,
      CALF,
      { ...LATERAL, sets: 3, optional: true },
    ],
  },
  [UPPER_B]: {
    name: "Upper B", short: "UB", kind: "plan", region: "upper", lift: null, supplemental: null,
    accessories: [
      { name: "Seated cable row (close grip)", label: "Close-grip cable row", sets: 3, lo: 8, hi: 12, step: 10, type: "machine", rest: "compound" },
      { name: "Overhead press", sets: 3, lo: 6, hi: 10, start: 125, step: 5, barbell: true, rest: "press" },
      { name: "Lat pulldown (close/neutral grip)", label: "Neutral-grip pulldown", sets: 3, lo: 10, hi: 12, step: 10, type: "machine", rest: "compound" },
      { name: "Weighted dips", sets: 3, lo: 8, hi: 12, start: 25, step: 5, bodyweight: true, rest: "compound" },
      LATERAL,
      REVERSE_FLY,
      { name: "Rope pushdown", sets: 3, lo: 10, hi: 15, step: 10, type: "machine", rest: "isolation" },
      { name: "Hammer curls", sets: 3, lo: 10, hi: 12, start: 30, step: 5, rest: "isolation" },
      { name: "Shrugs (straps)", label: "Shrugs", sets: 3, lo: 12, hi: 15, step: 10, rest: "isolation", variants: ["Shrugs (straps)", "Dumbbell shrugs"] },
      { name: "Hip thrust", sets: 3, lo: 8, hi: 12, start: 185, step: 10, barbell: true, rest: "compound", stationOnly: true, cue: "Ribs down, pause 1 second at the top. Don't arch your low back." },
      CRUNCH,
    ],
  },
  [LOWER_B]: {
    name: "Lower B", short: "LB", kind: "plan", region: "lower", lift: null, supplemental: null,
    accessories: [
      { name: "RDL", sets: 4, lo: 6, hi: 10, start: 245, step: 10, barbell: true, rest: "heavy" },
      { name: "Hack squat", sets: 3, lo: 8, hi: 12, step: 10, type: "machine", rest: "compound", cue: "Feet low to middle, full depth, hips and low back on the pad." },
      LEG_CURL,
      LEG_EXTENSION,
      { ...HIP_ADDUCTION, optional: true },
      CALF,
      { ...LATERAL, sets: 3, optional: true },
    ],
  },
};

// Nine calendar slots. `shift` is the normal on/off pattern; a slot with no
// day is rest. Slot 8 is optional.
export const SCHEDULE = [
  { slot: 1, shift: true, day: UPPER_A },
  { slot: 2, shift: false, day: LOWER_A },
  { slot: 3, shift: true, day: UPPER_B },
  { slot: 4, shift: false, day: null },
  { slot: 5, shift: true, day: UPPER_A },
  { slot: 6, shift: false, day: LOWER_B },
  { slot: 7, shift: false, day: null },
  { slot: 8, shift: false, day: UPPER_B, optional: true },
  { slot: 9, shift: false, day: null },
];
export const OPTIONAL_SLOT = 8;
const SESSION_SLOTS = SCHEDULE.filter((s) => s.day);
const REQUIRED_SLOTS = SESSION_SLOTS.filter((s) => !s.optional).map((s) => s.slot);

export const DEFAULT_PLAN_REST = { heavy: 180, press: 150, compound: 120, isolation: 90, small: 60 };

export function defaultPlan() {
  return { startDate: DEFAULT_START_DATE, cycleNumber: 1, doneSlots: [], deloadOverride: null, shiftOverrides: {} };
}

export const isPlanLog = (log) => log?.program === PROGRAM_ID;

// --- Dates ---------------------------------------------------------------
// Days are handled as local "YYYY-MM-DD" keys and counted in UTC, so month
// ends and daylight saving changes can't shift anything.

export function dateKey(date) {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function dayNumber(key) {
  const [y, m, d] = key.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}
export function daysBetween(fromKey, toKey) {
  return dayNumber(toKey) - dayNumber(fromKey);
}
export function addDays(key, n) {
  return new Date((dayNumber(key) + n) * 86400000).toISOString().slice(0, 10);
}

/** Which nine-day block (0 = the first) and slot (1-9) a date falls on. */
export function calendarPosition(startDate, key) {
  const n = daysBetween(startDate, key);
  const period = Math.floor(n / CYCLE_DAYS);
  return { period, slot: n - period * CYCLE_DAYS + 1 };
}
export function dateOfSlot(startDate, period, slot) {
  return addDays(startDate, period * CYCLE_DAYS + slot - 1);
}

export function isPatternShift(plan, key) {
  return SCHEDULE[calendarPosition(plan.startDate, key).slot - 1].shift;
}
/** The normal pattern, unless that date was marked Working/Off by hand. */
export function isWorking(plan, key) {
  const override = plan.shiftOverrides?.[key];
  return override ? override === "on" : isPatternShift(plan, key);
}
export function placeFor(plan, key) {
  return isWorking(plan, key) ? "station" : "gym";
}

// --- Cycle position --------------------------------------------------------

/** Five building cycles, then one deload, repeating. */
export function blockPosition(cycleNumber) {
  return ((cycleNumber - 1) % 6) + 1;
}
export function phaseFor(cycleNumber, deloadOverride = null) {
  if (deloadOverride === true) return "deload";
  if (deloadOverride !== false && blockPosition(cycleNumber) === 6) return "deload";
  return "hard";
}
export function cycleLabel(plan) {
  if (phaseFor(plan.cycleNumber, plan.deloadOverride) === "deload") return "Deload";
  return `Cycle ${Math.min(blockPosition(plan.cycleNumber), 5)} of 5`;
}
export function setsForPhase(sets, phase) {
  if (phase === "deload") return Math.ceil(sets / 2);
  return sets;
}

/** The lowest workout slot not yet done this cycle. */
export function nextSlot(plan) {
  return SESSION_SLOTS.find((s) => !plan.doneSlots.includes(s.slot)) || null;
}
/** Which slot doing `dayIndex` now would fill; null = an extra workout. */
export function slotForDay(plan, dayIndex) {
  return SESSION_SLOTS.find((s) => s.day === dayIndex && !plan.doneSlots.includes(s.slot))?.slot ?? null;
}
export function startNextCycle(plan) {
  return { ...plan, cycleNumber: plan.cycleNumber + 1, doneSlots: [], deloadOverride: null };
}
const requiredDone = (plan) => REQUIRED_SLOTS.every((s) => plan.doneSlots.includes(s));

export function completeSlot(plan, slot) {
  if (slot == null) return plan;
  const next = { ...plan, doneSlots: [...new Set([...plan.doneSlots, slot])].sort((a, b) => a - b) };
  return requiredDone(next) && next.doneSlots.includes(OPTIONAL_SLOT) ? startNextCycle(next) : next;
}

/** The nine-day block this cycle belongs to, from its first logged workout; null before there is one. */
export function periodOfCycle(plan, sessionLogs) {
  const first = sessionLogs
    .filter((l) => isPlanLog(l) && l.completed && l.cycleNumber === plan.cycleNumber)
    .map((l) => dateKey(l.date))
    .sort()[0];
  // Starting a cycle a day early (slot 9) still belongs to the block after it.
  return first ? calendarPosition(plan.startDate, addDays(first, 1)).period : null;
}

/**
 * What to show on each of a block's nine days: { slot, key, day, done }.
 * A finished workout sits on the date it was really done, and the day it was
 * planned for turns into rest. Slots marked done without a workout (skipped,
 * or set by hand) or done outside the block stay where they were planned.
 */
export function cycleDays(plan, sessionLogs, period) {
  const days = SCHEDULE.map(({ slot, day }) => ({ slot, key: dateOfSlot(plan.startDate, period, slot), day, done: false }));
  const finished = SESSION_SLOTS.filter((s) => plan.doneSlots.includes(s.slot)).map(({ slot, day }) => {
    const log = sessionLogs.find((l) => isPlanLog(l) && l.completed && l.cycleNumber === plan.cycleNumber && l.slot === slot);
    const planned = days[slot - 1];
    return { day, planned, actual: (log && days.find((d) => d.key === dateKey(log.date))) || planned };
  });
  for (const { planned } of finished) planned.day = null;
  for (const { day, actual } of finished) Object.assign(actual, { day, done: true });
  return days;
}

/** Skips the optional workout by itself once its nine days are over. */
export function autoAdvance(plan, sessionLogs, todayKey) {
  if (!requiredDone(plan)) return plan;
  const period = periodOfCycle(plan, sessionLogs);
  if (period == null || calendarPosition(plan.startDate, todayKey).period <= period) return plan;
  return startNextCycle(plan);
}

// --- Leg day notice ----------------------------------------------------------

const isLowerLog = (log) => PLAN_DAYS[log.dayIndex]?.region === "lower" || log.lift === "squat" || log.lift === "deadlift";

/**
 * null when a leg day is fine today. Otherwise why it isn't, and what to do
 * instead: rest (when upper was trained today or yesterday) or the next
 * upper day.
 */
export function legNotice(plan, sessionLogs, dayIndex, place, todayKey) {
  if (PLAN_DAYS[dayIndex]?.region !== "lower") return null;
  const ago = (log) => daysBetween(dateKey(log.date), todayKey);
  const done = sessionLogs.filter((l) => l.completed);
  const tooSoon = done.some((l) => isLowerLog(l) && ago(l) >= 0 && ago(l) < 3);
  if (place !== "station" && !tooSoon) return null;
  const recentUpper = done.some((l) => PLAN_DAYS[l.dayIndex]?.region === "upper" && ago(l) >= 0 && ago(l) <= 1);
  const upper = SESSION_SLOTS.find((s) => PLAN_DAYS[s.day].region === "upper" && !plan.doneSlots.includes(s.slot));
  return {
    reason: place === "station" ? "station" : "recovery",
    suggestion: recentUpper || !upper ? "rest" : upper.day,
  };
}

// --- Exercises and weights ---------------------------------------------------

/** The day's exercises at this place. Optional ones are left out: they only join a workout by hand. */
export function exercisesFor(dayIndex, place) {
  return PLAN_DAYS[dayIndex].accessories.filter((e) => !e.optional && (!e.stationOnly || place === "station"));
}
/** The day's optional exercises that aren't in this workout yet. */
export function optionalFor(session) {
  const names = new Set(session.accessorySets.map((s) => s.exerciseName));
  return PLAN_DAYS[session.dayIndex].accessories.filter((e) => e.optional && !exerciseNames(e).some((n) => names.has(n)));
}
export function exerciseNames(ex) {
  return ex.variants || [ex.name];
}
export function displayName(ex, activeName = ex.name) {
  return activeName === ex.name ? ex.label || ex.name : activeName;
}

const byDate = (a, b) => new Date(a.date) - new Date(b.date);
const numeric = (v) => (v == null || v === "" ? null : Number(v));

/**
 * Sessions that count toward an exercise's weights, oldest first: finished
 * plan workouts, not deloads, with at least one checked set — at this place
 * only, for cables and machines.
 */
export function countedSessions(sessionLogs, ex, name, place) {
  return sessionLogs
    .filter((l) => isPlanLog(l) && l.completed && l.phase !== "deload")
    .sort(byDate)
    .flatMap((l) => {
      const sets = (l.accessorySets || []).filter(
        (s) => s.exerciseName === name && !s.extra && (ex.type !== "machine" || (s.location || l.location) === place)
      );
      const done = sets.filter((s) => s.completed && s.weight != null && s.reps);
      if (!done.length) return [];
      const top = Math.max(...done.map((s) => s.weight));
      return [{ date: l.date, cycleNumber: l.cycleNumber, sets, done, top, allDone: done.length === sets.length }];
    });
}

const atMax = (ex, weight) => ex.max != null && weight >= ex.max;

/** True when every programmed set was done at one weight and hit `goal` reps. */
function hitGoal(session, goal) {
  return session.allDone && session.done.every((s) => s.weight === session.top && s.reps >= goal);
}

/**
 * What to lift next for one exercise:
 *  - weight: prefilled weight, or null when nothing reliable is known
 *  - guess: a grey hint when weight is null (last logged, but maybe on a different machine)
 *  - reps: last time's reps per set (hints), goal: reps to hit on every set
 *  - up/from: whether this is an increase, and from what
 */
export function suggestion(sessionLogs, ex, name, place) {
  const sessions = countedSessions(sessionLogs, ex, name, place);
  const last = sessions[sessions.length - 1];
  const goalAt = (w) => (atMax(ex, w) && sessions.some((s) => s.top >= ex.max && hitGoal(s, ex.hi)) ? ex.maxHi : ex.hi);
  if (last) {
    const goal = goalAt(last.top);
    const reps = last.sets.map((s) => (s.completed ? s.reps : null));
    if (hitGoal(last, ex.hi) && !atMax(ex, last.top)) {
      const weight = ex.max != null ? Math.min(last.top + ex.step, ex.max) : last.top + ex.step;
      return { weight, guess: null, reps: [], last: reps, up: true, from: last.top, goal: ex.hi, maxed: false };
    }
    return { weight: last.top, guess: null, reps, last: reps, up: false, from: null, goal, maxed: atMax(ex, last.top) };
  }
  const base = { reps: [], last: null, up: false, from: null, goal: ex.hi, maxed: false, guess: null };
  if (ex.start != null && name === ex.name) return { ...base, weight: ex.start };
  // Nothing from this plan yet: fall back to the most recent log of any kind.
  const older = [...sessionLogs]
    .filter((l) => l.completed)
    .sort(byDate)
    .reverse()
    .find((l) => (l.accessorySets || []).some((s) => s.exerciseName === name && s.completed && s.weight != null));
  const weight = older ? older.accessorySets.find((s) => s.exerciseName === name && s.completed && s.weight != null).weight : null;
  // A machine's old number may be from the other place's stack, so it is only ever a hint.
  return ex.type === "machine" ? { ...base, weight: null, guess: weight } : { ...base, weight };
}

/** Three counted sessions in a row at the same top weight with no more reps per set. */
export function isStuck(sessions) {
  if (sessions.length < 3) return false;
  const [a, b, c] = sessions.slice(-3);
  const avg = (s) => s.done.reduce((n, x) => n + x.reps, 0) / s.done.length;
  return a.top === b.top && b.top === c.top && avg(c) <= avg(a);
}

// --- Sessions ------------------------------------------------------------------

function freshSets(ex, name, place, phase, sessionLogs) {
  const { weight } = suggestion(sessionLogs, ex, name, place);
  return Array.from({ length: setsForPhase(ex.sets, phase) }, (_, setIndex) => ({
    exerciseName: name, setIndex, weight, reps: null, completed: false,
  }));
}

export function buildPlanSession({ dayIndex, place, plan, sessionLogs, now = new Date() }) {
  const phase = phaseFor(plan.cycleNumber, plan.deloadOverride);
  return {
    id: `${now.getTime()}`,
    date: now.toISOString(),
    program: PROGRAM_ID,
    dayIndex,
    slot: slotForDay(plan, dayIndex),
    cycleNumber: plan.cycleNumber,
    phase,
    location: place,
    lift: null,
    completed: false,
    mainSets: [],
    supplementalSets: [],
    accessorySets: exercisesFor(dayIndex, place).flatMap((ex) => freshSets(ex, ex.name, place, phase, sessionLogs)),
    notes: "",
  };
}

/** Adds one of the day's optional exercises, with its usual sets and weight. */
export function addOptional(session, name, sessionLogs) {
  const ex = optionalFor(session).find((e) => e.name === name);
  if (!ex) return session;
  return { ...session, accessorySets: [...session.accessorySets, ...freshSets(ex, name, session.location, session.phase, sessionLogs)] };
}

export const sessionTouched = (session) =>
  (session?.accessorySets || []).some((s) => s.completed || s.reps != null || s.calories != null) || !!session?.notes;

/**
 * Moves an in-progress workout to the other place. Checked sets stay exactly
 * as they were and remember where they were done; unchecked cable and machine
 * sets get the new place's weights; station-only exercises come and go,
 * unless one of their sets is already checked.
 */
export function switchPlace(session, place, sessionLogs) {
  if (session.location === place) return session;
  const day = PLAN_DAYS[session.dayIndex];
  const known = new Map(day.accessories.flatMap((ex) => exerciseNames(ex).map((n) => [n, ex])));
  const checked = new Set(session.accessorySets.filter((s) => s.completed).map((s) => s.exerciseName));
  const sets = session.accessorySets
    .filter((s) => !(known.get(s.exerciseName)?.stationOnly && place !== "station" && !checked.has(s.exerciseName)))
    .map((s) => {
      if (s.completed) {
        const doneAt = s.location || session.location;
        const { location, ...rest } = s;
        return doneAt === place ? rest : { ...rest, location: doneAt };
      }
      const ex = known.get(s.exerciseName);
      return ex?.type === "machine" ? { ...s, weight: suggestion(sessionLogs, ex, s.exerciseName, place).weight } : s;
    });
  for (const ex of exercisesFor(session.dayIndex, place)) {
    if (!sets.some((s) => exerciseNames(ex).includes(s.exerciseName))) {
      sets.push(...freshSets(ex, ex.name, place, session.phase, sessionLogs));
    }
  }
  return { ...session, location: place, accessorySets: sets };
}

/** Rough minutes: lifting, rests, moving between exercises and warming up. */
export function estimateMinutes(dayIndex, place, phase, restSec) {
  const seconds = exercisesFor(dayIndex, place).reduce((sum, ex) => {
    const n = setsForPhase(ex.sets, phase);
    return sum + n * ((ex.perLeg ? 85 : 40) + (restSec[ex.rest] ?? 90)) + 60;
  }, 0);
  return Math.round((seconds / 60 + 8) / 5) * 5;
}

/** Warm-up for the day's barbell lift. */
export function planWarmup(weight, barWeight) {
  return [[0.5, 8], [0.7, 5], [0.85, 3]].map(([pct, reps]) => ({
    reps, weight: Math.max(barWeight, Math.round((weight * pct) / 5) * 5),
  }));
}

// --- Sets per muscle -------------------------------------------------------------

export const MUSCLES = ["Chest", "Back", "Side delts", "Biceps", "Triceps", "Quads", "Hamstrings", "Adductors", "Calves", "Rear delts", "Abs"];
export const LOWER_MUSCLES = new Set(["Quads", "Hamstrings", "Adductors", "Calves"]);
const CREDIT = {
  "Incline DB press": { Chest: 1, Triceps: 0.5 },
  "Bench press": { Chest: 1, Triceps: 0.5 },
  "Cable fly (mid-height)": { Chest: 1 },
  "Weighted dips": { Chest: 1, Triceps: 0.5 },
  "Straight-arm pulldown": { Back: 1 },
  "Neutral-grip pull-ups": { Back: 1, Biceps: 0.5 }, // no longer programmed; keeps logged sets counting
  "Seated cable row (wide/neutral)": { Back: 1, Biceps: 0.5 },
  "Seated cable row (close grip)": { Back: 1, Biceps: 0.5 },
  "Lat pulldown (close/neutral grip)": { Back: 1, Biceps: 0.5 },
  "Lateral raise": { "Side delts": 1 },
  "Overhead press": { "Side delts": 0.5, Triceps: 0.5 },
  Curls: { Biceps: 1 },
  "Hammer curls": { Biceps: 1 },
  "Cable rope overhead extension": { Triceps: 1 },
  "Rope pushdown": { Triceps: 1 },
  Squat: { Quads: 1 },
  "Leg extension": { Quads: 1 },
  "Hack squat": { Quads: 1 },
  "Bulgarian split squat": { Quads: 1 }, // no longer programmed; keeps logged sets counting
  "Machine leg curl": { Hamstrings: 1 },
  RDL: { Hamstrings: 1 },
  "Hip adduction": { Adductors: 1 },
  "Standing calf raise": { Calves: 1 },
  "Seated calf raise": { Calves: 1 },
  "Reverse pec deck / cable reverse fly": { "Rear delts": 1 },
  "Cable crunch": { Abs: 1 },
  "Machine crunch": { Abs: 1 },
};

/** Planned sets per muscle for a whole cycle, worked out from the program. */
export function plannedSets(phase = "hard") {
  const totals = Object.fromEntries(MUSCLES.map((m) => [m, 0]));
  for (const { day, shift } of SESSION_SLOTS) {
    for (const ex of exercisesFor(day, shift ? "station" : "gym")) {
      for (const [m, credit] of Object.entries(CREDIT[ex.name] || {})) totals[m] += credit * setsForPhase(ex.sets, phase);
    }
  }
  return totals;
}

/** Checked sets per muscle so far in one cycle (extra sets included). */
export function doneSets(sessionLogs, cycleNumber) {
  const totals = Object.fromEntries(MUSCLES.map((m) => [m, 0]));
  for (const log of sessionLogs) {
    if (!isPlanLog(log) || !log.completed || log.cycleNumber !== cycleNumber) continue;
    for (const s of log.accessorySets || []) {
      if (!s.completed) continue;
      for (const [m, credit] of Object.entries(CREDIT[s.exerciseName] || {})) totals[m] += credit;
    }
  }
  return totals;
}

// --- Progress lists and charts ------------------------------------------------------

const ALL_EXERCISES = (() => {
  const map = new Map();
  for (const day of PLAN_DAY_ORDER) {
    for (const ex of PLAN_DAYS[day].accessories) for (const n of exerciseNames(ex)) if (!map.has(n)) map.set(n, ex);
  }
  return map;
})();

/** Lifts that are stuck, and lifts whose weight went up this cycle. */
export function progressLists(sessionLogs, cycleNumber) {
  const stuck = [];
  const up = [];
  for (const [name, ex] of ALL_EXERCISES) {
    const places = ex.type === "machine" ? ["station", "gym"] : [null];
    for (const place of places) {
      const sessions = countedSessions(sessionLogs, ex, name, place);
      const label = displayName(ex, name) + (place ? ` (${place})` : "");
      const last = sessions[sessions.length - 1];
      if (!last) continue;
      if (isStuck(sessions)) stuck.push({ label, weight: last.top, reps: last.done.map((s) => s.reps), bodyweight: !!ex.bodyweight });
      const now = sessions.filter((s) => s.cycleNumber === cycleNumber);
      const before = sessions.filter((s) => s.cycleNumber < cycleNumber);
      const from = before.length ? before[before.length - 1].top : now[0]?.top;
      if (now.length && now[now.length - 1].top > from) up.push({ label, from, to: now[now.length - 1].top, bodyweight: !!ex.bodyweight });
    }
  }
  return { stuck, up };
}

// The old program kept its four barbell lifts in mainSets under a `lift` key.
const OLD_LIFT_NAMES = { bench: "Bench press", squat: "Squat", press: "Overhead press", deadlift: "Deadlift" };

const isDeloadLog = (log) => (isPlanLog(log) ? log.phase === "deload" : log.weekIndex === 4);

/**
 * { name: [{date, e1rm, reps}] } for every exercise ever logged, old programs
 * included. Deloads are left out: they're light on purpose and would read as
 * a loss of strength.
 */
export function exerciseHistory(sessionLogs) {
  const out = new Map();
  const add = (name, date, sets) => {
    const good = sets.filter((s) => s.completed && s.weight != null && s.reps > 0);
    if (!good.length) return;
    if (!out.has(name)) out.set(name, []);
    out.get(name).push({
      date,
      e1rm: Math.round(Math.max(...good.map((s) => epleyE1RM(s.weight, s.reps)))),
      reps: Math.max(...good.map((s) => s.reps)),
    });
  };
  for (const log of [...sessionLogs].filter((l) => l.completed && !isDeloadLog(l)).sort(byDate)) {
    if (OLD_LIFT_NAMES[log.lift]) {
      add(OLD_LIFT_NAMES[log.lift], log.date, (log.mainSets || []).map((s) => ({ ...s, reps: numeric(s.actualReps) })));
    }
    const byName = new Map();
    for (const s of log.accessorySets || []) byName.set(s.exerciseName, [...(byName.get(s.exerciseName) || []), s]);
    for (const [name, sets] of byName) add(name, log.date, sets);
  }
  return out;
}
