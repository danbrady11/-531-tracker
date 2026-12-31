import { bodyweightRollingAverage, combinedLiftMetricSeries, parseBulkWeightEntries, metconHistory } from "../state.js";
import { drawLineChart, drawMultiLineChart } from "../chart.js";
import { LIFT_META, CHART_LIFT_ORDER } from "../lift-meta.js";
import { dateKey, MUSCLES, LOWER_MUSCLES, METCON_NAME, plannedSets, doneSets, phaseFor, progressLists, exerciseHistory } from "../plan.js";
import { entryKey, entryDateText } from "../cardio.js";
import { escapeHtml, weightText } from "./today.js";

// Charted by best reps rather than estimated max, since the logged weight is
// only what was added to bodyweight.
const BODYWEIGHT_EXERCISES = new Set(["Neutral-grip pull-ups", "Weighted pull-ups", "Chin-ups", "Dips (bodyweight)", "Weighted dips", "Swiss ball leg curl"]);

// Pull-ups across programs, total reps per workout.
const PULLUP_META = {
  "Neutral-grip pull-ups": { label: "Neutral-grip", colorVar: "--accent" },
  "Weighted pull-ups": { label: "Pull-ups", colorVar: "--pink" },
  "Chin-ups": { label: "Chin-ups", colorVar: "--rehab" },
};

