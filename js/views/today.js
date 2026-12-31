import { lastMetconLog } from "../state.js";
import { plateBreakdown } from "../calc.js";
import { cardioFor, cardioCount, entriesOn, machineLabel, kindLabel, MACHINES } from "../cardio.js";
import { REHAB_MODALITIES } from "../rehab-meta.js";
import {
  PLAN_DAYS, PLAN_DAY_ORDER, SCHEDULE, OPTIONAL_SLOT, CYCLE_DAYS, METCON_NAME,
  dateKey, daysBetween, calendarPosition, dateOfSlot, isWorking, placeFor, periodOfCycle,
  phaseFor, cycleLabel, setsForPhase, nextSlot, slotForDay, legNotice,
  exercisesFor, optionalFor, exerciseNames, displayName, suggestion, estimateMinutes, planWarmup, sessionTouched,
} from "../plan.js";

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const keyToDate = (key) => new Date(`${key}T12:00:00`);
const PLACE_LABEL = { station: "Station", gym: "Gym" };

/** "140 lb", or "BW" / "BW + 5 lb" for pull-ups and dips. */
export function weightText(weight, bodyweight) {
  if (!bodyweight) return `${weight} lb`;
  return weight > 0 ? `BW + ${weight} lb` : "BW";
}

function plateText(weight, barWeight) {
  const { plates, barOnly } = plateBreakdown(Number(weight) || 0, barWeight);
  if (barOnly || !plates.length) return "Bar only";
  return `Bar + ${plates.map((p) => `${p.plate}${p.count > 1 ? `×${p.count}` : ""}`).join(" + ")} each side`;
}

function placePills(active) {
  return `<div class="place-pills" role="group" aria-label="Where you're training">${["station", "gym"]
    .map((p) => `<button class="pill-tab ${p === active ? "active" : ""}" data-action="set-place" data-place="${p}" aria-pressed="${p === active}">${PLACE_LABEL[p]}</button>`)
    .join("")}</div>`;
}

// --- View state -----------------------------------------------------------------

let screen = "overview"; // overview | workout | finish
let chosenPlace = null; // { key, place }: a manual Station/Gym pick for today's next workout
let stripOffset = 0; // 0 = this cycle, 1 = the one after

export function showOverview() {
  screen = "overview";
  chosenPlace = null;
}

export function renderToday(root, ctx) {
  if (!ctx.state.currentSession) screen = "overview";
  if (screen === "workout") renderWorkout(root, ctx);
  else if (screen === "finish") renderFinish(root, ctx);
  else renderOverview(root, ctx);
}

function go(next, root, ctx) {
  screen = next;
  renderToday(root, ctx);
  window.scrollTo(0, 0);
}

// --- Overview ---------------------------------------------------------------------

/** Which nine-day block the current cycle is in. A cycle finished early (day 8) already looks ahead to the next one. */
function currentPeriod({ plan, sessionLogs }, todayKey) {
  const today = calendarPosition(plan.startDate, todayKey);
  const own = periodOfCycle(plan, sessionLogs) ?? (today.slot >= OPTIONAL_SLOT && plan.cycleNumber > 1 ? today.period + 1 : today.period);
  return Math.max(0, own, today.period);
}

