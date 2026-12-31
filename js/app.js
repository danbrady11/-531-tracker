import { loadState, saveState, exportStateJSON, importStateJSON, prepareState, readBackup } from "./storage.js";
import { fslSets, bbbSets } from "./calc.js";
import { lastAccessoryLog, sessionsByDate } from "./state.js";
import { dayInfo } from "./program.js";
import { entriesOn } from "./cardio.js";
import {
  PLAN_DAYS, METCON_NAME, exerciseNames, suggestion, buildPlanSession, addOptional, switchPlace, sessionTouched, isPlanLog,
  completeSlot, startNextCycle, autoAdvance, cycleLabel, phaseFor, isWorking, isPatternShift, dateKey,
} from "./plan.js";
import { renderToday, showOverview, repsHint, escapeHtml } from "./views/today.js";
import { renderSettings } from "./views/settings.js";
import { renderHistory } from "./views/history.js";
import { renderCalendar } from "./views/calendar.js";
import { renderRehab } from "./views/rehab.js";
import { startRestTimer, cancelRestTimer, subscribeRestTimer, formatMs, startEmomTimer, cancelEmomTimer, subscribeEmomTimer } from "./timer.js";
import {
  getSyncCode,
  setSyncCodeLocally,
  generateSyncCode,
  pushToCloud,
  pullFromCloud,
  watchCloud,
} from "./sync.js";

let state = loadState();
let currentView = "today";

const viewRoot = document.getElementById("view-root");
const cycleBadge = document.getElementById("cycle-badge");
const modalRoot = document.getElementById("modal-root");

// --- Cloud sync bookkeeping ---
// Last-write-wins by timestamp. `localUpdatedAt` is bumped on every local
// change; `lastKnownRemoteUpdatedAt` tracks what we last pushed or adopted,
// so an incoming update that merely echoes our own push is a no-op.
let localUpdatedAt = 0;
let lastKnownRemoteUpdatedAt = 0;
let cloudPushTimer = null;
let unwatchCloud = null;
let syncStatus = { state: "idle", message: "" }; // idle | syncing | synced | error

function setSyncStatus(s, message = "") {
  syncStatus = { state: s, message };
  if (currentView === "settings") renderCurrentView();
}

/** Firebase errors carry a short .code (e.g. "PERMISSION_DENIED"); fall back to .message or the raw value. */
function errorDetail(err) {
  return err?.code || err?.message || String(err);
}

function scheduleCloudPush() {
  const code = getSyncCode();
  if (!code) return;
  localUpdatedAt = Date.now();
  if (cloudPushTimer) clearTimeout(cloudPushTimer);
  cloudPushTimer = setTimeout(async () => {
    const at = localUpdatedAt;
    lastKnownRemoteUpdatedAt = at;
    setSyncStatus("syncing");
    try {
      await pushToCloud(code, state, at);
      setSyncStatus("synced");
    } catch (err) {
      console.error("Cloud push failed", err);
      setSyncStatus("error", `Couldn't reach the cloud (${errorDetail(err)}). Will retry on the next change.`);
    }
  }, 800);
}

/** True if adopting `incoming` would silently throw away history this device already has. */
function wouldLoseData(current, incoming) {
  const curSessions = current?.sessionLogs?.length ?? 0;
  const curBw = current?.bodyweightEntries?.length ?? 0;
  const curRehab = current?.rehabEntries?.length ?? 0;
  const curCardio = current?.cardioEntries?.length ?? 0;
  const incCardio = incoming?.cardioEntries?.length ?? 0;
  const incSessions = incoming?.sessionLogs?.length ?? 0;
  const incBw = incoming?.bodyweightEntries?.length ?? 0;
  const incRehab = incoming?.rehabEntries?.length ?? 0;
  return (
    (curSessions > 0 && incSessions < curSessions) || (curBw > 0 && incBw < curBw) || (curRehab > 0 && incRehab < curRehab) ||
    incCardio < curCardio
  );
}

function adoptRemoteState(payload) {
  lastKnownRemoteUpdatedAt = payload.updatedAt;
  localUpdatedAt = payload.updatedAt;
  state = prepareState(payload.state);
  saveState(state);
}

function promptSyncConflict(payload) {
  const curSessions = state.sessionLogs?.length ?? 0;
  const incSessions = payload.state?.sessionLogs?.length ?? 0;
  showModal(
    `<h2>Sync conflict</h2>
     <p class="set-meta">The cloud copy has less history than this device — ${incSessions} logged session${incSessions === 1 ? "" : "s"} there vs ${curSessions} here. This usually means another device generated or linked a sync code before it had your real data. Which copy is right?</p>
     <div class="btn-row"><button class="btn btn-primary btn-block" id="conflict-keep-local">Keep this device's data (push to cloud)</button></div>
     <div class="btn-row"><button class="btn btn-block" id="conflict-use-cloud">Use the cloud's data anyway</button></div>`,
    (root) => {
      root.querySelector("#conflict-keep-local").addEventListener("click", async () => {
        closeModal();
        const code = getSyncCode();
        localUpdatedAt = Date.now();
        lastKnownRemoteUpdatedAt = localUpdatedAt;
        setSyncStatus("syncing");
        try {
          await pushToCloud(code, state, localUpdatedAt);
          setSyncStatus("synced", "Kept this device's data and pushed it to the cloud");
        } catch (err) {
          console.error(err);
          setSyncStatus("error", `Push failed: ${errorDetail(err)}`);
        }
      });
      root.querySelector("#conflict-use-cloud").addEventListener("click", () => {
        closeModal();
        adoptRemoteState(payload);
        setSyncStatus("synced", "Adopted the cloud's data");
        renderCurrentView();
      });
    }
  );
}

