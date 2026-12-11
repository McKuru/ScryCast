/* ==========================================================================
   DnD Spotlight — Sadeleştirilmiş Liste Tabanlı Ayarlar Paneli (/settings)
   ========================================================================== */

(() => {
  "use strict";

  let config = null;
  let obsScenes = [];
  let obsFilters = [];
  let pendingUploadTarget = null; // { type: 'char' | 'npc', idx: number }
  let toastTimer = null;

  // DOM
  const btnSaveAll = document.getElementById("btn-save-all");
  const obsHost = document.getElementById("obs-host");
  const obsPort = document.getElementById("obs-port");
  const obsPassword = document.getElementById("obs-password");
  const overlayMapCorner = document.getElementById("overlay-map-corner");
  const obsReturnWide = document.getElementById("obs-return-wide");
  const obsStatusBadge = document.getElementById("obs-status-badge");
  const obsFeedback = document.getElementById("obs-feedback");
  const btnObsTest = document.getElementById("btn-obs-test");
  const btnObsInspect = document.getElementById("btn-obs-inspect");
  const btnObsAutoSetup = document.getElementById("btn-obs-autosetup");
  const lanLinks = document.getElementById("lan-links");

  const viewsEditorList = document.getElementById("views-editor-list");
  const charsEditorList = document.getElementById("chars-editor-list");
  const npcsEditorList = document.getElementById("npcs-editor-list");
  const btnAddView = document.getElementById("btn-add-view");
  const btnAddChar = document.getElementById("btn-add-char");
  const btnAddNpc = document.getElementById("btn-add-npc");

  const clipsViewer = document.getElementById("clips-viewer");
  const btnClipsRefresh = document.getElementById("btn-clips-refresh");
  const btnClipsClear = document.getElementById("btn-clips-clear");

  const scenesDatalist = document.getElementById("obs-scenes-datalist");
  const filtersDatalist = document.getElementById("obs-filters-datalist");
  const hiddenPortraitInput = document.getElementById("hidden-portrait-input");
  const toastEl = document.getElementById("toast");

  function showToast(msg) {
    if (!msg) return;
    toastEl.textContent = msg;
    toastEl.classList.add("is-show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("is-show"), 2800);
  }

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function uid(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  }

  function initials(name) {
    const parts = String(name || "?").trim().split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return String(name || "?").slice(0, 2).toUpperCase();
  }

  function updateDatalists() {
    scenesDatalist.innerHTML = obsScenes.map((s) => `<option value="${esc(s)}"></option>`).join("");
    filtersDatalist.innerHTML = obsFilters.map((f) => `<option value="${esc(f)}"></option>`).join("");
  }

  /* ---------- API YÜKLEME ---------- */
  async function loadConfig() {
    const res = await fetch("/api/config", { cache: "no-store" });
    config = await res.json();
    if (!Array.isArray(config.views)) config.views = [];
    if (!Array.isArray(config.characters)) config.characters = [];
    if (!Array.isArray(config.npcs)) config.npcs = [];
    if (!Array.isArray(config.frame_templates)) config.frame_templates = [];
    renderAll();
  }

  async function loadNetworkInfo() {
    try {
      const res = await fetch("/api/network-info", { cache: "no-store" });
      const data = await res.json();
      const base = data.control_url ? data.control_url.replace(/\/control$/, "") : `http://${location.host}`;
      lanLinks.innerHTML = `
        <span>Kontrol: <code>${esc(base)}/control</code></span>
        <span>Çerçeveler: <code>${esc(base)}/frames</code></span>
        <span>Overlay (OBS): <code>${esc(base)}/overlay</code></span>
      `;
    } catch (_) {
      lanLinks.textContent = `http://${location.host}/control`;
    }
  }

  async function loadClips() {
    try {
      const res = await fetch("/api/clips", { cache: "no-store" });
      const data = await res.json();
      const lines = Array.isArray(data.lines) ? data.lines : [];
      clipsViewer.textContent = lines.length ? lines.join("\n") : "(Henüz klip kaydı yok)";
    } catch (_) {
      clipsViewer.textContent = "Klip kayıtları okunamadı.";
    }
  }

  async function inspectObs(silent = false) {
    try {
      const res = await fetch("/api/obs/inspect", { cache: "no-store" });
      const data = await res.json();
      if (data.ok) {
        obsScenes = data.scenes || [];
        obsFilters = data.filters || [];
        updateDatalists();
        obsStatusBadge.textContent = `OBS Bağlı (${obsScenes.length} sahne)`;
        obsStatusBadge.className = "badge is-ok";
        if (!silent) showToast(`OBS'ten ${obsScenes.length} sahne çekildi.`);
      } else {
        obsStatusBadge.textContent = "OBS Kapalı";
        obsStatusBadge.className = "badge is-err";
        if (!silent) showToast(data.error || "OBS bağlantısı kurulamadı.");
      }
    } catch (_) {
      if (!silent) showToast("OBS sorgulanamadı.");
    }
  }

  /* ---------- RENDER: OBS ---------- */
  function renderObsFields() {
    const obs = config.obs || {};
    const ov = config.overlay || {};
    obsHost.value = obs.host || "127.0.0.1";
    obsPort.value = obs.port ?? 4455;
    obsPassword.value = obs.password || "";
    obsReturnWide.checked = Boolean(obs.return_to_wide_on_unfocus ?? true);
    overlayMapCorner.value = ov.map_mode_corner || "top-right";
  }

  /* ---------- RENDER: GÖRÜNÜMLER ---------- */
  function renderViews() {
    const views = config.views || [];
    const templates = config.frame_templates || [];
    const chars = config.characters || [];

    if (!views.length) {
      viewsEditorList.innerHTML = `<div class="empty-hint">Henüz görünüm yok. "+ Görünüm Ekle" ile başlayın.</div>`;
      return;
    }

    viewsEditorList.innerHTML = views
      .map((v, idx) => {
        const tplOpts = [
          `<option value="">— Çerçevesiz —</option>`,
          ...templates.map(
            (t) => `<option value="${esc(t.id)}" ${v.frame_template_id === t.id ? "selected" : ""}>${esc(t.name)}</option>`
          ),
        ].join("");

        const charOpts = [
          `<option value="">— Bağlı Oyuncu Yok —</option>`,
          ...chars.map(
            (c) => `<option value="${esc(c.id)}" ${v.character_id === c.id ? "selected" : ""}>${esc(c.name)}</option>`
          ),
        ].join("");

        return `
          <div class="entity-card" data-view-idx="${idx}" style="--card-accent:${esc(v.accent_color || "#C8A96A")}">
            <div class="row-grid-views">
              <label class="field">
                <span>Görünüm Adı</span>
                <input type="text" data-vfield="name" value="${esc(v.name || "")}" placeholder="Örn: Genel Masa" />
              </label>

              <label class="field">
                <span>Kategori</span>
                <select data-vfield="category">
                  <option value="player" ${v.category === "player" ? "selected" : ""}>Oyuncu</option>
                  <option value="general" ${v.category === "general" ? "selected" : ""}>Genel Kamera</option>
                  <option value="map" ${v.category === "map" ? "selected" : ""}>Harita</option>
                  <option value="npc_dm" ${v.category === "npc_dm" ? "selected" : ""}>NPC / DM</option>
                </select>
              </label>

              <label class="field">
                <span>OBS Sahnesi</span>
                <input type="text" list="obs-scenes-datalist" data-vfield="obs_scene" value="${esc(v.obs_scene || "")}" placeholder="OBS Sahne Adı" />
              </label>

              <label class="field">
                <span>Çerçeve Şablonu</span>
                <select data-vfield="frame_template_id">${tplOpts}</select>
              </label>

              <label class="field">
                <span>Bağlı Oyuncu (Opsiyonel)</span>
                <select data-vfield="character_id">${charOpts}</select>
              </label>

              <label class="field">
                <span>Renk</span>
                <input type="color" data-vfield="accent_color" value="${esc(v.accent_color || "#C8A96A")}" />
              </label>

              <button type="button" class="btn-danger" data-del-view="${idx}" title="Görünümü Sil">Sil</button>
            </div>

            <details class="adv-details">
              <summary>Gelişmiş OBS Tetikleme (Move Source Filtresi vb.)</summary>
              <div class="form-grid-4">
                <label class="field">
                  <span>Tetikleme Türü</span>
                  <select data-vfield="trigger_type">
                    <option value="scene" ${(v.trigger_type || "scene") === "scene" ? "selected" : ""}>OBS Sahnesi Değiştir</option>
                    <option value="filter" ${v.trigger_type === "filter" ? "selected" : ""}>Move Source Filtresi</option>
                  </select>
                </label>
                <label class="field">
                  <span>Filtre / Hedef Adı</span>
                  <input type="text" list="obs-filters-datalist" data-vfield="obs_target" value="${esc(v.obs_target || "")}" placeholder="(Sahne modunda boş kalabilir)" />
                </label>
              </div>
            </details>
          </div>
        `;
      })
      .join("");
  }

  /* ---------- RENDER: OYUNCULAR ---------- */
  function renderCharacters() {
    const chars = config.characters || [];
    if (!chars.length) {
      charsEditorList.innerHTML = `<div class="empty-hint">Henüz oyuncu yok. "+ Oyuncu Ekle" ile ekleyin.</div>`;
      return;
    }

    charsEditorList.innerHTML = chars
      .map((ch, idx) => {
        const stats = ch.stats || { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
        const thumb = ch.portrait_url
          ? `<img src="${esc(ch.portrait_url)}" alt="${esc(ch.name)}" />`
          : esc(initials(ch.name));

        return `
          <div class="entity-card" data-char-idx="${idx}" style="--card-accent:${esc(ch.accent_color || "#C8A96A")}">
            <div class="entity-top-row">
              <div class="portrait-picker">
                <div class="portrait-thumb">${thumb}</div>
                <div class="portrait-btns">
                  <button type="button" class="btn-xs" data-upload-char="${idx}">📁 Portre</button>
                  ${ch.portrait_url ? `<button type="button" class="btn-xs btn-xs-muted" data-clear-char-img="${idx}">Kaldır</button>` : ""}
                </div>
              </div>

              <div class="row-grid-char-main">
                <label class="field">
                  <span>Karakter Adı</span>
                  <input type="text" data-cfield="name" value="${esc(ch.name || "")}" />
                </label>
                <label class="field">
                  <span>Sınıf</span>
                  <input type="text" data-cfield="class_name" value="${esc(ch.class_name || "")}" placeholder="Paladin" />
                </label>
                <label class="field">
                  <span>Irk</span>
                  <input type="text" data-cfield="race" value="${esc(ch.race || "")}" placeholder="Elf" />
                </label>
                <label class="field">
                  <span>Seviye</span>
                  <input type="number" min="1" max="20" data-cfield="level" value="${esc(ch.level ?? 1)}" />
                </label>
                <label class="field">
                  <span>Oyuncu Adı</span>
                  <input type="text" data-cfield="player_name" value="${esc(ch.player_name || "")}" />
                </label>
                <label class="field">
                  <span>Renk</span>
                  <input type="color" data-cfield="accent_color" value="${esc(ch.accent_color || "#C8A96A")}" />
                </label>
                <button type="button" class="btn-danger" data-del-char="${idx}">Sil</button>
              </div>
            </div>

            <div class="row-grid-stats">
              <label class="field">
                <span>Max HP</span>
                <input type="number" min="1" data-cfield="hp_max" value="${esc(ch.hp_max ?? 20)}" />
              </label>
              <label class="field">
                <span>Mevcut HP</span>
                <input type="number" min="0" data-cfield="hp_current" value="${esc(ch.hp_current ?? ch.hp_max ?? 20)}" />
              </label>
              <label class="field">
                <span>Temp HP</span>
                <input type="number" min="0" data-cfield="hp_temp" value="${esc(ch.hp_temp ?? 0)}" />
              </label>
              <label class="field">
                <span>AC (Zırh)</span>
                <input type="number" min="0" data-cfield="ac" value="${esc(ch.ac ?? 12)}" />
              </label>
              <label class="field">
                <span>Pasif Algı</span>
                <input type="number" min="0" data-cfield="passive_perception" value="${esc(ch.passive_perception ?? 10)}" />
              </label>
              <label class="field">
                <span>İnisiyatif</span>
                <input type="number" data-cfield="initiative_bonus" value="${esc(ch.initiative_bonus ?? 0)}" />
              </label>
            </div>

            <details class="adv-details" open>
              <summary>6 Temel Stat (Oyuncu Bayrağında Görünür — STR / DEX / CON / INT / WIS / CHA)</summary>
              <div class="row-grid-stats">
                <label class="field"><span>STR</span><input type="number" data-cstat="str" value="${esc(stats.str ?? 10)}" /></label>
                <label class="field"><span>DEX</span><input type="number" data-cstat="dex" value="${esc(stats.dex ?? 10)}" /></label>
                <label class="field"><span>CON</span><input type="number" data-cstat="con" value="${esc(stats.con ?? 10)}" /></label>
                <label class="field"><span>INT</span><input type="number" data-cstat="int" value="${esc(stats.int ?? 10)}" /></label>
                <label class="field"><span>WIS</span><input type="number" data-cstat="wis" value="${esc(stats.wis ?? 10)}" /></label>
                <label class="field"><span>CHA</span><input type="number" data-cstat="cha" value="${esc(stats.cha ?? 10)}" /></label>
              </div>
            </details>
          </div>
        `;
      })
      .join("");
  }

  /* ---------- RENDER: NPCS ---------- */
  function renderNpcs() {
    const npcs = config.npcs || [];
    if (!npcs.length) {
      npcsEditorList.innerHTML = `<div class="empty-hint">Henüz kayıtlı NPC yok. "+ NPC Ekle" ile oluşturabilirsiniz.</div>`;
      return;
    }

    npcsEditorList.innerHTML = npcs
      .map((n, idx) => {
        const thumb = n.portrait_url
          ? `<img src="${esc(n.portrait_url)}" alt="${esc(n.name)}" />`
          : esc(initials(n.name));

        return `
          <div class="entity-card" data-npc-idx="${idx}" style="--card-accent:${esc(n.accent_color || "#C8A96A")}">
            <div class="entity-top-row">
              <div class="portrait-picker">
                <div class="portrait-thumb">${thumb}</div>
                <div class="portrait-btns">
                  <button type="button" class="btn-xs" data-upload-npc="${idx}">📁 Portre</button>
                  ${n.portrait_url ? `<button type="button" class="btn-xs btn-xs-muted" data-clear-npc-img="${idx}">Kaldır</button>` : ""}
                </div>
              </div>

              <div class="row-grid-npc-main">
                <label class="field">
                  <span>NPC Adı</span>
                  <input type="text" data-nfield="name" value="${esc(n.name || "")}" />
                </label>
                <label class="field">
                  <span>Unvan / Rol</span>
                  <input type="text" data-nfield="title" value="${esc(n.title || "")}" placeholder="Hancı / Baş Büyücü" />
                </label>
                <label class="field">
                  <span>Max HP</span>
                  <input type="number" min="0" data-nfield="hp_max" value="${esc(n.hp_max ?? 20)}" />
                </label>
                <label class="field">
                  <span>Mevcut HP</span>
                  <input type="number" min="0" data-nfield="hp_current" value="${esc(n.hp_current ?? n.hp_max ?? 20)}" />
                </label>
                <label class="field">
                  <span>AC</span>
                  <input type="number" min="0" data-nfield="ac" value="${esc(n.ac ?? 12)}" />
                </label>
                <label class="field">
                  <span>Yayında HP</span>
                  <select data-nfield="hp_visibility">
                    <option value="hidden" ${(n.hp_visibility || "status") === "hidden" ? "selected" : ""}>Gizli</option>
                    <option value="status" ${(n.hp_visibility || "status") === "status" ? "selected" : ""}>Durum (Yaralı vb.)</option>
                    <option value="bar" ${n.hp_visibility === "bar" ? "selected" : ""}>Açık Can Barı</option>
                  </select>
                </label>
                <label class="field">
                  <span>Renk</span>
                  <input type="color" data-nfield="accent_color" value="${esc(n.accent_color || "#C8A96A")}" />
                </label>
                <button type="button" class="btn-danger" data-del-npc="${idx}">Sil</button>
              </div>
            </div>

            <label class="field">
              <span>DM Notu (Sadece Kontrol Panelinde Görünür)</span>
              <input type="text" data-nfield="dm_note" value="${esc(n.dm_note || "")}" placeholder="Gizli niyeti, ses tonu veya önemli ipucu..." />
            </label>
          </div>
        `;
      })
      .join("");
  }

  function renderAll() {
    renderObsFields();
    renderViews();
    renderCharacters();
    renderNpcs();
  }

  /* ---------- FORM DEĞİŞİKLİKLERİNİ CONFIG'E YAZ ---------- */
  viewsEditorList.addEventListener("input", (e) => {
    const card = e.target.closest("[data-view-idx]");
    if (!card) return;
    const idx = Number(card.dataset.viewIdx);
    const field = e.target.dataset.vfield;
    if (!field || !config.views[idx]) return;
    config.views[idx][field] = e.target.value;
    if (field === "accent_color") card.style.setProperty("--card-accent", e.target.value);
  });

  viewsEditorList.addEventListener("click", (e) => {
    const del = e.target.closest("[data-del-view]");
    if (!del) return;
    const idx = Number(del.dataset.delView);
    const v = config.views[idx];
    if (confirm(`"${v ? v.name : "Görünüm"}" silinsin mi?`)) {
      config.views.splice(idx, 1);
      renderViews();
    }
  });

  charsEditorList.addEventListener("input", (e) => {
    const card = e.target.closest("[data-char-idx]");
    if (!card) return;
    const idx = Number(card.dataset.charIdx);
    const ch = config.characters[idx];
    if (!ch) return;

    if (e.target.dataset.cfield) {
      const f = e.target.dataset.cfield;
      const numericFields = ["level", "hp_max", "hp_current", "hp_temp", "ac", "passive_perception", "initiative_bonus"];
      ch[f] = numericFields.includes(f) ? Number(e.target.value || 0) : e.target.value;
      if (f === "accent_color") card.style.setProperty("--card-accent", e.target.value);
    } else if (e.target.dataset.cstat) {
      if (!ch.stats) ch.stats = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
      ch.stats[e.target.dataset.cstat] = Number(e.target.value || 10);
    }
  });

  charsEditorList.addEventListener("click", (e) => {
    const del = e.target.closest("[data-del-char]");
    if (del) {
      const idx = Number(del.dataset.delChar);
      const ch = config.characters[idx];
      if (confirm(`"${ch ? ch.name : "Oyuncu"}" silinsin mi?`)) {
        config.characters.splice(idx, 1);
        renderCharacters();
        renderViews();
      }
      return;
    }
    const up = e.target.closest("[data-upload-char]");
    if (up) {
      pendingUploadTarget = { type: "char", idx: Number(up.dataset.uploadChar) };
      hiddenPortraitInput.value = "";
      hiddenPortraitInput.click();
      return;
    }
    const clr = e.target.closest("[data-clear-char-img]");
    if (clr) {
      const idx = Number(clr.dataset.clearCharImg);
      if (config.characters[idx]) {
        config.characters[idx].portrait_url = "";
        renderCharacters();
      }
    }
  });

  npcsEditorList.addEventListener("input", (e) => {
    const card = e.target.closest("[data-npc-idx]");
    if (!card) return;
    const idx = Number(card.dataset.npcIdx);
    const n = config.npcs[idx];
    if (!n || !e.target.dataset.nfield) return;
    const f = e.target.dataset.nfield;
    const numericFields = ["hp_max", "hp_current", "ac"];
    n[f] = numericFields.includes(f) ? Number(e.target.value || 0) : e.target.value;
    if (f === "accent_color") card.style.setProperty("--card-accent", e.target.value);
  });

  npcsEditorList.addEventListener("click", (e) => {
    const del = e.target.closest("[data-del-npc]");
    if (del) {
      const idx = Number(del.dataset.delNpc);
      const n = config.npcs[idx];
      if (confirm(`"${n ? n.name : "NPC"}" silinsin mi?`)) {
        config.npcs.splice(idx, 1);
        renderNpcs();
      }
      return;
    }
    const up = e.target.closest("[data-upload-npc]");
    if (up) {
      pendingUploadTarget = { type: "npc", idx: Number(up.dataset.uploadNpc) };
      hiddenPortraitInput.value = "";
      hiddenPortraitInput.click();
      return;
    }
    const clr = e.target.closest("[data-clear-npc-img]");
    if (clr) {
      const idx = Number(clr.dataset.clearNpcImg);
      if (config.npcs[idx]) {
        config.npcs[idx].portrait_url = "";
        renderNpcs();
      }
    }
  });

  /* ---------- PORTRE YÜKLEME ---------- */
  hiddenPortraitInput.addEventListener("change", async () => {
    const file = hiddenPortraitInput.files && hiddenPortraitInput.files[0];
    if (!file || !pendingUploadTarget) return;
    const target = pendingUploadTarget;
    pendingUploadTarget = null;

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await fetch("/api/upload-image", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            data_url: reader.result,
            prefix: target.type === "char" ? "char" : "npc",
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.url) {
          showToast(data.detail || "Görsel yüklenemedi.");
          return;
        }
        if (target.type === "char" && config.characters[target.idx]) {
          config.characters[target.idx].portrait_url = data.url;
          renderCharacters();
        } else if (target.type === "npc" && config.npcs[target.idx]) {
          config.npcs[target.idx].portrait_url = data.url;
          renderNpcs();
        }
        showToast("Portre yüklendi! Değişiklikleri kaydetmeyi unutmayın.");
      } catch (_) {
        showToast("Portre yüklenirken hata oluştu.");
      }
    };
    reader.readAsDataURL(file);
  });

  /* ---------- YENİ EKLE BUTONLARI ---------- */
  btnAddView.addEventListener("click", () => {
    config.views.push({
      id: uid("view"),
      name: "Yeni Görünüm",
      category: "general",
      obs_scene: obsScenes[0] || "",
      trigger_type: "scene",
      obs_target: "",
      frame_template_id: "",
      character_id: "",
      accent_color: "#C8A96A",
    });
    renderViews();
  });

  btnAddChar.addEventListener("click", () => {
    config.characters.push({
      id: uid("char"),
      name: "Yeni Kahraman",
      class_name: "Savaşçı",
      race: "İnsan",
      level: 1,
      player_name: "",
      accent_color: "#C8A96A",
      portrait_url: "",
      hp_max: 24,
      hp_current: 24,
      hp_temp: 0,
      ac: 14,
      passive_perception: 11,
      initiative_bonus: 1,
      conditions: [],
      stats: { str: 14, dex: 12, con: 14, int: 10, wis: 10, cha: 10 },
    });
    renderCharacters();
    renderViews();
  });

  btnAddNpc.addEventListener("click", () => {
    config.npcs.push({
      id: uid("npc"),
      name: "Yeni NPC",
      title: "Tüccar",
      accent_color: "#C8A96A",
      portrait_url: "",
      hp_max: 20,
      hp_current: 20,
      hp_temp: 0,
      ac: 11,
      hp_visibility: "status",
      dm_note: "",
    });
    renderNpcs();
  });

  /* ---------- OBS BUTONLARI ---------- */
  btnObsTest.addEventListener("click", async () => {
    obsFeedback.hidden = false;
    obsFeedback.textContent = "OBS bağlantısı test ediliyor...";
    try {
      const res = await fetch("/api/obs/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          host: obsHost.value.trim() || "127.0.0.1",
          port: Number(obsPort.value || 4455),
          password: obsPassword.value,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        obsStatusBadge.textContent = `OBS Bağlı (v${data.obs_version || "?"})`;
        obsStatusBadge.className = "badge is-ok";
        obsFeedback.textContent = `Bağlantı başarılı! OBS v${data.obs_version || ""} · WebSocket v${data.ws_version || ""}`;
        inspectObs(true);
      } else {
        obsStatusBadge.textContent = "OBS Bağlantı Hatası";
        obsStatusBadge.className = "badge is-err";
        obsFeedback.textContent = `Hata: ${data.error || "Bağlanılamadı."}`;
      }
    } catch (_) {
      obsFeedback.textContent = "Sunucuya ulaşılamadı.";
    }
  });

  btnObsInspect.addEventListener("click", () => inspectObs(false));

  btnObsAutoSetup.addEventListener("click", async () => {
    await saveConfig(true);
    obsFeedback.hidden = false;
    obsFeedback.textContent = "OBS sahneleri ve DnD Overlay katmanı hazırlanıyor...";
    try {
      const res = await fetch("/api/obs/auto-setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          host: obsHost.value.trim() || "127.0.0.1",
          port: Number(obsPort.value || 4455),
          password: obsPassword.value,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        obsFeedback.textContent = data.message || "OBS otomatik kurulum tamamlandı!";
        showToast("OBS otomatik kurulumu tamamlandı!");
        inspectObs(true);
      } else {
        obsFeedback.textContent = `Hata: ${data.error || "Kurulum başarısız."}`;
      }
    } catch (_) {
      obsFeedback.textContent = "Otomatik kurulum isteği başarısız.";
    }
  });

  /* ---------- KAYDET ---------- */
  async function saveConfig(silent = false) {
    if (!config) return;
    config.obs = {
      ...(config.obs || {}),
      host: obsHost.value.trim() || "127.0.0.1",
      port: Number(obsPort.value || 4455),
      password: obsPassword.value,
      return_to_wide_on_unfocus: obsReturnWide.checked,
    };
    config.overlay = {
      ...(config.overlay || {}),
      map_mode_corner: overlayMapCorner.value || "top-right",
    };

    try {
      const res = await fetch("/api/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(config),
      });
      if (!res.ok) {
        showToast("Ayarlar kaydedilemedi!");
        return;
      }
      const data = await res.json();
      if (data.config) {
        config = data.config;
        renderAll();
      }
      if (!silent) showToast("Tüm ayarlar kaydedildi ve anlık uygulandı!");
    } catch (_) {
      showToast("Kayıt sırasında bağlantı hatası oluştu.");
    }
  }

  btnSaveAll.addEventListener("click", () => saveConfig(false));

  /* ---------- KLİPLER ---------- */
  btnClipsRefresh.addEventListener("click", loadClips);
  btnClipsClear.addEventListener("click", async () => {
    if (!confirm("Tüm klip zaman damgaları temizlensin mi?")) return;
    await fetch("/api/clips", { method: "DELETE" });
    loadClips();
    showToast("Klip kayıtları temizlendi.");
  });

  /* ---------- INIT ---------- */
  loadConfig().then(() => {
    loadNetworkInfo();
    loadClips();
    inspectObs(true);
  });
})();