function stripHtml(state, todayKey) {
  const { plan } = state;
  const period = currentPeriod(state, todayKey) + stripOffset;
  const next = nextSlot(plan)?.slot;
  const cells = SCHEDULE.map(({ slot, day }) => {
    const key = dateOfSlot(plan.startDate, period, slot);
    const done = stripOffset === 0 && plan.doneSlots.includes(slot);
    const classes = [
      "strip-cell",
      day ? PLAN_DAYS[day].region : "",
      done ? "done" : "",
      stripOffset === 0 && slot === next ? "next" : "",
      isWorking(plan, key) ? "working" : "",
      key === todayKey ? "today" : "",
    ].join(" ");
    const d = keyToDate(key);
    const label = `${d.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}: ${day ? PLAN_DAYS[day].name : "Rest"}${done ? ", done" : ""}, ${isWorking(plan, key) ? "working" : "off"}`;
    return `<button class="${classes}" data-action="edit-shift" data-key="${key}" aria-label="${label}">
      <span class="strip-date">${d.getDate()}</span>
      <span class="strip-box">${done ? "✓" : day ? PLAN_DAYS[day].short : "–"}</span>
      <span class="strip-bar"></span>
    </button>`;
  }).join("");
  return `<div class="card">
    <div class="strip-head">
      <h3>${stripOffset ? "Next cycle" : "This cycle"}</h3>
      <button class="btn btn-sm btn-ghost" data-action="strip-toggle">${stripOffset ? "‹ This cycle" : "Next cycle ›"}</button>
    </div>
    <div class="strip">${cells}</div>
    <div class="strip-legend"><span><i class="legend-bar"></i>Working</span><span>Day 8 is optional</span><span>Tap a day for overtime or time off</span></div>
  </div>`;
}

function upNextList(state, dayIndex, place) {
  const rows = exercisesFor(dayIndex, place)
    .map((ex) => ({ ex, s: suggestion(state.sessionLogs, ex, ex.name, place) }))
    .filter(({ s }) => s.up)
    .map(({ ex, s }) => `<div class="bw-row"><span>${escapeHtml(displayName(ex))}</span><span class="up">${weightText(s.from, ex.bodyweight)} → ${weightText(s.weight, ex.bodyweight)}</span></div>`)
    .join("");
  return rows ? `<div class="card"><h3>Going up today</h3>${rows}</div>` : "";
}

function noticeHtml(notice) {
  if (!notice) return "";
  const why = notice.reason === "station" ? "It's a leg day, and the station has no leg machines." : "It's been less than 3 days since your last leg day.";
  const what = notice.suggestion === "rest" ? "Rest today and do legs next." : `Do ${PLAN_DAYS[notice.suggestion].name} today instead.`;
  return `<div class="card notice">
    <div><strong>${what}</strong></div>
    <div class="set-meta">${why}</div>
    ${notice.suggestion === "rest" ? "" : `<div class="btn-row"><button class="btn btn-sm btn-primary" data-action="start-day" data-day="${notice.suggestion}">Start ${PLAN_DAYS[notice.suggestion].name}</button></div>`}
  </div>`;
}

/** Today's cardio, with optional recovery under it. Nothing here is ever marked missed. */
function cardioHtml(state, todayKey) {
  const today = cardioFor(state.plan, todayKey);
  const logged = entriesOn(state.cardioEntries, todayKey);
  if (!today && !logged.length) return "";
  const hasCardio = !!today?.kind || logged.length > 0;
  const count = cardioCount(state.plan, state.cardioEntries, todayKey);
  const rows = logged
    .map((e) => `<div class="bw-row"><span class="up">✓ ${kindLabel(e.kind)} · ${e.minutes} min · ${escapeHtml(machineLabel(e.machine))}</span><button class="btn btn-sm btn-ghost" data-action="undo-cardio" data-id="${escapeHtml(e.id)}">Undo</button></div>`)
    .join("");
  const form = today?.kind && !logged.length
    ? `<div class="plan-head"><h2>${kindLabel(today.kind)}</h2><span class="plan-target">${today.minutes} min</span></div>
      <div class="set-meta" style="margin:4px 0 10px;">${today.cue}</div>
      <div class="cardio-form">
        <select class="set-input" id="cardio-machine" aria-label="Machine">${MACHINES.map((m) => `<option value="${m.key}" ${m.key === today.machine ? "selected" : ""}>${m.label}</option>`).join("")}</select>
        <input class="set-input" id="cardio-minutes" type="number" inputmode="numeric" min="1" step="1" value="${today.minutes}" aria-label="Minutes" />
        <span class="plan-unit">min</span>
        <button class="btn btn-primary" data-action="log-cardio" data-kind="${today.kind}">Done</button>
      </div>`
    : "";
  const recovery = today
    ? `<div class="cardio-recovery">${hasCardio ? `<span class="set-meta">Recovery, optional</span>` : ""}<div class="btn-row">${today.recovery
        .map((r) => {
          const done = entriesOn(state.rehabEntries, todayKey).find((e) => e.modality === r.modality);
          const label = REHAB_MODALITIES.find((m) => m.key === r.modality).label.replace(" therapy", "");
          return `<button class="btn btn-sm ${done ? "is-done" : ""}" data-action="toggle-recovery" data-modality="${r.modality}" data-minutes="${r.minutes}" aria-pressed="${!!done}">${done ? "✓ " : ""}${label} · ${done?.minutes ?? r.minutes} min</button>`;
        })
        .join("")}</div></div>`
    : "";
  return `<div class="card" data-card="cardio">
    <div class="strip-head"><h3>${hasCardio ? "Cardio today" : "Recovery today"}</h3><span class="set-meta">${hasCardio ? `${count.done} of ${count.planned} this cycle` : "Optional"}</span></div>
    ${rows}${form}${recovery}
  </div>`;
}

