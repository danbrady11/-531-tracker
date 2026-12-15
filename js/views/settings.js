import { SCHEDULE, PLAN_DAYS, nextSlot, blockPosition, phaseFor } from "../plan.js";
import { readBackup } from "../storage.js";

const REST_LABELS = [
  ["heavy", "Squat, RDL"],
  ["press", "Presses, pull-ups"],
  ["compound", "Rows, pulldown, dips, split squat"],
  ["isolation", "Arms, flys, leg machines"],
  ["small", "Raises, calves, abs"],
];

function syncStatusLabel(sync) {
  if (sync.state === "syncing") return "Syncing…";
  if (sync.state === "error") return sync.message || "Sync error";
  if (sync.state === "synced") return sync.message || "Synced";
  return "Not yet synced";
}

export function renderSettings(root, ctx) {
  const { state, sync } = ctx;
  const s = state.settings;

  const { plan } = state;
  const next = nextSlot(plan);
  const phase = { ramp: "first cycle, one less set per exercise", hard: `building cycle ${blockPosition(plan.cycleNumber)} of 5`, deload: "deload" }[phaseFor(plan.cycleNumber, plan.deloadOverride)];

  root.innerHTML = `
    <div class="card">
      <h3>Your plan</h3>
      <div class="field">
        <label for="plan-start">First shift day of a cycle (day 1)</label>
        <input type="date" id="plan-start" value="${plan.startDate}" />
      </div>
      <div class="field-row">
        <div class="field">
          <label for="plan-next">Up next</label>
          <select id="plan-next">
            ${SCHEDULE.filter((x) => x.day).map((x) => `<option value="${x.slot}" ${x.slot === next.slot ? "selected" : ""}>Day ${x.slot}: ${PLAN_DAYS[x.day].name}</option>`).join("")}
          </select>
        </div>
        <div class="field">
          <label for="plan-cycle">Cycle number</label>
          <input id="plan-cycle" type="number" inputmode="numeric" min="1" value="${plan.cycleNumber}" />
        </div>
      </div>
      <div class="set-meta">Now: ${phase}. For overtime or time off, tap a day on the Today screen instead of changing the date here.</div>
    </div>

    <div class="card">
      <h3>App</h3>
      <div class="field-row">
        <div class="field">
          <label for="bar-weight">Bar weight (lb)</label>
          <input id="bar-weight" type="number" step="5" value="${s.barWeight}" data-action="setting" data-key="barWeight" />
        </div>
        <div class="field">
          <label for="theme">Theme</label>
          <select id="theme" data-action="setting" data-key="theme">
            <option value="system" ${s.theme === "system" ? "selected" : ""}>System</option>
            <option value="light" ${s.theme === "light" ? "selected" : ""}>Light</option>
            <option value="dark" ${s.theme === "dark" ? "selected" : ""}>Dark</option>
          </select>
        </div>
      </div>
    </div>

    <div class="card">
      <h3>Rest timers (sec)</h3>
      <div class="set-meta" style="margin-bottom:8px;">Starts by itself when you check off a set.</div>
      ${REST_LABELS.map(([key, label]) => `<div class="bw-row" style="align-items:center;"><label for="rest-${key}">${label}</label><input class="set-input" style="width:80px" id="rest-${key}" type="number" step="15" min="0" value="${s.planRestSec[key]}" data-action="plan-rest" data-category="${key}" /></div>`).join("")}
    </div>

    <div class="card">
      <h3>Cloud Sync</h3>
      ${
        sync.code
          ? `
        <div class="set-meta" style="margin-bottom:8px;">Sync code</div>
        <div style="font-size:1.3rem;font-weight:700;letter-spacing:0.08em;margin-bottom:10px;">${sync.code}</div>
        <div class="sync-status sync-status-${sync.state}">${syncStatusLabel(sync)}</div>
        <div class="btn-row">
          <button class="btn btn-sm" data-action="sync-force-push">Push to cloud</button>
          <button class="btn btn-sm" data-action="sync-force-pull">Pull from cloud</button>
        </div>
        <div class="btn-row">
          <button class="btn btn-sm btn-danger" data-action="sync-unlink">Unlink this device</button>
        </div>
      `
          : `
        <p class="set-meta">Link this device to keep training data in sync with another device (e.g. phone + desktop) automatically.</p>
        <div class="btn-row">
          <button class="btn btn-primary btn-block" data-action="sync-generate">Generate new code (this is your main device)</button>
        </div>
        <div class="field" style="margin-top:14px;">
          <label>Or enter a code from another device</label>
          <div style="display:flex;gap:8px;">
            <input class="set-input" style="flex:1;text-transform:uppercase;" id="sync-code-input" placeholder="ABC123" maxlength="8" />
            <button class="btn" data-action="sync-link">Link</button>
          </div>
        </div>
      `
      }
    </div>

    <div class="card">
      <h3>Data</h3>
      <div class="btn-row">
        <button class="btn btn-block" data-action="export-json">Export JSON</button>
      </div>
      ${readBackup() ? `<div class="btn-row"><button class="btn btn-block" data-action="download-backup">Download backup from before this plan</button></div>` : ""}
      <div class="btn-row">
        <label class="btn btn-block" style="cursor:pointer;">
          Import JSON
          <input type="file" accept="application/json" data-action="import-json" style="display:none" />
        </label>
      </div>
    </div>
  `;

  root.querySelector("#plan-start").addEventListener("change", (e) => e.target.value && ctx.actions.setPlan({ startDate: e.target.value }));
  root.querySelector("#plan-next").addEventListener("change", (e) =>
    ctx.actions.setPlan({ doneSlots: SCHEDULE.filter((x) => x.day && x.slot < Number(e.target.value)).map((x) => x.slot) })
  );
  root.querySelector("#plan-cycle").addEventListener("change", (e) =>
    ctx.actions.setPlan({ cycleNumber: Math.max(1, Math.round(Number(e.target.value)) || 1), deloadOverride: null })
  );
  root.querySelectorAll('[data-action="plan-rest"]').forEach((el) =>
    el.addEventListener("change", () => ctx.actions.setPlanRest(el.dataset.category, Math.max(0, Number(el.value) || 0)))
  );
  root.querySelector('[data-action="download-backup"]')?.addEventListener("click", () => ctx.actions.downloadBackup());

  root.querySelectorAll('[data-action="setting"]').forEach((el) =>
    el.addEventListener("change", () => ctx.actions.setSetting(el.dataset.key, el.type === "number" ? Number(el.value) : el.value))
  );
  root.querySelector('[data-action="sync-generate"]')?.addEventListener("click", () => ctx.actions.generateAndLinkSyncCode());
  root.querySelector('[data-action="sync-link"]')?.addEventListener("click", () => {
    const val = root.querySelector("#sync-code-input")?.value || "";
    ctx.actions.linkSyncCode(val);
  });
  root.querySelector('[data-action="sync-unlink"]')?.addEventListener("click", () => ctx.actions.unlinkSync());
  root.querySelector('[data-action="sync-force-push"]')?.addEventListener("click", () => ctx.actions.forcePushToCloud());
  root.querySelector('[data-action="sync-force-pull"]')?.addEventListener("click", () => ctx.actions.forcePullFromCloud());

  root.querySelector('[data-action="export-json"]')?.addEventListener("click", () => ctx.actions.exportJSON());
  root.querySelector('[data-action="import-json"]')?.addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => ctx.actions.importJSON(reader.result);
    reader.readAsText(file);
  });
}