function startWatchingCloud(code) {
  unwatchCloud?.();
  setSyncStatus("syncing");
  unwatchCloud = watchCloud(
    code,
    (payload) => {
      if (!payload || typeof payload.updatedAt !== "number") return;
      if (payload.updatedAt <= lastKnownRemoteUpdatedAt) {
        setSyncStatus("synced");
        return;
      }
      if (wouldLoseData(state, payload.state)) {
        lastKnownRemoteUpdatedAt = payload.updatedAt; // don't re-prompt for the same payload
        promptSyncConflict(payload);
        return;
      }
      adoptRemoteState(payload);
      setSyncStatus("synced", "Synced from your other device");
      renderCurrentView();
    },
    (err) => {
      console.error("Cloud watch failed", err);
      setSyncStatus("error", `Sync connection failed: ${errorDetail(err)}`);
    }
  );
}

function initCloudSync() {
  const code = getSyncCode();
  if (code) startWatchingCloud(code);
}

async function doGenerateAndLinkSyncCode() {
  const code = generateSyncCode();
  setSyncCodeLocally(code);
  localUpdatedAt = Date.now();
  lastKnownRemoteUpdatedAt = localUpdatedAt;
  setSyncStatus("syncing");
  try {
    await pushToCloud(code, state, localUpdatedAt);
    startWatchingCloud(code);
    showToast(`Sync code ${code} created`);
  } catch (err) {
    console.error(err);
    setSyncStatus("error", `Couldn't reach the cloud to create a sync code: ${errorDetail(err)}`);
  }
  renderCurrentView();
}

function persist() {
  saveState(state);
  scheduleCloudPush();
}

// Builds a fresh supplementalSets array for the given type. FSL recomputes
// its own percentage; BBB and any alternate movement for the same slot (e.g.
// belt squat/DB flat press instead of standard BBB) share the exact same
// percentage-of-TM calculation and set/rep shape — bbbSets just tags the
// entries with `type` so each movement's history/prefill stays its own.
// Deadlift's "backoff" type is a different shape and percentage source
// entirely (own supplementalConfig, own settings.deadliftBackoffPercentage),
// with no alt. Shared by buildSessionForPosition (new session) and actions
// below (switching an in-progress or already-logged session's supplemental
// type). Only the editor for workouts logged under the retired 5/3/1
// programs still uses this.
function supplementalSetsForType(type, day, weekIndex) {
  const roundingIncrement = state.settings.roundingIncrement;
  const tm = state.trainingMaxes[day.lift]?.currentValue;
  if (type === "fsl") {
    return fslSets(tm, weekIndex, roundingIncrement).map((s) => ({ ...s, completed: false }));
  }
  const isAlt = day.supplementalAlt && type === day.supplementalAlt.type;
  const config = isAlt ? day.supplementalAlt : day.supplementalConfig;
  // The barbell-specific BBB floor only makes sense for a barbell movement
  // — standard BBB, or an alt explicitly flagged barbell. A dumbbell/machine
  // alt (DB flat press, belt squat) has no "empty bar" equivalent, so it
  // skips the floor entirely.
  const applyMinWeight = !isAlt || !!day.supplementalAlt.barbell;
  const percentage = day.supplemental === "backoff" ? state.settings.deadliftBackoffPercentage : state.settings.bbbPercentage;
  return bbbSets(tm, weekIndex, percentage, roundingIncrement, day.lift, type, applyMinWeight, config.sets, config.targetReps).map((s) => ({
    ...s,
    completed: false,
  }));
}

function updateCycleBadge() {
  cycleBadge.textContent = cycleLabel(state.plan);
}

// Moves past an unused optional day once its nine days are over. Waits while
// a workout is in progress, so it can't change cycle underneath it.
function advancePlan() {
  if (state.currentSession) return;
  const plan = autoAdvance(state.plan, state.sessionLogs, dateKey(new Date()));
  if (plan !== state.plan) {
    state.plan = plan;
    persist();
  }
}

function applyTheme() {
  document.documentElement.setAttribute("data-theme", state.settings.theme === "system" ? "" : state.settings.theme);
}