function renderOverview(root, ctx) {
  const { state } = ctx;
  const { plan, sessionLogs, settings } = state;
  const todayKey = dateKey(new Date());
  const session = state.currentSession;
  const resuming = !!session && sessionTouched(session);
  const next = nextSlot(plan);
  const dayIndex = resuming ? session.dayIndex : next.day;
  const day = PLAN_DAYS[dayIndex];
  if (chosenPlace && chosenPlace.key !== todayKey) chosenPlace = null;
  const nextDate = dateOfSlot(plan.startDate, currentPeriod(state, todayKey), next.slot);
  const daysAway = daysBetween(todayKey, nextDate);
  // Ahead of schedule, describe the workout as it will be on its own day.
  const forKey = daysAway > 0 ? nextDate : todayKey;
  const place = resuming ? session.location : chosenPlace?.place ?? placeFor(plan, forKey);
  const phase = resuming ? session.phase : phaseFor(plan.cycleNumber, plan.deloadOverride);
  const list = exercisesFor(dayIndex, place);
  const setCount = list.reduce((n, ex) => n + setsForPhase(ex.sets, phase), 0);
  const niceDate = keyToDate(nextDate).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
  const brandNew = plan.cycleNumber === 1 && !plan.doneSlots.length;
  const notice = resuming ? null : legNotice(plan, sessionLogs, dayIndex, place, forKey);

  const kicker = resuming
    ? "In progress"
    : daysAway > 0
      ? `${brandNew ? "Starts" : "Next up"} ${niceDate}`
      : `Up next · Day ${next.slot} of ${CYCLE_DAYS}${next.optional ? " · Optional" : ""}`;
  const phaseNote = phase === "deload" ? "Deload: easy sets. Stop well short of failure." : "";

  const others = PLAN_DAY_ORDER.filter((d) => d !== dayIndex)
    .map((d) => {
      const slot = slotForDay(plan, d);
      return `<button class="splash-day-row" data-action="start-day" data-day="${d}">
        <span class="splash-day-num">${PLAN_DAYS[d].short}</span>
        <span class="splash-day-name">${PLAN_DAYS[d].name}<span class="set-meta"> · ${slot ? `day ${slot}` : "extra this cycle"}</span></span>
        <span class="splash-day-arrow" aria-hidden="true">›</span>
      </button>`;
    })
    .join("");

  root.innerHTML = `
    <div class="card splash-hero">
      <div class="splash-kicker">${kicker}</div>
      <h2 class="splash-title">${day.name}</h2>
      <div class="set-meta">${plural(list.length, "exercise")} · ${plural(setCount, "set")} · about ${estimateMinutes(dayIndex, place, phase, settings.planRestSec)} min</div>
      ${phaseNote ? `<div class="set-meta">${phaseNote}</div>` : ""}
      ${placePills(place)}
      <button class="btn btn-primary btn-block" data-action="start-day" data-day="${dayIndex}">${resuming ? "Resume workout" : notice ? "Start it anyway" : daysAway > 0 ? "Start early" : "Start workout"}</button>
      ${!resuming && next.slot === OPTIONAL_SLOT ? `<button class="btn btn-block" style="margin-top:10px;" data-action="skip-optional">Skip it, start the next cycle</button>` : ""}
    </div>
    ${noticeHtml(notice)}
    ${cardioHtml(state, todayKey)}
    ${stripHtml(state, todayKey)}
    ${resuming ? "" : upNextList(state, dayIndex, place)}
    <div class="section-label">Or pick a different day</div>
    <div class="card splash-other-days">${others}</div>
    <label class="deload-toggle"><input type="checkbox" data-action="toggle-deload" ${phaseFor(plan.cycleNumber, plan.deloadOverride) === "deload" ? "checked" : ""} /> Make this a deload cycle</label>
  `;

  root.querySelectorAll('[data-action="start-day"]').forEach((el) =>
    el.addEventListener("click", () => {
      const picked = Number(el.dataset.day);
      ctx.actions.startPlanDay(picked, chosenPlace?.place ?? placeFor(plan, todayKey), () => {
        chosenPlace = null;
        go("workout", root, { ...ctx, state: ctx.getState() });
      });
    })
  );
  root.querySelectorAll('[data-action="set-place"]').forEach((el) =>
    el.addEventListener("click", () => {
      if (resuming) ctx.actions.switchPlace(el.dataset.place);
      else {
        chosenPlace = { key: todayKey, place: el.dataset.place };
        renderToday(root, ctx);
      }
    })
  );
  root.querySelector('[data-action="log-cardio"]')?.addEventListener("click", (e) => {
    const minutes = Number(root.querySelector("#cardio-minutes").value);
    if (!(minutes > 0)) return root.querySelector("#cardio-minutes").focus();
    ctx.actions.addCardioEntry(new Date().toISOString(), e.currentTarget.dataset.kind, root.querySelector("#cardio-machine").value, minutes);
  });
  root.querySelectorAll('[data-action="undo-cardio"]').forEach((el) => el.addEventListener("click", () => ctx.actions.deleteCardioEntry(el.dataset.id)));
  root.querySelectorAll('[data-action="toggle-recovery"]').forEach((el) =>
    el.addEventListener("click", () => ctx.actions.toggleRecovery(el.dataset.modality, Number(el.dataset.minutes)))
  );
  root.querySelectorAll('[data-action="edit-shift"]').forEach((el) => el.addEventListener("click", () => ctx.actions.editShift(el.dataset.key)));
  root.querySelector('[data-action="strip-toggle"]').addEventListener("click", () => {
    stripOffset = stripOffset ? 0 : 1;
    renderToday(root, ctx);
  });
  root.querySelector('[data-action="skip-optional"]')?.addEventListener("click", () => ctx.actions.skipOptionalDay());
  root.querySelector('[data-action="toggle-deload"]').addEventListener("change", () => ctx.actions.togglePlanDeload());
}

