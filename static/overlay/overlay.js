(() => {
  const frameLayerEl = document.getElementById("frame-layer");
  const frameMatteSvgEl = document.getElementById("frame-matte-svg");
  const frameBoxesEl = document.getElementById("frame-boxes");

  const dockEl = document.getElementById("spotlight-dock");
  const cardEl = document.getElementById("entity-card");
  const cardBodyEl = document.getElementById("card-body");
  const cardNameEl = document.getElementById("card-name");
  const cardTagEl = document.getElementById("card-tag");
  const cardMetaEl = document.getElementById("card-meta");
  const cardSubtitleEl = document.getElementById("card-subtitle");
  const cardSepEl = document.getElementById("card-sep");
  const cardPlayerEl = document.getElementById("card-player");

  const dsCardEl = document.getElementById("death-saves-card");
  const dsCharNameEl = document.getElementById("ds-char-name");
  const dsBadgeEl = document.getElementById("ds-badge");
  const dsSuccessPips = Array.from(document.querySelectorAll("#ds-success-pips .pip"));
  const dsFailurePips = Array.from(document.querySelectorAll("#ds-failure-pips .pip"));

  const diceBannerEl = document.getElementById("dice-banner");
  const diceNumberEl = document.getElementById("dice-number");
  const diceTitleEl = document.getElementById("dice-title");
  const diceSubtitleEl = document.getElementById("dice-subtitle");
  const diceAffFlyEl = document.getElementById("dice-affinity-fly");

  let latestState = null;
  let renderedEntity = null;
  let renderedFrameSignature = null;
  let frameSwapTimer = null;
  let swapTimeout = null;
  let diceTimers = [];
  let currentAccentHex = "#C8A96A";

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function hexToRgb(hex) {
    const clean = String(hex || "").replace("#", "").trim();
    if (clean.length === 6) {
      const r = parseInt(clean.slice(0, 2), 16);
      const g = parseInt(clean.slice(2, 4), 16);
      const b = parseInt(clean.slice(4, 6), 16);
      if (!Number.isNaN(r)) return `${r}, ${g}, ${b}`;
    }
    return "200, 169, 106";
  }

  // Bir widget'ın (Portre / HP / Stat) hangi karakter veya NPC'yi göstereceğini çözer
  function resolveWidgetEntity(dataSource, state) {
    if (!state) return null;
    if (dataSource && dataSource !== "auto") {
      const fixed = (state.characters || []).find((c) => c.id === dataSource);
      return fixed ? { kind: "character", data: fixed } : null;
    }
    if (state.active_character) return { kind: "character", data: state.active_character };
    if (state.active_npc) return { kind: "npc", data: state.active_npc };
    return null;
  }

  function npcStatusText(cur, max) {
    const ratio = cur / Math.max(1, max);
    if (cur <= 0) return "DÜŞTÜ";
    if (ratio <= 0.25) return "AĞIR YARALI";
    if (ratio <= 0.55) return "YARALI (BLOODIED)";
    return "SAĞLIKLI";
  }

  function abilityMod(score) {
    const m = Math.floor((Number(score ?? 10) - 10) / 2);
    return m >= 0 ? `+${m}` : String(m);
  }

  function initials(name) {
    const parts = String(name || "?").trim().split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return String(name || "?").slice(0, 2).toUpperCase();
  }

  function buildWidgetHtml(el, state) {
    const kind = el.kind || "camera";
    const style = ["ornate", "double", "thin", "accent"].includes(el.style) ? el.style : "ornate";
    const showCorners = (style === "ornate" || style === "accent") && !["hp_bar", "dice"].includes(kind);
    const corners = showCorners
      ? `<span class="f-corner tl"></span><span class="f-corner tr"></span><span class="f-corner bl"></span><span class="f-corner br"></span>`
      : "";

    if (kind === "portrait") {
      const resolved = resolveWidgetEntity(el.data_source, state);
      if (!resolved) return "";
      const d = resolved.data;
      const img = d.portrait_url
        ? `<img src="${escapeHtml(d.portrait_url)}" class="w-portrait-img" alt="" />`
        : `<div class="w-portrait-placeholder"><span>${escapeHtml(initials(d.name))}</span></div>`;
      return `${corners}${img}`;
    }

    if (kind === "hp_bar") {
      const resolved = resolveWidgetEntity(el.data_source, state);
      if (!resolved) return "";
      const d = resolved.data;
      if (resolved.kind === "npc" && d.hp_visibility === "hidden") return "";

      const maxHp = Math.max(1, Number(d.hp_max || 30));
      const curHp = Math.max(0, Math.min(maxHp, Number(d.hp_current ?? maxHp)));
      const tmpHp = Math.max(0, Number(d.hp_temp || 0));
      const pct = Math.round((curHp / maxHp) * 100);
      const tmpPct = Math.min(100 - pct, Math.round((tmpHp / maxHp) * 100));
      const isVert = el.orientation === "vertical";
      const lowCls = pct <= 25 ? "hp-low" : "";

      if (resolved.kind === "npc" && d.hp_visibility === "status") {
        return `<div class="w-hp-wrap" data-hp-entity="${escapeHtml(d.id)}" data-hp-mode="status"><div class="w-hp-status-pill">${npcStatusText(curHp, maxHp)}</div></div>`;
      }

      if (resolved.kind === "character" && curHp === 0) {
        const ds = (state.death_saves_all || {})[d.id] || { successes: 0, failures: 0 };
        const sSegs = [0, 1, 2]
          .map((i) => `<div class="w-hp-ds-seg ${i < ds.successes ? "filled" : ""}"></div>`)
          .join("");
        const fSegs = [0, 1, 2]
          .map((i) => `<div class="w-hp-ds-seg ${i < ds.failures ? "filled" : ""}"></div>`)
          .join("");
        const orientCls = isVert ? "vertical" : "horizontal";
        return `
          <div class="w-hp-wrap ${orientCls}" data-hp-entity="${escapeHtml(d.id)}" data-hp-mode="ds" data-orient="${orientCls}">
            <div class="w-hp-ds-split ${orientCls}">
              <div class="w-hp-ds-half is-success">${sSegs}</div>
              <div class="w-hp-ds-divider"></div>
              <div class="w-hp-ds-half is-failure">${fSegs}</div>
            </div>
          </div>
        `;
      }

      if (isVert) {
        return `
          <div class="w-hp-wrap vertical" data-hp-entity="${escapeHtml(d.id)}" data-hp-mode="bar" data-orient="vertical">
            <div class="w-hp-track vertical">
              <div class="w-hp-ghost vertical" style="height:${pct}%;"></div>
              <div class="w-hp-fill vertical ${lowCls}" style="height:${pct}%;"></div>
              <div class="w-hp-temp vertical" style="bottom:${pct}%;height:${tmpPct}%;${tmpPct > 0 ? "" : "opacity:0;"}"></div>
            </div>
            <div class="w-hp-num vertical">${curHp}${tmpHp > 0 ? `+${tmpHp}` : ""}</div>
          </div>
        `;
      }

      return `
        <div class="w-hp-wrap horizontal" data-hp-entity="${escapeHtml(d.id)}" data-hp-mode="bar" data-orient="horizontal">
          <div class="w-hp-track horizontal">
            <div class="w-hp-ghost horizontal" style="width:${pct}%;"></div>
            <div class="w-hp-fill horizontal ${lowCls}" style="width:${pct}%;"></div>
            <div class="w-hp-temp horizontal" style="left:${pct}%;width:${tmpPct}%;${tmpPct > 0 ? "" : "opacity:0;"}"></div>
          </div>
          <div class="w-hp-overlay-text">
            <span class="w-hp-name">${escapeHtml(d.name)}</span>
            <span class="w-hp-numbers">${curHp} / ${maxHp}${tmpHp > 0 ? ` +${tmpHp}` : ""}</span>
          </div>
        </div>
      `;
    }

    // OYUNCU ETİKETİ (TAG): Portre + RP İsmi + Sınıf & Seviye + Gerçek İsim (Stat yok)
    if (kind === "stat_bar") {
      const resolved = resolveWidgetEntity(el.data_source, state);
      if (!resolved) return "";
      const d = resolved.data;
      const clsName = resolved.kind === "npc" ? (d.title || "NPC") : (d.class_name || d.char_class || "");
      const lvlBadge = resolved.kind === "character" && d.level ? `<span class="w-tag-level">Sv. ${escapeHtml(d.level)}</span>` : "";
      const avatarHtml = d.portrait_url
        ? `<img src="${escapeHtml(d.portrait_url)}" alt="" />`
        : escapeHtml(initials(d.name));

      const metaParts = [];
      if (clsName) metaParts.push(`<span>${escapeHtml(clsName)}</span>`);
      if (d.player_name) metaParts.push(`<span class="w-tag-player">${escapeHtml(d.player_name)}</span>`);

      return `
        ${corners}
        <div class="w-tag-wrap">
          <div class="w-tag-avatar">${avatarHtml}</div>
          <div class="w-tag-info">
            <div class="w-tag-name-row">
              <div class="w-tag-name">${escapeHtml(d.name)}</div>
              ${lvlBadge}
            </div>
            ${metaParts.length ? `<div class="w-tag-meta">${metaParts.join("<span>•</span>")}</div>` : ""}
          </div>
        </div>
      `;
    }

    // OYUNCU BAYRAĞI: Tüm İstatistikler, AC, Pasif Algı, İnisiyatif, 6 Yetenek & Durumlar
    if (kind === "player_banner") {
      const resolved = resolveWidgetEntity(el.data_source, state);
      if (!resolved) return "";
      const d = resolved.data;
      const clsName = resolved.kind === "npc" ? (d.title || "NPC") : (d.class_name || d.char_class || "");
      const subParts = [d.race || "", clsName, d.level ? `Sv. ${d.level}` : ""].filter(Boolean);
      const avatarHtml = d.portrait_url
        ? `<img src="${escapeHtml(d.portrait_url)}" alt="" />`
        : escapeHtml(initials(d.name));

      const maxHp = Math.max(1, Number(d.hp_max || 20));
      const curHp = Math.max(0, Math.min(maxHp, Number(d.hp_current ?? maxHp)));
      const tmpHp = Math.max(0, Number(d.hp_temp || 0));
      const pct = Math.round((curHp / maxHp) * 100);

      const initVal = Number(d.initiative_bonus ?? 0);
      const initStr = initVal >= 0 ? `+${initVal}` : String(initVal);
      const st = d.stats || { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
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

      const conds = (d.conditions || [])
        .map((c) => `<span class="w-cond-chip">${escapeHtml(c)}</span>`)
        .join("");

      return `
        ${corners}
        <div class="w-banner-wrap">
          <div class="w-banner-head">
            <div class="w-banner-avatar">${avatarHtml}</div>
            <div class="w-banner-title-col">
              <div class="w-banner-name">${escapeHtml(d.name)}</div>
              ${subParts.length ? `<div class="w-banner-sub">${escapeHtml(subParts.join(" · "))}</div>` : ""}
              ${d.player_name ? `<div class="w-banner-player">${escapeHtml(d.player_name)}</div>` : ""}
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
            <div class="w-combat-box"><span>AC</span><strong>${Number(d.ac ?? 12)}</strong></div>
            <div class="w-combat-box"><span>PA</span><strong>${Number(d.passive_perception ?? 10)}</strong></div>
            <div class="w-combat-box"><span>İNİS</span><strong>${escapeHtml(initStr)}</strong></div>
          </div>

          <div class="w-banner-stats">${statsHtml}</div>

          ${conds ? `<div class="w-banner-conds">${conds}</div>` : ""}
        </div>
      `;
    }

    if (kind === "dice") {
      const idleCls = el.idle_mode === "hidden" ? "idle-hidden" : "idle-dim";
      return `
        <div class="w-dice-wrap ${idleCls}" data-dice-widget="1" data-idle="${escapeHtml(el.idle_mode || "dim")}">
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
            <span class="w-dice-num"></span>
            <span class="w-dice-aff"></span>
          </div>
          <div class="w-dice-breakdown"></div>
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

  function updateHpWidgetInPlace(boxEl, el, state) {
    const resolved = resolveWidgetEntity(el.data_source, state);
    if (!resolved) {
      boxEl.style.display = "none";
      return true;
    }
    const d = resolved.data;
    if (resolved.kind === "npc" && d.hp_visibility === "hidden") {
      boxEl.style.display = "none";
      return true;
    }
    boxEl.style.display = "";

    const wrap = boxEl.querySelector(".w-hp-wrap");
    const maxHp = Math.max(1, Number(d.hp_max || 30));
    const curHp = Math.max(0, Math.min(maxHp, Number(d.hp_current ?? maxHp)));
    const tmpHp = Math.max(0, Number(d.hp_temp || 0));
    const pct = Math.round((curHp / maxHp) * 100);
    const tmpPct = Math.min(100 - pct, Math.round((tmpHp / maxHp) * 100));
    const wantMode =
      resolved.kind === "npc" && d.hp_visibility === "status"
        ? "status"
        : resolved.kind === "character" && curHp === 0
        ? "ds"
        : "bar";

    // Eğer mod veya hedef karakter değiştiyse yeniden çiz
    if (!wrap || wrap.dataset.hpMode !== wantMode || wrap.dataset.hpEntity !== String(d.id)) {
      return false;
    }

    if (wantMode === "status") {
      const pill = wrap.querySelector(".w-hp-status-pill");
      if (pill) pill.textContent = npcStatusText(curHp, maxHp);
      return true;
    }
    if (wantMode === "ds") {
      const ds = (state.death_saves_all || {})[d.id] || { successes: 0, failures: 0 };
      const sSegs = wrap.querySelectorAll(".w-hp-ds-half.is-success .w-hp-ds-seg");
      const fSegs = wrap.querySelectorAll(".w-hp-ds-half.is-failure .w-hp-ds-seg");
      if (sSegs.length === 3 && fSegs.length === 3) {
        sSegs.forEach((elSeg, i) => elSeg.classList.toggle("filled", i < ds.successes));
        fSegs.forEach((elSeg, i) => elSeg.classList.toggle("filled", i < ds.failures));
        return true;
      }
      return false;
    }

    const isVert = wrap.dataset.orient === "vertical";
    const fill = wrap.querySelector(".w-hp-fill");
    const ghost = wrap.querySelector(".w-hp-ghost");
    const temp = wrap.querySelector(".w-hp-temp");

    if (fill) {
      fill.classList.toggle("hp-low", pct <= 25);
      if (isVert) fill.style.height = `${pct}%`;
      else fill.style.width = `${pct}%`;
    }
    if (ghost) {
      if (isVert) ghost.style.height = `${pct}%`;
      else ghost.style.width = `${pct}%`;
    }
    if (temp) {
      temp.style.opacity = tmpPct > 0 ? "1" : "0";
      if (isVert) {
        temp.style.bottom = `${pct}%`;
        temp.style.height = `${tmpPct}%`;
      } else {
        temp.style.left = `${pct}%`;
        temp.style.width = `${tmpPct}%`;
      }
    }

    if (isVert) {
      const numEl = wrap.querySelector(".w-hp-num");
      if (numEl) numEl.textContent = `${curHp}${tmpHp > 0 ? `+${tmpHp}` : ""}`;
    } else {
      const nameEl = wrap.querySelector(".w-hp-name");
      const numsEl = wrap.querySelector(".w-hp-numbers");
      if (nameEl) nameEl.textContent = d.name || "";
      if (numsEl) numsEl.textContent = `${curHp} / ${maxHp}${tmpHp > 0 ? ` +${tmpHp}` : ""}`;
    }
    return true;
  }

  function updateLiveWidgetsInPlace(tpl, state) {
    if (!tpl || !Array.isArray(tpl.elements)) return;
    window.DnDBackdrop.render(frameMatteSvgEl, tpl, currentAccentHex, "ov");

    for (const el of tpl.elements) {
      const kind = el.kind || "camera";
      if (kind === "camera" || kind === "panel" || kind === "dice") continue;
      const boxEl = frameBoxesEl.querySelector(`[data-el-id="${CSS.escape(el.id)}"]`);
      if (!boxEl) {
        applyFrameTemplate(tpl, state);
        return;
      }
      if (kind === "hp_bar") {
        const ok = updateHpWidgetInPlace(boxEl, el, state);
        if (!ok) {
          const inner = buildWidgetHtml(el, state);
          boxEl.innerHTML = inner;
          boxEl.style.display = inner ? "" : "none";
        }
      } else if (kind === "portrait" || kind === "stat_bar" || kind === "player_banner") {
        const inner = buildWidgetHtml(el, state);
        boxEl.innerHTML = inner;
        boxEl.style.display = inner ? "" : "none";
      }
    }
  }

  function applyFrameTemplate(tpl, state) {
    if (!tpl || !Array.isArray(tpl.elements) || tpl.elements.length === 0) {
      frameMatteSvgEl.innerHTML = "";
      frameMatteSvgEl.style.display = "none";
      frameBoxesEl.innerHTML = "";
      return;
    }

    window.DnDBackdrop.render(frameMatteSvgEl, tpl, currentAccentHex, "ov");

    frameBoxesEl.innerHTML = tpl.elements
      .map((el) => {
        const kind = el.kind || "camera";
        const style = ["ornate", "double", "thin", "accent"].includes(el.style) ? el.style : "ornate";
        const shapeCls = kind === "portrait" ? `shape-${el.shape || "rect"}` : "";
        const inner = buildWidgetHtml(el, state);
        const hiddenStyle = !inner && ["portrait", "hp_bar", "stat_bar", "player_banner"].includes(kind) ? "display:none;" : "";
        return `<div class="frame-el kind-${kind} style-${style} ${shapeCls}" data-el-id="${escapeHtml(el.id)}" style="left:${Number(el.x)}%;top:${Number(el.y)}%;width:${Number(el.w)}%;height:${Number(el.h)}%;${hiddenStyle}">${inner}</div>`;
      })
      .join("");
  }

  function renderFrame(state) {
    const accent =
      state.active_character?.accent_color ||
      state.active_npc?.accent_color ||
      "#C8A96A";
    currentAccentHex = accent;
    frameLayerEl.style.setProperty("--frame-accent", accent);
    frameLayerEl.style.setProperty("--frame-accent-rgb", hexToRgb(accent));

    const tpl = state.active_frame || null;
    const tplSig = JSON.stringify(tpl);

    if (renderedFrameSignature === null) {
      applyFrameTemplate(tpl, state);
      renderedFrameSignature = tplSig;
      return;
    }

    if (renderedFrameSignature === tplSig) {
      // Şablon aynıysa DOM'u yıkma — HP barı animasyonları ve aktif zar korunsun!
      updateLiveWidgetsInPlace(tpl, state);
      return;
    }

    clearTimeout(frameSwapTimer);
    frameLayerEl.classList.add("fading");
    frameSwapTimer = setTimeout(() => {
      applyFrameTemplate(tpl, state);
      frameLayerEl.classList.remove("fading");
    }, 150);
    renderedFrameSignature = tplSig;
  }

  function applyEntityContent(entity) {
    cardEl.style.setProperty("--entity-accent", entity.accent || "#C8A96A");
    cardNameEl.textContent = entity.name || "";
    cardTagEl.textContent = entity.tag || "";

    const hasSub = Boolean(entity.subtitle);
    const hasPlayer = Boolean(entity.player);

    if (!hasSub && !hasPlayer) {
      cardMetaEl.classList.add("hidden");
    } else {
      cardMetaEl.classList.remove("hidden");
      cardSubtitleEl.textContent = entity.subtitle || "";
      cardSubtitleEl.style.display = hasSub ? "inline" : "none";
      cardSepEl.style.display = hasSub && hasPlayer ? "inline" : "none";
      cardPlayerEl.textContent = entity.player || "";
      cardPlayerEl.style.display = hasPlayer ? "inline" : "none";
    }
  }

  let lastNpcIdForSfx = null;

  function renderSpotlight(state) {
    latestState = state;
    if (window.DnDSfx) {
      window.DnDSfx.configure(
        state.sfx_enabled !== false,
        typeof state.sfx_volume === "number" ? state.sfx_volume : 0.65
      );
    }
    const nextNpcId = state.active_npc ? `${state.active_npc.id || state.active_npc.name}` : null;
    if (nextNpcId && nextNpcId !== lastNpcIdForSfx && window.DnDSfx) {
      window.DnDSfx.npc();
    }
    lastNpcIdForSfx = nextNpcId;

    renderFrame(state);

    // Eğer aktif çerçevede zaten kendi Oyuncu Etiketi veya Oyuncu Bayrağı varsa, çift isim kartı çıkmasın
    const frameHasStatWidget = Boolean(
      state.active_frame?.elements?.some((e) => e.kind === "stat_bar" || e.kind === "player_banner")
    );

    const corner = state.map_mode_corner === "top-left" ? "corner-top-left" : "corner-top-right";
    dockEl.classList.remove("corner-top-left", "corner-top-right");
    dockEl.classList.add(corner);
    dockEl.classList.toggle("map-mode", Boolean(state.map_mode));

    let nextEntity = null;
    if (!frameHasStatWidget) {
      if (state.active_character) {
        const ch = state.active_character;
        nextEntity = {
          kind: "character",
          key: `char:${ch.id}:${ch.name}:${ch.char_class}:${ch.player_name}:${ch.accent_color}`,
          name: ch.name,
          subtitle: ch.char_class || "",
          player: ch.player_name || "",
          tag: "",
          accent: ch.accent_color || "#C8A96A",
        };
      } else if (state.active_npc) {
        const npc = state.active_npc;
        nextEntity = {
          kind: "npc",
          key: `npc:${npc.id}:${npc.name}:${npc.title}:${npc.accent_color}`,
          name: npc.name,
          subtitle: npc.title || "",
          player: "",
          tag: npc.is_instant ? "" : "NPC",
          accent: npc.accent_color || "#C8A96A",
        };
      }
    }

    if (!nextEntity) {
      cardEl.classList.remove("visible");
      renderedEntity = null;
    } else if (!renderedEntity) {
      applyEntityContent(nextEntity);
      cardBodyEl.classList.remove("swapping");
      cardEl.classList.add("visible");
      renderedEntity = nextEntity;
    } else if (renderedEntity.key !== nextEntity.key) {
      clearTimeout(swapTimeout);
      cardEl.style.setProperty("--entity-accent", nextEntity.accent || "#C8A96A");
      cardBodyEl.classList.add("swapping");
      swapTimeout = setTimeout(() => {
        applyEntityContent(nextEntity);
        cardBodyEl.classList.remove("swapping");
      }, 160);
      renderedEntity = nextEntity;
    }

    // Ölüm Kurtarma (Death Saves) — şablonda zaten HP barı yoksa alt kartta göster
    const frameHasHpWidget = Boolean(
      state.active_frame?.elements?.some((e) => e.kind === "hp_bar")
    );
    const ds = state.death_saves_target;
    if (ds && ds.visible && !frameHasHpWidget) {
      dsCardEl.style.setProperty("--ds-accent", ds.accent_color || "#C8A96A");
      dsCharNameEl.textContent = ds.character_name || "Karakter";
      const succ = Number(ds.successes || 0);
      const fail = Number(ds.failures || 0);
      dsSuccessPips.forEach((p, i) => p.classList.toggle("filled", i < succ));
      dsFailurePips.forEach((p, i) => p.classList.toggle("filled", i < fail));
      dsBadgeEl.className = "ds-status-badge";
      if (succ >= 3) {
        dsBadgeEl.textContent = "STABİL";
        dsBadgeEl.classList.add("stable");
      } else if (fail >= 3) {
        dsBadgeEl.textContent = "DÜŞTÜ";
        dsBadgeEl.classList.add("fallen");
      } else {
        dsBadgeEl.textContent = "";
      }
      dsCardEl.classList.add("visible");
    } else {
      dsCardEl.classList.remove("visible");
    }
  }

  // -------------------------------------------------------------------------
  // d20 + Affinity (Bonus/Eksi) 2 Aşamalı Zar Animasyonu
  // -------------------------------------------------------------------------
  function clearDiceTimers() {
    diceTimers.forEach((id) => clearTimeout(id));
    diceTimers = [];
  }

  function playDiceRoll(payload) {
    clearDiceTimers();
    const natural = Number(payload.natural ?? 20);
    const affinity = Number(payload.affinity ?? 0);
    const total = Number(payload.total ?? natural + affinity);
    const tier = payload.tier || (natural === 20 ? "nat20" : natural === 1 ? "nat1" : "mid");
    const actor = (payload.actor_name || "").trim();

    const widgets = Array.from(document.querySelectorAll("[data-dice-widget='1']"));
    if (window.DnDSfx) window.DnDSfx.roll();

    if (widgets.length > 0) {
      // Şablona yerleştirilmiş yazısız Zar Widget'larında oynat!
      widgets.forEach((w) => {
        const numEl = w.querySelector(".w-dice-num");
        const affEl = w.querySelector(".w-dice-aff");
        const bdEl = w.querySelector(".w-dice-breakdown");

        w.classList.remove("idle-hidden", "idle-dim", "rolling", "tier-nat1", "tier-low", "tier-mid", "tier-high", "tier-nat20");
        w.classList.add("active", "rolling");
        affEl.className = "w-dice-aff";
        bdEl.className = "w-dice-breakdown";
        bdEl.textContent = "";

        // 1. Aşama: ~0.95 sn dönme + hızla değişen hayalet sayılar
        const cycle = setInterval(() => {
          numEl.textContent = String(Math.floor(Math.random() * 20) + 1);
        }, 65);

        diceTimers.push(
          setTimeout(() => {
            clearInterval(cycle);
            w.classList.remove("rolling");
            numEl.textContent = String(natural);
            numEl.classList.add("pop");
            setTimeout(() => numEl.classList.remove("pop"), 200);

            if (affinity === 0) {
              w.classList.add(`tier-${tier}`);
              if (window.DnDSfx) window.DnDSfx.result(tier);
              if (tier === "nat20" || tier === "nat1") {
                bdEl.textContent = tier === "nat20" ? "NAT 20 • CRITICAL HIT" : "NAT 1 • CRITICAL FAIL";
                bdEl.classList.add("visible");
              }
            } else {
              // 2. Aşama: ~0.5 sn sonra Affinity etiketi belirir -> merkeze kayıp birleşir -> toplam sayıya döner
              const signStr = affinity > 0 ? `+${affinity}` : String(affinity);
              affEl.textContent = signStr;
              if (affinity < 0) affEl.classList.add("neg");

              diceTimers.push(
                setTimeout(() => {
                  affEl.classList.add("show");
                  diceTimers.push(
                    setTimeout(() => {
                      affEl.classList.add("merge");
                      if (window.DnDSfx) window.DnDSfx.merge(affinity > 0);
                      diceTimers.push(
                        setTimeout(() => {
                          numEl.textContent = String(total);
                          numEl.classList.add("pop");
                          setTimeout(() => numEl.classList.remove("pop"), 220);
                          w.classList.add(`tier-${tier}`);
                          if (window.DnDSfx) window.DnDSfx.result(tier);
                          const op = affinity > 0 ? `+ ${affinity}` : `- ${Math.abs(affinity)}`;
                          const tag = tier === "nat20" ? "NAT 20 • " : tier === "nat1" ? "NAT 1 • " : "";
                          bdEl.textContent = `${tag}(${natural} ${op})`;
                          bdEl.classList.add("visible");
                        }, 260)
                      );
                    }, 480)
                  );
                }, 460)
              );
            }
          }, 950)
        );

        // 3. Aşama: 6 sn sonra tekrar yazısız bekleme durumuna dön
        diceTimers.push(
          setTimeout(() => {
            w.classList.remove("active", "tier-nat1", "tier-low", "tier-mid", "tier-high", "tier-nat20");
            numEl.textContent = "";
            affEl.className = "w-dice-aff";
            bdEl.className = "w-dice-breakdown";
            w.classList.add(w.dataset.idle === "hidden" ? "idle-hidden" : "idle-dim");
          }, 6200)
        );
      });
      return;
    }

    // Şablonda Zar Widget'ı yoksa üst orta banner'da aynı akışı oynat
    diceBannerEl.classList.remove("visible", "nat20", "nat1", "shake");
    diceAffFlyEl.className = "dice-affinity-fly";
    diceNumberEl.textContent = String(natural);

    const titleMap = {
      nat20: "CRITICAL HIT",
      nat1: "CRITICAL FAIL",
      high: "GÜÇLÜ ATIŞ",
      mid: "ZAR SONUCU",
      low: "ZAYIF ATIŞ",
    };
    diceTitleEl.textContent = titleMap[tier] || "ZAR SONUCU";
    diceSubtitleEl.textContent = actor ? `${actor} • d20` : "d20";
    void diceBannerEl.offsetWidth;
    diceBannerEl.classList.add(tier === "nat1" ? "nat1" : "nat20", "visible");

    if (affinity !== 0) {
      diceTimers.push(
        setTimeout(() => {
          diceAffFlyEl.textContent = affinity > 0 ? `+${affinity}` : String(affinity);
          diceAffFlyEl.classList.add("show");
          diceTimers.push(
            setTimeout(() => {
              diceAffFlyEl.classList.remove("show");
              diceNumberEl.textContent = String(total);
              const op = affinity > 0 ? `+ ${affinity}` : `- ${Math.abs(affinity)}`;
              diceSubtitleEl.textContent = `${actor ? `${actor} • ` : ""}(${natural} ${op})`;
              if (tier === "nat1") diceBannerEl.classList.add("shake");
            }, 520)
          );
        }, 550)
      );
    } else if (tier === "nat1") {
      diceBannerEl.classList.add("shake");
    }

    diceTimers.push(
      setTimeout(() => {
        diceBannerEl.classList.remove("visible", "shake");
      }, 4200)
    );
  }

  function triggerHpFlash(ev) {
    if (window.DnDSfx && !ev.silent_sfx) {
      if (ev.kind === "damage") window.DnDSfx.damage();
      else if (ev.kind === "temp") window.DnDSfx.temp();
      else if (ev.kind === "heal") window.DnDSfx.heal();
    }
    const wraps = document.querySelectorAll(`[data-hp-entity="${CSS.escape(ev.entity_id || "")}"]`);
    wraps.forEach((w) => {
      const box = w.closest(".frame-el");
      if (!box) return;
      const cls = ev.kind === "damage" ? "hit-shake" : "heal-glow";
      box.classList.remove("hit-shake", "heal-glow");
      void box.offsetWidth;
      box.classList.add(cls);
      setTimeout(() => box.classList.remove(cls), 650);

      // Uçan Hasar / İyileşme / Temp Sayısı
      const amt = Number(ev.amount || 0);
      if (amt > 0) {
        const fl = document.createElement("span");
        fl.className = `w-hp-float ${ev.kind === "damage" ? "is-dmg" : ev.kind === "temp" ? "is-temp" : "is-heal"}`;
        fl.textContent = ev.kind === "damage" ? `-${amt}` : `+${amt}`;
        box.appendChild(fl);
        setTimeout(() => fl.remove(), 1100);
      }
    });
  }

  function connectWebSocket() {
    const proto = window.location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(`${proto}://${window.location.host}/ws`);

    ws.addEventListener("message", (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === "init" || msg.type === "config_updated" || msg.type === "state_updated") {
          if (msg.state) renderSpotlight(msg.state);
        } else if (msg.type === "dice_roll") {
          playDiceRoll(msg);
        } else if (msg.type === "dice_effect") {
          playDiceRoll({
            natural: msg.dice_type === "nat1" ? 1 : 20,
            affinity: 0,
            total: msg.dice_type === "nat1" ? 1 : 20,
            tier: msg.dice_type === "nat1" ? "nat1" : "nat20",
            actor_name: msg.actor_name,
          });
        } else if (msg.type === "hp_event") {
          triggerHpFlash(msg);
        }
      } catch (err) {
        console.error("Overlay WS mesaj hatası:", err);
      }
    });

    ws.addEventListener("close", () => setTimeout(connectWebSocket, 1500));
    ws.addEventListener("error", () => ws.close());
  }

  fetch("/api/state")
    .then((r) => r.json())
    .then((data) => {
      if (data && data.state) renderSpotlight(data.state);
    })
    .catch(() => {});

  connectWebSocket();
})();