function renderCurrentView() {
  advancePlan();
  updateCycleBadge();
  document.querySelectorAll(".tab-btn").forEach((btn) => btn.classList.toggle("active", btn.dataset.view === currentView));

  const ctx = { state, getState: () => state, actions, sync: { code: getSyncCode(), ...syncStatus } };

  if (currentView === "today") {
    renderToday(viewRoot, ctx);
  } else if (currentView === "history") {
    renderHistory(viewRoot, ctx);
  } else if (currentView === "calendar") {
    renderCalendar(viewRoot, ctx);
  } else if (currentView === "rehab") {
    renderRehab(viewRoot, ctx);
  } else if (currentView === "settings") {
    renderSettings(viewRoot, ctx);
  }
}

function showModal(innerHtml, wireFn) {
  modalRoot.innerHTML = `<div class="modal-backdrop" id="modal-backdrop"><div class="modal-sheet">${innerHtml}</div></div>`;
  const backdrop = document.getElementById("modal-backdrop");
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) closeModal();
  });
  wireFn?.(modalRoot);
}

function closeModal() {
  modalRoot.innerHTML = "";
}

function showToast(message) {
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = message;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2200);
}

function detailLine(label, weight, reps, completed) {
  const amount = [weight != null ? `${weight} lb` : null, reps != null ? `× ${reps}` : null].filter(Boolean).join(" ");
  const check = completed == null ? "" : `<span class="session-detail-check ${completed ? "yes" : "no"}">${completed ? "✓" : "✕"}</span>`;
  return `<div class="session-detail-line"><span>${escapeHtml(label)}</span><span>${amount} ${check}</span></div>`;
}

const SUPPLEMENTAL_LABELS = {
  fsl: "FSL",
  bbb: "Boring But Big",
  beltSquat: "Belt Squat",
  dbFlatPress: "DB Flat Press",
  hipThrust: "Hip Thrust", // retired as a supplemental alt, but old logs still carry this type
  seatedDbPress: "Seated DB Press",
  backoff: "Back-off",
};
function supplementalLabel(type) {
  return SUPPLEMENTAL_LABELS[type] || "Supplemental";
}

function planLogLabel(log) {
  const phase = log.phase === "deload" ? " · Deload" : "";
  return `${log.slot ? `Day ${log.slot}` : "Extra"} · ${log.location === "station" ? "Station" : "Gym"}${phase}`;
}

function renderSessionDetail(log) {
  const day = dayInfo(log.dayIndex);
  let html = `<h2>${escapeHtml(day.name)}</h2>
    <p class="set-meta">${new Date(log.date).toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" })}
    · Cycle ${log.cycleNumber ?? 1} · ${isPlanLog(log) ? planLogLabel(log) : `Week ${log.weekIndex}`}${log.completed ? "" : " · skipped"}</p>`;

  if (log.warmupSets?.length) {
    html += `<div class="session-detail-group"><h4>Warm-up</h4>${log.warmupSets
      .map((s, i) => detailLine(`Set ${i + 1}`, s.weight, s.actualReps ?? s.reps, s.completed))
      .join("")}</div>`;
  }
  if (log.mainSets?.length) {
    html += `<div class="session-detail-group"><h4>Main sets</h4>${log.mainSets
      .map((s, i) => detailLine(`Set ${i + 1}${s.isAmrap ? " (AMRAP)" : ""}`, s.weight, s.actualReps, s.completed))
      .join("")}</div>`;
  }
  if (log.supplementalSets?.length) {
    const label = supplementalLabel(log.supplementalSets[0].type);
    html += `<div class="session-detail-group"><h4>${label}</h4>${log.supplementalSets
      .map((s, i) => detailLine(`Set ${i + 1}`, s.weight, s.reps, s.completed))
      .join("")}</div>`;
  }
  if (log.accessorySets?.length) {
    const byExercise = new Map();
    for (const s of log.accessorySets) {
      if (!byExercise.has(s.exerciseName)) byExercise.set(s.exerciseName, []);
      byExercise.get(s.exerciseName).push(s);
    }
    for (const [name, sets] of byExercise) {
      html += `<div class="session-detail-group"><h4>${escapeHtml(name)}</h4>${sets
        .map((s, i) => detailLine(`Set ${i + 1}`, s.weight, s.reps, s.completed))
        .join("")}</div>`;
    }
  }
  if (log.notes) {
    html += `<div class="session-detail-group"><h4>Notes</h4><p>${escapeHtml(log.notes)}</p></div>`;
  }
  html += `<div class="btn-row"><button class="btn btn-primary btn-block" id="detail-edit">Edit this workout</button></div>
    <div class="btn-row"><button class="btn btn-block" id="detail-close">Close</button></div>`;
  return html;
}

function editSetRow(section, index, weight, reps, completed, fallbackLabel, targetInfo) {
  const fallback = fallbackLabel ?? "";
  return `
    <div class="set-row">
      <button class="set-check ${completed ? "done" : ""}" data-hedit-action="toggle" data-section="${section}" data-index="${index}" data-fallback="${escapeHtml(String(fallback))}" aria-label="Mark set complete">
        ${completed ? "✓" : escapeHtml(String(fallback))}
      </button>
      <div class="set-info">
        <div class="set-weight">
          <input class="set-input" type="number" step="2.5" value="${weight ?? ""}" data-hedit-action="weight" data-section="${section}" data-index="${index}" style="width:72px" /> lb
        </div>
        ${targetInfo ? `<div class="set-meta">${targetInfo}</div>` : ""}
      </div>
      <input class="set-input" type="number" value="${reps ?? ""}" data-hedit-action="reps" data-section="${section}" data-index="${index}" />
    </div>`;
}