// --- Workout -------------------------------------------------------------------------

const activeName = (ex, session) => session.accessorySets.find((s) => exerciseNames(ex).includes(s.exerciseName))?.exerciseName || ex.name;

/** The one line under an exercise's name: what to do, or what happens next. */
function statusLine(ex, sets, s, deload, place) {
  if (deload) return { text: "Easy. Stop well short of failure.", up: false };
  const base = sets.filter((x) => !x.extra);
  if (base.length && base.every((x) => x.completed)) {
    const top = Math.max(...base.map((x) => Number(x.weight) || 0));
    const all = base.every((x) => Number(x.weight) === top && x.reps >= ex.hi);
    const maxed = ex.max != null && top >= ex.max;
    if (all && maxed) return { text: `Heaviest pair. Add reps, up to ${ex.maxHi}.`, up: false };
    if (all) return { text: `Every set hit ${ex.hi}. Next time: ${weightText(top + ex.step, ex.bodyweight)}.`, up: true };
    return { text: "Logged. Same weight next time.", up: false };
  }
  if (s.up) return { text: `Up from ${weightText(s.from, ex.bodyweight)}. Aim for ${ex.lo} or more.`, up: true };
  if (s.last) {
    const reps = s.last.map((r) => r ?? "–").join(", ");
    return { text: `Last time ${reps}. ${s.maxed ? `Heaviest pair: build to ${s.goal} reps.` : `Hit ${s.goal} on every set to go up.`}`, up: false };
  }
  if (s.weight == null && s.guess != null) return { text: `First time at the ${place}. Last logged ${s.guess} lb, maybe on another machine. Find a weight that leaves 1–2 reps.`, up: false };
  if (s.weight == null) return { text: "First time. Find a weight that leaves 1–2 reps.", up: false };
  return { text: `First time. Adjust so you finish with 1–2 reps left.`, up: false };
}

