(function () {
  const state = {
    profile: "personal",
    fy: "FY2025-26",
    financialYears: ["FY2025-26", "FY2024-25"],
    docType: "payslip",
    atoCat: "INCOME",
    filter: "all",
    rules: [],
    templates: {},
    records: [],
    backups: [],
    currentRecord: null,
    vault: null,
    workspaceRoot: "",
    pendingForceFile: null,
    engineMode: null // "server" (local C# backend) or "browser" (Vercel static IndexedDB engine)
  };

  const $ = (id) => document.getElementById(id);

  async function detectEngineMode() {
    if (state.engineMode) return state.engineMode;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 1500);
      const resp = await fetch("/api/health", { signal: ctrl.signal, cache: "no-store" });
      clearTimeout(timer);
      if (resp.ok && (resp.headers.get("content-type") || "").includes("json")) {
        const j = await resp.json();
        if (j && j.ok) {
          state.engineMode = "server";
          updateModeUi();
          return state.engineMode;
        }
      }
    } catch {}
    state.engineMode = window.AtoBrowserEngine ? "browser" : "server";
    updateModeUi();
    return state.engineMode;
  }

  function updateModeUi() {
    const badge = $("modeBadge");
    if (state.engineMode === "browser") {
      if (badge) badge.textContent = "v2 · Browser-Local (IndexedDB + AES-256-GCM + TOTP)";
      const importBtn = $("btnImportBackup");
      if (importBtn) importBtn.classList.remove("hidden");
      const agyBtn = $("btnCopyAgyPrompt");
      if (agyBtn) agyBtn.classList.add("hidden");
      const agyHint = $("agySkillHint");
      if (agyHint) agyHint.textContent = "Enter your own optional Gemini API key above for 1-shot image/PDF extraction, or enter/edit fields manually on the right (0 tokens).";
      const cryptoNote = $("vaultCryptoNote");
      if (cryptoNote) {
        cryptoNote.innerHTML = "Browser-local cryptography: <strong>Master Passphrase (≥ 12 chars, 200k PBKDF2-SHA256)</strong> + <strong>AES-256-GCM</strong> + <strong>RFC 6238 6-digit TOTP</strong> stored solely in your browser's isolated IndexedDB vault store (never uploaded to any server).";
      }
      const secNote = $("vaultSecurityModelNote");
      if (secNote) {
        secNote.innerHTML = "<strong>Honest Security Model (Browser-Local / Vercel Mode):</strong> All data stays on this device inside your browser's IndexedDB. Vault secrets are encrypted with Web Crypto AES-256-GCM using a key derived in RAM from your ≥ 12-char Passphrase + verified by 6-digit TOTP. Use <em>Create Backup Snapshot → Download (.json)</em> regularly to keep an offline copy (the encrypted vault is excluded from standard backups).";
      }
    } else if (badge) {
      badge.textContent = "v2 · Local Windows · DPAPI + TOTP · Antigravity";
    }
  }

  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  function showToast(msg, isErr) {
    const t = $("toast");
    t.textContent = msg;
    t.style.background = isErr ? "#991b1b" : "#1e293b";
    t.classList.remove("hidden");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => t.classList.add("hidden"), 4800);
  }

  async function api(path, method, body) {
    const mode = await detectEngineMode();
    const sep = path.includes("?") ? "&" : "?";
    const url = path + sep + "profile=" + encodeURIComponent(state.profile) + "&fy=" + encodeURIComponent(state.fy);
    if (mode === "browser" && window.AtoBrowserEngine) {
      return await window.AtoBrowserEngine.handleApi(url, method || "GET", body);
    }
    const opts = { method: method || "GET", headers: {} };
    if (body !== undefined) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    const resp = await fetch(url, opts);
    const data = await resp.json().catch(() => ({ error: "Invalid server response" }));
    if (!resp.ok) throw new Error(data.error || ("HTTP " + resp.status));
    return data;
  }

  function fmtAud(val) {
    if (val === null || val === undefined || isNaN(Number(val))) return "—";
    return "$" + Number(val).toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function switchTab(tabName) {
    document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tabName));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === "tab-" + tabName));
    if (tabName === "mytax") { loadMyTax(); loadEvidence(); }
    if (tabName === "rules") { renderRules(); loadBackups(); loadAudit(); }
    if (tabName === "vault") loadVaultStatus();
  }

  async function bootstrap() {
    try {
      const data = await api("/api/bootstrap");
      state.rules = data.rules || [];
      state.templates = data.templates || {};
      state.vault = data.vault || {};
      state.backups = data.backups || [];
      state.workspaceRoot = data.workspace_root || "";
      state.financialYears = data.financial_years || ["FY2025-26", "FY2024-25"];
      if (!state.financialYears.includes(state.fy) && state.financialYears.length > 0) state.fy = state.financialYears[0];

      $("profileSelect").innerHTML = (data.profiles || ["personal"])
        .map((p) => `<option value="${esc(p)}" ${p === state.profile ? "selected" : ""}>${esc(p)}</option>`).join("");

      $("fySelect").innerHTML = state.financialYears
        .map((y) => `<option value="${esc(y)}" ${y === state.fy ? "selected" : ""}>${esc(y)}</option>`).join("");

      updateFyBadge();
      renderRules();
      renderVaultStatus();
      renderBackups();
      await loadRecords();
    } catch (e) {
      showToast("Initialisation error: " + e.message, true);
    }
  }

  function updateFyBadge() {
    const r = state.rules.find((x) => x.financial_year === state.fy);
    const badge = $("fyRuleBadge");
    if (r && r.status === "verified") {
      badge.className = "badge badge-success";
      badge.textContent = "Rules Verified";
    } else {
      badge.className = "badge badge-danger";
      badge.textContent = "Unverified ATO Rules";
    }
    $("queueFyTitle").textContent = state.fy;
  }

  async function loadRecords() {
    const data = await api("/api/records");
    state.records = data.records || [];
    const openCount = state.records.filter((r) => r.status !== "approved" && r.status !== "discarded").length;
    $("badgeQueue").textContent = String(openCount);
    renderRecordsTable();
  }

  function renderRecordsTable() {
    const tbody = $("recordsTbody");
    const rows = state.records.filter((r) => {
      if (state.filter === "discarded") return r.status === "discarded";
      if (state.filter === "all") return r.status !== "discarded";
      if (state.filter === "approved") return r.status === "approved";
      return r.status !== "approved" && r.status !== "discarded" && r.tier === state.filter;
    });

    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" class="empty-cell">No documents match this filter.</td></tr>`;
      return;
    }

    tbody.innerHTML = rows.map((r) => {
      let badge = `<span class="badge badge-info">Pending Review</span>`;
      if (r.status === "discarded") badge = `<span class="badge badge-muted">Discarded</span>`;
      else if (r.status === "approved") badge = `<span class="badge badge-success">Tier 1: Approved</span>`;
      else if (r.tier === "needs_verification") badge = `<span class="badge badge-danger">Tier 2: Needs Verification</span>`;

      const dateVal = (r.fields && r.fields.date) ? r.fields.date : "—";
      const calcAud = (r.calculation && r.calculation.calculated_aud != null) ? fmtAud(r.calculation.calculated_aud) : "Not calculated";
      const flagCnt = r.unresolved_flag_count || 0;
      const flagBadge = flagCnt > 0
        ? `<span class="badge badge-warning">${flagCnt} open flag${flagCnt > 1 ? "s" : ""}</span>`
        : `<span class="badge badge-muted">0 flags</span>`;

      const actionBtn = r.status === "discarded"
        ? `<button class="btn btn-sm btn-success btn-restore-rec" data-id="${esc(r.id)}">Undo / Restore</button>`
        : `<button class="btn btn-sm btn-primary btn-open-review" data-id="${esc(r.id)}">Review</button>`;

      return `<tr>
        <td>${badge}</td>
        <td><strong>${esc(r.ato_category)}</strong></td>
        <td>${esc(dateVal)}</td>
        <td class="mono">${esc(r.stored_filename || r.original_filename)}</td>
        <td><strong>${calcAud}</strong></td>
        <td>${flagBadge}</td>
        <td><span class="badge badge-muted">${r.tokens_used || 0} tok</span></td>
        <td>${actionBtn}</td>
      </tr>`;
    }).join("");

    tbody.querySelectorAll(".btn-open-review").forEach((btn) => {
      btn.addEventListener("click", () => {
        const rec = state.records.find((x) => x.id === btn.dataset.id);
        if (rec) openReview(rec);
      });
    });
    tbody.querySelectorAll(".btn-restore-rec").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await api("/api/records/restore", "POST", { id: btn.dataset.id });
          showToast("Record restored back to the review queue!");
          await loadRecords();
        } catch (e) { showToast(e.message, true); }
      });
    });
  }

  // ===== FILE UPLOAD =====
  function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const parts = String(reader.result).split(",");
        resolve(parts.length > 1 ? parts[1] : parts[0]);
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  async function uploadSingleFile(file, forceUpload) {
    try {
      $("vaultRequiredAlert").classList.add("hidden");
      const b64 = await readFileAsBase64(file);
      const effectiveCat = state.docType === "receipt_expense" ? $("expenseCategorySelect").value : state.atoCat;
      const res = await api("/api/upload", "POST", {
        filename: file.name,
        content_base64: b64,
        doc_type: state.docType,
        ato_category: effectiveCat,
        fy: state.fy,
        force_upload: !!forceUpload
      });

      if (res.status === "duplicate") { showToast(res.message, true); return; }
      if (res.status === "vault_required") {
        const box = $("vaultRequiredAlert");
        box.innerHTML = `<strong>Sensitive Data Protection:</strong> ${esc(res.message)}
          <div class="mt-8"><button id="btnJumpToVault" class="btn btn-sm btn-primary">Go to External Vault (Tab 4) to Unlock</button></div>`;
        box.classList.remove("hidden");
        $("btnJumpToVault").onclick = () => switchTab("vault");
        return;
      }
      if (res.status === "quality_rejected") {
        state.pendingForceFile = file;
        const qBox = $("qualityAlert");
        const issues = (res.quality && res.quality.issues) ? res.quality.issues.map((i) => `<li>${esc(i)}</li>`).join("") : "";
        qBox.innerHTML = `<strong>Image quality check failed (${esc(file.name)}):</strong><ul>${issues}</ul>
          <button id="btnForceUploadNow" class="btn btn-sm btn-danger">Force Upload &amp; Flag for Verification</button>`;
        qBox.classList.remove("hidden");
        $("btnForceUploadNow").onclick = async () => {
          qBox.classList.add("hidden");
          await uploadSingleFile(state.pendingForceFile, true);
          state.pendingForceFile = null;
        };
        return;
      }
      if (res.status === "confidential_stored") {
        showToast(state.engineMode === "browser"
          ? "Encrypted (AES-256-GCM) into isolated Browser Vault (0 tokens)!"
          : "Encrypted (DPAPI + AES-256) into External Vault outside workspace (0 tokens)!");
        await loadVaultStatus();
        return;
      }

      $("qualityAlert").classList.add("hidden");
      const rec = res.record;
      showToast("Uploaded " + file.name + " (" + (rec.financial_year || state.fy) + ") — 0 AI tokens!");
      if (rec && rec.financial_year && rec.financial_year !== state.fy) {
        state.fy = rec.financial_year;
        await bootstrap();
      } else {
        await loadRecords();
      }
      if (rec) openReview(rec);
    } catch (e) { showToast("Upload error: " + e.message, true); }
  }

  // ===== 2-COLUMN REVIEW =====
  function openReview(rec) {
    state.currentRecord = rec;
    switchTab("review");
    $("reviewEmpty").classList.add("hidden");
    $("reviewSplit").classList.remove("hidden");

    $("revOriginalName").textContent = (rec.stored_filename || rec.original_filename) + " (" + rec.financial_year + ")";
    const tb = $("revTierBadge");
    if (rec.status === "approved") { tb.className = "badge badge-success"; tb.textContent = "Tier 1: Approved"; }
    else if (rec.tier === "needs_verification") { tb.className = "badge badge-danger"; tb.textContent = "Tier 2: Needs Verification"; }
    else { tb.className = "badge badge-info"; tb.textContent = "Pending Review"; }

    $("revAtoCat").value = rec.ato_category || "D5";
    $("revExtractMeta").textContent = `Method: ${rec.extraction_method || "local"} · Tokens: ${rec.tokens_used || 0} · ${rec.extraction_notes || ""}`;
    $("revSensitiveNotice").classList.toggle("hidden", !rec.sensitive_redacted);

    const prev = $("revPreviewBox");
    const ext = (rec.file_ext || "").toLowerCase();
    const renderPreview = (fileUrl) => {
      if ([".jpg", ".jpeg", ".png", ".bmp", ".webp"].includes(ext)) prev.innerHTML = `<img src="${fileUrl}" alt="Original receipt" />`;
      else if (ext === ".pdf") prev.innerHTML = `<iframe src="${fileUrl}"></iframe>`;
      else prev.innerHTML = `<div class="preview-text">${esc(rec.raw_text_preview || "(No text content)")}</div>`;
    };
    if (state.engineMode === "browser" && window.AtoBrowserEngine && [".jpg", ".jpeg", ".png", ".bmp", ".webp", ".pdf"].includes(ext)) {
      prev.innerHTML = `<div class="preview-text">Loading preview from browser storage...</div>`;
      window.AtoBrowserEngine.getRecordFileUrl(state.profile, rec.financial_year, rec.id).then((blobUrl) => {
        if (blobUrl) renderPreview(blobUrl);
        else prev.innerHTML = `<div class="preview-text">${esc(rec.raw_text_preview || "(File preview unavailable)")}</div>`;
      });
    } else {
      const fileUrl = `/api/records/file?id=${encodeURIComponent(rec.id)}&profile=${encodeURIComponent(state.profile)}&fy=${encodeURIComponent(rec.financial_year)}`;
      renderPreview(fileUrl);
    }

    const calc = rec.calculation || {};
    $("revCalcValue").textContent = calc.calculated_aud != null ? fmtAud(calc.calculated_aud) + " AUD" : "Not calculated";
    $("revCalcFormula").textContent = calc.formula || "";

    // Multi-year Depreciation Schedule if present
    const depBox = $("revDepSchedule");
    if (calc.depreciation_schedule && calc.depreciation_schedule.length > 0) {
      depBox.innerHTML = `<div class="small"><strong>Multi-Year ATO Decline-in-Value Schedule</strong> (Diminishing Value Yr 1: <strong>${fmtAud(calc.diminishing_value_claim_aud)}</strong> vs Prime Cost Yr 1: <strong>${fmtAud(calc.prime_cost_claim_aud)}</strong>):</div>
        <div class="dep-table-wrap"><table class="dep-table">
          <thead><tr><th>FY</th><th>Days Held</th><th>Opening Value</th><th>Decline</th><th>Work Claim</th><th>Closing Value</th></tr></thead>
          <tbody>${calc.depreciation_schedule.map((row) => `<tr>
            <td><strong>${esc(row.fy)}</strong></td>
            <td>${row.days_held}</td>
            <td>${fmtAud(row.opening_value)}</td>
            <td>${fmtAud(row.decline_in_value)}</td>
            <td><strong>${fmtAud(row.work_claim_aud)}</strong></td>
            <td>${fmtAud(row.closing_value)}</td>
          </tr>`).join("")}</tbody>
        </table></div>`;
      depBox.classList.remove("hidden");
    } else {
      depBox.classList.add("hidden");
    }

    const tpl = state.templates[rec.doc_type] || state.templates["receipt_expense"] || { fields: {} };
    const fieldDefs = tpl.fields || {};
    const vals = rec.fields || {};
    const confs = rec.confidence || {};

    $("revFieldsForm").innerHTML = Object.keys(fieldDefs).map((key) => {
      const def = fieldDefs[key];
      const val = vals[key];
      const c = confs[key] != null ? Math.round(Number(confs[key]) * 100) : null;
      const confHtml = c !== null ? `<span class="conf-tag ${c === 0 ? "conf-zero" : ""}">${c === 0 ? "Missing (0%)" : c + "%"}</span>` : "";

      if (def.type === "boolean") {
        return `<div class="field-item">
          <label>${esc(def.label || key)} ${confHtml}</label>
          <div class="inline-row"><input type="checkbox" data-field="${esc(key)}" data-ftype="boolean" ${val ? "checked" : ""} /> <span class="small">Yes</span></div>
        </div>`;
      }
      if (def.type === "select" && Array.isArray(def.options)) {
        const cur = val || def.default || def.options[0];
        return `<div class="field-item">
          <label>${esc(def.label || key)} ${confHtml}</label>
          <select data-field="${esc(key)}" data-ftype="select">
            ${def.options.map((opt) => `<option value="${esc(opt)}" ${opt === cur ? "selected" : ""}>${esc(opt)}</option>`).join("")}
          </select>
        </div>`;
      }
      const inputType = def.type === "number" ? "number" : (def.type === "date" ? "date" : "text");
      const stepAttr = def.type === "number" ? 'step="any"' : "";
      const vStr = val === null || val === undefined ? "" : String(val);
      return `<div class="field-item">
        <label>${esc(def.label || key)} ${confHtml}</label>
        <input type="${inputType}" ${stepAttr} data-field="${esc(key)}" data-ftype="${esc(def.type)}" value="${esc(vStr)}" placeholder="Leave blank if unavailable" />
      </div>`;
    }).join("");

    const flags = rec.flags || [];
    $("revFlagCount").textContent = String(flags.length);
    const fl = $("revFlagsList");
    if (flags.length === 0) {
      fl.innerHTML = `<p class="muted small">No alert flags. Verify against the document on the left, then click Approve.</p>`;
    } else {
      fl.innerHTML = flags.map((f) => {
        const cls = f.resolved ? "resolved" : (f.severity === "warning" ? "warning" : "");
        return `<div class="flag-item ${cls}" data-flag-code="${esc(f.code)}">
          <div class="flag-msg">[${esc(f.code)}] ${esc(f.message)}</div>
          <div class="flag-resolve-row">
            <label class="inline-row small"><input type="checkbox" class="flag-check" ${f.resolved ? "checked" : ""} /> Resolved</label>
            <input type="text" class="flag-reason" value="${esc(f.resolution_reason || "")}" placeholder="Required: enter reason for resolving this flag..." />
          </div>
        </div>`;
      }).join("");
    }

    $("geminiKeyInput").value = localStorage.getItem("ato_gemini_key") || "";
  }

  function collectReviewPayload() {
    const fields = {};
    document.querySelectorAll("#revFieldsForm [data-field]").forEach((el) => {
      const k = el.dataset.field, t = el.dataset.ftype;
      if (t === "boolean") fields[k] = el.checked;
      else if (t === "number") fields[k] = el.value === "" ? null : Number(el.value);
      else fields[k] = el.value.trim() === "" ? null : el.value.trim();
    });

    const flagResolutions = {};
    document.querySelectorAll("#revFlagsList .flag-item").forEach((box) => {
      flagResolutions[box.dataset.flagCode] = {
        resolved: box.querySelector(".flag-check").checked,
        reason: box.querySelector(".flag-reason").value.trim()
      };
    });

    return {
      id: state.currentRecord.id,
      ato_category: $("revAtoCat").value,
      doc_type: state.currentRecord.doc_type,
      fields,
      flag_resolutions: flagResolutions
    };
  }

  // ===== MYTAX & EVIDENCE =====
  async function loadMyTax() {
    try {
      const data = await api("/api/mytax/summary");
      const banner = $("mytaxReadyBanner");
      if (data.ready_to_lodge) {
        banner.className = "alert alert-success";
        banner.innerHTML = `<strong>Ready for myTax (${esc(data.financial_year)})!</strong> All ATO rules are verified and no unresolved records remain in <code>needs_verification/</code>.`;
      } else {
        const reasons = [];
        if (!data.rules_verified) reasons.push("ATO rules for " + data.financial_year + " are not yet verified");
        if (data.needs_verification_count > 0) reasons.push(data.needs_verification_count + " record(s) still in needs_verification/");
        if (data.pending_review_count > 0) reasons.push(data.pending_review_count + " record(s) pending review");
        if (data.approved_count === 0) reasons.push("No approved records yet");
        banner.className = "alert alert-danger";
        banner.innerHTML = `<strong>Not Ready for myTax:</strong> ${esc(reasons.join(" · "))}.`;
      }

      $("substantiationBanner").classList.toggle("hidden", !data.substantiation_over_300_triggered);
      $("statGross").textContent = fmtAud(data.total_gross_income_aud);
      $("statTax").textContent = fmtAud(data.total_tax_withheld_aud);
      $("statDed").textContent = fmtAud(data.total_deductions_aud);
      $("statEvidence").textContent = String(data.evidence_count || 0);

      if (data.tax_estimate) renderTaxEstimate(data.tax_estimate);

      const container = $("mytaxCards");
      container.innerHTML = (data.cards || []).map((c) => {
        const srcHtml = (c.sources || []).length
          ? `<ul class="mytax-sources">${c.sources.map((s) => `<li><strong>${esc(s.date || "—")}</strong> · ${esc(s.filename)} → <strong>${fmtAud(s.amount_aud)}</strong><br/><span class="mono">${esc(s.formula)}</span></li>`).join("")}</ul>`
          : `<p class="muted small">No approved records in this section → Select <strong>No</strong> in myTax.</p>`;
        const extraIncome = c.category === "INCOME" && c.has_data
          ? `<div class="small">PAYG Tax Withheld: <strong>${fmtAud(c.tax_withheld_aud)}</strong></div>`
          : (c.category === "BANK_DIVIDENDS" && c.has_data
            ? `<div class="small">Franking Credits (11U): <strong>${fmtAud(c.franking_credits_aud)}</strong> · TFN Withheld: <strong>${fmtAud(c.tax_withheld_aud)}</strong></div>`
            : (c.category === "ESS" && c.has_data
              ? `<div class="small">TFN Withheld (12C): <strong>${fmtAud(c.tax_withheld_aud)}</strong></div>`
              : (c.category === "TRUST_FUND" && c.has_data
                ? `<div class="small">Franking Credits (13Q): <strong>${fmtAud(c.franking_credits_aud)}</strong> · FITO (20O): <strong>${fmtAud(c.fito_aud)}</strong> · TFN Withheld (13R): <strong>${fmtAud(c.tax_withheld_aud)}</strong></div>`
                : (c.category === "FOREIGN_INCOME" && c.has_data
                  ? `<div class="small">Foreign Income Tax Offset / FITO (20O): <strong>${fmtAud(c.fito_aud)}</strong></div>`
                  : ""))));
        const extraWarn = c.extra_warning ? `<div class="alert alert-warning mt-8">${esc(c.extra_warning)}</div>` : "";

        return `<div class="mytax-card ${c.checked_done ? "done" : ""}">
          <div class="mytax-card-top">
            <span class="badge ${c.has_data ? "badge-accent" : "badge-muted"}">${esc(c.category)}</span>
            <label class="inline-row small"><input type="checkbox" class="mytax-done-check" data-cat="${esc(c.category)}" ${c.checked_done ? "checked" : ""} /> Entered in myTax</label>
          </div>
          <h4 class="mt-8">${esc(c.section)}</h4>
          <p class="small">myTax prompt: <em>${esc(c.question)}</em> → Select: <strong class="${c.has_data ? "text-success" : ""}">${esc(c.checkbox)}</strong></p>
          <div class="mytax-amount">${c.has_data ? fmtAud(c.total_aud) + " AUD" : "$0.00 (Skip)"}</div>
          ${extraIncome}
          <p class="small"><strong>Fields to fill:</strong> ${esc((c.fields || []).join(" · "))}</p>
          ${extraWarn}${srcHtml}
          <p class="muted small mt-8"><strong>Records to keep (5 years):</strong> ${esc(c.keep_records)}</p>
        </div>`;
      }).join("");

      container.querySelectorAll(".mytax-done-check").forEach((cb) => {
        cb.addEventListener("change", async () => {
          await api("/api/mytax/check", "POST", { category: cb.dataset.cat, done: cb.checked });
          cb.closest(".mytax-card").classList.toggle("done", cb.checked);
        });
      });

      // Extended myTax checklist
      const otherEl = $("otherMyTaxList");
      otherEl.innerHTML = (data.other_mytax_sections || []).map((o) => `
        <div class="mytax-card ${o.checked_done ? "done" : ""}" data-other-key="${esc(o.key)}">
          <div class="mytax-card-top">
            <strong>${esc(o.title)}</strong>
            <label class="inline-row small"><input type="checkbox" class="other-done" ${o.checked_done ? "checked" : ""} /> Verified in myTax</label>
          </div>
          <p class="muted small mt-4">${esc(o.guidance)}</p>
          <div class="inline-row mt-8 wrap">
            <label class="inline-row small"><input type="checkbox" class="other-app" ${o.applicable ? "checked" : ""} /> Applies to me</label>
            <input type="number" step="any" class="other-amt" style="width:130px" value="${o.amount_aud != null ? o.amount_aud : ""}" placeholder="Amount (AUD)" />
          </div>
          <input type="text" class="other-notes mt-8" style="width:100%" value="${esc(o.notes || "")}" placeholder="Notes (e.g., pre-filled from CBA, Notice of Intent received...)" />
          <button class="btn btn-sm btn-ghost mt-8 btn-save-other">Save Section</button>
        </div>`).join("");

      otherEl.querySelectorAll(".btn-save-other").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const card = btn.closest(".mytax-card");
          try {
            await api("/api/mytax/other", "POST", {
              key: card.dataset.otherKey,
              applicable: card.querySelector(".other-app").checked,
              checked_done: card.querySelector(".other-done").checked,
              amount_aud: card.querySelector(".other-amt").value === "" ? null : Number(card.querySelector(".other-amt").value),
              notes: card.querySelector(".other-notes").value.trim()
            });
            card.classList.toggle("done", card.querySelector(".other-done").checked);
            showToast("Saved extended myTax checklist item.");
          } catch (e) { showToast(e.message, true); }
        });
      });
    } catch (e) { showToast("Error loading myTax guide: " + e.message, true); }
  }

  function renderTaxEstimate(est) {
    const s = est.settings || {};
    if ($("estResidency")) $("estResidency").value = s.residency || "resident";
    if ($("estExtraIncome")) $("estExtraIncome").value = s.extra_assessable_income_aud || 0;
    if ($("estExtraTax")) $("estExtraTax").value = s.extra_tax_withheld_aud || 0;
    if ($("estPrivateHospital")) $("estPrivateHospital").checked = s.has_private_hospital !== false;
    if ($("estMedicareExempt")) $("estMedicareExempt").checked = !!s.medicare_exempt;
    if ($("estHasHelp")) $("estHasHelp").checked = !!s.has_help_loan;

    const out = $("taxEstimateOutput");
    if (!out) return;
    const bal = Number(est.estimated_refund_or_payable_aud || 0);
    const balLabel = bal >= 0 ? "Estimated Tax Refund" : "Estimated Tax Payable";
    const balColor = bal >= 0 ? "color:#15803d;" : "color:#b91c1c;";
    out.innerHTML = `
      <div class="inline-row" style="justify-content:space-between; flex-wrap:wrap; gap:8px;">
        <div>
          <div class="calc-label">${balLabel} (${esc(state.fy)} · Estimate Only)</div>
          <div class="calc-value" style="${balColor}">${fmtAud(Math.abs(bal))} AUD</div>
        </div>
        <div class="small est-breakdown">
          <div>Taxable Income: <strong>${fmtAud(est.taxable_income_aud)}</strong> (Income ${fmtAud(est.total_assessable_income_aud)} − Deductions ${fmtAud(est.total_deductions_aud)})</div>
          <div>Base Income Tax: <strong>${fmtAud(est.base_income_tax_aud)}</strong> · LITO: <strong>−${fmtAud(est.lito_offset_aud)}</strong> · FITO: <strong>−${fmtAud(est.fito_offset_aud)}</strong></div>
          <div>Medicare Levy (2%): <strong>${fmtAud(est.medicare_levy_aud)}</strong> · MLS (${est.mls_rate_percent || 0}%): <strong>${fmtAud(est.mls_aud)}</strong> · HELP/HECS: <strong>${fmtAud(est.help_repayment_aud)}</strong></div>
          <div>Total Tax &amp; Levies: <strong>${fmtAud(est.total_tax_and_levies_aud)}</strong> vs Credits (PAYG + Franking ${fmtAud(est.franking_credits_aud)}): <strong>${fmtAud(est.total_tax_credits_aud)}</strong></div>
        </div>
      </div>`;
  }

  async function loadEvidence() {
    try {
      const data = await api("/api/evidence");
      const items = data.items || [];
      $("evidenceList").innerHTML = items.length
        ? `<h3>Saved Substantiation Evidence (${items.length})</h3>` + items.map((ev) => `
          <div class="evidence-item">
            <div class="inline-row"><span class="badge badge-accent">${esc(ev.evidence_type)}</span><strong>${esc(ev.title)}</strong></div>
            <p class="small mt-4"><strong>${esc(ev.summary || "")}</strong></p>
            ${ev.notes ? `<p class="muted small">${esc(ev.notes)}</p>` : ""}
          </div>`).join("")
        : `<p class="muted small">No 4-week usage diaries or 12-week car logbooks saved for ${esc(state.fy)} yet.</p>`;
    } catch (e) { showToast(e.message, true); }
  }

  // ===== EXTERNAL VAULT =====
  async function loadVaultStatus() {
    try { state.vault = await api("/api/vault/status"); renderVaultStatus(); }
    catch (e) { showToast("Error loading vault status: " + e.message, true); }
  }

  function renderVaultStatus() {
    const v = state.vault || {};
    $("vaultPathDisplay").textContent = v.external_vault_path || "—";
    const iso = $("vaultIsoBadge");
    iso.className = v.isolated_outside_workspace ? "badge badge-success" : "badge badge-warning";
    iso.textContent = v.browser_local ? "Isolated Browser Store (On-Device)" : (v.isolated_outside_workspace ? "Isolated Outside Workspace" : "Custom Path");

    const badge = $("vaultStatusBadge");
    if (!v.initialized) {
      badge.className = "badge badge-warning"; badge.textContent = "Not Initialised";
      $("vaultSetupBox").classList.remove("hidden"); $("vaultAuthBox").classList.add("hidden");
    } else {
      $("vaultSetupBox").classList.add("hidden"); $("vaultAuthBox").classList.remove("hidden");
      if (v.is_locked_out) { badge.className = "badge badge-danger"; badge.textContent = "COOLDOWN ACTIVE"; }
      else if (v.unlocked) { badge.className = "badge badge-success"; badge.textContent = "Unlocked (5-min session)"; }
      else { badge.className = "badge badge-muted"; badge.textContent = v.browser_local ? "Locked (AES-256-GCM)" : "Locked (DPAPI + AES-256)"; }
    }
    const fields = v.available_fields || [];
    $("vaultIndexFields").innerHTML = fields.length
      ? fields.map((f) => `<span class="chip">{{${esc(f)}}}</span>`).join("")
      : `<span class="muted small">No fields indexed yet. Save Passport or TFN details below.</span>`;
  }

  // ===== RULES, BACKUPS & AUDIT =====
  function renderRules() {
    const container = $("rulesList");
    container.innerHTML = state.rules.map((r) => {
      const rates = r.rates || {};
      const verified = r.status === "verified";
      const badge = verified
        ? `<span class="badge badge-success">Verified (${esc(r.last_checked || "")})</span>`
        : `<span class="badge badge-danger">UNVERIFIED (Calculations Paused)</span>`;
      const sources = (r.sources || []).map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.topic)}</a></li>`).join("");

      return `<div class="rule-card" data-rule-fy="${esc(r.financial_year)}">
        <div class="card-header">
          <div>
            <h3>${esc(r.financial_year)} (${esc(r.start_date)} – ${esc(r.end_date)})</h3>
            <p class="muted small">${esc(r.notes || "")}</p>
          </div>
          ${badge}
        </div>
        <div class="fields-grid">
          <div class="field-item"><label>Cents per km ($/km)</label><input type="number" step="0.01" class="r-km" value="${rates.cents_per_km_rate || 0.88}" /></div>
          <div class="field-item"><label>WFH Fixed Rate ($/hr)</label><input type="number" step="0.01" class="r-wfh" value="${rates.wfh_fixed_rate_per_hour || 0.70}" /></div>
          <div class="field-item"><label>Instant Asset Threshold ($ AUD)</label><input type="number" step="1" class="r-asset" value="${rates.instant_asset_deduction_threshold_aud || 300}" /></div>
        </div>
        <ul class="rule-sources mt-8">${sources}</ul>
        <div class="verify-checklist">
          <strong class="small">ATO Verification Checklist (all 3 required before confirming):</strong>
          <label><input type="checkbox" class="vc-item" ${verified ? "checked" : ""} /> Checked current Cents/km rate on ato.gov.au</label>
          <label><input type="checkbox" class="vc-item" ${verified ? "checked" : ""} /> Checked current WFH Fixed Rate on ato.gov.au</label>
          <label><input type="checkbox" class="vc-item" ${verified ? "checked" : ""} /> Checked $300 threshold &amp; myTax labels for ${esc(r.financial_year)}</label>
        </div>
        <button class="btn btn-success btn-sm mt-8 btn-verify-rule" data-fy="${esc(r.financial_year)}">Confirm ${esc(r.financial_year)} ATO Rules</button>
      </div>`;
    }).join("");

    container.querySelectorAll(".btn-verify-rule").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const card = btn.closest(".rule-card");
        const checks = Array.from(card.querySelectorAll(".vc-item"));
        if (!checks.every((c) => c.checked)) {
          showToast("Please complete all 3 ATO verification checkboxes before confirming.", true);
          return;
        }
        try {
          await api("/api/rules/verify", "POST", {
            fy: btn.dataset.fy,
            verified_by: state.profile,
            rates: {
              cents_per_km_rate: Number(card.querySelector(".r-km").value),
              wfh_fixed_rate_per_hour: Number(card.querySelector(".r-wfh").value),
              instant_asset_deduction_threshold_aud: Number(card.querySelector(".r-asset").value)
            }
          });
          showToast("Confirmed ATO rules for " + btn.dataset.fy + " and recalculated records!");
          await bootstrap();
        } catch (e) { showToast("Error confirming rules: " + e.message, true); }
      });
    });
  }

  async function loadBackups() {
    try { const data = await api("/api/backups"); state.backups = data.backups || []; renderBackups(); }
    catch (e) { showToast(e.message, true); }
  }

  function renderBackups() {
    const tbody = $("backupsTbody");
    if (!state.backups || state.backups.length === 0) {
      tbody.innerHTML = `<tr><td colspan="4" class="empty-cell">No backup snapshots yet. Click "Create Backup Snapshot Now" to save one.</td></tr>`;
      return;
    }
    tbody.innerHTML = state.backups.map((b) => `<tr>
      <td class="mono">${esc(b.filename)}</td>
      <td class="mono">${esc((b.created_at || "").replace("T", " ").slice(0, 19))}</td>
      <td>${b.size_kb} KB</td>
      <td class="inline-row">
        ${state.engineMode === "browser" ? `<button class="btn btn-sm btn-ghost btn-dl-bk" data-file="${esc(b.filename)}">Download (.json)</button>` : ""}
        <button class="btn btn-sm btn-danger btn-restore-bk" data-file="${esc(b.filename)}">Restore Snapshot</button>
      </td>
    </tr>`).join("");

    tbody.querySelectorAll(".btn-dl-bk").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          const blob = await window.AtoBrowserEngine.getBackupJsonBlob(state.profile, btn.dataset.file);
          triggerBlobDownload(blob, btn.dataset.file);
          showToast("Downloaded portable backup: " + btn.dataset.file);
        } catch (e) { showToast(e.message, true); }
      });
    });

    tbody.querySelectorAll(".btn-restore-bk").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("Restore profile from " + btn.dataset.file + "? A pre-restore safety snapshot will be created first.")) return;
        try {
          await api("/api/backups/restore", "POST", { filename: btn.dataset.file });
          showToast("Restored backup snapshot: " + btn.dataset.file);
          await bootstrap();
        } catch (e) { showToast(e.message, true); }
      });
    });
  }

  async function loadAudit() {
    try {
      const data = await api("/api/audit");
      const logs = data.logs || [];
      $("auditTbody").innerHTML = logs.length
        ? logs.map((l) => `<tr class="${l.alert ? "row-alert" : ""}">
            <td class="mono">${esc((l.timestamp || "").replace("T", " ").slice(0, 19))}</td>
            <td><strong>${esc(l.action)}</strong></td>
            <td class="mono">${esc(l.target)}</td>
            <td>${esc(l.detail)}</td>
          </tr>`).join("")
        : `<tr><td colspan="4" class="empty-cell">No audit events recorded yet.</td></tr>`;
    } catch (e) { showToast(e.message, true); }
  }

  // ===== EVENTS =====
  document.querySelectorAll(".tab").forEach((btn) => btn.addEventListener("click", () => switchTab(btn.dataset.tab)));

  $("profileSelect").addEventListener("change", async () => { state.profile = $("profileSelect").value; await bootstrap(); });
  $("btnNewProfile").addEventListener("click", async () => {
    const name = prompt("Enter a new profile folder name (e.g., spouse, test_profile):");
    if (!name) return;
    try { await api("/api/profiles", "POST", { name }); state.profile = name.trim().replace(/[^a-zA-Z0-9_-]+/g, "-"); await bootstrap(); showToast("Created profile: " + state.profile); }
    catch (e) { showToast(e.message, true); }
  });

  $("fySelect").addEventListener("change", async () => { state.fy = $("fySelect").value; updateFyBadge(); await loadRecords(); });
  $("btnNewYear").addEventListener("click", async () => {
    const yr = prompt("Enter start year for the new Australian Financial Year (e.g., 2026 creates FY2026-27):", "2026");
    if (!yr) return;
    try {
      const res = await api("/api/years/create", "POST", { start_year: Number(yr) });
      state.fy = res.financial_year;
      await bootstrap();
      showToast("Created " + res.financial_year + " (starts Unverified in ATO Rules tab).");
    } catch (e) { showToast(e.message, true); }
  });

  document.querySelectorAll(".type-card").forEach((card) => {
    card.addEventListener("click", () => {
      document.querySelectorAll(".type-card").forEach((c) => c.classList.remove("active"));
      card.classList.add("active");
      state.docType = card.dataset.doctype;
      state.atoCat = card.dataset.cat;
      $("expenseCatPicker").classList.toggle("hidden", state.docType !== "receipt_expense");
    });
  });

  document.querySelectorAll(".btn-filter").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".btn-filter").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.filter = btn.dataset.filter;
      renderRecordsTable();
    });
  });

  const dz = $("dropZone"), fi = $("fileInput");
  dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("dragover"); });
  dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
  dz.addEventListener("drop", async (e) => { e.preventDefault(); dz.classList.remove("dragover"); for (const f of e.dataTransfer.files) await uploadSingleFile(f, false); });
  fi.addEventListener("change", async () => { for (const f of fi.files) await uploadSingleFile(f, false); fi.value = ""; });

  if ($("btnManualEntry")) {
    $("btnManualEntry").addEventListener("click", async () => {
      if (state.docType === "passport" || state.atoCat === "CONFIDENTIAL") {
        switchTab("vault");
        showToast("Use Tab 4 (External Vault) to save encrypted Passport/TFN details.");
        return;
      }
      try {
        const effectiveCat = state.docType === "receipt_expense" ? $("expenseCategorySelect").value : state.atoCat;
        const res = await api("/api/records/create-manual", "POST", {
          doc_type: state.docType,
          ato_category: effectiveCat,
          fy: state.fy
        });
        showToast("Created manual " + effectiveCat + " entry — fill in your figures on the right!");
        await loadRecords();
        if (res.record) openReview(res.record);
      } catch (e) { showToast(e.message, true); }
    });
  }

  if ($("btnRecalcEstimate")) {
    $("btnRecalcEstimate").addEventListener("click", async () => {
      try {
        const data = await api("/api/mytax/estimate", "POST", {
          residency: $("estResidency").value,
          has_private_hospital: $("estPrivateHospital").checked,
          medicare_exempt: $("estMedicareExempt").checked,
          has_help_loan: $("estHasHelp").checked,
          extra_assessable_income_aud: Number($("estExtraIncome").value || 0),
          extra_tax_withheld_aud: Number($("estExtraTax").value || 0)
        });
        if (data.tax_estimate) renderTaxEstimate(data.tax_estimate);
        showToast("Updated ATO tax & refund estimate!");
      } catch (e) { showToast(e.message, true); }
    });
  }

  $("btnSaveDraft").addEventListener("click", async () => {
    if (!state.currentRecord) return;
    try { const res = await api("/api/records/update", "POST", collectReviewPayload()); showToast("Draft saved & recalculated (0 tokens)."); await loadRecords(); openReview(res.record); }
    catch (e) { showToast(e.message, true); }
  });

  $("btnApproveRecord").addEventListener("click", async () => {
    if (!state.currentRecord) return;
    try { const res = await api("/api/records/approve", "POST", collectReviewPayload()); showToast("Record APPROVED to Tier 1 (" + res.record.ato_category + ")!"); await loadRecords(); openReview(res.record); }
    catch (e) { showToast(e.message, true); }
  });

  $("btnDiscardRecord").addEventListener("click", async () => {
    if (!state.currentRecord) return;
    const reason = prompt("Enter reason for discarding (you can undo anytime under 'Discarded'):", "Invalid / duplicate");
    if (reason === null) return;
    try {
      await api("/api/records/discard", "POST", { id: state.currentRecord.id, reason });
      showToast("Record discarded (undoable under Discarded tab).");
      state.currentRecord = null; $("reviewSplit").classList.add("hidden"); $("reviewEmpty").classList.remove("hidden");
      await loadRecords(); switchTab("upload");
    } catch (e) { showToast(e.message, true); }
  });

  $("btnCopyAgyPrompt").addEventListener("click", async () => {
    if (!state.currentRecord) return;
    const r = state.currentRecord;
    const promptText = `Use the ato-extract skill: read ONLY this 1 file "${state.workspaceRoot}\\profiles\\${state.profile}\\${r.stored_rel_path.replace(/\//g, "\\")}" and template "templates\\${r.doc_type}.template.json", then fill missing fields into "profiles\\${state.profile}\\${r.financial_year}\\records\\${r.id}.json". Never guess, never scan other folders, never access the external vault.`;
    try { await navigator.clipboard.writeText(promptText); showToast("Copied low-token Antigravity prompt!"); }
    catch { prompt("Copy this short prompt for Antigravity:", promptText); }
  });

  $("btnGeminiExtract").addEventListener("click", async () => {
    if (!state.currentRecord) return;
    const key = $("geminiKeyInput").value.trim();
    if (key) localStorage.setItem("ato_gemini_key", key);
    try {
      showToast("Optimising image & running 1-shot Gemini Flash extraction...");
      const res = await api("/api/records/gemini-extract", "POST", { id: state.currentRecord.id, api_key: key });
      showToast("Gemini Flash extraction complete (" + (res.record.tokens_used || 0) + " tokens)!");
      await loadRecords(); openReview(res.record);
    } catch (e) { showToast(e.message, true); }
  });

  $("btnExportPackage").addEventListener("click", async () => {
    try {
      const res = await api("/api/export", "POST", {});
      const box = $("exportResultBox");
      if (state.engineMode === "browser" && window.AtoBrowserEngine) {
        box.innerHTML = `<strong>Exported ${esc(state.fy)} Package</strong> (${res.approved_file_count} Tier-1 receipt(s) + substantiation diaries · Encrypted Vault strictly excluded):
          <div class="inline-row mt-8"><button id="btnDlCsvBrowser" class="btn btn-sm btn-primary">Download Summary CSV</button><button id="btnDlZipBrowser" class="btn btn-sm btn-success">Download ZIP Package</button></div>`;
        box.classList.remove("hidden");
        $("btnDlCsvBrowser").onclick = async () => {
          const blob = await window.AtoBrowserEngine.downloadExportBlob(state.profile, state.fy, res.csv_filename);
          triggerBlobDownload(blob, res.csv_filename);
        };
        $("btnDlZipBrowser").onclick = async () => {
          const blob = await window.AtoBrowserEngine.downloadExportBlob(state.profile, state.fy, res.zip_filename);
          triggerBlobDownload(blob, res.zip_filename);
        };
      } else {
        const csvUrl = `/api/export/download?file=${encodeURIComponent(res.csv_filename)}&profile=${encodeURIComponent(state.profile)}&fy=${encodeURIComponent(state.fy)}`;
        const zipUrl = `/api/export/download?file=${encodeURIComponent(res.zip_filename)}&profile=${encodeURIComponent(state.profile)}&fy=${encodeURIComponent(state.fy)}`;
        box.innerHTML = `<strong>Exported ${esc(state.fy)} Package</strong> (${res.approved_file_count} Tier-1 receipt(s) + substantiation diaries · External Vault strictly excluded):
          <div class="inline-row mt-8"><a class="btn btn-sm btn-primary" href="${csvUrl}">Download Summary CSV</a><a class="btn btn-sm btn-success" href="${zipUrl}">Download ZIP Package</a></div>`;
        box.classList.remove("hidden");
      }
    } catch (e) { showToast(e.message, true); }
  });

  // Evidence handlers
  $("btnSaveDiary").addEventListener("click", async () => {
    try {
      await api("/api/evidence/save", "POST", {
        evidence_type: "four_week_diary",
        title: $("evDiaryTitle").value.trim() || "4-Week Usage Diary",
        unit_label: $("evDiaryUnit").value.trim() || "hours",
        start_date: $("evDiaryStart").value,
        end_date: $("evDiaryEnd").value,
        work_units: Number($("evDiaryWork").value || 0),
        personal_units: Number($("evDiaryPersonal").value || 0),
        notes: $("evDiaryNotes").value.trim()
      });
      showToast("Saved 4-Week Representative Usage Diary!");
      await loadEvidence(); await loadMyTax();
    } catch (e) { showToast(e.message, true); }
  });

  $("btnSaveLogbook").addEventListener("click", async () => {
    try {
      await api("/api/evidence/save", "POST", {
        evidence_type: "car_logbook_12w",
        title: $("evLbTitle").value.trim() || "12-Week Car Logbook",
        start_date: $("evLbStart").value,
        end_date: $("evLbEnd").value,
        odometer_start: Number($("evLbOdoStart").value || 0),
        odometer_end: Number($("evLbOdoEnd").value || 0),
        business_km: Number($("evLbBizKm").value || 0),
        notes: $("evLbNotes").value.trim()
      });
      showToast("Saved 12-Week Car Logbook Summary!");
      await loadEvidence(); await loadMyTax();
    } catch (e) { showToast(e.message, true); }
  });

  // Vault handlers (Passphrase + RFC 6238 TOTP)
  $("btnSetupVault").addEventListener("click", async () => {
    try {
      const res = await api("/api/vault/setup", "POST", { passphrase: $("setupPassphrase").value });
      state.vault = res;
      $("setupPassphrase").value = "";
      renderVaultStatus();
      const box = $("totpSetupSecretBox");
      box.innerHTML = `<strong>SAVE THIS NOW (Shown Once) — Add to Google Authenticator / Authy / 1Password:</strong>
        <div class="mono mt-4">Base32 Secret: <strong>${esc(res.totp_secret_base32)}</strong></div>
        <div class="mono small mt-4">otpauth URI: ${esc(res.otpauth_uri)}</div>
        <div class="small mt-4">Current 6-digit TOTP check: <strong class="mono">${esc(res.current_totp_demo_hint)}</strong></div>
        <div class="small mt-8"><strong>5 Single-Use Recovery Codes (store offline):</strong><br/><span class="mono">${(res.recovery_codes || []).map(esc).join(" &nbsp;|&nbsp; ")}</span></div>`;
      box.classList.remove("hidden");
      showToast("Hardened External Vault initialised! Save your TOTP secret & recovery codes.");
    } catch (e) { showToast(e.message, true); }
  });

  $("btnUnlockVault").addEventListener("click", async () => {
    try {
      state.vault = await api("/api/vault/unlock", "POST", {
        passphrase: $("authPassphrase").value, totp: $("authTotp").value, reason: $("authReason").value
      });
      renderVaultStatus();
      showToast("ACCESS ALERT: External Vault unlocked (DPAPI + TOTP verified).");
    } catch (e) { await loadVaultStatus(); showToast(e.message, true); }
  });

  $("btnLockVault").addEventListener("click", async () => {
    state.vault = await api("/api/vault/lock", "POST", {});
    ["vpFullName","vpNumber","vpNat","vpDob","vpExp","vtTfn","vtBank"].forEach((id) => $(id).value = "");
    $("filledOutputBox").classList.add("hidden");
    renderVaultStatus();
    showToast("External Vault locked.");
  });

  $("btnSaveConfidential").addEventListener("click", async () => {
    try {
      const passphrase = $("authPassphrase").value, totp = $("authTotp").value;
      await api("/api/vault/save", "POST", {
        category: "passport", passphrase, totp,
        fields: {
          full_name: $("vpFullName").value.trim(), passport_number: $("vpNumber").value.trim(),
          nationality: $("vpNat").value.trim(), date_of_birth: $("vpDob").value.trim(), expiry_date: $("vpExp").value.trim()
        }
      });
      await api("/api/vault/save", "POST", {
        category: "tfn_mygov", passphrase, totp,
        fields: { tfn: $("vtTfn").value.trim(), bank_account: $("vtBank").value.trim() }
      });
      await loadVaultStatus();
      showToast("Encrypted (DPAPI + AES-256) into External Vault!");
    } catch (e) { showToast(e.message, true); }
  });

  $("btnReadConfidential").addEventListener("click", async () => {
    try {
      const passphrase = $("authPassphrase").value, totp = $("authTotp").value;
      const p = await api("/api/vault/read", "POST", { category: "passport", passphrase, totp, reason: "View passport" });
      const t = await api("/api/vault/read", "POST", { category: "tfn_mygov", passphrase, totp, reason: "View TFN/Bank" });
      const pf = p.fields || {}, tf = t.fields || {};
      $("vpFullName").value = pf.full_name || ""; $("vpNumber").value = pf.passport_number || "";
      $("vpNat").value = pf.nationality || ""; $("vpDob").value = pf.date_of_birth || ""; $("vpExp").value = pf.expiry_date || "";
      $("vtTfn").value = tf.tfn || ""; $("vtBank").value = tf.bank_account || "";
      showToast("Decrypted External Vault fields (access logged).");
    } catch (e) { await loadVaultStatus(); showToast(e.message, true); }
  });

  $("btnFillPassport").addEventListener("click", async () => {
    try {
      const res = await api("/api/vault/fill-passport", "POST", {
        template_text: $("placeholderInput").value,
        passphrase: $("authPassphrase").value, totp: $("authTotp").value,
        reason: $("authReason").value || "Authorised fill from external passport vault"
      });
      const box = $("filledOutputBox");
      box.textContent = res.filled_text;
      box.classList.remove("hidden");
      showToast("Filled locally from External Vault (" + (res.used_fields || []).length + " field(s), 0 AI tokens)!");
    } catch (e) { await loadVaultStatus(); showToast(e.message, true); }
  });

  $("btnCreateBackup").addEventListener("click", async () => {
    try { const res = await api("/api/backups/create", "POST", { reason: "manual" }); showToast("Created backup snapshot: " + res.filename); await loadBackups(); }
    catch (e) { showToast(e.message, true); }
  });

  if ($("btnImportBackup") && $("importBackupInput")) {
    $("btnImportBackup").addEventListener("click", () => $("importBackupInput").click());
    $("importBackupInput").addEventListener("change", async (ev) => {
      const file = ev.target.files && ev.target.files[0];
      ev.target.value = "";
      if (!file || !window.AtoBrowserEngine) return;
      if (!confirm("Import backup '" + file.name + "' into profile '" + state.profile + "'? A pre-import safety snapshot will be created first.")) return;
      try {
        const text = await file.text();
        await window.AtoBrowserEngine.importPortableBackup(state.profile, text, file.name);
        showToast("Imported backup successfully: " + file.name);
        await bootstrap();
      } catch (e) { showToast("Import failed: " + e.message, true); }
    });
  }

  $("btnRefreshAudit").addEventListener("click", loadAudit);

  bootstrap();
})();