function renderSessionEditForm(draft) {
  const day = dayInfo(draft.dayIndex);
  let html = `<h2>Edit — ${escapeHtml(day.name)}</h2>
    <p class="set-meta">${new Date(draft.date).toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" })}</p>
    <div class="field" style="flex-direction:row;align-items:center;gap:10px;display:flex;">
      <input type="checkbox" style="width:20px;height:20px;" id="hedit-completed" ${draft.completed ? "checked" : ""} />
      <label for="hedit-completed">Counted as completed (not skipped)</label>
    </div>`;

  if (draft.warmupSets?.length) {
    html += `<div class="session-detail-group"><h4>Warm-up</h4>${draft.warmupSets
      .map((s, i) => editSetRow("warmup", i, s.weight, s.actualReps ?? s.reps, s.completed, i + 1))
      .join("")}</div>`;
  }
  if (draft.mainSets?.length) {
    html += `<div class="session-detail-group"><h4>Main sets</h4>${draft.mainSets
      .map((s, i) => editSetRow("main", i, s.weight, s.actualReps, s.completed, i + 1, `${Math.round(s.percentage * 100)}%${s.isAmrap ? " AMRAP" : ""}`))
      .join("")}</div>`;
  }
  if (day.supplementalAlt) {
    const currentType = draft.supplementalSets?.[0]?.type || day.supplemental;
    html += `<div class="pill-tabs" style="margin-bottom:8px;">
      <button class="pill-tab ${currentType === day.supplemental ? "active" : ""}" data-hedit-action="set-supplemental-type" data-type="${day.supplemental}">${supplementalLabel(day.supplemental)}</button>
      <button class="pill-tab ${currentType === day.supplementalAlt.type ? "active" : ""}" data-hedit-action="set-supplemental-type" data-type="${day.supplementalAlt.type}">${escapeHtml(day.supplementalAlt.label)}</button>
    </div>`;
  }
  if (draft.supplementalSets?.length) {
    const label = supplementalLabel(draft.supplementalSets[0].type);
    html += `<div class="session-detail-group"><h4>${label}</h4>${draft.supplementalSets
      .map((s, i) => editSetRow("supp", i, s.weight, s.reps, s.completed, i + 1))
      .join("")}</div>`;
  }
  if (draft.accessorySets?.length) {
    const byExercise = new Map();
    for (const s of draft.accessorySets) {
      if (!byExercise.has(s.exerciseName)) byExercise.set(s.exerciseName, []);
      byExercise.get(s.exerciseName).push(s);
    }
    let n = 1;
    for (const [name, sets] of byExercise) {
      html += `<div class="session-detail-group"><h4>${escapeHtml(name)}</h4>${sets
        .map((s, i) => editSetRow("acc", draft.accessorySets.indexOf(s), s.weight, s.reps, s.completed, i + 1))
        .join("")}</div>`;
    }
  }
  html += `<div class="session-detail-group"><h4>Notes</h4><textarea id="hedit-notes" style="width:100%;min-height:72px;" placeholder="Notes">${escapeHtml(draft.notes || "")}</textarea></div>`;
  html += `<div class="btn-row"><button class="btn btn-primary btn-block" id="hedit-save">Save changes</button></div>
    <div class="btn-row"><button class="btn btn-block" id="hedit-cancel">Cancel</button></div>`;
  return html;
}

function arrayForSection(draft, section) {
  return { main: draft.mainSets, supp: draft.supplementalSets, warmup: draft.warmupSets, acc: draft.accessorySets }[section];
}