/** Grey hint shown in an empty reps box; checking the set logs it. */
export function repsHint(ex, s, setIndex) {
  return s.reps[setIndex] ?? s.reps[s.reps.length - 1] ?? ex.lo;
}

function setRow(entry, number, label, hints) {
  const extra = entry.extra;
  return `<div class="plan-set ${entry.completed ? "done" : ""}" data-set="${number}">
    <span class="plan-set-num">${number}</span>
    <input class="set-input plan-weight" type="number" inputmode="decimal" step="2.5" aria-label="${label} set ${number} weight" value="${entry.weight ?? ""}" placeholder="${hints.weight ?? ""}" data-exercise="${escapeHtml(entry.exerciseName)}" data-index="${entry.setIndex}" data-field="weight" />
    <span class="plan-unit">lb ×</span>
    <input class="set-input plan-reps" type="number" inputmode="numeric" aria-label="${label} set ${number} reps" value="${entry.reps ?? ""}" placeholder="${hints.reps ?? ""}" data-exercise="${escapeHtml(entry.exerciseName)}" data-index="${entry.setIndex}" data-field="reps" />
    <span class="plan-unit plan-tail">${extra ? `Extra <button class="btn-x" data-action="remove-set" data-exercise="${escapeHtml(entry.exerciseName)}" data-index="${entry.setIndex}" aria-label="Remove extra set ${number}">✕</button>` : "reps"}</span>
    <button class="set-check ${entry.completed ? "done" : ""}" data-action="toggle-set" data-exercise="${escapeHtml(entry.exerciseName)}" data-index="${entry.setIndex}" aria-pressed="${!!entry.completed}" aria-label="${label} set ${number} done">${entry.completed ? "✓" : ""}</button>
  </div>`;
}

function exerciseCard(ex, session, state) {
  const name = activeName(ex, session);
  const label = displayName(ex, name);
  const sets = session.accessorySets.filter((s) => s.exerciseName === name).sort((a, b) => a.setIndex - b.setIndex);
  const s = suggestion(state.sessionLogs, ex, name, session.location);
  const status = statusLine(ex, sets, s, session.phase === "deload", session.location);
  const count = sets.filter((x) => !x.extra).length;
  const variants = ex.variants
    ? `<div class="pill-tabs">${ex.variants.map((v) => `<button class="pill-tab ${v === name ? "active" : ""}" data-action="set-variant" data-old="${escapeHtml(name)}" data-new="${escapeHtml(v)}">${escapeHtml(v)}</button>`).join("")}</div>`
    : "";
  return `<section class="card plan-card" data-card="${escapeHtml(name)}">
    <div class="plan-head"><h2>${escapeHtml(label)}</h2><span class="plan-target">${count} × ${ex.lo}–${s.goal}${ex.perLeg ? " per leg" : ""}</span></div>
    <div class="plan-status ${status.up ? "up" : ""}">${escapeHtml(status.text)}</div>
    ${ex.cue ? `<div class="accessory-cue">${escapeHtml(ex.cue)}</div>` : ""}
    ${variants}
    ${ex.bodyweight ? `<div class="set-meta">Weight is what you add. 0 = bodyweight.</div>` : ""}
    ${sets.map((entry, i) => setRow(entry, i + 1, label, { weight: s.guess, reps: repsHint(ex, s, i) })).join("")}
    ${ex.barbell ? `<div class="plate-strip" data-plates>${plateText(sets[0]?.weight, state.settings.barWeight)}</div>` : ""}
    <div class="plan-actions">
      <button class="btn btn-sm" data-action="add-set" data-exercise="${escapeHtml(name)}">+ Set</button>
      ${ex.barbell ? `<button class="btn btn-sm btn-ghost" data-action="warmup">Warm-up</button>` : ""}
      ${ex.optional ? `<button class="btn btn-sm btn-ghost" data-action="remove-ad-hoc" data-exercise="${escapeHtml(name)}">Remove</button>` : ""}
    </div>
    ${ex.barbell ? `<div class="warmup" hidden></div>` : ""}
  </section>`;
}

