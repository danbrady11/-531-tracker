import { REHAB_MODALITIES } from "../rehab-meta.js";
import { dateKey } from "../plan.js";
import { MACHINES, CARDIO_KINDS, ZONE2_GOAL, minutesThisCycle, minutesThisWeek, entryDateText, newestFirst, kindLabel, machineLabel } from "../cardio.js";

function modalityLabel(key) {
  return REHAB_MODALITIES.find((m) => m.key === key)?.label || key;
}

function modalityColorVar(key) {
  return REHAB_MODALITIES.find((m) => m.key === key)?.colorVar || "--text-muted";
}

export function renderRehab(root, ctx) {
  const { state } = ctx;

  root.innerHTML = `
    ${cardioCards(state)}
    <div class="card">
      <h3>Log recovery</h3>
      <div class="field-row">
        <div class="field">
          <label>Modality</label>
          <select class="set-input" style="width:100%" id="rehab-modality">
            ${REHAB_MODALITIES.map((m) => `<option value="${m.key}">${m.label}</option>`).join("")}
          </select>
        </div>
        <div class="field">
          <label>Minutes</label>
          <input class="set-input" style="width:100%" type="number" step="1" min="0" id="rehab-minutes" />
        </div>
      </div>
      <div class="field">
        <label>Date</label>
        <input class="set-input" style="width:100%" type="date" id="rehab-date" value="${dateKey(new Date())}" />
      </div>
      <button class="btn btn-primary btn-block" id="rehab-add">Log session</button>
    </div>

    <div class="card">
      <h3>Recovery, last 7 days</h3>
      <div id="rehab-weekly"></div>
    </div>

    <div class="card">
      <h3>Recent recovery</h3>
      <div id="rehab-list"></div>
    </div>
  `;

  renderWeeklyTotals(root, state);
  renderRecentList(root, state, ctx);

  root.querySelector("#cardio-add").addEventListener("click", () => {
    const minutes = Number(root.querySelector("#cardio-log-minutes").value);
    const key = root.querySelector("#cardio-date").value;
    if (!(minutes > 0) || !key) return;
    const date = key === dateKey(new Date()) ? new Date() : new Date(`${key}T12:00:00`);
    ctx.actions.addCardioEntry(date.toISOString(), root.querySelector("#cardio-kind").value, root.querySelector("#cardio-log-machine").value, minutes);
  });
  root.querySelectorAll('[data-action="delete-cardio"]').forEach((el) => el.addEventListener("click", () => ctx.actions.deleteCardioEntry(el.dataset.id)));

  root.querySelector("#rehab-add")?.addEventListener("click", () => {
    const modality = root.querySelector("#rehab-modality").value;
    const minutes = Number(root.querySelector("#rehab-minutes").value);
    const date = root.querySelector("#rehab-date").value;
    if (!minutes || !date) return;
    ctx.actions.addRehabEntry(new Date(date).toISOString(), modality, minutes);
  });
}

/** Zone 2 against the cycle goal, a form for any date, and recent sessions. */
function cardioCards(state) {
  const todayKey = dateKey(new Date());
  const totals = minutesThisCycle("kind", state.cardioEntries, state.plan, todayKey);
  const zone2 = totals.zone2 || 0;
  const options = (list) => list.map((x) => `<option value="${x.key}">${x.label}</option>`).join("");
  const recent = newestFirst(state.cardioEntries).slice(0, 20);
  return `<div class="card">
      <h3>Log cardio</h3>
      <div class="field-row">
        <div class="field"><label for="cardio-kind">Type</label><select class="set-input" style="width:100%" id="cardio-kind">${options(CARDIO_KINDS)}</select></div>
        <div class="field"><label for="cardio-log-machine">Machine</label><select class="set-input" style="width:100%" id="cardio-log-machine">${options(MACHINES)}</select></div>
      </div>
      <div class="field-row">
        <div class="field"><label for="cardio-log-minutes">Minutes</label><input class="set-input" style="width:100%" type="number" inputmode="numeric" step="1" min="1" id="cardio-log-minutes" /></div>
        <div class="field"><label for="cardio-date">Date</label><input class="set-input" style="width:100%" type="date" id="cardio-date" value="${todayKey}" /></div>
      </div>
      <button class="btn btn-primary btn-block" id="cardio-add">Log cardio</button>
    </div>
    <div class="card">
      <h3>Cardio this cycle</h3>
      <div class="muscle-row"><span>Zone 2</span><span class="muscle-track"><span style="width:${Math.min(100, (zone2 / ZONE2_GOAL) * 100)}%;background:var(--rehab)"></span></span><span class="muscle-count">${zone2} / ${ZONE2_GOAL} min</span></div>
      ${totals.hard ? `<div class="muscle-row"><span>Hard</span><span></span><span class="muscle-count">${totals.hard} min</span></div>` : ""}
      ${recent.length ? `<h3 style="margin-top:16px;">Recent cardio</h3>` : ""}
      ${recent
        .map((e) => `<div class="bw-row"><span>${entryDateText(e)}</span><span>${kindLabel(e.kind)} · ${machineLabel(e.machine)} · ${e.minutes} min</span><button class="btn btn-sm btn-ghost" data-action="delete-cardio" data-id="${e.id}" aria-label="Delete entry">✕</button></div>`)
        .join("")}
    </div>`;
}

function renderWeeklyTotals(root, state) {
  const totals = minutesThisWeek("modality", state.rehabEntries, dateKey(new Date()));
  root.querySelector("#rehab-weekly").innerHTML = REHAB_MODALITIES.map(
    (m) =>
      `<div class="bw-row">
        <span><span class="legend-swatch" style="background:var(${m.colorVar});margin-right:6px"></span> ${m.label}</span>
        <span>${totals[m.key] || 0} min</span>
      </div>`
  ).join("");
}

function renderRecentList(root, state, ctx) {
  const list = root.querySelector("#rehab-list");
  if (state.rehabEntries.length === 0) {
    list.innerHTML = `<div class="empty-state">No rehab sessions logged yet.</div>`;
    return;
  }
  const recent = newestFirst(state.rehabEntries).slice(0, 20);
  list.innerHTML = recent
    .map(
      (e) =>
        `<div class="bw-row">
          <span><span class="legend-swatch" style="background:var(${modalityColorVar(e.modality)});margin-right:6px"></span> ${entryDateText(e)}</span>
          <span>${modalityLabel(e.modality)} · ${e.minutes} min</span>
          <button class="btn btn-sm btn-ghost" data-action="delete-rehab" data-id="${e.id}" aria-label="Delete entry">✕</button>
        </div>`
    )
    .join("");

  list.querySelectorAll('[data-action="delete-rehab"]').forEach((el) =>
    el.addEventListener("click", () => ctx.actions.deleteRehabEntry(el.dataset.id))
  );
}
