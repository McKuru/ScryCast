/* ==========================================================================
   DnD Spotlight — 3 Sütunlu Kontrol Paneli (/control)
   ========================================================================== */

(() => {
  "use strict";

  const CONDITIONS = [
    "Zehirli",
    "Baygın",
    "Konsantrasyon",
    "Büyülenmiş",
    "Sersemlemiş",
  ];

  const CATEGORY_LABELS = {
    player: "Oyuncu",
    general: "Genel",
    map: "Harita",
    npc_dm: "NPC / DM",
  };

  let config = null;
  let state = null;
  let ws = null;
  let reconnectTimer = null;
  let toastTimer = null;

  let selectedDie = 20;
  let npcSearchQuery = "";
  const aoeSelectedIds = new Set();

  // DOM referansları
  const pillWs = document.getElementById("pill-ws");
  const pillObs = document.getElementById("pill-obs");
  const pillActive = document.getElementById("pill-active");
  const btnSfxToggle = document.getElementById("btn-sfx-toggle");
  const rngSfxVol = document.getElementById("rng-sfx-vol");
  const btnLongRest = document.getElementById("btn-long-rest");
  const aoeCountEl = document.getElementById("aoe-count");
  const btnAoeAll = document.getElementById("btn-aoe-all");
  const btnAoeClear = document.getElementById("btn-aoe-clear");
  const inpAoeAmt = document.getElementById("inp-aoe-amt");
  const btnAoeDmg = document.getElementById("btn-aoe-dmg");
  const btnAoeHalf = document.getElementById("btn-aoe-half");
  const btnAoeHeal = document.getElementById("btn-aoe-heal");
  const viewsList = document.getElementById("views-list");
  const partyList = document.getElementById("party-list");
  const diceNumpad = document.getElementById("dice-numpad");
  const inpAffinity = document.getElementById("inp-affinity");
  const btnAffMinus = document.getElementById("btn-aff-minus");
  const btnAffPlus = document.getElementById("btn-aff-plus");
  const btnAffZero = document.getElementById("btn-aff-zero");
  const btnRollFire = document.getElementById("btn-roll-fire");
  const rollPreviewBadge = document.getElementById("roll-preview-badge");
  const chkInstantRoll = document.getElementById("chk-instant-roll");
  const btnNpcHide = document.getElementById("btn-npc-hide");
  const inpInstantNpc = document.getElementById("inp-instant-npc");
  const btnInstantNpcShow = document.getElementById("btn-instant-npc-show");
  const inpNpcSearch = document.getElementById("inp-npc-search");
  const npcList = document.getElementById("npc-list");
  const inpClipNote = document.getElementById("inp-clip-note");
  const btnManualClip = document.getElementById("btn-manual-clip");
  const toastEl = document.getElementById("toast");

  function showToast(msg) {
    if (!msg) return;
    toastEl.textContent = msg;
    toastEl.classList.add("is-show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("is-show"), 2600);
  }

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function initials(name) {
    const parts = String(name || "?").trim().split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return String(name || "?").slice(0, 2).toUpperCase();
  }

  function sendAction(action, params = {}) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "action", action, params }));
      return;
    }
    fetch("/api/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, params }),
    }).catch(() => showToast("Sunucuya ulaşılamadı."));
  }

  /* ---------- WEBSOCKET ---------- */
  function connectWS() {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    ws = new WebSocket(`${proto}://${location.host}/ws`);

    ws.onopen = () => {
      pillWs.textContent = "WS: Bağlı";
      pillWs.className = "status-pill is-ok";
    };

    ws.onclose = () => {
      pillWs.textContent = "WS: Yeniden bağlanıyor";
      pillWs.className = "status-pill is-err";
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(connectWS, 1800);
    };

    ws.onerror = () => {
      try { ws.close(); } catch (_) {}
    };

    ws.onmessage = (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch (_) {
        return;
      }

      if (msg.type === "init") {
        config = msg.config;
        state = msg.state;
        renderAll();
      } else if (msg.type === "config_updated") {
        config = msg.config;
        if (msg.state) state = msg.state;
        renderAll();
      } else if (msg.type === "state_updated") {
        state = msg.state;
        if (config && state) {
          if (Array.isArray(state.characters)) config.characters = state.characters;
          if (Array.isArray(state.npcs)) config.npcs = state.npcs;
        }
        renderAll();
      } else if (msg.type === "error") {
        showToast(msg.detail || "İşlem hatası.");
      } else if (msg.type === "toast") {
        showToast(msg.message);
      } else if (msg.type === "clip_logged" && msg.entry) {
        showToast(`📌 Klip kaydedildi: ${msg.entry}`);
      } else if (msg.type === "dice_roll") {
        const aff = Number(msg.affinity || 0);
        const detail = aff !== 0
          ? `${msg.natural} ${aff > 0 ? "+" : "-"} ${Math.abs(aff)} = ${msg.total}`
          : `${msg.total}`;
        const tag = msg.tier === "nat20" ? "NAT 20! " : msg.tier === "nat1" ? "NAT 1! " : "";
        showToast(`🎲 ${tag}${detail}`);
      }
    };
  }

  /* ---------- HEADER STATUS ---------- */
  function renderStatus() {
    if (!state) return;
    if (state.obs_connected) {
      pillObs.textContent = "OBS: Bağlı";
      pillObs.className = "status-pill is-ok";
    } else {
      pillObs.textContent = "OBS: Kapalı";
      pillObs.className = "status-pill is-warn";
    }

    const parts = [];
    if (state.active_view_id && config && Array.isArray(config.views)) {
      const v = config.views.find((x) => x.id === state.active_view_id);
      if (v) parts.push(v.name);
    }
    if (state.active_character && state.active_character.name) {
      parts.push(state.active_character.name);
    } else if (state.active_npc && state.active_npc.name) {
      parts.push(`NPC: ${state.active_npc.name}`);
    }
    if (state.map_mode) {
      parts.push("Harita");
    }
    pillActive.textContent = parts.length ? `Aktif: ${parts.join(" · ")}` : "Aktif: Genel";

    const sfxOn = state.sfx_enabled !== false;
    btnSfxToggle.textContent = sfxOn ? "🔊 SFX" : "🔇 Sessiz";
    btnSfxToggle.classList.toggle("is-muted", !sfxOn);
    if (typeof state.sfx_volume === "number" && document.activeElement !== rngSfxVol) {
      rngSfxVol.value = String(Math.round(state.sfx_volume * 100));
    }
  }

  btnSfxToggle.addEventListener("click", () => {
    const nextEnabled = !(state ? state.sfx_enabled !== false : true);
    sendAction("sfx_settings", { enabled: nextEnabled });
  });

  rngSfxVol.addEventListener("change", () => {
    const vol = Math.max(0, Math.min(1, Number(rngSfxVol.value || 65) / 100));
    sendAction("sfx_settings", { volume: vol });
  });

  /* ---------- SÜTUN 1: GÖRÜNÜMLER ---------- */
  function renderViews() {
    if (!config) return;
    const views = Array.isArray(config.views) ? config.views : [];
    const templates = Array.isArray(config.frame_templates) ? config.frame_templates : [];
    const activeViewId = state ? state.active_view_id : null;

    if (!views.length) {
      viewsList.innerHTML = `<div class="empty-hint">Henüz görünüm tanımlı değil.<br><a href="/settings#sec-views" style="color:#ebd096">Ayarlar'dan görünüm ekleyin</a>.</div>`;
      return;
    }

    viewsList.innerHTML = views
      .map((v) => {
        const cat = v.category || "general";
        const catLabel = CATEGORY_LABELS[cat] || cat;
        const tpl = templates.find((t) => t.id === v.frame_template_id);
        const tplName = tpl ? tpl.name : (v.frame_template_id ? "Özel Şablon" : "Çerçevesiz");
        const isActive = activeViewId === v.id;
        const accent = v.accent_color || "#C8A96A";

        return `
          <button type="button" class="view-card ${isActive ? "is-active" : ""}" data-view-id="${esc(v.id)}" style="--view-accent:${esc(accent)}">
            <div class="view-top">
              <span class="view-name">${esc(v.name || "Görünüm")}</span>
              <span class="cat-badge cat-${esc(cat)}">${esc(catLabel)}</span>
            </div>
            <div class="view-meta">
              <span>🎬 ${esc(v.obs_scene || v.obs_target || "OBS seçilmedi")}</span>
              <span>🖼️ ${esc(tplName)}</span>
            </div>
          </button>
        `;
      })
      .join("");
  }

  viewsList.addEventListener("click", (e) => {
    const btn = e.target.closest(".view-card");
    if (!btn) return;
    const viewId = btn.dataset.viewId;
    if (viewId) sendAction("view_select", { view_id: viewId });
  });

  /* ---------- SÜTUN 2: PARTİ & CAN YÖNETİMİ ---------- */
  function hpColor(pct) {
    if (pct <= 25) return "#d9534f";
    if (pct <= 55) return "#e5a93c";
    return "#4caf78";
  }

  function renderParty() {
    if (!config) return;
    const chars = Array.isArray(config.characters) ? config.characters : [];
    const activeCharId = state ? state.active_character_id : null;
    const dsAll = (state && state.death_saves_all) || {};

    if (!chars.length) {
      partyList.innerHTML = `<div class="empty-hint">Henüz oyuncu karakteri yok.<br><a href="/settings#sec-characters" style="color:#ebd096">Ayarlar'dan oyuncu ekleyin</a>.</div>`;
      return;
    }

    partyList.innerHTML = chars
      .map((ch) => {
        const hpMax = Math.max(1, Number(ch.hp_max || 1));
        const hpCur = Math.max(0, Math.min(hpMax, Number(ch.hp_current ?? hpMax)));
        const hpTemp = Math.max(0, Number(ch.hp_temp || 0));
        const pct = Math.round((hpCur / hpMax) * 100);
        const tempPct = Math.min(100 - pct, Math.round((hpTemp / hpMax) * 100));
        const isFocused = activeCharId === ch.id;
        const isDown = hpCur === 0;
        const conds = Array.isArray(ch.conditions) ? ch.conditions : [];
        const accent = ch.accent_color || "#C8A96A";
        const ds = dsAll[ch.id] || { visible: false, successes: 0, failures: 0 };
        const avatarHtml = ch.portrait_url
          ? `<img src="${esc(ch.portrait_url)}" alt="${esc(ch.name)}" />`
          : esc(initials(ch.name));

        const subtitleParts = [ch.class_name || ""];
        if (ch.level) subtitleParts.push(`Sv.${ch.level}`);
        if (ch.player_name) subtitleParts.push(ch.player_name);

        const condChipsHtml = CONDITIONS.map((c) => {
          const on = conds.includes(c);
          return `<button type="button" class="cond-chip ${on ? "is-on" : ""}" data-act="cond" data-cid="${esc(ch.id)}" data-cond="${esc(c)}">${esc(c)}</button>`;
        }).join("");

        const showDsBar = isDown || ds.visible;
        const isAoeChecked = aoeSelectedIds.has(ch.id);

        return `
          <article class="char-card ${isFocused ? "is-focused" : ""} ${isDown ? "is-down" : ""}" data-cid="${esc(ch.id)}" style="--char-accent:${esc(accent)}">
            <div class="char-head" data-act="focus" data-cid="${esc(ch.id)}" title="Karaktere odaklan">
              <label class="aoe-chk-wrap ${isAoeChecked ? "is-checked" : ""}" data-aoe-wrap="1" title="AoE / Toplu hedefe dahil et">
                <input type="checkbox" data-aoe-cid="${esc(ch.id)}" ${isAoeChecked ? "checked" : ""} />
              </label>
              <div class="char-avatar">${avatarHtml}</div>
              <div class="char-info">
                <div class="char-title-row">
                  <span class="char-name">${esc(ch.name)}</span>
                  ${isFocused ? `<span class="focus-pill">Odakta</span>` : ""}
                </div>
                <div class="char-sub">${esc(subtitleParts.filter(Boolean).join(" · "))}</div>
              </div>
              <div class="ac-badge" title="Armor Class">
                <strong>${esc(ch.ac ?? 10)}</strong>
                <span>AC</span>
              </div>
            </div>

            <div class="hp-bar-wrap">
              <div class="hp-bar-top">
                <span class="hp-val">${hpCur} / ${hpMax}${hpTemp > 0 ? `<span class="hp-temp-tag">+${hpTemp} Temp</span>` : ""}</span>
                <span style="color:var(--text-muted);font-size:11px;">${pct}%</span>
              </div>
              <div class="hp-track">
                <div class="hp-fill" style="width:${pct}%;background:${hpColor(pct)};"></div>
                ${hpTemp > 0 ? `<div class="hp-temp-fill" style="left:${pct}%;width:${Math.max(4, tempPct)}%;"></div>` : ""}
              </div>
            </div>

            <div class="hp-controls">
              <button type="button" class="hp-btn hp-btn-dmg" data-act="hp-dmg" data-cid="${esc(ch.id)}" data-amt="5">-5</button>
              <button type="button" class="hp-btn hp-btn-dmg" data-act="hp-dmg" data-cid="${esc(ch.id)}" data-amt="1">-1</button>
              <button type="button" class="hp-btn hp-btn-heal" data-act="hp-heal" data-cid="${esc(ch.id)}" data-amt="1">+1</button>
              <button type="button" class="hp-btn hp-btn-heal" data-act="hp-heal" data-cid="${esc(ch.id)}" data-amt="5">+5</button>
              <input type="number" class="hp-custom-inp" min="1" max="999" value="10" aria-label="Özel miktar" />
              <button type="button" class="hp-btn hp-btn-dmg" data-act="hp-custom-dmg" data-cid="${esc(ch.id)}">Hasar</button>
              <button type="button" class="hp-btn hp-btn-heal" data-act="hp-custom-heal" data-cid="${esc(ch.id)}">İyileş</button>
              <button type="button" class="hp-btn hp-btn-temp" data-act="hp-custom-temp" data-cid="${esc(ch.id)}">Temp</button>
            </div>

            <div class="cond-row">${condChipsHtml}</div>

            ${
              showDsBar
                ? `
              <div class="ds-bar">
                <span class="ds-label">☠ Ölüm Kurtarma (${ds.successes}/3 ✓ · ${ds.failures}/3 ✕)</span>
                <div class="ds-actions">
                  <button type="button" class="hp-btn hp-btn-heal" data-act="ds" data-cid="${esc(ch.id)}" data-op="add_success">+1 ✓</button>
                  <button type="button" class="hp-btn hp-btn-dmg" data-act="ds" data-cid="${esc(ch.id)}" data-op="add_failure">+1 ✕</button>
                  <button type="button" class="hp-btn" data-act="ds" data-cid="${esc(ch.id)}" data-op="reset">Sıfırla</button>
                  <button type="button" class="hp-btn" data-act="ds" data-cid="${esc(ch.id)}" data-op="toggle">${ds.visible ? "Gizle" : "Göster"}</button>
                </div>
              </div>`
                : ""
            }
          </article>
        `;
      })
      .join("");
  }

  function updateAoeCounter() {
    const total = config && Array.isArray(config.characters) ? config.characters.length : 0;
    aoeCountEl.textContent = `${aoeSelectedIds.size} / ${total} seçili`;
  }

  function fireAoe(mode) {
    if (mode === "long_rest") {
      if (!confirm("Tüm partinin canı tam doldurulsun ve durumları temizlensin mi?")) return;
      sendAction("hp_bulk_update", { mode: "long_rest", character_ids: [], amount: 0 });
      showToast("🌙 Long Rest uygulandı!");
      return;
    }
    const ids = Array.from(aoeSelectedIds);
    if (!ids.length) {
      showToast("Önce AoE için en az 1 oyuncu işaretleyin.");
      return;
    }
    const amt = Math.max(1, Math.abs(parseInt(inpAoeAmt.value || "1", 10) || 1));
    sendAction("hp_bulk_update", { mode, character_ids: ids, amount: amt });
    const eff = mode === "half_damage" ? Math.floor(amt / 2) : amt;
    const lbl = mode === "heal" ? `+${eff} İyileşme` : `-${eff} Hasar`;
    showToast(`⚔️ ${ids.length} oyuncuya ${lbl} uygulandı!`);
  }

  btnAoeAll.addEventListener("click", () => {
    (config?.characters || []).forEach((c) => aoeSelectedIds.add(c.id));
    renderParty();
    updateAoeCounter();
  });
  btnAoeClear.addEventListener("click", () => {
    aoeSelectedIds.clear();
    renderParty();
    updateAoeCounter();
  });
  btnAoeDmg.addEventListener("click", () => fireAoe("damage"));
  btnAoeHalf.addEventListener("click", () => fireAoe("half_damage"));
  btnAoeHeal.addEventListener("click", () => fireAoe("heal"));
  btnLongRest.addEventListener("click", () => fireAoe("long_rest"));

  partyList.addEventListener("click", (e) => {
    if (e.target.closest("[data-aoe-wrap]")) {
      e.stopPropagation();
      const chk = e.target.closest("[data-aoe-wrap]").querySelector("input[data-aoe-cid]");
      if (chk && e.target !== chk) {
        chk.checked = !chk.checked;
      }
      if (chk) {
        const id = chk.dataset.aoeCid;
        if (chk.checked) aoeSelectedIds.add(id);
        else aoeSelectedIds.delete(id);
        chk.closest(".aoe-chk-wrap").classList.toggle("is-checked", chk.checked);
        updateAoeCounter();
      }
      return;
    }
    const target = e.target.closest("[data-act]");
    if (!target) return;
    const act = target.dataset.act;
    const cid = target.dataset.cid;

    if (act === "focus" && cid) {
      sendAction("character_spotlight", { character_id: cid });
    } else if (act === "hp-dmg" && cid) {
      sendAction("hp_update", {
        entity_type: "character",
        entity_id: cid,
        mode: "damage",
        amount: Number(target.dataset.amt || 1),
      });
    } else if (act === "hp-heal" && cid) {
      sendAction("hp_update", {
        entity_type: "character",
        entity_id: cid,
        mode: "heal",
        amount: Number(target.dataset.amt || 1),
      });
    } else if (act === "hp-custom-dmg" || act === "hp-custom-heal" || act === "hp-custom-temp") {
      const card = target.closest(".char-card");
      const inp = card ? card.querySelector(".hp-custom-inp") : null;
      const amt = Math.max(1, Math.abs(parseInt(inp ? inp.value : "1", 10) || 1));
      const mode = act === "hp-custom-dmg" ? "damage" : act === "hp-custom-heal" ? "heal" : "set_temp";
      sendAction("hp_update", {
        entity_type: "character",
        entity_id: cid,
        mode,
        amount: amt,
      });
    } else if (act === "cond" && cid) {
      sendAction("condition_toggle", { character_id: cid, condition: target.dataset.cond });
    } else if (act === "ds") {
      sendAction("death_saves", { sub_action: target.dataset.op, character_id: cid || "" });
    }
  });

  /* ---------- SÜTUN 3A: ZAR (d20 + AFFINITY) ---------- */
  function buildDiceNumpad() {
    let html = "";
    for (let n = 1; n <= 20; n++) {
      const cls = [
        "die-btn",
        n === 1 ? "is-nat1" : "",
        n === 20 ? "is-nat20" : "",
        n === selectedDie ? "is-selected" : "",
      ]
        .filter(Boolean)
        .join(" ");
      html += `<button type="button" class="${cls}" data-die="${n}">${n}</button>`;
    }
    diceNumpad.innerHTML = html;
    updateRollPreview();
  }

  function getAffinity() {
    const v = parseInt(inpAffinity.value, 10);
    return Number.isNaN(v) ? 0 : Math.max(-20, Math.min(30, v));
  }

  function updateRollPreview() {
    const aff = getAffinity();
    const total = selectedDie + aff;
    if (aff === 0) {
      rollPreviewBadge.textContent = `${selectedDie}`;
    } else {
      const sign = aff > 0 ? "+" : "-";
      rollPreviewBadge.textContent = `${selectedDie} ${sign} ${Math.abs(aff)} = ${total}`;
    }
  }

  function fireDiceRoll(naturalVal) {
    const nat = Math.max(1, Math.min(20, Number(naturalVal || selectedDie)));
    const aff = getAffinity();
    sendAction("dice_roll", { natural: nat, affinity: aff });
  }

  diceNumpad.addEventListener("click", (e) => {
    const btn = e.target.closest(".die-btn");
    if (!btn) return;
    selectedDie = parseInt(btn.dataset.die, 10) || 20;
    diceNumpad.querySelectorAll(".die-btn").forEach((el) => {
      el.classList.toggle("is-selected", parseInt(el.dataset.die, 10) === selectedDie);
    });
    updateRollPreview();
    if (chkInstantRoll.checked) {
      fireDiceRoll(selectedDie);
    }
  });

  btnAffMinus.addEventListener("click", () => {
    inpAffinity.value = String(getAffinity() - 1);
    updateRollPreview();
  });
  btnAffPlus.addEventListener("click", () => {
    inpAffinity.value = String(getAffinity() + 1);
    updateRollPreview();
  });
  btnAffZero.addEventListener("click", () => {
    inpAffinity.value = "0";
    updateRollPreview();
  });
  inpAffinity.addEventListener("input", updateRollPreview);
  btnRollFire.addEventListener("click", () => fireDiceRoll(selectedDie));

  /* ---------- SÜTUN 3B: NPC KÜTÜPHANESİ ---------- */
  function renderNpcs() {
    if (!config) return;
    const npcs = Array.isArray(config.npcs) ? config.npcs : [];
    const activeNpcId = state && state.active_npc ? state.active_npc.id : null;
    const q = npcSearchQuery.trim().toLowerCase();

    const filtered = q
      ? npcs.filter(
          (n) =>
            String(n.name || "").toLowerCase().includes(q) ||
            String(n.title || "").toLowerCase().includes(q) ||
            String(n.dm_note || "").toLowerCase().includes(q)
        )
      : npcs;

    if (!filtered.length) {
      npcList.innerHTML = `<div class="empty-hint">${q ? "Aramayla eşleşen NPC yok." : "Kayıtlı NPC yok. Yukarıdan anlık NPC gösterebilir veya Ayarlar'dan ekleyebilirsiniz."}</div>`;
      return;
    }

    npcList.innerHTML = filtered
      .map((n) => {
        const isActive = activeNpcId === n.id;
        const accent = n.accent_color || "#C8A96A";
        const avatarHtml = n.portrait_url
          ? `<img src="${esc(n.portrait_url)}" alt="${esc(n.name)}" />`
          : esc(initials(n.name));
        const hpMax = Number(n.hp_max || 0);
        const hpCur = Math.max(0, Number(n.hp_current ?? hpMax));

        return `
          <div class="npc-item ${isActive ? "is-active" : ""}" style="--npc-accent:${esc(accent)}">
            <div class="npc-item-top" data-npc-act="select" data-nid="${esc(n.id)}">
              <div class="npc-avatar">${avatarHtml}</div>
              <div class="npc-info">
                <div class="npc-name">${esc(n.name)}</div>
                <div class="npc-title">${esc(n.title || "NPC")}${n.ac ? ` · AC ${esc(n.ac)}` : ""}</div>
              </div>
              ${isActive ? `<span class="focus-pill">Yayında</span>` : ""}
            </div>
            ${n.dm_note ? `<div class="npc-dm-note">📝 ${esc(n.dm_note)}</div>` : ""}
            ${
              hpMax > 0
                ? `
              <div class="npc-hp-row">
                <span>❤️ ${hpCur} / ${hpMax}</span>
                <div class="npc-hp-btns">
                  <button type="button" class="hp-btn hp-btn-dmg" data-npc-act="hp-dmg" data-nid="${esc(n.id)}" data-amt="5">-5</button>
                  <button type="button" class="hp-btn hp-btn-dmg" data-npc-act="hp-dmg" data-nid="${esc(n.id)}" data-amt="1">-1</button>
                  <button type="button" class="hp-btn hp-btn-heal" data-npc-act="hp-heal" data-nid="${esc(n.id)}" data-amt="5">+5</button>
                </div>
              </div>`
                : ""
            }
          </div>
        `;
      })
      .join("");
  }

  npcList.addEventListener("click", (e) => {
    const el = e.target.closest("[data-npc-act]");
    if (!el) return;
    const act = el.dataset.npcAct;
    const nid = el.dataset.nid;
    if (act === "select" && nid) {
      sendAction("npc_select", { npc_id: nid });
    } else if (act === "hp-dmg" && nid) {
      sendAction("hp_update", {
        entity_type: "npc",
        entity_id: nid,
        mode: "damage",
        amount: Number(el.dataset.amt || 1),
      });
    } else if (act === "hp-heal" && nid) {
      sendAction("hp_update", {
        entity_type: "npc",
        entity_id: nid,
        mode: "heal",
        amount: Number(el.dataset.amt || 1),
      });
    }
  });

  btnInstantNpcShow.addEventListener("click", () => {
    const name = inpInstantNpc.value.trim();
    if (!name) {
      showToast("Önce bir NPC veya mekan adı yazın.");
      return;
    }
    sendAction("npc_instant", { name, title: "Anlık Sahne" });
    inpInstantNpc.value = "";
  });

  inpInstantNpc.addEventListener("keydown", (e) => {
    if (e.key === "Enter") btnInstantNpcShow.click();
  });

  btnNpcHide.addEventListener("click", () => sendAction("npc_hide", {}));

  inpNpcSearch.addEventListener("input", () => {
    npcSearchQuery = inpNpcSearch.value;
    renderNpcs();
  });

  /* ---------- SÜTUN 3C: MANUEL KLİP ---------- */
  btnManualClip.addEventListener("click", () => {
    const note = inpClipNote.value.trim();
    sendAction("manual_clip", { note });
    inpClipNote.value = "";
  });

  inpClipNote.addEventListener("keydown", (e) => {
    if (e.key === "Enter") btnManualClip.click();
  });

  /* ---------- INIT ---------- */
  function renderAll() {
    renderStatus();
    renderViews();
    renderParty();
    updateAoeCounter();
    renderNpcs();
  }

  buildDiceNumpad();
  connectWS();
})();