function adHocCard(name, session) {
  const sets = session.accessorySets.filter((s) => s.exerciseName === name).sort((a, b) => a.setIndex - b.setIndex);
  return `<section class="card plan-card" data-card="${escapeHtml(name)}">
    <div class="plan-head"><h2>${escapeHtml(name)}</h2><button class="btn btn-sm btn-ghost" data-action="remove-ad-hoc" data-exercise="${escapeHtml(name)}">Remove</button></div>
    ${sets.map((entry, i) => setRow(entry, i + 1, escapeHtml(name), {})).join("")}
    <div class="plan-actions"><button class="btn btn-sm" data-action="add-set" data-exercise="${escapeHtml(name)}">+ Set</button></div>
  </section>`;
}

function metconCard(session, sessionLogs) {
  const entry = session.accessorySets.find((s) => s.exerciseName === METCON_NAME);
  if (!entry) return "";
  const last = lastMetconLog(sessionLogs, METCON_NAME);
  const field = (key, label, unit) => `<div class="field"><label for="metcon-${key}">${label}</label>
    <input class="set-input" id="metcon-${key}" style="width:100%" type="number" inputmode="decimal" min="0" value="${entry[key] ?? ""}" data-action="metcon-value" data-field="${key}" data-exercise="${escapeHtml(METCON_NAME)}" />
    ${last?.[key] != null ? `<div class="set-meta">Last: ${last[key]} ${unit}</div>` : ""}</div>`;
  return `<section class="card plan-card">
    <div class="plan-head"><h2>${entry.completed ? "✓ " : ""}Metcon</h2><button class="btn btn-sm btn-ghost" data-action="remove-ad-hoc" data-exercise="${escapeHtml(METCON_NAME)}">Remove</button></div>
    <div class="plan-status">20-min EMOM, 10 rounds. Odd minutes: 10 kettlebell swings. Even minutes: max calories on the assault bike.</div>
    <div class="field-row">${field("calories", "Total calories", "cal")}${field("kbWeight", "KB weight (lb)", "lb")}</div>
    <div class="plan-actions"><button class="btn btn-sm" data-action="start-emom">Start 20-min EMOM</button></div>
  </section>`;
}

