(() => {
  const editToggleBtn = document.getElementById("edit-toggle-btn");
  const editIconEl = document.getElementById("edit-icon");
  const editLabelEl = document.getElementById("edit-label");
  const saveFramesBtn = document.getElementById("save-frames-btn");

  const templatesListEl = document.getElementById("templates-list");
  const newTplBtn = document.getElementById("new-tpl-btn");
  const dupTplBtn = document.getElementById("dup-tpl-btn");

  const tplNameInput = document.getElementById("tpl-name-input");
  const tplMatteChk = document.getElementById("tpl-matte-chk");
  const tplBgThemeSel = document.getElementById("tpl-bg-theme");
  const uploadBgBtn = document.getElementById("upload-bg-btn");
  const uploadBgFileInput = document.getElementById("upload-bg-file");
  const previewAccentSel = document.getElementById("preview-accent");
  const builderToolsEl = document.getElementById("builder-tools");
  const undoBtn = document.getElementById("undo-btn");
  const redoBtn = document.getElementById("redo-btn");
  const deleteTplBtn = document.getElementById("delete-tpl-btn");

  // Bileşen Paleti Butonları
  const addCamBoxBtn = document.getElementById("add-cam-box-btn");
  const addPortraitBtn = document.getElementById("add-portrait-btn");
  const addHpBtn = document.getElementById("add-hp-btn");
  const addStatBtn = document.getElementById("add-stat-btn");
  const addBannerBtn = document.getElementById("add-banner-btn");
  const addDiceBtn = document.getElementById("add-dice-btn");
  const addPanelBoxBtn = document.getElementById("add-panel-box-btn");

  const stageEl = document.getElementById("stage-16x9");
  const matteSvgEl = document.getElementById("editor-matte-svg");
  const boxesEl = document.getElementById("editor-boxes");

  const noSelectionMsgEl = document.getElementById("no-selection-msg");
  const pasteEmptyBtn = document.getElementById("paste-empty-btn");
  const inspectorFieldsEl = document.getElementById("inspector-fields");
  const elKindSel = document.getElementById("el-kind");
  const wrapDataSource = document.getElementById("wrap-data-source");
  const elDataSourceSel = document.getElementById("el-data-source");
  const wrapOrientation = document.getElementById("wrap-orientation");
  const elOrientationSel = document.getElementById("el-orientation");
  const wrapShape = document.getElementById("wrap-shape");
  const elShapeSel = document.getElementById("el-shape");
  const wrapDiceIdle = document.getElementById("wrap-dice-idle");
  const elDiceIdleSel = document.getElementById("el-dice-idle");
  const wrapStyle = document.getElementById("wrap-style");
  const elStyleSel = document.getElementById("el-style");
  const wrapLabel = document.getElementById("wrap-label");
  const elLabelInput = document.getElementById("el-label");
  const elWInput = document.getElementById("el-w");
  const elHInput = document.getElementById("el-h");

  const copyElBtn = document.getElementById("copy-el-btn");
  const pasteElBtn = document.getElementById("paste-el-btn");
  const centerElBtn = document.getElementById("center-el-btn");
  const deleteElBtn = document.getElementById("delete-el-btn");

  const deleteConfirmBackdrop = document.getElementById("delete-confirm-backdrop");
  const confirmDescEl = document.getElementById("confirm-desc");
  const confirmUsageWarnEl = document.getElementById("confirm-usage-warn");
  const cancelDelTplBtn = document.getElementById("cancel-del-tpl-btn");
  const confirmDelTplBtn = document.getElementById("confirm-del-tpl-btn");

  const toastStackEl = document.getElementById("toast-stack");

  let views = [];
  let characters = [];
  let templates = [];
  let assignments = {};
  let selectedTplId = "";
  let selectedElId = null;
  let editMode = true;
  let previewCharId = "";
  let previewAccent = "#D4AF37";

  let clipboardBox = null;
  let pasteStreak = 0;
  const undoStack = [];
  const redoStack = [];
  const MAX_HISTORY = 50;

  function showToast(msg) {
    const el = document.createElement("div");
    el.className = "toast-item";
    el.textContent = msg;
    toastStackEl.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.25s ease";
      setTimeout(() => el.remove(), 260);
    }, 2400);
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function roundHalf(val) {
    return Math.round(val * 2) / 2;
  }

  function currentTpl() {
    return templates.find((t) => t.id === selectedTplId) || templates[0] || null;
  }

  function currentEl() {
    const tpl = currentTpl();
    if (!tpl || !selectedElId) return null;
    return (tpl.elements || []).find((e) => e.id === selectedElId) || null;
  }

  function resolvePreviewEntity(dataSource) {
    if (dataSource && dataSource !== "auto") {
      const fixed = characters.find((c) => c.id === dataSource);
      if (fixed) return fixed;
    }
    const sel = characters.find((c) => c.id === previewCharId);
    return (
      sel ||
      characters[0] || {
        name: "Karakter",
        char_class: "Paladin",
        hp_current: 32,
        hp_max: 42,
        hp_temp: 6,
        ac: 16,
        passive_perception: 13,
        accent_color: "#D4AF37",
        portrait_url: "",
        conditions: [],
      }
    );
  }

  // -------------------------------------------------------------------------
  // Undo / Redo
  // -------------------------------------------------------------------------
  function pushHistory() {
    undoStack.push(JSON.stringify({ templates, selectedTplId, selectedElId }));
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    redoStack.length = 0;
    syncHistoryButtons();
  }

  function syncHistoryButtons() {
    undoBtn.disabled = undoStack.length === 0;
    redoBtn.disabled = redoStack.length === 0;
  }

  function undo() {
    if (!undoStack.length) return;
    redoStack.push(JSON.stringify({ templates, selectedTplId, selectedElId }));
    const snap = JSON.parse(undoStack.pop());
    templates = snap.templates;
    selectedTplId = snap.selectedTplId;
    selectedElId = snap.selectedElId;
    syncHistoryButtons();
    refreshAllUI();
    showToast("↶ Geri alındı");
  }

  function redo() {
    if (!redoStack.length) return;
    undoStack.push(JSON.stringify({ templates, selectedTplId, selectedElId }));
    const snap = JSON.parse(redoStack.pop());
    templates = snap.templates;
    selectedTplId = snap.selectedTplId;
    selectedElId = snap.selectedElId;
    syncHistoryButtons();
    refreshAllUI();
    showToast("↷ İleri alındı");
  }

  undoBtn.addEventListener("click", undo);
  redoBtn.addEventListener("click", redo);

  // -------------------------------------------------------------------------
  // Şablon Listesi
  // -------------------------------------------------------------------------
  function getTemplateUsages(tplId) {
    return views.filter((v) => v.frame_template_id === tplId).map((v) => v.name);
  }

  function renderSidebarList() {
    templatesListEl.innerHTML = "";
    for (const tpl of templates) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `tpl-item ${tpl.id === selectedTplId ? "active" : ""}`;
      const usages = getTemplateUsages(tpl.id);
      btn.innerHTML = `
        <div class="tpl-item-name">${escapeHtml(tpl.name)}</div>
        <div class="tpl-item-tags">
          <span style="font-size:0.69rem;color:var(--text-muted);">${(tpl.elements || []).length} bileşen</span>
          ${usages.slice(0, 3).map((u) => `<span class="role-tag">${escapeHtml(u)}</span>`).join("")}
        </div>
      `;
      btn.addEventListener("click", () => {
        selectedTplId = tpl.id;
        selectedElId = tpl.elements?.[0]?.id || null;
        renderSidebarList();
        renderToolbar();
        renderStage();
        renderInspector();
      });
      templatesListEl.appendChild(btn);
    }
  }

  function renderPreviewOptions() {
    previewAccentSel.innerHTML =
      characters
        .map(
          (c) =>
            `<option value="${escapeHtml(c.id)}">● ${escapeHtml(c.name)}</option>`
        )
        .join("") || `<option value="">● Varsayılan Altın</option>`;

    if (characters.length) {
      previewCharId = characters[0].id;
      previewAccent = characters[0].accent_color || "#D4AF37";
      previewAccentSel.value = previewCharId;
    }

    elDataSourceSel.innerHTML =
      `<option value="auto">↳ Otomatik (Aktif Oyuncu / NPC)</option>` +
      characters
        .map((c) => `<option value="${escapeHtml(c.id)}">Sabit: ${escapeHtml(c.name)}</option>`)
        .join("");
  }

  previewAccentSel.addEventListener("change", () => {
    previewCharId = previewAccentSel.value;
    const ch = characters.find((c) => c.id === previewCharId);
    previewAccent = ch?.accent_color || "#C8A96A";
    renderStage();
  });

  // -------------------------------------------------------------------------
  // Mod & Araç Çubuğu
  // -------------------------------------------------------------------------
  function setEditMode(enabled) {
    editMode = enabled;
    stageEl.classList.toggle("edit-active", editMode);
    editToggleBtn.classList.toggle("editing", editMode);
    editIconEl.textContent = editMode ? "✎" : "🔒";
    editLabelEl.textContent = editMode ? "Düzenleme Modu" : "Kilitli Önizleme";
    builderToolsEl.classList.toggle("hidden", !editMode);
    tplNameInput.disabled = !editMode;
    tplMatteChk.disabled = !editMode;
    tplBgThemeSel.disabled = !editMode;
    uploadBgBtn.disabled = !editMode;
    if (!editMode) selectedElId = null;
    renderStage();
    renderInspector();
  }

  editToggleBtn.addEventListener("click", () => setEditMode(!editMode));

  function renderToolbar() {
    const tpl = currentTpl();
    if (!tpl) return;
    tplNameInput.value = tpl.name || "";
    tplMatteChk.checked = Boolean(tpl.matte_mask);
    tplBgThemeSel.value = tpl.bg_theme || "arcane_obsidian";
  }

  tplNameInput.addEventListener("input", () => {
    const tpl = currentTpl();
    if (!tpl) return;
    tpl.name = tplNameInput.value;
    renderSidebarList();
  });

  tplMatteChk.addEventListener("change", () => {
    const tpl = currentTpl();
    if (!tpl) return;
    pushHistory();
    tpl.matte_mask = tplMatteChk.checked;
    renderStage();
  });

  tplBgThemeSel.addEventListener("change", () => {
    const tpl = currentTpl();
    if (!tpl) return;
    pushHistory();
    tpl.bg_theme = tplBgThemeSel.value;
    tpl.matte_mask = true;
    tplMatteChk.checked = true;
    if (tpl.bg_theme === "custom_image" && !tpl.bg_image_url) {
      uploadBgFileInput.click();
    }
    renderStage();
  });

  uploadBgBtn.addEventListener("click", () => uploadBgFileInput.click());
  uploadBgFileInput.addEventListener("change", () => {
    const file = uploadBgFileInput.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        uploadBgBtn.disabled = true;
        const res = await fetch("/api/upload-image", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ data_url: reader.result, prefix: "bg" }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.detail || "Yükleme hatası");
        const tpl = currentTpl();
        if (tpl) {
          pushHistory();
          tpl.bg_image_url = data.url;
          tpl.bg_theme = "custom_image";
          tpl.bg_dim = tpl.bg_dim ?? 0.35;
          tpl.matte_mask = true;
          tplMatteChk.checked = true;
          tplBgThemeSel.value = "custom_image";
          renderStage();
          showToast("✓ Arka plan yüklendi! Kaydetmeyi unutmayın.");
        }
      } catch (err) {
        showToast(`✕ ${err.message}`);
      } finally {
        uploadBgBtn.disabled = false;
        uploadBgFileInput.value = "";
      }
    };
    reader.readAsDataURL(file);
  });

  // -------------------------------------------------------------------------
  // Şablon Oluştur / Çoğalt / Onaylı Sil
  // -------------------------------------------------------------------------
  newTplBtn.addEventListener("click", () => {
    pushHistory();
    const newTpl = {
      id: `tpl_custom_${Date.now()}`,
      name: `Özel Şablon ${templates.length + 1}`,
      category: "custom",
      matte_mask: true,
      matte_opacity: 0.95,
      bg_theme: "spell_circle",
      elements: [
        {
          id: `el_${Date.now()}`,
          kind: "camera",
          label: "",
          label_pos: "none",
          style: "accent",
          x: 24,
          y: 7,
          w: 52,
          h: 82,
        },
      ],
    };
    templates.push(newTpl);
    selectedTplId = newTpl.id;
    selectedElId = newTpl.elements[0].id;
    setEditMode(true);
    refreshAllUI();
    showToast("Yeni şablon oluşturuldu!");
  });

  dupTplBtn.addEventListener("click", () => {
    const src = currentTpl();
    if (!src) return;
    pushHistory();
    const copy = JSON.parse(JSON.stringify(src));
    copy.id = `tpl_copy_${Date.now()}`;
    copy.name = `${src.name} (Kopya)`;
    copy.elements = (copy.elements || []).map((e, i) => ({ ...e, id: `el_${Date.now()}_${i}` }));
    templates.push(copy);
    selectedTplId = copy.id;
    selectedElId = copy.elements[0]?.id || null;
    refreshAllUI();
  });

  deleteTplBtn.addEventListener("click", () => {
    if (templates.length <= 1) {
      showToast("En az 1 şablon kalmalıdır.");
      return;
    }
    const tpl = currentTpl();
    if (!tpl) return;
    confirmDescEl.innerHTML = `<strong>"${escapeHtml(tpl.name)}"</strong> şablonunu silmek istediğinize emin misiniz?`;
    const usages = getTemplateUsages(tpl.id);
    if (usages.length) {
      confirmUsageWarnEl.classList.remove("hidden");
      confirmUsageWarnEl.textContent = `Bu şablon şu görünümlerde kullanılıyor: ${usages.join(", ")}.`;
    } else {
      confirmUsageWarnEl.classList.add("hidden");
    }
    deleteConfirmBackdrop.classList.remove("hidden");
  });

  function closeDeleteConfirm() {
    deleteConfirmBackdrop.classList.add("hidden");
  }

  cancelDelTplBtn.addEventListener("click", closeDeleteConfirm);
  deleteConfirmBackdrop.addEventListener("click", (ev) => {
    if (ev.target === deleteConfirmBackdrop) closeDeleteConfirm();
  });

  confirmDelTplBtn.addEventListener("click", () => {
    const delId = selectedTplId;
    closeDeleteConfirm();
    pushHistory();
    templates = templates.filter((t) => t.id !== delId);
    selectedTplId = templates[0].id;
    selectedElId = templates[0].elements?.[0]?.id || null;
    refreshAllUI();
    showToast("Şablon silindi (Ctrl+Z ile geri alabilirsiniz).");
  });

  // -------------------------------------------------------------------------
  // 6 Bileşen Ekleme Butonları
  // -------------------------------------------------------------------------
  function addElement(props) {
    const tpl = currentTpl();
    if (!tpl) return;
    pushHistory();
    const el = { id: `el_${Date.now()}_${Math.floor(Math.random() * 999)}`, ...props };
    tpl.elements.push(el);
    selectedElId = el.id;
    renderStage();
    renderInspector();
    renderSidebarList();
    stageEl.focus({ preventScroll: true });
  }

  addCamBoxBtn.addEventListener("click", () =>
    addElement({ kind: "camera", label: "", label_pos: "none", style: "ornate", x: 18, y: 12, w: 50, h: 64 })
  );
  addPortraitBtn.addEventListener("click", () =>
    addElement({ kind: "portrait", data_source: "auto", shape: "arch", style: "accent", x: 4, y: 54, w: 14, h: 36 })
  );
  addHpBtn.addEventListener("click", () =>
    addElement({ kind: "hp_bar", data_source: "auto", orientation: "horizontal", style: "accent", x: 20, y: 84, w: 28, h: 7 })
  );
  addStatBtn.addEventListener("click", () =>
    addElement({ kind: "stat_bar", data_source: "auto", style: "accent", x: 20, y: 71, w: 28, h: 11 })
  );
  addBannerBtn.addEventListener("click", () =>
    addElement({ kind: "player_banner", data_source: "auto", style: "accent", x: 72, y: 8, w: 24, h: 68 })
  );
  addDiceBtn.addEventListener("click", () =>
    addElement({ kind: "dice", idle_mode: "dim", style: "accent", x: 82, y: 12, w: 13, h: 24 })
  );
  addPanelBoxBtn.addEventListener("click", () =>
    addElement({ kind: "panel", label: "BAŞLIK", label_pos: "center", style: "double", x: 35, y: 3, w: 30, h: 7 })
  );

  // -------------------------------------------------------------------------
  // Kopyala / Yapıştır / Sil
  // -------------------------------------------------------------------------
  function copySelectedBox() {
    const el = currentEl();
    if (!el) return;
    clipboardBox = JSON.parse(JSON.stringify(el));
    pasteStreak = 0;
    pasteEmptyBtn.classList.remove("hidden");
    showToast("📋 Bileşen kopyalandı (Ctrl+V)");
  }

  function pasteBox() {
    if (!editMode || !clipboardBox) return;
    const tpl = currentTpl();
    if (!tpl) return;
    pushHistory();
    pasteStreak += 1;
    const off = pasteStreak * 2.5;
    const copy = JSON.parse(JSON.stringify(clipboardBox));
    copy.id = `el_${Date.now()}_${Math.floor(Math.random() * 999)}`;
    copy.x = roundHalf(clamp((Number(clipboardBox.x) || 5) + off, 0, 100 - (Number(copy.w) || 10)));
    copy.y = roundHalf(clamp((Number(clipboardBox.y) || 5) + off, 0, 100 - (Number(copy.h) || 10)));
    tpl.elements.push(copy);
    selectedElId = copy.id;
    renderStage();
    renderInspector();
    renderSidebarList();
  }

  function deleteSelectedBox() {
    if (!editMode) return;
    const tpl = currentTpl();
    if (!tpl || !selectedElId) return;
    pushHistory();
    tpl.elements = tpl.elements.filter((e) => e.id !== selectedElId);
    selectedElId = tpl.elements[0]?.id || null;
    renderStage();
    renderInspector();
    renderSidebarList();
  }

  copyElBtn.addEventListener("click", copySelectedBox);
  pasteElBtn.addEventListener("click", pasteBox);
  pasteEmptyBtn.addEventListener("click", pasteBox);
  deleteElBtn.addEventListener("click", deleteSelectedBox);

  // -------------------------------------------------------------------------
  // Alt Denetçi
  // -------------------------------------------------------------------------
  function renderInspector() {
    const el = currentEl();
    pasteEmptyBtn.classList.toggle("hidden", !clipboardBox || !editMode);
    if (!editMode || !el) {
      noSelectionMsgEl.classList.remove("hidden");
      inspectorFieldsEl.classList.add("hidden");
      return;
    }
    noSelectionMsgEl.classList.add("hidden");
    inspectorFieldsEl.classList.remove("hidden");

    const k = el.kind || "camera";
    elKindSel.value = k;
    elStyleSel.value = el.style || "ornate";
    elLabelInput.value = el.label || "";
    elWInput.value = el.w;
    elHInput.value = el.h;
    elDataSourceSel.value = el.data_source || "auto";
    elOrientationSel.value = el.orientation || "horizontal";
    elShapeSel.value = el.shape || "rect";
    elDiceIdleSel.value = el.idle_mode || "dim";

    const needsSource = ["portrait", "hp_bar", "stat_bar", "player_banner"].includes(k);
    wrapDataSource.classList.toggle("hidden", !needsSource);
    wrapOrientation.classList.toggle("hidden", k !== "hp_bar");
    wrapShape.classList.toggle("hidden", k !== "portrait");
    wrapDiceIdle.classList.toggle("hidden", k !== "dice");
    wrapLabel.classList.toggle("hidden", !["camera", "panel"].includes(k));
    pasteElBtn.disabled = !clipboardBox;
  }

  elKindSel.addEventListener("change", () => {
    const el = currentEl();
    if (!el) return;
    pushHistory();
    el.kind = elKindSel.value;
    if (el.kind === "hp_bar" && !el.orientation) el.orientation = "horizontal";
    if (el.kind === "portrait" && !el.shape) el.shape = "arch";
    if (el.kind === "dice" && !el.idle_mode) el.idle_mode = "dim";
    renderStage();
    renderInspector();
  });

  elDataSourceSel.addEventListener("change", () => {
    const el = currentEl();
    if (!el) return;
    pushHistory();
    el.data_source = elDataSourceSel.value;
    renderStage();
  });

  elOrientationSel.addEventListener("change", () => {
    const el = currentEl();
    if (!el) return;
    pushHistory();
    const prev = el.orientation || "horizontal";
    el.orientation = elOrientationSel.value;
    // Yatay <-> Dikey geçişinde en/boy oranını akıllıca çevir
    if (prev !== el.orientation) {
      const oldW = el.w;
      const oldH = el.h;
      if (el.orientation === "vertical" && oldW > oldH) {
        el.w = roundHalf(clamp(Math.min(oldH * 0.9, 6), 2.5, 25));
        el.h = roundHalf(clamp(Math.max(oldW * 1.3, 32), 16, 100 - el.y));
      } else if (el.orientation === "horizontal" && oldH > oldW) {
        el.h = roundHalf(clamp(Math.min(oldW * 1.4, 8), 3.5, 20));
        el.w = roundHalf(clamp(Math.max(oldH * 0.7, 26), 14, 100 - el.x));
      }
      elWInput.value = el.w;
      elHInput.value = el.h;
    }
    renderStage();
  });

  elShapeSel.addEventListener("change", () => {
    const el = currentEl();
    if (!el) return;
    pushHistory();
    el.shape = elShapeSel.value;
    renderStage();
  });

  elDiceIdleSel.addEventListener("change", () => {
    const el = currentEl();
    if (!el) return;
    pushHistory();
    el.idle_mode = elDiceIdleSel.value;
    renderStage();
  });

  elStyleSel.addEventListener("change", () => {
    const el = currentEl();
    if (!el) return;
    pushHistory();
    el.style = elStyleSel.value;
    renderStage();
  });

  elLabelInput.addEventListener("focus", () => pushHistory());
  elLabelInput.addEventListener("input", () => {
    const el = currentEl();
    if (!el) return;
    el.label = elLabelInput.value;
    el.label_pos = el.label.trim() ? (el.kind === "panel" ? "center" : "top") : "none";
    renderStage();
  });

  elWInput.addEventListener("change", () => {
    const el = currentEl();
    if (!el) return;
    pushHistory();
    el.w = roundHalf(clamp(Number(elWInput.value) || 8, 2, 100 - el.x));
    elWInput.value = el.w;
    renderStage();
  });

  elHInput.addEventListener("change", () => {
    const el = currentEl();
    if (!el) return;
    pushHistory();
    el.h = roundHalf(clamp(Number(elHInput.value) || 8, 2, 100 - el.y));
    elHInput.value = el.h;
    renderStage();
  });

  centerElBtn.addEventListener("click", () => {
    const el = currentEl();
    if (!el) return;
    pushHistory();
    el.x = roundHalf((100 - el.w) / 2);
    el.y = roundHalf((100 - el.h) / 2);
    renderStage();
  });

  // -------------------------------------------------------------------------
  // 16:9 Canlı Sahne Çizimi (Tüm 6 Widget İçin Birebir Önizleme)
  // -------------------------------------------------------------------------
  function abilityMod(score) {
    const m = Math.floor((Number(score ?? 10) - 10) / 2);
    return m >= 0 ? `+${m}` : String(m);
  }

  function initials(name) {
    const parts = String(name || "?").trim().split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return String(name || "?").slice(0, 2).toUpperCase();
  }

  function buildWidgetInnerHtml(el, showCorners) {
    const kind = el.kind || "camera";
    const corners = showCorners
      ? `<span class="f-corner tl"></span><span class="f-corner tr"></span><span class="f-corner bl"></span><span class="f-corner br"></span>`
      : "";

    if (kind === "portrait") {
      const ent = resolvePreviewEntity(el.data_source);
      const img = ent.portrait_url
        ? `<img src="${escapeHtml(ent.portrait_url)}" class="w-portrait-img" alt="" />`
        : `<div class="w-portrait-placeholder"><span>${escapeHtml(initials(ent.name))}</span></div>`;
      return `${corners}${img}`;
    }

    if (kind === "hp_bar") {
      const ent = resolvePreviewEntity(el.data_source);
      const maxHp = Math.max(1, Number(ent.hp_max || 40));
      const curHp = Math.max(0, Math.min(maxHp, Number(ent.hp_current ?? maxHp)));
      const tmpHp = Math.max(0, Number(ent.hp_temp || 0));
      const pct = Math.round((curHp / maxHp) * 100);
      const tmpPct = Math.min(100 - pct, Math.round((tmpHp / maxHp) * 100));
      const isVert = el.orientation === "vertical";

      if (isVert) {
        return `
          <div class="w-hp-wrap vertical">
            <div class="w-hp-track vertical">
              <div class="w-hp-ghost vertical" style="height:${pct}%;"></div>
              <div class="w-hp-fill vertical" style="height:${pct}%;"></div>
              ${tmpPct > 0 ? `<div class="w-hp-temp vertical" style="bottom:${pct}%;height:${tmpPct}%;"></div>` : ""}
            </div>
            <div class="w-hp-num vertical">${curHp}${tmpHp > 0 ? `+${tmpHp}` : ""}</div>
          </div>
        `;
      }
      return `
        <div class="w-hp-wrap horizontal">
          <div class="w-hp-track horizontal">
            <div class="w-hp-ghost horizontal" style="width:${pct}%;"></div>
            <div class="w-hp-fill horizontal" style="width:${pct}%;"></div>
            ${tmpPct > 0 ? `<div class="w-hp-temp horizontal" style="left:${pct}%;width:${tmpPct}%;"></div>` : ""}
          </div>
          <div class="w-hp-overlay-text">
            <span class="w-hp-name">${escapeHtml(ent.name)}</span>
            <span class="w-hp-numbers">${curHp} / ${maxHp}${tmpHp > 0 ? ` +${tmpHp}` : ""}</span>
          </div>
        </div>
      `;
    }

    // OYUNCU ETİKETİ (TAG): Portre + RP İsmi + Sınıf & Seviye + Gerçek İsim (Stat yok)
    if (kind === "stat_bar") {
      const ent = resolvePreviewEntity(el.data_source);
      const clsName = ent.class_name || ent.char_class || "Maceracı";
      const lvlBadge = ent.level ? `<span class="w-tag-level">Sv. ${escapeHtml(ent.level)}</span>` : "";
      const avatarHtml = ent.portrait_url
        ? `<img src="${escapeHtml(ent.portrait_url)}" alt="" />`
        : escapeHtml(initials(ent.name));
      const metaParts = [];
      if (clsName) metaParts.push(`<span>${escapeHtml(clsName)}</span>`);
      if (ent.player_name) metaParts.push(`<span class="w-tag-player">${escapeHtml(ent.player_name)}</span>`);

      return `
        ${corners}
        <div class="w-tag-wrap">
          <div class="w-tag-avatar">${avatarHtml}</div>
          <div class="w-tag-info">
            <div class="w-tag-name-row">
              <div class="w-tag-name">${escapeHtml(ent.name)}</div>
              ${lvlBadge}
            </div>
            ${metaParts.length ? `<div class="w-tag-meta">${metaParts.join("<span>•</span>")}</div>` : ""}
          </div>
        </div>
      `;
    }

    // OYUNCU BAYRAĞI: Tüm İstatistikler
    if (kind === "player_banner") {
      const ent = resolvePreviewEntity(el.data_source);
      const clsName = ent.class_name || ent.char_class || "Maceracı";
      const subParts = [ent.race || "", clsName, ent.level ? `Sv. ${ent.level}` : ""].filter(Boolean);
      const avatarHtml = ent.portrait_url
        ? `<img src="${escapeHtml(ent.portrait_url)}" alt="" />`
        : escapeHtml(initials(ent.name));
      const maxHp = Math.max(1, Number(ent.hp_max || 30));
      const curHp = Math.max(0, Math.min(maxHp, Number(ent.hp_current ?? maxHp)));
      const tmpHp = Math.max(0, Number(ent.hp_temp || 0));
      const pct = Math.round((curHp / maxHp) * 100);
      const initVal = Number(ent.initiative_bonus ?? 0);
      const initStr = initVal >= 0 ? `+${initVal}` : String(initVal);
      const st = ent.stats || { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
      const statKeys = [
        ["str", "STR"],
        ["dex", "DEX"],
        ["con", "CON"],
        ["int", "INT"],
        ["wis", "WIS"],
        ["cha", "CHA"],
      ];
      const statsHtml = statKeys
        .map(
          ([k, lbl]) => `
          <div class="w-ability-box">
            <span class="w-ability-lbl">${lbl}</span>
            <strong class="w-ability-mod">${abilityMod(st[k])}</strong>
            <span class="w-ability-score">${Number(st[k] ?? 10)}</span>
          </div>`
        )
        .join("");
      const conds = (ent.conditions || [])
        .map((c) => `<span class="w-cond-chip">${escapeHtml(c)}</span>`)
        .join("");

      return `
        ${corners}
        <div class="w-banner-wrap">
          <div class="w-banner-head">
            <div class="w-banner-avatar">${avatarHtml}</div>
            <div class="w-banner-title-col">
              <div class="w-banner-name">${escapeHtml(ent.name)}</div>
              ${subParts.length ? `<div class="w-banner-sub">${escapeHtml(subParts.join(" · "))}</div>` : ""}
              ${ent.player_name ? `<div class="w-banner-player">${escapeHtml(ent.player_name)}</div>` : ""}
            </div>
          </div>
          <div class="w-banner-hp">
            <div class="w-banner-hp-row">
              <span>CAN (HP)</span>
              <span>${curHp} / ${maxHp}${tmpHp > 0 ? ` +${tmpHp}` : ""}</span>
            </div>
            <div class="w-banner-hp-track">
              <div class="w-banner-hp-fill" style="width:${pct}%;"></div>
            </div>
          </div>
          <div class="w-banner-combat">
            <div class="w-combat-box"><span>AC</span><strong>${Number(ent.ac ?? 12)}</strong></div>
            <div class="w-combat-box"><span>PA</span><strong>${Number(ent.passive_perception ?? 10)}</strong></div>
            <div class="w-combat-box"><span>İNİS</span><strong>${escapeHtml(initStr)}</strong></div>
          </div>
          <div class="w-banner-stats">${statsHtml}</div>
          ${conds ? `<div class="w-banner-conds">${conds}</div>` : ""}
        </div>
      `;
    }

    if (kind === "dice") {
      return `
        <div class="w-dice-wrap idle-preview">
          <div class="w-d20-stage">
            <svg viewBox="0 0 120 120" class="w-d20-svg" aria-hidden="true">
              <polygon points="60,6 108,33 108,87 60,114 12,87 12,33" class="wd20-outer" />
              <polygon points="60,22 94,78 26,78" class="wd20-inner" />
              <line x1="60" y1="6" x2="60" y2="22" class="wd20-line" />
              <line x1="108" y1="33" x2="94" y2="78" class="wd20-line" />
              <line x1="12" y1="33" x2="26" y2="78" class="wd20-line" />
              <line x1="94" y1="78" x2="60" y2="114" class="wd20-line" />
              <line x1="26" y1="78" x2="60" y2="114" class="wd20-line" />
              <line x1="12" y1="33" x2="108" y2="33" class="wd20-line-faint" />
            </svg>
            <span class="w-dice-num" style="opacity:0.45;">20</span>
          </div>
        </div>
      `;
    }

    const label = (el.label || "").trim();
    const lpos = el.label_pos || (kind === "panel" ? "center" : "top");
    const labelHtml =
      label && lpos !== "none"
        ? `<span class="frame-plaque pos-${escapeHtml(lpos)}">${escapeHtml(label)}</span>`
        : "";
    return `${corners}${labelHtml}`;
  }

  function updateMatteMaskPath(tpl) {
    stageEl.style.setProperty("--frame-accent", previewAccent);
    window.DnDBackdrop.render(matteSvgEl, tpl, previewAccent, "ed");
  }

  function renderStage() {
    const tpl = currentTpl();
    boxesEl.innerHTML = "";
    updateMatteMaskPath(tpl);
    if (!tpl) return;

    for (const el of tpl.elements || []) {
      const kind = el.kind || "camera";
      const style = ["ornate", "double", "thin", "accent"].includes(el.style) ? el.style : "ornate";
      const showCorners = (style === "ornate" || style === "accent") && !["hp_bar", "dice"].includes(kind);
      const shapeClass = kind === "portrait" ? `shape-${el.shape || "rect"}` : "";

      const div = document.createElement("div");
      div.className = `frame-el kind-${kind} style-${style} ${shapeClass} ${
        editMode && el.id === selectedElId ? "selected" : ""
      }`.trim();
      div.style.left = `${el.x}%`;
      div.style.top = `${el.y}%`;
      div.style.width = `${el.w}%`;
      div.style.height = `${el.h}%`;

      div.innerHTML = `${buildWidgetInnerHtml(el, showCorners)}<div class="el-resize-knob" title="Boyutlandır"></div>`;
      attachBoxDragAndResize(div, el, tpl);
      boxesEl.appendChild(div);
    }
  }

  function attachBoxDragAndResize(div, el, tpl) {
    const knob = div.querySelector(".el-resize-knob");

    knob.addEventListener("pointerdown", (ev) => {
      if (!editMode) return;
      ev.stopPropagation();
      ev.preventDefault();
      pushHistory();
      selectedElId = el.id;
      stageEl.focus({ preventScroll: true });
      renderInspector();
      knob.setPointerCapture(ev.pointerId);

      const rect = stageEl.getBoundingClientRect();
      const startX = ev.clientX;
      const startY = ev.clientY;
      const origW = el.w;
      const origH = el.h;

      const onMove = (me) => {
        const dw = ((me.clientX - startX) / rect.width) * 100;
        const dh = ((me.clientY - startY) / rect.height) * 100;
        el.w = roundHalf(clamp(origW + dw, 2, 100 - el.x));
        el.h = roundHalf(clamp(origH + dh, 2, 100 - el.y));
        div.style.width = `${el.w}%`;
        div.style.height = `${el.h}%`;
        elWInput.value = el.w;
        elHInput.value = el.h;
        if (el.kind === "camera") updateMatteMaskPath(tpl);
      };

      const onUp = () => {
        knob.removeEventListener("pointermove", onMove);
        knob.removeEventListener("pointerup", onUp);
        knob.removeEventListener("pointercancel", onUp);
        renderStage();
      };

      knob.addEventListener("pointermove", onMove);
      knob.addEventListener("pointerup", onUp);
      knob.addEventListener("pointercancel", onUp);
    });

    div.addEventListener("pointerdown", (ev) => {
      if (!editMode || ev.target === knob) return;
      ev.stopPropagation();
      ev.preventDefault();

      selectedElId = el.id;
      stageEl.focus({ preventScroll: true });
      boxesEl.querySelectorAll(".frame-el").forEach((n) => n.classList.remove("selected"));
      div.classList.add("selected");
      renderInspector();

      div.setPointerCapture(ev.pointerId);
      const rect = stageEl.getBoundingClientRect();
      const startX = ev.clientX;
      const startY = ev.clientY;
      const origX = el.x;
      const origY = el.y;
      let pushed = false;

      const onMove = (me) => {
        if (!pushed && Math.hypot(me.clientX - startX, me.clientY - startY) > 3) {
          pushHistory();
          pushed = true;
        }
        if (!pushed) return;
        const dx = ((me.clientX - startX) / rect.width) * 100;
        const dy = ((me.clientY - startY) / rect.height) * 100;
        el.x = roundHalf(clamp(origX + dx, 0, 100 - el.w));
        el.y = roundHalf(clamp(origY + dy, 0, 100 - el.h));
        div.style.left = `${el.x}%`;
        div.style.top = `${el.y}%`;
        if (el.kind === "camera") updateMatteMaskPath(tpl);
      };

      const onUp = () => {
        div.removeEventListener("pointermove", onMove);
        div.removeEventListener("pointerup", onUp);
        div.removeEventListener("pointercancel", onUp);
      };

      div.addEventListener("pointermove", onMove);
      div.addEventListener("pointerup", onUp);
      div.addEventListener("pointercancel", onUp);
    });
  }

  stageEl.addEventListener("pointerdown", (ev) => {
    if (ev.target === stageEl || ev.target === boxesEl) {
      selectedElId = null;
      stageEl.focus({ preventScroll: true });
      renderStage();
      renderInspector();
    }
  });

  // -------------------------------------------------------------------------
  // Klavye Kısayolları
  // -------------------------------------------------------------------------
  function isTypingTarget(t) {
    if (!t) return false;
    const tag = (t.tagName || "").toLowerCase();
    return tag === "input" || tag === "textarea" || tag === "select" || Boolean(t.isContentEditable);
  }

  window.addEventListener("keydown", (ev) => {
    const key = ev.key.toLowerCase();
    const ctrl = ev.ctrlKey || ev.metaKey;

    if (ev.key === "Escape") {
      if (!deleteConfirmBackdrop.classList.contains("hidden")) {
        closeDeleteConfirm();
        return;
      }
      if (!isTypingTarget(ev.target) && selectedElId) {
        selectedElId = null;
        renderStage();
        renderInspector();
      }
      return;
    }

    if (ctrl && key === "s") {
      ev.preventDefault();
      saveAllFrames();
      return;
    }

    if (isTypingTarget(ev.target) || !editMode) return;

    if (ctrl && key === "c" && currentEl()) {
      ev.preventDefault();
      copySelectedBox();
    } else if (ctrl && key === "v" && clipboardBox) {
      ev.preventDefault();
      pasteBox();
    } else if (ctrl && key === "d" && currentEl()) {
      ev.preventDefault();
      copySelectedBox();
      pasteBox();
    } else if (ctrl && key === "z" && !ev.shiftKey) {
      ev.preventDefault();
      undo();
    } else if ((ctrl && key === "y") || (ctrl && ev.shiftKey && key === "z")) {
      ev.preventDefault();
      redo();
    } else if ((ev.key === "Delete" || ev.key === "Backspace") && currentEl()) {
      ev.preventDefault();
      deleteSelectedBox();
    } else if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(ev.key) && currentEl()) {
      ev.preventDefault();
      pushHistory();
      const el = currentEl();
      const step = ev.shiftKey ? 2 : 0.5;
      if (ev.key === "ArrowLeft") el.x = roundHalf(clamp(el.x - step, 0, 100 - el.w));
      if (ev.key === "ArrowRight") el.x = roundHalf(clamp(el.x + step, 0, 100 - el.w));
      if (ev.key === "ArrowUp") el.y = roundHalf(clamp(el.y - step, 0, 100 - el.h));
      if (ev.key === "ArrowDown") el.y = roundHalf(clamp(el.y + step, 0, 100 - el.h));
      renderStage();
    }
  });

  function refreshAllUI() {
    renderSidebarList();
    renderToolbar();
    renderStage();
    renderInspector();
  }

  async function saveAllFrames() {
    saveFramesBtn.disabled = true;
    saveFramesBtn.textContent = "Kaydediliyor...";
    try {
      const res = await fetch("/api/frames", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ frame_templates: templates, frame_assignments: assignments }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.detail || "Kaydetme hatası");
      showToast("✓ Şablonlar kaydedildi ve OBS'e uygulandı!");
    } catch (err) {
      showToast(`✕ Hata: ${err.message}`);
    } finally {
      saveFramesBtn.disabled = false;
      saveFramesBtn.textContent = "✓ Kaydet ve Yayına Uygula";
    }
  }

  saveFramesBtn.addEventListener("click", saveAllFrames);

  async function init() {
    const res = await fetch("/api/config");
    const cfg = await res.json();
    views = cfg.views || [];
    characters = cfg.characters || [];
    templates = cfg.frame_templates || [];
    assignments = cfg.frame_assignments || {};
    selectedTplId = templates[0]?.id || "";
    selectedElId = currentTpl()?.elements?.[0]?.id || null;

    renderPreviewOptions();
    syncHistoryButtons();
    refreshAllUI();
  }

  init();
})();