function wireSessionEditForm(root, draft) {
  root.querySelectorAll('[data-hedit-action="toggle"]').forEach((el) =>
    el.addEventListener("click", () => {
      const arr = arrayForSection(draft, el.dataset.section);
      const item = arr[Number(el.dataset.index)];
      item.completed = !item.completed;
      el.classList.toggle("done", item.completed);
      el.textContent = item.completed ? "✓" : el.dataset.fallback;
    })
  );
  root.querySelectorAll('[data-hedit-action="weight"]').forEach((el) =>
    el.addEventListener("change", () => {
      const arr = arrayForSection(draft, el.dataset.section);
      arr[Number(el.dataset.index)].weight = el.value === "" ? null : Number(el.value);
    })
  );
  root.querySelectorAll('[data-hedit-action="reps"]').forEach((el) =>
    el.addEventListener("change", () => {
      const arr = arrayForSection(draft, el.dataset.section);
      const item = arr[Number(el.dataset.index)];
      const val = el.value === "" ? null : Number(el.value);
      if (el.dataset.section === "main") item.actualReps = val;
      else item.reps = val;
    })
  );
  root.querySelectorAll('[data-hedit-action="set-supplemental-type"]').forEach((el) =>
    el.addEventListener("click", () => {
      const day = dayInfo(draft.dayIndex);
      const currentType = draft.supplementalSets?.[0]?.type || day.supplemental;
      if (currentType === el.dataset.type) return;
      // The set rows redraw below (different type = possibly different shape),
      // so sync whatever's already been typed/toggled elsewhere in the form
      // into draft first — those fields only otherwise sync at Save time.
      draft.completed = root.querySelector("#hedit-completed").checked;
      draft.notes = root.querySelector("#hedit-notes").value;
      draft.supplementalSets = supplementalSetsForType(el.dataset.type, day, draft.weekIndex);
      showModal(renderSessionEditForm(draft), (freshRoot) => wireSessionEditForm(freshRoot, draft));
    })
  );
  root.querySelector("#hedit-save").addEventListener("click", () => {
    draft.completed = root.querySelector("#hedit-completed").checked;
    draft.notes = root.querySelector("#hedit-notes").value;
    actions.saveEditedSession(draft);
  });
  root.querySelector("#hedit-cancel").addEventListener("click", () => closeModal());
}

function openSessionEditor(log) {
  const draft = JSON.parse(JSON.stringify(log));
  showModal(renderSessionEditForm(draft), (root) => wireSessionEditForm(root, draft));
}

function downloadFile(text, name) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** The plan's definition for an exercise in the current workout; null for anything added by hand. */
function planExercise(name) {
  return PLAN_DAYS[state.currentSession.dayIndex].accessories.find((ex) => exerciseNames(ex).includes(name)) || null;
}
function setsOf(name) {
  return state.currentSession.accessorySets.filter((s) => s.exerciseName === name).sort((a, b) => a.setIndex - b.setIndex);
}