function renderWorkout(root, ctx) {
  const { state } = ctx;
  const session = state.currentSession;
  const day = PLAN_DAYS[session.dayIndex];
  const planned = day.accessories.filter((ex) => session.accessorySets.some((s) => exerciseNames(ex).includes(s.exerciseName)));
  const known = new Set([...day.accessories.flatMap(exerciseNames), METCON_NAME]);
  const extras = [...new Set(session.accessorySets.map((s) => s.exerciseName))].filter((n) => !known.has(n));
  const lifts = session.accessorySets.filter((s) => s.exerciseName !== METCON_NAME);
  const doneCount = lifts.filter((s) => s.completed).length;
  const hasMetcon = session.accessorySets.some((s) => s.exerciseName === METCON_NAME);
  const custom = [...(state.customExercises || [])].sort((a, b) => a.localeCompare(b));

  root.innerHTML = `
    <button class="btn btn-sm btn-ghost" data-action="back" style="padding-left:0;">‹ Overview</button>
    <div class="day-kicker">${session.slot ? `Day ${session.slot} of ${CYCLE_DAYS}` : "Extra workout"} · ${doneCount} of ${lifts.length} sets done</div>
    <h2 class="plan-title">${day.name}</h2>
    ${placePills(session.location)}
    <div class="set-meta plan-tip">${session.phase === "deload" ? "Deload: keep it easy." : "Stop 1–2 reps short. Take the last set of isolation work to failure."}</div>
    ${planned.map((ex) => exerciseCard(ex, session, state)).join("")}
    ${extras.map((n) => adHocCard(n, session)).join("")}
    ${metconCard(session, state.sessionLogs)}
    <div class="card">
      <h3>Add something</h3>
      ${optionalFor(session).map((ex) => `<button class="btn btn-sm" data-action="add-optional" data-exercise="${escapeHtml(ex.name)}" style="margin-bottom:12px;">Add ${escapeHtml(displayName(ex).toLowerCase())}</button>`).join("")}
      ${day.region === "upper" && !hasMetcon ? `<button class="btn btn-sm" data-action="add-metcon" style="margin-bottom:12px;">Add metcon</button>` : ""}
      ${custom.length ? `<div class="field"><label for="add-known">From your list</label><select id="add-known" data-action="add-known-exercise"><option value="">Choose…</option>${custom.map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join("")}</select></div>` : ""}
      <div style="display:flex;gap:8px;"><input class="set-input" style="flex:1;text-align:left;padding:0 12px;" type="text" id="new-exercise-name" placeholder="New exercise name" aria-label="New exercise name" /><button class="btn btn-sm" data-action="add-new-exercise">Add</button></div>
    </div>
    <div class="card notes-field"><h3>Notes</h3><textarea data-action="notes" aria-label="Workout notes" style="width:100%;border-radius:10px;border:1px solid var(--border);background:var(--input-bg);padding:8px 12px;" placeholder="How'd it feel?">${escapeHtml(session.notes || "")}</textarea></div>
    <button class="btn btn-primary btn-block" data-action="finish">Finish workout</button>
    <button class="btn btn-block btn-ghost" style="margin:10px 0 60px;" data-action="discard">Discard this workout</button>
  `;

  const { actions } = ctx;
  const on = (action, event, fn) => root.querySelectorAll(`[data-action="${action}"]`).forEach((el) => el.addEventListener(event, () => fn(el)));
  on("back", "click", () => go("overview", root, ctx));
  on("finish", "click", () => {
    actions.stopRest();
    go("finish", root, ctx);
  });
  on("discard", "click", () => actions.discardWorkout());
  on("set-place", "click", (el) => actions.switchPlace(el.dataset.place));
  on("toggle-set", "click", (el) => actions.togglePlanSet(el.dataset.exercise, Number(el.dataset.index)));
  on("add-set", "click", (el) => actions.addPlanSet(el.dataset.exercise));
  on("remove-set", "click", (el) => actions.removePlanSet(el.dataset.exercise, Number(el.dataset.index)));
  on("set-variant", "click", (el) => actions.setPlanVariant(el.dataset.old, el.dataset.new));
  on("remove-ad-hoc", "click", (el) => actions.removeAdHocExercise(el.dataset.exercise));
  on("add-metcon", "click", () => actions.addMetcon());
  on("add-optional", "click", (el) => actions.addOptional(el.dataset.exercise));
  on("start-emom", "click", () => actions.startEmomTimer());
  on("metcon-value", "change", (el) => actions.setMetconValue(el.dataset.exercise, el.dataset.field, el.value === "" ? null : Number(el.value)));
  on("add-known-exercise", "change", (el) => el.value && actions.addAdHocExercise(el.value));
  on("add-new-exercise", "click", () => actions.addAdHocExercise(root.querySelector("#new-exercise-name").value));
  on("notes", "input", (el) => actions.updateNotes(el.value));

  // Typing a weight fills the sets below it that haven't been done yet. This
  // edits the boxes in place instead of redrawing, so a tap on the check
  // button right after typing still lands.
  root.querySelectorAll(".plan-weight, .plan-reps").forEach((el) =>
    el.addEventListener("input", () => {
      const value = el.value === "" ? null : Number(el.value);
      const changed = actions.setPlanValue(el.dataset.exercise, Number(el.dataset.index), el.dataset.field, value);
      const card = el.closest(".plan-card");
      for (const i of changed) {
        const box = card.querySelector(`.plan-weight[data-index="${i}"]`);
        if (box && box !== el) box.value = value ?? "";
      }
      const plates = card.querySelector("[data-plates]");
      if (plates) plates.textContent = plateText(card.querySelector(".plan-weight").value, state.settings.barWeight);
    })
  );
  on("warmup", "click", (el) => {
    const card = el.closest(".plan-card");
    const panel = card.querySelector(".warmup");
    panel.hidden = !panel.hidden;
    panel.innerHTML = planWarmup(Number(card.querySelector(".plan-weight").value) || 0, state.settings.barWeight)
      .map((w) => `<div class="bw-row"><span>${w.weight} lb × ${w.reps}</span><span class="set-meta">${plateText(w.weight, state.settings.barWeight)}</span></div>`)
      .join("");
  });
}