function shortDate(iso) {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

let liftMetric = "e1rm"; // 'e1rm' | 'volume'
let chosenExercise = "Bench press";

export function renderHistory(root, ctx) {
  const { state } = ctx;

  root.innerHTML = `
    ${cycleCards(state)}

    <div class="card">
      <h3>Exercise progress</h3>
      <div class="field"><label for="exercise-pick">Exercise</label><select id="exercise-pick"></select></div>
      <div class="chart-wrap"><canvas class="chart-canvas" id="exercise-chart"></canvas></div>
      <div class="set-meta" id="exercise-note" style="margin-top:6px;"></div>
    </div>

    <div class="card">
      <h3>5/3/1 lifts (Aug–Dec 2026)</h3>
      <div class="pill-tabs" id="metric-tabs">
        <button class="pill-tab ${liftMetric === "e1rm" ? "active" : ""}" data-metric="e1rm">Est. 1RM</button>
        <button class="pill-tab ${liftMetric === "volume" ? "active" : ""}" data-metric="volume">Volume</button>
      </div>
      <div class="chart-wrap"><canvas class="chart-canvas" id="lift-chart"></canvas></div>
      <div id="lift-chart-empty"></div>
      <div class="chart-legend" id="lift-legend"></div>
    </div>

    <div class="card">
      <h3>Pull-up reps per workout</h3>
      <div class="chart-wrap"><canvas class="chart-canvas" id="pullup-chinup-chart"></canvas></div>
      <div id="pullup-chinup-chart-empty"></div>
      <div class="chart-legend" id="pullup-chinup-legend"></div>
    </div>

    <div class="card">
      <h3>Metcon: KB swing / Assault bike EMOM</h3>
      <div class="chart-wrap"><canvas class="chart-canvas" id="metcon-chart"></canvas></div>
      <div id="metcon-chart-empty"></div>
      <div id="metcon-list" style="margin-top:8px;"></div>
    </div>

    <div class="card">
      <h3>Bodyweight</h3>
      <div class="field-row">
        <div class="field">
          <label>Weight (lb)</label>
          <input class="set-input" style="width:100%" type="number" step="0.1" id="bw-weight" />
        </div>
        <div class="field">
          <label>Date</label>
          <input class="set-input" style="width:100%" type="date" id="bw-date" value="${dateKey(new Date())}" />
        </div>
      </div>
      <button class="btn btn-primary btn-block" id="bw-add">Log weight</button>
      <div class="chart-wrap" style="margin-top:14px;"><canvas class="chart-canvas" id="bw-chart"></canvas></div>
      <div id="bw-list" style="margin-top:8px;"></div>
      <hr style="border:none;border-top:1px solid var(--border);margin:14px 0;" />
      <div class="field">
        <label>Bulk add (one per line: YYYY-MM-DD weight)</label>
        <textarea id="bw-bulk" style="width:100%;min-height:100px;" placeholder="2026-09-19 230.2"></textarea>
      </div>
      <button class="btn btn-sm" id="bw-bulk-add">Add all</button>
      <div id="bw-bulk-result" class="set-meta" style="margin-top:6px;"></div>
    </div>
  `;

  renderExerciseChart(root, state);
  renderLiftChart(root, state);
  renderPullupChinupChart(root, state);
  renderMetconHistory(root, state);
  renderBodyweight(root, state, ctx);

  root.querySelectorAll("#metric-tabs .pill-tab").forEach((btn) =>
    btn.addEventListener("click", () => {
      liftMetric = btn.dataset.metric;
      renderHistory(root, ctx);
    })
  );

  root.querySelector("#bw-add")?.addEventListener("click", () => {
    const weight = Number(root.querySelector("#bw-weight").value);
    const date = root.querySelector("#bw-date").value;
    if (!weight || !date) return;
    ctx.actions.addBodyweightEntry(new Date(date).toISOString(), weight);
  });

  root.querySelector("#bw-bulk-add")?.addEventListener("click", () => {
    const textarea = root.querySelector("#bw-bulk");
    const entries = parseBulkWeightEntries(textarea.value);
    if (!entries.length) {
      root.querySelector("#bw-bulk-result").textContent = "No valid lines found — expected \"YYYY-MM-DD weight\" per line.";
      return;
    }
    ctx.actions.addBodyweightEntries(entries);
  });
}

/** This cycle's sets per muscle, plus what's stuck and what went up. */
function cycleCards(state) {
  const { plan, sessionLogs } = state;
  const planned = plannedSets(phaseFor(plan.cycleNumber, plan.deloadOverride));
  const done = doneSets(sessionLogs, plan.cycleNumber);
  const bars = MUSCLES.map((m) => {
    const pct = planned[m] ? Math.min(100, (done[m] / planned[m]) * 100) : 0;
    return `<div class="muscle-row"><span>${m}</span><span class="muscle-track"><span style="width:${pct}%;background:var(${LOWER_MUSCLES.has(m) ? "--pink" : "--indigo"})"></span></span><span class="muscle-count">${done[m]} / ${planned[m]}</span></div>`;
  }).join("");
  const { stuck, up } = progressLists(sessionLogs, plan.cycleNumber);
  const list = (title, note, rows) => (rows.length ? `<div class="card"><h3>${title}</h3>${note ? `<div class="set-meta" style="margin-bottom:6px;">${note}</div>` : ""}${rows.join("")}</div>` : "");
  return `<div class="card"><h3>Hard sets this cycle</h3>${bars}</div>
    ${list("Stuck", "Same weight, no more reps, three workouts running", stuck.map((x) => `<div class="bw-row"><span>${escapeHtml(x.label)}</span><span class="warn">${weightText(x.weight, x.bodyweight)} × ${x.reps.join(", ")}</span></div>`))}
    ${list("Went up this cycle", "", up.map((x) => `<div class="bw-row"><span>${escapeHtml(x.label)}</span><span class="up">${weightText(x.from, x.bodyweight)} → ${weightText(x.to, x.bodyweight)}</span></div>`))}`;
}

function renderExerciseChart(root, state) {
  const history = exerciseHistory(state.sessionLogs);
  const pick = root.querySelector("#exercise-pick");
  const names = [...history.keys()].sort((a, b) => a.localeCompare(b));
  if (!names.length) {
    pick.closest(".card").hidden = true;
    return;
  }
  if (!history.has(chosenExercise)) chosenExercise = names[0];
  pick.innerHTML = names.map((n) => `<option value="${escapeHtml(n)}" ${n === chosenExercise ? "selected" : ""}>${escapeHtml(n)}</option>`).join("");
  const draw = () => {
    const entries = history.get(chosenExercise);
    const byReps = BODYWEIGHT_EXERCISES.has(chosenExercise) || entries.every((e) => !e.e1rm);
    drawLineChart(root.querySelector("#exercise-chart"), entries.map((e) => ({ label: shortDate(e.date), value: byReps ? e.reps : e.e1rm })), { suffix: byReps ? "" : " lb" });
    root.querySelector("#exercise-note").textContent = byReps ? "Best set's reps, by workout." : "Estimated 1-rep max from your best set, by workout. Machines at different places aren't comparable.";
  };
  draw();
  pick.addEventListener("change", () => {
    chosenExercise = pick.value;
    draw();
  });
}

function renderLiftChart(root, state) {
  const { xLabels, series } = combinedLiftMetricSeries(state.sessionLogs, liftMetric);
  const canvas = root.querySelector("#lift-chart");
  const orderedSeries = CHART_LIFT_ORDER.map((lift) => series.find((s) => s.lift === lift)).filter(Boolean);
  const hasData = orderedSeries.some((s) => s.values.some((v) => v != null));

  canvas.hidden = !hasData;
  if (hasData) {
    drawMultiLineChart(canvas, {
      xLabels,
      series: orderedSeries.map((s) => ({ ...s, colorVar: LIFT_META[s.lift].colorVar })),
      suffix: liftMetric === "e1rm" ? " lb" : "",
    });
  }
  root.querySelector("#lift-chart-empty").innerHTML = hasData
    ? ""
    : `<div class="empty-state">No main-lift sessions logged yet.</div>`;

  root.querySelector("#lift-legend").innerHTML = CHART_LIFT_ORDER.map(
    (lift) =>
      `<span class="legend-item"><span class="legend-swatch" style="background:var(${LIFT_META[lift].colorVar})"></span>${LIFT_META[lift].label}</span>`
  ).join("");
}

function renderPullupChinupChart(root, state) {
  // By date, not by cycle and week: cycle numbers start over with each program.
  const names = Object.keys(PULLUP_META);
  const logs = state.sessionLogs
    .filter((l) => l.completed)
    .sort((a, b) => new Date(a.date) - new Date(b.date))
    .map((l) => ({
      date: l.date,
      reps: names.map((n) => (l.accessorySets || []).filter((x) => x.exerciseName === n && x.completed && x.reps).reduce((t, x) => t + x.reps, 0) || null),
    }))
    .filter((l) => l.reps.some((x) => x != null));
  const canvas = root.querySelector("#pullup-chinup-chart");
  const hasData = logs.length > 0;
  const used = names.map((name, i) => ({ name, values: logs.map((l) => l.reps[i]) })).filter((x) => x.values.some((v) => v != null));
  canvas.hidden = !hasData;
  if (hasData) {
    drawMultiLineChart(canvas, {
      xLabels: logs.map((l) => shortDate(l.date)),
      series: used.map((x) => ({ ...x, colorVar: PULLUP_META[x.name].colorVar })),
      suffix: "",
    });
  }
  root.querySelector("#pullup-chinup-chart-empty").innerHTML = hasData ? "" : `<div class="empty-state">No pull-ups logged yet.</div>`;
  root.querySelector("#pullup-chinup-legend").innerHTML = used
    .map((x) => `<span class="legend-item"><span class="legend-swatch" style="background:var(${PULLUP_META[x.name].colorVar})"></span>${PULLUP_META[x.name].label}</span>`)
    .join("");
}

function renderMetconHistory(root, state) {
  const entries = metconHistory(state.sessionLogs, METCON_NAME);
  const canvas = root.querySelector("#metcon-chart");
  const points = entries.map((e) => ({ label: shortDate(e.date), value: e.calories }));
  canvas.hidden = points.length === 0;
  if (points.length) drawLineChart(canvas, points, { suffix: " cal" });
  root.querySelector("#metcon-chart-empty").innerHTML = points.length
    ? ""
    : `<div class="empty-state">No metcon sessions logged yet.</div>`;

  const list = root.querySelector("#metcon-list");
  list.innerHTML = [...entries]
    .reverse()
    .slice(0, 10)
    .map(
      (e) =>
        `<div class="bw-row">
          <span>${new Date(e.date).toLocaleDateString()}</span>
          <span>${e.calories} cal${e.kbWeight != null ? ` <span class="set-meta">(KB ${e.kbWeight} lb)</span>` : ""}</span>
        </div>`
    )
    .join("");
}

function renderBodyweight(root, state, ctx) {
  const averaged = bodyweightRollingAverage(state.bodyweightEntries);
  const canvas = root.querySelector("#bw-chart");
  const points = averaged.map((e) => ({ label: shortDate(`${entryKey(e)}T12:00:00`), value: e.rollingAverage }));
  canvas.hidden = points.length === 0;
  if (points.length) drawLineChart(canvas, points, { suffix: " lb" });

  const list = root.querySelector("#bw-list");
  if (averaged.length === 0) {
    list.innerHTML = `<div class="empty-state">No bodyweight entries yet.</div>`;
    return;
  }
  const recent = [...averaged].reverse().slice(0, 10);
  list.innerHTML = recent
    .map(
      (e) =>
        `<div class="bw-row">
          <span>${entryDateText(e)}</span>
          <span>${e.weight} lb <span class="set-meta">(7d avg ${e.rollingAverage})</span></span>
          <button class="btn btn-sm btn-ghost" data-action="delete-bw" data-date="${e.date}" aria-label="Delete entry">✕</button>
        </div>`
    )
    .join("");

  list.querySelectorAll('[data-action="delete-bw"]').forEach((el) =>
    el.addEventListener("click", () => ctx.actions.deleteBodyweightEntry(el.dataset.date))
  );
}