const actions = {
  startPlanDay(dayIndex, place, done) {
    const start = () => {
      state.currentSession = buildPlanSession({ dayIndex, place, plan: state.plan, sessionLogs: state.sessionLogs });
      persist();
      done();
    };
    const open = state.currentSession;
    if (open && sessionTouched(open)) {
      if (open.dayIndex === dayIndex) return done();
      showModal(
        `<h2>${PLAN_DAYS[open.dayIndex].name} is still open</h2>
         <p class="set-meta">You've logged sets in it that aren't saved yet. Finish it first, or discard it to start ${PLAN_DAYS[dayIndex].name}.</p>
         <div class="btn-row"><button class="btn btn-primary btn-block" id="open-cancel">Go back</button></div>
         <div class="btn-row"><button class="btn btn-danger btn-block" id="open-discard">Discard it and start ${PLAN_DAYS[dayIndex].name}</button></div>`,
        (root) => {
          root.querySelector("#open-cancel").addEventListener("click", closeModal);
          root.querySelector("#open-discard").addEventListener("click", () => {
            closeModal();
            start();
          });
        }
      );
      return;
    }
    start();
  },
  switchPlace(place) {
    state.currentSession = switchPlace(state.currentSession, place, state.sessionLogs);
    persist();
    renderCurrentView();
  },
  togglePlanSet(name, setIndex) {
    const session = state.currentSession;
    const sets = setsOf(name);
    const position = sets.findIndex((s) => s.setIndex === setIndex);
    const entry = sets[position];
    entry.completed = !entry.completed;
    if (entry.completed) {
      const ex = planExercise(name);
      if (ex) {
        // Empty boxes log the grey hints that were showing in them.
        const hint = suggestion(state.sessionLogs, ex, name, session.location);
        if (entry.weight == null) entry.weight = hint.weight ?? hint.guess;
        if (entry.reps == null) entry.reps = repsHint(ex, hint, position);
      }
      startRestTimer(state.settings.planRestSec[ex?.rest] ?? state.settings.planRestSec.isolation, "rest");
    } else {
      delete entry.location;
    }
    persist();
    renderCurrentView();
  },
  // Returns the other set indexes it changed, so the screen can update them in place.
  setPlanValue(name, setIndex, field, value) {
    const sets = setsOf(name);
    const at = sets.findIndex((s) => s.setIndex === setIndex);
    sets[at][field] = value;
    const changed = [];
    if (field === "weight") {
      for (const s of sets.slice(at + 1)) {
        if (s.completed) continue;
        s.weight = value;
        changed.push(s.setIndex);
      }
    }
    persist();
    return changed;
  },
  addPlanSet(name) {
    const sets = setsOf(name);
    const last = sets[sets.length - 1];
    state.currentSession.accessorySets.push({ exerciseName: name, setIndex: last.setIndex + 1, weight: last.weight, reps: null, completed: false, extra: true });
    persist();
    renderCurrentView();
  },
  removePlanSet(name, setIndex) {
    state.currentSession.accessorySets = state.currentSession.accessorySets.filter((s) => !(s.exerciseName === name && s.setIndex === setIndex && s.extra));
    persist();
    renderCurrentView();
  },
  setPlanVariant(oldName, newName) {
    if (oldName === newName) return;
    const session = state.currentSession;
    const { weight } = suggestion(state.sessionLogs, planExercise(newName), newName, session.location);
    for (const s of setsOf(oldName)) {
      s.exerciseName = newName;
      if (!s.completed) s.weight = weight;
    }
    persist();
    renderCurrentView();
  },
  stopRest() {
    cancelRestTimer();
  },
  addOptional(name) {
    state.currentSession = addOptional(state.currentSession, name, state.sessionLogs);
    persist();
    renderCurrentView();
  },
  addMetcon() {
    state.currentSession.accessorySets.push({ exerciseName: METCON_NAME, setIndex: 0, calories: null, kbWeight: null, completed: false });
    persist();
    renderCurrentView();
  },
  savePlanWorkout() {
    const session = { ...state.currentSession, completed: true, date: new Date().toISOString() };
    state.sessionLogs.push(session);
    if (session.cycleNumber === state.plan.cycleNumber) state.plan = completeSlot(state.plan, session.slot);
    state.currentSession = null;
    cancelRestTimer();
    persist();
    showOverview();
    showToast(session.cycleNumber === state.plan.cycleNumber ? "Workout saved" : "Workout saved. New cycle started.");
    renderCurrentView();
    window.scrollTo(0, 0);
  },
  discardWorkout() {
    const discard = () => {
      state.currentSession = null;
      cancelRestTimer();
      persist();
      showOverview();
      renderCurrentView();
      window.scrollTo(0, 0);
    };
    if (!sessionTouched(state.currentSession)) return discard();
    showModal(
      `<h2>Discard this workout?</h2>
       <p class="set-meta">The sets you've logged in it won't be saved. Your earlier workouts aren't affected.</p>
       <div class="btn-row"><button class="btn btn-primary btn-block" id="keep-workout">Keep it</button></div>
       <div class="btn-row"><button class="btn btn-danger btn-block" id="discard-workout">Discard</button></div>`,
      (root) => {
        root.querySelector("#keep-workout").addEventListener("click", closeModal);
        root.querySelector("#discard-workout").addEventListener("click", () => {
          closeModal();
          discard();
        });
      }
    );
  },
  skipOptionalDay() {
    state.plan = startNextCycle(state.plan);
    persist();
    showToast("Next cycle started");
    renderCurrentView();
  },
  togglePlanDeload() {
    const isDeload = phaseFor(state.plan.cycleNumber, state.plan.deloadOverride) === "deload";
    state.plan = { ...state.plan, deloadOverride: !isDeload };
    if (state.currentSession && !sessionTouched(state.currentSession)) state.currentSession = null;
    persist();
    renderCurrentView();
  },
  setPlan(partial) {
    state.plan = { ...state.plan, ...partial };
    if (state.currentSession && !sessionTouched(state.currentSession)) state.currentSession = null;
    persist();
    renderCurrentView();
  },
  // Overtime, trades and vacation: marks one date Working or Off.
  editShift(key) {
    const pattern = isPatternShift(state.plan, key);
    const working = isWorking(state.plan, key);
    const set = (on) => {
      const shiftOverrides = { ...state.plan.shiftOverrides };
      if (on === pattern) delete shiftOverrides[key];
      else shiftOverrides[key] = on ? "on" : "off";
      closeModal();
      actions.setPlan({ shiftOverrides });
    };
    showModal(
      `<h2>${new Date(`${key}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</h2>
       <p class="set-meta">Normally ${pattern ? "a shift day" : "a day off"}. Working uses your station weights, Off uses your gym weights. Your workout order doesn't change.</p>
       <div class="btn-row"><button class="btn btn-block ${working ? "btn-primary" : ""}" id="shift-on">Working${working ? " ✓" : ""}</button>
       <button class="btn btn-block ${working ? "" : "btn-primary"}" id="shift-off">Off${working ? "" : " ✓"}</button></div>`,
      (root) => {
        root.querySelector("#shift-on").addEventListener("click", () => set(true));
        root.querySelector("#shift-off").addEventListener("click", () => set(false));
      }
    );
  },
  setPlanRest(category, value) {
    state.settings.planRestSec[category] = value;
    persist();
  },
  downloadBackup() {
    downloadFile(readBackup(), "tracker-backup-before-upper-lower.json");
  },
  // A "metcon"-kind accessory (the KB swing/assault bike EMOM) has no
  // sets/completion checkbox of its own — it's done once calories is
  // entered, so completed is derived here rather than toggled manually.
  setMetconValue(exerciseName, field, value) {
    const entry = state.currentSession.accessorySets.find((s) => s.exerciseName === exerciseName && s.setIndex === 0);
    entry[field] = value;
    entry.completed = entry.calories != null && entry.calories > 0;
    persist();
    renderCurrentView();
  },
  // Thin pass-through to timer.js's startEmomTimer — same name, but this is
  // the object-literal method `actions.startEmomTimer`, not a recursive
  // call; the bare reference inside resolves to the module-level import.
  startEmomTimer() {
    startEmomTimer();
  },
  // Ad hoc exercise added to just this session, beyond the day's fixed
  // accessory list. Remembers the name in state.customExercises so it shows
  // up in the "add exercise" dropdown on any future day too.
  addAdHocExercise(name) {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (!state.customExercises.includes(trimmed)) {
      state.customExercises = [...state.customExercises, trimmed].sort((a, b) => a.localeCompare(b));
    }
    const alreadyInSession = state.currentSession.accessorySets.some((s) => s.exerciseName === trimmed);
    if (!alreadyInSession) {
      const DEFAULT_SETS = 3;
      const newSets = Array.from({ length: DEFAULT_SETS }, (_, setIndex) => {
        const prefill = lastAccessoryLog(state.sessionLogs, trimmed, setIndex);
        return {
          exerciseName: trimmed,
          setIndex,
          weight: prefill?.weight ?? null,
          reps: prefill?.reps ?? null,
          completed: false,
        };
      });
      state.currentSession.accessorySets = [...state.currentSession.accessorySets, ...newSets];
    }
    persist();
    renderCurrentView();
  },
  removeAdHocExercise(exerciseName) {
    state.currentSession.accessorySets = state.currentSession.accessorySets.filter((s) => s.exerciseName !== exerciseName);
    persist();
    renderCurrentView();
  },
  updateNotes(text) {
    state.currentSession.notes = text;
    persist();
  },
  viewSessionsForDate(dateKey) {
    const logs = sessionsByDate(state.sessionLogs).get(dateKey) || [];
    if (logs.length === 0) return;
    if (logs.length === 1) {
      showModal(renderSessionDetail(logs[0]), (root) => {
        root.querySelector("#detail-close")?.addEventListener("click", closeModal);
        root.querySelector("#detail-edit")?.addEventListener("click", () => openSessionEditor(logs[0]));
      });
      return;
    }
    const listHtml = `<h2>${new Date(dateKey).toLocaleDateString()}</h2>
      <div class="btn-row" style="flex-direction:column;">
        ${logs.map((log, i) => `<button class="btn btn-block" data-log-index="${i}">${dayInfo(log.dayIndex).name}</button>`).join("")}
      </div>`;
    showModal(listHtml, (root) => {
      root.querySelectorAll("[data-log-index]").forEach((btn) =>
        btn.addEventListener("click", () => {
          const log = logs[Number(btn.dataset.logIndex)];
          showModal(renderSessionDetail(log), (r) => {
            r.querySelector("#detail-close")?.addEventListener("click", closeModal);
            r.querySelector("#detail-edit")?.addEventListener("click", () => openSessionEditor(log));
          });
        })
      );
    });
  },
  saveEditedSession(updatedLog) {
    const idx = state.sessionLogs.findIndex((l) => l.id === updatedLog.id);
    if (idx !== -1) state.sessionLogs[idx] = updatedLog;
    persist();
    closeModal();
    showToast("Workout updated");
    renderCurrentView();
  },
  setSetting(key, value) {
    state.settings[key] = value;
    persist();
    if (key === "theme") applyTheme();
    renderCurrentView();
  },
  addBodyweightEntry(date, weight) {
    state.bodyweightEntries.push({ date, weight });
    persist();
    renderCurrentView();
  },
  addBodyweightEntries(entries) {
    if (!entries.length) return;
    state.bodyweightEntries.push(...entries);
    persist();
    showToast(`Added ${entries.length} weigh-in${entries.length === 1 ? "" : "s"}`);
    renderCurrentView();
  },
  // Matches by date rather than a stored id — bodyweight entries have no id
  // of their own, and an exact-timestamp collision between two real entries
  // is vanishingly unlikely (removing both in that case is an acceptable,
  // simple tradeoff rather than adding an id to every entry for it).
  deleteBodyweightEntry(date) {
    state.bodyweightEntries = state.bodyweightEntries.filter((e) => e.date !== date);
    persist();
    renderCurrentView();
  },
  addCardioEntry(date, kind, machine, minutes) {
    state.cardioEntries.push({ id: `${Date.now()}`, date, kind, machine, minutes });
    persist();
    renderCurrentView();
  },
  deleteCardioEntry(id) {
    state.cardioEntries = state.cardioEntries.filter((e) => e.id !== id);
    persist();
    renderCurrentView();
  },
  // One tap from the Today screen; tapping again takes back only what that button logged.
  toggleRecovery(modality, minutes) {
    const today = entriesOn(state.rehabEntries, dateKey(new Date())).filter((e) => e.modality === modality);
    const mine = today.find((e) => e.quick);
    if (mine) state.rehabEntries = state.rehabEntries.filter((e) => e !== mine);
    else if (!today.length) state.rehabEntries.push({ id: `${Date.now()}`, date: new Date().toISOString(), modality, minutes, quick: true });
    persist();
    renderCurrentView();
  },
  addRehabEntry(date, modality, minutes) {
    state.rehabEntries.push({ id: `${Date.now()}`, date, modality, minutes });
    persist();
    renderCurrentView();
  },
  deleteRehabEntry(id) {
    state.rehabEntries = state.rehabEntries.filter((e) => e.id !== id);
    persist();
    renderCurrentView();
  },
  exportJSON() {
    downloadFile(exportStateJSON(state), `531-tracker-export-${new Date().toISOString().slice(0, 10)}.json`);
  },
  importJSON(text) {
    try {
      state = importStateJSON(text);
      persist();
      applyTheme();
      renderCurrentView();
      showToast("Data imported");
    } catch (err) {
      console.error(err);
      showToast("Import failed: invalid file");
    }
  },
  // This device becomes the source of truth for a brand-new sync code: it
  // seeds the cloud with this device's current data. Warn first if this
  // device looks empty — that's the classic "generated on the wrong device"
  // mistake, and it would make an empty copy the seed that other devices
  // then adopt.
  async generateAndLinkSyncCode() {
    if ((state.sessionLogs?.length ?? 0) === 0) {
      showModal(
        `<h2>No history on this device yet</h2>
         <p class="set-meta">Generating a code here makes THIS device's (currently empty) data the source of truth — linking your other device to it would replace its history with nothing. If your real data is on another device, cancel and use "Enter a code from another device" there instead.</p>
         <div class="btn-row"><button class="btn btn-block" id="gen-cancel">Cancel</button></div>
         <div class="btn-row"><button class="btn btn-danger btn-block" id="gen-anyway">Generate anyway</button></div>`,
        (root) => {
          root.querySelector("#gen-cancel").addEventListener("click", closeModal);
          root.querySelector("#gen-anyway").addEventListener("click", () => {
            closeModal();
            doGenerateAndLinkSyncCode();
          });
        }
      );
      return;
    }
    await doGenerateAndLinkSyncCode();
  },
  // Joining an EXISTING code (a second device): never push first, or this
  // device's un-synced local data would clobber the shared copy. Just start
  // watching — whatever's already in the cloud gets adopted immediately.
  linkSyncCode(code) {
    const trimmed = code.trim().toUpperCase();
    if (!trimmed) return;
    setSyncCodeLocally(trimmed);
    startWatchingCloud(trimmed);
    renderCurrentView();
  },
  unlinkSync() {
    unwatchCloud?.();
    unwatchCloud = null;
    setSyncCodeLocally(null);
    setSyncStatus("idle");
    renderCurrentView();
  },
  async forcePushToCloud() {
    const code = getSyncCode();
    if (!code) return;
    localUpdatedAt = Date.now();
    lastKnownRemoteUpdatedAt = localUpdatedAt;
    setSyncStatus("syncing");
    try {
      await pushToCloud(code, state, localUpdatedAt);
      setSyncStatus("synced", "Pushed this device's data to the cloud");
    } catch (err) {
      console.error(err);
      setSyncStatus("error", `Push failed: ${errorDetail(err)}`);
    }
    renderCurrentView();
  },
  async forcePullFromCloud() {
    const code = getSyncCode();
    if (!code) return;
    setSyncStatus("syncing");
    try {
      const payload = await pullFromCloud(code);
      if (payload && wouldLoseData(state, payload.state)) {
        setSyncStatus("idle");
        promptSyncConflict(payload);
        return;
      }
      if (payload) {
        adoptRemoteState(payload);
        setSyncStatus("synced", "Pulled the cloud's data onto this device");
      } else {
        setSyncStatus("error", "No data found for that sync code.");
      }
    } catch (err) {
      console.error(err);
      setSyncStatus("error", `Pull failed: ${errorDetail(err)}`);
    }
    renderCurrentView();
  },
};

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    currentView = btn.dataset.view;
    renderCurrentView();
  });
});

// Rest timer widget
const restTimerEl = document.getElementById("rest-timer");
const restTimerTime = document.getElementById("rest-timer-time");
const restTimerLabel = document.getElementById("rest-timer-label");
document.getElementById("rest-timer-cancel").addEventListener("click", () => cancelRestTimer());

subscribeRestTimer(({ remainingMs, label }) => {
  if (remainingMs > 0) {
    restTimerEl.hidden = false;
    restTimerTime.textContent = formatMs(remainingMs);
    restTimerLabel.textContent = label || "";
  } else {
    restTimerEl.hidden = true;
  }
});

// EMOM timer widget — a second floating bar (see the rest timer above), only
// visible while the 20-minute KB swing/assault bike EMOM is running.
const emomTimerEl = document.getElementById("emom-timer");
const emomTimerTime = document.getElementById("emom-timer-time");
const emomTimerLabel = document.getElementById("emom-timer-label");
document.getElementById("emom-timer-cancel").addEventListener("click", () => cancelEmomTimer());

subscribeEmomTimer((state) => {
  if (state) {
    emomTimerEl.hidden = false;
    emomTimerTime.textContent = formatMs(state.remainingMs);
    emomTimerLabel.textContent = `Min ${state.minuteNumber}/${state.totalMinutes} · ${state.phase}`;
  } else {
    emomTimerEl.hidden = true;
  }
});

applyTheme();
renderCurrentView();
initCloudSync();