// --- Finish ---------------------------------------------------------------------------

function renderFinish(root, ctx) {
  const { state } = ctx;
  const session = state.currentSession;
  const day = PLAN_DAYS[session.dayIndex];
  const lifts = session.accessorySets.filter((s) => s.exerciseName !== METCON_NAME);
  const doneCount = lifts.filter((s) => s.completed).length;
  const logs = [...state.sessionLogs, { ...session, completed: true, date: new Date().toISOString() }];
  let ups = 0;
  const rows = day.accessories
    .filter((ex) => lifts.some((s) => exerciseNames(ex).includes(s.exerciseName)))
    .map((ex) => {
      const name = activeName(ex, session);
      const sets = lifts.filter((s) => s.exerciseName === name && s.completed);
      const next = suggestion(logs, ex, name, session.location);
      const before = suggestion(state.sessionLogs, ex, name, session.location);
      const up = next.up && sets.length > 0 && session.phase !== "deload";
      if (up) ups += 1;
      const weight = next.weight ?? before.weight;
      return `<div class="bw-row"><span><strong>${escapeHtml(displayName(ex, name))}</strong><br /><span class="set-meta">${sets.length ? `${weightText(sets[0].weight, ex.bodyweight)} × ${sets.map((s) => s.reps).join(", ")}` : "Not done"}</span></span>
        <span class="${up ? "up" : "set-meta"}">${up ? "▲ " : ""}${weight != null ? weightText(weight, ex.bodyweight) : "–"}</span></div>`;
    })
    .join("");
  root.innerHTML = `
    <button class="btn btn-sm btn-ghost" data-action="back" style="padding-left:0;">‹ Back to the workout</button>
    <h2 class="plan-title">${day.name} done</h2>
    <div class="set-meta" style="margin-bottom:14px;">${doneCount} of ${lifts.length} sets${ups ? ` · ${plural(ups, "lift")} ${ups === 1 ? "goes" : "go"} up next time` : ""}</div>
    ${doneCount < lifts.filter((s) => !s.extra).length ? `<div class="card notice"><strong>${plural(lifts.length - doneCount, "set")} not checked off.</strong><div class="set-meta">Saving finishes ${day.name} anyway. Unchecked sets won't count.</div></div>` : ""}
    <div class="card"><h3>Next ${day.name}</h3>${rows}</div>
    <button class="btn btn-primary btn-block" data-action="save" ${doneCount || session.accessorySets.some((s) => s.completed) ? "" : "disabled"}>Save workout</button>
  `;
  root.querySelector('[data-action="back"]').addEventListener("click", () => go("workout", root, ctx));
  root.querySelector('[data-action="save"]').addEventListener("click", () => ctx.actions.savePlanWorkout());
}

export { cycleLabel };
